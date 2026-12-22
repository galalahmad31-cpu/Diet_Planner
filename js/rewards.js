(() => {
  'use strict';
  const sb = window.DietPlannerAccess?.supabaseClient;
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const date = value => value ? new Date(value).toLocaleDateString('ar-EG',{year:'numeric',month:'long',day:'numeric'}) : '—';
  async function load() {
    const host = $('myRewardsContent');
    if (!host || !sb) return;
    host.innerHTML = '<p class="my-rewards-muted">جاري تحميل برنامج الولاء والإحالات...</p>';
    try {
      const {data,error} = await sb.rpc('get_my_rewards_dashboard');
      if (error) throw error;
      const rewards = Array.isArray(data?.rewards) ? data.rewards : [];
      const code = data?.referral_code || '';
      const shareUrl = code ? new URL('index.html',location.href) : null;
      if (shareUrl) shareUrl.searchParams.set('ref',code);
      host.innerHTML = (data?.enabled ? '' : '<div class="my-rewards-notice">برنامج الولاء والإحالات غير متاح حاليًا. يمكنك مراجعة هذه الصفحة لاحقًا.</div>') +
        (code ? '<section class="my-rewards-code"><span>كود الدعوة الشخصي</span><strong dir="ltr">' + esc(code) + '</strong><button type="button" id="copyReferralCode">نسخ رابط الدعوة</button></section>' : '') +
        '<div class="my-rewards-stats"><div><span>الإحالات الناجحة</span><strong>' + Number(data?.qualified_referrals || 0).toLocaleString('ar-EG') + '</strong></div><div><span>أيام الاشتراك المدفوعة</span><strong>' + Number(data?.paid_days || 0).toLocaleString('ar-EG') + '</strong></div></div>' +
        '<section class="my-rewards-section"><h3>مكافآتي</h3>' +
        (rewards.length ? rewards.map(r => '<article class="my-reward-item"><div><strong>' + (r.source_type === 'referral' ? 'مكافأة الإحالات' : 'مكافأة الولاء') +
          '</strong><small>كوبون ' + esc(r.coupon_code || '—') + ' · خصم ' + Number(r.discount_value || 0) + '%</small><small>تنتهي: ' + date(r.expires_at) + '</small></div><span>' +
          (r.status === 'issued' ? 'متاحة' : r.status === 'redeemed' ? 'مستخدمة' : r.status === 'expired' ? 'منتهية' : 'ملغاة') + '</span></article>').join('') :
          '<p class="my-rewards-muted">لا توجد مكافآت مسجلة حتى الآن.</p>') + '</section>' +
        '<p class="my-rewards-muted">تُحتسب الإحالة بعد اعتماد أول اشتراك مدفوع للشخص الذي استخدم كودك. التسجيل أو التجربة المجانية لا يكفيان.</p>';
      $('copyReferralCode')?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(shareUrl.toString());
          $('copyReferralCode').textContent = 'تم نسخ الرابط';
        } catch {
          const field = document.createElement('textarea'); field.value = shareUrl.toString(); document.body.appendChild(field); field.select();
          document.execCommand('copy'); field.remove(); $('copyReferralCode').textContent = 'تم نسخ الرابط';
        }
      });
    } catch (error) {
      console.error('Rewards dashboard failed:',error);
      host.innerHTML = '<p class="my-rewards-muted">تعذر تحميل بيانات المكافآت حاليًا. حاول تحديث الصفحة.</p>';
    }
  }
  document.addEventListener('DOMContentLoaded',load);
  window.DPRewards = Object.freeze({load});
})();