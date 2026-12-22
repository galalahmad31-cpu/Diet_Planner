(() => {
  'use strict';
  const access=window.DietPlannerAccess, sb=access?.supabaseClient;
  const $=id=>document.getElementById(id);
  const state={busy:false,settingsSaving:false,users:[],rules:[],referrals:[],rewards:[],referralTotal:0,rewardTotal:0,coupons:[],books:[],plans:[],audience:{referral:new Set(),loyalty:new Set()},activeUsers:new Set(),inviteeRewards:[],editing:{referral:null,loyalty:null},view:'referrals'};
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const date=v=>v?new Date(v).toLocaleString('ar-EG',{dateStyle:'medium',timeStyle:'short'}):'—';
  function toast(message){const n=$('rewardsAdminToast');if(!n)return;n.textContent=message;n.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>n.hidden=true,3200);}
  function setState(message){const n=$('rewardsAdminState');if(n)n.textContent=message;}
  function selectedUsers(type){
    return type==='referral'?state.audience.referral:state.audience.loyalty;
  }
  function renderAudiencePicker(type){
    const prefix=type==='referral'?'reward':'loyalty';
    const selected=selectedUsers(type),query=$(prefix+'AudienceSearch').value.trim().toLocaleLowerCase(),mode=$(prefix+'AudienceMode').value;
    const matches=state.users.filter(u=>{
      if(u.role==='admin')return false;
      if(mode==='all_professionals'||mode==='active_professionals')if(u.account_type!=='professional')return false;
      if(mode==='all_patients'||mode==='active_patients')if(u.account_type!=='patient')return false;
      if(mode==='active_professionals'||mode==='active_patients')if(!state.activeUsers.has(u.id))return false;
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
    renderAudiencePicker(type);
  }
  function toggleAudienceUser(type,userId,checked){
    const selected=selectedUsers(type);
    if(checked)selected.add(userId);else selected.delete(userId);
    renderAudiencePicker(type);
  }
  function renderInviteeRewardRows(){
    const host=$('inviteeRewardRows');if(!host)return;
    const used=new Set(state.inviteeRewards.map(row=>row.plan_id));
    host.innerHTML=state.inviteeRewards.map((row,index)=>{
      const options=state.plans.map(plan=>'<option value="'+esc(plan.id)+'" '+(row.plan_id===plan.id?'selected':'')+' '+(used.has(plan.id)&&row.plan_id!==plan.id?'disabled':'')+'>'+esc(plan.name)+'</option>').join('');
      return '<div class="rewards-invitee-row" data-invitee-row="'+index+'">'+
       '<label>الباقة<select data-invitee-field="plan_id"><option value="">اختر الباقة</option>'+options+'</select></label>'+
       '<label>نسبة الخصم (%)<input data-invitee-field="discount_percent" type="number" min="0.01" max="100" step="0.01" value="'+esc(row.discount_percent)+'"></label>'+
       '<label>صلاحية الكوبون (بالأيام)<input data-invitee-field="validity_days" type="number" min="1" max="3650" step="1" value="'+esc(row.validity_days)+'"></label>'+
       '<button type="button" class="rewards-invitee-remove" data-remove-invitee="'+index+'">حذف</button></div>';
    }).join('')||'<p class="rewards-empty">لم تُضف خصومات للمشتركين الجدد. أضف باقة لتحديد الخصم.</p>';
    const add=$('addInviteeReward');if(add)add.disabled=state.inviteeRewards.length>=state.plans.length||!state.plans.length;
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
    host.innerHTML=rows.length?rows.map(r=>'<article class="rewards-admin-item rewards-rule-item"><div class="rewards-rule-details"><strong>كل '+Number(r.threshold_value).toLocaleString('ar-EG')+(type==='referral'?' إحالات ناجحة من '+(state.plans.find(p=>p.id===r.qualifying_plan_id)?.name||'كل الباقات (قاعدة عامة)'):' يوم اشتراك مدفوع')+'</strong><small>خصم '+Number(r.discount_percent)+'% على '+(r.target_type==='book'?'الكتب':'الاشتراكات')+' · '+(r.target_ids?.length?'عناصر محددة ('+r.target_ids.length+')':'كل العناصر المدفوعة')+'</small><small>صلاحية '+Number(r.validity_days)+' يوم · '+(r.max_rewards_per_user?'أقصى مكافآت '+r.max_rewards_per_user:'بلا حد')+' · '+(r.is_active?'نشطة':'موقوفة')+'</small></div><div class="rewards-rule-actions"><button type="button" data-edit-rule="'+esc(r.id)+'" data-rule-type="'+type+'">تعديل</button><button type="button" class="'+(r.is_active?'is-stop':'is-start')+'" data-toggle-rule="'+esc(r.id)+'" data-rule-type="'+type+'">'+(r.is_active?'إيقاف':'تفعيل')+'</button></div></article>').join(''):'<p class="rewards-empty">لا توجد قواعد لهذا البرنامج حتى الآن.</p>';
  }
  async function toggleRule(id,type){
    const rule=state.rules.find(item=>item.id===id&&item.rule_type===type);if(!rule||state.busy)return;
    const payload={id:rule.id,rule_type:rule.rule_type,threshold_value:rule.threshold_value,discount_percent:rule.discount_percent,validity_days:rule.validity_days,max_rewards_per_user:rule.max_rewards_per_user,is_active:!rule.is_active,target_type:rule.target_type,target_ids:Array.isArray(rule.target_ids)?rule.target_ids:[],qualifying_plan_id:rule.qualifying_plan_id||null};
    try{const {error}=await sb.rpc('admin_save_reward_rule',{p_rule:payload});if(error)throw error;toast(rule.is_active?'تم إيقاف القاعدة.':'تم تفعيل القاعدة.');await load();}
    catch(error){toast(error.message||'تعذر تغيير حالة القاعدة.');}
  }
  function renderHistory(){
    const qualified=state.referrals.filter(x=>x.status==='qualified').length,pending=state.referrals.filter(x=>x.status==='pending').length,issued=state.rewards.filter(x=>x.status==='issued').length;
    $('rewardStats').innerHTML=[['إحالات ناجحة ضمن آخر 500',qualified],['قيد الانتظار ضمن آخر 500',pending],['مكافآت متاحة ضمن آخر 500',issued],['إجمالي الإحالات',state.referralTotal]].map(([l,v])=>'<div class="rewards-stat"><span>'+l+'</span><strong>'+Number(v).toLocaleString('ar-EG')+'</strong></div>').join('');
    $('referralAdminRows').innerHTML=state.referrals.slice(0,100).map(r=>{const a=state.users.find(u=>u.id===r.referrer_user_id),b=state.users.find(u=>u.id===r.referred_user_id);return '<article class="rewards-admin-item"><div><strong>'+esc(b?.full_name||b?.email||r.referred_user_id)+'</strong><small>صاحب الدعوة: '+esc(a?.full_name||a?.email||(r.referrer_user_id||'حملة عامة'))+' · الكود: '+esc(r.referral_code)+'</small><small>'+(r.status==='qualified'?'اشتراك مدفوع معتمد':r.status==='pending'?'بانتظار أول اشتراك مدفوع':'مرفوض')+' · '+date(r.created_at)+'</small></div></article>';}).join('')||'<p class="rewards-empty">لا توجد إحالات مسجلة.</p>';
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
    if(type==='referral')$('rewardQualifyingPlan').value='';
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
    
    if(type==='referral')$('rewardQualifyingPlan').value=r.qualifying_plan_id||'';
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
        sb.from('profiles').select('id,full_name,email,account_type,role').order('created_at',{ascending:false}).limit(1000),
        sb.from('referral_attributions').select('*').order('created_at',{ascending:false}).limit(500),
        sb.from('reward_ledger').select('*').order('earned_at',{ascending:false}).limit(500),
        sb.from('referral_attributions').select('id',{count:'exact',head:true}),
        sb.from('reward_ledger').select('id',{count:'exact',head:true}),
        sb.from('subscription_coupons').select('id,code,owner_user_id,reward_ledger_id,discount_value').not('owner_user_id','is',null).limit(500)
      ]);
      const err=results.find(x=>x.error)?.error;if(err)throw err;
      const [settings,rules,users,referrals,rewards,coupons]=results.slice(0,6).map(x=>x.data||[]);
      state.referralTotal=results[6].count||0;state.rewardTotal=results[7].count||0;
      const [bookCoupons,books,plans,activeSubs,inviteeRules]=await Promise.all([sb.from('book_coupons').select('id,code,owner_user_id,reward_ledger_id,discount_value').not('owner_user_id','is',null).limit(500),sb.from('books').select('id,title,is_free,status').eq('is_free',false).eq('status','published').order('title'),sb.from('subscription_plans').select('id,name,price,is_free_trial,is_active').eq('is_active',true).eq('is_free_trial',false).gt('price',0).order('price'),sb.from('subscriptions').select('user_id').eq('status','paid').lte('start_date',new Date().toISOString().slice(0,10)).gte('expiry_date',new Date().toISOString().slice(0,10)).eq('is_free_trial',false),sb.from('referral_invitee_reward_rules').select('plan_id,discount_percent,validity_days').order('plan_id')]);
      for(const result of [bookCoupons,books,plans,activeSubs,inviteeRules])if(result.error)throw result.error;
      state.books=books.data||[];state.plans=plans.data||[];state.activeUsers=new Set((activeSubs.data||[]).map(row=>row.user_id));
      const qualifyingPlanSelect=$('rewardQualifyingPlan');if(qualifyingPlanSelect){const current=qualifyingPlanSelect.value;qualifyingPlanSelect.innerHTML='<option value="">كل الباقات (قاعدة عامة)</option>'+state.plans.map(plan=>'<option value="'+esc(plan.id)+'">'+esc(plan.name)+'</option>').join('');qualifyingPlanSelect.value=current;}
      state.inviteeRewards=(inviteeRules.data||[]).map(row=>({plan_id:row.plan_id,discount_percent:Number(row.discount_percent),validity_days:Number(row.validity_days)}));renderInviteeRewardRows();
      state.rules=rules;state.users=users;state.referrals=referrals;state.rewards=rewards;state.coupons=[...coupons,...(bookCoupons.data||[])];
      renderTargetOptions('referral');renderTargetOptions('loyalty');
      $('rewardReferralsEnabled').checked=!!settings?.referrals_enabled;
      $('rewardLoyaltyEnabled').checked=!!settings?.loyalty_enabled;
      $('rewardAudienceMode').value=settings?.audience_mode==='all'?'all_users':(settings?.audience_mode||'all_users');
      $('loyaltyAudienceMode').value=settings?.loyalty_audience_mode==='all'?'all_users':(settings?.loyalty_audience_mode||'all_users');
      $('rewardMaxReferrals').value=settings?.max_referrals_per_user??'';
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
    if(referrals&&max!==null&&(!Number.isInteger(max)||max<1))return toast('الحد الأقصى للإحالات يجب أن يكون عددًا صحيحًا موجبًا.');
    const loyaltyAllowed=[...state.audience.loyalty];
    if(referrals&&$('rewardAudienceMode').value==='selected'&&!allowed.length)return toast('حدد مستخدمًا واحدًا على الأقل للإحالات، أو اختر كل المستخدمين.');
    if(loyalty&&$('loyaltyAudienceMode').value==='selected'&&!loyaltyAllowed.length)return toast('حدد مستخدمًا واحدًا على الأقل للولاء، أو اختر كل المستخدمين.');
    const inviteeRewards=state.inviteeRewards.map(row=>({plan_id:row.plan_id,discount_percent:Number(row.discount_percent),validity_days:Number(row.validity_days)}));
    if(referrals){
      if(inviteeRewards.some(row=>!row.plan_id||!Number.isFinite(row.discount_percent)||row.discount_percent<=0||row.discount_percent>100||!Number.isInteger(row.validity_days)||row.validity_days<1||row.validity_days>3650))return toast('راجع الباقة ونسبة الخصم ومدة صلاحية كل مكافأة.');
      if(new Set(inviteeRewards.map(row=>row.plan_id)).size!==inviteeRewards.length)return toast('لا يمكن إضافة أكثر من مكافأة واحدة للباقة نفسها.');
    }
    const payload={enabled:referrals||loyalty,referrals_enabled:referrals,loyalty_enabled:loyalty,
      audience_mode:$('rewardAudienceMode').value,allowed_referrer_ids:allowed,
      max_referrals_per_user:type==='referral'?max:(raw?Number(raw):null),
      loyalty_audience_mode:$('loyaltyAudienceMode').value,loyalty_allowed_user_ids:loyaltyAllowed,
      referral_invitee_rewards:inviteeRewards};
    const buttons=[$('rewardSettingsSave'),$('rewardInviteeSettingsSave'),$('loyaltySettingsSave')];state.settingsSaving=true;buttons.forEach(button=>button.disabled=true);
    try{const {error}=await sb.rpc('admin_update_reward_program',{p_settings:payload});if(error)throw error;toast('تم حفظ إعدادات '+(type==='referral'?'الإحالات':'الولاء')+'.');await load();}
    catch(e){toast(e.message||'تعذر حفظ الإعدادات.');}finally{state.settingsSaving=false;buttons.forEach(button=>button.disabled=false);}
  }
  async function saveRule(event,type){
    event.preventDefault();const p=type==='referral'?'reward':'loyalty';
    const threshold=Number($(p+'Threshold').value),discount=Number($(p+'Discount').value),validity=Number($(p+'Validity').value),raw=$(p+'Max').value.trim(),max=raw?Number(raw):null;
    if(!Number.isInteger(threshold)||threshold<1||!Number.isFinite(discount)||discount<=0||discount>100||!Number.isInteger(validity)||validity<1||(max!==null&&(!Number.isInteger(max)||max<1)))return toast('راجع قيم القاعدة.');
    const payload={id:state.editing[type],rule_type:type,threshold_value:threshold,discount_percent:discount,validity_days:validity,max_rewards_per_user:max,is_active:(state.rules.find(rule=>rule.id===state.editing[type])?.is_active??true),target_type:$(p+'TargetType').value,target_ids:[...$(p+'TargetIds').selectedOptions].map(o=>o.value),qualifying_plan_id:type==='referral'?($('rewardQualifyingPlan').value||null):null};
    const button=$(p+'RuleSave');button.disabled=true;
    try{const {error}=await sb.rpc('admin_save_reward_rule',{p_rule:payload});if(error)throw error;toast('تم حفظ قاعدة '+(type==='referral'?'الإحالات':'الولاء')+'.');resetRule(type);await load();}
    catch(e){toast(e.message||'تعذر حفظ القاعدة.');}finally{button.disabled=false;}
  }
  function initPromotionWorkspace(){
    const root=$('tab-coupons'),couponPanel=root?.querySelector('[data-promotion-panel="coupons"]'),rewardsPanel=$('promotionRewardsPanel');
    if(!root||!couponPanel||!rewardsPanel||root.dataset.workspaceReady==='true')return;
    root.querySelector('.promotion-subnav')?.remove();
    rewardsPanel.querySelector('.rewards-workspace-nav')?.remove();
    const header=document.createElement('header');header.className='promotion-workspace-header';
    header.innerHTML='<div><h2>العروض والمكافآت</h2><p>إدارة الكوبونات والإحالات والولاء وسجلات الاستخدام من مساحة واحدة.</p></div><label class="promotion-search"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="promotionAdminSearch" type="search" placeholder="ابحث في القسم الحالي..." autocomplete="off" aria-label="البحث في العروض والمكافآت"></label>';
    const mainNav=document.createElement('nav');mainNav.className='promotion-main-nav';mainNav.setAttribute('aria-label','أقسام العروض والمكافآت');
    mainNav.innerHTML='<button type="button" class="is-active" data-promotion-view="coupons" aria-pressed="true">الكوبونات</button><button type="button" data-promotion-view="referrals" aria-pressed="false">الإحالات</button><button type="button" data-promotion-view="loyalty" aria-pressed="false">الولاء</button><button type="button" data-promotion-view="records" aria-pressed="false">السجلات</button>';
    root.insertBefore(mainNav,couponPanel);root.insertBefore(header,mainNav);
    const couponNav=document.createElement('nav');couponNav.className='promotion-section-nav';couponNav.setAttribute('aria-label','أقسام الكوبونات');
    couponNav.innerHTML='<button type="button" class="is-active" data-coupon-subview="manage" aria-pressed="true">إدارة الكوبون</button><button type="button" data-coupon-subview="list" aria-pressed="false">الكوبونات</button><button type="button" data-coupon-subview="uses" aria-pressed="false">سجل استخدام الكوبونات</button>';
    couponPanel.insertBefore(couponNav,couponPanel.firstElementChild);
    const formCard=couponPanel.querySelector('.books-admin-panel'),form=formCard?.querySelector('#couponAdminForm');
    const couponState=couponPanel.querySelector('#couponsAdminState'),couponList=couponPanel.querySelector('#couponsAdminList');
    const usesCard=couponPanel.querySelector('#couponsAdminUsesList')?.closest('.books-admin-panel');
    if(!form||!couponState||!couponList||!usesCard)throw new Error('Coupon workspace structure is incomplete');
    const manage=document.createElement('section');manage.className='promotion-subpanel';manage.dataset.couponPanel='manage';
    const list=document.createElement('section');list.className='promotion-subpanel';list.dataset.couponPanel='list';list.hidden=true;
    const uses=document.createElement('section');uses.className='promotion-subpanel';uses.dataset.couponPanel='uses';uses.hidden=true;
    const formHead=formCard.querySelector('.books-admin-panel-head');
    manage.append(formHead,form,formCard.querySelector('#couponAdminNotice'));
    const listCard=document.createElement('div');listCard.className='books-admin-panel';listCard.innerHTML='<div class="books-admin-panel-head"><div><h3>الكوبونات</h3><p>كل كوبونات الكتب والاشتراكات.</p></div></div>';
    listCard.append(couponState,couponList);list.append(listCard);uses.append(usesCard);
    formCard.replaceWith(manage);couponPanel.append(list,uses);
    const refSection=rewardsPanel.querySelector('[data-reward-panel="referrals"]'),loyaltySection=rewardsPanel.querySelector('[data-reward-panel="loyalty"]'),historySection=rewardsPanel.querySelector('[data-reward-panel="history"]');
    const rewardNav=document.createElement('nav');rewardNav.className='promotion-section-nav';rewardNav.setAttribute('aria-label','أقسام الإحالات');
    rewardNav.innerHTML='<button type="button" class="is-active" data-referral-subview="settings" aria-pressed="true">إعدادات الإحالات</button><button type="button" data-referral-subview="invitee" aria-pressed="false">مكافأة المشترك الجديد</button><button type="button" data-referral-subview="referrer" aria-pressed="false">مكافأة صاحب الدعوة</button>';
    refSection.insertBefore(rewardNav,refSection.firstElementChild);
    const referralForm=refSection.querySelector('#rewardSettingsForm'),referrerCard=refSection.querySelector('#rewardRuleForm')?.closest('.rewards-admin-panel');
    const inviteeConfig=referralForm?.querySelector('#inviteeRewardsTitle')?.closest('.rewards-invitee-config');
    if(!referralForm||!referrerCard||!inviteeConfig||!loyaltySection||!historySection)throw new Error('Rewards workspace structure is incomplete');
    const grid=referralForm.querySelector('.rewards-form-grid');
    const referralSettings=document.createElement('div');referralSettings.className='promotion-referral-settings';referralSettings.dataset.referralPanel='settings';
    const invitee=document.createElement('div');invitee.className='promotion-invitee-settings';invitee.dataset.referralPanel='invitee';invitee.hidden=true;
    const referrer=document.createElement('div');referrer.className='promotion-referrer-settings';referrer.dataset.referralPanel='referrer';referrer.hidden=true;
    const gridChildren=[...grid.children];grid.append(referralSettings,invitee);
    gridChildren.filter(node=>node!==inviteeConfig).forEach(node=>referralSettings.append(node));
    invitee.append(inviteeConfig);referrer.append(referrerCard);refSection.append(referrer);
    const referralActions=referralForm.querySelector('#rewardSettingsSave')?.closest('.rewards-actions');if(referralActions)referralSettings.append(referralActions);
    rewardsPanel.querySelector('.rewards-workspace-head')?.remove();
    const loyaltyNav=document.createElement('nav');loyaltyNav.className='promotion-section-nav';loyaltyNav.setAttribute('aria-label','أقسام الولاء');
    loyaltyNav.innerHTML='<button type="button" class="is-active" data-loyalty-subview="settings" aria-pressed="true">إعدادات الولاء</button><button type="button" data-loyalty-subview="benefit" aria-pressed="false">مكافأة الولاء</button>';
    loyaltySection.insertBefore(loyaltyNav,loyaltySection.firstElementChild);
    const loyaltyForm=loyaltySection.querySelector('#loyaltySettingsForm'),loyaltyRule=loyaltySection.querySelector('#loyaltyRuleForm')?.closest('.rewards-admin-panel');
    if(!loyaltyForm||!loyaltyRule)throw new Error('Loyalty workspace structure is incomplete');
    const loyaltySettings=document.createElement('div');loyaltySettings.dataset.loyaltyPanel='settings';
    const loyaltyBenefit=document.createElement('div');loyaltyBenefit.dataset.loyaltyPanel='benefit';loyaltyBenefit.hidden=true;
    loyaltySettings.append(loyaltyForm);loyaltyBenefit.append(loyaltyRule);loyaltySection.append(loyaltySettings,loyaltyBenefit);
    const recordsNav=document.createElement('nav');recordsNav.className='promotion-section-nav';recordsNav.setAttribute('aria-label','السجلات');recordsNav.innerHTML='<span>سجلات الإحالات والمكافآت</span>';
    historySection.insertBefore(recordsNav,historySection.firstElementChild);rewardsPanel.after(historySection);
    function setPrimary(view){
      root.querySelectorAll('[data-promotion-view]').forEach(button=>{const active=button.dataset.promotionView===view;button.classList.toggle('is-active',active);button.setAttribute('aria-pressed',String(active));});
      couponPanel.hidden=view!=='coupons';rewardsPanel.hidden=!['referrals','loyalty'].includes(view);refSection.hidden=view!=='referrals';loyaltySection.hidden=view!=='loyalty';historySection.hidden=view!=='records';
      if(view==='referrals'){setReferral('settings');load();}if(view==='loyalty')setLoyalty('settings');filterCurrent();
    }
    function setCoupon(view){
      couponPanel.querySelectorAll('[data-coupon-subview]').forEach(button=>{const active=button.dataset.couponSubview===view;button.classList.toggle('is-active',active);button.setAttribute('aria-pressed',String(active));});
      couponPanel.querySelectorAll('[data-coupon-panel]').forEach(panel=>panel.hidden=panel.dataset.couponPanel!==view);filterCurrent();
    }
    function setReferral(view){
      refSection.querySelectorAll('[data-referral-subview]').forEach(button=>{const active=button.dataset.referralSubview===view;button.classList.toggle('is-active',active);button.setAttribute('aria-pressed',String(active));});
      refSection.querySelectorAll('[data-referral-panel]').forEach(panel=>panel.hidden=panel.dataset.referralPanel!==view);filterCurrent();
    }
    function setLoyalty(view){
      loyaltySection.querySelectorAll('[data-loyalty-subview]').forEach(button=>{const active=button.dataset.loyaltySubview===view;button.classList.toggle('is-active',active);button.setAttribute('aria-pressed',String(active));});
      loyaltySection.querySelectorAll('[data-loyalty-panel]').forEach(panel=>panel.hidden=panel.dataset.loyaltyPanel!==view);filterCurrent();
    }
    function filterCurrent(){
      const query=$('promotionAdminSearch').value.trim().toLocaleLowerCase();
      const scope=historySection.hidden?(couponPanel.hidden?(refSection.hidden?loyaltySection:refSection):couponPanel):historySection;
      scope.querySelectorAll('.book-coupon-admin-item,.book-coupon-use-item,.rewards-admin-item').forEach(item=>item.hidden=!!query&&!item.textContent.toLocaleLowerCase().includes(query));
    }
    root.addEventListener('click',event=>{
      const primary=event.target.closest('[data-promotion-view]');if(primary){setPrimary(primary.dataset.promotionView);return;}
      const coupon=event.target.closest('[data-coupon-subview]');if(coupon){setCoupon(coupon.dataset.couponSubview);return;}
      const referral=event.target.closest('[data-referral-subview]');if(referral){setReferral(referral.dataset.referralSubview);return;}
      const loyalty=event.target.closest('[data-loyalty-subview]');if(loyalty){setLoyalty(loyalty.dataset.loyaltySubview);return;}
    });
    $('promotionAdminSearch').addEventListener('input',filterCurrent);
    setPrimary('coupons');setCoupon('manage');
    root.dataset.workspaceReady='true';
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
    $('addInviteeReward').addEventListener('click',()=>{
      const available=state.plans.find(plan=>!state.inviteeRewards.some(row=>row.plan_id===plan.id));
      if(!available)return toast('تمت إضافة مكافأة لكل الباقات المتاحة.');
      state.inviteeRewards.push({plan_id:available.id,discount_percent:10,validity_days:30});renderInviteeRewardRows();
    });
    $('inviteeRewardRows').addEventListener('change',event=>{
      const field=event.target.closest('[data-invitee-field]');if(!field)return;
      const row=state.inviteeRewards[Number(field.closest('[data-invitee-row]').dataset.inviteeRow)];if(!row)return;
      row[field.dataset.inviteeField]=field.dataset.inviteeField==='plan_id'?field.value:Number(field.value);
      if(field.dataset.inviteeField==='plan_id')renderInviteeRewardRows();
    });
    $('inviteeRewardRows').addEventListener('click',event=>{
      const button=event.target.closest('[data-remove-invitee]');if(!button)return;
      state.inviteeRewards.splice(Number(button.dataset.removeInvitee),1);renderInviteeRewardRows();
    });
    $('rewardSettingsForm').addEventListener('submit',e=>saveSettings(e,'referral'));
    $('rewardInviteeSettingsSave').addEventListener('click',()=>saveSettings({preventDefault(){}},'referral'));
    $('loyaltySettingsForm').addEventListener('submit',e=>saveSettings(e,'loyalty'));
    $('rewardRuleForm').addEventListener('submit',e=>saveRule(e,'referral'));
    $('loyaltyRuleForm').addEventListener('submit',e=>saveRule(e,'loyalty'));
    $('rewardRuleCancel').addEventListener('click',()=>resetRule('referral'));
    $('loyaltyRuleCancel').addEventListener('click',()=>resetRule('loyalty'));
    $('rewardsAdminRefresh').addEventListener('click',load);
    $('rewardRulesList').addEventListener('click',e=>{const toggle=e.target.closest('[data-toggle-rule]');if(toggle){toggleRule(toggle.dataset.toggleRule,'referral');return;}const b=e.target.closest('[data-edit-rule]');if(b)editRule(b.dataset.editRule,'referral');});
    $('loyaltyRulesList').addEventListener('click',e=>{const toggle=e.target.closest('[data-toggle-rule]');if(toggle){toggleRule(toggle.dataset.toggleRule,'loyalty');return;}const b=e.target.closest('[data-edit-rule]');if(b)editRule(b.dataset.editRule,'loyalty');});
  }
  function startAdminRewards(){
    try{initPromotionWorkspace();}
    catch(error){console.error('Promotions workspace initialization failed:',error);const root=$('tab-coupons');if(root){const notice=document.createElement('p');notice.className='promotion-init-error';notice.setAttribute('role','alert');notice.textContent='تعذر تحميل تنظيم العروض والمكافآت. أعد تحميل الصفحة أو تواصل مع الدعم.';root.prepend(notice);}}
    bind();
  }
  window.addEventListener('dp:subscription-plans-updated',load);
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',startAdminRewards,{once:true});else startAdminRewards();
  window.DPAdminRewards=Object.freeze({load,setView});
})();