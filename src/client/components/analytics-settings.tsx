import { useEffect, useState } from "react";
import { CheckCircle2, CircleDashed, RefreshCw, Save } from "lucide-react";
import {
  api,
  fmtMoney,
  plural,
  REASON_LABELS,
  RESOLUTION_LABELS,
  type AnalyticsSnapshot,
  type ConnectionStatus,
  type PolicyConfig,
  type ReturnReason,
  type ReturnResolution,
} from "../api";
import { Toast } from "./ui";

export function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsSnapshot | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .getAnalytics()
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load analytics."));
  }, []);

  if (error) {
    return <div className="px-6 py-12 text-center text-danger">{error}</div>;
  }
  if (!data) {
    return <div className="px-6 py-12 text-center text-muted">Loading returns analytics...</div>;
  }

  const { summary, by_reason, by_resolution, top_skus } = data;
  const retentionPct = Math.round(summary.retention_rate * 100);
  const maxReasonCount = Math.max(1, ...by_reason.map((r) => r.count));
  const maxResCount = Math.max(1, ...by_resolution.map((r) => r.count));

  return (
    <div className="flex flex-col">
      <header className="border-b border-border px-6 py-3.5">
        <h1 className="text-[18px] font-semibold tracking-tight text-foreground">Analytics</h1>
        <p className="text-xs text-muted">
          Track revenue retained through exchanges and bonus store credit versus cash refunds and return postage.
        </p>
      </header>

      <div className="space-y-5 px-6 py-5">
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="edge-card p-4">
            <div className="stat-label">Retention rate</div>
            <div className="mt-1.5 tnum text-lg font-semibold text-success">{retentionPct}%</div>
            <div className="mt-0.5 text-xs text-muted">Exchanges + store credit</div>
          </div>
          <div className="edge-card p-4">
            <div className="stat-label">Revenue retained</div>
            <div className="mt-1.5 tnum text-lg font-semibold text-foreground">
              {fmtMoney(summary.retained_value_cents, summary.currency)}
            </div>
            <div className="mt-0.5 tnum text-xs text-muted">of {fmtMoney(summary.gross_value_cents, summary.currency)} gross</div>
          </div>
          <div className="edge-card p-4">
            <div className="stat-label">Cash refunded</div>
            <div className="mt-1.5 tnum text-lg font-semibold text-foreground">
              {fmtMoney(summary.refunded_value_cents, summary.currency)}
            </div>
            <div className="mt-0.5 tnum text-xs text-muted">{summary.total_returns} total RMAs</div>
          </div>
          <div className="edge-card p-4">
            <div className="stat-label">Return postage</div>
            <div className="mt-1.5 tnum text-lg font-semibold text-foreground">
              {fmtMoney(summary.label_spend_cents, summary.currency)}
            </div>
            <div className="mt-0.5 tnum text-xs text-muted">{summary.fraud_flagged} fraud flagged</div>
          </div>
        </section>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section className="edge-card p-5 space-y-3">
            <div className="text-[14px] font-semibold text-foreground">By resolution</div>
            <div className="space-y-2.5">
              {by_resolution.map((row) => {
                const widthPct = Math.max(6, Math.round((row.count / maxResCount) * 100));
                const isRetained = row.resolution === "exchange" || row.resolution === "store_credit";
                return (
                  <div key={row.resolution} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-foreground">
                        {RESOLUTION_LABELS[row.resolution as ReturnResolution] ?? row.resolution}
                      </span>
                      <span className="tnum text-muted">
                        {row.count} {row.count === 1 ? "RMA" : "RMAs"} · {fmtMoney(row.value_cents, summary.currency)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-sm bg-sunken">
                      <div
                        className={`h-2 rounded-sm ${isRetained ? "bg-success" : "bg-primary"}`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="edge-card p-5 space-y-3">
            <div className="text-[14px] font-semibold text-foreground">By return reason</div>
            <div className="space-y-2.5">
              {by_reason.map((row) => {
                const widthPct = Math.max(6, Math.round((row.count / maxReasonCount) * 100));
                return (
                  <div key={row.reason} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-foreground">
                        {REASON_LABELS[row.reason as ReturnReason] ?? row.reason}
                      </span>
                      <span className="tnum text-muted">
                        {row.count} {row.count === 1 ? "RMA" : "RMAs"} · {fmtMoney(row.value_cents, summary.currency)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-sm bg-sunken">
                      <div className="h-2 rounded-sm bg-accent" style={{ width: `${widthPct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <section className="edge-card overflow-hidden">
          <div className="border-b border-border px-4 py-3 text-[14px] font-semibold text-foreground">
            Top returned SKUs
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-border bg-sunken text-xs text-muted">
                  <th className="px-4 py-2 font-medium">Product</th>
                  <th className="px-4 py-2 font-medium">SKU</th>
                  <th className="px-4 py-2 text-right font-medium">Units returned</th>
                  <th className="px-4 py-2 text-right font-medium">Gross return value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {top_skus.map((sku) => (
                  <tr key={`${sku.sku}-${sku.title}`}>
                    <td className="px-4 py-2.5 font-medium text-foreground">{sku.title}</td>
                    <td className="tnum px-4 py-2.5 text-xs text-muted">{sku.sku || "-"}</td>
                    <td className="tnum px-4 py-2.5 text-right text-foreground">{sku.units}</td>
                    <td className="tnum px-4 py-2.5 text-right font-medium text-foreground">
                      {fmtMoney(sku.value_cents, summary.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

export function SettingsPage() {
  const [connections, setConnections] = useState<ConnectionStatus | null>(null);
  const [policy, setPolicy] = useState<PolicyConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: "info" | "error" | "success" } | null>(null);

  useEffect(() => {
    Promise.all([api.getConnections(), api.getPolicy()])
      .then(([conn, pol]) => {
        setConnections(conn);
        setPolicy(pol);
      })
      .catch((err) => setToast({ message: err instanceof Error ? err.message : "Could not load settings.", tone: "error" }));
  }, []);

  async function saveWarehouse() {
    if (!policy) return;
    setSaving(true);
    try {
      const updated = await api.updatePolicy({
        carrier_provider: policy.carrier_provider,
        warehouse_name: policy.warehouse_name,
        warehouse_street1: policy.warehouse_street1,
        warehouse_city: policy.warehouse_city,
        warehouse_state: policy.warehouse_state,
        warehouse_zip: policy.warehouse_zip,
        warehouse_country: policy.warehouse_country,
      });
      setPolicy(updated);
      setToast({ message: "Warehouse address and carrier preference saved.", tone: "success" });
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : "Could not save settings.", tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  async function syncNow() {
    setSyncing(true);
    try {
      const res = await api.syncShopify();
      setToast({
        message: `Synced ${plural(res.synced_orders, "Shopify order", "Shopify orders")} and ${plural(res.synced_returns, "return", "returns")}.`,
        tone: "success",
      });
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : "Sync failed.", tone: "error" });
    } finally {
      setSyncing(false);
    }
  }

  const cards = [
    {
      name: "Shopify Admin API",
      slug: "shopify",
      connected: Boolean(connections?.shopify),
      desc: "Order lookup in the shopper portal, returnCreate / returnApproveRequest / reverseDelivery sync, and order pulling.",
    },
    {
      name: "EasyPost",
      slug: "easypost",
      connected: Boolean(connections?.easypost),
      desc: "Compare carrier return rates and purchase prepaid return shipping labels across USPS, UPS, FedEx, and DHL.",
    },
    {
      name: "Shippo",
      slug: "shippo",
      connected: Boolean(connections?.shippo),
      desc: "Generate scan-based return labels (billed only when the shopper drops off the parcel).",
    },
    {
      name: "Shopify Webhook HMAC",
      slug: "SHOPIFY_WEBHOOK_SECRET",
      connected: Boolean(connections?.webhook_secret_configured),
      desc: "Verifies X-Shopify-Hmac-Sha256 on POST /api/webhooks/shopify for returns/request and returns/update events. Without it the app refuses Shopify webhooks, and Pull Shopify orders keeps returns in sync.",
    },
  ];

  return (
    <div className="flex flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-3.5">
        <div>
          <h1 className="text-[18px] font-semibold tracking-tight text-foreground">Settings &amp; Connections</h1>
          <p className="text-xs text-muted">
            Connect Shopify Admin and a return label carrier in workspace Integrations, then configure your receiving warehouse.
          </p>
        </div>
        <button type="button" className="btn-secondary" disabled={syncing} onClick={syncNow}>
          <RefreshCw size={13} className={syncing ? "animate-spin" : ""} />
          <span>{syncing ? "Syncing..." : "Pull Shopify orders"}</span>
        </button>
      </header>

      <div className="space-y-5 px-6 py-5">
        <section className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {cards.map((c) => (
            <div key={c.slug} className="edge-card p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-foreground">{c.name}</div>
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ${
                    c.connected ? "bg-success-tint text-success" : "bg-sunken text-muted"
                  }`}
                >
                  {c.connected ? <CheckCircle2 size={12} /> : <CircleDashed size={12} />}
                  <span>{c.connected ? "Connected" : "Not connected"}</span>
                </span>
              </div>
              <p className="text-xs text-muted">{c.desc}</p>
              <div className="text-[11px] text-faint">Integration key: {c.slug}</div>
            </div>
          ))}
        </section>

        {policy ? (
          <section className="edge-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[14px] font-semibold text-foreground">Return warehouse &amp; label provider</div>
                <p className="text-xs text-muted">Destination address printed on prepaid return labels.</p>
              </div>
              <button type="button" className="btn-primary" disabled={saving} onClick={saveWarehouse}>
                <Save size={13} />
                <span>{saving ? "Saving..." : "Save address"}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Default carrier provider</label>
                <select
                  className="field-input"
                  value={policy.carrier_provider}
                  onChange={(e) =>
                    setPolicy({ ...policy, carrier_provider: e.target.value as "easypost" | "shippo" | "manual" })
                  }
                >
                  <option value="easypost">EasyPost</option>
                  <option value="shippo">Shippo</option>
                  <option value="manual">Manual tracking only</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-muted">Warehouse receiving name</label>
                <input
                  className="field-input"
                  value={policy.warehouse_name}
                  onChange={(e) => setPolicy({ ...policy, warehouse_name: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Street address</label>
                <input
                  className="field-input"
                  value={policy.warehouse_street1}
                  onChange={(e) => setPolicy({ ...policy, warehouse_street1: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">City</label>
                <input
                  className="field-input"
                  value={policy.warehouse_city}
                  onChange={(e) => setPolicy({ ...policy, warehouse_city: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">State / Province</label>
                <input
                  className="field-input"
                  value={policy.warehouse_state}
                  onChange={(e) => setPolicy({ ...policy, warehouse_state: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">ZIP / Postal code</label>
                <input
                  className="field-input tnum"
                  value={policy.warehouse_zip}
                  onChange={(e) => setPolicy({ ...policy, warehouse_zip: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Country (ISO-2)</label>
                <input
                  className="field-input"
                  value={policy.warehouse_country}
                  onChange={(e) => setPolicy({ ...policy, warehouse_country: e.target.value.toUpperCase() })}
                />
              </div>
            </div>
          </section>
        ) : null}
      </div>

      {toast ? <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} /> : null}
    </div>
  );
}
