(() => {
  "use strict";
  const access = window.DietPlannerAccess;
  const db = access?.supabaseClient;
  if (!db) return;
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  })[char]);
  let loaded = false;
  let busy = false;
  let searchTimer = null;
  let searchSequence = 0;
  const selectedRecipients = new Map();

  function setState(message) {
    const node = $("communicationState");
    if (node) node.textContent = message || "";
  }

  function syncKind() {
    const offer = $("communicationKind")?.value === "offer";
    $("communicationCouponField").hidden = !offer;
    $("communicationCoupon").required = offer;
  }

  function syncAudience() {
    const selected = $("communicationAudience")?.value === "selected_users";
    $("communicationRecipientsField").hidden = !selected;
    if (!selected) $("communicationRecipientSearch").setCustomValidity("");
    renderSelectedRecipients();
  }

  function renderSelectedRecipients() {
    const host = $("communicationSelectedRecipients");
    const items = [...selectedRecipients.values()];
    host.innerHTML = items.length
      ? '<div class="communication-selected-heading">تم اختيار ' + items.length.toLocaleString("ar-EG") + ' مستخدم</div>' +
        items.map(user => '<span class="communication-recipient-chip">' +
          esc(user.full_name || user.email || "مستخدم") +
          '<button type="button" data-remove-recipient="' + esc(user.id) + '" aria-label="إزالة ' + esc(user.full_name || user.email || "المستخدم") + '">×</button></span>'
        ).join("")
      : '<span class="communication-empty-selection">لم يتم اختيار أي مستخدم بعد.</span>';
  }

  function renderRecipientResults(users, message) {
    const host = $("communicationRecipientResults");
    if (message) {
      host.textContent = message;
      return;
    }
    if (!users.length) {
      host.textContent = "لا توجد نتائج مطابقة.";
      return;
    }
    host.innerHTML = users.map(user => {
      const chosen = selectedRecipients.has(user.id);
      const kind = user.account_type === "patient" ? "مريض" :
        user.account_type === "professional" ? "مختص" : "حساب";
      return '<button type="button" class="communication-recipient-result' + (chosen ? ' selected' : '') +
        '" data-add-recipient="' + esc(user.id) + '" aria-pressed="' + String(chosen) + '">' +
        '<span class="communication-recipient-result-check">' + (chosen ? '✓' : '+') + '</span>' +
        '<span class="communication-recipient-result-info"><strong>' + esc(user.full_name || "بدون اسم") +
        '</strong><small>' + esc(user.email || user.phone || "لا توجد وسيلة اتصال") + '</small></span>' +
        '<span class="communication-recipient-account">' + kind + '</span></button>';
    }).join("");
  }

  async function searchRecipients() {
    const term = $("communicationRecipientSearch").value.trim();
    const sequence = ++searchSequence;
    if (term.length < 2) {
      renderRecipientResults([], "اكتب حرفين على الأقل لبدء البحث.");
      return;
    }
    const safeTerm = term.replace(/[,%()]/g, " ").trim();
    if (!safeTerm) {
      renderRecipientResults([], "أدخل اسمًا أو بريدًا أو رقم هاتف صالحًا.");
      return;
    }
    renderRecipientResults([], "جاري البحث...");
    try {
      const { data, error } = await db.from("profiles")
        .select("id,full_name,email,phone,account_type,role")
        .neq("role", "admin")
        .or("full_name.ilike.%" + safeTerm + "%,email.ilike.%" + safeTerm + "%,phone.ilike.%" + safeTerm + "%")
        .order("full_name", { ascending: true })
        .limit(20);
      if (error) throw error;
      if (sequence !== searchSequence) return;
      renderRecipientResults((data || []).filter(user => user.role !== "admin"));
    } catch (error) {
      console.error("Communication recipient search failed:", error);
      if (sequence === searchSequence) renderRecipientResults([], "تعذر البحث عن المستخدمين. تحقق من الاتصال والصلاحيات.");
    }
  }

  function scheduleRecipientSearch() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(searchRecipients, 250);
  }

  async function loadCoupons() {
    const select = $("communicationCoupon");
    const { data, error } = await db.from("book_coupons")
      .select("id,code,title,discount_type,discount_value,starts_at,expires_at")
      .eq("is_active", true)
      .order("created_at", { ascending: false });
    if (error) throw error;
    const now = Date.now();
    const valid = (data || []).filter(c =>
      (!c.starts_at || new Date(c.starts_at).getTime() <= now) &&
      (!c.expires_at || new Date(c.expires_at).getTime() > now)
    );
    select.innerHTML = '<option value="">اختر كوبونًا نشطًا</option>' +
      valid.map(c => {
        const discount = c.discount_type === "percent"
          ? Number(c.discount_value) + "%"
          : c.discount_type === "fixed"
            ? Number(c.discount_value) + " جنيه خصم"
            : "سعر نهائي " + Number(c.discount_value) + " جنيه";
        return '<option value="' + esc(c.id) + '">' +
          esc(c.code) + " — " + esc(c.title || discount) + "</option>";
      }).join("");
  }

  async function loadHistory() {
    const state = $("communicationHistoryState"), host = $("communicationHistory");
    state.textContent = "جاري تحميل السجل...";
    host.replaceChildren();
    const { data, error } = await db.from("admin_communication_campaigns")
      .select("id,title,body,audience,event_type,coupon_id,recipient_count,sent_at")
      .order("sent_at", { ascending: false }).limit(50);
    if (error) throw error;
    if (!data?.length) {
      state.textContent = "لا توجد رسائل مرسلة حتى الآن.";
      return;
    }
    state.textContent = "";
    const audienceLabels = {
      all:"كل المستخدمين", active_subscribers:"المشتركون النشطون",
      professionals:"المختصون", patients:"المرضى", selected_users:"أشخاص محددون"
    };
    host.innerHTML = data.map(item =>
      '<article class="communication-history-item"><div><strong>' +
      esc(item.title) + '</strong><p>' + esc(item.body) +
      '</p><small>' + esc(audienceLabels[item.audience] || item.audience) +
      " · " + Number(item.recipient_count).toLocaleString("ar-EG") +
      " مستلم · " + esc(new Date(item.sent_at).toLocaleString("ar-EG")) +
      (item.event_type === "admin_book_offer" ? " · عرض كوبون" : " · رسالة") +
      '</small></div></article>'
    ).join("");
  }

  async function load() {
    if (loaded) {
      await loadHistory();
      return;
    }
    try {
      await Promise.all([loadCoupons(), loadHistory()]);
      loaded = true;
      renderRecipientResults([], "اكتب حرفين على الأقل لبدء البحث.");
    } catch (error) {
      console.error("Communication center load failed:", error);
      $("communicationHistoryState").textContent =
        "تعذر تحميل البيانات: " + (error?.message || "خطأ غير معروف");
    }
  }

  async function send(event) {
    event.preventDefault();
    if (busy) return;
    const form = $("communicationCampaignForm");
    if (!form.reportValidity()) return;
    const title = $("communicationTitle").value.trim();
    const body = $("communicationBody").value.trim();
    const audience = $("communicationAudience").value;
    const isOffer = $("communicationKind").value === "offer";
    const couponId = isOffer ? $("communicationCoupon").value : null;
    const recipientIds = audience === "selected_users" ? [...selectedRecipients.keys()] : null;
    if (audience === "selected_users" && !recipientIds.length) {
      setState("اختر مستخدمًا واحدًا على الأقل قبل الإرسال.");
      return;
    }
    if (isOffer && !couponId) {
      setState("اختر كوبونًا موجودًا قبل إرسال العرض.");
      return;
    }
    const button = $("communicationSend");
    busy = true;
    button.disabled = true;
    button.textContent = "جارٍ إرسال الإشعارات...";
    setState("");
    try {
      if (!window.DPConfirm?.ask) throw new Error("نافذة تأكيد الإرسال غير متاحة؛ أعد تحميل الصفحة.");
      const confirmed = await window.DPConfirm.ask({
        title: "تأكيد إرسال الإشعار",
        message: audience === "selected_users"
          ? "سيتم إرسال الرسالة إلى " + recipientIds.length + " مستخدم محدد. لا يمكن سحب الإشعارات بعد إرسالها."
          : "سيتم إرسال الرسالة إلى الجمهور المحدد ولا يمكن سحب الإشعارات بعد إرسالها.",
        confirmText: "إرسال الآن"
      });
      if (confirmed !== true) return;
      const { data, error } = await db.rpc("admin_send_communication_campaign", {
        p_title: title, p_body: body, p_audience: audience,
        p_coupon_id: couponId, p_recipient_ids: recipientIds
      });
      if (error) throw error;
      if (!data?.success) throw new Error("لم يؤكد النظام إرسال الحملة.");
      setState("تم إرسال الإشعار إلى " +
        Number(data.recipient_count || 0).toLocaleString("ar-EG") + " حساب.");
      form.reset();
      selectedRecipients.clear();
      syncKind();
      syncAudience();
      $("communicationRecipientSearch").value = "";
      renderRecipientResults([], "اكتب حرفين على الأقل لبدء البحث.");
      await loadHistory();
    } catch (error) {
      console.error("Communication campaign send failed:", error);
      setState(error?.message || "تعذر إرسال الإشعار.");
    } finally {
      busy = false;
      button.disabled = false;
      button.textContent = "إرسال الإشعار";
    }
  }

  $("communicationKind")?.addEventListener("change", syncKind);
  $("communicationAudience")?.addEventListener("change", syncAudience);
  $("communicationRecipientSearch")?.addEventListener("input", scheduleRecipientSearch);
  $("communicationRecipientResults")?.addEventListener("click", event => {
    const button = event.target.closest("[data-add-recipient]");
    if (!button) return;
    const id = button.dataset.addRecipient;
    const chosen = selectedRecipients.has(id);
    const label = button.querySelector("strong")?.textContent || "";
    const detail = button.querySelector("small")?.textContent || "";
    const account = button.querySelector(".communication-recipient-account")?.textContent || "";
    if (chosen) selectedRecipients.delete(id);
    else {
      if (selectedRecipients.size >= 500) { setState("يمكن اختيار 500 مستخدم كحد أقصى في الحملة الواحدة."); return; }
      selectedRecipients.set(id, {
      id, full_name: label, email: detail, account_type: account === "مريض" ? "patient" : account === "مختص" ? "professional" : null
      });
    }
    searchRecipients();
    renderSelectedRecipients();
  });
  $("communicationSelectedRecipients")?.addEventListener("click", event => {
    const button = event.target.closest("[data-remove-recipient]");
    if (!button) return;
    selectedRecipients.delete(button.dataset.removeRecipient);
    renderSelectedRecipients();
    searchRecipients();
  });
  $("communicationCampaignForm")?.addEventListener("submit", send);
  $("communicationRefresh")?.addEventListener("click", () =>
    loadHistory().catch(error => {
      console.error(error);
      $("communicationHistoryState").textContent = "تعذر تحديث السجل.";
    })
  );
  window.DPAdminCommunication = { load };
  syncKind();
  syncAudience();
})();
