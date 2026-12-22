(() => {
  'use strict';
  const access = window.DietPlannerAccess;
  const sb = access?.supabaseClient;
  const $ = (id) => document.getElementById(id);
  const state = { loaded: false, busy: false, users: [], rules: [], codes: [], referrals: [], rewards: [], rewardCoupons: [], editingRuleId: null };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const date = (v) => v ? new Date(v).toLocaleString('ar-EG', {dateStyle:'medium',timeStyle:'short'}) : '—';
  function toast(message) {
    const node = $('rewardsAdminToast');
    if (!node) return;
    node.textContent = message;
    node.hidden = false;
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => { node.hidden = true; }, 3200);
  }
  function setState(message) {
    const node = $('rewardsAdminState');
    if (node) node.textContent = message;
  }
  function renderUsers() {
    const selected = new Set([...$('rewardAllowedUsers').selectedOptions].map(o => o.value));
    $('rewardAllowedUsers').innerHTML = state.users.map(u =>
      '<option value="' + esc(u.id) + '"' + (selected.has(u.id) ? ' selected' : '') + '>' +
      esc(u.full_name || u.email || u.id) + (u.email ? ' — ' + esc(u.email) : '') + '</option>'
    ).join('');
    $('campaignOwner').innerHTML = '<option value="">حملة عامة بدون صاحب إحالة</option>' + state.users.map(u =>
      '<option value="' + esc(u.id) + '">' + esc(u.full_name || u.email || u.id) + '</option>'
    ).join('');
  }
  function renderRules() {
    const host = $('rewardRulesList');
    if (!state.rules.length) { host.innerHTML = '<p class="rewards-empty">لا توجد قواعد مكافآت. أضف القاعدة الأولى.</p>'; return; }
    host.innerHTML = state.rules.map(r =>
      '<article class="rewards-admin-item"><div><strong>' + (r.rule_type === 'referral' ? 'الإحالات الناجحة' : 'أيام الاشتراك المدفوعة') +
      ' — كل ' + Number(r.threshold_value) + '</strong><small>خصم ' + Number(r.discount_percent) + '% · صلاحية ' +
      Number(r.validity_days) + ' يوم · ' + (r.max_rewards_per_user ? 'حد المكافآت ' + r.max_rewards_per_user : 'بلا حد') +
      '</small><small>' + (r.is_active ? 'نشطة' : 'موقوفة') + '</small></div><button type="button" data-edit-rule="' + esc(r.id) + '">تعديل</button></article>'
    ).join('');
  }
  function renderCodes() {
    const host = $('referralCampaignList');
    host.innerHTML = state.codes.filter(c => c.code_type === 'campaign').map(c =>
      '<article class="rewards-admin-item"><div><strong dir="ltr">' + esc(c.code) + '</strong><small>' +
      esc(c.title || 'حملة') + ' · ' + (c.owner_user_id ? 'مرتبطة بمستخدم' : 'حملة عامة') + '</small><small>' +
      (c.is_active ? 'نشطة' : 'موقوفة') + ' · حد الإحالات: ' + (c.max_referrals ?? 'بلا حد') +
      ' · الانتهاء: ' + date(c.expires_at) + '</small></div><button type="button" data-toggle-code="' + esc(c.code) +
      '" data-active="' + String(c.is_active) + '">' + (c.is_active ? 'إيقاف' : 'تفعيل') + '</button></article>'
    ).join('') || '<p class="rewards-empty">لا توجد أكواد حملات حتى الآن.</p>';
  }

  function renderLedger() {
    const host = $('rewardLedgerRows');
    const coupons = new Map(state.rewardCoupons.map(c => [c.id,c]));
    host.innerHTML = state.rewards.map(r => {
      const coupon = coupons.get(r.coupon_id);
      const user = state.users.find(u => u.id === r.user_id);
      return '<article class="rewards-admin-item"><div><strong>' + esc(user?.full_name || user?.email || r.user_id) +
        '</strong><small>' + (r.source_type === 'referral' ? 'إحالات ناجحة' : 'ولاء اشتراكات') + ' · ' +
        esc(coupon?.code || '—') + ' · خصم ' + Number(coupon?.discount_value || 0) +
        '%</small><small>' + (r.status === 'issued' ? 'متاحة' : r.status === 'redeemed' ? 'مستخدمة' : r.status === 'expired' ? 'منتهية' : 'ملغاة') +
        ' · ' + date(r.earned_at) + '</small></div></article>';
    }).join('') || '<p class="rewards-empty">لم تصدر أي مكافآت حتى الآن.</p>';
  }

  function renderStats() {
    const qualified = state.referrals.filter(x => x.status === 'qualified').length;
    const pending = state.referrals.filter(x => x.status === 'pending').length;
    const issued = state.rewards.filter(x => x.status === 'issued').length;
    $('rewardStats').innerHTML = [
      ['إحالات ناجحة', qualified], ['قيد الانتظار', pending], ['مكافآت مصروفة/متاحة', issued], ['إجمالي الإحالات', state.referrals.length]
    ].map(([label,value]) => '<div class="rewards-stat"><span>' + label + '</span><strong>' + Number(value).toLocaleString('ar-EG') + '</strong></div>').join('');
    $('referralAdminRows').innerHTML = state.referrals.slice(0,100).map(r => {
      const referrer = state.users.find(u => u.id === r.referrer_user_id);
      const referred = state.users.find(u => u.id === r.referred_user_id);
      return '<article class="rewards-admin-item"><div><strong>' + esc(referred?.full_name || referred?.email || r.referred_user_id) +
        '</strong><small>الداعي: ' + esc(referrer?.full_name || referrer?.email || (r.referrer_user_id ? r.referrer_user_id : 'حملة عامة')) +
        ' · الكود: ' + esc(r.referral_code) + '</small><small>' + (r.status === 'qualified' ? 'اشتراك مدفوع معتمد' : r.status === 'pending' ? 'لم يعتمد أول اشتراك مدفوع بعد' : 'مرفوض') +
        ' · ' + date(r.created_at) + '</small></div></article>';
    }).join('') || '<p class="rewards-empty">لا توجد إحالات مسجلة.</p>';
  }
  function editRule(id) {
    const rule = state.rules.find(x => x.id === id);
    if (!rule) return;
    state.editingRuleId = rule.id;
    $('rewardRuleType').value = rule.rule_type;
    $('rewardThreshold').value = rule.threshold_value;
    $('rewardDiscount').value = rule.discount_percent;
    $('rewardValidity').value = rule.validity_days;
    $('rewardMax').value = rule.max_rewards_per_user ?? '';
    $('rewardRuleActive').checked = rule.is_active;
    $('rewardRuleSave').textContent = 'حفظ التعديل';
    $('rewardRuleCancel').hidden = false;
  }
  function resetRule() {
    state.editingRuleId = null;
    $('rewardRuleForm').reset();
    $('rewardValidity').value = 30;
    $('rewardRuleSave').textContent = 'إضافة القاعدة';
    $('rewardRuleCancel').hidden = true;
  }
  async function load() {
    if (state.busy || !sb) return;
    state.busy = true;
    setState('جاري تحميل إعدادات الولاء والإحالات...');
    try {
      const results = await Promise.all([
        sb.from('reward_program_settings').select('*').eq('id', true).maybeSingle(),
        sb.from('reward_rules').select('*').order('rule_type').order('threshold_value'),
        sb.from('profiles').select('id,full_name,email').order('created_at', {ascending:false}).limit(1000),
        sb.from('referral_codes').select('*').order('created_at', {ascending:false}).limit(500),
        sb.from('referral_attributions').select('*').order('created_at', {ascending:false}).limit(500),
        sb.from('reward_ledger').select('*').order('earned_at', {ascending:false}).limit(500),
        sb.from('subscription_coupons').select('id,code,owner_user_id,reward_ledger_id,discount_value').not('owner_user_id','is',null).limit(500)
      ]);
      const error = results.find(r => r.error)?.error;
      if (error) throw error;
      const [settings,rules,users,codes,referrals,rewards,rewardCoupons] = results.map(r => r.data || []);
      state.rules = rules; state.users = users; state.codes = codes; state.referrals = referrals; state.rewards = rewards; state.rewardCoupons = rewardCoupons;
      $('rewardProgramEnabled').checked = !!settings?.enabled;
      $('rewardAudienceMode').value = settings?.audience_mode || 'all';
      $('rewardMaxReferrals').value = settings?.max_referrals_per_user ?? '';
      renderUsers();
      const allowed = new Set(settings?.allowed_referrer_ids || []);
      [...$('rewardAllowedUsers').options].forEach(o => { o.selected = allowed.has(o.value); });
      $('rewardSelectedUsersField').hidden = $('rewardAudienceMode').value !== 'selected';
      renderRules(); renderCodes(); renderStats(); renderLedger();
      setState('تم تحميل البيانات. المكافآت تصدر تلقائيًا بعد اعتماد أول اشتراك مدفوع للإحالة.');
      state.loaded = true;
    } catch (error) {
      console.error('Rewards admin load failed:', error);
      setState('تعذر تحميل برنامج المكافآت: ' + (error.message || 'خطأ غير معروف'));
    } finally { state.busy = false; }
  }
  async function saveSettings(event) {
    event.preventDefault();
    const allowed = [...$('rewardAllowedUsers').selectedOptions].map(o => o.value);
    const maxRaw = $('rewardMaxReferrals').value.trim();
    const max = maxRaw ? Number(maxRaw) : null;
    if (max !== null && (!Number.isInteger(max) || max < 1)) return toast('الحد الأقصى للإحالات يجب أن يكون عددًا صحيحًا موجبًا.');
    const payload = {enabled:$('rewardProgramEnabled').checked,audience_mode:$('rewardAudienceMode').value,
      allowed_referrer_ids:allowed,max_referrals_per_user:max};
    const button = $('rewardSettingsSave'); button.disabled = true;
    try {
      const {error} = await sb.rpc('admin_update_reward_program', {p_settings:payload});
      if (error) throw error;
      toast('تم حفظ إعدادات البرنامج.');
      await load();
    } catch (error) { toast(error.message || 'تعذر حفظ الإعدادات.'); }
    finally { button.disabled = false; }
  }
  async function saveRule(event) {
    event.preventDefault();
    const threshold = Number($('rewardThreshold').value);
    const discount = Number($('rewardDiscount').value);
    const validity = Number($('rewardValidity').value);
    const maxRaw = $('rewardMax').value.trim();
    const max = maxRaw ? Number(maxRaw) : null;
    if (!Number.isInteger(threshold) || threshold < 1 || !Number.isFinite(discount) || discount <= 0 || discount > 100 ||
        !Number.isInteger(validity) || validity < 1 || (max !== null && (!Number.isInteger(max) || max < 1))) {
      return toast('راجع قيم القاعدة؛ يجب أن تكون الأرقام صحيحة والخصم بين 1 و100%.');
    }
    const payload = {id:state.editingRuleId,rule_type:$('rewardRuleType').value,threshold_value:threshold,
      discount_percent:discount,validity_days:validity,max_rewards_per_user:max,is_active:$('rewardRuleActive').checked};
    const button = $('rewardRuleSave'); button.disabled = true;
    try {
      const {error} = await sb.rpc('admin_save_reward_rule', {p_rule:payload});
      if (error) throw error;
      toast('تم حفظ قاعدة المكافأة.');
      resetRule(); await load();
    } catch (error) { toast(error.message || 'تعذر حفظ القاعدة.'); }
    finally { button.disabled = false; }
  }
  async function createCampaign(event) {
    event.preventDefault();
    const code = $('campaignCode').value.trim().toUpperCase();
    const title = $('campaignTitle').value.trim();
    const owner = $('campaignOwner').value || null;
    const maxRaw = $('campaignLimit').value.trim();
    const max = maxRaw ? Number(maxRaw) : null;
    const expiry = $('campaignExpiry').value ? new Date($('campaignExpiry').value).toISOString() : null;
    if (!/^[A-Z0-9_-]{4,32}$/.test(code)) return toast('الكود من 4 إلى 32 حرفًا أو رقمًا.');
    if (max !== null && (!Number.isInteger(max) || max < 1)) return toast('حد الإحالات غير صحيح.');
    const button = $('campaignSave'); button.disabled = true;
    try {
      const {error} = await sb.rpc('admin_create_campaign_referral_code', {
        p_code:code,p_title:title || null,p_owner_user_id:owner,p_max_referrals:max,p_expires_at:expiry
      });
      if (error) throw error;
      $('campaignForm').reset();
      toast('تم إنشاء كود الحملة.');
      await load();
    } catch (error) { toast(error.message || 'تعذر إنشاء كود الحملة.'); }
    finally { button.disabled = false; }
  }
  async function toggleCode(code, active) {
    try {
      const {error} = await sb.from('referral_codes').update({is_active:!active}).eq('code',code);
      if (error) throw error;
      await load();
    } catch (error) { toast(error.message || 'تعذر تحديث الكود.'); }
  }
  function bind() {
    $('rewardAudienceMode')?.addEventListener('change', () => { $('rewardSelectedUsersField').hidden = $('rewardAudienceMode').value !== 'selected'; });
    $('rewardSettingsForm')?.addEventListener('submit', saveSettings);
    $('rewardRuleForm')?.addEventListener('submit', saveRule);
    $('rewardRuleCancel')?.addEventListener('click', resetRule);
    $('campaignForm')?.addEventListener('submit', createCampaign);
    $('rewardsAdminRefresh')?.addEventListener('click', load);
    $('rewardRulesList')?.addEventListener('click', e => { const b=e.target.closest('[data-edit-rule]'); if(b) editRule(b.dataset.editRule); });
    $('referralCampaignList')?.addEventListener('click', e => { const b=e.target.closest('[data-toggle-code]'); if(b) toggleCode(b.dataset.toggleCode,b.dataset.active==='true'); });
  }
  document.addEventListener('DOMContentLoaded', () => {
    bind();
    document.querySelector('[data-tab="rewards"]')?.addEventListener('click', () => { if(!state.loaded) void load(); });
  });
  window.DPAdminRewards = Object.freeze({load});
})();