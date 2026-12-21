export type ReturnStatus =
  | "requested"
  | "approved"
  | "in_transit"
  | "received"
  | "inspected"
  | "resolved"
  | "declined"
  | "canceled";

export type ReturnResolution = "exchange" | "store_credit" | "refund" | "keep_item";

export type ReturnReason =
  | "too_small"
  | "too_large"
  | "not_as_described"
  | "damaged"
  | "defective"
  | "wrong_item"
  | "changed_mind"
  | "arrived_late"
  | "other";

export type InspectionGrade =
  | "pending"
  | "like_new"
  | "opened"
  | "damaged"
  | "missing_parts"
  | "wrong_item_fraud";

export type Disposition =
  | "pending"
  | "restocked"
  | "refurbish"
  | "liquidate"
  | "quarantine"
  | "discard"
  | "keep_item";

export interface ReturnSummary {
  id: string;
  rma_number: string;
  external_id: string;
  reverse_fulfillment_order_id: string;
  order_id: string | null;
  order_number: string;
  source: string;
  status: ReturnStatus;
  resolution: ReturnResolution;
  reason: ReturnReason;
  customer_name: string;
  customer_email: string;
  customer_note: string;
  currency: string;
  items_subtotal_cents: number;
  shipping_fee_cents: number;
  restocking_fee_cents: number;
  bonus_credit_cents: number;
  net_payout_cents: number;
  policy_verdict: string;
  policy_reasons: string[];
  requires_human_approval: boolean;
  fraud_flag: boolean;
  fraud_reason: string;
  carrier: string;
  service: string;
  tracking_number: string;
  tracking_url: string;
  label_url: string;
  label_cost_cents: number;
  inspection_grade: InspectionGrade;
  disposition: Disposition;
  inspection_notes: string;
  shopify_synced: boolean;
  resolved_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ReturnItem {
  id: string;
  return_id: string;
  fulfillment_line_item_id: string;
  sku: string;
  title: string;
  variant_title: string;
  quantity: number;
  unit_price_cents: number;
  exchange_variant_title: string;
  tags_json: string;
}

export interface ReturnAttachment {
  id: string;
  return_id: string;
  kind: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  file_key: string;
  uploaded_by: string;
  created_at: string;
}

export interface ReturnEvent {
  id: string;
  return_id: string;
  actor_type: string;
  actor_label: string;
  event_type: string;
  summary: string;
  meta_json: string;
  created_at: string;
}

export interface ReturnDetailPayload {
  return: ReturnSummary;
  items: ReturnItem[];
  attachments: ReturnAttachment[];
  events: ReturnEvent[];
  prior_returns_90d: number;
}

export interface PolicyConfig {
  merchant_name: string;
  currency: string;
  return_window_days: number;
  eu_withdrawal_floor_days: number;
  store_credit_bonus_pct: number;
  return_shipping_fee_cents: number;
  restocking_fee_pct: number;
  auto_approve_max_cents: number;
  keep_item_max_cents: number;
  repeat_returner_limit_90d: number;
  require_photo_reasons: ReturnReason[];
  excluded_tags: string[];
  free_shipping_resolutions: ReturnResolution[];
  portal_headline: string;
  portal_instructions: string;
  warehouse_name: string;
  warehouse_street1: string;
  warehouse_city: string;
  warehouse_state: string;
  warehouse_zip: string;
  warehouse_country: string;
  carrier_provider: "easypost" | "shippo" | "manual";
  refund_policy_url: string;
}

export interface PolicySimulationResult {
  verdict: "auto_approve" | "hold_for_review" | "keep_item" | "decline";
  effectiveWindowDays: number;
  requiresHumanApproval: boolean;
  fraudFlag: boolean;
  fraudReason: string;
  shippingFeeCents: number;
  restockingFeeCents: number;
  bonusCreditCents: number;
  netPayoutCents: number;
  reasons: string[];
}

export interface AnalyticsSnapshot {
  summary: {
    total_returns: number;
    pending_review: number;
    open_rmas: number;
    fraud_flagged: number;
    gross_value_cents: number;
    retained_value_cents: number;
    retention_rate: number;
    refunded_value_cents: number;
    label_spend_cents: number;
    /** The store's currency, which the totals are in. */
    currency: string;
  };
  by_reason: Array<{ reason: string; count: number; value_cents: number }>;
  by_resolution: Array<{ resolution: string; count: number; value_cents: number }>;
  top_skus: Array<{ sku: string; title: string; units: number; value_cents: number }>;
}

export interface OrderRecord {
  id: string;
  external_id: string;
  order_number: string;
  customer_name: string;
  customer_email: string;
  currency: string;
  subtotal_cents: number;
  delivered_at: string | null;
  tags: string[];
  line_items: Array<{
    fulfillment_line_item_id: string;
    sku: string;
    title: string;
    variant_title: string;
    quantity: number;
    unit_price_cents: number;
    tags: string[];
  }>;
}

export interface ConnectionStatus {
  shopify: boolean;
  easypost: boolean;
  shippo: boolean;
  webhook_secret_configured: boolean;
  storage_configured: boolean;
}

export interface EvidencePacketPayload {
  generated_at: string;
  merchant_name: string;
  refund_policy_url: string;
  rma_number: string;
  order_number: string;
  customer: {
    name: string;
    email: string;
    prior_returns_90d: number;
  };
  return_record: ReturnSummary;
  items: ReturnItem[];
  attachments: Array<{
    id: string;
    kind: string;
    filename: string;
    mime_type: string;
    size_bytes: number;
    download_path: string;
  }>;
  audit_trail: ReturnEvent[];
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  listReturns(params: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    resolution?: string;
    needs_approval?: boolean;
    fraud_only?: boolean;
  } = {}) {
    const q = new URLSearchParams();
    if (params.page) q.set("page", String(params.page));
    if (params.limit) q.set("limit", String(params.limit));
    if (params.search) q.set("search", params.search);
    if (params.status && params.status !== "all") q.set("status", params.status);
    if (params.resolution && params.resolution !== "all") q.set("resolution", params.resolution);
    if (params.needs_approval) q.set("needs_approval", "true");
    if (params.fraud_only) q.set("fraud_only", "true");
    const qs = q.toString();
    return request<{ items: ReturnSummary[]; total: number; page: number; limit: number }>(
      `/api/returns${qs ? `?${qs}` : ""}`,
    );
  },

  getReturn(id: string) {
    return request<ReturnDetailPayload>(`/api/returns/${encodeURIComponent(id)}`);
  },

  createReturn(body: {
    order_number: string;
    customer_name: string;
    customer_email: string;
    reason: ReturnReason;
    resolution: ReturnResolution;
    customer_note: string;
    currency: string;
    days_since_delivery: number;
    is_eu_order: boolean;
    items: Array<{
      fulfillment_line_item_id: string;
      sku: string;
      title: string;
      variant_title: string;
      quantity: number;
      unit_price_cents: number;
      exchange_variant_title: string;
      tags: string[];
    }>;
  }) {
    return request<ReturnSummary>("/api/returns", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  approveReturn(id: string, body: { note?: string; sync_shopify?: boolean } = {}) {
    return request<ReturnSummary>(`/api/returns/${encodeURIComponent(id)}/approve`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  declineReturn(id: string, body: { reason: "RETURN_PERIOD_ENDED" | "FINAL_SALE" | "OTHER"; note: string }) {
    return request<ReturnSummary>(`/api/returns/${encodeURIComponent(id)}/decline`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  issueLabel(
    id: string,
    body: {
      provider?: "easypost" | "shippo" | "manual";
      carrier?: string;
      service?: string;
      tracking_number?: string;
      tracking_url?: string;
      label_url?: string;
      label_cost_cents?: number;
      weight_oz?: number;
    },
  ) {
    return request<ReturnSummary>(`/api/returns/${encodeURIComponent(id)}/label`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  inspectReturn(
    id: string,
    body: { grade: InspectionGrade; disposition: Disposition; notes: string },
  ) {
    return request<ReturnSummary>(`/api/returns/${encodeURIComponent(id)}/inspect`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  resolveReturn(id: string, body: { resolution?: ReturnResolution; note?: string } = {}) {
    return request<ReturnSummary>(`/api/returns/${encodeURIComponent(id)}/resolve`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  uploadAttachment(id: string, file: File, kind = "inspection_photo") {
    const form = new FormData();
    form.append("file", file);
    form.append("kind", kind);
    return request<{ id: string; filename: string }>(`/api/returns/${encodeURIComponent(id)}/attachments`, {
      method: "POST",
      body: form,
    });
  },

  getEvidencePacket(id: string) {
    return request<EvidencePacketPayload>(`/api/returns/${encodeURIComponent(id)}/evidence-packet`);
  },

  getPolicy() {
    return request<PolicyConfig>("/api/policy");
  },

  updatePolicy(patch: Partial<PolicyConfig>) {
    return request<PolicyConfig>("/api/policy", {
      method: "PUT",
      body: JSON.stringify(patch),
    });
  },

  simulatePolicy(input: {
    items_subtotal_cents: number;
    days_since_delivery: number;
    reason: ReturnReason;
    resolution: ReturnResolution;
    item_tags: string[];
    has_photo: boolean;
    prior_returns_90d: number;
    is_eu_order: boolean;
  }) {
    return request<PolicySimulationResult>("/api/policy/simulate", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  getAnalytics() {
    return request<AnalyticsSnapshot>("/api/analytics");
  },

  listOrders(search = "") {
    const qs = search ? `?search=${encodeURIComponent(search)}&limit=25` : "?limit=25";
    return request<{ items: OrderRecord[]; total: number }>(`/api/orders${qs}`);
  },

  getConnections() {
    return request<ConnectionStatus>("/api/connections");
  },

  syncShopify() {
    return request<{ ok: boolean; synced_orders: number; synced_returns: number }>("/api/sync/shopify", {
      method: "POST",
    });
  },
};

/** "1 order", "2 orders". */
export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function fmtMoney(cents: number, currency = "USD"): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency.toUpperCase(),
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

export function fmtRelativeDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso.includes("T") ? iso : `${iso.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export const STATUS_LABELS: Record<ReturnStatus, string> = {
  requested: "Requested",
  approved: "Approved",
  in_transit: "In transit",
  received: "Received",
  inspected: "Inspected",
  resolved: "Resolved",
  declined: "Declined",
  canceled: "Canceled",
};

export const RESOLUTION_LABELS: Record<ReturnResolution, string> = {
  exchange: "Exchange",
  store_credit: "Store credit",
  refund: "Refund",
  keep_item: "Keep item",
};

export const REASON_LABELS: Record<ReturnReason, string> = {
  too_small: "Too small",
  too_large: "Too large",
  not_as_described: "Not as described",
  damaged: "Damaged",
  defective: "Defective",
  wrong_item: "Wrong item",
  changed_mind: "Changed mind",
  arrived_late: "Arrived late",
  other: "Other",
};

export const GRADE_LABELS: Record<InspectionGrade, string> = {
  pending: "Pending",
  like_new: "Like new",
  opened: "Opened box",
  damaged: "Damaged",
  missing_parts: "Missing parts",
  wrong_item_fraud: "Wrong item / fraud",
};

export const DISPOSITION_LABELS: Record<Disposition, string> = {
  pending: "Pending",
  restocked: "Restocked",
  refurbish: "Refurbish",
  liquidate: "Liquidate",
  quarantine: "Quarantine",
  discard: "Discard",
  keep_item: "Keep item",
};
