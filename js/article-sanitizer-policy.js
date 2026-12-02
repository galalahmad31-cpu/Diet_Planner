/* Shared allow-list policy for browser and server article sanitizers. */
(function(root, factory) {
  const policy = factory();
  if (typeof module === 'object' && module.exports) module.exports = policy;
  if (root) root.DietPlannerArticlePolicy = policy;
})(typeof window !== 'undefined' ? window : null, function() {
  'use strict';
  const ALLOWED_TAGS = new Set([
    'A','B','BLOCKQUOTE','BR','DIV','EM','H1','H2','H3','H4','H5','H6',
    'I','LI','OL','P','SPAN','STRONG','SUB','SUP','TABLE','TBODY','TD',
    'TFOOT','TH','THEAD','TR','U','UL'
  ]);
  const DROP_CONTENT_TAGS = new Set([
    'SCRIPT','STYLE','IFRAME','OBJECT','EMBED','FORM','INPUT','BUTTON',
    'TEXTAREA','SELECT','OPTION','SVG','MATH','TEMPLATE','NOSCRIPT',
    'VIDEO','AUDIO','SOURCE','IMG','LINK','META','BASE'
  ]);
  const VOID_TAGS = new Set(['BR','IMG','INPUT','LINK','META','BASE','SOURCE','HR']);
  function safeUrl(value) {
    const url = String(value || '').trim();
    return /^(https?:\/\/|mailto:|tel:|#|\/(?!\/))/i.test(url) ? url : '';
  }
  function safeStyle(value) {
    const rules = {
      color:/^(#[0-9a-f]{3,8}|[a-z]{1,20}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i,
      'background-color':/^(#[0-9a-f]{3,8}|[a-z]{1,20}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i,
      'font-size':/^\d{1,3}(?:\.\d{1,2})?(?:px|pt|em|rem|%)$/i,
      'text-align':/^(left|right|center|justify|start|end)$/i,
      direction:/^(ltr|rtl)$/i,
      'font-weight':/^(normal|bold|[1-9]00)$/i,
      'font-style':/^(normal|italic|oblique)$/i,
      'text-decoration':/^(none|underline|line-through|overline)$/i
    };
    return String(value || '').split(';').map(rule => {
      const index=rule.indexOf(':'); if(index<1)return '';
      const key=rule.slice(0,index).trim().toLowerCase(), val=rule.slice(index+1).trim();
      return rules[key]?.test(val) ? key+':'+val : '';
    }).filter(Boolean).join(';');
  }
  return Object.freeze({ALLOWED_TAGS,DROP_CONTENT_TAGS,VOID_TAGS,safeUrl,safeStyle});
});
