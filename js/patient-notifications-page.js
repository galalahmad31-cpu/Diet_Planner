(() => {
  "use strict";
  async function initialize() {
    const access = window.DietPlannerAccess;
    const root = document.getElementById("patientNotifications");
    try {
      const status = await access?.getAccessStatus?.();
      if (!status?.user?.id || status.accountType !== "patient") {
        window.location.replace("index.html");
        return;
      }
      await window.DietPlannerPatientNotifications.init(root, status.user.id);
    } catch (error) {
      console.error("Patient notifications page failed:", error);
      const empty = root?.querySelector("[data-patient-notification-empty]");
      const message = root?.querySelector("[data-patient-notification-status]");
      if (empty) empty.hidden = true;
      if (message) message.textContent = error?.message || "تعذر تحميل الإشعارات.";
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize, { once: true });
  else void initialize();
})();