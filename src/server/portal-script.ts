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
`;
