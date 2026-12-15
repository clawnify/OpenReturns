# Working with OpenReturns

OpenReturns manages self-serve e-commerce returns, exchanges, store credit incentives, prepaid return labels, warehouse inspection, and chargeback evidence packets connected to Shopify Admin API and EasyPost/Shippo.

## Division of labour

**Agent owns:**
- Looking up customer orders (`GET /api/orders?search=...`) and existing RMAs (`GET /api/returns?search=...`).
- Simulating return eligibility, fees, EU 14-day statutory windows, and store credit bonuses (`POST /api/policy/simulate`) before answering a customer.
- Creating return requests on behalf of customers who write into support (`POST /api/returns`), recommending exchanges or store credit bonus when eligible.
- Issuing prepaid return labels on already approved returns (`POST /api/returns/:id/label`) when carrier integration is active.
- Logging warehouse receiving notes if forwarded by 3PL emails (`POST /api/returns/:id/inspect`).
- Compiling chargeback evidence packets (`GET /api/returns/:id/evidence-packet`) for sibling dispute workflows such as OpenDisputes.

**Human approves and owns:**
- Approving any return flagged with `fraud_flag = true` or `requires_human_approval = true` (the API enforces a 403 guardrail on agent callers).
- Declining any customer return (`POST /api/returns/:id/decline` enforces human operator authentication).
- Finalizing cash refunds above `auto_approve_max_cents` or resolving fraud-flagged returns (`POST /api/returns/:id/resolve`).
- Changing store return policy, windows, fees, or fraud thresholds (`PUT /api/policy`).

## Standard procedures

### 1. Answer a shopper asking to return or exchange an order
1. Look up the order via `GET /api/orders?search=<order_number_or_email>` and check existing RMAs via `GET /api/returns?search=<order_number>`.
2. Run `POST /api/policy/simulate` with the order subtotal, days since delivery, reason, and `is_eu_order` flag.
3. If the shopper prefers self-serve, direct them to `/portal` with their order number and email.
4. If the shopper asks you to open the return directly, call `POST /api/returns`. If `requires_human_approval` is true, notify the merchant team in chat instead of attempting to force approval.

### 2. Daily review queue triage
1. Call `GET /api/returns?needs_approval=true` and `GET /api/returns?fraud_only=true`.
2. For each held RMA, fetch `GET /api/returns/:id` to inspect `prior_returns_90d`, uploaded photos, policy reasons, and warehouse notes.
3. Present a concise queue summary with direct links (`/returns/<id>`) so the merchant can click Approve, Inspect, Resolve, or Decline in one step.

### 3. Prepare a chargeback rebuttal for OpenDisputes
1. Call `GET /api/returns/:id/evidence-packet` (JSON) or open `/api/returns/:id/evidence-packet?format=html` (printable view).
2. Include the 90-day customer return history, carrier scan tracking, warehouse physical inspection grade, and chronological audit log in the dispute response.

## Key screens
- `/` Returns queue, KPI summary strip, review queue and fraud flag filters.
- `/returns/:id` Return detail with payout breakdown, line items, inspection grading, photo uploads, activity log, and chargeback evidence packet.
- `/policy` Return policy rules editor and live interactive rule simulator.
- `/portal-preview` Branding editor and embedded live preview of the public shopper portal (`/portal`).
- `/analytics` Retention rate, cash saved via exchanges and store credit, breakdown by reason/resolution, and top returned SKUs.
- `/settings` Shopify Admin API, EasyPost, Shippo, and webhook connection status plus warehouse receiving address.

## Cost and safety discipline
- Never buy a carrier return label (`POST /api/returns/:id/label` with `easypost` or `shippo`) before the return is `approved`.
- Never promise a cash refund on a `damaged`, `wrong_item`, or `fraud_flag` return until a human operator completes inspection and signs off.
- Discover full request and response schemas at `GET /api/openapi.json` or `GET /llms.txt`.
