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
      const rules = data?.enabled && Array.isArray(data?.rules) ? data.rules : [];
      const progress = rules.map(rule => {
        const current = rule.rule_type === 'referral' ? Number(data?.qualified_referrals || 0) : Number(data?.paid_days || 0);
        const threshold = Number(rule.threshold_value || 0);
        const achieved = threshold > 0 ? Math.floor(current / threshold) : 0;
        const cap = Number(rule.max_rewards_per_user || 0);
        const complete = cap > 0 && achieved >= cap;
        const target = threshold > 0 ? threshold * (complete ? cap : achieved + 1) : 0;
        return {label: rule.rule_type === 'referral' ? 'الإحالات الناجحة' : 'أيام الاشتراك المدفوعة', current, target, complete, discount: Number(rule.discount_percent || 0), percent: target > 0 ? Math.min(100, current / target * 100) : 0};
      });
      const code = data?.referral_code || '';
      const shareUrl = code ? new URL('index.html',location.href) : null;
      if (shareUrl) shareUrl.searchParams.set('ref',code);
      host.innerHTML = (data?.enabled ? '' : '<div class="my-rewards-notice">برنامج الولاء والإحالات غير متاح حاليًا. يمكنك مراجعة هذه الصفحة لاحقًا.</div>') +
        (code ? '<section class="my-rewards-code"><span>كود الدعوة الشخصي</span><strong dir="ltr">' + esc(code) + '</strong><button type="button" id="copyReferralCode">نسخ رابط الدعوة</button></section>' : '') +
        '<div class="my-rewards-stats"><div><span>الإحالات الناجحة</span><strong>' + Number(data?.qualified_referrals || 0).toLocaleString('ar-EG') + '</strong></div><div><span>إحالات قيد الانتظار</span><strong>' + Number(data?.pending_referrals || 0).toLocaleString('ar-EG') + '</strong></div><div><span>أيام الاشتراك المدفوعة</span><strong>' + Number(data?.paid_days || 0).toLocaleString('ar-EG') + '</strong></div></div>' +
        (progress.length ? '<section class="my-rewards-section"><h3>التقدم نحو المكافآت</h3>' + progress.map(p => '<article class="my-rewards-progress"><div><strong>' + p.label + '</strong><span>' + (p.complete ? 'اكتملت جميع المكافآت المتاحة' : Math.min(p.current,p.target).toLocaleString('ar-EG') + ' / ' + p.target.toLocaleString('ar-EG') + ' · خصم ' + p.discount + '%') + '</span></div><div class="my-rewards-progress-track"><i style="width:' + p.percent + '%"></i></div></article>').join('') + '</section>' : '') +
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