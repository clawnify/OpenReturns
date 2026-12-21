<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme-banner-dark.png" />
  <img src="readme-banner.png" alt="OpenReturns merchant returns queue and self-serve shopper portal offering bonus store credit over cash refunds" width="100%" />
</picture>

# OpenReturns

Open-source e-commerce returns management software: a branded self-serve shopper portal, configurable policy rules engine with live simulator, automated prepaid return labels, warehouse inspection grading, and chargeback-ready evidence packets connected to Shopify Admin API.

[![Deploy with Clawnify](https://app.clawnify.com/deploy-button.svg)](https://app.clawnify.com/deploy?repo=clawnify/OpenReturns)

## See it in action

Conceptual UI illustrations of the app's main capabilities, with fictional example data. Open an image to see the details.

| Turn refunds into credit | Test rules before launch |
| --- | --- |
| [![Shopper portal comparing bonus store credit, exchange, and refund](previews/portal-bonus.png)](previews/portal-bonus.png) | [![Return policy editor and live rule simulator](previews/policy-simulator.png)](previews/policy-simulator.png) |
| **Stop switch fraud cold** | **Shopify + carrier labels** |
| [![Warehouse inspection fraud flag and chargeback evidence packet](previews/fraud-evidence.png)](previews/fraud-evidence.png) | [![Shopify Admin sync and cheapest carrier return label comparison](previews/shopify-labels.png)](previews/shopify-labels.png) |

## What it does

- **Branded self-serve shopper portal (`/portal`):** Customers look up orders by order number and email, choose returned items and reasons, upload defect photos, and compare Instant Exchange, Bonus Store Credit (with configurable percentage bonus and waived return shipping), and Original Payment Refund side by side.
- **Policy engine and live simulator (`/policy`):** Configure standard return windows, an EU 14-day statutory withdrawal floor, final-sale excluded tags, store credit bonus percentages, return shipping and restocking fees, keep-item caps, 90-day repeat-returner limits, and photo-evidence triggers. Test any scenario before orders hit Shopify.
- **Shopify Admin GraphQL sync:** Looks up live orders, syncs active returns, creates and approves returns (`returnCreate`, `returnApproveRequest`, `returnDeclineRequest`, `reverseDeliveryCreateWithShipping`, `returnClose`), and verifies incoming webhook signatures (`X-Shopify-Hmac-Sha256`).
- **Prepaid return shipping labels:** Connects to EasyPost or Shippo to compare carrier rates and purchase the cheapest prepaid or scan-based return label (USPS, UPS, FedEx, DHL), or records manual carrier tracking.
- **Warehouse receiving and fraud evidence:** Grade physical condition (`like_new`, `opened`, `damaged`, `missing_parts`, `wrong_item_fraud`), set inventory disposition (`restocked`, `refurbish`, `liquidate`, `quarantine`, `discard`), attach inspection photos, and export a chronological JSON or printable HTML evidence packet ready for chargeback disputes (including sibling `OpenDisputes` workflows).
- **Human-in-the-loop safety guardrails:** AI support agents can triage queues, simulate policies, open exchange RMAs, and compile evidence packets, while declining customer returns, approving fraud-flagged RMAs, resolving high-value cash refunds, and editing store policy remain restricted to signed-in human operators.
- **Retention analytics (`/analytics`):** Track revenue retained via exchanges and store credit versus cash refunds, return postage spend, reason breakdowns, and top returned SKUs.

## Quick start

```bash
pnpm install
pnpm dev
```

Seed optional fictional demo data (Northlight Supply) into your local SQLite database:

```bash
pnpm seed
```

Open the merchant dashboard at `http://localhost:5173` and the public shopper portal at `http://localhost:5173/portal`. Sample demo orders ready to test in the shopper portal:

- `#1058` / `claire.bennett@example.com` (US order, 2 line items)
- `#1061` / `lukas.weber@example.de` (EU order, 14-day withdrawal floor active)

## Configuration

On Clawnify, connect the integrations in your workspace: the app calls Shopify, EasyPost and Shippo through them, signed with each connection's current credentials. The only environment variable there is `SHOPIFY_WEBHOOK_SECRET`. To run the app on its own, copy `.dev.vars.example` to `.dev.vars` and set the variables instead.

| On Clawnify | Running on its own | Purpose |
| --- | --- | --- |
| Shopify integration | `SHOPIFY_SHOP_DOMAIN` + `SHOPIFY_ADMIN_TOKEN` | Shopify GraphQL Admin API order lookup and return lifecycle sync |
| EasyPost integration | `EASYPOST_API_KEY` | Carrier return rate shopping and prepaid label purchase |
| Shippo integration | `SHIPPO_API_KEY` | Scan-based prepaid return labels |
| `SHOPIFY_WEBHOOK_SECRET` | `SHOPIFY_WEBHOOK_SECRET` | Verifies `X-Shopify-Hmac-Sha256` on `POST /api/webhooks/shopify`. Without it the app refuses Shopify webhooks, and **Pull Shopify orders** keeps returns in sync |
| The app's settings | `MERCHANT_NAME` (first run only) | Brand name shown in the shopper portal and evidence packets |

With an integration connected, the app uses it alone: a failed call is reported, not retried with an environment variable.

Shoppers' names, emails and addresses are protected customer fields in Shopify. A store connection without access to them still syncs orders and returns, with those fields blank. The shopper portal then can't match a shopper's email to an order, and a return label has no shopper address to start from.

## Architecture

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, React Router
- **Backend:** Hono OpenAPI server with Zod validation and automatic `/api/openapi.json` + `/llms.txt` discovery
- **Storage:** SQLite for orders, return records, line items, policy rules, and audit logs; object storage for customer defect and warehouse inspection photos

## Testing

```bash
pnpm typecheck
pnpm test
pnpm build
```

<!-- clawnify:access:start -->
## Sign-in and access

On [Clawnify](https://clawnify.com), sign-in, access and roles are run by the platform, not written into this app: they are the code where one mistake exposes your data.

- **One sign-in for every app.** Your team signs in to Clawnify once. This app has no login page, password reset or user table of its own.
- **Private by default.** Only your workspace's members and agents can open it. Every other request is refused before it reaches the app's code. Owners can require two-factor sign-in.
- **People and roles.** Each request carries the verified person (`user(c)` from `@clawnify/app`), and `members(env)` (0.4.20 and later) lists the workspace with names, photos and roles. `hasRole(c, "admin")` keeps an action to admins on Team plans and above.
- **Public only where declared.** As shipped, `clawnify.json` opens these paths to anyone under `api.public_routes`: `/portal` (GET, HEAD), `/portal/*` (GET, HEAD), `/api/portal/lookup` (POST), `/api/portal/submit` (POST) and 3 more. Everything else stays private.

Running this app outside Clawnify? There is no sign-in in the code, so put your own in front of it. [How access works](https://docs.clawnify.com/concepts/apps/#who-can-open-your-app)
<!-- clawnify:access:end -->

## License

MIT
