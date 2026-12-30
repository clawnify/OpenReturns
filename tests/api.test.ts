import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import app from "../src/server/index.js";

/**
 * Minimal D1Database shim backed by Node's built-in `node:sqlite`
 * so integration tests exercise the real SQL schema, seed, and Hono routes.
 */
function createTestD1(): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  const schema = readFileSync(resolve(process.cwd(), "src/server/schema.sql"), "utf8");
  const seed = readFileSync(resolve(process.cwd(), "demo/seed.sql"), "utf8");
  sqlite.exec(schema);
  sqlite.exec(seed);

  const makeStatement = (sql: string, bound: unknown[] = []) => {
    const stmtObj = {
      bind(...values: unknown[]) {
        return makeStatement(sql, values);
      },
      async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...(bound as never[])) as Record<string, unknown> | undefined;
        if (!row) return null;
        if (colName) return (row[colName] as T) ?? null;
        return row as T;
      },
      async all<T = Record<string, unknown>>() {
        const stmt = sqlite.prepare(sql);
        const results = stmt.all(...(bound as never[])) as T[];
        return { results, success: true, meta: { changes: 0 } };
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const info = stmt.run(...(bound as never[]));
        return {
          results: [],
          success: true,
          meta: { changes: Number(info.changes ?? 0), last_row_id: Number(info.lastInsertRowid ?? 0) },
        };
      },
      async raw() {
        const stmt = sqlite.prepare(sql);
        return stmt.all(...(bound as never[])).map((r: unknown) => Object.values(r as Record<string, unknown>));
      },
    };
    return stmtObj;
  };

  return {
    prepare(sql: string) {
      return makeStatement(sql);
    },
    async batch(stmts: Array<{ all(): Promise<unknown> }>) {
      const out = [];
      for (const s of stmts) out.push(await s.all());
      return out;
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;
}

const HUMAN_HEADERS = {
  "X-Clawnify-Caller": "user",
  "X-Clawnify-User-Id": "usr_1",
  "X-Clawnify-User-Name": "Elena Rossi",
  "X-Clawnify-User-Email": "elena@northlightsupply.com",
  "X-Clawnify-User-Role": "owner",
};

const AGENT_HEADERS = {
  "X-Clawnify-Caller": "agent",
  "X-Clawnify-User-Id": "agt_1",
  "X-Clawnify-User-Name": "Support Agent",
  "X-Clawnify-User-Role": "member",
};

async function computeHmac(body: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
  let bin = "";
  for (const b of sig) bin += String.fromCharCode(b);
  return btoa(bin);
}

describe("OpenReturns API integration", () => {
  it("runs the full shopper portal lookup -> submit -> status flow", async () => {
    const env = { DB: createTestD1(), CLAWNIFY_ORG_ID: "org_demo" };

    // 1. Public SSR portal renders cleanly.
    const portalHtml = await app.request("/portal", {}, env);
    expect(portalHtml.status).toBe(200);
    expect(await portalHtml.text()).toContain("Northlight Supply");

    // 2. Wrong email is rejected.
    const badLookup = await app.request(
      "/api/portal/lookup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_number: "#1058", email: "wrong@example.com" }),
      },
      env,
    );
    expect(badLookup.status).toBe(404);

    // 3. Valid order + email lookup returns session token and eligible line items.
    const lookupRes = await app.request(
      "/api/portal/lookup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_number: "1058", email: "claire.bennett@example.com" }),
      },
      env,
    );
    expect(lookupRes.status).toBe(200);
    const lookup = (await lookupRes.json()) as {
      token: string;
      order: {
        order_number: string;
        line_items: Array<{ fulfillment_line_item_id: string; sku: string; title: string; unit_price_cents: number }>;
      };
    };
    expect(lookup.token).toBeTruthy();
    expect(lookup.order.order_number).toBe("#1058");
    const firstItem = lookup.order.line_items[0];
    expect(firstItem).toBeDefined();

    // 4. Submit store credit return and verify 10% bonus + waived shipping fee.
    const submitRes = await app.request(
      "/api/portal/submit",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: lookup.token,
          reason: "too_small",
          resolution: "store_credit",
          customer_note: "Need next size up via credit",
          items: [
            {
              fulfillment_line_item_id: firstItem.fulfillment_line_item_id,
              sku: firstItem.sku,
              title: firstItem.title,
              quantity: 1,
              unit_price_cents: firstItem.unit_price_cents,
            },
          ],
        }),
      },
      env,
    );
    expect(submitRes.status).toBe(200);
    const created = (await submitRes.json()) as {
      rma_number: string;
      status: string;
      shipping_fee_cents: number;
      bonus_credit_cents: number;
      net_payout_cents: number;
    };
    expect(created.rma_number).toMatch(/^#1058-R/);
    // The shopper gets the outcome, not the team's record of it.
    for (const field of ["fraud_flag", "fraud_reason", "inspection_notes", "policy_reasons_json"]) expect(created).not.toHaveProperty(field);
    expect(created.status).toBe("approved");
    expect(created.shipping_fee_cents).toBe(0);
    expect(created.bonus_credit_cents).toBe(Math.round(firstItem.unit_price_cents * 0.1));
    expect(created.net_payout_cents).toBe(firstItem.unit_price_cents + created.bonus_credit_cents);

    // 5. Public status hides tracking/label without verified email, and shows them when verified.
    const anonStatus = await app.request("/api/portal/status/%231042-R1", {}, env);
    expect(anonStatus.status).toBe(200);
    const anonData = (await anonStatus.json()) as { tracking_number: string; status: string };
    expect(anonData.status).toBe("in_transit");
    expect(anonData.tracking_number).toBe("");

    // The team's own notes on a held return stay out of the public answer.
    const held = await (await app.request("/api/portal/status/%231053-R1", {}, env)).json();
    expect(held).toMatchObject({ status: "inspected", verified: false, policy_reasons: [] });

    const verifiedStatus = await app.request(
      "/api/portal/status/%231042-R1?email=maya.lin@example.com",
      {},
      env,
    );
    expect(verifiedStatus.status).toBe(200);
    const verifiedData = (await verifiedStatus.json()) as { tracking_number: string };
    expect(verifiedData.tracking_number).toBe("9400111899223847102931");
  });

  it("enforces human approval guardrails on agent callers for declines, policy edits, and flagged returns", async () => {
    const env = { DB: createTestD1(), CLAWNIFY_ORG_ID: "org_demo" };

    // Seed contains ret-01 (fraud_flag = 1, requires_human_approval = 1, #1053-R1) and ret-02 (requires_human_approval = 1, #1045-R1).
    const agentApproveFlagged = await app.request(
      "/api/returns/ret-02/approve",
      {
        method: "POST",
        headers: { ...AGENT_HEADERS, "Content-Type": "application/json" },
        body: JSON.stringify({ note: "Trying to auto-approve held return" }),
      },
      env,
    );
    expect(agentApproveFlagged.status).toBe(403);

    // Agent cannot decline a return.
    const agentDecline = await app.request(
      "/api/returns/ret-02/decline",
      {
        method: "POST",
        headers: { ...AGENT_HEADERS, "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "RETURN_PERIOD_ENDED", note: "Outside window" }),
      },
      env,
    );
    expect(agentDecline.status).toBe(403);

    // Agent cannot overwrite store return policy.
    const agentPolicy = await app.request(
      "/api/policy",
      {
        method: "PUT",
        headers: { ...AGENT_HEADERS, "Content-Type": "application/json" },
        body: JSON.stringify({ return_window_days: 90 }),
      },
      env,
    );
    expect(agentPolicy.status).toBe(403);

    // Human owner CAN approve held return and export a chargeback evidence packet.
    const humanApprove = await app.request(
      "/api/returns/ret-02/approve",
      {
        method: "POST",
        headers: { ...HUMAN_HEADERS, "Content-Type": "application/json" },
        body: JSON.stringify({ note: "Reviewed photo evidence; approved." }),
      },
      env,
    );
    expect(humanApprove.status).toBe(200);

    const packetJson = await app.request("/api/returns/ret-01/evidence-packet", { headers: HUMAN_HEADERS }, env);
    expect(packetJson.status).toBe(200);
    const packet = (await packetJson.json()) as {
      rma_number: string;
      audit_trail: Array<{ event_type: string }>;
    };
    expect(packet.rma_number).toBe("#1053-R1");
    expect(packet.audit_trail.some((e) => e.event_type === "warehouse_inspected")).toBe(true);

    const packetHtml = await app.request(
      "/api/returns/ret-01/evidence-packet?format=html",
      { headers: HUMAN_HEADERS },
      env,
    );
    expect(packetHtml.status).toBe(200);
    expect(await packetHtml.text()).toContain("Return &amp; Inspection Evidence Packet");
  });

  it("refuses every Shopify webhook while no webhook secret is set", async () => {
    const env = { DB: createTestD1(), CLAWNIFY_ORG_ID: "org_demo" };
    const forged = await app.request(
      "/api/webhooks/shopify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Shopify-Topic": "returns/update" },
        body: JSON.stringify({ id: 999002, name: "#1100-R1", status: "CLOSED" }),
      },
      env,
    );
    expect(forged.status).toBe(401);

    const list = await app.request("/api/returns", { headers: HUMAN_HEADERS }, env);
    const body = JSON.stringify(await list.json());
    expect(body).not.toContain("#1100-R1");
  });

  it("verifies Shopify webhook HMAC signatures and computes analytics + widgets", async () => {
    const secret = "shpss_integration_test_secret";
    const env = { DB: createTestD1(), CLAWNIFY_ORG_ID: "org_demo", SHOPIFY_WEBHOOK_SECRET: secret };
    const payload = JSON.stringify({
      id: 999001,
      name: "#1099-R1",
      status: "OPEN",
      order: { id: 888001, name: "#1099" },
    });

    const badSig = await app.request(
      "/api/webhooks/shopify",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Topic": "returns/request",
          "X-Shopify-Hmac-Sha256": "invalid",
        },
        body: payload,
      },
      env,
    );
    expect(badSig.status).toBe(401);

    const validSig = await computeHmac(payload, secret);
    const okHook = await app.request(
      "/api/webhooks/shopify",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Topic": "returns/request",
          "X-Shopify-Hmac-Sha256": validSig,
        },
        body: payload,
      },
      env,
    );
    expect(okHook.status).toBe(200);

    const analyticsRes = await app.request("/api/analytics", { headers: HUMAN_HEADERS }, env);
    expect(analyticsRes.status).toBe(200);
    const analytics = (await analyticsRes.json()) as {
      summary: { total_returns: number; retention_rate: number; refunded_value_cents: number };
    };
    // Only the kept mug was paid back. The held and the unapproved refund were not.
    expect(analytics.summary.refunded_value_cents).toBe(2800);
    expect(analytics.summary.total_returns).toBeGreaterThanOrEqual(6);
    expect(analytics.summary.retention_rate).toBeGreaterThan(0);

    const widgetsRes = await app.request("/api/widgets", { headers: HUMAN_HEADERS }, env);
    expect(widgetsRes.status).toBe(200);
  });

  it("serves the portal's code from its own origin and keeps the URL's RMA as data", async () => {
    const env = { DB: createTestD1(), CLAWNIFY_ORG_ID: "org_demo" };

    const script = await app.request("/portal/app.js", {}, env);
    expect(script.status).toBe(200);
    expect(script.headers.get("Content-Type")).toContain("text/javascript");
    const code = await script.text();
    expect(() => new Function(code)).not.toThrow();

    // No inline code for a `script-src 'self'` policy to block, and an RMA that
    // tries to close the data block stays inside it.
    const rma = "</script><script>alert(1)</script>";
    const page = await app.request(`/portal/${encodeURIComponent(rma)}`, {}, env);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html.match(/<script\b[^>]*>/g)).toEqual([
      '<script type="application/json" id="portal-data">',
      '<script src="/portal/app.js">',
    ]);
    const data = html.match(/id="portal-data">([\s\S]*?)<\/script>/)?.[1] ?? "";
    expect(JSON.parse(data).initialRma).toBe(rma);
  });

  it("tells a shopper where the return stands, and shows the label once the email matches", async () => {
    const env = { DB: createTestD1(), CLAWNIFY_ORG_ID: "org_demo" };
    const code = await (await app.request("/portal/app.js", {}, env)).text();
    // The portal's own code on a stand-in page: each id is an element that keeps what is set on it.
    const open = async (rma: string) => {
      const els = new Map<string, Record<string, any>>();
      const el = (id: string) => {
        if (!els.has(id)) {
          const classes = new Set<string>();
          els.set(id, {
            value: "", textContent: "", innerHTML: "", on: {} as Record<string, (e: unknown) => void>,
            classList: { add: (c: string) => classes.add(c), remove: (...c: string[]) => c.forEach((x) => classes.delete(x)), toggle: (c: string, on: boolean) => void (on ? classes.add(c) : classes.delete(c)) },
            hidden: () => classes.has("hidden"),
            addEventListener(type: string, fn: (e: unknown) => void) { this.on[type] = fn; },
          });
        }
        return els.get(id)!;
      };
      el("portal-data").textContent = JSON.stringify({ policy: { currency: "USD" }, initialRma: rma });
      const fetchPage = async (path: string) => app.request(path, {}, env);
      new Function("document", "fetch", code)({ getElementById: el, querySelector: () => el("pill"), querySelectorAll: () => [] }, fetchPage);
      await new Promise((r) => setTimeout(r, 20));
      return el;
    };

    for (const [rma, label, text, asksEmail, gets] of [
      ["#1045-R1", "Under review", "checking the details", false, "Estimated refund"],
      ["#1049-R1", "Approved", "Your label is not ready yet", false, "A replacement"],
      ["#1042-R1", "Approved", "has a tracking number. Enter the email used at checkout", true, "A replacement"],
      ["#1053-R1", "Received", "finishing our checks", false, "Estimated refund"],
      ["#1051-R1", "Complete", "Your return is complete.", false, ">Store credit<"],
      ["#1055-R1", "Complete", "yours to keep", false, ">Refund or credit<"],
    ] as const) {
      const el = await open(rma);
      expect(el("confirm-badge").textContent, rma).toBe(label);
      expect(el("confirm-banner").textContent, rma).toContain(text);
      expect(!el("verify-form").hidden(), rma).toBe(asksEmail);
      expect(el("confirm-meta").innerHTML, rma).not.toContain("Tracking");
      expect(el("confirm-meta").innerHTML, rma).toContain(gets);
    }

    // The shop issues a label: the shopper has not sent anything yet, so the page never says it is moving.
    const issued = await app.request("/api/returns/ret-03/label", {
      method: "POST", headers: { ...HUMAN_HEADERS, "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "manual", carrier: "DHL", tracking_number: "JJD1", label_url: "https://labels.example/1.pdf" }),
    }, env);
    expect(issued.status).toBe(200);
    expect((await open("#1049-R1"))("confirm-badge").textContent).toBe("Label ready");
    // The same for a kept item the shop asks back after all: the email box comes with the text about it.
    await env.DB.prepare("update returns set status = 'in_transit', resolution = 'keep_item' where id = 'ret-03'").run();
    const kept = await open("#1049-R1");
    expect(kept("confirm-banner").textContent).toContain("Enter the email used at checkout");
    expect(kept("verify-form").hidden()).toBe(false);

    // A person declines the held return: neither their note nor the earlier fraud notes go public.
    const declined = await app.request("/api/returns/ret-01/decline", {
      method: "POST", headers: { ...HUMAN_HEADERS, "Content-Type": "application/json" }, body: JSON.stringify({ reason: "OTHER", note: "Switched the hoodie" }),
    }, env);
    expect(declined.status).toBe(200);
    expect(await (await app.request("/api/portal/status/%231053-R1?email=jvance.returns@example.com", {}, env)).json())
      .toMatchObject({ status: "declined", verified: true, policy_reasons: [] });
    expect((await open("#1053-R1"))("confirm-banner").textContent).toBe("This request does not meet the return policy.");

    const el = await open("#1042-R1");
    const show = async (email: string) => {
      el("verify-email").value = email;
      el("verify-form").on.submit({ preventDefault() {} });
      await new Promise((r) => setTimeout(r, 20));
    };
    await show("someone@example.com");
    expect(el("error-box").textContent).toBe("That email does not match this return.");
    await show("maya.lin@example.com");
    expect(el("confirm-meta").innerHTML).toContain("9400111899223847102931");
    expect(el("confirm-banner").textContent).toBe("Your return is approved and has a tracking number. This page changes when we receive your parcel.");
    expect(el("verify-form").hidden()).toBe(true);
    expect(el("error-box").textContent).toBe("");
  });
});
