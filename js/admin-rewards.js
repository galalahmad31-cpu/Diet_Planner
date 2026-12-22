(() => {
  'use strict';
  const access=window.DietPlannerAccess, sb=access?.supabaseClient;
  const $=id=>document.getElementById(id);
  const state={busy:false,settingsSaving:false,users:[],rules:[],referrals:[],rewards:[],referralTotal:0,rewardTotal:0,coupons:[],books:[],plans:[],audience:{referral:new Set(),loyalty:new Set()},editing:{referral:null,loyalty:null},view:'referrals'};
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const date=v=>v?new Date(v).toLocaleString('ar-EG',{dateStyle:'medium',timeStyle:'short'}):'—';
  function toast(message){const n=$('rewardsAdminToast');if(!n)return;n.textContent=message;n.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>n.hidden=true,3200);}
  function setState(message){const n=$('rewardsAdminState');if(n)n.textContent=message;}
  function selectedUsers(type){
    return type==='referral'?state.audience.referral:state.audience.loyalty;
  }
  function renderAudiencePicker(type){
    const prefix=type==='referral'?'reward':'loyalty';
    const selected=selectedUsers(type),query=$(prefix+'AudienceSearch').value.trim().toLocaleLowerCase();
    const matches=state.users.filter(u=>{
      const haystack=[u.full_name,u.email].filter(Boolean).join(' ').toLocaleLowerCase();
      return !query||haystack.includes(query);
    });
    const visible=matches.slice(0,40);
    const host=$(prefix+'AudienceResults');
    host.innerHTML=visible.map(u=>'<label class="rewards-audience-option"><input type="checkbox" data-audience-user="'+esc(u.id)+'" data-audience-type="'+type+'" '+(selected.has(u.id)?'checked':'')+'><span><strong>'+esc(u.full_name||'مستخدم بدون اسم')+'</strong><small dir="ltr">'+esc(u.email||'—')+'</small></span></label>').join('')||'<p class="rewards-empty">'+(query?'لا توجد نتائج مطابقة.':'لا يوجد مستخدمون متاحون.')+'</p>';
    $(prefix+'AudienceCount').textContent='تم تحديد '+selected.size+' مستخدم';
    $(prefix+'AudienceResultsInfo').textContent=matches.length>40?'يتم عرض أول 40 نتيجة. استخدم البحث لتضييق النتائج.':'عدد النتائج: '+matches.length;
    $(prefix+'AudienceSelectVisible').disabled=!visible.length||visible.every(u=>selected.has(u.id));
    $(prefix+'AudienceClear').disabled=!selected.size;
  }
  function renderUsers(){
    renderAudiencePicker('referral');renderAudiencePicker('loyalty');
  }
  function updateAudienceVisibility(type){
    const prefix=type==='referral'?'reward':'loyalty';
    const mode=$(prefix+'AudienceMode').value;
    $(prefix+'SelectedUsersField').hidden=mode!=='selected';
  }
  function toggleAudienceUser(type,userId,checked){
    const selected=selectedUsers(type);
    if(checked)selected.add(userId);else selected.delete(userId);
    renderAudiencePicker(type);
  }
  function renderTargetOptions(type){
    const p=type==='referral'?'reward':'loyalty',kind=$(p+'TargetType').value;
    const items=kind==='book'?state.books:state.plans,select=$(p+'TargetIds');
    const selected=new Set([...select.selectedOptions].map(o=>o.value));
    select.innerHTML=items.map(item=>'<option value="'+esc(item.id)+'">'+esc(kind==='book'?item.title:item.name)+'</option>').join('');
    [...select.options].forEach(o=>o.selected=selected.has(o.value));select.disabled=!items.length;
  }
  function renderRules(type){
    const host=$(type==='referral'?'rewardRulesList':'loyaltyRulesList');
    const rows=state.rules.filter(r=>r.rule_type===type);
    host.innerHTML=rows.length?rows.map(r=>'<article class="rewards-admin-item"><div><strong>كل '+Number(r.threshold_value).toLocaleString('ar-EG')+(type==='referral'?' إحالات ناجحة':' يوم اشتراك مدفوع')+'</strong><small>خصم '+Number(r.discount_percent)+'% على '+(r.target_type==='book'?'الكتب':'الاشتراكات')+' · '+(r.target_ids?.length?'عناصر محددة ('+r.target_ids.length+')':'كل العناصر المدفوعة')+'</small><small>صلاحية '+Number(r.validity_days)+' يوم · '+(r.max_rewards_per_user?'حد المكافآت '+r.max_rewards_per_user:'بلا حد')+' · '+(r.is_active?'نشطة':'موقوفة')+'</small></div><button type="button" data-edit-rule="'+esc(r.id)+'" data-rule-type="'+type+'">تعديل</button></article>').join(''):'<p class="rewards-empty">لا توجد قواعد لهذا البرنامج حتى الآن.</p>';
  }
  function renderHistory(){
    const qualified=state.referrals.filter(x=>x.status==='qualified').length,pending=state.referrals.filter(x=>x.status==='pending').length,issued=state.rewards.filter(x=>x.status==='issued').length;
    $('rewardStats').innerHTML=[['إحالات ناجحة ضمن آخر 500',qualified],['قيد الانتظار ضمن آخر 500',pending],['مكافآت متاحة ضمن آخر 500',issued],['إجمالي الإحالات',state.referralTotal]].map(([l,v])=>'<div class="rewards-stat"><span>'+l+'</span><strong>'+Number(v).toLocaleString('ar-EG')+'</strong></div>').join('');
    $('referralAdminRows').innerHTML=state.referrals.slice(0,100).map(r=>{const a=state.users.find(u=>u.id===r.referrer_user_id),b=state.users.find(u=>u.id===r.referred_user_id);return '<article class="rewards-admin-item"><div><strong>'+esc(b?.full_name||b?.email||r.referred_user_id)+'</strong><small>الداعي: '+esc(a?.full_name||a?.email||(r.referrer_user_id||'حملة عامة'))+' · الكود: '+esc(r.referral_code)+'</small><small>'+(r.status==='qualified'?'اشتراك مدفوع معتمد':r.status==='pending'?'بانتظار أول اشتراك مدفوع':'مرفوض')+' · '+date(r.created_at)+'</small></div></article>';}).join('')||'<p class="rewards-empty">لا توجد إحالات مسجلة.</p>';
    const coupons=new Map(state.coupons.map(c=>[c.id,c]));
    $('rewardLedgerRows').innerHTML=state.rewards.map(r=>{const cp=coupons.get(r.coupon_id)||coupons.get(r.book_coupon_id),u=state.users.find(x=>x.id===r.user_id);return '<article class="rewards-admin-item"><div><strong>'+esc(u?.full_name||u?.email||r.user_id)+'</strong><small>'+(r.source_type==='referral'?'مكافأة إحالات':'مكافأة ولاء')+' · '+(r.book_coupon_id?'كتب':'اشتراكات')+' · '+esc(cp?.code||'—')+' · خصم '+Number(cp?.discount_value||0)+'%</small><small>'+(r.status==='issued'?'متاحة':r.status==='redeemed'?'مستخدمة':r.status==='expired'?'منتهية':'ملغاة')+' · '+date(r.earned_at)+'</small></div></article>';}).join('')||'<p class="rewards-empty">لا توجد مكافآت صادرة.</p>';
  }
  function setView(view){
    state.view=view;
    document.querySelectorAll('[data-reward-view]').forEach(b=>{const active=b.dataset.rewardView===view;b.classList.toggle('is-active',active);b.setAttribute('aria-pressed',String(active));});
    document.querySelectorAll('[data-reward-panel]').forEach(p=>p.hidden=p.dataset.rewardPanel!==view);
  }
  function resetRule(type){
    state.editing[type]=null;
    const prefix=type==='referral'?'reward':'loyalty';
    const form=$(type==='referral'?'rewardRuleForm':'loyaltyRuleForm');form.reset();
    $(prefix+'Validity').value=30;
    $(prefix+'TargetType').value='subscription';renderTargetOptions(type);
    $(prefix+'RuleSave').textContent=type==='referral'?'إضافة قاعدة الإحالات':'إضافة قاعدة الولاء';
    $(prefix+'RuleCancel').hidden=true;
  }
  function editRule(id,type){
    const r=state.rules.find(x=>x.id===id);if(!r)return;
    state.editing[type]=id;setView(type==='referral'?'referrals':'loyalty');
    const p=type==='referral'?'reward':'loyalty';
    $(p+'Threshold').value=r.threshold_value;$(p+'Discount').value=r.discount_percent;
    $(p+'Validity').value=r.validity_days;$(p+'Max').value=r.max_rewards_per_user??'';
    $(p+'RuleActive').checked=!!r.is_active;
    $(p+'TargetType').value=r.target_type||'subscription';renderTargetOptions(type);
    [...$(p+'TargetIds').options].forEach(o=>o.selected=(r.target_ids||[]).includes(o.value));
    $(p+'RuleSave').textContent='حفظ تعديل القاعدة';$(p+'RuleCancel').hidden=false;
  }
  async function load(){
    if(state.busy||!sb)return;state.busy=true;setState('جاري تحميل البرامج والسجلات...');
    try{
      const results=await Promise.all([
        sb.from('reward_program_settings').select('*').eq('id',true).maybeSingle(),
        sb.from('reward_rules').select('*').order('rule_type').order('threshold_value'),
        sb.from('profiles').select('id,full_name,email').order('created_at',{ascending:false}).limit(1000),
        sb.from('referral_attributions').select('*').order('created_at',{ascending:false}).limit(500),
        sb.from('reward_ledger').select('*').order('earned_at',{ascending:false}).limit(500),
        sb.from('referral_attributions').select('id',{count:'exact',head:true}),
        sb.from('reward_ledger').select('id',{count:'exact',head:true}),
        sb.from('subscription_coupons').select('id,code,owner_user_id,reward_ledger_id,discount_value').not('owner_user_id','is',null).limit(500)
      ]);
      const err=results.find(x=>x.error)?.error;if(err)throw err;
      const [settings,rules,users,referrals,rewards,coupons]=results.slice(0,6).map(x=>x.data||[]);
      state.referralTotal=results[6].count||0;state.rewardTotal=results[7].count||0;
      const [bookCoupons,books,plans]=await Promise.all([sb.from('book_coupons').select('id,code,owner_user_id,reward_ledger_id,discount_value').not('owner_user_id','is',null).limit(500),sb.from('books').select('id,title,is_free,status').eq('is_free',false).eq('status','published').order('title'),sb.from('subscription_plans').select('id,name,price,is_free_trial,is_active').eq('is_active',true).eq('is_free_trial',false).gt('price',0).order('price')]);
      for(const result of [bookCoupons,books,plans])if(result.error)throw result.error;
      state.books=books.data||[];state.plans=plans.data||[];
      const inviteePlanSelect=$('referralInviteePlans');
      inviteePlanSelect.innerHTML=state.plans.map(plan=>'<option value="'+esc(plan.id)+'">'+esc(plan.name)+'</option>').join('');
      state.rules=rules;state.users=users;state.referrals=referrals;state.rewards=rewards;state.coupons=[...coupons,...(bookCoupons.data||[])];
      renderTargetOptions('referral');renderTargetOptions('loyalty');
      $('rewardReferralsEnabled').checked=!!settings?.referrals_enabled;
      $('rewardLoyaltyEnabled').checked=!!settings?.loyalty_enabled;
      $('rewardAudienceMode').value=settings?.audience_mode||'all';
      $('loyaltyAudienceMode').value=settings?.loyalty_audience_mode||'all';
      $('rewardMaxReferrals').value=settings?.max_referrals_per_user??'';
      $('referralInviteeDiscount').value=settings?.referral_invitee_discount_percent??0;
      const inviteePlans=new Set(settings?.referral_invitee_plan_ids||[]);
      [...$('referralInviteePlans').options].forEach(option=>option.selected=inviteePlans.has(option.value));
      renderUsers();
      state.audience.referral=new Set(settings?.allowed_referrer_ids||[]);
      state.audience.loyalty=new Set(settings?.loyalty_allowed_user_ids||[]);
      updateAudienceVisibility('referral');updateAudienceVisibility('loyalty');renderAudiencePicker('referral');renderAudiencePicker('loyalty');
      renderRules('referral');renderRules('loyalty');renderHistory();
      setState('تم تحميل البيانات. إعدادات كل برنامج مستقلة، وسجل المكافآت موحد.');
    }catch(e){console.error('Rewards admin load failed:',e);setState('تعذر تحميل البيانات: '+(e.message||'خطأ غير معروف'));}
    finally{state.busy=false;}
  }
  async function saveSettings(event,type){
    event.preventDefault();
    if(state.settingsSaving)return;
    const referrals=$('rewardReferralsEnabled').checked;
    const loyalty=$('rewardLoyaltyEnabled').checked;
    const allowed=[...state.audience.referral];
    const raw=$('rewardMaxReferrals').value.trim(),max=raw?Number(raw):null;
    if(max!==null&&(!Number.isInteger(max)||max<1))return toast('الحد الأقصى للإحالات يجب أن يكون عددًا صحيحًا موجبًا.');
    const loyaltyAllowed=[...state.audience.loyalty];
    if($('rewardAudienceMode').value==='selected'&&!allowed.length)return toast('حدد مستخدمًا واحدًا على الأقل للإحالات، أو اختر كل المستخدمين.');
    if($('loyaltyAudienceMode').value==='selected'&&!loyaltyAllowed.length)return toast('حدد مستخدمًا واحدًا على الأقل للولاء، أو اختر كل المستخدمين.');
    const inviteeDiscount=Number($('referralInviteeDiscount').value||0);
    const inviteePlans=[...$('referralInviteePlans').selectedOptions].map(option=>option.value);
    if(!Number.isFinite(inviteeDiscount)||inviteeDiscount<0||inviteeDiscount>100)return toast('خصم المدعو يجب أن يكون من 0 إلى 100%.');
    const payload={enabled:referrals||loyalty,referrals_enabled:referrals,loyalty_enabled:loyalty,
      audience_mode:$('rewardAudienceMode').value,allowed_referrer_ids:allowed,
      max_referrals_per_user:type==='referral'?max:(raw?Number(raw):null),
      loyalty_audience_mode:$('loyaltyAudienceMode').value,loyalty_allowed_user_ids:loyaltyAllowed,
      referral_invitee_discount_percent:inviteeDiscount,referral_invitee_plan_ids:inviteePlans};
    const buttons=[$('rewardSettingsSave'),$('loyaltySettingsSave')];state.settingsSaving=true;buttons.forEach(button=>button.disabled=true);
    try{const {error}=await sb.rpc('admin_update_reward_program',{p_settings:payload});if(error)throw error;toast('تم حفظ إعدادات '+(type==='referral'?'الإحالات':'الولاء')+'.');await load();}
    catch(e){toast(e.message||'تعذر حفظ الإعدادات.');}finally{state.settingsSaving=false;buttons.forEach(button=>button.disabled=false);}
  }
  async function saveRule(event,type){
    event.preventDefault();const p=type==='referral'?'reward':'loyalty';
    const threshold=Number($(p+'Threshold').value),discount=Number($(p+'Discount').value),validity=Number($(p+'Validity').value),raw=$(p+'Max').value.trim(),max=raw?Number(raw):null;
    if(!Number.isInteger(threshold)||threshold<1||!Number.isFinite(discount)||discount<=0||discount>100||!Number.isInteger(validity)||validity<1||(max!==null&&(!Number.isInteger(max)||max<1)))return toast('راجع قيم القاعدة.');
    const payload={id:state.editing[type],rule_type:type,threshold_value:threshold,discount_percent:discount,validity_days:validity,max_rewards_per_user:max,is_active:$(p+'RuleActive').checked,target_type:$(p+'TargetType').value,target_ids:[...$(p+'TargetIds').selectedOptions].map(o=>o.value)};
    const button=$(p+'RuleSave');button.disabled=true;
    try{const {error}=await sb.rpc('admin_save_reward_rule',{p_rule:payload});if(error)throw error;toast('تم حفظ قاعدة '+(type==='referral'?'الإحالات':'الولاء')+'.');resetRule(type);await load();}
    catch(e){toast(e.message||'تعذر حفظ القاعدة.');}finally{button.disabled=false;}
  }
  function bind(){
    document.querySelectorAll('[data-reward-view]').forEach(b=>b.addEventListener('click',()=>setView(b.dataset.rewardView)));
    ['referral','loyalty'].forEach(type=>{
      const prefix=type==='referral'?'reward':'loyalty';
      $(prefix+'AudienceMode').addEventListener('change',()=>updateAudienceVisibility(type));
      $(prefix+'TargetType').addEventListener('change',()=>renderTargetOptions(type));
      $(prefix+'AudienceSearch').addEventListener('input',()=>renderAudiencePicker(type));
      $(prefix+'AudienceSelectVisible').addEventListener('click',()=>{
        const query=$(prefix+'AudienceSearch').value.trim().toLocaleLowerCase();
        state.users.filter(u=>[u.full_name,u.email].filter(Boolean).join(' ').toLocaleLowerCase().includes(query)).slice(0,40).forEach(u=>selectedUsers(type).add(u.id));
        renderAudiencePicker(type);
      });
      $(prefix+'AudienceClear').addEventListener('click',()=>{selectedUsers(type).clear();renderAudiencePicker(type);});
      $(prefix+'AudienceResults').addEventListener('change',event=>{
        const input=event.target.closest('[data-audience-user]');
        if(input&&input.dataset.audienceType===type)toggleAudienceUser(type,input.dataset.audienceUser,input.checked);
      });
    });
    $('rewardSettingsForm').addEventListener('submit',e=>saveSettings(e,'referral'));
    $('loyaltySettingsForm').addEventListener('submit',e=>saveSettings(e,'loyalty'));
    $('rewardRuleForm').addEventListener('submit',e=>saveRule(e,'referral'));
    $('loyaltyRuleForm').addEventListener('submit',e=>saveRule(e,'loyalty'));
    $('rewardRuleCancel').addEventListener('click',()=>resetRule('referral'));
    $('loyaltyRuleCancel').addEventListener('click',()=>resetRule('loyalty'));
    $('rewardsAdminRefresh').addEventListener('click',load);
    $('rewardRulesList').addEventListener('click',e=>{const b=e.target.closest('[data-edit-rule]');if(b)editRule(b.dataset.editRule,'referral');});
    $('loyaltyRulesList').addEventListener('click',e=>{const b=e.target.closest('[data-edit-rule]');if(b)editRule(b.dataset.editRule,'loyalty');});
  }
  document.addEventListener('DOMContentLoaded',bind);
  window.DPAdminRewards=Object.freeze({load,setView});
})();