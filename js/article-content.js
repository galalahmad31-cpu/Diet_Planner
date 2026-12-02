/* Diet Planner — shared rich-content sanitizer for article editing and display. */
(() => {
  "use strict";
  if (window.DietPlannerArticleContent) return;

  const POLICY = window.DietPlannerArticlePolicy;
  if (!POLICY) throw new Error("Article sanitizer policy was not loaded");


  function sanitize(html) {
    const doc = new DOMParser().parseFromString(String(html ?? ""), "text/html");
    const clean = parent => Array.from(parent.childNodes).forEach(node => {
      if (node.nodeType === Node.COMMENT_NODE) { node.remove(); return; }
      if (node.nodeType === Node.TEXT_NODE) return;
      if (node.nodeType !== Node.ELEMENT_NODE) { node.remove(); return; }
      const tag = node.tagName;
      if (POLICY.DROP_CONTENT_TAGS.has(tag)) { node.remove(); return; }
      if (!POLICY.ALLOWED_TAGS.has(tag)) {
        while (node.firstChild) parent.insertBefore(node.firstChild, node);
        node.remove();
        return;
      }
      Array.from(node.attributes).forEach(attr => {
        const name = attr.name.toLowerCase(), value = attr.value.trim();
        if (name === "dir") {
          if (!/^(ltr|rtl|auto)$/i.test(value)) node.removeAttribute(attr.name);
        } else if (tag === "A" && name === "href") {
          if (!POLICY.safeUrl(value)) node.removeAttribute(attr.name);
        } else if (name === "style") {
          const style = POLICY.safeStyle(value);
          if (style) node.setAttribute("style", style);
          else node.removeAttribute("style");
        } else if ((tag === "TD" || tag === "TH") && (name === "colspan" || name === "rowspan")) {
          if (!/^[1-9]\d{0,2}$/.test(value)) node.removeAttribute(attr.name);
        } else node.removeAttribute(attr.name);
      });
      if (tag === "A" && node.hasAttribute("href")) {
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer");
      }
      clean(node);
    });
    clean(doc.body);
    return doc.body.innerHTML;
  }

  window.DietPlannerArticleContent = Object.freeze({ sanitize });
})();
