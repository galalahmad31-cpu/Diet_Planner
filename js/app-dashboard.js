/* =========================================================
   Diet Planner — app-dashboard.js
   Dashboard UI only

   Depends on:
   js/auth-access.js
   ========================================================= */

(() => {
  "use strict";

  const elements = {
    loading: document.getElementById("loadingScreen"),
    accountName: document.getElementById("doctorName"),
    logout: document.getElementById("logoutBtn"),
  };

  // ---------------------------------------------------------
  // UI
  // ---------------------------------------------------------
  function hideLoading() {
    if (elements.loading) {
      elements.loading.style.display = "none";
    }

    document.documentElement.style.visibility = "visible";
  }

  async function renderAccountName(user, isAdmin = false) {
    if (!user?.id) return;

    // Authentication status, not profile lookup, controls account actions.
    // Show logout for every signed-in user before any database request.
    document.getElementById("accountInfo")?.classList.remove("hidden");
    document.getElementById("loginCta")?.classList.add("hidden");
    document.getElementById("registerCta")?.classList.add("hidden");

    if (elements.logout) {
      elements.logout.classList.remove("hidden");
      elements.logout.disabled = false;
    }

    if (!elements.accountName) return;

    // The name is supplementary; a profile read failure must never hide logout.
    const fallbackName =
      user?.user_metadata?.full_name ||
      user?.user_metadata?.name ||
      user?.email ||
      "حساب المستخدم";

    elements.accountName.textContent = fallbackName;
    elements.accountName.classList.remove("hidden");

    try {
      const supabase = window.DietPlannerAccess?.supabaseClient;
      if (!supabase) {
        console.error("Supabase client is unavailable.");
        return;
      }

      const { data: profile, error } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle();

      if (error) {
        console.error("Profile name lookup failed:", error);
        return;
      }

      elements.accountName.textContent =
        profile?.full_name?.trim() || fallbackName;
    } catch (error) {
      console.error("Profile name lookup failed:", error);
    }
  }


  async function loadProfessionalSubscriptionPlans(supabase) {
    const section = document.getElementById("dashboardSubscriptionPlansSection");
    const list = document.getElementById("dashboardSubscriptionPlansList");
    if (!section || !list) return;

    try {
      const { data: plans, error } = await supabase
        .from("subscription_plans")
        .select("id,name")
        .eq("is_active", true)
        .order("price", { ascending: true });
      if (error) throw error;

      const availablePlans = (Array.isArray(plans) ? plans : [])
        .filter(plan => plan?.id && typeof plan.name === "string" && plan.name.trim());
      list.replaceChildren();
      availablePlans.forEach(plan => {
        const link = document.createElement("a");
        link.className = "dp-subscription-plan-link";
        link.href = "profile.html?plan=" + encodeURIComponent(String(plan.id)) + "#plans";
        link.textContent = plan.name.trim();
        link.setAttribute("aria-label", "استكشاف خطة " + plan.name.trim());
        const arrow = document.createElement("i");
        arrow.className = "fa-solid fa-arrow-left";
        arrow.setAttribute("aria-hidden", "true");
        link.appendChild(arrow);
        list.appendChild(link);
      });
      section.hidden = availablePlans.length === 0;
    } catch (error) {
      section.hidden = true;
      console.warn("Professional subscription plans could not be loaded:", error);
    }
  }

  async function loadProfessionalPromotionsEntry(user) {
    const section = document.getElementById("dashboardPromotionsSection");
    const summaryHost = document.getElementById("dashboardPromotionsStatus");
    if (!section || !user?.id) return;
    const supabase = window.DietPlannerAccess?.supabaseClient;
    if (!supabase) return;

    try {
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("account_type")
        .eq("id", user.id)
        .maybeSingle();
      if (profileError) throw profileError;

      const isProfessional = profile?.account_type === "professional";
      section.hidden = !isProfessional;
      if (!isProfessional) return;
      await loadProfessionalSubscriptionPlans(supabase);
      if (!summaryHost) return;

      const { data, error } = await supabase.rpc("get_my_promotions_summary");
      if (error) throw error;

      summaryHost.replaceChildren();
      const addStatus = (label, modifier = "") => {
        const chip = document.createElement("span");
        chip.className = "dp-promotions-entry-chip" + (modifier ? " " + modifier : "");
        chip.textContent = label;
        summaryHost.appendChild(chip);
      };

      const newCount = Number(data?.new_count) || 0;
      const offerCount = Number(data?.available_offer_count) || 0;
      if (newCount > 0) addStatus(newCount.toLocaleString("ar-EG") + " جديد", "is-new");
      if (offerCount > 0) addStatus(offerCount.toLocaleString("ar-EG") + " عرض متاح");
      if (data?.referrals_enabled === true) addStatus("برنامج الدعوات مفعّل");
      if (data?.loyalty_enabled === true) addStatus("برنامج الولاء مفعّل");

      if (!summaryHost.childElementCount) {
        const hint = document.createElement("span");
        hint.className = "dp-promotions-entry-hint";
        hint.textContent = "اكتشف العروض والبرامج المتاحة لحسابك.";
        summaryHost.appendChild(hint);
      }
    } catch (error) {
      section.hidden = false;
      if (summaryHost) summaryHost.textContent = "تعذر تحميل ملخص العروض حاليًا.";
      console.warn("Professional promotions summary could not be loaded:", error);
    }
  }
  // ---------------------------------------------------------
  // Dashboard notifications — persisted notification store is authoritative.
  // ---------------------------------------------------------
  let dashboardUserId = null;

  function renderDashboardNotifications(items, unreadCount = 0, loadState = "loaded") {
    const host = document.getElementById("dashboardNotificationsContent");
    const badge = document.getElementById("dashboardUnreadCount");
    if (!host) return;

    if (badge) {
      const total = Number(unreadCount) || 0;
      badge.textContent = total > 99 ? "99+" : String(total);
      badge.hidden = total === 0;
      badge.setAttribute("aria-label", total ? `${total} إشعارات غير مقروءة` : "لا توجد إشعارات غير مقروءة");
    }

    host.replaceChildren();

    if (loadState === "loading" || loadState === "error" || loadState === "unavailable") {
      const message = document.createElement("div");
      message.className = "dashboard-notifications-empty";
      message.textContent = loadState === "loading"
        ? "جارٍ تحميل الإشعارات..."
        : loadState === "unavailable"
          ? "سجّل الدخول لعرض إشعاراتك."
          : "تعذر تحميل الإشعارات حاليًا.";
      host.appendChild(message);
      host.dataset.loadState = loadState;
      return;
    }

    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "dashboard-notifications-empty";
      empty.textContent = "لا توجد إشعارات حاليًا.";
      host.appendChild(empty);
      host.dataset.loadState = "loaded";
      return;
    }

    items.forEach((item) => {
      const unread = !item.read_at;
      const row = document.createElement("article");
      row.className = `dashboard-notification-row ${item.kind} ${unread ? "is-unread" : "is-read"}`;
      row.setAttribute("aria-label", unread ? "إشعار جديد غير مقروء" : "إشعار مقروء");

      const icon = document.createElement("span");
      icon.className = "dashboard-notification-row-icon";
      const iconElement = document.createElement("i");
      iconElement.className = item.icon;
      iconElement.setAttribute("aria-hidden", "true");
      icon.appendChild(iconElement);

      const details = document.createElement("div");
      details.className = "dashboard-notification-row-details";

      const heading = document.createElement("div");
      heading.className = "dashboard-notification-row-heading";
      const title = document.createElement("strong");
      title.className = "dashboard-notification-patient";
      title.textContent = item.patientName || item.title || "إشعار";
      heading.appendChild(title);

      if (unread) {
        const label = document.createElement("span");
        label.className = "dashboard-notification-unread-label";
        label.textContent = "جديد";
        heading.appendChild(label);
      }

      const action = document.createElement("span");
      action.className = "dashboard-notification-action";
      action.textContent = item.patientName ? (item.title || item.body || "") : (item.body || "");

      details.append(heading, action);
      if (item.patientName && item.body) {
        const body = document.createElement("span");
        body.className = "dashboard-notification-body";
        body.textContent = item.body;
        details.appendChild(body);
      }

      const date = document.createElement("time");
      date.className = "dashboard-notification-date";
      if (item.created_at) {
        const parsed = new Date(item.created_at);
        if (!Number.isNaN(parsed.getTime())) {
          date.dateTime = parsed.toISOString();
          date.textContent = parsed.toLocaleDateString("en-GB");
        }
      }

      row.append(icon, details, date);
      host.appendChild(row);
    });

    host.dataset.loadState = "loaded";
  }

  async function loadDashboardNotifications(user, { sync = true } = {}) {
    if (!user?.id) {
      renderDashboardNotifications([], 0, "unavailable");
      return;
    }

    const supabase = window.DietPlannerAccess?.supabaseClient;
    if (!supabase) {
      renderDashboardNotifications([], 0, "unavailable");
      return;
    }

    renderDashboardNotifications([], 0, "loading");

    try {
      // The shared header and dashboard reuse one in-flight sync operation.
      if (sync) await window.DPNotificationStore?.sync?.(user);

      const [listResult, countResult, financeResult] = await Promise.all([
        supabase.from("notifications")
          .select("id,event_type,title,body,created_at,read_at,patient_id")
          .eq("recipient_id", user.id)
          .order("read_at", { ascending: true, nullsFirst: true })
          .order("created_at", { ascending: false })
          .limit(6),
        supabase.from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("recipient_id", user.id)
          .is("read_at", null),
        supabase.from("patient_finances")
          .select("patient_id,patients(name)")
          .eq("user_id", user.id)
      ]);

      if (listResult.error) throw listResult.error;
      if (countResult.error) throw countResult.error;
      if (financeResult.error) throw financeResult.error;

      const patientNames = new Map((financeResult.data || []).map(row => [
        row.patient_id,
        row.patients?.name || "المريض"
      ]));

      const items = (listResult.data || []).map(notification => ({
        ...notification,
        patientName: notification.patient_id ? patientNames.get(notification.patient_id) || "المريض" : "",
        kind: notification.event_type === "calculated_subscription"
          ? "subscription"
          : String(notification.event_type || "").startsWith("calculated_follow_up")
            ? "follow-up"
            : notification.event_type === "admin_message"
              ? "announcement"
              : "message",
        icon: notification.event_type === "calculated_subscription"
          ? "fa-solid fa-credit-card"
          : String(notification.event_type || "").startsWith("calculated_follow_up")
            ? "fa-solid fa-calendar-check"
            : notification.event_type === "admin_message"
              ? "fa-solid fa-bullhorn"
              : notification.event_type === "message_received"
                ? "fa-solid fa-comment-dots"
                : "fa-solid fa-bell"
      }));

      renderDashboardNotifications(items, countResult.count || 0, "loaded");
    } catch (error) {
      renderDashboardNotifications([], 0, "error");
      console.warn("Dashboard notifications could not be loaded:", error);
    }
  }

  window.addEventListener("dp:notifications-updated", event => {
    if (!dashboardUserId || event.detail?.userId !== dashboardUserId) return;
    void loadDashboardNotifications({ id: dashboardUserId }, { sync: false });
  });

  // Public announcements feed; RLS limits this query to published items.
  const ANNOUNCEMENT_LABELS = {
    update: "تحديث جديد",
    announcement: "إعلان مهم",
    tip: "نصيحة واستخدام",
    alert: "تنبيه"
  };

  async function loadDashboardAnnouncements() {
    const section = document.getElementById("dashboardAnnouncementsSection");
    const host = document.getElementById("dashboardAnnouncementsList");
    const supabase = window.DietPlannerAccess?.supabaseClient;
    if (!section || !host || !supabase) return;

    try {
      const now = new Date().toISOString();
      const { data, error } = await supabase.from("announcements")
        .select("id,title,content,type,audience,priority,starts_at,expires_at,created_at")
        .eq("is_active", true)
        .in("audience", ["professional", "both"])
        .lte("starts_at", now)
        .order("priority", { ascending: false })
        .order("starts_at", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;

      const current = (data || [])
        .filter(item => !item.expires_at || new Date(item.expires_at).getTime() > Date.now())
        .slice(0, 3);
      host.replaceChildren();
      if (!current.length) {
        section.hidden = true;
        return;
      }

      current.forEach(item => {
        const card = document.createElement("details");
        card.className = "portal-announcement-card";
        const summary = document.createElement("summary");
        const type = document.createElement("span");
        type.className = "portal-announcement-type";
        type.textContent = ANNOUNCEMENT_LABELS[item.type] || ANNOUNCEMENT_LABELS.update;
        const title = document.createElement("strong");
        title.textContent = item.title || "";
        const toggle = document.createElement("span");
        toggle.className = "portal-announcement-toggle";
        toggle.textContent = "عرض التفاصيل";
        summary.append(type, title, toggle);
        const content = document.createElement("p");
        content.textContent = item.content || "";
        card.append(summary, content);
        host.appendChild(card);
      });
      section.hidden = false;
    } catch (error) {
      section.hidden = true;
      console.warn("Dashboard announcements could not be loaded:", error);
    }
  }

  // Initialization
  // ---------------------------------------------------------
  function renderVisitorDashboard() {
    // Visitor state: never show account placeholder or logout before authentication.
    document.getElementById("loginCta")?.classList.remove("hidden");
    document.getElementById("registerCta")?.classList.remove("hidden");
    // Visitors must never see or use logout; no session exists to end.
    elements.logout?.classList.add("hidden");
    elements.accountName?.classList.add("hidden");
    if (elements.accountName) elements.accountName.textContent = "";
    document.getElementById("accountInfo")?.classList.add("hidden");
  }

  async function initializeDashboard() {
    hideLoading();

    const access =
      window.DietPlannerAccess;

    if (!access?.getAccessStatus) {
      console.error(
        "auth-access.js must load before app-dashboard.js."
      );
      renderDashboardNotifications([], "error");
      return;
    }

    try {
      await loadDashboardAnnouncements();
      const status =
        await access.getAccessStatus();

      if (!status.authenticated || !status.user) {
        renderVisitorDashboard();
        renderDashboardNotifications([], "unavailable");
        return;
      }

      await renderAccountName(status.user, status.isAdmin === true);
      await loadProfessionalPromotionsEntry(status.user);
      // Load the dashboard notification summary after authentication.
      dashboardUserId = status.user.id;
      await loadDashboardNotifications(status.user);
    } catch (error) {
      console.error("Dashboard access verification failed:", error);
      // The public dashboard remains available even when account verification fails.
      renderVisitorDashboard();
      renderDashboardNotifications([], "unavailable");
    }
  }

  // ---------------------------------------------------------
  // Start
  // ---------------------------------------------------------
  function start() {
    renderDashboardNotifications([], "loading");
    initializeDashboard();
  }

  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      start,
      { once: true }
    );
  } else {
    start();
  }

  window.DietPlannerDashboard = {
    init: initializeDashboard,
  };
})();
