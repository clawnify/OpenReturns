export const RETURN_STATUSES = [
  "requested",
  "approved",
  "in_transit",
  "received",
  "inspected",
  "resolved",
  "declined",
  "canceled",
] as const;

export type ReturnStatus = (typeof RETURN_STATUSES)[number];

export const RETURN_RESOLUTIONS = [
  "exchange",
  "store_credit",
  "refund",
  "keep_item",
] as const;

export type ReturnResolution = (typeof RETURN_RESOLUTIONS)[number];

export const RETURN_REASONS = [
  "too_small",
  "too_large",
  "damaged",
  "defective",
  "wrong_item",
  "not_as_described",
  "changed_mind",
  "other",
] as const;

export type ReturnReason = (typeof RETURN_REASONS)[number];

export const POLICY_VERDICTS = [
  "auto_approve",
  "hold_for_review",
  "decline",
  "keep_item",
] as const;

export type PolicyVerdict = (typeof POLICY_VERDICTS)[number];

export const INSPECTION_GRADES = [
  "pending",
  "like_new",
  "opened",
  "damaged",
  "wrong_item_fraud",
] as const;

export type InspectionGrade = (typeof INSPECTION_GRADES)[number];

export const DISPOSITIONS = [
  "pending",
  "restocked",
  "refurbish",
  "quarantine",
  "keep_item",
] as const;

export type Disposition = (typeof DISPOSITIONS)[number];

export interface SettingsRow {
  id: number;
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
  require_photo_reasons_json: string;
  excluded_tags_json: string;
  free_shipping_resolutions_json: string;
  portal_headline: string;
  portal_instructions: string;
  warehouse_name: string;
  warehouse_street1: string;
  warehouse_city: string;
  warehouse_state: string;
  warehouse_zip: string;
  warehouse_country: string;
  carrier_provider: string;
  refund_policy_url: string;
  updated_at: string;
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

export interface OrderLineItem {
  fulfillment_line_item_id: string;
  sku: string;
  title: string;
  variant_title: string;
  quantity: number;
  unit_price_cents: number;
  tags: string[];
  exchange_options?: Array<{ variant_id: string; title: string }>;
}

export interface OrderRow {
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
  created_at: string;
  updated_at: string;
}

export interface ReturnRow {
  id: string;
  rma_number: string;
  external_id: string;
  reverse_fulfillment_order_id: string;
  order_id: string;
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
  policy_verdict: PolicyVerdict;
  policy_reasons_json: string;
  requires_human_approval: number;
  fraud_flag: number;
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
  shopify_synced: number;
  resolved_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ReturnItemRow {
  id: string;
  return_id: string;
  fulfillment_line_item_id: string;
  sku: string;
  title: string;
  variant_title: string;
  quantity: number;
  unit_price_cents: number;
  exchange_variant_id: string;
  exchange_variant_title: string;
  tags_json: string;
}

export interface ReturnAttachmentRow {
  id: string;
  return_id: string;
  kind: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  file_key: string;
  data_url: string;
  uploaded_by: string;
  created_at: string;
}

export interface ReturnEventRow {
  id: string;
  return_id: string;
  actor_type: string;
  actor_label: string;
  event_type: string;
  summary: string;
  meta_json: string;
  created_at: string;
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function rowToPolicy(row: SettingsRow): PolicyConfig {
  const provider =
    row.carrier_provider === "shippo" || row.carrier_provider === "manual"
      ? row.carrier_provider
      : "easypost";
  return {
    merchant_name: row.merchant_name,
    currency: row.currency,
    return_window_days: row.return_window_days,
    eu_withdrawal_floor_days: row.eu_withdrawal_floor_days,
    store_credit_bonus_pct: row.store_credit_bonus_pct,
    return_shipping_fee_cents: row.return_shipping_fee_cents,
    restocking_fee_pct: row.restocking_fee_pct,
    auto_approve_max_cents: row.auto_approve_max_cents,
    keep_item_max_cents: row.keep_item_max_cents,
    repeat_returner_limit_90d: row.repeat_returner_limit_90d,
    require_photo_reasons: safeJsonParse<ReturnReason[]>(row.require_photo_reasons_json, [
      "damaged",
      "defective",
      "wrong_item",
    ]),
    excluded_tags: safeJsonParse<string[]>(row.excluded_tags_json, [
      "final-sale",
      "gift-card",
      "intimate",
    ]),
    free_shipping_resolutions: safeJsonParse<ReturnResolution[]>(
      row.free_shipping_resolutions_json,
      ["exchange", "store_credit"],
    ),
    portal_headline: row.portal_headline,
    portal_instructions: row.portal_instructions,
    warehouse_name: row.warehouse_name,
    warehouse_street1: row.warehouse_street1,
    warehouse_city: row.warehouse_city,
    warehouse_state: row.warehouse_state,
    warehouse_zip: row.warehouse_zip,
    warehouse_country: row.warehouse_country,
    carrier_provider: provider,
    refund_policy_url: row.refund_policy_url,
  };
}
