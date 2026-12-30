import {
  caller,
  createApp,
  createRoute,
  hasRole,
  PageQuery,
  pageParams,
  pagedResponse,
  user,
  widgets,
  z,
} from "@clawnify/app";
import type { CredentialBinding } from "@clawnify/connections";
import { get, query, run } from "./db.js";
import { evaluateReturnPolicy } from "./policy.js";
import { renderEvidencePacketHtml, renderShopperPortalHtml } from "./portal.js";
import { PORTAL_SCRIPT } from "./portal-script.js";
import {
  approveShopifyReturnRequest,
  attachReverseDelivery,
  closeShopifyReturn,
  createShopifyReturn,
  declineShopifyReturnRequest,
  fetchReturnReason,
  isShopifyConnected,
  listRecentOrdersWithReturns,
  lookupOrderByNumber,
  shopifyNotConnectedMessage,
  verifyShopifyWebhookHmac,
  type ShopifyOrderNode,
} from "./adapters/shopify.js";
import { buyReturnLabel, getCarrierConnectionStatus } from "./adapters/carriers.js";
import {
  DISPOSITIONS,
  INSPECTION_GRADES,
  POLICY_VERDICTS,
  RETURN_REASONS,
  RETURN_RESOLUTIONS,
  RETURN_STATUSES,
  rowToPolicy,
  safeJsonParse,
  type OrderLineItem,
  type OrderRow,
  type PolicyConfig,
  type ReturnAttachmentRow,
  type ReturnEventRow,
  type ReturnItemRow,
  type ReturnReason,
  type ReturnResolution,
  type ReturnRow,
  type SettingsRow,
} from "./types.js";

type Env = {
  Bindings: {
    DB: D1Database;
    UPLOADS?: R2Bucket;
    CREDENTIALS?: CredentialBinding;
    CLAWNIFY_ORG_ID?: string;
    CLAWNIFY_TOKEN?: string;
    MERCHANT_NAME?: string;
    SHOPIFY_SHOP_DOMAIN?: string;
    SHOPIFY_ADMIN_TOKEN?: string;
    SHOPIFY_WEBHOOK_SECRET?: string;
    EASYPOST_API_KEY?: string;
    SHIPPO_API_KEY?: string;
  };
};

const app = createApp<Env>({
  title: "OpenReturns",
  version: "1.0.0",
  description:
    "Self-serve e-commerce returns portal, policy rules engine, carrier return labels, warehouse inspection, and chargeback-ready evidence connected to Shopify Admin API.",
});

// Ensure singleton settings row exists without embedding DML in schema.sql.
let settingsSeeded = false;
app.use("*", async (c, next) => {
  if (!settingsSeeded) {
    try {
      await run("insert or ignore into settings (id) values (1)");
      if (c.env.MERCHANT_NAME) {
        await run(
          "update settings set merchant_name = ? where id = 1 and merchant_name = 'Northlight Supply'",
          [c.env.MERCHANT_NAME],
        );
      }
      settingsSeeded = true;
    } catch {
      // Cold DB mid-migration: next request retries.
    }
  }
  await next();
});

// ── Helpers ─────────────────────────────────────────────────────────

async function loadPolicy(): Promise<PolicyConfig> {
  const row = await get<SettingsRow>("select * from settings where id = 1");
  if (!row) {
    await run("insert or ignore into settings (id) values (1)");
    const fresh = await get<SettingsRow>("select * from settings where id = 1");
    return rowToPolicy(fresh!);
  }
  return rowToPolicy(row);
}

async function countPriorReturns90d(email: string, excludeReturnId?: string): Promise<number> {
  const row = await get<{ cnt: number }>(
    excludeReturnId
      ? "select count(*) as cnt from returns where lower(customer_email) = lower(?) and id != ? and created_at >= datetime('now', '-90 days')"
      : "select count(*) as cnt from returns where lower(customer_email) = lower(?) and created_at >= datetime('now', '-90 days')",
    excludeReturnId ? [email, excludeReturnId] : [email],
  );
  return row?.cnt ?? 0;
}

async function nextRmaNumber(orderNumber: string): Promise<string> {
  const clean = orderNumber.startsWith("#") ? orderNumber : `#${orderNumber}`;
  const row = await get<{ cnt: number }>(
    "select count(*) as cnt from returns where order_number = ?",
    [clean],
  );
  return `${clean}-R${(row?.cnt ?? 0) + 1}`;
}

async function recordEvent(
  returnId: string,
  actorType: "shopper" | "user" | "agent" | "shopify_webhook" | "system",
  actorLabel: string,
  eventType: string,
  summary: string,
  meta: Record<string, unknown> = {},
): Promise<void> {
  await run(
    `insert into return_events (id, return_id, actor_type, actor_label, event_type, summary, meta_json)
     values (?, ?, ?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), returnId, actorType, actorLabel, eventType, summary, JSON.stringify(meta)],
  );
}

function actorFromContext(c: { req: { header(n: string): string | undefined } }): {
  type: "user" | "agent" | "system";
  label: string;
} {
  const kind = caller(c);
  const u = user(c);
  if (kind === "agent" || kind === "agent-browser") {
    return { type: "agent", label: u?.name || "Support agent" };
  }
  if (u) {
    return { type: "user", label: u.name || u.email || "Team member" };
  }
  return { type: "system", label: kind === "public" ? "Local operator" : "System" };
}

function isHumanOperator(c: {
  req: { header(n: string): string | undefined };
  env: Env["Bindings"];
}): boolean {
  const kind = caller(c);
  if (kind === "user" || kind === "api") return hasRole(c, "member");
  // Outside the platform perimeter (local `pnpm dev` with no org or caller header),
  // allow testing merchant actions. Inside a deployed workspace, fail closed.
  if (!c.env.CLAWNIFY_ORG_ID && !c.req.header("X-Clawnify-Caller")) return true;
  return false;
}

function daysBetween(isoDate: string | null | undefined): number {
  if (!isoDate) return 5;
  const ms = Date.now() - new Date(isoDate).getTime();
  if (!Number.isFinite(ms) || ms < 0) return 0;
  return Math.floor(ms / 86_400_000);
}

const EU_COUNTRIES = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU",
  "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
]);

function normalizeOrderFromShopify(node: ShopifyOrderNode): {
  id: string;
  external_id: string;
  order_number: string;
  customer_name: string;
  customer_email: string;
  shipping_address_json: string;
  currency: string;
  subtotal_cents: number;
  fulfilled_at: string | null;
  delivered_at: string | null;
  tags_json: string;
  line_items_json: string;
} {
  const items: OrderLineItem[] = [];
  let fulfilledAt: string | null = null;
  let deliveredAt: string | null = null;

  for (const f of node.fulfillments) {
    if (!fulfilledAt || f.createdAt > fulfilledAt) fulfilledAt = f.createdAt;
    if (f.deliveredAt && (!deliveredAt || f.deliveredAt > deliveredAt)) deliveredAt = f.deliveredAt;
    for (const fli of f.fulfillmentLineItems.nodes) {
      items.push({
        fulfillment_line_item_id: fli.id,
        sku: fli.lineItem.sku || "",
        title: fli.lineItem.title,
        variant_title: fli.lineItem.variantTitle || "",
        quantity: fli.quantity,
        unit_price_cents: Math.round(
          Number.parseFloat(fli.lineItem.originalUnitPriceSet.shopMoney.amount || "0") * 100,
        ),
        tags: fli.lineItem.product?.tags || [],
      });
    }
  }

  return {
    id: `ord-${node.name.replace(/[^a-zA-Z0-9]/g, "")}`,
    external_id: node.id,
    order_number: node.name.startsWith("#") ? node.name : `#${node.name}`,
    customer_name: node.customer?.displayName || node.shippingAddress?.name || "",
    customer_email: node.email || node.customer?.email || "",
    shipping_address_json: JSON.stringify({
      name: node.shippingAddress?.name || node.customer?.displayName || "",
      street1: node.shippingAddress?.address1 || "",
      city: node.shippingAddress?.city || "",
      state: node.shippingAddress?.provinceCode || "",
      zip: node.shippingAddress?.zip || "",
      country: node.shippingAddress?.countryCodeV2 || "US",
    }),
    currency: node.currencyCode || node.subtotalPriceSet?.shopMoney.currencyCode || "USD",
    subtotal_cents: Math.round(
      Number.parseFloat(node.subtotalPriceSet?.shopMoney.amount || "0") * 100,
    ),
    fulfilled_at: fulfilledAt,
    delivered_at: deliveredAt || fulfilledAt,
    tags_json: JSON.stringify(node.tags || []),
    line_items_json: JSON.stringify(items),
  };
}

function serializeReturn(row: ReturnRow) {
  return {
    ...row,
    policy_reasons: safeJsonParse<string[]>(row.policy_reasons_json, []),
    requires_human_approval: Boolean(row.requires_human_approval),
    fraud_flag: Boolean(row.fraud_flag),
    shopify_synced: Boolean(row.shopify_synced),
  };
}

/**
 * What the shopper portal may show. The record also holds the team's side of a
 * return (fraud flags, inspection results, why a person declined it), so the
 * public routes answer with these fields only.
 */
function publicReturn(row: ReturnRow, verified: boolean) {
  // A return the policy declined by itself has the rule it broke as its first reason.
  const declinedByPolicy = row.status === "declined" && row.policy_verdict === "decline";
  return {
    rma_number: row.rma_number,
    order_number: row.order_number,
    status: row.status,
    resolution: row.resolution,
    currency: row.currency,
    shipping_fee_cents: row.shipping_fee_cents,
    bonus_credit_cents: row.bonus_credit_cents,
    net_payout_cents: row.net_payout_cents,
    verified,
    label_issued: Boolean(row.label_url),
    tracking_issued: Boolean(row.tracking_number),
    tracking_number: verified ? row.tracking_number : "",
    label_url: verified ? row.label_url : "",
    policy_reasons: declinedByPolicy ? safeJsonParse<string[]>(row.policy_reasons_json, []).slice(0, 1) : [],
  };
}

// ── Schemas ─────────────────────────────────────────────────────────

const ErrorSchema = z.object({ error: z.string() }).openapi("Error");

const ReturnItemSchema = z
  .object({
    id: z.string(),
    return_id: z.string(),
    fulfillment_line_item_id: z.string(),
    sku: z.string(),
    title: z.string(),
    variant_title: z.string(),
    quantity: z.number(),
    unit_price_cents: z.number(),
    exchange_variant_id: z.string(),
    exchange_variant_title: z.string(),
    tags_json: z.string(),
  })
  .openapi("ReturnItem");

const PublicReturnSchema = z
  .object({
    rma_number: z.string(),
    order_number: z.string(),
    status: z.enum(RETURN_STATUSES),
    resolution: z.enum(RETURN_RESOLUTIONS),
    currency: z.string(),
    shipping_fee_cents: z.number(),
    bonus_credit_cents: z.number(),
    net_payout_cents: z.number(),
    verified: z.boolean(),
    label_issued: z.boolean(),
    tracking_issued: z.boolean(),
    tracking_number: z.string(),
    label_url: z.string(),
    policy_reasons: z.array(z.string()),
  })
  .openapi("PublicReturn");

const ReturnSummarySchema = z
  .object({
    id: z.string(),
    rma_number: z.string(),
    external_id: z.string(),
    order_number: z.string(),
    source: z.string(),
    status: z.enum(RETURN_STATUSES),
    resolution: z.enum(RETURN_RESOLUTIONS),
    reason: z.enum(RETURN_REASONS),
    customer_name: z.string(),
    customer_email: z.string(),
    customer_note: z.string(),
    currency: z.string(),
    items_subtotal_cents: z.number(),
    shipping_fee_cents: z.number(),
    restocking_fee_cents: z.number(),
    bonus_credit_cents: z.number(),
    net_payout_cents: z.number(),
    policy_verdict: z.enum(POLICY_VERDICTS),
    policy_reasons: z.array(z.string()),
    requires_human_approval: z.boolean(),
    fraud_flag: z.boolean(),
    fraud_reason: z.string(),
    carrier: z.string(),
    service: z.string(),
    tracking_number: z.string(),
    tracking_url: z.string(),
    label_url: z.string(),
    label_cost_cents: z.number(),
    inspection_grade: z.enum(INSPECTION_GRADES),
    disposition: z.enum(DISPOSITIONS),
    inspection_notes: z.string(),
    shopify_synced: z.boolean(),
    resolved_at: z.string().nullable(),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .openapi("ReturnSummary");

// ── Dashboard Widgets ───────────────────────────────────────────────

widgets(app, async () => {
  const [pendingRow, resolvedStats, reasonRows, actionRows] = await Promise.all([
    get<{ cnt: number }>(
      "select count(*) as cnt from returns where status = 'requested' or requires_human_approval = 1",
    ),
    get<{ total_cents: number; retained_cents: number }>(
      `select
         coalesce(sum(items_subtotal_cents), 0) as total_cents,
         coalesce(sum(case when resolution in ('exchange', 'store_credit') then items_subtotal_cents else 0 end), 0) as retained_cents
       from returns where status not in ('declined', 'canceled')`,
    ),
    query<{ reason: string; cnt: number }>(
      "select reason, count(*) as cnt from returns group by reason order by cnt desc limit 6",
    ),
    query<{ id: string; rma_number: string; customer_name: string; status: string; items_subtotal_cents: number }>(
      `select id, rma_number, customer_name, status, items_subtotal_cents
       from returns
       where status in ('requested', 'received') or fraud_flag = 1
       order by fraud_flag desc, created_at desc
       limit 5`,
    ),
  ]);

  const retentionRate =
    resolvedStats && resolvedStats.total_cents > 0
      ? resolvedStats.retained_cents / resolvedStats.total_cents
      : 0;

  return [
    {
      key: "pending-review",
      kind: "metric",
      title: "Returns awaiting review",
      value: pendingRow?.cnt ?? 0,
      at: "/?status=requested",
      icon: "inbox",
      color: "amber",
    },
    {
      key: "revenue-retained-rate",
      kind: "metric",
      title: "Revenue retained",
      value: Number(retentionRate.toFixed(3)),
      format: "percent",
      at: "/analytics",
      icon: "bar-chart-3",
      color: "green",
    },
    {
      key: "returns-by-reason",
      kind: "breakdown",
      title: "Top return reasons",
      items: reasonRows.map((r) => ({ label: r.reason.replaceAll("_", " "), value: r.cnt })),
      at: "/analytics",
      icon: "package",
      color: "blue",
    },
    {
      key: "needs-action",
      kind: "list",
      title: "Needs action today",
      items: actionRows.map((r) => ({
        label: `${r.rma_number} · ${r.customer_name || "Customer"}`,
        meta: r.status.replaceAll("_", " "),
        at: `/returns/${r.id}`,
      })),
      at: "/",
      icon: "clipboard-list",
      color: "red",
    },
  ];
});

// ── Public Shopper Portal (SSR HTML + Public Lookup/Submit APIs) ────

app.get("/portal", async (c) => {
  const policy = await loadPolicy();
  return c.html(renderShopperPortalHtml(policy));
});

// The portal's browser code. Registered before `/portal/:rma`, which would
// otherwise read `app.js` as an RMA number.
app.get("/portal/app.js", (c) =>
  c.body(PORTAL_SCRIPT, 200, {
    "Content-Type": "text/javascript; charset=utf-8",
    "Cache-Control": "no-cache",
  }),
);

app.get("/portal/:rma", async (c) => {
  const policy = await loadPolicy();
  return c.html(renderShopperPortalHtml(policy, c.req.param("rma")));
});

app.openapi(
  createRoute({
    method: "post",
    path: "/api/portal/lookup",
    summary: "Verify a shopper order by order number and email for self-serve returns",
    request: {
      body: {
        content: {
          "application/json": {
            schema: z.object({
              order_number: z.string().min(1),
              email: z.string().email(),
            }),
          },
        },
      },
    },
    responses: {
      200: {
        description: "Verified order and short-lived portal session token",
        content: {
          "application/json": {
            schema: z.object({
              token: z.string(),
              order: z.object({
                id: z.string(),
                order_number: z.string(),
                customer_name: z.string(),
                customer_email: z.string(),
                currency: z.string(),
                delivered_at: z.string().nullable(),
                line_items: z.array(z.any()),
              }),
            }),
          },
        },
      },
      404: { description: "Order not found", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const { order_number, email } = c.req.valid("json");
    const cleanNum = order_number.trim().startsWith("#")
      ? order_number.trim()
      : `#${order_number.trim()}`;

    let order = await get<OrderRow>(
      "select * from orders where lower(order_number) = lower(?) and lower(customer_email) = lower(?)",
      [cleanNum, email.trim()],
    );

    // If not in local cache and Shopify is connected, pull live from Shopify Admin API.
    if (!order && (await isShopifyConnected(c.env))) {
      try {
        const shopifyOrder = await lookupOrderByNumber(c.env, cleanNum);
        const shopEmail = (shopifyOrder?.email || shopifyOrder?.customer?.email || "").toLowerCase();
        if (shopifyOrder && shopEmail === email.trim().toLowerCase()) {
          const norm = normalizeOrderFromShopify(shopifyOrder);
          await run(
            `insert into orders (id, external_id, order_number, customer_name, customer_email, shipping_address_json, currency, subtotal_cents, fulfilled_at, delivered_at, tags_json, line_items_json)
             values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             on conflict (order_number, lower(customer_email)) do update set
               external_id = excluded.external_id,
               line_items_json = excluded.line_items_json,
               delivered_at = excluded.delivered_at,
               updated_at = datetime('now')`,
            [
              norm.id, norm.external_id, norm.order_number, norm.customer_name, norm.customer_email,
              norm.shipping_address_json, norm.currency, norm.subtotal_cents, norm.fulfilled_at,
              norm.delivered_at, norm.tags_json, norm.line_items_json,
            ],
          );
          order = await get<OrderRow>(
            "select * from orders where lower(order_number) = lower(?) and lower(customer_email) = lower(?)",
            [cleanNum, email.trim()],
          );
        }
      } catch {
        // Fall through to standard 404 without leaking Shopify errors to public callers.
      }
    }

    if (!order) {
      return c.json({ error: "No matching order found for that order number and email." }, 404);
    }

    const token = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    await run(
      "insert into portal_sessions (token, order_id, customer_email, expires_at) values (?, ?, ?, ?)",
      [token, order.id, order.customer_email, expiresAt],
    );

    return c.json({
      token,
      order: {
        id: order.id,
        order_number: order.order_number,
        customer_name: order.customer_name,
        customer_email: order.customer_email,
        currency: order.currency,
        delivered_at: order.delivered_at,
        line_items: safeJsonParse<OrderLineItem[]>(order.line_items_json, []),
      },
    }, 200);
  },
);

const ALLOWED_UPLOAD_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

app.post("/api/portal/upload", async (c) => {
  const form = await c.req.formData().catch(() => null);
  if (!form) return c.json({ error: "Invalid multipart form data" }, 400);

  const token = String(form.get("token") || "");
  const file = form.get("file");
  if (!token || !(file instanceof File)) {
    return c.json({ error: "Verification token and image file are required." }, 400);
  }

  const sess = await get<{ token: string; order_id: string; customer_email: string; expires_at: string }>(
    "select * from portal_sessions where token = ?",
    [token],
  );
  if (!sess || new Date(sess.expires_at).getTime() < Date.now()) {
    return c.json({ error: "Portal session expired. Look up your order again." }, 401);
  }

  if (!ALLOWED_UPLOAD_MIMES.has(file.type)) {
    return c.json({ error: "Only JPEG, PNG, or WebP photos are accepted." }, 400);
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return c.json({ error: "Photo exceeds the 5 MB size limit." }, 400);
  }

  const uploadId = crypto.randomUUID();
  const bytes = new Uint8Array(await file.arrayBuffer());
  let fileKey = "";
  let dataUrl = "";

  if (c.env.UPLOADS) {
    fileKey = `returns/pending/${uploadId}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    await c.env.UPLOADS.put(fileKey, bytes, { httpMetadata: { contentType: file.type } });
  } else {
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    dataUrl = `data:${file.type};base64,${btoa(bin)}`;
  }

  await run(
    `insert into return_attachments (id, return_id, kind, filename, mime_type, size_bytes, file_key, data_url, uploaded_by)
     values (?, ?, 'customer_photo', ?, ?, ?, ?, ?, ?)`,
    [uploadId, `pending:${sess.token}`, file.name, file.type, file.size, fileKey, dataUrl, sess.customer_email],
  );

  return c.json({ upload_id: uploadId, filename: file.name, size_bytes: file.size });
});

app.openapi(
  createRoute({
    method: "post",
    path: "/api/portal/submit",
    summary: "Submit a shopper return request from the verified self-serve portal",
    request: {
      body: {
        content: {
          "application/json": {
            schema: z.object({
              token: z.string().min(1),
              reason: z.enum(RETURN_REASONS),
              resolution: z.enum(RETURN_RESOLUTIONS),
              customer_note: z.string().max(1000).optional().default(""),
              attachment_id: z.string().optional(),
              items: z
                .array(
                  z.object({
                    fulfillment_line_item_id: z.string().default(""),
                    sku: z.string().default(""),
                    title: z.string().min(1),
                    variant_title: z.string().default(""),
                    quantity: z.number().int().min(1).max(100),
                    unit_price_cents: z.number().int().min(0),
                    exchange_variant_title: z.string().default(""),
                    tags: z.array(z.string()).default([]),
                  }),
                )
                .min(1),
            }),
          },
        },
      },
    },
    responses: {
      200: { description: "Created return request", content: { "application/json": { schema: PublicReturnSchema } } },
      400: { description: "Invalid request", content: { "application/json": { schema: ErrorSchema } } },
      401: { description: "Invalid session", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const body = c.req.valid("json");
    const sess = await get<{ token: string; order_id: string; customer_email: string; expires_at: string }>(
      "select * from portal_sessions where token = ?",
      [body.token],
    );
    if (!sess || new Date(sess.expires_at).getTime() < Date.now()) {
      return c.json({ error: "Session expired. Please look up your order again." }, 401);
    }

    const order = await get<OrderRow>("select * from orders where id = ?", [sess.order_id]);
    if (!order) return c.json({ error: "Order record not found." }, 400);

    const policy = await loadPolicy();
    const prior90d = await countPriorReturns90d(order.customer_email);
    const itemsSubtotalCents = body.items.reduce(
      (sum, it) => sum + it.unit_price_cents * it.quantity,
      0,
    );
    const allTags = [
      ...safeJsonParse<string[]>(order.tags_json, []),
      ...body.items.flatMap((it) => it.tags),
    ];
    const shipAddr = safeJsonParse<{ country?: string }>(order.shipping_address_json, {});
    const isEuOrder = EU_COUNTRIES.has((shipAddr.country || "").toUpperCase());

    const evalRes = evaluateReturnPolicy(policy, {
      itemsSubtotalCents,
      daysSinceDelivery: daysBetween(order.delivered_at || order.fulfilled_at),
      reason: body.reason,
      resolution: body.resolution,
      itemTags: allTags,
      hasPhoto: Boolean(body.attachment_id),
      priorReturns90d: prior90d,
      isEuOrder,
    });

    const id = crypto.randomUUID();
    const rmaNumber = await nextRmaNumber(order.order_number);
    const effectiveResolution: ReturnResolution =
      evalRes.verdict === "keep_item" ? "keep_item" : body.resolution;
    const initialStatus =
      evalRes.verdict === "decline"
        ? "declined"
        : evalRes.verdict === "auto_approve" || evalRes.verdict === "keep_item"
          ? "approved"
          : "requested";

    await run(
      `insert into returns (
         id, rma_number, order_id, order_number, source, status, resolution, reason,
         customer_name, customer_email, customer_note, currency,
         items_subtotal_cents, shipping_fee_cents, restocking_fee_cents, bonus_credit_cents, net_payout_cents,
         policy_verdict, policy_reasons_json, requires_human_approval, fraud_flag, fraud_reason,
         disposition, created_by
       ) values (?, ?, ?, ?, 'portal', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, rmaNumber, order.id, order.order_number, initialStatus, effectiveResolution, body.reason,
        order.customer_name, order.customer_email, body.customer_note, order.currency,
        itemsSubtotalCents, evalRes.shippingFeeCents, evalRes.restockingFeeCents,
        evalRes.bonusCreditCents, evalRes.netPayoutCents,
        evalRes.verdict, JSON.stringify(evalRes.reasons),
        evalRes.requiresHumanApproval ? 1 : 0,
        evalRes.fraudFlag ? 1 : 0, evalRes.fraudReason,
        evalRes.verdict === "keep_item" ? "keep_item" : "pending",
        order.customer_email,
      ],
    );

    for (const it of body.items) {
      await run(
        `insert into return_items (id, return_id, fulfillment_line_item_id, sku, title, variant_title, quantity, unit_price_cents, exchange_variant_title, tags_json)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(), id, it.fulfillment_line_item_id, it.sku, it.title, it.variant_title,
          it.quantity, it.unit_price_cents, it.exchange_variant_title, JSON.stringify(it.tags),
        ],
      );
    }

    if (body.attachment_id) {
      await run(
        "update return_attachments set return_id = ? where id = ? and return_id = ?",
        [id, body.attachment_id, `pending:${sess.token}`],
      );
    }

    await recordEvent(
      id,
      "shopper",
      order.customer_name || order.customer_email,
      "return_submitted",
      `Submitted via shopper portal (${effectiveResolution}, verdict: ${evalRes.verdict}).`,
      { reasons: evalRes.reasons },
    );

    await run("delete from portal_sessions where token = ?", [sess.token]);
    const created = await get<ReturnRow>("select * from returns where id = ?", [id]);
    return c.json(publicReturn(created!, true), 200);
  },
);

app.openapi(
  createRoute({
    method: "get",
    path: "/api/portal/status/{rma}",
    summary: "Read public return status by RMA number (carrier label URL requires matching email)",
    request: {
      params: z.object({ rma: z.string().min(1) }),
      query: z.object({ email: z.string().optional() }),
    },
    responses: {
      200: {
        description: "Public RMA status (no PII unless email matches)",
        content: {
          "application/json": {
            schema: PublicReturnSchema,
          },
        },
      },
      404: { description: "Not found", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const rma = decodeURIComponent(c.req.valid("param").rma).trim();
    const email = (c.req.valid("query").email || "").trim().toLowerCase();
    const row = await get<ReturnRow>(
      "select * from returns where lower(rma_number) = lower(?) or lower(rma_number) = lower(?)",
      [rma, rma.startsWith("#") ? rma : `#${rma}`],
    );
    if (!row) return c.json({ error: "Return not found." }, 404);
    const verified = Boolean(email && email === row.customer_email.toLowerCase());
    return c.json(publicReturn(row, verified), 200);
  },
);

// ── Merchant Returns Queue & Record Routes ──────────────────────────

app.openapi(
  createRoute({
    method: "get",
    path: "/api/returns",
    summary: "List returns (paginated, filterable by status, resolution, approval, fraud, search)",
    request: {
      query: PageQuery.extend({
        status: z.string().optional(),
        resolution: z.string().optional(),
        needs_approval: z.string().optional(),
        fraud_only: z.string().optional(),
      }),
    },
    responses: {
      200: pagedResponse("items", ReturnSummarySchema),
    },
  }),
  async (c) => {
    const q = c.req.valid("query");
    const { page, limit, offset, search } = pageParams(q);

    const where: string[] = [];
    const params: unknown[] = [];

    if (q.status && q.status !== "all") {
      where.push("status = ?");
      params.push(q.status);
    }
    if (q.resolution && q.resolution !== "all") {
      where.push("resolution = ?");
      params.push(q.resolution);
    }
    if (q.needs_approval === "true") {
      where.push("requires_human_approval = 1 and status in ('requested', 'received', 'inspected')");
    }
    if (q.fraud_only === "true") {
      where.push("fraud_flag = 1");
    }
    if (search) {
      where.push(
        "(lower(rma_number) like ? or lower(order_number) like ? or lower(customer_name) like ? or lower(customer_email) like ? or lower(tracking_number) like ?)",
      );
      const pat = `%${search.toLowerCase()}%`;
      params.push(pat, pat, pat, pat, pat);
    }

    const clause = where.length ? `where ${where.join(" and ")}` : "";
    const countRow = await get<{ total: number }>(`select count(*) as total from returns ${clause}`, params);
    const rows = await query<ReturnRow>(
      `select * from returns ${clause} order by fraud_flag desc, requires_human_approval desc, created_at desc limit ? offset ?`,
      [...params, limit, offset],
    );

    return c.json({
      items: rows.map(serializeReturn),
      total: countRow?.total ?? 0,
      page,
      limit,
    }, 200);
  },
);

app.openapi(
  createRoute({
    method: "post",
    path: "/api/returns",
    summary: "Create a return from an order (merchant or support agent) and run policy triage",
    request: {
      body: {
        content: {
          "application/json": {
            schema: z.object({
              order_number: z.string().min(1),
              customer_name: z.string().default(""),
              customer_email: z.string().email(),
              reason: z.enum(RETURN_REASONS),
              resolution: z.enum(RETURN_RESOLUTIONS),
              customer_note: z.string().default(""),
              currency: z.string().default("USD"),
              days_since_delivery: z.number().int().min(0).default(7),
              is_eu_order: z.boolean().default(false),
              items: z
                .array(
                  z.object({
                    fulfillment_line_item_id: z.string().default(""),
                    sku: z.string().default(""),
                    title: z.string().min(1),
                    variant_title: z.string().default(""),
                    quantity: z.number().int().min(1).default(1),
                    unit_price_cents: z.number().int().min(0),
                    exchange_variant_title: z.string().default(""),
                    tags: z.array(z.string()).default([]),
                  }),
                )
                .min(1),
            }),
          },
        },
      },
    },
    responses: {
      201: { description: "Created return", content: { "application/json": { schema: ReturnSummarySchema } } },
    },
  }),
  async (c) => {
    const body = c.req.valid("json");
    const policy = await loadPolicy();
    const actor = actorFromContext(c);
    const cleanOrderNum = body.order_number.startsWith("#") ? body.order_number : `#${body.order_number}`;
    const prior90d = await countPriorReturns90d(body.customer_email);
    const itemsSubtotalCents = body.items.reduce((s, it) => s + it.unit_price_cents * it.quantity, 0);

    const evalRes = evaluateReturnPolicy(policy, {
      itemsSubtotalCents,
      daysSinceDelivery: body.days_since_delivery,
      reason: body.reason,
      resolution: body.resolution,
      itemTags: body.items.flatMap((it) => it.tags),
      hasPhoto: false,
      priorReturns90d: prior90d,
      isEuOrder: body.is_eu_order,
    });

    const id = crypto.randomUUID();
    const rmaNumber = await nextRmaNumber(cleanOrderNum);
    const source = actor.type === "agent" ? "support_agent" : "manual";
    const effResolution: ReturnResolution =
      evalRes.verdict === "keep_item" ? "keep_item" : body.resolution;

    // Agent-created returns always start as `requested` when policy flags human review.
    const status =
      evalRes.verdict === "decline"
        ? "declined"
        : evalRes.requiresHumanApproval
          ? "requested"
          : "approved";

    await run(
      `insert into returns (
         id, rma_number, order_number, source, status, resolution, reason,
         customer_name, customer_email, customer_note, currency,
         items_subtotal_cents, shipping_fee_cents, restocking_fee_cents, bonus_credit_cents, net_payout_cents,
         policy_verdict, policy_reasons_json, requires_human_approval, fraud_flag, fraud_reason,
         disposition, created_by
       ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, rmaNumber, cleanOrderNum, source, status, effResolution, body.reason,
        body.customer_name, body.customer_email, body.customer_note, body.currency,
        itemsSubtotalCents, evalRes.shippingFeeCents, evalRes.restockingFeeCents,
        evalRes.bonusCreditCents, evalRes.netPayoutCents,
        evalRes.verdict, JSON.stringify(evalRes.reasons),
        evalRes.requiresHumanApproval ? 1 : 0,
        evalRes.fraudFlag ? 1 : 0, evalRes.fraudReason,
        evalRes.verdict === "keep_item" ? "keep_item" : "pending",
        actor.label,
      ],
    );

    for (const it of body.items) {
      await run(
        `insert into return_items (id, return_id, fulfillment_line_item_id, sku, title, variant_title, quantity, unit_price_cents, exchange_variant_title, tags_json)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(), id, it.fulfillment_line_item_id, it.sku, it.title, it.variant_title,
          it.quantity, it.unit_price_cents, it.exchange_variant_title, JSON.stringify(it.tags),
        ],
      );
    }

    await recordEvent(
      id,
      actor.type,
      actor.label,
      "return_created",
      `Created ${rmaNumber} (${effResolution}, verdict: ${evalRes.verdict}).`,
      { reasons: evalRes.reasons },
    );

    const row = await get<ReturnRow>("select * from returns where id = ?", [id]);
    return c.json(serializeReturn(row!), 201);
  },
);

app.openapi(
  createRoute({
    method: "get",
    path: "/api/returns/{id}",
    summary: "Get full return detail including line items, attachments, audit events, and customer 90-day count",
    request: { params: z.object({ id: z.string() }) },
    responses: {
      200: {
        description: "Return detail",
        content: {
          "application/json": {
            schema: z.object({
              return: ReturnSummarySchema,
              items: z.array(ReturnItemSchema),
              attachments: z.array(z.any()),
              events: z.array(z.any()),
              prior_returns_90d: z.number(),
            }),
          },
        },
      },
      404: { description: "Not found", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const row = await get<ReturnRow>("select * from returns where id = ?", [id]);
    if (!row) return c.json({ error: "Return not found." }, 404);

    const [items, attachments, events, prior90d] = await Promise.all([
      query<ReturnItemRow>("select * from return_items where return_id = ?", [id]),
      query<ReturnAttachmentRow>(
        "select id, return_id, kind, filename, mime_type, size_bytes, file_key, uploaded_by, created_at from return_attachments where return_id = ? order by created_at desc",
        [id],
      ),
      query<ReturnEventRow>("select * from return_events where return_id = ? order by created_at desc", [id]),
      countPriorReturns90d(row.customer_email, id),
    ]);

    return c.json({
      return: serializeReturn(row),
      items,
      attachments,
      events,
      prior_returns_90d: prior90d,
    }, 200);
  },
);

app.openapi(
  createRoute({
    method: "patch",
    path: "/api/returns/{id}",
    summary: "Partially update return resolution, notes, or tracking details",
    request: {
      params: z.object({ id: z.string() }),
      body: {
        content: {
          "application/json": {
            schema: z.object({
              resolution: z.enum(RETURN_RESOLUTIONS).optional(),
              customer_note: z.string().optional(),
              inspection_notes: z.string().optional(),
              carrier: z.string().optional(),
              tracking_number: z.string().optional(),
              tracking_url: z.string().optional(),
              label_url: z.string().optional(),
            }),
          },
        },
      },
    },
    responses: {
      200: { description: "Updated return", content: { "application/json": { schema: ReturnSummarySchema } } },
      404: { description: "Not found", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const existing = await get<ReturnRow>("select * from returns where id = ?", [id]);
    if (!existing) return c.json({ error: "Return not found." }, 404);

    const policy = await loadPolicy();
    const nextResolution = body.resolution ?? existing.resolution;
    let bonusCredit = existing.bonus_credit_cents;
    let shippingFee = existing.shipping_fee_cents;
    let restockingFee = existing.restocking_fee_cents;

    if (body.resolution && body.resolution !== existing.resolution) {
      const prior90d = await countPriorReturns90d(existing.customer_email, id);
      const reval = evaluateReturnPolicy(policy, {
        itemsSubtotalCents: existing.items_subtotal_cents,
        daysSinceDelivery: 5,
        reason: existing.reason,
        resolution: nextResolution,
        itemTags: [],
        hasPhoto: false,
        priorReturns90d: prior90d,
      });
      bonusCredit = reval.bonusCreditCents;
      shippingFee = reval.shippingFeeCents;
      restockingFee = reval.restockingFeeCents;
    }

    const netPayout = Math.max(
      0,
      existing.items_subtotal_cents + bonusCredit - shippingFee - restockingFee,
    );

    await run(
      `update returns set
         resolution = ?, customer_note = ?, inspection_notes = ?,
         carrier = ?, tracking_number = ?, tracking_url = ?, label_url = ?,
         bonus_credit_cents = ?, shipping_fee_cents = ?, restocking_fee_cents = ?, net_payout_cents = ?,
         updated_at = datetime('now')
       where id = ?`,
      [
        nextResolution,
        body.customer_note ?? existing.customer_note,
        body.inspection_notes ?? existing.inspection_notes,
        body.carrier ?? existing.carrier,
        body.tracking_number ?? existing.tracking_number,
        body.tracking_url ?? existing.tracking_url,
        body.label_url ?? existing.label_url,
        bonusCredit, shippingFee, restockingFee, netPayout, id,
      ],
    );

    const actor = actorFromContext(c);
    await recordEvent(id, actor.type, actor.label, "return_updated", `Updated fields on ${existing.rma_number}.`, body);
    const fresh = await get<ReturnRow>("select * from returns where id = ?", [id]);
    return c.json(serializeReturn(fresh!), 200);
  },
);

app.openapi(
  createRoute({
    method: "post",
    path: "/api/returns/{id}/approve",
    summary: "Approve a return request (syncs to Shopify Admin API when connected)",
    request: {
      params: z.object({ id: z.string() }),
      body: {
        content: {
          "application/json": {
            schema: z.object({ note: z.string().optional(), sync_shopify: z.boolean().default(true) }).optional(),
          },
        },
      },
    },
    responses: {
      200: { description: "Approved return", content: { "application/json": { schema: ReturnSummarySchema } } },
      403: { description: "Human approval required", content: { "application/json": { schema: ErrorSchema } } },
      404: { description: "Not found", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const body = (await c.req.json().catch(() => ({}))) as { note?: string; sync_shopify?: boolean };
    const existing = await get<ReturnRow>("select * from returns where id = ?", [id]);
    if (!existing) return c.json({ error: "Return not found." }, 404);

    if ((existing.requires_human_approval || existing.fraud_flag) && !isHumanOperator(c)) {
      return c.json(
        { error: "This return requires a signed-in human operator to approve (fraud flag or policy review hold)." },
        403,
      );
    }

    let externalId = existing.external_id;
    let rfoId = existing.reverse_fulfillment_order_id;
    let synced = existing.shopify_synced;
    let syncNote = "";

    if (body.sync_shopify !== false && (await isShopifyConnected(c.env))) {
      try {
        if (externalId) {
          const res = await approveShopifyReturnRequest(c.env, externalId);
          if (res.ok) {
            synced = 1;
            syncNote = " Approved in Shopify Admin.";
          }
        } else if (existing.order_id) {
          const order = await get<OrderRow>("select * from orders where id = ?", [existing.order_id]);
          const items = await query<ReturnItemRow>("select * from return_items where return_id = ?", [id]);
          const linkedItems = items.filter((it) => it.fulfillment_line_item_id.startsWith("gid://"));
          if (order?.external_id?.startsWith("gid://") && linkedItems.length > 0) {
            const policy = await loadPolicy();
            const created = await createShopifyReturn(c.env, {
              orderId: order.external_id,
              currency: existing.currency,
              shippingFeeCents: existing.shipping_fee_cents,
              restockingFeePct: existing.restocking_fee_cents > 0 ? policy.restocking_fee_pct : 0,
              items: linkedItems.map((it) => ({
                fulfillmentLineItemId: it.fulfillment_line_item_id,
                quantity: it.quantity,
                reasonNote: existing.customer_note,
              })),
            });
            if (created.ok && created.returnId) {
              externalId = created.returnId;
              rfoId = created.reverseFulfillmentOrderId || "";
              synced = 1;
              syncNote = ` Created in Shopify (${created.rmaName || created.returnId}).`;
            }
          }
        }
      } catch (err) {
        syncNote = ` (Shopify sync skipped: ${err instanceof Error ? err.message : "error"})`;
      }
    }

    await run(
      `update returns set
         status = 'approved', requires_human_approval = 0,
         external_id = ?, reverse_fulfillment_order_id = ?, shopify_synced = ?,
         updated_at = datetime('now')
       where id = ?`,
      [externalId, rfoId, synced, id],
    );

    const actor = actorFromContext(c);
    await recordEvent(
      id,
      actor.type,
      actor.label,
      "return_approved",
      `Approved return ${existing.rma_number}.${body.note ? ` Note: ${body.note}` : ""}${syncNote}`,
    );

    const fresh = await get<ReturnRow>("select * from returns where id = ?", [id]);
    return c.json(serializeReturn(fresh!), 200);
  },
);

app.openapi(
  createRoute({
    method: "post",
    path: "/api/returns/{id}/decline",
    summary: "Decline a return request with an explicit policy reason",
    request: {
      params: z.object({ id: z.string() }),
      body: {
        content: {
          "application/json": {
            schema: z.object({
              reason: z.enum(["RETURN_PERIOD_ENDED", "FINAL_SALE", "OTHER"]).default("OTHER"),
              note: z.string().min(1),
            }),
          },
        },
      },
    },
    responses: {
      200: { description: "Declined return", content: { "application/json": { schema: ReturnSummarySchema } } },
      403: { description: "Human operator required", content: { "application/json": { schema: ErrorSchema } } },
      404: { description: "Not found", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    if (!isHumanOperator(c)) {
      return c.json({ error: "Declining a customer return requires a signed-in human operator." }, 403);
    }

    const existing = await get<ReturnRow>("select * from returns where id = ?", [id]);
    if (!existing) return c.json({ error: "Return not found." }, 404);

    if (existing.external_id && (await isShopifyConnected(c.env))) {
      await declineShopifyReturnRequest(c.env, existing.external_id, body.reason, body.note).catch(() => null);
    }

    const reasons = [...safeJsonParse<string[]>(existing.policy_reasons_json, []), `Declined: ${body.note}`];
    await run(
      `update returns set
         status = 'declined', requires_human_approval = 0,
         policy_reasons_json = ?, net_payout_cents = 0,
         resolved_at = datetime('now'), updated_at = datetime('now')
       where id = ?`,
      [JSON.stringify(reasons), id],
    );

    const actor = actorFromContext(c);
    await recordEvent(id, actor.type, actor.label, "return_declined", `Declined (${body.reason}): ${body.note}`);
    const fresh = await get<ReturnRow>("select * from returns where id = ?", [id]);
    return c.json(serializeReturn(fresh!), 200);
  },
);

app.openapi(
  createRoute({
    method: "post",
    path: "/api/returns/{id}/label",
    summary: "Generate a prepaid return shipping label via EasyPost or Shippo, or record manual tracking",
    request: {
      params: z.object({ id: z.string() }),
      body: {
        content: {
          "application/json": {
            schema: z.object({
              provider: z.enum(["easypost", "shippo", "manual"]).optional(),
              carrier: z.string().optional(),
              service: z.string().optional(),
              tracking_number: z.string().optional(),
              tracking_url: z.string().optional(),
              label_url: z.string().optional(),
              label_cost_cents: z.number().int().min(0).optional(),
              weight_oz: z.number().min(1).max(1600).default(16),
            }),
          },
        },
      },
    },
    responses: {
      200: { description: "Updated return with label", content: { "application/json": { schema: ReturnSummarySchema } } },
      400: { description: "Carrier error", content: { "application/json": { schema: ErrorSchema } } },
      404: { description: "Not found", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const existing = await get<ReturnRow>("select * from returns where id = ?", [id]);
    if (!existing) return c.json({ error: "Return not found." }, 404);

    const policy = await loadPolicy();
    const provider = body.provider ?? policy.carrier_provider;
    let carrier = body.carrier || "";
    let service = body.service || "";
    let trackingNumber = body.tracking_number || "";
    let trackingUrl = body.tracking_url || "";
    let labelUrl = body.label_url || "";
    let labelCostCents = body.label_cost_cents ?? 0;

    if (provider !== "manual" && !trackingNumber) {
      const order = existing.order_id
        ? await get<OrderRow>("select * from orders where id = ?", [existing.order_id])
        : null;
      const addr = safeJsonParse<Record<string, string>>(order?.shipping_address_json, {});
      try {
        const bought = await buyReturnLabel(c.env, provider, {
          reference: existing.rma_number,
          warehouse: {
            name: policy.warehouse_name,
            street1: policy.warehouse_street1,
            city: policy.warehouse_city,
            state: policy.warehouse_state,
            zip: policy.warehouse_zip,
            country: policy.warehouse_country,
          },
          customer: {
            name: addr.name || existing.customer_name || "Customer",
            street1: addr.street1 || "100 Main St",
            city: addr.city || "Austin",
            state: addr.state || "TX",
            zip: addr.zip || "78701",
            country: addr.country || "US",
          },
          weightOz: body.weight_oz,
        });
        carrier = bought.carrier;
        service = bought.service;
        trackingNumber = bought.trackingNumber;
        trackingUrl = bought.trackingUrl;
        labelUrl = bought.labelUrl;
        labelCostCents = bought.rateCents;
      } catch (err) {
        return c.json(
          { error: err instanceof Error ? err.message : "Failed to purchase return label." },
          400,
        );
      }
    } else if (!trackingNumber) {
      return c.json({ error: "Provide a tracking number for manual labels, or connect EasyPost/Shippo." }, 400);
    }

    if (existing.reverse_fulfillment_order_id && (await isShopifyConnected(c.env))) {
      await attachReverseDelivery(c.env, {
        reverseFulfillmentOrderId: existing.reverse_fulfillment_order_id,
        trackingNumber,
        trackingUrl: trackingUrl || undefined,
        labelUrl: labelUrl || undefined,
      }).catch(() => null);
    }

    const nextStatus = existing.status === "requested" || existing.status === "approved" ? "in_transit" : existing.status;
    await run(
      `update returns set
         status = ?, carrier = ?, service = ?, tracking_number = ?, tracking_url = ?, label_url = ?, label_cost_cents = ?,
         updated_at = datetime('now')
       where id = ?`,
      [nextStatus, carrier, service, trackingNumber, trackingUrl, labelUrl, labelCostCents, id],
    );

    const actor = actorFromContext(c);
    await recordEvent(
      id,
      actor.type,
      actor.label,
      "label_issued",
      `Return label issued (${carrier || provider} ${trackingNumber}).`,
      { provider, carrier, service, trackingNumber, labelCostCents },
    );

    const fresh = await get<ReturnRow>("select * from returns where id = ?", [id]);
    return c.json(serializeReturn(fresh!), 200);
  },
);

app.openapi(
  createRoute({
    method: "post",
    path: "/api/returns/{id}/inspect",
    summary: "Record warehouse receiving, physical condition grade, and inventory disposition",
    request: {
      params: z.object({ id: z.string() }),
      body: {
        content: {
          "application/json": {
            schema: z.object({
              grade: z.enum(INSPECTION_GRADES),
              disposition: z.enum(DISPOSITIONS),
              notes: z.string().default(""),
            }),
          },
        },
      },
    },
    responses: {
      200: { description: "Inspected return", content: { "application/json": { schema: ReturnSummarySchema } } },
      404: { description: "Not found", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const existing = await get<ReturnRow>("select * from returns where id = ?", [id]);
    if (!existing) return c.json({ error: "Return not found." }, 404);

    const isFraud = body.grade === "wrong_item_fraud";
    const fraudFlag = isFraud ? 1 : existing.fraud_flag;
    const fraudReason = isFraud
      ? body.notes || "Warehouse inspection flagged wrong item / return switch fraud."
      : existing.fraud_reason;
    const requiresHuman = isFraud ? 1 : existing.requires_human_approval;

    await run(
      `update returns set
         status = 'inspected', inspection_grade = ?, disposition = ?, inspection_notes = ?,
         fraud_flag = ?, fraud_reason = ?, requires_human_approval = ?,
         updated_at = datetime('now')
       where id = ?`,
      [body.grade, body.disposition, body.notes, fraudFlag, fraudReason, requiresHuman, id],
    );

    const actor = actorFromContext(c);
    await recordEvent(
      id,
      actor.type,
      actor.label,
      "warehouse_inspected",
      `Inspected as ${body.grade.replaceAll("_", " ")} -> ${body.disposition}.${body.notes ? ` ${body.notes}` : ""}`,
      body,
    );

    const fresh = await get<ReturnRow>("select * from returns where id = ?", [id]);
    return c.json(serializeReturn(fresh!), 200);
  },
);

app.openapi(
  createRoute({
    method: "post",
    path: "/api/returns/{id}/resolve",
    summary: "Complete a return (refund, store credit, exchange, or keep-item). Enforces human sign-off for high-value cash refunds and fraud flags.",
    request: {
      params: z.object({ id: z.string() }),
      body: {
        content: {
          "application/json": {
            schema: z.object({
              resolution: z.enum(RETURN_RESOLUTIONS).optional(),
              note: z.string().optional(),
            }).optional(),
          },
        },
      },
    },
    responses: {
      200: { description: "Resolved return", content: { "application/json": { schema: ReturnSummarySchema } } },
      403: { description: "Human sign-off required", content: { "application/json": { schema: ErrorSchema } } },
      404: { description: "Not found", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const body = (await c.req.json().catch(() => ({}))) as { resolution?: ReturnResolution; note?: string };
    const existing = await get<ReturnRow>("select * from returns where id = ?", [id]);
    if (!existing) return c.json({ error: "Return not found." }, 404);

    const policy = await loadPolicy();
    const resolution = body.resolution ?? existing.resolution;
    const isHighValueRefund =
      resolution === "refund" &&
      policy.auto_approve_max_cents > 0 &&
      existing.items_subtotal_cents > policy.auto_approve_max_cents;

    if ((isHighValueRefund || existing.fraud_flag || existing.requires_human_approval) && !isHumanOperator(c)) {
      return c.json(
        { error: "Resolving a high-value cash refund or fraud-flagged return requires a signed-in human operator." },
        403,
      );
    }

    if (existing.external_id && (await isShopifyConnected(c.env))) {
      await closeShopifyReturn(c.env, existing.external_id).catch(() => null);
    }

    await run(
      `update returns set
         status = 'resolved', resolution = ?, requires_human_approval = 0,
         resolved_at = datetime('now'), updated_at = datetime('now')
       where id = ?`,
      [resolution, id],
    );

    const actor = actorFromContext(c);
    await recordEvent(
      id,
      actor.type,
      actor.label,
      "return_resolved",
      `Resolved via ${resolution.replaceAll("_", " ")} (net ${(existing.net_payout_cents / 100).toFixed(2)} ${existing.currency}).${body.note ? ` ${body.note}` : ""}`,
    );

    const fresh = await get<ReturnRow>("select * from returns where id = ?", [id]);
    return c.json(serializeReturn(fresh!), 200);
  },
);

app.post("/api/returns/:id/attachments", async (c) => {
  const { id } = c.req.param();
  const existing = await get<ReturnRow>("select * from returns where id = ?", [id]);
  if (!existing) return c.json({ error: "Return not found." }, 404);

  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  const kindRaw = String(form?.get("kind") || "inspection_photo");
  const kind =
    kindRaw === "customer_photo" || kindRaw === "label_pdf" || kindRaw === "evidence_packet"
      ? kindRaw
      : "inspection_photo";
  if (!(file instanceof File)) return c.json({ error: "Upload a photo file under the `file` field." }, 400);
  if (file.size > 4 * 1024 * 1024) return c.json({ error: "File exceeds 4 MB limit." }, 400);
  if (!/^image\/(jpeg|png|webp)$|^application\/pdf$/.test(file.type)) {
    return c.json({ error: "Only JPEG, PNG, WebP, or PDF files are supported." }, 400);
  }

  const uploadId = crypto.randomUUID();
  const bytes = new Uint8Array(await file.arrayBuffer());
  let fileKey = "";
  let dataUrl = "";
  if (c.env.UPLOADS) {
    fileKey = `returns/${id}/${uploadId}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    await c.env.UPLOADS.put(fileKey, bytes, { httpMetadata: { contentType: file.type } });
  } else {
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    dataUrl = `data:${file.type};base64,${btoa(bin)}`;
  }

  const actor = actorFromContext(c);
  await run(
    `insert into return_attachments (id, return_id, kind, filename, mime_type, size_bytes, file_key, data_url, uploaded_by)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [uploadId, id, kind, file.name, file.type, file.size, fileKey, dataUrl, actor.label],
  );
  await recordEvent(id, actor.type, actor.label, "attachment_uploaded", `Uploaded ${file.name} (${kind.replaceAll("_", " ")}).`);

  return c.json({ id: uploadId, filename: file.name, kind, mime_type: file.type, size_bytes: file.size }, 201);
});

app.get("/api/returns/:id/attachments/:attId", async (c) => {
  const { id, attId } = c.req.param();
  const row = await get<ReturnAttachmentRow>(
    "select * from return_attachments where id = ? and return_id = ?",
    [attId, id],
  );
  if (!row) return c.json({ error: "Attachment not found." }, 404);

  if (row.file_key && c.env.UPLOADS) {
    const obj = await c.env.UPLOADS.get(row.file_key);
    if (!obj) return c.json({ error: "File missing from storage." }, 404);
    return new Response(obj.body, {
      headers: { "Content-Type": row.mime_type, "Cache-Control": "private, max-age=300" },
    });
  }
  if (row.data_url) {
    const comma = row.data_url.indexOf(",");
    const raw = atob(row.data_url.slice(comma + 1));
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new Response(bytes, {
      headers: { "Content-Type": row.mime_type, "Cache-Control": "private, max-age=300" },
    });
  }
  return c.json({ error: "Attachment payload unavailable." }, 404);
});

app.openapi(
  createRoute({
    method: "get",
    path: "/api/returns/{id}/evidence-packet",
    summary: "Export a chargeback-ready evidence packet (JSON or printable HTML) for OpenDisputes or card issuers",
    request: {
      params: z.object({ id: z.string() }),
      query: z.object({ format: z.enum(["json", "html"]).default("json") }),
    },
    responses: {
      200: {
        description: "Chargeback evidence packet",
        content: {
          "application/json": { schema: z.any() },
          "text/html": { schema: z.string() },
        },
      },
      404: { description: "Not found", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const { format } = c.req.valid("query");
    const ret = await get<ReturnRow>("select * from returns where id = ?", [id]);
    if (!ret) return c.json({ error: "Return not found." }, 404);

    const [policy, items, attachments, events, prior90d] = await Promise.all([
      loadPolicy(),
      query<ReturnItemRow>("select * from return_items where return_id = ?", [id]),
      query<ReturnAttachmentRow>(
        "select id, return_id, kind, filename, mime_type, size_bytes, file_key, uploaded_by, created_at from return_attachments where return_id = ?",
        [id],
      ),
      query<ReturnEventRow>("select * from return_events where return_id = ? order by created_at asc", [id]),
      countPriorReturns90d(ret.customer_email, id),
    ]);

    if (format === "html") {
      return c.html(
        renderEvidencePacketHtml({ policy, ret, items, attachments, events, priorReturns90d: prior90d }),
        200,
      );
    }

    return c.json({
      generated_at: new Date().toISOString(),
      merchant_name: policy.merchant_name,
      refund_policy_url: policy.refund_policy_url,
      rma_number: ret.rma_number,
      order_number: ret.order_number,
      customer: {
        name: ret.customer_name,
        email: ret.customer_email,
        prior_returns_90d: prior90d,
      },
      return_record: serializeReturn(ret),
      items,
      attachments: attachments.map((a) => ({
        id: a.id,
        kind: a.kind,
        filename: a.filename,
        mime_type: a.mime_type,
        size_bytes: a.size_bytes,
        download_path: `/api/returns/${id}/attachments/${a.id}`,
      })),
      audit_trail: events,
    }, 200);
  },
);

// ── Policy Rules & Live Rule Simulator ──────────────────────────────

app.openapi(
  createRoute({
    method: "get",
    path: "/api/policy",
    summary: "Read active return policy, fees, incentives, and warehouse settings",
    responses: {
      200: { description: "Policy config", content: { "application/json": { schema: z.any() } } },
    },
  }),
  async (c) => c.json(await loadPolicy(), 200),
);

app.openapi(
  createRoute({
    method: "put",
    path: "/api/policy",
    summary: "Update return policy rules, approval thresholds, branding, and warehouse address",
    request: {
      body: {
        content: {
          "application/json": {
            schema: z.object({
              merchant_name: z.string().min(1).optional(),
              currency: z.string().min(3).max(3).optional(),
              return_window_days: z.number().int().min(1).max(365).optional(),
              eu_withdrawal_floor_days: z.number().int().min(0).max(90).optional(),
              store_credit_bonus_pct: z.number().int().min(0).max(50).optional(),
              return_shipping_fee_cents: z.number().int().min(0).max(50_000).optional(),
              restocking_fee_pct: z.number().int().min(0).max(50).optional(),
              auto_approve_max_cents: z.number().int().min(0).max(1_000_000).optional(),
              keep_item_max_cents: z.number().int().min(0).max(50_000).optional(),
              repeat_returner_limit_90d: z.number().int().min(0).max(50).optional(),
              require_photo_reasons: z.array(z.enum(RETURN_REASONS)).optional(),
              excluded_tags: z.array(z.string()).optional(),
              free_shipping_resolutions: z.array(z.enum(RETURN_RESOLUTIONS)).optional(),
              portal_headline: z.string().optional(),
              portal_instructions: z.string().optional(),
              warehouse_name: z.string().optional(),
              warehouse_street1: z.string().optional(),
              warehouse_city: z.string().optional(),
              warehouse_state: z.string().optional(),
              warehouse_zip: z.string().optional(),
              warehouse_country: z.string().optional(),
              carrier_provider: z.enum(["easypost", "shippo", "manual"]).optional(),
              refund_policy_url: z.string().optional(),
            }),
          },
        },
      },
    },
    responses: {
      200: { description: "Updated policy", content: { "application/json": { schema: z.any() } } },
      403: { description: "Human admin required", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    if (!isHumanOperator(c)) {
      return c.json({ error: "Changing return policy rules requires a human operator." }, 403);
    }
    const body = c.req.valid("json");
    const cur = await loadPolicy();

    await run(
      `update settings set
         merchant_name = ?, currency = ?, return_window_days = ?, eu_withdrawal_floor_days = ?,
         store_credit_bonus_pct = ?, return_shipping_fee_cents = ?, restocking_fee_pct = ?,
         auto_approve_max_cents = ?, keep_item_max_cents = ?, repeat_returner_limit_90d = ?,
         require_photo_reasons_json = ?, excluded_tags_json = ?, free_shipping_resolutions_json = ?,
         portal_headline = ?, portal_instructions = ?,
         warehouse_name = ?, warehouse_street1 = ?, warehouse_city = ?, warehouse_state = ?,
         warehouse_zip = ?, warehouse_country = ?, carrier_provider = ?, refund_policy_url = ?,
         updated_at = datetime('now')
       where id = 1`,
      [
        body.merchant_name ?? cur.merchant_name,
        body.currency ?? cur.currency,
        body.return_window_days ?? cur.return_window_days,
        body.eu_withdrawal_floor_days ?? cur.eu_withdrawal_floor_days,
        body.store_credit_bonus_pct ?? cur.store_credit_bonus_pct,
        body.return_shipping_fee_cents ?? cur.return_shipping_fee_cents,
        body.restocking_fee_pct ?? cur.restocking_fee_pct,
        body.auto_approve_max_cents ?? cur.auto_approve_max_cents,
        body.keep_item_max_cents ?? cur.keep_item_max_cents,
        body.repeat_returner_limit_90d ?? cur.repeat_returner_limit_90d,
        JSON.stringify(body.require_photo_reasons ?? cur.require_photo_reasons),
        JSON.stringify(body.excluded_tags ?? cur.excluded_tags),
        JSON.stringify(body.free_shipping_resolutions ?? cur.free_shipping_resolutions),
        body.portal_headline ?? cur.portal_headline,
        body.portal_instructions ?? cur.portal_instructions,
        body.warehouse_name ?? cur.warehouse_name,
        body.warehouse_street1 ?? cur.warehouse_street1,
        body.warehouse_city ?? cur.warehouse_city,
        body.warehouse_state ?? cur.warehouse_state,
        body.warehouse_zip ?? cur.warehouse_zip,
        body.warehouse_country ?? cur.warehouse_country,
        body.carrier_provider ?? cur.carrier_provider,
        body.refund_policy_url ?? cur.refund_policy_url,
      ],
    );

    return c.json(await loadPolicy(), 200);
  },
);

app.openapi(
  createRoute({
    method: "post",
    path: "/api/policy/simulate",
    summary: "Simulate how active return policy rules evaluate a hypothetical return without creating a record",
    request: {
      body: {
        content: {
          "application/json": {
            schema: z.object({
              items_subtotal_cents: z.number().int().min(0),
              days_since_delivery: z.number().int().min(0),
              reason: z.enum(RETURN_REASONS),
              resolution: z.enum(RETURN_RESOLUTIONS),
              item_tags: z.array(z.string()).default([]),
              has_photo: z.boolean().default(false),
              prior_returns_90d: z.number().int().min(0).default(0),
              is_eu_order: z.boolean().default(false),
            }),
          },
        },
      },
    },
    responses: {
      200: { description: "Simulation verdict", content: { "application/json": { schema: z.any() } } },
    },
  }),
  async (c) => {
    const body = c.req.valid("json");
    const policy = await loadPolicy();
    const result = evaluateReturnPolicy(policy, {
      itemsSubtotalCents: body.items_subtotal_cents,
      daysSinceDelivery: body.days_since_delivery,
      reason: body.reason,
      resolution: body.resolution,
      itemTags: body.item_tags,
      hasPhoto: body.has_photo,
      priorReturns90d: body.prior_returns_90d,
      isEuOrder: body.is_eu_order,
    });
    return c.json(result, 200);
  },
);

// ── Analytics, Orders, Connections & Shopify Sync / Webhook ─────────

app.openapi(
  createRoute({
    method: "get",
    path: "/api/analytics",
    summary: "Returns retention metrics, breakdown by reason and resolution, top returned SKUs, and fraud counts",
    responses: {
      200: { description: "Analytics snapshot", content: { "application/json": { schema: z.any() } } },
    },
  }),
  async (c) => {
    // Refunded is money that went out: completed refunds, and kept items paid back
    // in cash. The record does not say how a kept item was paid, so its bonus does:
    // only store credit earns one. Ceiling: with the bonus set to 0%, kept items paid
    // in credit count here too; store the shopper's choice if shops turn it off.
    const [totals, byReason, byResolution, topSkus, topCurrency, policy] = await Promise.all([
      get<{
        total_returns: number;
        pending_review: number;
        open_rmas: number;
        fraud_flagged: number;
        gross_value_cents: number;
        retained_value_cents: number;
        refunded_value_cents: number;
        label_spend_cents: number;
      }>(
        `select
           count(*) as total_returns,
           sum(case when status = 'requested' or requires_human_approval = 1 then 1 else 0 end) as pending_review,
           sum(case when status in ('requested','approved','in_transit','received','inspected') then 1 else 0 end) as open_rmas,
           sum(case when fraud_flag = 1 then 1 else 0 end) as fraud_flagged,
           coalesce(sum(case when status not in ('declined','canceled') then items_subtotal_cents else 0 end), 0) as gross_value_cents,
           coalesce(sum(case when status not in ('declined','canceled') and resolution in ('exchange','store_credit') then items_subtotal_cents else 0 end), 0) as retained_value_cents,
           coalesce(sum(case when status = 'resolved' and (resolution = 'refund' or (resolution = 'keep_item' and bonus_credit_cents = 0)) then net_payout_cents else 0 end), 0) as refunded_value_cents,
           coalesce(sum(label_cost_cents), 0) as label_spend_cents
         from returns`,
      ),
      query<{ reason: string; count: number; value_cents: number }>(
        "select reason, count(*) as count, coalesce(sum(items_subtotal_cents), 0) as value_cents from returns group by reason order by count desc",
      ),
      query<{ resolution: string; count: number; value_cents: number }>(
        "select resolution, count(*) as count, coalesce(sum(items_subtotal_cents), 0) as value_cents from returns group by resolution order by count desc",
      ),
      query<{ sku: string; title: string; units: number; value_cents: number }>(
        `select sku, title, sum(quantity) as units, sum(unit_price_cents * quantity) as value_cents
         from return_items
         group by sku, title
         order by units desc, value_cents desc
         limit 8`,
      ),
      get<{ currency: string }>(
        // Rows a webhook created carry no amount and the column's default currency.
        "select upper(currency) as currency from returns where items_subtotal_cents > 0 group by upper(currency) order by count(*) desc limit 1",
      ),
      loadPolicy(),
    ]);

    const gross = totals?.gross_value_cents ?? 0;
    const retained = totals?.retained_value_cents ?? 0;

    return c.json({
      summary: {
        total_returns: totals?.total_returns ?? 0,
        pending_review: totals?.pending_review ?? 0,
        open_rmas: totals?.open_rmas ?? 0,
        fraud_flagged: totals?.fraud_flagged ?? 0,
        gross_value_cents: gross,
        retained_value_cents: retained,
        retention_rate: gross > 0 ? retained / gross : 0,
        refunded_value_cents: totals?.refunded_value_cents ?? 0,
        label_spend_cents: totals?.label_spend_cents ?? 0,
        // The totals add up returns in one currency: the store's, which is the
        // one most returns are in, or the policy's before there are any.
        currency: topCurrency?.currency || policy.currency || "USD",
      },
      by_reason: byReason,
      by_resolution: byResolution,
      top_skus: topSkus,
    }, 200);
  },
);

app.openapi(
  createRoute({
    method: "get",
    path: "/api/orders",
    summary: "List synced or demo orders (paginated, searchable)",
    request: { query: PageQuery },
    responses: {
      200: pagedResponse("items", z.any()),
    },
  }),
  async (c) => {
    const { page, limit, offset, search } = pageParams(c.req.valid("query"));
    const where = search
      ? "where lower(order_number) like ? or lower(customer_name) like ? or lower(customer_email) like ?"
      : "";
    const pat = `%${(search || "").toLowerCase()}%`;
    const params = search ? [pat, pat, pat] : [];

    const totalRow = await get<{ total: number }>(`select count(*) as total from orders ${where}`, params);
    const rows = await query<OrderRow>(
      `select * from orders ${where} order by created_at desc limit ? offset ?`,
      [...params, limit, offset],
    );

    return c.json({
      items: rows.map((r) => ({
        ...r,
        tags: safeJsonParse<string[]>(r.tags_json, []),
        line_items: safeJsonParse<OrderLineItem[]>(r.line_items_json, []),
      })),
      total: totalRow?.total ?? 0,
      page,
      limit,
    }, 200);
  },
);

app.openapi(
  createRoute({
    method: "get",
    path: "/api/connections",
    summary: "Check live connection status for Shopify Admin API, EasyPost, Shippo, and webhook verification",
    responses: {
      200: { description: "Connection statuses", content: { "application/json": { schema: z.any() } } },
    },
  }),
  async (c) => {
    const [shopifyOk, carriers] = await Promise.all([
      isShopifyConnected(c.env),
      getCarrierConnectionStatus(c.env),
    ]);
    return c.json({
      shopify: shopifyOk,
      easypost: carriers.easypost,
      shippo: carriers.shippo,
      webhook_secret_configured: Boolean(c.env.SHOPIFY_WEBHOOK_SECRET),
      storage_configured: Boolean(c.env.UPLOADS),
    }, 200);
  },
);

app.openapi(
  createRoute({
    method: "post",
    path: "/api/sync/shopify",
    summary: "Pull recent Shopify orders and active returns via GraphQL Admin API",
    responses: {
      200: { description: "Sync result", content: { "application/json": { schema: z.any() } } },
      400: { description: "Not connected", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    if (!(await isShopifyConnected(c.env))) {
      return c.json(
        { error: shopifyNotConnectedMessage(c.env) },
        400,
      );
    }
    const orders = await listRecentOrdersWithReturns(c.env, 25);
    let syncedOrders = 0;
    let syncedReturns = 0;

    for (const node of orders) {
      const norm = normalizeOrderFromShopify(node);
      await run(
        `insert into orders (id, external_id, order_number, customer_name, customer_email, shipping_address_json, currency, subtotal_cents, fulfilled_at, delivered_at, tags_json, line_items_json)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         on conflict (order_number, lower(customer_email)) do update set
           external_id = excluded.external_id,
           line_items_json = excluded.line_items_json,
           delivered_at = excluded.delivered_at,
           updated_at = datetime('now')`,
        [
          norm.id, norm.external_id, norm.order_number, norm.customer_name, norm.customer_email,
          norm.shipping_address_json, norm.currency, norm.subtotal_cents, norm.fulfilled_at,
          norm.delivered_at, norm.tags_json, norm.line_items_json,
        ],
      );
      syncedOrders++;

      for (const r of node.returns.nodes) {
        const existing = await get<{ id: string; reason: string }>(
          "select id, reason from returns where external_id = ?",
          [r.id],
        );
        const mappedStatus =
          r.status === "REQUESTED"
            ? "requested"
            : r.status === "OPEN"
              ? "approved"
              : r.status === "DECLINED"
                ? "declined"
                : r.status === "CANCELED"
                  ? "canceled"
                  : "resolved";
        if (!existing) {
          const rid = crypto.randomUUID();
          await run(
            `insert into returns (
               id, rma_number, external_id, reverse_fulfillment_order_id, order_id, order_number,
               source, status, resolution, reason, customer_name, customer_email, currency,
               items_subtotal_cents, net_payout_cents, policy_verdict, shopify_synced, created_by
             ) values (?, ?, ?, ?, ?, ?, 'shopify_webhook', ?, 'refund', ?, ?, ?, ?, ?, ?, 'hold_for_review', 1, 'Shopify Sync')`,
            [
              rid, r.name || (await nextRmaNumber(norm.order_number)), r.id,
              r.reverseFulfillmentOrders.nodes[0]?.id || "", norm.id, norm.order_number,
              mappedStatus, await fetchReturnReason(c.env, r.id),
              norm.customer_name, norm.customer_email, norm.currency,
              norm.subtotal_cents, norm.subtotal_cents,
            ],
          );
          syncedReturns++;
        } else {
          // A return recorded before its reason was read gets it while still open.
          const reason =
            existing.reason === "other" && (mappedStatus === "requested" || mappedStatus === "approved")
              ? await fetchReturnReason(c.env, r.id)
              : existing.reason;
          await run(
            "update returns set status = ?, reason = ?, reverse_fulfillment_order_id = ?, shopify_synced = 1, updated_at = datetime('now') where id = ?",
            [mappedStatus, reason, r.reverseFulfillmentOrders.nodes[0]?.id || "", existing.id],
          );
        }
      }
    }

    return c.json({ ok: true, synced_orders: syncedOrders, synced_returns: syncedReturns }, 200);
  },
);

app.post("/api/webhooks/shopify", async (c) => {
  const rawBody = await c.req.text();
  // The route is public, so a webhook counts only when it is signed. Without a
  // secret nothing can be checked, and the app relies on "Pull Shopify orders".
  if (!c.env.SHOPIFY_WEBHOOK_SECRET) {
    return c.json({ error: "Shopify webhooks are not set up on this app: add SHOPIFY_WEBHOOK_SECRET." }, 401);
  }
  const hmac = c.req.header("X-Shopify-Hmac-Sha256");
  const valid = await verifyShopifyWebhookHmac(rawBody, hmac, c.env.SHOPIFY_WEBHOOK_SECRET);
  if (!valid) return c.json({ error: "Invalid Shopify webhook HMAC signature." }, 401);

  const topic = c.req.header("X-Shopify-Topic") || "returns/update";
  const payload = safeJsonParse<Record<string, unknown>>(rawBody, {});
  const externalId = String(payload.admin_graphql_api_id || payload.id || "");
  if (!externalId) return c.json({ ok: true, ignored: true });

  const existing = await get<ReturnRow>("select * from returns where external_id = ?", [externalId]);
  const rawStatus = String(payload.status || "").toLowerCase();
  const mappedStatus =
    rawStatus === "requested"
      ? "requested"
      : rawStatus === "open"
        ? "approved"
        : rawStatus === "declined"
          ? "declined"
          : rawStatus === "canceled"
            ? "canceled"
            : rawStatus === "closed"
              ? "resolved"
              : existing?.status || "requested";

  if (existing) {
    await run(
      "update returns set status = ?, shopify_synced = 1, updated_at = datetime('now') where id = ?",
      [mappedStatus, existing.id],
    );
    await recordEvent(existing.id, "shopify_webhook", "Shopify", topic, `Webhook ${topic} updated status to ${mappedStatus}.`);
    return c.json({ ok: true, return_id: existing.id });
  }

  const rmaName = String(payload.name || `#SH-${Date.now().toString().slice(-4)}-R1`);
  const id = crypto.randomUUID();
  await run(
    `insert into returns (
       id, rma_number, external_id, order_number, source, status, resolution, reason,
       customer_email, policy_verdict, requires_human_approval, shopify_synced, created_by
     ) values (?, ?, ?, ?, 'shopify_webhook', ?, 'refund', ?, '', 'hold_for_review', 1, 1, 'Shopify Webhook')`,
    [id, rmaName, externalId, rmaName.split("-R")[0] || rmaName, mappedStatus, await fetchReturnReason(c.env, externalId)],
  );
  await recordEvent(id, "shopify_webhook", "Shopify", topic, `Ingested return ${rmaName} via ${topic}.`);
  return c.json({ ok: true, return_id: id });
});

export default app;
