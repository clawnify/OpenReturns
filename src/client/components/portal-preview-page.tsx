import { useEffect, useState } from "react";
import { Copy, ExternalLink, RefreshCw, Save } from "lucide-react";
import { api, type PolicyConfig } from "../api";
import { Toast } from "./ui";

export function PortalPreviewPage() {
  const [policy, setPolicy] = useState<PolicyConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);
  const [toast, setToast] = useState<{ message: string; tone: "info" | "error" | "success" } | null>(null);

  useEffect(() => {
    api
      .getPolicy()
      .then(setPolicy)
      .catch((err) => setToast({ message: err instanceof Error ? err.message : "Could not load portal config.", tone: "error" }));
  }, []);

  async function handleSave() {
    if (!policy) return;
    setSaving(true);
    try {
      const updated = await api.updatePolicy({
        merchant_name: policy.merchant_name,
        portal_headline: policy.portal_headline,
        portal_instructions: policy.portal_instructions,
        refund_policy_url: policy.refund_policy_url,
      });
      setPolicy(updated);
      setIframeKey((k) => k + 1);
      setToast({ message: "Shopper portal branding updated.", tone: "success" });
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : "Could not update branding.", tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  const portalUrl = typeof window !== "undefined" ? `${window.location.origin}/portal` : "/portal";

  if (!policy) {
    return <div className="px-6 py-12 text-center text-muted">Loading shopper portal settings...</div>;
  }

  return (
    <div className="flex flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-3.5">
        <div>
          <h1 className="text-[18px] font-semibold tracking-tight text-foreground">Shopper Portal</h1>
          <p className="text-xs text-muted">
            Public self-serve returns link served at <code className="text-foreground">/portal</code> for order lookup, exchange incentives, and photo uploads.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              void navigator.clipboard.writeText(portalUrl);
              setToast({ message: "Copied public portal URL.", tone: "success" });
            }}
          >
            <Copy size={13} />
            <span>Copy link</span>
          </button>
          <a href="/portal" target="_blank" rel="noreferrer" className="btn-primary">
            <ExternalLink size={13} />
            <span>Open live portal</span>
          </a>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 px-6 py-5 lg:grid-cols-[340px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <div className="edge-card p-4 space-y-3">
            <div className="text-[14px] font-semibold text-foreground">Portal copy &amp; branding</div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Brand name</label>
              <input
                className="field-input"
                value={policy.merchant_name}
                onChange={(e) => setPolicy({ ...policy, merchant_name: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Headline</label>
              <input
                className="field-input"
                value={policy.portal_headline}
                onChange={(e) => setPolicy({ ...policy, portal_headline: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Instructions</label>
              <textarea
                rows={3}
                className="field-textarea"
                value={policy.portal_instructions}
                onChange={(e) => setPolicy({ ...policy, portal_instructions: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Refund policy URL (linked in portal &amp; evidence packets)</label>
              <input
                className="field-input"
                value={policy.refund_policy_url}
                onChange={(e) => setPolicy({ ...policy, refund_policy_url: e.target.value })}
              />
            </div>
            <button type="button" className="btn-primary w-full" disabled={saving} onClick={handleSave}>
              <Save size={13} />
              <span>{saving ? "Saving..." : "Save & refresh preview"}</span>
            </button>
          </div>

          <div className="sunken-panel p-4 space-y-2 text-xs">
            <div className="stat-label">Demo orders to try in portal</div>
            <p className="text-muted">Use these seeded orders in the live preview to walk through the shopper flow:</p>
            <div className="space-y-1.5 pt-1">
              <div className="edge-card px-3 py-2">
                <div className="tnum font-semibold text-foreground">#1058 · US Order ($184.00)</div>
                <div className="text-muted">claire.bennett@example.com</div>
              </div>
              <div className="edge-card px-3 py-2">
                <div className="tnum font-semibold text-foreground">#1061 · EU Order (EUR 135.00)</div>
                <div className="text-muted">lukas.weber@example.de</div>
              </div>
            </div>
          </div>
        </aside>

        <section className="edge-card flex flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-border bg-sunken px-4 py-2 text-xs text-muted">
            <span className="tnum truncate">{portalUrl}</span>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setIframeKey((k) => k + 1)}
            >
              <RefreshCw size={12} />
              <span>Reload</span>
            </button>
          </div>
          <iframe
            key={iframeKey}
            src="/portal"
            title="Live shopper returns portal preview"
            className="h-[680px] w-full border-0 bg-background"
          />
        </section>
      </div>

      {toast ? <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} /> : null}
    </div>
  );
}
