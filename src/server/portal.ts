import type { PolicyConfig, ReturnAttachmentRow, ReturnEventRow, ReturnItemRow, ReturnRow } from "./types.js";

function esc(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function fmtMoney(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency.toUpperCase(),
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

/**
 * Self-contained server-rendered shopper returns portal served at `/portal`.
 *
 * Lives outside the gated merchant SPA so shoppers on a custom domain or public
 * link never hit gated `/assets/*` bundles.
 */
export function renderShopperPortalHtml(policy: PolicyConfig, initialRma?: string): string {
  const safeName = esc(policy.merchant_name);
  const safeHeadline = esc(policy.portal_headline);
  const safeInstructions = esc(policy.portal_instructions);
  const bonusPct = policy.store_credit_bonus_pct;
  const shippingFeeText = fmtMoney(policy.return_shipping_fee_cents, policy.currency);
  const initialRmaJson = JSON.stringify(initialRma ?? "");
  const policyMetaJson = JSON.stringify({
    merchantName: policy.merchant_name,
    currency: policy.currency,
    returnWindowDays: policy.return_window_days,
    storeCreditBonusPct: policy.store_credit_bonus_pct,
    returnShippingFeeCents: policy.return_shipping_fee_cents,
    restockingFeePct: policy.restocking_fee_pct,
    requirePhotoReasons: policy.require_photo_reasons,
    freeShippingResolutions: policy.free_shipping_resolutions,
    refundPolicyUrl: policy.refund_policy_url,
  });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeName} | Returns &amp; Exchanges</title>
  <style>
    :root {
      --bg: #ffffff;
      --sunken: #f7f7f5;
      --fg: #1b1a19;
      --muted: #646360;
      --faint: #9a9893;
      --border: #e5e3de;
      --accent: #df3656;
      --accent-tint: #f9eded;
      --accent-text: #892f3b;
      --success: #2b5f3c;
      --success-tint: #dbf9e2;
      --warning: #664e27;
      --warning-tint: #f9efdf;
      --danger: #8a2f2d;
      --danger-tint: #f9edec;
      --font: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--fg);
      font-family: var(--font);
      font-size: 15px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }
    .shell {
      max-width: 680px;
      margin: 0 auto;
      padding: 32px 20px 64px;
    }
    .brand {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 20px;
      margin-bottom: 24px;
      border-bottom: 1px solid var(--border);
    }
    .brand-name {
      font-weight: 600;
      font-size: 16px;
      letter-spacing: -0.01em;
    }
    .brand-tag {
      font-size: 12px;
      color: var(--muted);
    }
    .steps {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-bottom: 24px;
    }
    .step-pill {
      padding: 8px 10px;
      border-radius: 8px;
      background: var(--sunken);
      color: var(--muted);
      font-size: 12px;
      font-weight: 500;
      text-align: center;
    }
    .step-pill.active {
      background: var(--fg);
      color: #ffffff;
    }
    .step-pill.done {
      background: var(--success-tint);
      color: var(--success);
    }
    .card {
      background: var(--bg);
      border-radius: 12px;
      box-shadow: inset 0 0 0 1px var(--border);
      padding: 24px;
    }
    h1 {
      margin: 0 0 6px;
      font-size: 22px;
      line-height: 1.25;
      letter-spacing: -0.01em;
      font-weight: 600;
    }
    .sub {
      margin: 0 0 20px;
      color: var(--muted);
      font-size: 14px;
    }
    label {
      display: block;
      font-size: 13px;
      font-weight: 500;
      color: var(--muted);
      margin-bottom: 6px;
    }
    input[type="text"], input[type="email"], select, textarea {
      width: 100%;
      min-height: 40px;
      padding: 8px 12px;
      border: 0;
      border-radius: 8px;
      background: var(--bg);
      color: var(--fg);
      font-family: inherit;
      font-size: 15px;
      box-shadow: inset 0 0 0 1px var(--border);
      margin-bottom: 14px;
    }
    textarea { min-height: 82px; resize: vertical; }
    input:focus, select:focus, textarea:focus {
      outline: none;
      box-shadow: inset 0 0 0 1px var(--fg), 0 0 0 3px #edebe7;
    }
    .row { display: flex; gap: 12px; align-items: center; }
    .between { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-height: 38px;
      padding: 0 16px;
      border: 0;
      border-radius: 8px;
      font-family: inherit;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      text-decoration: none;
    }
    .btn-primary { background: var(--fg); color: #ffffff; }
    .btn-primary:hover { background: #333130; }
    .btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-secondary {
      background: var(--bg);
      color: var(--fg);
      box-shadow: 0 0 2px rgba(28,40,64,0.18), 0 1px 3px rgba(0,0,0,0.04);
    }
    .btn-secondary:hover { background: var(--sunken); }
    .choice {
      display: flex;
      gap: 12px;
      align-items: flex-start;
      padding: 14px;
      border-radius: 10px;
      box-shadow: inset 0 0 0 1px var(--border);
      margin-bottom: 10px;
      cursor: pointer;
      transition: background 120ms ease;
    }
    .choice:hover { background: var(--sunken); }
    .choice.selected {
      background: var(--accent-tint);
      box-shadow: inset 0 0 0 1px var(--accent);
    }
    .badge {
      display: inline-flex;
      align-items: center;
      height: 20px;
      padding: 0 8px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 500;
    }
    .badge-success { background: var(--success-tint); color: var(--success); }
    .badge-warning { background: var(--warning-tint); color: var(--warning); }
    .badge-danger { background: var(--danger-tint); color: var(--danger); }
    .badge-chip { background: var(--sunken); color: var(--muted); border-radius: 4px; }
    .alert {
      padding: 12px 14px;
      border-radius: 8px;
      font-size: 14px;
      margin-bottom: 16px;
    }
    .alert-danger { background: var(--danger-tint); color: var(--danger); }
    .alert-success { background: var(--success-tint); color: var(--success); }
    .alert-warning { background: var(--warning-tint); color: var(--warning); }
    .muted { color: var(--muted); font-size: 13px; }
    .tnum { font-variant-numeric: tabular-nums; }
    .hidden { display: none; }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 12px;
      margin: 16px 0;
    }
    .meta-tile {
      padding: 12px;
      border-radius: 8px;
      background: var(--sunken);
    }
    .meta-tile .k { font-size: 12px; color: var(--muted); }
    .meta-tile .v { font-size: 15px; font-weight: 600; margin-top: 2px; }
    @media (max-width: 560px) {
      .steps { grid-template-columns: repeat(2, 1fr); }
      .meta-grid { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <div class="shell">
    <div class="brand">
      <div>
        <div class="brand-name">${safeName}</div>
        <div class="brand-tag">Returns &amp; Exchanges Portal</div>
      </div>
      <div class="brand-tag">${policy.return_window_days}-day window${bonusPct > 0 ? ` · +${bonusPct}% store credit` : ""}</div>
    </div>

    <div class="steps" id="steps">
      <div class="step-pill active" data-step="1">1. Find order</div>
      <div class="step-pill" data-step="2">2. Select items</div>
      <div class="step-pill" data-step="3">3. Resolution</div>
      <div class="step-pill" data-step="4">4. Confirmation</div>
    </div>

    <div id="error-box" class="alert alert-danger hidden"></div>

    <!-- Step 1: Lookup -->
    <section class="card" id="step-1">
      <h1>${safeHeadline}</h1>
      <p class="sub">${safeInstructions}</p>
      <form id="lookup-form">
        <label for="order-number">Order number</label>
        <input id="order-number" type="text" placeholder="#1058" required autocomplete="off" />
        <label for="customer-email">Email used at checkout</label>
        <input id="customer-email" type="email" placeholder="claire.bennett@example.com" required autocomplete="email" />
        <div class="between" style="margin-top: 8px;">
          <span class="muted">Need to check an existing RMA? <a href="#" id="check-status-link" style="color:inherit;">Track status</a></span>
          <button type="submit" class="btn btn-primary" id="lookup-btn">Find order</button>
        </div>
      </form>
      <form id="status-form" class="hidden" style="margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--border);">
        <label for="rma-lookup">RMA number</label>
        <div class="row">
          <input id="rma-lookup" type="text" placeholder="#1042-R1" style="margin-bottom:0;" />
          <button type="submit" class="btn btn-secondary">Check</button>
        </div>
      </form>
    </section>

    <!-- Step 2: Items + Reason + Photo -->
    <section class="card hidden" id="step-2">
      <div class="between" style="margin-bottom: 12px;">
        <div>
          <h1 id="order-heading">Order</h1>
          <p class="sub" id="order-sub" style="margin-bottom:0;"></p>
        </div>
        <button type="button" class="btn btn-secondary" id="back-1">Change order</button>
      </div>
      <div id="items-list" style="margin: 16px 0;"></div>

      <label for="return-reason">Why are you returning?</label>
      <select id="return-reason">
        <option value="too_small">Too small</option>
        <option value="too_large">Too large</option>
        <option value="changed_mind">Changed mind / not my style</option>
        <option value="damaged">Arrived damaged</option>
        <option value="defective">Defective / quality issue</option>
        <option value="wrong_item">Received wrong item</option>
        <option value="not_as_described">Not as described</option>
        <option value="other">Other</option>
      </select>

      <div id="photo-wrap" class="hidden" style="margin-bottom: 14px;">
        <label for="damage-photo">Upload photo proof (required for damaged, defective, or wrong items)</label>
        <input id="damage-photo" type="file" accept="image/jpeg,image/png,image/webp" />
        <div id="photo-status" class="muted"></div>
      </div>

      <label for="customer-note">Additional note (optional)</label>
      <textarea id="customer-note" placeholder="Tell us about sizing, defect details, or what exchange size you prefer"></textarea>

      <div class="between">
        <span class="muted" id="selected-total"></span>
        <button type="button" class="btn btn-primary" id="to-step-3">Choose resolution</button>
      </div>
    </section>

    <!-- Step 3: Resolution -->
    <section class="card hidden" id="step-3">
      <h1>Choose your resolution</h1>
      <p class="sub">Exchanges and store credit ship back free. Standard cash refunds deduct ${esc(shippingFeeText)} shipping unless the item arrived damaged or wrong.</p>

      <div id="resolution-options"></div>

      <div id="exchange-variant-wrap" style="margin-top: 12px;">
        <label for="exchange-variant">Preferred replacement size or variant</label>
        <input id="exchange-variant" type="text" placeholder="e.g. Size M / Charcoal" />
      </div>

      <div class="between" style="margin-top: 16px;">
        <button type="button" class="btn btn-secondary" id="back-2">Back</button>
        <button type="button" class="btn btn-primary" id="submit-return">Submit return request</button>
      </div>
    </section>

    <!-- Step 4: Confirmation -->
    <section class="card hidden" id="step-4">
      <div class="between" style="margin-bottom: 12px;">
        <div>
          <h1 id="confirm-title">Return submitted</h1>
          <p class="sub" id="confirm-sub" style="margin-bottom: 0;"></p>
        </div>
        <span id="confirm-badge" class="badge badge-success">Approved</span>
      </div>

      <div id="confirm-banner" class="alert alert-success"></div>
      <div class="meta-grid" id="confirm-meta"></div>

      <div id="label-box" class="hidden" style="margin-top: 12px;">
        <a id="label-link" href="#" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Download return label</a>
      </div>

      <div style="margin-top: 20px;">
        <button type="button" class="btn btn-secondary" id="start-another">Start another return</button>
      </div>
    </section>
  </div>

  <script>
    const POLICY = ${policyMetaJson};
    const INITIAL_RMA = ${initialRmaJson};
    let sessionToken = "";
    let currentOrder = null;
    let selectedItems = new Map();
    let chosenResolution = "exchange";
    let uploadedPhoto = null;

    const $ = (id) => document.getElementById(id);
    const fmt = (cents, curr) => {
      try { return new Intl.NumberFormat("en-US", { style: "currency", currency: (curr || POLICY.currency || "USD").toUpperCase() }).format((cents || 0) / 100); }
      catch { return ((cents || 0) / 100).toFixed(2); }
    };
    const showError = (msg) => {
      const box = $("error-box");
      if (!msg) { box.classList.add("hidden"); box.textContent = ""; return; }
      box.textContent = msg;
      box.classList.remove("hidden");
    };
    const goStep = (n) => {
      showError("");
      [1,2,3,4].forEach((s) => {
        $("step-" + s).classList.toggle("hidden", s !== n);
        const pill = document.querySelector('[data-step="' + s + '"]');
        pill.classList.remove("active", "done");
        if (s < n) pill.classList.add("done");
        if (s === n) pill.classList.add("active");
      });
    };

    $("check-status-link").addEventListener("click", (e) => {
      e.preventDefault();
      $("status-form").classList.toggle("hidden");
    });

    async function loadRmaStatus(rma) {
      showError("");
      const res = await fetch("/api/portal/status/" + encodeURIComponent(rma.trim()));
      const data = await res.json();
      if (!res.ok) { showError(data.error || "RMA not found"); return; }
      renderConfirmation(data);
      goStep(4);
    }

    $("status-form").addEventListener("submit", (e) => {
      e.preventDefault();
      if ($("rma-lookup").value.trim()) loadRmaStatus($("rma-lookup").value);
    });

    $("lookup-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      showError("");
      $("lookup-btn").disabled = true;
      try {
        const res = await fetch("/api/portal/lookup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            order_number: $("order-number").value.trim(),
            email: $("customer-email").value.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok) { showError(data.error || "Order not found"); return; }
        sessionToken = data.token;
        currentOrder = data.order;
        selectedItems = new Map();
        renderItems();
        goStep(2);
      } catch (err) {
        showError("Could not reach the returns service. Please try again.");
      } finally {
        $("lookup-btn").disabled = false;
      }
    });

    function renderItems() {
      $("order-heading").textContent = "Order " + currentOrder.order_number;
      $("order-sub").textContent = (currentOrder.customer_name || currentOrder.customer_email) + " · Delivered " + (currentOrder.delivered_at ? currentOrder.delivered_at.slice(0, 10) : "recently");
      const list = $("items-list");
      list.innerHTML = "";
      currentOrder.line_items.forEach((item, idx) => {
        const isFinal = (item.tags || []).some((t) => ["final-sale","gift-card","intimate"].includes(t.toLowerCase()));
        const div = document.createElement("label");
        div.className = "choice";
        div.innerHTML =
          '<input type="checkbox" data-idx="' + idx + '" style="margin-top:3px;" />' +
          '<div style="flex:1;">' +
            '<div class="between"><strong>' + item.title + '</strong><span class="tnum">' + fmt(item.unit_price_cents, currentOrder.currency) + '</span></div>' +
            '<div class="muted">' + (item.variant_title || item.sku || "Standard") + ' · Qty ' + item.quantity + (isFinal ? ' · <span class="badge badge-warning">Final sale</span>' : '') + '</div>' +
          '</div>';
        const cb = div.querySelector("input");
        cb.addEventListener("change", () => {
          if (cb.checked) selectedItems.set(idx, item);
          else selectedItems.delete(idx);
          div.classList.toggle("selected", cb.checked);
          updateSubtotal();
        });
        list.appendChild(div);
      });
      updateSubtotal();
      togglePhotoField();
    }

    function selectedSubtotalCents() {
      let sum = 0;
      for (const item of selectedItems.values()) sum += item.unit_price_cents * item.quantity;
      return sum;
    }

    function updateSubtotal() {
      const sum = selectedSubtotalCents();
      $("selected-total").textContent = selectedItems.size
        ? selectedItems.size + " item(s) selected · " + fmt(sum, currentOrder.currency)
        : "Select at least one item";
    }

    function togglePhotoField() {
      const reason = $("return-reason").value;
      const needed = (POLICY.requirePhotoReasons || []).includes(reason);
      $("photo-wrap").classList.toggle("hidden", !needed);
    }

    $("return-reason").addEventListener("change", togglePhotoField);

    $("damage-photo").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      $("photo-status").textContent = "Uploading photo...";
      const fd = new FormData();
      fd.append("token", sessionToken);
      fd.append("file", file);
      const res = await fetch("/api/portal/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        $("photo-status").textContent = data.error || "Upload failed";
        uploadedPhoto = null;
        return;
      }
      uploadedPhoto = data;
      $("photo-status").textContent = "Uploaded: " + data.filename;
    });

    $("back-1").addEventListener("click", () => goStep(1));
    $("back-2").addEventListener("click", () => goStep(2));

    $("to-step-3").addEventListener("click", () => {
      if (selectedItems.size === 0) { showError("Select at least one item to return."); return; }
      renderResolutions();
      goStep(3);
    });

    function renderResolutions() {
      const sub = selectedSubtotalCents();
      const bonus = Math.round((sub * (POLICY.storeCreditBonusPct || 0)) / 100);
      const reason = $("return-reason").value;
      const fault = ["damaged","defective","wrong_item","not_as_described"].includes(reason);
      const fee = fault ? 0 : (POLICY.returnShippingFeeCents || 0);
      const refundNet = Math.max(0, sub - fee);

      const options = [
        {
          id: "exchange",
          title: "Instant Exchange",
          badge: "Free return shipping",
          badgeClass: "badge-success",
          desc: "Swap for a different size or variant. No return shipping fee.",
          amount: fmt(sub, currentOrder.currency),
        },
        {
          id: "store_credit",
          title: "Store Credit" + (POLICY.storeCreditBonusPct > 0 ? " (+" + POLICY.storeCreditBonusPct + "% bonus)" : ""),
          badge: bonus > 0 ? "+" + fmt(bonus, currentOrder.currency) + " extra" : "Free shipping",
          badgeClass: "badge-success",
          desc: "Issued immediately once approved. Free return shipping.",
          amount: fmt(sub + bonus, currentOrder.currency),
        },
        {
          id: "refund",
          title: "Original Payment Refund",
          badge: fee > 0 ? "-" + fmt(fee, currentOrder.currency) + " label fee" : "No fee",
          badgeClass: fee > 0 ? "badge-chip" : "badge-success",
          desc: "Refunded to your original payment method after warehouse check.",
          amount: fmt(refundNet, currentOrder.currency),
        },
      ];

      const container = $("resolution-options");
      container.innerHTML = "";
      options.forEach((opt) => {
        const el = document.createElement("div");
        el.className = "choice" + (chosenResolution === opt.id ? " selected" : "");
        el.innerHTML =
          '<div style="flex:1;">' +
            '<div class="between"><strong>' + opt.title + '</strong><strong class="tnum">' + opt.amount + '</strong></div>' +
            '<div style="margin:4px 0;"><span class="badge ' + opt.badgeClass + '">' + opt.badge + '</span></div>' +
            '<div class="muted">' + opt.desc + '</div>' +
          '</div>';
        el.addEventListener("click", () => {
          chosenResolution = opt.id;
          renderResolutions();
        });
        container.appendChild(el);
      });
      $("exchange-variant-wrap").classList.toggle("hidden", chosenResolution !== "exchange");
    }

    $("submit-return").addEventListener("click", async () => {
      showError("");
      $("submit-return").disabled = true;
      try {
        const items = Array.from(selectedItems.values()).map((it) => ({
          fulfillment_line_item_id: it.fulfillment_line_item_id,
          sku: it.sku,
          title: it.title,
          variant_title: it.variant_title,
          quantity: it.quantity,
          unit_price_cents: it.unit_price_cents,
          exchange_variant_title: chosenResolution === "exchange" ? $("exchange-variant").value.trim() : "",
          tags: it.tags || [],
        }));
        const res = await fetch("/api/portal/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token: sessionToken,
            reason: $("return-reason").value,
            resolution: chosenResolution,
            customer_note: $("customer-note").value.trim(),
            attachment_id: uploadedPhoto ? uploadedPhoto.upload_id : undefined,
            items,
          }),
        });
        const data = await res.json();
        if (!res.ok) { showError(data.error || "Could not submit return"); return; }
        renderConfirmation(data);
        goStep(4);
      } catch {
        showError("Submission failed. Please try again.");
      } finally {
        $("submit-return").disabled = false;
      }
    });

    function escHtml(s) {
      return String(s ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
    }

    function renderConfirmation(ret) {
      $("confirm-title").textContent = "RMA " + ret.rma_number;
      $("confirm-sub").textContent = "Order " + ret.order_number + " · " + ret.resolution.replace("_", " ");
      const badge = $("confirm-badge");
      const banner = $("confirm-banner");
      badge.className = "badge";
      banner.className = "alert";
      if (ret.status === "declined") {
        badge.classList.add("badge-danger");
        badge.textContent = "Declined";
        banner.classList.add("alert-danger");
        banner.textContent = (ret.policy_reasons && ret.policy_reasons[0]) || "This request does not meet the return policy.";
      } else if (ret.status === "approved" || ret.status === "resolved") {
        badge.classList.add("badge-success");
        badge.textContent = ret.resolution === "keep_item" ? "Keep item approved" : "Approved";
        banner.classList.add("alert-success");
        banner.textContent = ret.resolution === "keep_item"
          ? "No return shipment needed. You may keep the item while we finalize your credit or refund."
          : "Your return is approved. Use the label or tracking details below to send your parcel back.";
      } else {
        badge.classList.add("badge-warning");
        badge.textContent = "Under review";
        banner.classList.add("alert-warning");
        banner.textContent = "We received your request and queued it for our support team to verify details before issuing your label.";
      }

      $("confirm-meta").innerHTML =
        '<div class="meta-tile"><div class="k">RMA reference</div><div class="v tnum">' + escHtml(ret.rma_number) + '</div></div>' +
        '<div class="meta-tile"><div class="k">Estimated payout / credit</div><div class="v tnum">' + escHtml(fmt(ret.net_payout_cents, ret.currency)) + '</div></div>' +
        '<div class="meta-tile"><div class="k">Status</div><div class="v">' + escHtml(ret.status.replace("_", " ")) + '</div></div>' +
        '<div class="meta-tile"><div class="k">Tracking</div><div class="v tnum">' + escHtml(ret.tracking_number || "Pending label") + '</div></div>';

      if (ret.label_url) {
        $("label-link").href = ret.label_url;
        $("label-box").classList.remove("hidden");
      } else {
        $("label-box").classList.add("hidden");
      }
    }

    $("start-another").addEventListener("click", () => {
      sessionToken = "";
      currentOrder = null;
      selectedItems = new Map();
      uploadedPhoto = null;
      $("order-number").value = "";
      $("customer-email").value = "";
      $("customer-note").value = "";
      goStep(1);
    });

    if (INITIAL_RMA) loadRmaStatus(INITIAL_RMA);
  </script>
</body>
</html>`;
}

/**
 * Printable chargeback-ready evidence packet HTML for OpenDisputes or card issuers.
 */
export function renderEvidencePacketHtml(input: {
  policy: PolicyConfig;
  ret: ReturnRow;
  items: ReturnItemRow[];
  attachments: ReturnAttachmentRow[];
  events: ReturnEventRow[];
  priorReturns90d: number;
}): string {
  const { policy, ret, items, attachments, events, priorReturns90d } = input;
  const itemRows = items
    .map(
      (it) =>
        `<tr><td>${esc(it.title)}${it.variant_title ? ` (${esc(it.variant_title)})` : ""}</td><td>${esc(it.sku || "-")}</td><td style="text-align:right">${it.quantity}</td><td style="text-align:right">${esc(fmtMoney(it.unit_price_cents * it.quantity, ret.currency))}</td></tr>`,
    )
    .join("");
  const eventRows = events
    .map(
      (ev) =>
        `<tr><td>${esc(ev.created_at)}</td><td>${esc(ev.actor_label)}</td><td>${esc(ev.event_type)}</td><td>${esc(ev.summary)}</td></tr>`,
    )
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Return Evidence Packet ${esc(ret.rma_number)}</title>
  <style>
    body { font-family: Inter, -apple-system, sans-serif; color: #1b1a19; max-width: 820px; margin: 32px auto; padding: 0 24px; line-height: 1.5; font-size: 14px; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    h2 { font-size: 15px; margin: 24px 0 8px; border-bottom: 1px solid #e5e3de; padding-bottom: 4px; }
    .meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin: 16px 0; }
    .box { background: #f7f7f5; padding: 10px 12px; border-radius: 6px; }
    .k { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #646360; }
    .v { font-weight: 600; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border-bottom: 1px solid #e5e3de; padding: 8px 6px; text-align: left; }
    th { font-size: 12px; color: #646360; }
  </style>
</head>
<body>
  <h1>Return &amp; Inspection Evidence Packet: ${esc(ret.rma_number)}</h1>
  <div>${esc(policy.merchant_name)} · Order ${esc(ret.order_number)} · Generated ${esc(new Date().toISOString())}</div>
  <div class="meta">
    <div class="box"><div class="k">Customer</div><div class="v">${esc(ret.customer_name || ret.customer_email)}</div><div>${esc(ret.customer_email)}</div></div>
    <div class="box"><div class="k">Status &amp; Verdict</div><div class="v">${esc(ret.status)} (${esc(ret.policy_verdict)})</div><div>90-day returns: ${priorReturns90d}</div></div>
    <div class="box"><div class="k">Return Amount</div><div class="v">${esc(fmtMoney(ret.items_subtotal_cents, ret.currency))}</div><div>Net payout: ${esc(fmtMoney(ret.net_payout_cents, ret.currency))}</div></div>
  </div>
  <h2>Policy &amp; Fraud Summary</h2>
  <p><strong>Stated reason:</strong> ${esc(ret.reason)} · <strong>Requested resolution:</strong> ${esc(ret.resolution)}</p>
  <p><strong>Customer note:</strong> ${esc(ret.customer_note || "None")}</p>
  <p><strong>Warehouse grade:</strong> ${esc(ret.inspection_grade)} · <strong>Disposition:</strong> ${esc(ret.disposition)}</p>
  <p><strong>Inspection notes:</strong> ${esc(ret.inspection_notes || "None recorded")}</p>
  ${ret.fraud_flag ? `<p><strong>Fraud flag:</strong> ${esc(ret.fraud_reason || "Flagged during review")}</p>` : ""}
  ${ret.tracking_number ? `<p><strong>Return carrier &amp; tracking:</strong> ${esc(ret.carrier)} ${esc(ret.tracking_number)}</p>` : ""}
  <h2>Returned Items</h2>
  <table><thead><tr><th>Item</th><th>SKU</th><th style="text-align:right">Qty</th><th style="text-align:right">Amount</th></tr></thead><tbody>${itemRows}</tbody></table>
  <h2>Uploaded Attachments (${attachments.length})</h2>
  <p>${attachments.length ? attachments.map((a) => `${esc(a.filename)} (${esc(a.kind)}, ${a.size_bytes} bytes)`).join(" · ") : "No attachments uploaded."}</p>
  <h2>Chronological Audit Trail</h2>
  <table><thead><tr><th>Timestamp</th><th>Actor</th><th>Event</th><th>Detail</th></tr></thead><tbody>${eventRows}</tbody></table>
</body>
</html>`;
}
