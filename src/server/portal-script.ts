/**
 * The shopper portal's browser code, served at `/portal/app.js` rather than
 * inline so the page also runs under a `script-src 'self'` Content-Security-
 * Policy. The page hands it the policy and RMA in its `portal-data` JSON block.
 */
export const PORTAL_SCRIPT = `
    const PORTAL_DATA = JSON.parse(document.getElementById("portal-data").textContent);
    const POLICY = PORTAL_DATA.policy;
    const INITIAL_RMA = PORTAL_DATA.initialRma;
    let sessionToken = "";
    let currentOrder = null;
    let selectedItems = new Map();
    let chosenResolution = "exchange";
    let uploadedPhoto = null;
    let statusRma = "";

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

    async function loadRmaStatus(rma, email) {
      showError("");
      const res = await fetch("/api/portal/status/" + encodeURIComponent(rma.trim()) + (email ? "?email=" + encodeURIComponent(email) : ""));
      const data = await res.json();
      if (!res.ok) { showError(data.error || "RMA not found"); return; }
      statusRma = data.rma_number;
      renderConfirmation(data);
      goStep(4);
      if (email && !data.verified) showError("That email does not match this return.");
    }

    $("verify-form").addEventListener("submit", (e) => {
      e.preventDefault();
      if ($("verify-email").value.trim()) loadRmaStatus(statusRma, $("verify-email").value.trim());
    });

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
            '<div class="between"><strong>' + escHtml(item.title) + '</strong><span class="tnum">' + fmt(item.unit_price_cents, currentOrder.currency) + '</span></div>' +
            '<div class="muted">' + escHtml(item.variant_title || item.sku || "Standard") + ' · Qty ' + item.quantity + (isFinal ? ' · <span class="badge badge-warning">Final sale</span>' : '') + '</div>' +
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

    // What a shopper reads for each status. The status API leaves the label and
    // tracking out (verified: false) until it is asked with the order's email.
    // "in_transit" means a label or number was issued: no carrier tells the app when the
    // parcel is handed over, so the text never says it is moving.
    function statusView(ret) {
      const keep = ret.resolution === "keep_item";
      // A label entered by hand can be a tracking number alone, with nothing to download.
      const issued = ret.label_issued || ret.tracking_issued;
      const askEmail = ret.verified === false && issued && (ret.status === "approved" || ret.status === "in_transit");
      const issuedText = ret.label_issued
        ? "Your return label is ready. " + (askEmail
          ? "Enter the email used at checkout to see it."
          : "If you have not sent your parcel yet, use the label below. This page changes when we receive it.")
        : "Your return is approved and has a tracking number. " + (askEmail
          ? "Enter the email used at checkout to see it."
          : "This page changes when we receive your parcel.");
      const view = (tone, label, text) => ({ tone, label, text, askEmail });
      switch (ret.status) {
        case "declined":
          return view("danger", "Declined", (ret.policy_reasons && ret.policy_reasons[0]) || "This request does not meet the return policy.");
        case "canceled":
          return view("warning", "Canceled", "This return was canceled.");
        case "resolved":
          return view("success", "Complete", keep ? "Your return is complete. The item is yours to keep." : "Your return is complete.");
        case "received":
        case "inspected":
          return view("success", "Received", "We received your parcel and are finishing our checks.");
        case "in_transit":
        case "approved":
          if (issued) return view("success", ret.label_issued ? "Label ready" : "Approved", issuedText);
          if (keep) return view("success", "Keep item approved", "No return shipment needed. You may keep the item while we finalize your credit or refund.");
          return view("success", "Approved", "Your return is approved. Your label is not ready yet. Check this page again with your RMA number.");
        default:
          return view("warning", "Under review", "We received your request and our support team is checking the details.");
      }
    }

    // What the shopper gets, or null when that is nothing.
    function outcome(ret) {
      if (ret.status === "declined" || ret.status === "canceled") return null;
      if (ret.resolution === "exchange") return ["You receive", "A replacement"];
      const kind = ret.resolution === "refund" ? "refund" : ret.resolution === "store_credit" ? "store credit" : "refund or credit";
      const label = ret.status === "resolved" ? kind.charAt(0).toUpperCase() + kind.slice(1) : "Estimated " + kind;
      return [label, fmt(ret.net_payout_cents, ret.currency)];
    }

    function renderConfirmation(ret) {
      $("confirm-title").textContent = "RMA " + ret.rma_number;
      $("confirm-sub").textContent = "Order " + ret.order_number + " · " + ret.resolution.replace("_", " ");
      const badge = $("confirm-badge");
      const banner = $("confirm-banner");
      const view = statusView(ret);
      badge.className = "badge badge-" + view.tone;
      badge.textContent = view.label;
      banner.className = "alert alert-" + view.tone;
      banner.textContent = view.text;
      $("verify-form").classList.toggle("hidden", !view.askEmail);

      const tile = (k, v) => '<div class="meta-tile"><div class="k">' + k + '</div><div class="v tnum">' + escHtml(v) + '</div></div>';
      const gets = outcome(ret);
      $("confirm-meta").innerHTML =
        tile("RMA reference", ret.rma_number) +
        (gets ? tile(gets[0], gets[1]) : "") +
        (ret.tracking_number ? tile("Tracking", ret.tracking_number) : "");

      if (ret.label_url) {
        $("label-link").href = ret.label_url;
        $("label-box").classList.remove("hidden");
      } else {
        $("label-box").classList.add("hidden");
      }
    }

    $("start-another").addEventListener("click", () => {
      sessionToken = "";
      statusRma = "";
      $("verify-email").value = "";
      currentOrder = null;
      selectedItems = new Map();
      uploadedPhoto = null;
      $("order-number").value = "";
      $("customer-email").value = "";
      $("customer-note").value = "";
      goStep(1);
    });

    if (INITIAL_RMA) loadRmaStatus(INITIAL_RMA);
`;
