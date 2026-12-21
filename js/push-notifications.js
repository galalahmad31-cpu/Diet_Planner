(() => {
  "use strict";

  const VAPID_PUBLIC_KEY = "BCpOIW6_lkDSAICK-rgWr96js41wHlB9qyDZscqxJWwAvRYs0wm524XPDdFyglP7tjDnv2UucynziJDP-RIG53E";
  const ROOT_SELECTOR = "[data-push-settings]";
  const BUTTON_CLASS = "dp-push-toggle";

  function decodeApplicationKey(value) {
    const padding = "=".repeat((4 - value.length % 4) % 4);
    const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
  }

  function getClient() {
    return window.DietPlannerAccess?.supabaseClient || null;
  }

  async function getUser() {
    return await window.DietPlannerAccess?.getCurrentUser?.() || null;
  }

  function setStatus(root, message, isError = false) {
    const status = root.querySelector("[data-push-status]");
    if (!status) return;
    status.textContent = message || "";
    status.dataset.state = isError ? "error" : "info";
  }

  function setButton(button, label, disabled = false, active = false) {
    button.textContent = label;
    button.disabled = disabled;
    button.setAttribute("aria-pressed", String(active));
    button.dataset.active = String(active);
  }

  async function persistSubscription(client, user, subscription) {
    const json = subscription.toJSON();
    const keys = json.keys || {};
    if (!json.endpoint || !keys.p256dh || !keys.auth) {
      throw new Error("Browser returned an incomplete push subscription.");
    }

    const { error } = await client.from("push_subscriptions").upsert({
      user_id: user.id,
      endpoint: json.endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
      updated_at: new Date().toISOString()
    }, { onConflict: "endpoint" });

    if (error) throw error;
  }

  async function init(root) {
    if (!root || root.dataset.pushReady === "true") return;
    root.dataset.pushReady = "true";
    root.classList.add("dp-push-settings");

    root.innerHTML = `
      <div class="dp-push-settings__inner">
        <div class="dp-push-settings__copy">
          <strong>إشعارات الهاتف</strong>
          <span>استقبل التنبيهات حتى عند إغلاق التطبيق.</span>
        </div>
        <button type="button" class="${BUTTON_CLASS}" data-push-toggle>جارٍ التحقق...</button>
      </div>
      <p class="dp-push-settings__status" data-push-status role="status" aria-live="polite"></p>`;

    const button = root.querySelector("[data-push-toggle]");
    const client = getClient();
    let user = null;
    let registration = null;
    let subscription = null;
    let configured = false;
    let busy = false;

    if (!client) {
      setButton(button, "تعذر الاتصال", true);
      setStatus(root, "تعذر تهيئة اتصال الحساب. حدّث الصفحة أو سجّل الدخول مجددًا.", true);
      return;
    }

    if (!window.isSecureContext || !("serviceWorker" in navigator) ||
        !("PushManager" in window) || !("Notification" in window)) {
      setButton(button, "الإشعارات غير مدعومة", true);
      setStatus(root, "هذا المتصفح أو وضع التصفح لا يدعم إشعارات الهاتف.", true);
      return;
    }

    async function configure() {
      let stage = "التحقق من الحساب";
      try {
        user = await getUser();
        if (!user?.id) {
          setButton(button, "إعادة المحاولة");
          setStatus(root, "تعذر التحقق من جلسة الدخول. سجّل الدخول ثم أعد المحاولة.", true);
          return false;
        }

        stage = "تسجيل خدمة الإشعارات";
        const workerUrl = new URL("./service-worker.js", window.location.href);
        const scopeUrl = new URL("./", window.location.href);
        registration = await navigator.serviceWorker.register(workerUrl, { scope: scopeUrl.pathname });

        stage = "انتظار تفعيل خدمة الإشعارات";
        await navigator.serviceWorker.ready;
        if (!registration.active) {
          throw new Error("Service worker registration has no active worker.");
        }

        stage = "التحقق من اشتراك هذا الجهاز";
        subscription = await registration.pushManager.getSubscription();

        if (subscription) {
          stage = "حفظ اشتراك الجهاز";
          await persistSubscription(client, user, subscription);
          setButton(button, "إيقاف إشعارات الهاتف", false, true);
          setStatus(root, "إشعارات هذا الجهاز مفعّلة.");
        } else if (Notification.permission === "denied") {
          setButton(button, "إعادة المحاولة");
          setStatus(root, "إذن الإشعارات محظور. غيّره من إعدادات الموقع في المتصفح.", true);
        } else {
          setButton(button, "تفعيل إشعارات الهاتف");
          setStatus(root, "التفعيل اختياري، ولن نطلب الإذن إلا عند الضغط على الزر.");
        }
        configured = true;
        return true;
      } catch (error) {
        configured = false;
        console.error("Push setup failed at stage:", stage, error);
        setButton(button, "إعادة المحاولة", false, Boolean(subscription));
        const messages = {
          "التحقق من الحساب": "تعذر التحقق من جلسة الدخول.",
          "تسجيل خدمة الإشعارات": "تعذر تسجيل خدمة الإشعارات في المتصفح.",
          "انتظار تفعيل خدمة الإشعارات": "تم تسجيل الخدمة، لكن المتصفح لم يؤكد جاهزيتها.",
          "التحقق من اشتراك هذا الجهاز": "تعذر قراءة اشتراك الإشعارات لهذا الجهاز.",
          "حفظ اشتراك الجهاز": "تعذر حفظ اشتراك الجهاز في الحساب."
        };
        setStatus(root, (messages[stage] || "تعذر تجهيز إشعارات الهاتف على هذا الجهاز.") + " يمكنك متابعة إشعاراتك من هذه الصفحة، أو إعادة المحاولة لاحقًا.", true);
        return false;
      }
    }

    button.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      button.disabled = true;

      try {
        if (!configured) {
          await configure();
          return;
        }

        if (subscription) {
          const endpoint = subscription.endpoint;
          await subscription.unsubscribe();
          const { error } = await client.from("push_subscriptions").delete()
            .eq("user_id", user.id)
            .eq("endpoint", endpoint);
          if (error) throw error;
          subscription = null;
          setButton(button, "تفعيل إشعارات الهاتف");
          setStatus(root, "تم إيقاف إشعارات هذا الجهاز.");
          return;
        }

        let permission = Notification.permission;
        if (permission === "default") permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setButton(button, "إعادة المحاولة");
          setStatus(root, "لم يتم منح إذن الإشعارات. يمكنك تفعيله من إعدادات المتصفح.", true);
          return;
        }

        if (!registration.active) {
          registration = await navigator.serviceWorker.register(
            new URL("./service-worker.js", window.location.href),
            { scope: new URL("./", window.location.href).pathname }
          );
          await navigator.serviceWorker.ready;
        }

        subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: decodeApplicationKey(VAPID_PUBLIC_KEY)
          });
        }
        await persistSubscription(client, user, subscription);
        setButton(button, "إيقاف إشعارات الهاتف", false, true);
        setStatus(root, "تم تفعيل إشعارات الهاتف لهذا الجهاز.");
      } catch (error) {
        console.error("Push subscription action failed:", error);
        setStatus(root, "تعذر إكمال العملية. راجع إعدادات الإشعارات وحاول مرة أخرى.", true);
        if (registration) {
          subscription = await registration.pushManager.getSubscription().catch(() => null);
        }
        setButton(button, subscription ? "إعادة حفظ اشتراك الجهاز" : "إعادة المحاولة", false, Boolean(subscription));
      } finally {
        busy = false;
        if (button.disabled) button.disabled = false;
      }
    });

    await configure();
  }

  function start() {
    document.querySelectorAll(ROOT_SELECTOR).forEach(root => {
      init(root).catch(error => {
        console.error("Push notification initialization failed:", error);
        const button = root.querySelector("[data-push-toggle]");
        if (button) setButton(button, "إعادة المحاولة", false);
        setStatus(root, "حدث خطأ غير متوقع أثناء تجهيز الإشعارات. حدّث الصفحة وحاول مرة أخرى.", true);
      });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();