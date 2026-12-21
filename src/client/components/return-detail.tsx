import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  ClipboardCheck,
  Copy,
  ExternalLink,
  FileText,
  Package,
  ShieldAlert,
  Sparkles,
  Tag,
  Upload,
  XCircle,
} from "lucide-react";
import { openChat, useChatCommands, useChatContext, useHasChat, useHostChanges } from "@clawnify/app/client";
import {
  api,
  DISPOSITION_LABELS,
  fmtMoney,
  fmtRelativeDate,
  GRADE_LABELS,
  REASON_LABELS,
  type Disposition,
  type EvidencePacketPayload,
  type InspectionGrade,
  type ReturnDetailPayload,
  type ReturnResolution,
} from "../api";
import { FlagBadge, Modal, ResolutionBadge, StatusBadge, Toast } from "./ui";

type DetailTab = "overview" | "inspection" | "activity" | "evidence";

export function ReturnDetail() {
  const { id } = useParams<{ id: string }>();
  const hasChat = useHasChat();
  const [data, setData] = useState<ReturnDetailPayload | null>(null);
  const [packet, setPacket] = useState<EvidencePacketPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<DetailTab>("overview");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: "info" | "error" | "success" } | null>(null);

  // Inspection form
  const [grade, setGrade] = useState<InspectionGrade>("like_new");
  const [disposition, setDisposition] = useState<Disposition>("restocked");
  const [inspectionNotes, setInspectionNotes] = useState("");
  const [uploading, setUploading] = useState(false);

  // Modals
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState<"RETURN_PERIOD_ENDED" | "FINAL_SALE" | "OTHER">("OTHER");
  const [declineNote, setDeclineNote] = useState("");

  const [labelOpen, setLabelOpen] = useState(false);
  const [labelMode, setLabelMode] = useState<"easypost" | "shippo" | "manual">("manual");
  const [manualCarrier, setManualCarrier] = useState("USPS");
  const [manualService, setManualService] = useState("Ground Advantage Return");
  const [manualTracking, setManualTracking] = useState("");
  const [manualCost, setManualCost] = useState("6.85");

  const [resolveOpen, setResolveOpen] = useState(false);
  const [resolveChoice, setResolveChoice] = useState<ReturnResolution>("refund");
  const [resolveNote, setResolveNote] = useState("");

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const detail = await api.getReturn(id);
      setData(detail);
      setGrade(detail.return.inspection_grade === "pending" ? "like_new" : detail.return.inspection_grade);
      setDisposition(detail.return.disposition === "pending" ? "restocked" : detail.return.disposition);
      setInspectionNotes(detail.return.inspection_notes || "");
      setResolveChoice(detail.return.resolution);
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : "Could not load return.", tone: "error" });
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (tab === "evidence" && id && !packet) {
      api.getEvidencePacket(id).then(setPacket).catch(() => null);
    }
  }, [tab, id, packet]);

  useHostChanges(() => {
    void load();
    setPacket(null);
  });

  const ret = data?.return;

  useChatContext(
    ret
      ? {
          label: "Return",
          record: { type: "return", id: ret.id, label: `${ret.rma_number} (${ret.customer_name || ret.customer_email})` },
        }
      : null,
  );

  useChatCommands(
    ret
      ? [
          {
            id: "draft-customer-update",
            label: "Draft customer reply",
            description: "Write a clear return status update for this shopper",
            icon: "mail",
            prompt: `Read return ${ret.id} (${ret.rma_number}) and draft a concise, empathetic status reply to the customer summarizing the policy outcome and next steps.`,
          },
          {
            id: "summarize-evidence",
            label: "Summarize dispute evidence",
            description: "Compile order, tracking, and inspection facts for OpenDisputes",
            icon: "file-text",
            prompt: `Fetch GET /api/returns/${ret.id}/evidence-packet and summarize the chronological evidence, 90-day return count, and warehouse findings for a chargeback rebuttal.`,
          },
        ]
      : [],
  );

  async function runAction(fn: () => Promise<unknown>, successMsg: string) {
    setBusy(true);
    try {
      await fn();
      setToast({ message: successMsg, tone: "success" });
      setPacket(null);
      await load();
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : "Action failed.", tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function handleUpload(file: File | null) {
    if (!file || !id) return;
    setUploading(true);
    try {
      await api.uploadAttachment(id, file, "inspection_photo");
      setToast({ message: `Uploaded ${file.name}.`, tone: "success" });
      await load();
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : "Upload failed.", tone: "error" });
    } finally {
      setUploading(false);
    }
  }

  if (loading && !data) {
    return <div className="px-6 py-12 text-center text-muted">Loading return record...</div>;
  }

  if (!ret || !data) {
    return (
      <div className="px-6 py-12 text-center">
        <p className="text-muted">Return record not found.</p>
        <Link to="/" className="btn-secondary mt-3">
          Back to returns
        </Link>
      </div>
    );
  }

  const canApprove = ret.status === "requested";
  const canLabel = ret.status === "approved" || ret.status === "requested" || !ret.tracking_number;
  const canResolve = ret.status !== "resolved" && ret.status !== "declined" && ret.status !== "canceled";
  const canDecline = ret.status !== "resolved" && ret.status !== "declined" && ret.status !== "canceled";

  return (
    <div className="flex flex-col">
      {/* Top record header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Link to="/" className="btn-secondary px-2" aria-label="Back to returns">
            <ArrowLeft size={14} />
          </Link>
          <h1 className="tnum text-[18px] font-semibold tracking-tight text-foreground">{ret.rma_number}</h1>
          <StatusBadge status={ret.status} />
          <ResolutionBadge resolution={ret.resolution} bonusCents={ret.bonus_credit_cents} currency={ret.currency} />
          {ret.fraud_flag ? <FlagBadge label="Fraud flagged" tone="danger" /> : null}
          {ret.requires_human_approval ? <FlagBadge label="Human sign-off required" tone="warning" /> : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasChat ? (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => openChat(`Review return ${ret.rma_number} (id: ${ret.id}) and suggest the next step.`)}
            >
              <Sparkles size={13} />
              <span>Ask AI</span>
            </button>
          ) : null}

          {canApprove ? (
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() =>
                runAction(() => api.approveReturn(ret.id, { sync_shopify: true }), `Approved ${ret.rma_number}.`)
              }
            >
              <Check size={13} />
              <span>Approve return</span>
            </button>
          ) : null}

          {canLabel && ret.resolution !== "keep_item" && ret.status !== "declined" ? (
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => setLabelOpen(true)}>
              <Tag size={13} />
              <span>{ret.tracking_number ? "Update label" : "Issue label"}</span>
            </button>
          ) : null}

          {canResolve ? (
            <button type="button" className="btn-primary" disabled={busy} onClick={() => setResolveOpen(true)}>
              <ClipboardCheck size={13} />
              <span>Resolve</span>
            </button>
          ) : null}

          {canDecline ? (
            <button type="button" className="btn-danger" disabled={busy} onClick={() => setDeclineOpen(true)}>
              <XCircle size={13} />
              <span>Decline</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* Fraud / Review callout */}
      {ret.fraud_flag ? (
        <div className="mx-6 mt-4 flex items-start gap-2.5 rounded-lg bg-danger-tint px-4 py-3 text-[13px] text-danger">
          <ShieldAlert size={16} className="mt-0.5 shrink-0" />
          <div>
            <div className="font-semibold">Return flagged for fraud or abuse review</div>
            <p className="mt-0.5 text-xs">{ret.fraud_reason || "Flagged by policy or warehouse inspection."}</p>
          </div>
        </div>
      ) : null}

      {/* Attio 2-column record body: left rail + right tabbed workspace */}
      <div className="grid grid-cols-1 gap-6 px-6 py-5 lg:grid-cols-[290px_minmax(0,1fr)]">
        {/* Left details rail */}
        <aside className="space-y-4">
          <div className="edge-card p-4 space-y-3">
            <div className="stat-label">Customer &amp; order</div>
            <div>
              <div className="font-semibold text-foreground">{ret.customer_name || "Customer"}</div>
              <div className="text-xs text-muted">{ret.customer_email}</div>
            </div>
            <dl className="space-y-1.5 border-t border-border pt-3 text-xs">
              <div className="flex justify-between">
                <dt className="text-muted">Order</dt>
                <dd className="tnum font-medium text-foreground">{ret.order_number}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Source</dt>
                <dd className="text-foreground">{ret.source.replaceAll("_", " ")}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Prior returns (90d)</dt>
                <dd className={`tnum font-medium ${data.prior_returns_90d >= 3 ? "text-danger" : "text-foreground"}`}>
                  {data.prior_returns_90d}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Shopify sync</dt>
                <dd className="text-foreground">{ret.shopify_synced ? "Synced" : "Local only"}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Created</dt>
                <dd className="tnum text-foreground">{fmtRelativeDate(ret.created_at)}</dd>
              </div>
            </dl>
          </div>

          <div className="edge-card p-4 space-y-2.5">
            <div className="stat-label">Payout breakdown</div>
            <dl className="space-y-1.5 text-xs">
              <div className="flex justify-between">
                <dt className="text-muted">Items subtotal</dt>
                <dd className="tnum text-foreground">{fmtMoney(ret.items_subtotal_cents, ret.currency)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Return shipping fee</dt>
                <dd className="tnum text-foreground">
                  {ret.shipping_fee_cents > 0 ? `-${fmtMoney(ret.shipping_fee_cents, ret.currency)}` : "Waived"}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Restocking fee</dt>
                <dd className="tnum text-foreground">
                  {ret.restocking_fee_cents > 0 ? `-${fmtMoney(ret.restocking_fee_cents, ret.currency)}` : fmtMoney(0, ret.currency)}
                </dd>
              </div>
              {ret.bonus_credit_cents > 0 ? (
                <div className="flex justify-between text-success">
                  <dt>Store credit bonus</dt>
                  <dd className="tnum font-medium">+{fmtMoney(ret.bonus_credit_cents, ret.currency)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-border pt-2 text-[13px] font-semibold">
                <dt className="text-foreground">Net payout / credit</dt>
                <dd className="tnum text-foreground">{fmtMoney(ret.net_payout_cents, ret.currency)}</dd>
              </div>
            </dl>
          </div>

          <div className="edge-card p-4 space-y-2.5">
            <div className="stat-label">Reverse logistics</div>
            {ret.tracking_number ? (
              <div className="space-y-1.5 text-xs">
                <div className="font-medium text-foreground">
                  {ret.carrier} {ret.service ? `· ${ret.service}` : ""}
                </div>
                <div className="tnum break-all text-muted">{ret.tracking_number}</div>
                {ret.label_cost_cents > 0 ? (
                  <div className="tnum text-muted">Postage cost: {fmtMoney(ret.label_cost_cents, ret.currency)}</div>
                ) : null}
                <div className="flex flex-wrap gap-2 pt-1">
                  {ret.tracking_url ? (
                    <a href={ret.tracking_url} target="_blank" rel="noreferrer" className="btn-secondary">
                      <ExternalLink size={12} />
                      <span>Track</span>
                    </a>
                  ) : null}
                  {ret.label_url ? (
                    <a href={ret.label_url} target="_blank" rel="noreferrer" className="btn-secondary">
                      <FileText size={12} />
                      <span>Label PDF</span>
                    </a>
                  ) : null}
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted">
                {ret.resolution === "keep_item"
                  ? "Keep-item resolution: no return shipment required."
                  : "No return label issued yet."}
              </p>
            )}
          </div>
        </aside>

        {/* Right main workspace */}
        <section className="min-w-0 space-y-4">
          {/* Tab strip */}
          <div className="flex flex-wrap items-center gap-1 border-b border-border pb-2">
            {(
              [
                { id: "overview", label: "Overview" },
                { id: "inspection", label: `Inspection & Photos (${data.attachments.length})` },
                { id: "activity", label: `Activity (${data.events.length})` },
                { id: "evidence", label: "Evidence Packet" },
              ] as Array<{ id: DetailTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${
                  tab === t.id ? "bg-sunken text-foreground" : "text-muted hover:text-foreground"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === "overview" ? (
            <div className="space-y-4">
              {/* Returned items */}
              <div className="edge-card overflow-hidden">
                <div className="border-b border-border px-4 py-2.5 text-xs font-semibold text-foreground">
                  Returned line items ({data.items.length})
                </div>
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-border bg-sunken text-xs text-muted">
                      <th className="px-4 py-2 font-medium">Product</th>
                      <th className="px-4 py-2 font-medium">SKU</th>
                      <th className="px-4 py-2 font-medium">Exchange target</th>
                      <th className="px-4 py-2 text-right font-medium">Qty</th>
                      <th className="px-4 py-2 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.items.map((it) => (
                      <tr key={it.id}>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-foreground">{it.title}</div>
                          {it.variant_title ? <div className="text-xs text-muted">{it.variant_title}</div> : null}
                        </td>
                        <td className="tnum px-4 py-2.5 text-xs text-muted">{it.sku || "-"}</td>
                        <td className="px-4 py-2.5 text-xs text-foreground">{it.exchange_variant_title || "-"}</td>
                        <td className="tnum px-4 py-2.5 text-right text-foreground">{it.quantity}</td>
                        <td className="tnum px-4 py-2.5 text-right font-medium text-foreground">
                          {fmtMoney(it.unit_price_cents * it.quantity, ret.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Reason & Policy explanation */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="edge-card p-4 space-y-2">
                  <div className="stat-label">Customer submission</div>
                  <div className="text-[13px] font-medium text-foreground">
                    Reason: {REASON_LABELS[ret.reason] ?? ret.reason}
                  </div>
                  <p className="text-[13px] text-muted">
                    {ret.customer_note || "No written note provided by customer."}
                  </p>
                </div>

                <div className="edge-card p-4 space-y-2">
                  <div className="stat-label">Policy evaluation ({ret.policy_verdict.replaceAll("_", " ")})</div>
                  <ul className="list-disc space-y-1 pl-4 text-[13px] text-muted">
                    {ret.policy_reasons.length > 0 ? (
                      ret.policy_reasons.map((r, idx) => <li key={idx}>{r}</li>)
                    ) : (
                      <li>Evaluated against store policy rules.</li>
                    )}
                  </ul>
                </div>
              </div>

              {/* Warehouse summary */}
              <div className="edge-card p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Package size={16} className="text-muted" />
                  <div>
                    <div className="text-[13px] font-medium text-foreground">
                      Warehouse grade: {GRADE_LABELS[ret.inspection_grade]} · Disposition:{" "}
                      {DISPOSITION_LABELS[ret.disposition]}
                    </div>
                    <div className="text-xs text-muted">
                      {ret.inspection_notes || "Not inspected at warehouse yet."}
                    </div>
                  </div>
                </div>
                <button type="button" className="btn-secondary" onClick={() => setTab("inspection")}>
                  Log inspection
                </button>
              </div>
            </div>
          ) : null}

          {tab === "inspection" ? (
            <div className="space-y-4">
              <div className="edge-card p-4 space-y-3">
                <div className="text-[14px] font-semibold text-foreground">Warehouse receiving &amp; grading</div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted">Physical condition grade</label>
                    <select
                      className="field-input"
                      value={grade}
                      onChange={(e) => setGrade(e.target.value as InspectionGrade)}
                    >
                      {(Object.keys(GRADE_LABELS) as InspectionGrade[]).map((g) => (
                        <option key={g} value={g}>
                          {GRADE_LABELS[g]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted">Inventory disposition</label>
                    <select
                      className="field-input"
                      value={disposition}
                      onChange={(e) => setDisposition(e.target.value as Disposition)}
                    >
                      {(Object.keys(DISPOSITION_LABELS) as Disposition[]).map((d) => (
                        <option key={d} value={d}>
                          {DISPOSITION_LABELS[d]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">Inspection notes (weight, tags, defects)</label>
                  <textarea
                    rows={3}
                    className="field-textarea"
                    placeholder="Record parcel weight vs outbound manifest, hangtag state, or defect photos..."
                    value={inspectionNotes}
                    onChange={(e) => setInspectionNotes(e.target.value)}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted">
                    Selecting "Wrong item / fraud" automatically flags the return and blocks automated refunds.
                  </span>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={busy}
                    onClick={() =>
                      runAction(
                        () => api.inspectReturn(ret.id, { grade, disposition, notes: inspectionNotes }),
                        "Saved warehouse inspection.",
                      )
                    }
                  >
                    Save inspection
                  </button>
                </div>
              </div>

              <div className="edge-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-[14px] font-semibold text-foreground">Photos &amp; evidence files</div>
                  <label className="btn-secondary cursor-pointer">
                    <Upload size={13} />
                    <span>{uploading ? "Uploading..." : "Upload photo"}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      className="hidden"
                      disabled={uploading}
                      onChange={(e) => void handleUpload(e.target.files?.[0] ?? null)}
                    />
                  </label>
                </div>

                {data.attachments.length === 0 ? (
                  <p className="text-xs text-muted">
                    No customer or warehouse photos uploaded yet. Upload receiving or defect photos to attach them to the evidence packet.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {data.attachments.map((att) => (
                      <a
                        key={att.id}
                        href={`/api/returns/${ret.id}/attachments/${att.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="sunken-panel flex items-center justify-between px-3 py-2.5 text-xs no-underline hover:opacity-90"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-foreground">{att.filename}</div>
                          <div className="text-muted">
                            {att.kind.replaceAll("_", " ")} · {(att.size_bytes / 1024).toFixed(1)} KB
                          </div>
                        </div>
                        <ExternalLink size={13} className="shrink-0 text-muted" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {tab === "activity" ? (
            <div className="edge-card divide-y divide-border">
              {data.events.map((ev) => (
                <div key={ev.id} className="flex items-start justify-between gap-4 px-4 py-3 text-[13px]">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-foreground">{ev.actor_label}</span>
                      <span className="rounded-md bg-sunken px-1.5 py-0.5 text-[11px] text-muted">
                        {ev.actor_type.replaceAll("_", " ")}
                      </span>
                      <span className="text-xs text-faint">{ev.event_type.replaceAll("_", " ")}</span>
                    </div>
                    <p className="text-muted">{ev.summary}</p>
                  </div>
                  <span className="tnum shrink-0 text-xs text-faint">{fmtRelativeDate(ev.created_at)}</span>
                </div>
              ))}
            </div>
          ) : null}

          {tab === "evidence" ? (
            <div className="edge-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[14px] font-semibold text-foreground">Chargeback &amp; OpenDisputes evidence packet</div>
                  <p className="mt-0.5 text-xs text-muted">
                    Compiles policy terms, 90-day return history, carrier tracking, warehouse inspection grade, and chronological audit trail.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      if (!packet) return;
                      void navigator.clipboard.writeText(JSON.stringify(packet, null, 2));
                      setToast({ message: "Copied evidence packet JSON for OpenDisputes.", tone: "success" });
                    }}
                  >
                    <Copy size={13} />
                    <span>Copy JSON</span>
                  </button>
                  <a
                    href={`/api/returns/${ret.id}/evidence-packet?format=html`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-primary"
                  >
                    <ExternalLink size={13} />
                    <span>Printable packet</span>
                  </a>
                </div>
              </div>

              {packet ? (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sunken-panel p-3">
                      <div className="stat-label">Customer history</div>
                      <div className="mt-1 tnum font-semibold text-foreground">
                        {packet.customer.prior_returns_90d} prior returns in 90d
                      </div>
                      <div className="text-muted">{packet.customer.email}</div>
                    </div>
                    <div className="sunken-panel p-3">
                      <div className="stat-label">Inspection finding</div>
                      <div className="mt-1 font-semibold text-foreground">
                        {GRADE_LABELS[packet.return_record.inspection_grade]}
                      </div>
                      <div className="text-muted">Disposition: {DISPOSITION_LABELS[packet.return_record.disposition]}</div>
                    </div>
                    <div className="sunken-panel p-3">
                      <div className="stat-label">Evidence artifacts</div>
                      <div className="mt-1 tnum font-semibold text-foreground">
                        {packet.attachments.length} files · {packet.audit_trail.length} events
                      </div>
                      <div className="text-muted">{packet.return_record.tracking_number || "No carrier scan"}</div>
                    </div>
                  </div>
                  <pre className="sunken-panel max-h-72 overflow-auto p-3 text-[11px] leading-relaxed text-muted">
                    {JSON.stringify(packet, null, 2)}
                  </pre>
                </div>
              ) : (
                <div className="text-xs text-muted">Building evidence packet...</div>
              )}
            </div>
          ) : null}
        </section>
      </div>

      {/* Issue / Record Label Modal */}
      <Modal
        open={labelOpen}
        title="Issue return shipping label"
        subtitle="Buy the cheapest scan-based return label via EasyPost or Shippo, or log manual carrier tracking."
        onClose={() => setLabelOpen(false)}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setLabelOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  await api.issueLabel(ret.id, {
                    provider: labelMode,
                    ...(labelMode === "manual"
                      ? {
                          carrier: manualCarrier,
                          service: manualService,
                          tracking_number: manualTracking,
                          label_cost_cents: Math.round(Number.parseFloat(manualCost || "0") * 100),
                        }
                      : {}),
                  });
                  setLabelOpen(false);
                }, "Return label saved.")
              }
            >
              {labelMode === "manual" ? "Save tracking" : `Buy via ${labelMode}`}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Label provider</label>
            <select
              className="field-input"
              value={labelMode}
              onChange={(e) => setLabelMode(e.target.value as "easypost" | "shippo" | "manual")}
            >
              <option value="manual">Manual tracking number</option>
              <option value="easypost">EasyPost (cheapest return rate)</option>
              <option value="shippo">Shippo (scan-based return label)</option>
            </select>
          </div>

          {labelMode === "manual" ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">Carrier</label>
                  <input className="field-input" value={manualCarrier} onChange={(e) => setManualCarrier(e.target.value)} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">Postage cost ({ret.currency})</label>
                  <input className="field-input tnum" value={manualCost} onChange={(e) => setManualCost(e.target.value)} />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Service</label>
                <input className="field-input" value={manualService} onChange={(e) => setManualService(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Tracking number</label>
                <input
                  className="field-input tnum"
                  placeholder="1Z999AA10123456784"
                  value={manualTracking}
                  onChange={(e) => setManualTracking(e.target.value)}
                />
              </div>
            </>
          ) : (
            <p className="sunken-panel p-3 text-xs text-muted">
              Purchases a prepaid return label from the customer shipping address back to your return warehouse configured in Settings, and attaches tracking to Shopify when connected.
            </p>
          )}
        </div>
      </Modal>

      {/* Resolve Modal */}
      <Modal
        open={resolveOpen}
        title={`Resolve ${ret.rma_number}`}
        subtitle="Finalize payout or store credit and close the return in Shopify when connected."
        onClose={() => setResolveOpen(false)}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setResolveOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  await api.resolveReturn(ret.id, { resolution: resolveChoice, note: resolveNote.trim() || undefined });
                  setResolveOpen(false);
                }, `Resolved ${ret.rma_number}.`)
              }
            >
              Confirm resolution
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Final resolution</label>
            <select
              className="field-input"
              value={resolveChoice}
              onChange={(e) => setResolveChoice(e.target.value as ReturnResolution)}
            >
              <option value="exchange">Exchange</option>
              <option value="store_credit">Store credit</option>
              <option value="refund">Original payment refund</option>
              <option value="keep_item">Keep item (returnless)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Resolution note</label>
            <textarea
              rows={2}
              className="field-textarea"
              placeholder="Optional note for audit trail..."
              value={resolveNote}
              onChange={(e) => setResolveNote(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      {/* Decline Modal */}
      <Modal
        open={declineOpen}
        title={`Decline ${ret.rma_number}`}
        subtitle="Declining sets net payout to $0 and logs a policy justification for chargeback defense."
        onClose={() => setDeclineOpen(false)}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setDeclineOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-danger"
              disabled={busy || !declineNote.trim()}
              onClick={() =>
                runAction(async () => {
                  await api.declineReturn(ret.id, { reason: declineReason, note: declineNote.trim() });
                  setDeclineOpen(false);
                }, `Declined ${ret.rma_number}.`)
              }
            >
              Confirm decline
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Shopify decline reason</label>
            <select
              className="field-input"
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value as "RETURN_PERIOD_ENDED" | "FINAL_SALE" | "OTHER")}
            >
              <option value="OTHER">Policy / inspection failure (Other)</option>
              <option value="RETURN_PERIOD_ENDED">Return period ended</option>
              <option value="FINAL_SALE">Final sale item</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Written explanation (required)</label>
            <textarea
              rows={3}
              className="field-textarea"
              placeholder="Explain why the return does not meet policy (saved in audit log and evidence packet)..."
              value={declineNote}
              onChange={(e) => setDeclineNote(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      {toast ? <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} /> : null}
    </div>
  );
}
