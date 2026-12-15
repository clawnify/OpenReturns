import { useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import {
  api,
  fmtMoney,
  REASON_LABELS,
  RESOLUTION_LABELS,
  STATUS_LABELS,
  type OrderRecord,
  type ReturnReason,
  type ReturnResolution,
  type ReturnStatus,
} from "../api";

export function StatusBadge({ status }: { status: ReturnStatus }) {
  const tone =
    status === "resolved" || status === "approved"
      ? "bg-success-tint text-success"
      : status === "declined" || status === "canceled"
        ? "bg-danger-tint text-danger"
        : status === "requested" || status === "inspected"
          ? "bg-warning-tint text-warning"
          : "bg-info-tint text-info";

  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ${tone}`}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function ResolutionBadge({
  resolution,
  bonusCents,
  currency,
}: {
  resolution: ReturnResolution;
  bonusCents?: number;
  currency?: string;
}) {
  const tone =
    resolution === "exchange" || resolution === "store_credit"
      ? "bg-success-tint text-success"
      : resolution === "keep_item"
        ? "bg-info-tint text-info"
        : "bg-sunken text-muted";

  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ${tone}`}>
      <span>{RESOLUTION_LABELS[resolution] ?? resolution}</span>
      {bonusCents && bonusCents > 0 && currency ? (
        <span className="tnum">+{fmtMoney(bonusCents, currency)}</span>
      ) : null}
    </span>
  );
}

export function FlagBadge({ label, tone = "warning" }: { label: string; tone?: "warning" | "danger" | "info" }) {
  const cls =
    tone === "danger"
      ? "bg-danger-tint text-danger"
      : tone === "info"
        ? "bg-info-tint text-info"
        : "bg-warning-tint text-warning";
  return <span className={`inline-flex items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium ${cls}`}>{label}</span>;
}

export function Toast({ message, tone = "info", onClose }: { message: string; tone?: "info" | "error" | "success"; onClose: () => void }) {
  const cls =
    tone === "error"
      ? "bg-danger-tint text-danger"
      : tone === "success"
        ? "bg-success-tint text-success"
        : "bg-sunken text-foreground";
  return (
    <div
      role="status"
      className={`fixed right-5 bottom-5 z-50 flex max-w-md items-center gap-3 rounded-lg px-3.5 py-2.5 text-[13px] font-medium float-dialog ${cls}`}
    >
      <span className="flex-1">{message}</span>
      <button type="button" onClick={onClose} className="opacity-70 hover:opacity-100" aria-label="Dismiss notification">
        <X size={14} />
      </button>
    </div>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/25 p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="float-dialog flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden">
        <div className="flex items-start justify-between border-b border-border px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-semibold text-foreground">{title}</h2>
            {subtitle ? <p className="mt-0.5 text-xs text-muted">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-muted hover:bg-sunken hover:text-foreground"
            aria-label="Close modal"
          >
            <X size={15} />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">{footer}</div> : null}
      </div>
    </div>
  );
}

export function CreateReturnModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState("");
  const [orderNumber, setOrderNumber] = useState("#1058");
  const [customerName, setCustomerName] = useState("Claire Bennett");
  const [customerEmail, setCustomerEmail] = useState("claire.bennett@example.com");
  const [currency, setCurrency] = useState("USD");
  const [itemTitle, setItemTitle] = useState("Heavyweight Oxford Shirt");
  const [itemSku, setItemSku] = useState("NL-SHIRT-M-WHT");
  const [itemPrice, setItemPrice] = useState("96.00");
  const [reason, setReason] = useState<ReturnReason>("too_small");
  const [resolution, setResolution] = useState<ReturnResolution>("exchange");
  const [daysSinceDelivery, setDaysSinceDelivery] = useState("5");
  const [isEu, setIsEu] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    api.listOrders().then((res) => setOrders(res.items)).catch(() => null);
  }, [open]);

  function pickOrder(id: string) {
    setSelectedOrderId(id);
    const ord = orders.find((o) => o.id === id);
    if (!ord) return;
    setOrderNumber(ord.order_number);
    setCustomerName(ord.customer_name);
    setCustomerEmail(ord.customer_email);
    setCurrency(ord.currency);
    setIsEu(ord.tags.includes("eu-order"));
    const first = ord.line_items[0];
    if (first) {
      setItemTitle(first.title);
      setItemSku(first.sku);
      setItemPrice((first.unit_price_cents / 100).toFixed(2));
    }
  }

  async function handleSubmit() {
    setError("");
    const cents = Math.round(Number.parseFloat(itemPrice || "0") * 100);
    if (!orderNumber.trim() || !customerEmail.trim() || !itemTitle.trim() || Number.isNaN(cents)) {
      setError("Enter an order number, valid customer email, item title, and price.");
      return;
    }
    setSaving(true);
    try {
      const ord = orders.find((o) => o.id === selectedOrderId);
      const first = ord?.line_items[0];
      const created = await api.createReturn({
        order_number: orderNumber.trim(),
        customer_name: customerName.trim(),
        customer_email: customerEmail.trim(),
        reason,
        resolution,
        customer_note: note.trim(),
        currency: currency.trim() || "USD",
        days_since_delivery: Math.max(0, Number.parseInt(daysSinceDelivery, 10) || 0),
        is_eu_order: isEu,
        items: [
          {
            fulfillment_line_item_id: first?.fulfillment_line_item_id ?? "",
            sku: itemSku.trim(),
            title: itemTitle.trim(),
            variant_title: first?.variant_title ?? "",
            quantity: 1,
            unit_price_cents: Math.max(0, cents),
            exchange_variant_title: "",
            tags: first?.tags ?? [],
          },
        ],
      });
      onCreated(created.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create return.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      title="Create return request"
      subtitle="Runs your active return policy immediately and logs an audit entry."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-primary" disabled={saving} onClick={handleSubmit}>
            {saving ? "Creating..." : "Create RMA"}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {orders.length > 0 ? (
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Prefill from synced order</label>
            <select
              className="field-input"
              value={selectedOrderId}
              onChange={(e) => pickOrder(e.target.value)}
            >
              <option value="">Manual entry</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.order_number} · {o.customer_name} ({fmtMoney(o.subtotal_cents, o.currency)})
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Order number</label>
            <input className="field-input" value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Days since delivery</label>
            <input
              type="number"
              min={0}
              className="field-input tnum"
              value={daysSinceDelivery}
              onChange={(e) => setDaysSinceDelivery(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Customer name</label>
            <input className="field-input" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Customer email</label>
            <input
              type="email"
              className="field-input"
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <label className="mb-1 block text-xs font-medium text-muted">Item title</label>
            <input className="field-input" value={itemTitle} onChange={(e) => setItemTitle(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Unit price ({currency})</label>
            <input className="field-input tnum" value={itemPrice} onChange={(e) => setItemPrice(e.target.value)} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Return reason</label>
            <select
              className="field-input"
              value={reason}
              onChange={(e) => setReason(e.target.value as ReturnReason)}
            >
              {(Object.keys(REASON_LABELS) as ReturnReason[]).map((k) => (
                <option key={k} value={k}>
                  {REASON_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Requested resolution</label>
            <select
              className="field-input"
              value={resolution}
              onChange={(e) => setResolution(e.target.value as ReturnResolution)}
            >
              {(Object.keys(RESOLUTION_LABELS) as ReturnResolution[]).map((k) => (
                <option key={k} value={k}>
                  {RESOLUTION_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-foreground">
          <input type="checkbox" checked={isEu} onChange={(e) => setIsEu(e.target.checked)} />
          <span>EU order (enforce 14-day statutory withdrawal floor)</span>
        </label>

        <div>
          <label className="mb-1 block text-xs font-medium text-muted">Customer or agent note</label>
          <textarea
            rows={2}
            className="field-textarea"
            placeholder="Context from support ticket or customer email..."
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        {error ? <p className="rounded-md bg-danger-tint px-3 py-2 text-xs text-danger">{error}</p> : null}
      </div>
    </Modal>
  );
}
