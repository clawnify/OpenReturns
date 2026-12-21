import { useEffect, useState } from "react";
import { Play, Save } from "lucide-react";
import {
  api,
  fmtMoney,
  REASON_LABELS,
  RESOLUTION_LABELS,
  type PolicyConfig,
  type PolicySimulationResult,
  type ReturnReason,
  type ReturnResolution,
} from "../api";
import { Toast } from "./ui";

export function PolicyPage() {
  const [policy, setPolicy] = useState<PolicyConfig | null>(null);
  const [excludedTagsText, setExcludedTagsText] = useState("");
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: "info" | "error" | "success" } | null>(null);

  // Simulator inputs
  const [simSubtotal, setSimSubtotal] = useState("140");
  const [simDays, setSimDays] = useState("12");
  const [simReason, setSimReason] = useState<ReturnReason>("too_small");
  const [simResolution, setSimResolution] = useState<ReturnResolution>("store_credit");
  const [simTags, setSimTags] = useState("");
  const [simHasPhoto, setSimHasPhoto] = useState(false);
  const [simPrior90d, setSimPrior90d] = useState("0");
  const [simIsEu, setSimIsEu] = useState(false);
  const [simResult, setSimResult] = useState<PolicySimulationResult | null>(null);

  useEffect(() => {
    api
      .getPolicy()
      .then((p) => {
        setPolicy(p);
        setExcludedTagsText(p.excluded_tags.join(", "));
      })
      .catch((err) => setToast({ message: err instanceof Error ? err.message : "Could not load policy.", tone: "error" }));
  }, []);

  async function runSimulation() {
    const subtotalCents = Math.max(0, Math.round(Number.parseFloat(simSubtotal || "0") * 100));
    const tags = simTags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    try {
      const res = await api.simulatePolicy({
        items_subtotal_cents: subtotalCents,
        days_since_delivery: Math.max(0, Number.parseInt(simDays, 10) || 0),
        reason: simReason,
        resolution: simResolution,
        item_tags: tags,
        has_photo: simHasPhoto,
        prior_returns_90d: Math.max(0, Number.parseInt(simPrior90d, 10) || 0),
        is_eu_order: simIsEu,
      });
      setSimResult(res);
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : "Simulation failed.", tone: "error" });
    }
  }

  useEffect(() => {
    if (policy) {
      void runSimulation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policy, simSubtotal, simDays, simReason, simResolution, simTags, simHasPhoto, simPrior90d, simIsEu]);

  async function handleSave() {
    if (!policy) return;
    setSaving(true);
    try {
      const excluded_tags = excludedTagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const updated = await api.updatePolicy({ ...policy, excluded_tags });
      setPolicy(updated);
      setExcludedTagsText(updated.excluded_tags.join(", "));
      setToast({ message: "Return policy rules saved.", tone: "success" });
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : "Could not save policy.", tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  if (!policy) {
    return <div className="px-6 py-12 text-center text-muted">Loading policy rules...</div>;
  }

  function togglePhotoReason(r: ReturnReason) {
    if (!policy) return;
    const set = new Set(policy.require_photo_reasons);
    if (set.has(r)) set.delete(r);
    else set.add(r);
    setPolicy({ ...policy, require_photo_reasons: Array.from(set) });
  }

  function toggleFreeShipping(res: ReturnResolution) {
    if (!policy) return;
    const set = new Set(policy.free_shipping_resolutions);
    if (set.has(res)) set.delete(res);
    else set.add(res);
    setPolicy({ ...policy, free_shipping_resolutions: Array.from(set) });
  }

  const verdictTone =
    simResult?.verdict === "auto_approve" || simResult?.verdict === "keep_item"
      ? "bg-success-tint text-success"
      : simResult?.verdict === "decline"
        ? "bg-danger-tint text-danger"
        : "bg-warning-tint text-warning";

  return (
    <div className="flex flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-3.5">
        <div>
          <h1 className="text-[18px] font-semibold tracking-tight text-foreground">Policy &amp; Rules</h1>
          <p className="text-xs text-muted">
            Evaluated before every Shopify return creation so fees, bonuses, and human sign-off rules stay locked in.
          </p>
        </div>
        <button type="button" className="btn-primary" disabled={saving} onClick={handleSave}>
          <Save size={13} />
          <span>{saving ? "Saving..." : "Save rules"}</span>
        </button>
      </header>

      <div className="grid grid-cols-1 gap-6 px-6 py-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Left: Editable rules */}
        <div className="space-y-4">
          <div className="edge-card p-5 space-y-4">
            <div className="text-[14px] font-semibold text-foreground">Eligibility windows &amp; compliance</div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Standard window (days)</label>
                <input
                  type="number"
                  min={1}
                  className="field-input tnum"
                  value={policy.return_window_days}
                  onChange={(e) => setPolicy({ ...policy, return_window_days: Number(e.target.value) || 0 })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">EU statutory floor (days)</label>
                <input
                  type="number"
                  min={0}
                  className="field-input tnum"
                  value={policy.eu_withdrawal_floor_days}
                  onChange={(e) => setPolicy({ ...policy, eu_withdrawal_floor_days: Number(e.target.value) || 0 })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Default currency</label>
                <input
                  className="field-input"
                  value={policy.currency}
                  onChange={(e) => setPolicy({ ...policy, currency: e.target.value.toUpperCase() })}
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">
                Excluded product or order tags (comma-separated, final sale)
              </label>
              <input
                className="field-input"
                value={excludedTagsText}
                onChange={(e) => setExcludedTagsText(e.target.value)}
                placeholder="final-sale, gift-card, personalized"
              />
            </div>
          </div>

          <div className="edge-card p-5 space-y-4">
            <div className="text-[14px] font-semibold text-foreground">Retention incentives &amp; fees</div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Store credit bonus (%)</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  className="field-input tnum"
                  value={policy.store_credit_bonus_pct}
                  onChange={(e) => setPolicy({ ...policy, store_credit_bonus_pct: Number(e.target.value) || 0 })}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Return shipping fee ({policy.currency})</label>
                <input
                  type="number"
                  step="0.50"
                  min={0}
                  className="field-input tnum"
                  value={(policy.return_shipping_fee_cents / 100).toFixed(2)}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      return_shipping_fee_cents: Math.round((Number.parseFloat(e.target.value) || 0) * 100),
                    })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Refund restocking fee (%)</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  className="field-input tnum"
                  value={policy.restocking_fee_pct}
                  onChange={(e) => setPolicy({ ...policy, restocking_fee_pct: Number(e.target.value) || 0 })}
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-xs font-medium text-muted">Waive return shipping fee for:</div>
              <div className="flex flex-wrap gap-2">
                {(["exchange", "store_credit", "refund", "keep_item"] as ReturnResolution[]).map((res) => {
                  const active = policy.free_shipping_resolutions.includes(res);
                  return (
                    <button
                      key={res}
                      type="button"
                      onClick={() => toggleFreeShipping(res)}
                      className={active ? "btn-primary" : "btn-secondary"}
                    >
                      {RESOLUTION_LABELS[res]}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="edge-card p-5 space-y-4">
            <div className="text-[14px] font-semibold text-foreground">Automation caps &amp; fraud thresholds</div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Auto-approve cash cap ({policy.currency})</label>
                <input
                  type="number"
                  min={0}
                  className="field-input tnum"
                  value={(policy.auto_approve_max_cents / 100).toFixed(0)}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      auto_approve_max_cents: Math.round((Number.parseFloat(e.target.value) || 0) * 100),
                    })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Keep-item cap ({policy.currency})</label>
                <input
                  type="number"
                  min={0}
                  className="field-input tnum"
                  value={(policy.keep_item_max_cents / 100).toFixed(0)}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      keep_item_max_cents: Math.round((Number.parseFloat(e.target.value) || 0) * 100),
                    })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">90-day repeat returner limit</label>
                <input
                  type="number"
                  min={1}
                  className="field-input tnum"
                  value={policy.repeat_returner_limit_90d}
                  onChange={(e) => setPolicy({ ...policy, repeat_returner_limit_90d: Number(e.target.value) || 1 })}
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-xs font-medium text-muted">Require photo evidence &amp; visual check for:</div>
              <div className="flex flex-wrap gap-2">
                {(["damaged", "defective", "wrong_item", "not_as_described"] as ReturnReason[]).map((r) => {
                  const active = policy.require_photo_reasons.includes(r);
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => togglePhotoReason(r)}
                      className={active ? "btn-primary" : "btn-secondary"}
                    >
                      {REASON_LABELS[r]}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Live Rule Simulator */}
        <aside className="space-y-4">
          <div className="edge-card p-5 space-y-4 lg:sticky lg:top-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[14px] font-semibold text-foreground">Live rule simulator</div>
                <p className="text-xs text-muted">Test any scenario against saved rules.</p>
              </div>
              <button type="button" className="btn-secondary" onClick={() => void runSimulation()}>
                <Play size={12} />
                <span>Run</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Order value ({policy.currency})</label>
                <input
                  type="number"
                  className="field-input tnum"
                  value={simSubtotal}
                  onChange={(e) => setSimSubtotal(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Days since delivery</label>
                <input
                  type="number"
                  className="field-input tnum"
                  value={simDays}
                  onChange={(e) => setSimDays(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Reason</label>
                <select
                  className="field-input"
                  value={simReason}
                  onChange={(e) => setSimReason(e.target.value as ReturnReason)}
                >
                  {(Object.keys(REASON_LABELS) as ReturnReason[]).map((k) => (
                    <option key={k} value={k}>
                      {REASON_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Resolution</label>
                <select
                  className="field-input"
                  value={simResolution}
                  onChange={(e) => setSimResolution(e.target.value as ReturnResolution)}
                >
                  {(Object.keys(RESOLUTION_LABELS) as ReturnResolution[]).map((k) => (
                    <option key={k} value={k}>
                      {RESOLUTION_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Item tags</label>
                <input
                  className="field-input"
                  placeholder="final-sale"
                  value={simTags}
                  onChange={(e) => setSimTags(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Prior returns (90d)</label>
                <input
                  type="number"
                  min={0}
                  className="field-input tnum"
                  value={simPrior90d}
                  onChange={(e) => setSimPrior90d(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5 text-xs text-foreground">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={simIsEu} onChange={(e) => setSimIsEu(e.target.checked)} />
                <span>EU customer address (14-day withdrawal floor)</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={simHasPhoto} onChange={(e) => setSimHasPhoto(e.target.checked)} />
                <span>Photo evidence uploaded</span>
              </label>
            </div>

            {simResult ? (
              <div className="sunken-panel p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="stat-label">Verdict</span>
                  <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${verdictTone}`}>
                    {simResult.verdict.replaceAll("_", " ")}
                  </span>
                </div>

                <dl className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-muted">Effective window</dt>
                    <dd className="tnum text-foreground">{simResult.effectiveWindowDays} days</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted">Return shipping fee</dt>
                    <dd className="tnum text-foreground">
                      {simResult.shippingFeeCents > 0 ? fmtMoney(simResult.shippingFeeCents, policy.currency) : "Waived"}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted">Store credit bonus</dt>
                    <dd className="tnum text-success">
                      {simResult.bonusCreditCents > 0 ? `+${fmtMoney(simResult.bonusCreditCents, policy.currency)}` : fmtMoney(0, policy.currency)}
                    </dd>
                  </div>
                  <div className="flex justify-between border-t border-border pt-1.5 font-semibold">
                    <dt className="text-foreground">Net payout / credit</dt>
                    <dd className="tnum text-foreground">{fmtMoney(simResult.netPayoutCents, policy.currency)}</dd>
                  </div>
                </dl>

                <ul className="list-disc space-y-1 border-t border-border pt-2 pl-4 text-xs text-muted">
                  {simResult.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </aside>
      </div>

      {toast ? <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} /> : null}
    </div>
  );
}
