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
  function getClient() { return window.DietPlannerAccess?.supabaseClient || null; }
  async function getUser() { return await window.DietPlannerAccess?.getCurrentUser?.() || null; }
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
    if (!json.endpoint || !keys.p256dh || !keys.auth) throw new Error("Invalid browser push subscription.");
    const { data: existing, error: lookupError } = await client.from("push_subscriptions")
      .select("id")
      .eq("user_id", user.id)
      .eq("endpoint", json.endpoint)
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (existing) return;

    const { error } = await client.from("push_subscriptions").upsert({
      user_id: user.id, endpoint: json.endpoint, p256dh: keys.p256dh, auth: keys.auth,
      updated_at: new Date().toISOString()
    }, { onConflict: "endpoint" });
    if (error) throw error;
  }

  async function init(root) {
    if (!root || root.dataset.pushReady === "true") return;
    root.dataset.pushReady = "true";
    const client = getClient();
    const user = await getUser();
    if (!client || !user?.id) { root.hidden = true; return; }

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

    if (!window.isSecureContext || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setButton(button, "الإشعارات غير مدعومة", true);
      setStatus(root, "هذا المتصفح أو وضع التصفح لا يدعم إشعارات الهاتف.", true);
      return;
    }

    let registration;
    let subscription;
    try {
      const workerUrl = new URL("./service-worker.js", window.location.href);
      const scopeUrl = new URL("./", window.location.href);
      registration = await navigator.serviceWorker.register(workerUrl, { scope: scopeUrl.pathname });
      await navigator.serviceWorker.ready;
      subscription = await registration.pushManager.getSubscription();
      if (subscription) {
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
    } catch (error) {
      console.error("Push notification setup failed:", error);
      setButton(button, "تعذر تجهيز الإشعارات", true);
      setStatus(root, "تعذر تجهيز خدمة الإشعارات على هذا الجهاز.", true);
      return;
    }

    let busy = false;
    button.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      button.disabled = true;
      try {
        if (subscription) {
          const endpoint = subscription.endpoint;
          await subscription.unsubscribe();
          const { error } = await client.from("push_subscriptions").delete()
            .eq("user_id", user.id).eq("endpoint", endpoint);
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
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeApplicationKey(VAPID_PUBLIC_KEY)
        });
        await persistSubscription(client, user, subscription);
        setButton(button, "إيقاف إشعارات الهاتف", false, true);
        setStatus(root, "تم تفعيل إشعارات الهاتف لهذا الجهاز.");
      } catch (error) {
        console.error("Push subscription action failed:", error);
        setStatus(root, "تعذر حفظ إعداد الإشعارات. حاول مرة أخرى.", true);
        subscription = await registration.pushManager.getSubscription().catch(() => null);
        setButton(button, subscription ? "إعادة حفظ اشتراك الجهاز" : "إعادة المحاولة", false, Boolean(subscription));
      } finally {
        busy = false;
        if (button.disabled) button.disabled = false;
      }
    });
  }

  function start() {
    document.querySelectorAll(ROOT_SELECTOR).forEach(root =>
      init(root).catch(error => console.error("Push notification initialization failed:", error))
    );
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
