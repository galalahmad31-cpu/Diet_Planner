(() => {
 'use strict';

 const supabase = window.DietPlannerAccess?.supabaseClient;
 const $ = id => document.getElementById(id);
 const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
 })[char]);
 const formatDate = value => value
  ? new Date(value).toLocaleDateString('ar-EG',{year:'numeric',month:'long',day:'numeric'})
  : '—';

 function renderRewardsOverview(data, offers, inviteeBenefit) {
  const host = $('profileRewardsOverview');
  if (!host) return;
  const referralOn = data?.referrals_enabled === true;
  const loyaltyOn = data?.loyalty_enabled === true;
  const offerCount = (Array.isArray(offers) ? offers.length : 0) + (inviteeBenefit?.code ? 1 : 0);
  const visible = referralOn || loyaltyOn || offerCount > 0;
  host.hidden = !visible;
  if (!visible) { host.replaceChildren(); return; }
  const statuses = [];
  if (referralOn) statuses.push('<span class="dp-rewards-status"><i class="fa-solid fa-user-plus"></i> برنامج الدعوات مفعّل</span>');
  if (loyaltyOn) statuses.push('<span class="dp-rewards-status"><i class="fa-solid fa-star"></i> مكافآت النشاط مفعّلة</span>');
  const offerText = offerCount ? '<span class="dp-rewards-status dp-rewards-status-offers"><i class="fa-solid fa-tag"></i> ' + offerCount.toLocaleString('ar-EG') + ' عرض متاح</span>' : '';
  host.innerHTML = '<section class="dp-rewards-overview" aria-label="ملخص العروض والمكافآت"><div class="dp-rewards-overview-copy"><strong>العروض والمكافآت</strong><span>تابع العروض والبرامج المتاحة لحسابك.</span><div class="dp-rewards-overview-status">' + statuses.join('') + offerText + '</div></div><button type="button" id="openProfileRewards" class="dp-rewards-overview-link">عرض التفاصيل <i class="fa-solid fa-arrow-left"></i></button></section>';
  $('openProfileRewards')?.addEventListener('click', () => $('profileTabRewards')?.click(), { once: true });
 }

 function setRewardsVisibility(visible) {
  const tab = $('profileTabRewards');
  const panel = $('profilePanelRewards');
  if (tab) tab.hidden = !visible;
  if (panel) panel.hidden = true;
  if (!visible && tab?.getAttribute('aria-selected') === 'true') $('profileTabDoctor')?.click();
 }

 function renderProgress(rules, type, current) {
  return rules.map(rule => {
   const threshold = Number(rule.threshold_value || 0);
   const cap = Number(rule.max_rewards_per_user || 0);
   const achieved = threshold > 0 ? Math.floor(current / threshold) : 0;
   const complete = cap > 0 && achieved >= cap;
   const target = threshold * (complete ? cap : achieved + 1);
   const progress = target > 0 ? Math.min(100, current / target * 100) : 0;
   const label = type === 'referral' ? 'إحالات ناجحة' : 'أيام اشتراك مدفوعة';
   const scope = rule.target_type === 'book' ? 'خصم على الكتب المدفوعة' : 'خصم على باقات الاشتراك المدفوعة';
   const value = complete ? 'وصلت للحد الأقصى من هذه المكافأة'
    : Math.min(current,target).toLocaleString('ar-EG') + ' من ' + target.toLocaleString('ar-EG');
   return '<article class="my-rewards-progress">' +
    '<div class="my-rewards-progress-head"><strong>خصم ' + Number(rule.discount_percent || 0).toLocaleString('ar-EG') + '%</strong><span>' + escapeHTML(scope) + '</span></div>' +
    '<div class="my-rewards-progress-meta"><span>' + label + '</span><strong>' + value + '</strong></div>' +
    '<div class="my-rewards-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(progress) + '"><i style="width:' + progress + '%"></i></div>' +
   '</article>';
  }).join('');
 }

 function rewardTargetLabel(reward) {
  const type = reward.target_type === 'book' ? 'الكتب' : 'الاشتراكات';
  if (reward.target_applies_to_all === true) {
   return reward.target_type === 'book' ? 'جميع الكتب المدفوعة' : 'جميع باقات الاشتراك المدفوعة';
  }
  const names = Array.isArray(reward.target_items)
   ? reward.target_items.map(item => String(item?.name || '').trim()).filter(Boolean)
   : [];
  return names.length ? names.map(escapeHTML).join('، ') : 'لم تُحدد منتجات لهذا الكوبون';
 }

 function rewardStatus(reward) {
  if (reward.status === 'redeemed') return 'مستخدمة';
  if (reward.status === 'expired') return 'منتهية';
  if (reward.status !== 'issued') return 'ملغاة';
  if (reward.coupon_is_active !== true) return 'غير مفعّلة';
  if (reward.coupon_starts_at && new Date(reward.coupon_starts_at) > new Date()) return 'لم يبدأ بعد';
  if (reward.expires_at && new Date(reward.expires_at) <= new Date()) return 'منتهية';
  return 'متاحة';
 }

 function renderRewardCard(reward) {
  const code = String(reward.coupon_code || '');
  const status = rewardStatus(reward);
  const canCopy = Boolean(code) && status === 'متاحة';
  return '<article class="my-reward-item">' +
   '<div class="my-reward-details">' +
    '<strong>' + (reward.source_type === 'referral' ? 'مكافأة الإحالات' : 'مكافأة الولاء') + '</strong>' +
    '<div class="my-reward-coupon"><b dir="ltr">' + escapeHTML(code || '—') + '</b>' +
    (canCopy ? '<button type="button" class="my-reward-copy" data-copy-coupon="' + escapeHTML(code) + '">نسخ الكود</button>' : '') +
    '</div>' +
    '<small>نسبة الخصم: ' + Number(reward.discount_value || 0).toLocaleString('ar-EG') + '%</small>' +
    '<small>يسري على: ' + rewardTargetLabel(reward) + '</small>' +
    '<small>تاريخ الانتهاء: ' + formatDate(reward.expires_at) + '</small>' +
   '</div><span class="my-reward-status">' + status + '</span></article>';
 }

 function renderAvailableCouponCard(c) {
  const kind=c.kind==='book'?'الكتب المدفوعة':'باقات الاشتراك المدفوعة';
  const targets=Array.isArray(c.target_items)?c.target_items.map(x=>String(x?.name||'').trim()).filter(Boolean):[];
  const scope=c.applies_to_all?kind:targets.length?targets.map(escapeHTML).join('، '):'لا توجد عناصر مؤهلة';
  const value=c.discount_type==='percent'?Number(c.discount_value).toLocaleString('ar-EG')+'%':c.discount_type==='fixed'?Number(c.discount_value).toLocaleString('ar-EG')+' جنيه':'سعر نهائي '+Number(c.discount_value).toLocaleString('ar-EG')+' جنيه';
  return '<article class="my-reward-item"><div class="my-reward-details"><strong>'+escapeHTML(c.title||'عرض خاص')+'</strong><div class="my-reward-coupon"><b dir="ltr">'+escapeHTML(c.code)+'</b><button type="button" class="my-reward-copy" data-copy-coupon="'+escapeHTML(c.code)+'">نسخ الكود</button></div><small>قيمة الخصم: '+value+'</small><small>يسري على: '+scope+'</small><small>ينتهي في: '+formatDate(c.expires_at)+'</small></div><span class="my-reward-status">متاح</span></article>';
 }
 function renderInviteeBenefit(benefit) {
  if (!benefit?.code) return '';
  const expiry = new Date(benefit.expires_at);
  const expired = !Number.isFinite(expiry.getTime()) || expiry <= new Date();
  const code = escapeHTML(benefit.code);
  const appliesToAll = benefit.applies_to_all === true;
  const plans = Array.isArray(benefit.target_items)
   ? benefit.target_items.map(item => String(item?.name || '').trim()).filter(Boolean)
   : [];
  const scope = appliesToAll ? 'جميع باقات الاشتراك المدفوعة'
   : plans.length ? plans.map(escapeHTML).join('، ')
   : 'لا توجد باقات مؤهلة حاليًا';
  const canUse = !expired && (appliesToAll || plans.length > 0);
  return '<section class="my-rewards-program my-invitee-benefit" aria-labelledby="inviteeBenefitTitle">' +
   '<div class="my-rewards-card-heading"><div><span class="my-rewards-eyebrow">عرض خاص بحسابك</span><h3 id="inviteeBenefitTitle">خصم الدعوة</h3></div>' +
   '<span class="my-reward-status ' + (canUse ? 'is-available' : 'is-unavailable') + '">' + (expired ? 'منتهي' : canUse ? 'متاح' : 'غير قابل للاستخدام') + '</span></div>' +
   '<div class="my-rewards-benefit-value"><strong>' + Number(benefit.discount_percent || 0).toLocaleString('ar-EG') + '%</strong><span>خصم على الاشتراك</span></div>' +
   '<div class="my-rewards-benefit-code"><div><small>كود الخصم</small><b dir="ltr">' + code + '</b></div>' +
   (canUse ? '<button type="button" class="my-reward-copy" data-copy-coupon="' + code + '">نسخ الكود</button>' : '') + '</div>' +
   '<dl class="my-rewards-facts"><div><dt>يسري على</dt><dd>' + scope + '</dd></div>' +
   '<div><dt>بداية العرض</dt><dd>' + formatDate(benefit.issued_at || benefit.starts_at) + '</dd></div>' +
   '<div><dt>آخر موعد للاستخدام</dt><dd>' + formatDate(benefit.expires_at) + '</dd></div></dl>' +
   '<p class="my-rewards-explainer">' + (canUse
    ? 'اختر إحدى الباقات المؤهلة من خطط الاشتراك. سيُتحقق من الكوبون ويُطبق الخصم تلقائيًا في نموذج الاشتراك.'
    : expired ? 'انتهت صلاحية هذا العرض، ولم يعد قابلًا للاستخدام.'
    : 'العرض لا يحتوي حاليًا على باقات اشتراك مؤهلة. يرجى مراجعة الإدارة.') + '</p></section>';
 }

 function renderRewards(data, inviteeBenefit, offers) {
  const host = $('myRewardsContent');
  const referralsOn = data?.referrals_enabled === true;
  const loyaltyOn = data?.loyalty_enabled === true;
  const hasInviteeBenefit = Boolean(inviteeBenefit?.code);
  const hasTargetedOffers = Array.isArray(offers) && offers.length > 0;
  renderRewardsOverview(data, offers, inviteeBenefit);

  if (!referralsOn && !loyaltyOn && !hasInviteeBenefit && !hasTargetedOffers) {
   setRewardsVisibility(false);
   host?.replaceChildren();
   return;
  }

  setRewardsVisibility(true);
  if (!host) return;

  const rewards = Array.isArray(data?.rewards) ? data.rewards : [];
  const rules = Array.isArray(data?.rules) ? data.rules : [];
  const referralRules = rules.filter(rule => rule.rule_type === 'referral');
  const loyaltyRules = rules.filter(rule => rule.rule_type === 'loyalty');
  const referralCode = data?.referral_code || '';
  const shareURL = referralCode ? new URL('index.html', location.href) : null;
  if (shareURL) shareURL.searchParams.set('ref', referralCode);

  const visibleRewards = rewards.filter(reward =>
   (reward.source_type === 'referral' && referralsOn) ||
   (reward.source_type === 'loyalty' && loyaltyOn)
  );

  let output = renderInviteeBenefit(inviteeBenefit);
  if (Array.isArray(offers) && offers.length) output += '<section class="my-rewards-program"><h3>العروض المتاحة لك</h3><p class="my-rewards-muted">العروض المخصصة لحسابك وفق الفئة المستهدفة.</p>' + offers.map(renderAvailableCouponCard).join('') + '</section>';
  if (referralsOn) {
   output += '<section class="my-rewards-program"><h3>دعواتك</h3>';
   if (referralCode) {
    output += '<div class="my-rewards-code"><span>كود الدعوة الشخصي</span>' +
     '<strong dir="ltr">' + escapeHTML(referralCode) + '</strong>' +
     '<button type="button" data-copy-referral>نسخ رابط الدعوة</button></div>';
   }
   output += '<div class="my-rewards-stats">' +
    '<div><span>إحالات ناجحة</span><strong>' + Number(data?.qualified_referrals || 0).toLocaleString('ar-EG') + '</strong></div>' +
    '<div><span>قيد الانتظار</span><strong>' + Number(data?.pending_referrals || 0).toLocaleString('ar-EG') + '</strong></div>' +
    '</div>';
   if (referralRules.length) {
    output += '<section class="my-rewards-section"><h4>التقدم نحو مكافآت الإحالات</h4>' +
     renderProgress(referralRules,'referral',Number(data?.qualified_referrals || 0)) + '</section>';
   }
   output += '</section>';
  }

  if (loyaltyOn) {
   output += '<section class="my-rewards-program"><h3>مزايا نشاطك</h3>' +
    '<div class="my-rewards-stats"><div><span>أيام الاشتراك المدفوعة</span><strong>' +
    Number(data?.paid_days || 0).toLocaleString('ar-EG') + '</strong></div></div>';
   if (loyaltyRules.length) {
    output += '<section class="my-rewards-section"><h4>التقدم نحو مكافآت الولاء</h4>' +
     renderProgress(loyaltyRules,'loyalty',Number(data?.paid_days || 0)) + '</section>';
   }
   output += '<p class="my-rewards-muted">تُحتسب أيام الاشتراك المدفوعة فقط، ولا تشمل التجارب المجانية.</p></section>';
  }

  if (visibleRewards.length) {
   output += '<section class="my-rewards-section"><h3>مكافآتي المستحقة</h3>' +
    visibleRewards.map(renderRewardCard).join('') + '</section>';
  } else {
   output += '<p class="my-rewards-muted">لم تحصل على مكافآت حتى الآن. سيظهر كود الخصم هنا تلقائيًا عند استحقاقه.</p>';
  }

  host.innerHTML = output;
  if (location.hash === '#rewards') $('profileTabRewards')?.click();
  host.onclick = async event => {
   const button = event.target.closest('[data-copy-coupon],[data-copy-referral]');
   if (!button || !host.contains(button)) return;
   const text = button.hasAttribute('data-copy-coupon')
    ? button.getAttribute('data-copy-coupon')
    : shareURL?.toString();
   if (!text) return;

   try {
    if (navigator.clipboard?.writeText) {
     await navigator.clipboard.writeText(text);
    } else {
     const field = document.createElement('textarea');
     field.value = text;
     field.setAttribute('readonly','');
     field.style.position = 'absolute';
     field.style.left = '-9999px';
     document.body.appendChild(field);
     field.select();
     const copied = document.execCommand('copy');
     field.remove();
     if (!copied) throw new Error('Clipboard unavailable');
    }
    const original = button.textContent;
    button.textContent = 'تم النسخ';
    button.disabled = true;
    window.setTimeout(() => {
     if (button.isConnected) {
      button.textContent = original;
      button.disabled = false;
     }
    },1600);
   } catch (error) {
    console.error('Copy reward value failed:',error);
    button.textContent = 'تعذر النسخ';
   }
  };
 }

 async function load() {
  const host = $('myRewardsContent');
  if (!host || !supabase) return;
  try {
   const [dashboardResult,benefitResult,offersResult] = await Promise.all([
    supabase.rpc('get_my_rewards_dashboard'),
    supabase.rpc('get_my_referral_invitee_benefit'),
    supabase.rpc('get_my_available_coupons')
   ]);
   if (dashboardResult.error) throw dashboardResult.error;
   if (benefitResult.error) console.error('Invitee benefit loading failed:',benefitResult.error);
   if (offersResult.error) console.error('Targeted offers loading failed:',offersResult.error);
   renderRewards(dashboardResult.data,benefitResult.data,offersResult.data);
  } catch (error) {
   console.error('Rewards dashboard failed:',error);
   setRewardsVisibility(false);
   host.replaceChildren();
  }
 }

 document.addEventListener('DOMContentLoaded',load);
 window.DPRewards = Object.freeze({load});
})();