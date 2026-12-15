-- OpenReturns database schema (DDL only; synthetic demo data lives in demo/seed.sql).

create table if not exists settings (
  id integer primary key check (id = 1),
  merchant_name text not null default 'Northlight Supply',
  currency text not null default 'USD',
  return_window_days integer not null default 30,
  eu_withdrawal_floor_days integer not null default 14,
  store_credit_bonus_pct integer not null default 10,
  return_shipping_fee_cents integer not null default 700,
  restocking_fee_pct integer not null default 0,
  auto_approve_max_cents integer not null default 15000,
  keep_item_max_cents integer not null default 2500,
  repeat_returner_limit_90d integer not null default 3,
  require_photo_reasons_json text not null default '["damaged","defective","wrong_item"]',
  excluded_tags_json text not null default '["final-sale","gift-card","intimate"]',
  free_shipping_resolutions_json text not null default '["exchange","store_credit"]',
  portal_headline text not null default 'Start a return or exchange',
  portal_instructions text not null default 'Enter your order number and email address. Exchanges and store credit ship back free.',
  warehouse_name text not null default 'Northlight Returns Desk',
  warehouse_street1 text not null default '410 Industrial Way, Suite B',
  warehouse_city text not null default 'Austin',
  warehouse_state text not null default 'TX',
  warehouse_zip text not null default '78704',
  warehouse_country text not null default 'US',
  carrier_provider text not null default 'easypost',
  refund_policy_url text not null default '',
  updated_at text not null default (datetime('now'))
);

create table if not exists orders (
  id text primary key,
  external_id text not null default '',
  order_number text not null,
  customer_name text not null default '',
  customer_email text not null,
  shipping_address_json text not null default '{}',
  currency text not null default 'USD',
  subtotal_cents integer not null default 0,
  fulfilled_at text,
  delivered_at text,
  tags_json text not null default '[]',
  line_items_json text not null default '[]',
  created_at text not null default (datetime('now')),
  updated_at text not null default (datetime('now'))
);

create unique index if not exists idx_orders_number_email on orders (order_number, lower(customer_email));
create index if not exists idx_orders_email on orders (lower(customer_email));

create table if not exists portal_sessions (
  token text primary key,
  order_id text not null,
  customer_email text not null,
  expires_at text not null,
  created_at text not null default (datetime('now'))
);

create table if not exists returns (
  id text primary key,
  rma_number text not null unique,
  external_id text not null default '',
  reverse_fulfillment_order_id text not null default '',
  order_id text not null default '',
  order_number text not null,
  source text not null default 'portal',
  status text not null default 'requested',
  resolution text not null default 'exchange',
  reason text not null default 'too_small',
  customer_name text not null default '',
  customer_email text not null,
  customer_note text not null default '',
  currency text not null default 'USD',
  items_subtotal_cents integer not null default 0,
  shipping_fee_cents integer not null default 0,
  restocking_fee_cents integer not null default 0,
  bonus_credit_cents integer not null default 0,
  net_payout_cents integer not null default 0,
  policy_verdict text not null default 'hold_for_review',
  policy_reasons_json text not null default '[]',
  requires_human_approval integer not null default 0,
  fraud_flag integer not null default 0,
  fraud_reason text not null default '',
  carrier text not null default '',
  service text not null default '',
  tracking_number text not null default '',
  tracking_url text not null default '',
  label_url text not null default '',
  label_cost_cents integer not null default 0,
  inspection_grade text not null default 'pending',
  disposition text not null default 'pending',
  inspection_notes text not null default '',
  shopify_synced integer not null default 0,
  resolved_at text,
  created_by text not null default '',
  created_at text not null default (datetime('now')),
  updated_at text not null default (datetime('now'))
);

create index if not exists idx_returns_status on returns (status, created_at desc);
create index if not exists idx_returns_email on returns (lower(customer_email), created_at desc);
create index if not exists idx_returns_order on returns (order_number);

create table if not exists return_items (
  id text primary key,
  return_id text not null,
  fulfillment_line_item_id text not null default '',
  sku text not null default '',
  title text not null,
  variant_title text not null default '',
  quantity integer not null default 1,
  unit_price_cents integer not null default 0,
  exchange_variant_id text not null default '',
  exchange_variant_title text not null default '',
  tags_json text not null default '[]'
);

create index if not exists idx_return_items_return on return_items (return_id);

create table if not exists return_attachments (
  id text primary key,
  return_id text not null,
  kind text not null default 'customer_photo',
  filename text not null,
  mime_type text not null,
  size_bytes integer not null default 0,
  file_key text not null default '',
  data_url text not null default '',
  uploaded_by text not null default '',
  created_at text not null default (datetime('now'))
);

create index if not exists idx_return_attachments_return on return_attachments (return_id);

create table if not exists return_events (
  id text primary key,
  return_id text not null,
  actor_type text not null default 'system',
  actor_label text not null default 'OpenReturns',
  event_type text not null,
  summary text not null,
  meta_json text not null default '{}',
  created_at text not null default (datetime('now'))
);

create index if not exists idx_return_events_return on return_events (return_id, created_at desc);
