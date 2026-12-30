import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ExternalLink, Plus, RefreshCw, Search, ShieldAlert } from "lucide-react";
import { useHostChanges } from "@clawnify/app/client";
import {
  api,
  fmtMoney,
  plural,
  fmtRelativeDate,
  REASON_LABELS,
  RESOLUTION_LABELS,
  STATUS_LABELS,
  type AnalyticsSnapshot,
  type ReturnResolution,
  type ReturnStatus,
  type ReturnSummary,
} from "../api";
import { CreateReturnModal, FlagBadge, ResolutionBadge, StatusBadge, Toast } from "./ui";

export function ReturnsQueue() {
  const navigate = useNavigate();
  const [items, setItems] = useState<ReturnSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [analytics, setAnalytics] = useState<AnalyticsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [resolutionFilter, setResolutionFilter] = useState("all");
  const [needsApprovalOnly, setNeedsApprovalOnly] = useState(false);
  const [fraudOnly, setFraudOnly] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: "info" | "error" | "success" } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [listRes, statsRes] = await Promise.all([
        api.listReturns({
          limit: 50,
          search: search.trim() || undefined,
          status: statusFilter,
          resolution: resolutionFilter,
          needs_approval: needsApprovalOnly,
          fraud_only: fraudOnly,
        }),
        api.getAnalytics(),
      ]);
      setItems(listRes.items);
      setTotal(listRes.total);
      setAnalytics(statsRes);
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : "Could not load returns.", tone: "error" });
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, resolutionFilter, needsApprovalOnly, fraudOnly]);

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 120);
    return () => clearTimeout(t);
  }, [load]);

  useHostChanges(() => {
    void load();
  });

  async function handleSyncShopify() {
    setSyncing(true);
    try {
      const res = await api.syncShopify();
      setToast({
        message: `Synced ${plural(res.synced_orders, "Shopify order", "Shopify orders")} and ${plural(res.synced_returns, "return", "returns")}.`,
        tone: "success",
      });
      await load();
    } catch (err) {
      setToast({
        message: err instanceof Error ? err.message : "Shopify sync failed.",
        tone: "error",
      });
    } finally {
      setSyncing(false);
    }
  }

  const summary = analytics?.summary;
  const retentionPct = summary ? Math.round(summary.retention_rate * 100) : 0;

  return (
    <div className="flex flex-col">
      {/* Page header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-3.5">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[18px] font-semibold tracking-tight text-foreground">Returns</h1>
          <span className="tnum rounded-md bg-sunken px-2 py-0.5 text-xs font-medium text-muted">
            {total}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/portal"
            target="_blank"
            rel="noreferrer"
            className="btn-secondary"
          >
            <ExternalLink size={13} />
            <span>Shopper portal</span>
          </a>
          <button type="button" className="btn-secondary" disabled={syncing} onClick={handleSyncShopify}>
            <RefreshCw size={13} className={syncing ? "animate-spin" : ""} />
            <span>{syncing ? "Syncing..." : "Sync Shopify"}</span>
          </button>
          <button type="button" className="btn-primary" onClick={() => setCreateOpen(true)}>
            <Plus size={14} />
            <span>New return</span>
          </button>
        </div>
      </header>

      <div className="space-y-5 px-6 py-5">
        {/* Compact 4-up KPI strip */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => {
              setNeedsApprovalOnly((v) => !v);
              setFraudOnly(false);
            }}
            className={`edge-card p-3.5 text-left transition-colors ${needsApprovalOnly ? "bg-warning-tint" : "hover:bg-sunken"}`}
          >
            <div className="stat-label">Needs review</div>
            <div className="mt-1.5 flex items-baseline justify-between">
              <span className="tnum text-lg font-semibold text-foreground">{summary?.pending_review ?? 0}</span>
              {(summary?.fraud_flagged ?? 0) > 0 ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-danger">
                  <ShieldAlert size={12} />
                  {summary?.fraud_flagged} flagged
                </span>
              ) : null}
            </div>
          </button>

          <div className="edge-card p-3.5">
            <div className="stat-label">Open RMAs</div>
            <div className="mt-1.5 flex items-baseline justify-between">
              <span className="tnum text-lg font-semibold text-foreground">{summary?.open_rmas ?? 0}</span>
              <span className="text-xs text-muted">{summary?.total_returns ?? 0} total</span>
            </div>
          </div>

          <div className="edge-card p-3.5">
            <div className="stat-label">Revenue retained</div>
            <div className="mt-1.5 flex items-baseline justify-between">
              <span className="tnum text-lg font-semibold text-success">{retentionPct}%</span>
              <span className="tnum text-xs text-muted">
                {fmtMoney(summary?.retained_value_cents ?? 0, summary?.currency)}
              </span>
            </div>
          </div>

          <div className="edge-card p-3.5">
            <div className="stat-label">Refund outflow</div>
            <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="tnum text-lg font-semibold text-foreground">
                {fmtMoney(summary?.refunded_value_cents ?? 0, summary?.currency)}
              </span>
              <span className="tnum text-xs text-muted">
                Labels {fmtMoney(summary?.label_spend_cents ?? 0, summary?.currency)}
              </span>
            </div>
          </div>
        </section>

        {/* Filter bar */}
        <section className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search size={14} className="pointer-events-none absolute top-2.5 left-2.5 text-faint" />
            <input
              type="search"
              placeholder="Search RMA, order #, customer, tracking..."
              className="field-input pl-8"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            aria-label="Filter by status"
            className="field-input w-auto min-w-[140px]"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All statuses</option>
            {(Object.keys(STATUS_LABELS) as ReturnStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by resolution"
            className="field-input w-auto min-w-[145px]"
            value={resolutionFilter}
            onChange={(e) => setResolutionFilter(e.target.value)}
          >
            <option value="all">All resolutions</option>
            {(Object.keys(RESOLUTION_LABELS) as ReturnResolution[]).map((r) => (
              <option key={r} value={r}>
                {RESOLUTION_LABELS[r]}
              </option>
            ))}
          </select>

          <button
            type="button"
            className={needsApprovalOnly ? "btn-primary" : "btn-secondary"}
            onClick={() => setNeedsApprovalOnly((v) => !v)}
          >
            Review queue
          </button>

          <button
            type="button"
            className={fraudOnly ? "btn-danger" : "btn-secondary"}
            onClick={() => setFraudOnly((v) => !v)}
          >
            <ShieldAlert size={13} />
            <span>Fraud flags</span>
          </button>
        </section>

        {/* Full-width returns table */}
        <section className="edge-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-border bg-sunken text-xs font-medium text-muted">
                  <th className="px-4 py-2.5 font-medium">RMA / Order</th>
                  <th className="px-4 py-2.5 font-medium">Customer</th>
                  <th className="px-4 py-2.5 font-medium">Resolution</th>
                  <th className="px-4 py-2.5 font-medium">Reason</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Carrier / Tracking</th>
                  <th className="px-4 py-2.5 text-right font-medium">Net payout</th>
                  <th className="px-4 py-2.5 text-right font-medium">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading && items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-muted">
                      Loading returns...
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-muted">
                      No returns match the current filter. Try clearing filters or open the shopper portal to submit a test RMA.
                    </td>
                  </tr>
                ) : (
                  items.map((ret) => (
                    <tr
                      key={ret.id}
                      onClick={() => navigate(`/returns/${ret.id}`)}
                      className="cursor-pointer transition-colors hover:bg-sunken"
                    >
                      <td className="px-4 py-2.5 align-middle whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="tnum font-semibold text-foreground">{ret.rma_number}</span>
                          {ret.fraud_flag ? <FlagBadge label="Fraud" tone="danger" /> : null}
                          {!ret.fraud_flag && ret.requires_human_approval ? (
                            <FlagBadge label="Review" tone="warning" />
                          ) : null}
                        </div>
                        <div className="tnum text-xs text-muted">
                          {ret.order_number}
                          {ret.shopify_synced ? " · Shopify" : ""}
                        </div>
                      </td>

                      <td className="px-4 py-2.5 align-middle">
                        <div className="font-medium text-foreground">{ret.customer_name || ret.customer_email}</div>
                        <div className="text-xs text-muted">{ret.customer_email}</div>
                      </td>

                      <td className="px-4 py-2.5 align-middle">
                        <ResolutionBadge
                          resolution={ret.resolution}
                          bonusCents={ret.bonus_credit_cents}
                          currency={ret.currency}
                        />
                      </td>

                      <td className="px-4 py-2.5 align-middle text-muted">
                        {REASON_LABELS[ret.reason] ?? ret.reason}
                      </td>

                      <td className="px-4 py-2.5 align-middle">
                        <StatusBadge status={ret.status} />
                      </td>

                      <td className="px-4 py-2.5 align-middle">
                        {ret.tracking_number ? (
                          <div>
                            <div className="text-xs font-medium text-foreground">{ret.carrier || "Carrier"}</div>
                            <div className="tnum max-w-[160px] truncate text-xs text-muted">
                              {ret.tracking_number}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-faint">No label yet</span>
                        )}
                      </td>

                      <td className="tnum px-4 py-2.5 text-right align-middle font-medium text-foreground">
                        {fmtMoney(ret.net_payout_cents, ret.currency)}
                      </td>

                      <td className="tnum whitespace-nowrap px-4 py-2.5 text-right align-middle text-xs text-muted">
                        {fmtRelativeDate(ret.created_at)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {createOpen ? (
        <CreateReturnModal
          open
          onClose={() => setCreateOpen(false)}
          onCreated={(id) => navigate(`/returns/${id}`)}
        />
      ) : null}

      {toast ? <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} /> : null}
    </div>
  );
}
