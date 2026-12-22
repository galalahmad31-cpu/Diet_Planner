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

 function renderProgress(rules, type, current) {
  return rules.map(rule => {
   const threshold = Number(rule.threshold_value || 0);
   const cap = Number(rule.max_rewards_per_user || 0);
   const achieved = threshold > 0 ? Math.floor(current / threshold) : 0;
   const complete = cap > 0 && achieved >= cap;
   const target = threshold * (complete ? cap : achieved + 1);
   const progress = target > 0 ? Math.min(100, current / target * 100) : 0;
   const label = type === 'referral' ? 'الإحالات الناجحة' : 'أيام الاشتراك المدفوعة';
   const value = complete ? 'اكتملت المكافآت المتاحة'
    : Math.min(current,target).toLocaleString('ar-EG') + ' / ' + target.toLocaleString('ar-EG') +
      ' · خصم ' + Number(rule.discount_percent || 0) + '%';
   return '<article class="my-rewards-progress"><div><strong>' + label +
    '</strong><span>' + value + '</span></div><div class="my-rewards-progress-track"><i style="width:' +
    progress + '%"></i></div></article>';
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

 function renderInviteeBenefit(benefit) {
  if (!benefit?.code) return '';
  const expiry = new Date(benefit.expires_at);
  const expired = !Number.isFinite(expiry.getTime()) || expiry <= new Date();
  const code = escapeHTML(benefit.code);
  return '<section class="my-rewards-program my-invitee-benefit">' +
   '<h3>خصم الدعوة الممنوح لك</h3>' +
   '<div class="my-reward-item"><div class="my-reward-details">' +
   '<strong>خصم المستخدم الجديد</strong>' +
   '<div class="my-reward-coupon"><b dir="ltr">' + code + '</b>' +
   (!expired ? '<button type="button" class="my-reward-copy" data-copy-coupon="' + code + '">نسخ الكود</button>' : '') +
   '</div><small>نسبة الخصم: ' + Number(benefit.discount_percent || 0).toLocaleString('ar-EG') + '%</small>' +
   '<small>صالح حتى: ' + formatDate(benefit.expires_at) + '</small>' +
   '<small>يُستخدم عند الاشتراك في باقة مدفوعة، وسيُطبّق تلقائيًا إذا كانت الباقة مؤهلة.</small>' +
   '</div><span class="my-reward-status">' + (expired ? 'منتهٍ' : 'متاح') + '</span></div></section>';
 }

 function renderRewards(data, inviteeBenefit) {
  const host = $('myRewardsContent');
  const referralsOn = data?.referrals_enabled === true;
  const loyaltyOn = data?.loyalty_enabled === true;
  const hasInviteeBenefit = Boolean(inviteeBenefit?.code);

  if (!referralsOn && !loyaltyOn && !hasInviteeBenefit) {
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
   const [dashboardResult,benefitResult] = await Promise.all([
    supabase.rpc('get_my_rewards_dashboard'),
    supabase.rpc('get_my_referral_invitee_benefit')
   ]);
   if (dashboardResult.error) throw dashboardResult.error;
   if (benefitResult.error) console.error('Invitee benefit loading failed:',benefitResult.error);
   renderRewards(dashboardResult.data,benefitResult.data);
  } catch (error) {
   console.error('Rewards dashboard failed:',error);
   setRewardsVisibility(false);
   host.replaceChildren();
  }
 }

 document.addEventListener('DOMContentLoaded',load);
 window.DPRewards = Object.freeze({load});
})();