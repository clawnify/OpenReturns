-- Synthetic demo records for Northlight Supply (never included in schema.sql).

insert or replace into settings (
  id, merchant_name, currency, return_window_days, eu_withdrawal_floor_days,
  store_credit_bonus_pct, return_shipping_fee_cents, restocking_fee_pct,
  auto_approve_max_cents, keep_item_max_cents, repeat_returner_limit_90d,
  portal_headline, portal_instructions,
  warehouse_name, warehouse_street1, warehouse_city, warehouse_state, warehouse_zip, warehouse_country,
  carrier_provider, refund_policy_url
) values (
  1, 'Northlight Supply', 'USD', 30, 14,
  10, 700, 0,
  15000, 3000, 3,
  'Start a return or exchange',
  'Enter your order number and email address. Exchanges and store credit ship back free with +10% bonus credit. In this demo, try #1061 with lukas.weber@example.de.',
  'Northlight Returns Desk', '410 Industrial Way, Suite B', 'Austin', 'TX', '78704', 'US',
  'easypost', 'https://northlight.example/policies/returns'
);

insert or replace into orders (
  id, external_id, order_number, customer_name, customer_email, shipping_address_json,
  currency, subtotal_cents, fulfilled_at, delivered_at, tags_json, line_items_json, created_at
) values
(
  'ord-1042', 'gid://shopify/Order/581042', '#1042', 'Maya Lin', 'maya.lin@example.com',
  '{"name":"Maya Lin","street1":"88 Mercer St","city":"New York","state":"NY","zip":"10012","country":"US"}',
  'USD', 4400, datetime('now', '-11 days'), datetime('now', '-8 days'), '["vip"]',
  '[{"fulfillment_line_item_id":"gid://shopify/FulfillmentLineItem/901","sku":"NL-TEE-M","title":"Grid Oversized Tee","variant_title":"M","quantity":1,"unit_price_cents":4400,"tags":["apparel"]}]',
  datetime('now', '-20 days')
),
(
  'ord-1045', 'gid://shopify/Order/581045', '#1045', 'Daniel Mercer', 'd.mercer@example.com',
  '{"name":"Daniel Mercer","street1":"214 Pine Ave","city":"Chicago","state":"IL","zip":"60611","country":"US"}',
  'USD', 19200, datetime('now', '-9 days'), datetime('now', '-6 days'), '[]',
  '[{"fulfillment_line_item_id":"gid://shopify/FulfillmentLineItem/902","sku":"NL-KEYS-BASE","title":"Anodized Keycap Set","variant_title":"Base Kit","quantity":3,"unit_price_cents":6400,"tags":["workspace"]}]',
  datetime('now', '-19 days')
),
(
  'ord-1049', 'gid://shopify/Order/581049', '#1049', 'Sander de Vries', 'sander@example.nl',
  '{"name":"Sander de Vries","street1":"Keizersgracht 221","city":"Amsterdam","state":"NH","zip":"1016 DV","country":"NL"}',
  'EUR', 9800, datetime('now', '-10 days'), datetime('now', '-7 days'), '["eu-order"]',
  '[{"fulfillment_line_item_id":"gid://shopify/FulfillmentLineItem/903","sku":"NL-HOOD-L","title":"Monolith Heavyweight Hoodie","variant_title":"L","quantity":1,"unit_price_cents":9800,"tags":["apparel"]}]',
  datetime('now', '-18 days')
),
(
  'ord-1051', 'gid://shopify/Order/581051', '#1051', 'Elena Rossi', 'elena.rossi@example.it',
  '{"name":"Elena Rossi","street1":"Via Brera 18","city":"Milano","state":"MI","zip":"20121","country":"IT"}',
  'EUR', 4400, datetime('now', '-14 days'), datetime('now', '-10 days'), '["eu-order"]',
  '[{"fulfillment_line_item_id":"gid://shopify/FulfillmentLineItem/904","sku":"NL-TEE-L","title":"Grid Oversized Tee","variant_title":"L","quantity":1,"unit_price_cents":4400,"tags":["apparel"]}]',
  datetime('now', '-17 days')
),
(
  'ord-1053', 'gid://shopify/Order/581053', '#1053', 'Jordan Vance', 'jvance.returns@example.com',
  '{"name":"Jordan Vance","street1":"712 Sunset Blvd","city":"Los Angeles","state":"CA","zip":"90028","country":"US"}',
  'USD', 9800, datetime('now', '-16 days'), datetime('now', '-12 days'), '[]',
  '[{"fulfillment_line_item_id":"gid://shopify/FulfillmentLineItem/905","sku":"NL-HOOD-L","title":"Monolith Heavyweight Hoodie","variant_title":"L","quantity":1,"unit_price_cents":9800,"tags":["apparel"]}]',
  datetime('now', '-17 days', '+6 hours')
),
(
  'ord-1055', 'gid://shopify/Order/581055', '#1055', 'Hannah Cho', 'hannah.cho@example.com',
  '{"name":"Hannah Cho","street1":"504 Ballard Ave","city":"Seattle","state":"WA","zip":"98107","country":"US"}',
  'USD', 2800, datetime('now', '-6 days'), datetime('now', '-4 days'), '[]',
  '[{"fulfillment_line_item_id":"gid://shopify/FulfillmentLineItem/906","sku":"NL-MUG-12","title":"Matte Ceramic Mug","variant_title":"12 oz","quantity":1,"unit_price_cents":2800,"tags":["drinkware"]}]',
  datetime('now', '-8 days')
),
(
  'ord-1058', 'gid://shopify/Order/581058', '#1058', 'Claire Bennett', 'claire.bennett@example.com',
  '{"name":"Claire Bennett","street1":"1420 Congress Ave","city":"Austin","state":"TX","zip":"78701","country":"US"}',
  'USD', 16600, datetime('now', '-7 days'), datetime('now', '-4 days'), '[]',
  '[{"fulfillment_line_item_id":"gid://shopify/FulfillmentLineItem/907","sku":"NL-HOOD-M","title":"Monolith Heavyweight Hoodie","variant_title":"M","quantity":1,"unit_price_cents":9800,"tags":["apparel"]},{"fulfillment_line_item_id":"gid://shopify/FulfillmentLineItem/908","sku":"NL-TOTE-OS","title":"Ripstop Field Tote","variant_title":"One Size","quantity":1,"unit_price_cents":6800,"tags":["accessories"]}]',
  datetime('now', '-7 days', '-6 hours')
),
(
  'ord-1061', 'gid://shopify/Order/581061', '#1061', 'Lukas Weber', 'lukas.weber@example.de',
  '{"name":"Lukas Weber","street1":"Torstrasse 94","city":"Berlin","state":"BE","zip":"10119","country":"DE"}',
  'EUR', 5400, datetime('now', '-5 days'), datetime('now', '-2 days'), '["eu-order"]',
  '[{"fulfillment_line_item_id":"gid://shopify/FulfillmentLineItem/909","sku":"NL-MAT-STD","title":"Merino Wool Desk Mat","variant_title":"900 × 400 mm","quantity":1,"unit_price_cents":5400,"tags":["workspace"]}]',
  datetime('now', '-6 days')
);

insert or replace into returns (
  id, rma_number, external_id, order_id, order_number, source, status, resolution, reason,
  customer_name, customer_email, customer_note, currency,
  items_subtotal_cents, shipping_fee_cents, restocking_fee_cents, bonus_credit_cents, net_payout_cents,
  policy_verdict, policy_reasons_json, requires_human_approval, fraud_flag, fraud_reason,
  carrier, service, tracking_number, tracking_url, label_url, label_cost_cents,
  inspection_grade, disposition, inspection_notes, shopify_synced, resolved_at, created_by, created_at
) values
(
  'ret-01', '#1053-R1', 'gid://shopify/Return/7001', 'ord-1053', '#1053', 'portal', 'inspected', 'refund', 'wrong_item',
  'Jordan Vance', 'jvance.returns@example.com', 'Received the wrong hoodie in the box.', 'USD',
  9800, 0, 0, 0, 9800,
  'hold_for_review', '["Photo proof is required for \"wrong_item\" before approving.","Warehouse inspection flagged wrong item / return switch fraud."]',
  1, 1, 'Returned parcel contained an unbranded used polyester hoodie instead of NL-HOOD-L (neck label missing). Ready for OpenDisputes evidence packet if disputed.',
  'UPS', 'Ground Return', '1Z999AA10123456784', 'https://www.ups.com/track?tracknum=1Z999AA10123456784', '', 940,
  'wrong_item_fraud', 'quarantine', 'Box weighed 1.1 lb vs 2.4 lb outbound manifest. Held from refund.', 1, null, 'jvance.returns@example.com', datetime('now', '-3 days')
),
(
  'ret-02', '#1045-R1', '', 'ord-1045', '#1045', 'portal', 'requested', 'refund', 'damaged',
  'Daniel Mercer', 'd.mercer@example.com', 'The accent Esc key arrived cracked in all three sets.', 'USD',
  19200, 0, 0, 0, 19200,
  'hold_for_review', '["Photo proof is required for \"damaged\" before approving.","Cash refund exceeds auto-approve cap; held for human sign-off."]',
  1, 0, '',
  '', '', '', '', '', 0,
  'pending', 'pending', '', 0, null, 'd.mercer@example.com', datetime('now', '-6 hours')
),
(
  'ret-03', '#1049-R1', '', 'ord-1049', '#1049', 'support_agent', 'approved', 'exchange', 'too_small',
  'Sander de Vries', 'sander@example.nl', 'Emailed support asking to swap L for XL before the 14-day EU window closes.', 'EUR',
  9800, 0, 0, 0, 9800,
  'auto_approve', '["Within the 14-day EU statutory withdrawal window.","Meets return window, tag eligibility, and auto-approval rules."]',
  0, 0, '',
  '', '', '', '', '', 0,
  'pending', 'pending', '', 0, null, 'Support agent', datetime('now', '-4 hours')
),
(
  'ret-04', '#1042-R1', 'gid://shopify/Return/7004', 'ord-1042', '#1042', 'portal', 'in_transit', 'exchange', 'too_large',
  'Maya Lin', 'maya.lin@example.com', 'Swapping M for S.', 'USD',
  4400, 0, 0, 0, 4400,
  'auto_approve', '["Meets return window, tag eligibility, and auto-approval rules."]',
  0, 0, '',
  'USPS', 'Ground Advantage Return', '9400111899223847102931', 'https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111899223847102931', '', 685,
  'pending', 'pending', '', 1, null, 'maya.lin@example.com', datetime('now', '-2 days')
),
(
  'ret-05', '#1051-R1', 'gid://shopify/Return/7005', 'ord-1051', '#1051', 'portal', 'resolved', 'store_credit', 'too_small',
  'Elena Rossi', 'elena.rossi@example.it', 'L is the largest size, so I took the +10% store credit for something else.', 'EUR',
  4400, 0, 0, 440, 4840,
  'auto_approve', '["Within the 14-day EU statutory withdrawal window.","Awarded +10% store credit bonus."]',
  0, 0, '',
  'DHL', 'Parcel Return EU', 'JJD00039000182934', '', '', 790,
  'like_new', 'restocked', 'Tags intact, unworn. Restocked to EU Warehouse.', 1, datetime('now', '-1 day'), 'elena.rossi@example.it', datetime('now', '-5 days')
),
(
  'ret-06', '#1055-R1', '', 'ord-1055', '#1055', 'portal', 'resolved', 'keep_item', 'changed_mind',
  'Hannah Cho', 'hannah.cho@example.com', 'Ordered it by mistake.', 'USD',
  2800, 0, 0, 0, 2800,
  'keep_item', '["Order value is at or below keep-item threshold; approve without return shipment to save postage."]',
  0, 0, '',
  '', '', '', '', '', 0,
  'pending', 'keep_item', 'Returnless refund approved; saved $6.85 label cost.', 0, datetime('now', '-2 days'), 'hannah.cho@example.com', datetime('now', '-3 days')
);

insert or replace into return_items (
  id, return_id, fulfillment_line_item_id, sku, title, variant_title, quantity, unit_price_cents, exchange_variant_title, tags_json
) values
('ri-01', 'ret-01', 'gid://shopify/FulfillmentLineItem/905', 'NL-HOOD-L', 'Monolith Heavyweight Hoodie', 'L', 1, 9800, '', '["apparel"]'),
('ri-02', 'ret-02', 'gid://shopify/FulfillmentLineItem/902', 'NL-KEYS-BASE', 'Anodized Keycap Set', 'Base Kit', 3, 6400, '', '["workspace"]'),
('ri-03', 'ret-03', 'gid://shopify/FulfillmentLineItem/903', 'NL-HOOD-L', 'Monolith Heavyweight Hoodie', 'L', 1, 9800, 'XL', '["apparel"]'),
('ri-04', 'ret-04', 'gid://shopify/FulfillmentLineItem/901', 'NL-TEE-M', 'Grid Oversized Tee', 'M', 1, 4400, 'S', '["apparel"]'),
('ri-05', 'ret-05', 'gid://shopify/FulfillmentLineItem/904', 'NL-TEE-L', 'Grid Oversized Tee', 'L', 1, 4400, '', '["apparel"]'),
('ri-06', 'ret-06', 'gid://shopify/FulfillmentLineItem/906', 'NL-MUG-12', 'Matte Ceramic Mug', '12 oz', 1, 2800, '', '["drinkware"]');

insert or replace into return_events (
  id, return_id, actor_type, actor_label, event_type, summary, created_at
) values
('ev-01', 'ret-01', 'shopper', 'Jordan Vance', 'return_submitted', 'Submitted via shopper portal (refund, verdict: hold_for_review).', datetime('now', '-3 days')),
('ev-02', 'ret-01', 'user', 'Ops Team', 'label_issued', 'Return label issued (UPS 1Z999AA10123456784).', datetime('now', '-2 days')),
('ev-03', 'ret-01', 'user', 'Warehouse Receiving', 'warehouse_inspected', 'Inspected as wrong item fraud -> quarantine. Outbound weight 2.4 lb vs return parcel 1.1 lb.', datetime('now', '-1 day')),
('ev-04', 'ret-02', 'shopper', 'Daniel Mercer', 'return_submitted', 'Submitted via shopper portal (refund, verdict: hold_for_review).', datetime('now', '-6 hours')),
('ev-05', 'ret-03', 'agent', 'Support agent', 'return_created', 'Created #1049-R1 from customer email in Inbox (exchange L -> XL, EU 14-day window). Approved by policy.', datetime('now', '-4 hours')),
('ev-06', 'ret-04', 'shopper', 'Maya Lin', 'return_submitted', 'Auto-approved size exchange (M -> S).', datetime('now', '-2 days')),
('ev-07', 'ret-04', 'system', 'OpenReturns', 'label_issued', 'Return label issued (USPS 9400111899223847102931, $6.85).', datetime('now', '-2 days')),
('ev-08', 'ret-05', 'shopper', 'Elena Rossi', 'return_submitted', 'Auto-approved store credit (+10% bonus = EUR 48.40).', datetime('now', '-5 days')),
('ev-09', 'ret-05', 'user', 'Warehouse Receiving', 'warehouse_inspected', 'Inspected as like new -> restocked.', datetime('now', '-1 day')),
('ev-10', 'ret-05', 'system', 'OpenReturns', 'return_resolved', 'Resolved via store credit (net 48.40 EUR).', datetime('now', '-1 day')),
('ev-11', 'ret-06', 'shopper', 'Hannah Cho', 'return_submitted', 'Keep-item rule triggered ($28.00 <= $30.00 cap); avoided $6.85 label.', datetime('now', '-3 days'));
