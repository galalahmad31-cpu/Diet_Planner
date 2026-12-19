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

  function setState(message) {
    const node = $("communicationState");
    if (node) node.textContent = message || "";
  }

  function syncKind() {
    const offer = $("communicationKind")?.value === "offer";
    $("communicationCouponField").hidden = !offer;
    $("communicationCoupon").required = offer;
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
      professionals:"المختصون", patients:"المرضى"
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
      const confirmed = await window.DPConfirm?.ask?.({
        title: "تأكيد إرسال الإشعار",
        message: "سيتم إرسال الرسالة إلى الجمهور المحدد ولا يمكن سحب الإشعارات بعد إرسالها.",
        confirmText: "إرسال الآن"
      });
      if (confirmed === false) return;
      const { data, error } = await db.rpc("admin_send_communication_campaign", {
        p_title: title, p_body: body, p_audience: audience, p_coupon_id: couponId
      });
      if (error) throw error;
      if (!data?.success) throw new Error("لم يؤكد النظام إرسال الحملة.");
      setState("تم إرسال الإشعار إلى " +
        Number(data.recipient_count || 0).toLocaleString("ar-EG") + " حساب.");
      form.reset();
      syncKind();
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
  $("communicationCampaignForm")?.addEventListener("submit", send);
  $("communicationRefresh")?.addEventListener("click", () =>
    loadHistory().catch(error => {
      console.error(error);
      $("communicationHistoryState").textContent = "تعذر تحديث السجل.";
    })
  );
  window.DPAdminCommunication = { load };
  syncKind();
})();