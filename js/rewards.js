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


 function setRewardsVisibility(visible) {
  const tab = $('profileTabRewards');
  const panel = $('profilePanelRewards');
  if (tab) tab.hidden = !visible;
  if (panel) panel.hidden = true;
  if (!visible && tab?.getAttribute('aria-selected') === 'true') $('profileTabDoctor')?.click();
 }

 function renderProgress(rules, type, data) {
  return rules.map(rule => {
   const threshold = Number(rule.threshold_value || 0);
   const cap = Number(rule.max_rewards_per_user || 0);
   const planId = rule.qualifying_plan_id || null;
   const current = type === 'referral' && planId
    ? Number(data?.referral_counts?.[planId] || 0)
    : Number(type === 'referral' ? data?.qualified_referrals || 0 : data?.paid_days || 0);
   const achieved = threshold > 0 ? Math.floor(current / threshold) : 0;
   const complete = cap > 0 && achieved >= cap;
   const target = threshold > 0 ? threshold * (complete ? cap : achieved + 1) : 0;
   const progress = target > 0 ? Math.min(100, current / target * 100) : 0;
   const planName = String(rule.qualifying_plan_name || '').trim();
   const label = type === 'referral'
    ? 'إحالات مؤهلة من ' + (planId && planName ? 'باقة ' + escapeHTML(planName) : 'أي باقة')
    : 'أيام اشتراك مدفوعة';
   const value = complete ? 'اكتملت جميع مراحل هذه القاعدة'
    : Math.min(current,target).toLocaleString('ar-EG') + ' من ' + target.toLocaleString('ar-EG');
   const scope = rule.target_type === 'book' ? 'خصم على الكتب المدفوعة' : 'خصم على باقات الاشتراك المدفوعة';
   return '<article class="my-rewards-progress">' +
    '<div class="my-rewards-progress-head"><strong>خصم ' + Number(rule.discount_percent || 0).toLocaleString('ar-EG') + '%</strong><span>' + escapeHTML(scope) + '</span></div>' +
    
    '<div class="my-rewards-progress-meta"><span>' + label + '</span><strong>' + value + '</strong></div>' +
    '<div class="my-rewards-progress-track" role="progressbar" aria-label="' + escapeHTML(label) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(progress) + '"><i style="width:' + progress + '%"></i></div>' +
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
 function renderInviteeBenefit(benefits) {
  const items=Array.isArray(benefits)?benefits:(benefits?.code?[benefits]:[]);
  const active=items.filter(item=>item?.code);if(!active.length)return '';
  return '<section class="my-rewards-program my-invitee-benefit" aria-labelledby="inviteeBenefitTitle">'+
   '<div class="my-rewards-card-heading"><div><span class="my-rewards-eyebrow">عرض خاص بحسابك</span><h3 id="inviteeBenefitTitle">خصم الدعوة ومكافآتها</h3></div></div>'+
   active.map(benefit=>{
    const expiry=new Date(benefit.expires_at),expired=!Number.isFinite(expiry.getTime())||expiry<=new Date(),code=escapeHTML(benefit.code);
    const plans=Array.isArray(benefit.target_items)?benefit.target_items.map(item=>String(item?.name||'').trim()).filter(Boolean):[];
    const scope=benefit.applies_to_all?'جميع باقات الاشتراك المدفوعة':plans.length?plans.map(escapeHTML).join('، '):'لا توجد باقات مؤهلة حاليًا';
    const canUse=!expired&&(benefit.applies_to_all||plans.length>0);
    return '<article class="my-invitee-benefit-item"><div class="my-rewards-card-heading"><strong>خصم '+Number(benefit.discount_percent||0).toLocaleString('ar-EG')+'%</strong><span class="my-reward-status '+(canUse?'is-available':'is-unavailable')+'">'+(expired?'منتهي':canUse?'متاح':'غير قابل للاستخدام')+'</span></div>'+
     '<div class="my-rewards-benefit-code"><div><small>كود الخصم</small><b dir="ltr">'+code+'</b></div>'+(canUse?'<button type="button" class="my-reward-copy" data-copy-coupon="'+code+'">نسخ الكود</button>':'')+'</div>'+
     '<dl class="my-rewards-facts"><div><dt>يسري على</dt><dd>'+scope+'</dd></div><div><dt>بداية العرض</dt><dd>'+formatDate(benefit.issued_at||benefit.starts_at)+'</dd></div><div><dt>آخر موعد للاستخدام</dt><dd>'+formatDate(benefit.expires_at)+'</dd></div></dl></article>';
   }).join('')+'<p class="my-rewards-muted">سيُتحقق من الكوبون ويُطبق الخصم تلقائيًا عند اختيار الباقة المطابقة.</p></section>';
 }
 function rewardRuleTargetLabel(rule) {
  const kind = rule.target_type === 'book' ? 'الكتب المدفوعة' : 'باقات الاشتراك المدفوعة';
  if (rule.target_applies_to_all === true) return 'جميع ' + kind;
  const names = Array.isArray(rule.target_items)
   ? rule.target_items.map(item => String(item?.name || '').trim()).filter(Boolean)
   : [];
  return names.length ? names.map(escapeHTML).join('، ') : 'العناصر المحددة في إعدادات المكافأة';
 }

 function renderReferralBenefits(rules, inviteeRewards) {
  const referralRules = Array.isArray(rules) ? rules.filter(rule => rule.rule_type === 'referral') : [];
  if (!referralRules.length) return '';
  const ownerBenefits = referralRules.map(rule => {
   const threshold = Number(rule.threshold_value || 0).toLocaleString('ar-EG');
   const plan = rule.qualifying_plan_id && rule.qualifying_plan_name
    ? 'باقة ' + escapeHTML(rule.qualifying_plan_name) : 'أي باقة مدفوعة';
   const scope = rewardRuleTargetLabel(rule);
   const scopeLabel = rule.target_type === 'book' ? 'الكتب' : 'باقات الاشتراك';
   return '<article class="my-rewards-referral-benefit"><h4>مكافأة صاحب الدعوة</h4>' +
    '<p>عندما يشترك ' + threshold + ' أشخاص من خلال رابط دعوتك في ' + plan +
    '، تحصل على خصم <strong>' + Number(rule.discount_percent || 0).toLocaleString('ar-EG') +
    '%</strong>.</p><small>يُستخدم كوبونك على ' + escapeHTML(scope) + '.</small></article>';
  }).join('');
  const configured = Array.isArray(inviteeRewards) ? inviteeRewards : [];
  const newMember = configured.length
   ? configured.map(item => '<li>خصم <strong>' + Number(item.discount_percent || 0).toLocaleString('ar-EG') +
      '%</strong> على باقة <strong>' + escapeHTML(item.plan_name || '—') +
      '</strong> عند التسجيل من خلال رابط الدعوة.</li>').join('')
   : '<li>لا توجد مكافأة انضمام مفعّلة حاليًا.</li>';
  return '<section class="my-rewards-referral-explainer" aria-label="تفاصيل مكافآت الإحالات">' +
   '<h4>ماذا يحصل كل طرف؟</h4>' + ownerBenefits +
   '<article class="my-rewards-referral-benefit"><h4>مكافأة المشترك الجديد</h4><ul>' + newMember +
   '</ul></article></section>';
 }

 function renderRewards(data, inviteeBenefit, offers) {
  const host = $('myRewardsContent');
  const referralsOn = data?.referrals_enabled === true;
  const loyaltyOn = data?.loyalty_enabled === true;
  const hasInviteeBenefit = Array.isArray(inviteeBenefit)?inviteeBenefit.length>0:Boolean(inviteeBenefit?.code);
  const hasTargetedOffers = Array.isArray(offers) && offers.length > 0;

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
    output += renderReferralBenefits(referralRules,data?.invitee_rewards);
    output += '<section class="my-rewards-section"><h4>التقدم نحو مكافآت الإحالات</h4>' +
     renderProgress(referralRules,'referral',data) + '</section>';
   }
   output += '</section>';
  }

  if (loyaltyOn) {
   output += '<section class="my-rewards-program"><h3>مزايا نشاطك</h3>' +
    '<div class="my-rewards-stats"><div><span>أيام الاشتراك المدفوعة</span><strong>' +
    Number(data?.paid_days || 0).toLocaleString('ar-EG') + '</strong></div></div>';
   if (loyaltyRules.length) {
    output += '<section class="my-rewards-section"><h4>التقدم نحو مكافآت الولاء</h4>' +
     renderProgress(loyaltyRules,'loyalty',data) + '</section>';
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
    supabase.rpc('get_my_referral_invitee_benefits'),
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