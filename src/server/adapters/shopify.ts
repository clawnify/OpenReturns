import { connect, type ConnectionsEnv } from "@clawnify/connections";
import type { ReturnReason } from "../types.js";

const API_VERSION = "2026-07";

export interface ShopifyEnv extends ConnectionsEnv {
  SHOPIFY_SHOP_DOMAIN?: string;
  SHOPIFY_ADMIN_TOKEN?: string;
  SHOPIFY_WEBHOOK_SECRET?: string;
}

export class ShopifyError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ShopifyError";
  }
}

/**
 * What to tell the user when no Shopify credential is there. On Clawnify the
 * store comes only through the workspace's Shopify integration; the env pair
 * is for running the app outside Clawnify.
 */
export function shopifyNotConnectedMessage(env: ShopifyEnv): string {
  return env.CREDENTIALS
    ? "Shopify is not connected. Connect Shopify in Settings → Integrations."
    : "Shopify is not connected. Set SHOPIFY_SHOP_DOMAIN and SHOPIFY_ADMIN_TOKEN.";
}

export async function isShopifyConnected(env: ShopifyEnv): Promise<boolean> {
  if (env.SHOPIFY_SHOP_DOMAIN && env.SHOPIFY_ADMIN_TOKEN) return true;
  if (env.CREDENTIALS && env.CLAWNIFY_ORG_ID) {
    try {
      const list = await env.CREDENTIALS.listConnected(env.CLAWNIFY_ORG_ID);
      if (list.includes("shopify")) return true;
    } catch {
      // Ignore broker check failure and report disconnected.
    }
  }
  return false;
}

/**
 * The errors in a GraphQL answer that mean the call failed.
 *
 * Shopify redacts each protected customer field (name, email, phone, address)
 * the store has not granted: the field comes back null with an entry such as
 * "This app is not approved to use the email field." The rest of the answer is
 * good, so those entries are left out. A denied object ("not approved to access
 * the Customer object") and any other error still fail the call.
 */
export function fatalErrors(errors: Array<{ message: string }> | undefined): Array<{ message: string }> {
  return (errors ?? []).filter((e) => !/\bnot approved to use the \w+ field\b/i.test(e.message));
}

/**
 * Call Shopify's GraphQL Admin API.
 * Uses the workspace's Shopify connection when there is one: Clawnify signs
 * the request and the store's token never reaches the app. Its answer is
 * final, errors included, so a failed call is never retried against another
 * store. `SHOPIFY_SHOP_DOMAIN` + `SHOPIFY_ADMIN_TOKEN` serve only an install
 * with no connection (outside Clawnify).
 */
async function gql<T = Record<string, unknown>>(
  env: ShopifyEnv,
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  let body: { data?: T; errors?: Array<{ message: string }> };

  if (env.CREDENTIALS && env.CLAWNIFY_ORG_ID) {
    let connected: string[];
    try {
      connected = await env.CREDENTIALS.listConnected(env.CLAWNIFY_ORG_ID);
    } catch (err) {
      throw new ShopifyError(err instanceof Error ? err.message : "Could not read the Shopify connection");
    }
    if (connected.includes("shopify")) {
      try {
        // rawRequest throws on an HTTP status of 400 or more.
        const res = await connect("shopify", env).rawRequest({
          method: "POST",
          endpoint: `/admin/api/${API_VERSION}/graphql.json`,
          body: { query, variables },
        });
        body = (res ?? {}) as { data?: T; errors?: Array<{ message: string }> };
      } catch (err) {
        throw new ShopifyError(err instanceof Error ? err.message : "Shopify proxy error");
      }
      const failed = fatalErrors(body.errors);
      if (failed.length) throw new ShopifyError(failed.map((e) => e.message).join("; "));
      if (!body.data) throw new ShopifyError("Shopify returned no data");
      return body.data;
    }
  }

  if (!env.SHOPIFY_SHOP_DOMAIN || !env.SHOPIFY_ADMIN_TOKEN) {
    throw new ShopifyError(shopifyNotConnectedMessage(env));
  }

  const domain = env.SHOPIFY_SHOP_DOMAIN.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const res = await fetch(`https://${domain}/admin/api/${API_VERSION}/graphql.json`, {
    method: "POST",
    headers: {
      "X-Shopify-Access-Token": env.SHOPIFY_ADMIN_TOKEN,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(30_000),
  });

  body = (await res.json().catch(() => ({}))) as {
    data?: T;
    errors?: Array<{ message: string }>;
  };

  if (!res.ok) throw new ShopifyError(`Shopify HTTP ${res.status}`, res.status);
  const failed = fatalErrors(body.errors);
  if (failed.length) throw new ShopifyError(failed.map((e) => e.message).join("; "));
  if (!body.data) throw new ShopifyError("Shopify returned no data");
  return body.data;
}

export interface ShopifyOrderNode {
  id: string;
  name: string;
  email: string | null;
  currencyCode: string;
  tags: string[];
  createdAt: string;
  customer: { displayName: string | null; email: string | null } | null;
  shippingAddress: {
    name?: string | null;
    address1?: string | null;
    city?: string | null;
    provinceCode?: string | null;
    zip?: string | null;
    countryCodeV2?: string | null;
  } | null;
  subtotalPriceSet: { shopMoney: { amount: string; currencyCode: string } } | null;
  fulfillments: Array<{
    id: string;
    deliveredAt: string | null;
    createdAt: string;
    fulfillmentLineItems: {
      nodes: Array<{
        id: string;
        quantity: number;
        lineItem: {
          title: string;
          variantTitle: string | null;
          sku: string | null;
          originalUnitPriceSet: { shopMoney: { amount: string; currencyCode: string } };
          product: { tags: string[] } | null;
        };
      }>;
    };
  }>;
  returns: {
    nodes: Array<{
      id: string;
      name: string;
      status: string;
      reverseFulfillmentOrders: { nodes: Array<{ id: string }> };
    }>;
  };
}

const ORDER_QUERY_FIELDS = `
  id
  name
  email
  currencyCode
  tags
  createdAt
  customer { displayName email }
  shippingAddress { name address1 city provinceCode zip countryCodeV2 }
  subtotalPriceSet { shopMoney { amount currencyCode } }
  fulfillments(first: 10) {
    id
    deliveredAt
    createdAt
    fulfillmentLineItems(first: 25) {
      nodes {
        id
        quantity
        lineItem {
          title
          variantTitle
          sku
          originalUnitPriceSet { shopMoney { amount currencyCode } }
          product { tags }
        }
      }
    }
  }
  returns(first: 10) {
    nodes {
      id
      name
      status
      reverseFulfillmentOrders(first: 5) { nodes { id } }
    }
  }
`;

export async function lookupOrderByNumber(
  env: ShopifyEnv,
  orderNumber: string,
): Promise<ShopifyOrderNode | null> {
  const clean = orderNumber.trim().replace(/^#/, "");
  const data = await gql<{ orders: { nodes: ShopifyOrderNode[] } }>(
    env,
    `query($query: String!) {
      orders(first: 5, query: $query) {
        nodes { ${ORDER_QUERY_FIELDS} }
      }
    }`,
    { query: `name:#${clean}` },
  );
  return (
    data.orders.nodes.find((n) => n.name.replace(/^#/, "").toLowerCase() === clean.toLowerCase()) ??
    data.orders.nodes[0] ??
    null
  );
}

/**
 * The app's reason for a Shopify return reason handle (ReturnReasonDefinition
 * `handle`, such as "too-small" or "damaged-or-defective"). Shopify's library
 * has more reasons than the app; the rest count as "other".
 */
export function reasonFromShopifyHandle(handle: string | null | undefined): ReturnReason {
  const h = (handle ?? "").toLowerCase().replace(/_\d+$/, "").replace(/_/g, "-");
  if (!h) return "other";
  if (/too-small|too-tight|size-too-small/.test(h)) return "too_small";
  if (/too-big|too-large|too-loose|size-too-large/.test(h)) return "too_large";
  if (/defective/.test(h)) return "defective";
  if (/damaged/.test(h)) return "damaged";
  if (/wrong-item|received-the-wrong/.test(h)) return "wrong_item";
  if (/not-as-described/.test(h)) return "not_as_described";
  if (/changed-my-mind|changed-mind|unwanted|no-longer-needed/.test(h)) return "changed_mind";
  return "other";
}

/**
 * The reason a return was made for, read from its line items. A return with
 * several reasons takes the first item's. "other" when Shopify gives none or
 * the call fails: the reason never stops a return from being recorded.
 */
export async function fetchReturnReason(env: ShopifyEnv, returnId: string): Promise<ReturnReason> {
  try {
    const data = await gql<{
      return: {
        returnLineItems: { nodes: Array<{ returnReasonDefinition: { handle: string } | null }> };
      } | null;
    }>(
      env,
      `query($id: ID!) {
        return(id: $id) {
          returnLineItems(first: 10) { nodes { returnReasonDefinition { handle } } }
        }
      }`,
      { id: returnId },
    );
    const handles = (data.return?.returnLineItems.nodes ?? [])
      .map((n) => n.returnReasonDefinition?.handle)
      .filter((h): h is string => !!h);
    return reasonFromShopifyHandle(handles[0]);
  } catch {
    return "other";
  }
}

export async function listRecentOrdersWithReturns(
  env: ShopifyEnv,
  first = 25,
): Promise<ShopifyOrderNode[]> {
  const data = await gql<{ orders: { nodes: ShopifyOrderNode[] } }>(
    env,
    `query($first: Int!) {
      orders(first: $first, sortKey: UPDATED_AT, reverse: true, query: "return_status:in_progress OR return_status:return_requested OR return_status:returned") {
        nodes { ${ORDER_QUERY_FIELDS} }
      }
    }`,
    { first: Math.min(first, 50) },
  );
  return data.orders.nodes;
}

/**
 * Create an approved return in Shopify Admin (`returnCreate`).
 * Remember: return shipping fees and restocking fees cannot be altered after
 * creation, so policy evaluation must complete before calling this.
 */
export async function createShopifyReturn(
  env: ShopifyEnv,
  input: {
    orderId: string;
    currency: string;
    shippingFeeCents: number;
    restockingFeePct: number;
    items: Array<{
      fulfillmentLineItemId: string;
      quantity: number;
      reasonNote?: string;
    }>;
    exchangeItems?: Array<{ variantId: string; quantity: number }>;
  },
): Promise<{
  ok: boolean;
  returnId?: string;
  rmaName?: string;
  reverseFulfillmentOrderId?: string;
  errors: string[];
}> {
  const returnInput: Record<string, unknown> = {
    orderId: input.orderId,
    returnLineItems: input.items.map((item) => ({
      fulfillmentLineItemId: item.fulfillmentLineItemId,
      quantity: item.quantity,
      returnReason: "UNKNOWN",
      ...(item.reasonNote ? { returnReasonNote: item.reasonNote } : {}),
      ...(input.restockingFeePct > 0
        ? { restockingFee: { percentage: input.restockingFeePct } }
        : {}),
    })),
  };

  if (input.shippingFeeCents > 0) {
    returnInput.returnShippingFee = {
      amount: {
        amount: (input.shippingFeeCents / 100).toFixed(2),
        currencyCode: input.currency.toUpperCase(),
      },
    };
  }

  if (input.exchangeItems && input.exchangeItems.length > 0) {
    returnInput.exchangeLineItems = input.exchangeItems.map((ex) => ({
      variantId: ex.variantId,
      quantity: ex.quantity,
    }));
  }

  const data = await gql<{
    returnCreate: {
      return: {
        id: string;
        name: string;
        status: string;
        reverseFulfillmentOrders: { nodes: Array<{ id: string }> };
      } | null;
      userErrors: Array<{ field: string[] | null; message: string }>;
    };
  }>(
    env,
    `mutation($returnInput: ReturnInput!) {
      returnCreate(returnInput: $returnInput) {
        return {
          id
          name
          status
          reverseFulfillmentOrders(first: 1) { nodes { id } }
        }
        userErrors { field message }
      }
    }`,
    { returnInput },
  );

  const errors = data.returnCreate.userErrors.map((e) => e.message);
  if (errors.length || !data.returnCreate.return) {
    return { ok: false, errors: errors.length ? errors : ["Shopify did not return a Return ID"] };
  }

  return {
    ok: true,
    returnId: data.returnCreate.return.id,
    rmaName: data.returnCreate.return.name,
    reverseFulfillmentOrderId: data.returnCreate.return.reverseFulfillmentOrders.nodes[0]?.id,
    errors: [],
  };
}

export async function approveShopifyReturnRequest(
  env: ShopifyEnv,
  returnId: string,
): Promise<{ ok: boolean; status?: string; errors: string[] }> {
  const data = await gql<{
    returnApproveRequest: {
      return: { id: string; status: string } | null;
      userErrors: Array<{ message: string }>;
    };
  }>(
    env,
    `mutation($input: ReturnApproveRequestInput!) {
      returnApproveRequest(input: $input) {
        return { id status }
        userErrors { message }
      }
    }`,
    { input: { id: returnId } },
  );
  const errors = data.returnApproveRequest.userErrors.map((e) => e.message);
  return {
    ok: errors.length === 0 && Boolean(data.returnApproveRequest.return),
    status: data.returnApproveRequest.return?.status,
    errors,
  };
}

export async function declineShopifyReturnRequest(
  env: ShopifyEnv,
  returnId: string,
  declineReason: "RETURN_PERIOD_ENDED" | "FINAL_SALE" | "OTHER" = "OTHER",
  declineNote?: string,
): Promise<{ ok: boolean; errors: string[] }> {
  const data = await gql<{
    returnDeclineRequest: {
      return: { id: string; status: string } | null;
      userErrors: Array<{ message: string }>;
    };
  }>(
    env,
    `mutation($input: ReturnDeclineRequestInput!) {
      returnDeclineRequest(input: $input) {
        return { id status }
        userErrors { message }
      }
    }`,
    {
      input: {
        id: returnId,
        declineReason,
        ...(declineNote ? { declineNote } : {}),
      },
    },
  );
  const errors = data.returnDeclineRequest.userErrors.map((e) => e.message);
  return { ok: errors.length === 0, errors };
}

export async function attachReverseDelivery(
  env: ShopifyEnv,
  input: {
    reverseFulfillmentOrderId: string;
    trackingNumber: string;
    trackingUrl?: string;
    labelUrl?: string;
    notifyCustomer?: boolean;
  },
): Promise<{ ok: boolean; reverseDeliveryId?: string; errors: string[] }> {
  const data = await gql<{
    reverseDeliveryCreateWithShipping: {
      reverseDelivery: { id: string } | null;
      userErrors: Array<{ message: string }>;
    };
  }>(
    env,
    `mutation(
      $reverseFulfillmentOrderId: ID!,
      $trackingInput: ReverseDeliveryTrackingInput,
      $labelInput: ReverseDeliveryLabelInput,
      $notifyCustomer: Boolean
    ) {
      reverseDeliveryCreateWithShipping(
        reverseFulfillmentOrderId: $reverseFulfillmentOrderId,
        reverseDeliveryLineItems: [],
        trackingInput: $trackingInput,
        labelInput: $labelInput,
        notifyCustomer: $notifyCustomer
      ) {
        reverseDelivery { id }
        userErrors { message }
      }
    }`,
    {
      reverseFulfillmentOrderId: input.reverseFulfillmentOrderId,
      trackingInput: {
        number: input.trackingNumber,
        ...(input.trackingUrl ? { url: input.trackingUrl } : {}),
      },
      ...(input.labelUrl ? { labelInput: { fileUrl: input.labelUrl } } : {}),
      notifyCustomer: input.notifyCustomer ?? false,
    },
  );

  const errors = data.reverseDeliveryCreateWithShipping.userErrors.map((e) => e.message);
  return {
    ok: errors.length === 0 && Boolean(data.reverseDeliveryCreateWithShipping.reverseDelivery),
    reverseDeliveryId: data.reverseDeliveryCreateWithShipping.reverseDelivery?.id,
    errors,
  };
}

/**
 * Close a processed return via `returnClose` or process line items via `returnProcess`.
 * Uses Shopify's 2025-07+ `returnProcess` lifecycle when returnLineItems are available.
 */
export async function closeShopifyReturn(
  env: ShopifyEnv,
  returnId: string,
): Promise<{ ok: boolean; errors: string[] }> {
  const data = await gql<{
    returnClose: {
      return: { id: string } | null;
      userErrors: Array<{ message: string }>;
    };
  }>(
    env,
    `mutation($id: ID!) {
      returnClose(id: $id) {
        return { id }
        userErrors { message }
      }
    }`,
    { id: returnId },
  );
  const errors = data.returnClose.userErrors.map((e) => e.message);
  return { ok: errors.length === 0, errors };
}

/**
 * Timing-safe verification of Shopify's `X-Shopify-Hmac-Sha256` webhook header.
 */
export async function verifyShopifyWebhookHmac(
  rawBody: string,
  hmacHeader: string | undefined,
  secret: string,
): Promise<boolean> {
  if (!hmacHeader || !secret) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(rawBody)));
  let binary = "";
  for (const byte of sig) binary += String.fromCharCode(byte);
  const computed = btoa(binary);
  if (computed.length !== hmacHeader.length) return false;
  let diff = 0;
  for (let i = 0; i < computed.length; i++) {
    diff |= computed.charCodeAt(i) ^ hmacHeader.charCodeAt(i);
  }
  return diff === 0;
}
