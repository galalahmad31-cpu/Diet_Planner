(function(){
'use strict';
const access=window.DietPlannerAccess, sb=access?.supabaseClient;
const PAGE_SIZE=20;
const state={plans:[],subs:[],profiles:[],patients:[],announcements:[],privacyPolicy:null,currentUserId:null,activeTab:'requests',requestSearch:'',requestStatus:'all',requestPage:0,requestTotal:0,requestAllTotal:0,doctorSearch:'',doctorPage:0,doctorTotal:0,doctorActiveTotal:0,professionalReviewFilter:'pending_review',professionalReviewSearch:'',professionalReviewPage:0,professionalReviewTotal:0,professionalReviewProfiles:[]};
let requestSearchTimer=null,doctorSearchTimer=null,professionalReviewSearchTimer=null,announcementSaving=false;

const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;');
const money=v=>v==null?'—':Number(v).toLocaleString('ar-EG',{maximumFractionDigits:2})+' ج.م';
const date=v=>v?new Date(v+'T00:00:00').toLocaleDateString('ar-EG',{year:'numeric',month:'2-digit',day:'2-digit'}):'—';
const dateTime=v=>v?new Date(v).toLocaleString('ar-EG',{dateStyle:'medium',timeStyle:'short'}):'—';
const planName=id=>state.plans.find(p=>p.id===id)?.name||'خطة غير معروفة';
function toast(m){const t=$('toast');t.textContent=m;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2600)}
function setState(prefix,msg,showTable=false){$(prefix+'State').textContent=msg;$(prefix+'State').style.display=showTable?'none':'block';$(prefix+'Wrap').style.display=showTable?'block':'none'}
function statusBadge(s,expiry){
 if(s==='paid'&&expiry&&expiry<new Date().toISOString().slice(0,10))return '<span class="badge expired">منتهية</span>';
 if(s==='paid')return '<span class="badge paid">مفعّلة</span>';
 if(s==='pending')return '<span class="badge pending">قيد المراجعة</span>';
 return '<span class="badge canceled">ملغاة</span>';
}
function closeModal(){ $('modalBg').style.display='none';$('modalBg').classList.remove('plan-editor') }
function openModal(title,html){$('modalTitle').textContent=title;$('modalBody').innerHTML=html;$('modalBg').style.display='flex'}
function askConfirm(title,text,action){
 if(typeof action!=="function"||!window.DPConfirm)return;
 const message=String(text??"").replace(/<br\s*\/?\s*>/gi,"\n").replace(/<[^>]*>/g,"");
 const variant=/حذف|رفض|إيقاف/.test(String(title||""))?"danger":"default";
 void window.DPConfirm.ask({title,message,confirmText:"تأكيد",variant}).then(confirmed=>{if(confirmed)return action();});
}
window.DietPlannerConfirm=Object.freeze({ask(title,message,action){askConfirm(title,message,action)}});

function showAdminGate(message,allowRetry=false){
 const gate=$('adminGate'),retry=$('adminGateRetry');
 if(gate)gate.style.display='block';
 if($('adminGateMessage'))$('adminGateMessage').textContent=message;
 if(retry)retry.hidden=!allowRetry;
 $('adminContent').style.display='none';
}
async function requireAdmin(){
 showAdminGate('جاري التحقق من صلاحية الدخول إلى لوحة الإدارة...');
 if(!sb||!access){location.replace('index.html');return false}
 const accessStatus=await access.getAccessStatus();
 if(!accessStatus?.authenticated){location.replace('index.html');return false}
 if(accessStatus.accessVerificationFailed||!accessStatus.role){
  showAdminGate('تعذر التحقق من صلاحيات الحساب حاليًا. تأكد من الاتصال ثم أعد المحاولة.',true);
  return false;
 }
 if(!accessStatus.isAdmin){location.replace('index.html');return false}
 state.currentUserId=accessStatus.user?.id||null;
 $('adminGate').style.display='none';
 $('adminContent').style.display='block';
 return true
}

async function loadAll(){
 const {data:plans,error}=await sb.from('subscription_plans').select('*').order('created_at',{ascending:true});
 if(error)throw error;state.plans=plans||[];renderPlans();
 if(state.activeTab==='doctors')await loadDoctorsPage();else await loadRequestsPage();
}
function renderPager(id,page,total,onNext,onPrev){
 let host=$(id);
 if(!host){host=document.createElement('div');host.id=id;host.className='admin-pagination';host.style.cssText='display:flex;align-items:center;justify-content:center;gap:12px;padding:14px;flex-wrap:wrap';$(id==='requestPager'?'requestWrap':'doctorWrap').insertAdjacentElement('afterend',host)}
 const pages=Math.max(1,Math.ceil(total/PAGE_SIZE));host.replaceChildren();
 const info=document.createElement('span');info.textContent=`صفحة ${page+1} من ${pages} — ${total} سجل`;info.style.cssText='font-size:13px;color:var(--dp-text-2,#718096)';
 const prev=document.createElement('button');prev.type='button';prev.className='btn btn-outline';prev.textContent='السابق';prev.disabled=page<=0;prev.onclick=onPrev;
 const next=document.createElement('button');next.type='button';next.className='btn btn-outline';next.textContent='عرض 20 التالية';next.disabled=(page+1)*PAGE_SIZE>=total;next.onclick=onNext;host.append(prev,info,next);
}

async function attachProfileAuthStatus(profiles){
 if(!profiles.length)return profiles;
 const {data,error}=await sb.rpc('admin_get_profile_auth_status',{p_user_ids:profiles.map(profile=>profile.id)});
 if(error)throw error;
 const statusById=new Map((data||[]).map(item=>[item.user_id,item]));
 return profiles.map(profile=>({...profile,...(statusById.get(profile.id)||{email_confirmed_at:null,last_sign_in_at:null})}));
}
function emailConfirmationBadge(value){
 return value ? '<span class="badge active">مؤكد</span>' : '<span class="badge off">غير مؤكد</span>';
}
function lastLoginLabel(value){
 return value ? esc(dateTime(value)) : '<span class="meta">لم يسجل الدخول</span>';
}

async function loadRequestsPage(page=0){
 state.requestPage=Math.max(0,page);setState('request','جاري تحميل الطلبات...');
 const from=state.requestPage*PAGE_SIZE,to=from+PAGE_SIZE-1,q=state.requestSearch.trim().replace(/[,%()]/g,' ');
 try{
  const statuses=await Promise.all(['pending','paid','canceled'].map(status=>sb.from('subscriptions').select('id',{count:'exact',head:true}).eq('status',status)));
  statuses.forEach(r=>{if(r.error)throw r.error});
  const [allCount,profilesResult]=await Promise.all([
   sb.from('subscriptions').select('id',{count:'exact',head:true}),
   q?sb.from('profiles').select('id').or(`full_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`).limit(500):Promise.resolve({data:[],error:null})
  ]);
  if(allCount.error)throw allCount.error;if(profilesResult.error)throw profilesResult.error;
  const profileIds=(profilesResult.data||[]).map(x=>x.id),planIds=q?state.plans.filter(p=>String(p.name||'').toLowerCase().includes(q.toLowerCase())).map(p=>p.id):[],filters=[];
  if(q){filters.push(`full_name.ilike.%${q}%`);if(profileIds.length)filters.push(`user_id.in.(${profileIds.join(',')})`);if(planIds.length)filters.push(`plan_id.in.(${planIds.join(',')})`)}
  let query=sb.from('subscriptions').select('id,user_id,start_date,expiry_date,status,notes,created_at,updated_at,full_name,plan_id,payment_proof_path,duration_days_snapshot,original_amount,discount_amount,final_amount,coupon_id,coupon_code_snapshot',{count:'exact'}).order('created_at',{ascending:false});
  if(state.requestStatus!=='all')query=query.eq('status',state.requestStatus);
  if(q){if(!filters.length){state.subs=[];state.profiles=[];state.requestTotal=0;state.requestAllTotal=allCount.count||0;$('pendingCount').textContent=statuses[0].count||0;$('paidCount').textContent=statuses[1].count||0;$('canceledCount').textContent=statuses[2].count||0;renderRequests();return}query=query.or(filters.join(','))}
  const result=await query.range(from,to);if(result.error)throw result.error;
  state.subs=result.data||[];state.requestTotal=result.count||0;state.requestAllTotal=allCount.count||0;
  const ids=[...new Set(state.subs.map(s=>s.user_id).filter(Boolean))];
  if(ids.length){const p=await sb.from('profiles').select('id,full_name,email,phone,role,account_type,created_at').in('id',ids);if(p.error)throw p.error;state.profiles=await attachProfileAuthStatus(p.data||[])}else state.profiles=[];
  $('pendingCount').textContent=statuses[0].count||0;$('paidCount').textContent=statuses[1].count||0;$('canceledCount').textContent=statuses[2].count||0;$('totalCount').textContent=allCount.count||0;
  renderRequests();
 }catch(error){console.error('Admin requests page load failed:',error);setState('request',error.message||'تعذر تحميل الطلبات.')}
}
async function loadDoctorsPage(page=0){
 state.doctorPage=Math.max(0,page);setState('doctor','جاري تحميل المستخدمين...');
 const from=state.doctorPage*PAGE_SIZE,to=from+PAGE_SIZE-1,q=state.doctorSearch.trim().replace(/[,%()]/g,' '),today=new Date().toISOString().slice(0,10);
 try{
  let query=sb.from('profiles').select('id,full_name,email,phone,role,account_type,created_at',{count:'exact'}).order('created_at',{ascending:false});
  if(q)query=query.or(`full_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`);
  const [profilesResult,activeResult]=await Promise.all([
   query.range(from,to),
   sb.from('subscriptions').select('id',{count:'exact',head:true}).eq('status','paid').lte('start_date',today).gte('expiry_date',today)
  ]);
  if(profilesResult.error)throw profilesResult.error;if(activeResult.error)throw activeResult.error;
  state.profiles=await attachProfileAuthStatus(profilesResult.data||[]);state.doctorTotal=profilesResult.count||0;
  const ids=state.profiles.map(p=>p.id);
  if(ids.length){
   const sr=await sb.from('subscriptions').select('id,user_id,start_date,expiry_date,status,notes,created_at,updated_at,full_name,plan_id,payment_proof_path,duration_days_snapshot,original_amount,discount_amount,final_amount,coupon_id,coupon_code_snapshot').in('user_id',ids).order('created_at',{ascending:false});
   if(sr.error)throw sr.error;state.subs=sr.data||[];
   const subscriptionIds=state.subs.map(s=>s.id);
   let patientQuery=sb.from('patients').select('id,user_id,subscription_id');
   patientQuery=subscriptionIds.length
    ?patientQuery.or(`user_id.in.(${ids.join(',')}),subscription_id.in.(${subscriptionIds.join(',')})`)
    :patientQuery.in('user_id',ids);
   const patientResult=await patientQuery;if(patientResult.error)throw patientResult.error;
   state.patients=state.profiles.map(profile=>{
    const current=latestSub(profile.id);
    const count=(patientResult.data||[]).filter(patient=>current?patient.subscription_id===current.id:patient.user_id===profile.id).length;
    return {user_id:profile.id,count};
   });
  }else{state.subs=[];state.patients=[]}
  state.doctorActiveTotal=activeResult.count||0;renderDoctors();
 }catch(error){console.error('Admin doctors page load failed:',error);setState('doctor',error.message||'تعذر تحميل المستخدمين.')}
}
function couponUsageCell(subscription){
 if(!subscription?.coupon_code_snapshot)return '<span class="meta">بدون كوبون</span>';
 const code=esc(subscription.coupon_code_snapshot);
 const discount=subscription.discount_amount!=null?money(subscription.discount_amount):'—';
 const original=subscription.original_amount!=null?money(subscription.original_amount):'—';
 const final=subscription.final_amount!=null?money(subscription.final_amount):'—';
 return '<span class="coupon-usage-code">'+code+'</span><span class="meta">خصم: '+discount+'</span><span class="meta">الأصل: '+original+' · النهائي: '+final+'</span>';
}
function renderRequests(){
 const body=$('requestsBody');
 $('totalCount').textContent=state.requestAllTotal;
 document.querySelectorAll('[data-request-filter]').forEach(b=>{
  const active=b.dataset.requestFilter===state.requestStatus;
  b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active));
 });
 const rows=state.subs;
 if(!rows.length){setState('request',state.requestTotal?'لا توجد نتائج مطابقة للبحث أو الحالة المحددة.':'لا توجد طلبات اشتراك حاليًا.');renderPager('requestPager',state.requestPage,state.requestTotal,()=>loadRequestsPage(state.requestPage+1),()=>loadRequestsPage(state.requestPage-1));return}
 body.innerHTML=rows.map(s=>{const profile=state.profiles.find(p=>p.id===s.user_id);return `<tr>
 <td><span class="name">${esc(s.full_name||'بدون اسم')}</span><span class="meta">${esc(profile?.email||'')}</span></td>
 <td>${accountTypeBadge(profile?.account_type,profile?.role)}</td><td>${emailConfirmationBadge(profile?.email_confirmed_at)}</td><td>${lastLoginLabel(profile?.last_sign_in_at)}</td>
 <td>${esc(planName(s.plan_id))}</td><td>${s.final_amount!=null?money(s.final_amount):money(state.plans.find(p=>p.id===s.plan_id)?.price)}</td><td>${couponUsageCell(s)}</td><td>${dateTime(s.created_at)}</td>
 <td>${date(s.start_date)}<br>${date(s.expiry_date)}</td><td>${statusBadge(s.status,s.expiry_date)}</td>
 <td>${s.payment_proof_path?'<button class="icon-btn" title="عرض الإثبات" data-proof="'+esc(s.id)+'"><i class="fa-solid fa-image"></i></button>':'—'}</td>
 <td class="actions-cell"><button class="icon-btn" title="تعديل" data-edit-sub="${esc(s.id)}"><i class="fa-solid fa-pen"></i></button>
 <button class="icon-btn danger" title="حذف" data-del-sub="${esc(s.id)}"><i class="fa-solid fa-trash"></i></button></td></tr>`}).join('');
 setState('request','',true);
 renderPager('requestPager',state.requestPage,state.requestTotal,()=>loadRequestsPage(state.requestPage+1),()=>loadRequestsPage(state.requestPage-1));
}
function renderPlans(){
 $('planCount').textContent=state.plans.length;$('activePlanCount').textContent=state.plans.filter(p=>p.is_active).length;
 const body=$('plansBody');if(!state.plans.length){setState('plan','لا توجد خطط.');return}
 body.innerHTML=state.plans.map(p=>`<tr>
 <td><span class="name">${esc(p.name)}</span>${p.is_free_trial?'<span class="meta">تجربة مجانية</span>':''}</td>
 <td>${money(p.price)}</td><td>${esc(p.duration_days)} يوم</td><td>${(Array.isArray(p.payment_methods)?p.payment_methods:[]).map(m=>esc(m.name)).join('، ')||esc(p.payment_method||'—')}</td><td><span class="badge ${p.is_active?'active':'off'}">${p.is_active?'متاحة':'غير متاحة'}</span></td>
 <td class="actions-cell"><button class="icon-btn" title="تعديل" data-edit-plan="${esc(p.id)}"><i class="fa-solid fa-pen"></i></button><button class="icon-btn danger" title="حذف" data-del-plan="${esc(p.id)}"><i class="fa-solid fa-trash"></i></button></td></tr>`).join('');
 setState('plan','',true)
}
function isActivePaidSub(s){
  const today=new Date().toISOString().slice(0,10);
  return s?.status==='paid' && !!s.start_date && !!s.expiry_date && s.start_date<=today && s.expiry_date>=today;
 }
 function latestSub(userId){
  const userSubs=state.subs.filter(s=>s.user_id===userId).sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
  // The current plan is the valid paid subscription, not a newer canceled request.
  return userSubs.find(isActivePaidSub)||userSubs.find(s=>s.status==='pending')||userSubs[0]||null;
 }
function patientCountForSub(sub){return state.patients.find(p=>p.user_id===sub?.user_id)?.count||0}
function roleLabel(role){return role==='admin'?'Admin':'User'}
function accountTypeBadge(type,role){
 if(role==='admin')return '<span class="badge active">مسؤول الإدارة</span>';
 if(type==='professional')return '<span class="badge active">مختص</span>';
 if(type==='patient')return '<span class="badge pending">مريض</span>';
 if(type==='pending')return '<span class="badge off">لم يحدد بعد</span>';
 return '<span class="badge off">غير محدد</span>';
}
function roleOptions(selected){return `<option value="user" ${selected==='user'?'selected':''}>User</option><option value="admin" ${selected==='admin'?'selected':''}>Admin</option>`}
function accountTypeOptions(selected){return `<option value="patient" ${selected==='patient'?'selected':''}>مريض</option><option value="professional" ${selected==='professional'?'selected':''}>مختص</option><option value="pending" ${selected==='pending'?'selected':''}>لم يحدد بعد</option>`}
function renderDoctors(){
 $('doctorCount').textContent=state.doctorTotal;
 $('doctorActiveCount').textContent=state.doctorActiveTotal;
 const doctors=state.profiles;
 const body=$('doctorsBody');if(!doctors.length){setState('doctor',state.doctorTotal?'لا توجد نتائج مطابقة للبحث.':'لا يوجد مستخدمون.');renderPager('doctorPager',state.doctorPage,state.doctorTotal,()=>loadDoctorsPage(state.doctorPage+1),()=>loadDoctorsPage(state.doctorPage-1));return}
 body.innerHTML=doctors.map(p=>{const s=latestSub(p.id),count=patientCountForSub(s);
 const actions=s
  ? '<button class="icon-btn" title="تعديل الاشتراك والدور" data-edit-sub="'+esc(s.id)+'"><i class="fa-solid fa-pen"></i></button><button class="icon-btn danger" title="حذف الاشتراك" data-del-sub="'+esc(s.id)+'"><i class="fa-solid fa-trash"></i></button>'
  : '<button class="icon-btn" title="إضافة اشتراك" data-add-sub="'+esc(p.id)+'"><i class="fa-solid fa-pen"></i></button>';
 return `<tr><td><span class="name">${esc(p.full_name||'بدون اسم')}</span><span class="meta">${esc(p.email||'')}</span></td>
 <td>${accountTypeBadge(p.account_type,p.role)}</td><td>${emailConfirmationBadge(p.email_confirmed_at)}</td><td>${lastLoginLabel(p.last_sign_in_at)}</td>
 <td><span class="badge ${p.role==='admin'?'active':'off'}">${roleLabel(p.role)}</span></td>
 <td>${s?esc(planName(s.plan_id)):'—'}</td><td>${couponUsageCell(s)}</td><td>${date(s?.start_date)}</td><td>${date(s?.expiry_date)}</td>
 <td>${count}</td><td>${s?statusBadge(s.status,s.expiry_date):'<span class="badge off">بدون اشتراك</span>'}</td>
 <td class="actions-cell">${actions}</td></tr>`}).join('');
 setState('doctor','',true);
 renderPager('doctorPager',state.doctorPage,state.doctorTotal,()=>loadDoctorsPage(state.doctorPage+1),()=>loadDoctorsPage(state.doctorPage-1));
}

function paymentMethodEditorRow(method,index){
 return '<div class="plan-payment-method" data-payment-method-row><div class="plan-payment-method-head"><strong>وسيلة الدفع '+(index+1)+'</strong><button type="button" class="plan-payment-remove" data-remove-payment-method aria-label="حذف وسيلة الدفع"><i class="fa-solid fa-trash"></i></button></div><div class="plan-payment-method-grid"><label>طريقة التحويل<input data-payment-name maxlength="100" required value="'+esc(method?.name||'')+'" placeholder="Vodafone Cash / InstaPay / تحويل بنكي"></label><label>بيانات التحويل<input data-payment-details maxlength="300" required value="'+esc(method?.details||'')+'" placeholder="رقم الهاتف أو الحساب"></label><label class="full">تعليمات إضافية (اختياري)<textarea data-payment-instructions maxlength="600" rows="2">'+esc(method?.instructions||'')+'</textarea></label></div></div>';
}
function planForm(p){
 return `<form id="planForm" class="plan-editor-form">
  <section class="plan-editor-section">
   <div class="plan-editor-section-head"><span class="plan-editor-section-icon"><i class="fa-solid fa-sliders"></i></span><div><h3>البيانات الأساسية</h3><p>اسم الخطة وقيمتها ومدة الاشتراك</p></div></div>
   <div class="plan-editor-grid">
    <div class="field"><label for="f_name">اسم الخطة <span>*</span></label><input id="f_name" required maxlength="100" value="${esc(p?.name||'')}"></div>
    <div class="field"><label for="f_price">السعر (جنيه) <span>*</span></label><input id="f_price" type="number" min="0" step="0.01" required value="${p?.price??0}"></div>
    <div class="field"><label for="f_duration">المدة بالأيام <span>*</span></label><input id="f_duration" type="number" min="1" step="1" required value="${p?.duration_days??30}"></div>
    <div class="field full"><label>طرق الدفع والتحويل</label><div id="planPaymentMethods" class="plan-payment-methods">${(Array.isArray(p?.payment_methods)?p.payment_methods:[]).map((m,i)=>paymentMethodEditorRow(m,i)).join('') || (p?.payment_method&&!p?.is_free_trial?paymentMethodEditorRow({name:'طريقة الدفع الحالية',details:p.payment_method},0):'')}</div><button type="button" id="addPlanPaymentMethod" class="plan-payment-add"><i class="fa-solid fa-plus"></i> إضافة طريقة دفع</button><small class="plan-payment-hint">يمكن إضافة أكثر من وسيلة، ولكل وسيلة بيانات وتعليمات مستقلة.</small></div>
   </div>
  </section>
  <section class="plan-editor-section">
   <div class="plan-editor-section-head"><span class="plan-editor-section-icon"><i class="fa-solid fa-toggle-on"></i></span><div><h3>إعدادات الخطة</h3><p>التحكم في إتاحتها وطبيعة الاشتراك</p></div></div>
   <div class="plan-editor-settings">
    <div class="field"><label for="f_active">حالة الخطة</label><select id="f_active"><option value="true" ${p?.is_active!==false?'selected':''}>متاحة للاشتراك</option><option value="false" ${p?.is_active===false?'selected':''}>غير متاحة</option></select></div>
    <label class="plan-editor-trial" for="f_trial"><input id="f_trial" type="checkbox" ${p?.is_free_trial?'checked':''}><span><strong>خطة تجربة مجانية</strong><small>تُعامل هذه الخطة كتجربة مجانية</small></span></label>
   </div>
  </section>
  <section class="plan-editor-section plan-editor-description">
   <div class="plan-editor-section-head"><span class="plan-editor-section-icon"><i class="fa-regular fa-file-lines"></i></span><div><h3>وصف الخطة</h3><p>تفاصيل مختصرة تظهر للمستخدم</p></div></div>
   <div class="field"><label for="f_desc">الوصف</label><textarea id="f_desc" rows="3" maxlength="2000" required placeholder="اكتب وصفًا واضحًا لمحتوى الخطة...">${esc(p?.description||'')}</textarea></div>
  </section>
  <div class="plan-editor-actions"><button class="btn btn-primary" type="submit"><i class="fa-solid fa-floppy-disk"></i> حفظ الخطة</button><button class="btn btn-outline" type="button" id="cancelModal">إلغاء</button></div>
 </form>`
}
function openPlan(p){
 $('modalBg').classList.add('plan-editor');openModal(p?'تعديل الخطة':'إنشاء خطة جديدة',planForm(p));
 const list=$('planPaymentMethods'),add=$('addPlanPaymentMethod');
 add.onclick=()=>list.insertAdjacentHTML('beforeend',paymentMethodEditorRow({},list.querySelectorAll('[data-payment-method-row]').length));
 list.onclick=e=>{const button=e.target.closest('[data-remove-payment-method]');if(!button)return;button.closest('[data-payment-method-row]')?.remove();list.querySelectorAll('[data-payment-method-row]').forEach((row,i)=>{row.querySelector('strong').textContent='وسيلة الدفع '+(i+1)})};
 $('f_trial').onchange=e=>{if(e.target.checked){list.innerHTML='';add.disabled=true}else{add.disabled=false;if(!list.children.length)add.click()}};
 if($('f_trial').checked){list.innerHTML='';add.disabled=true}
 $('planForm').addEventListener('submit',async e=>{e.preventDefault();await savePlan(p?.id||null)});
 $('cancelModal').onclick=closeModal;
}
async function savePlan(id){
 const isTrial=$('f_trial').checked;
 const paymentMethods=[...document.querySelectorAll('#planPaymentMethods [data-payment-method-row]')].map(row=>({
  id:crypto.randomUUID(),name:row.querySelector('[data-payment-name]').value.trim(),
  details:row.querySelector('[data-payment-details]').value.trim(),
  instructions:row.querySelector('[data-payment-instructions]').value.trim()
 })).filter(item=>item.name&&item.details);
 if(!isTrial&&!paymentMethods.length){toast('أضف طريقة دفع واحدة على الأقل مع بيانات التحويل');return}
 const paymentSummary=isTrial?'تجربة مجانية':paymentMethods.map(item=>item.name+' — '+item.details+(item.instructions?' — '+item.instructions:'')).join(' | ');
 const payload={name:$('f_name').value.trim(),price:Number($('f_price').value),duration_days:Number($('f_duration').value),payment_method:paymentSummary,payment_methods:isTrial?[]:paymentMethods,description:$('f_desc').value.trim(),is_active:$('f_active').value==='true',is_free_trial:isTrial};
 if(!payload.name||!payload.description||!Number.isInteger(payload.duration_days)||payload.duration_days<1||!Number.isFinite(payload.price)||payload.price<0){toast('أكمل اسم الخطة ووصفها والسعر والمدة بصورة صحيحة.');return}
 const r=id?await sb.from('subscription_plans').update(payload).eq('id',id):await sb.from('subscription_plans').insert(payload);
 if(r.error){toast(r.error.message||'تعذر حفظ الخطة');return}
 closeModal();toast('تم حفظ الخطة');await loadAll();window.dispatchEvent(new Event('dp:subscription-plans-updated'))
}
function subForm(s){
 const profile=state.profiles.find(p=>p.id===s.user_id);
 return `<form id="subForm"><div class="grid">
 <div class="field"><label>اسم الطبيب في سجل الاشتراك</label><input id="s_name" value="${esc(s.full_name||'')}"></div>
 <div class="field"><label for="s_role">الدور</label><select id="s_role" ${profile&&profile.id!==state.currentUserId?'':'disabled'}>${roleOptions(profile?.role||'user')}</select></div>
 <div class="field"><label for="s_account_type">نوع الحساب</label><select id="s_account_type">${accountTypeOptions(profile?.account_type||'pending')}</select></div>
 <div class="field"><label>الخطة</label><select id="s_plan">${state.plans.map(p=>`<option value="${p.id}" ${p.id===s.plan_id?'selected':''}>${esc(p.name)} — ${money(p.price)}</option>`).join('')}</select></div>
 <div class="field"><label>الحالة</label><select id="s_status"><option value="pending" ${s.status==='pending'?'selected':''}>قيد المراجعة</option><option value="paid" ${s.status==='paid'?'selected':''}>مفعّلة</option><option value="canceled" ${s.status==='canceled'?'selected':''}>ملغاة</option></select></div>
 <div class="field"><label>تاريخ الطلب</label><input value="${esc(dateTime(s.created_at))}" disabled></div>
 <div class="field full"><label>ملاحظات</label><textarea id="s_notes">${esc(s.notes||'')}</textarea></div>
 <div class="field full"><div style="font-size:11px;color:#718683;background:#f7faf9;border-radius:9px;padding:9px">عند تفعيل الاشتراك، يحسب النظام تلقائيًا تاريخ البداية والنهاية وفق مدة الخطة.</div></div>
 </div><div class="modal-foot"><button class="btn btn-primary" type="submit">حفظ التعديل</button><button class="btn btn-outline" type="button" id="cancelModal">إلغاء</button></div></form>`
}
function openSub(s){openModal('تعديل الاشتراك',subForm(s));$('subForm').addEventListener('submit',async e=>{e.preventDefault();await saveSub(s)});$('cancelModal').onclick=closeModal}
function openSubAssignment(profile){
 const availablePlans=state.plans;
 if(!availablePlans.length){toast('لا توجد خطط مسجلة في سجل الخطط.');return}
 const planOptions=availablePlans.map(plan=>{
  const flags=[plan.is_free_trial?'تجربة مجانية':'',plan.is_active?'':'غير متاحة'].filter(Boolean);
  const details=[money(plan.price),`${esc(plan.duration_days)} يوم`,...flags].join(' / ');
  return `<option value="${esc(plan.id)}">${esc(plan.name)} — ${details}</option>`;
 }).join('');
 openModal('إضافة اشتراك جديد للمستخدم',`<form id="subAssignmentForm"><div class="grid">
 <div class="field"><label for="new_sub_name">اسم الطبيب</label><input id="new_sub_name" value="${esc(profile.full_name||'')}" readonly></div>
 <div class="field"><label for="new_sub_role">الدور</label><select id="new_sub_role" ${profile.id===state.currentUserId?'disabled':''}>${roleOptions(profile.role||'user')}</select></div>
 <div class="field"><label for="new_sub_plan">الباقة (من سجل الخطط)</label><select id="new_sub_plan" required><option value="" selected disabled>اختر الباقة</option>${planOptions}</select></div>
 <div class="field"><label for="new_sub_status">حالة الاشتراك الجديد</label><select id="new_sub_status" required><option value="" selected disabled>اختر الحالة</option><option value="paid">تفعيل فوري</option><option value="pending">قيد المراجعة</option></select></div>
 <div class="field full"><label for="new_sub_notes">ملاحظات (اختياري)</label><textarea id="new_sub_notes" placeholder="سبب الإضافة أو تفاصيل الاتفاق..."></textarea></div>
 <div class="field full"><div style="font-size:11px;color:#718683;background:#f7faf9;border-radius:9px;padding:9px">هذه عملية إضافة اشتراك جديد وليست عرضًا لحالة المستخدم الحالية. عند اختيار «تفعيل فوري» يبدأ الاشتراك من اليوم وتُحسب نهايته تلقائيًا حسب مدة الباقة.</div></div>
 </div><div class="modal-foot"><button class="btn btn-primary" type="submit">إضافة الاشتراك</button><button class="btn btn-outline" type="button" id="cancelModal">إلغاء</button></div></form>`);
 $('cancelModal').onclick=closeModal;
 const planSelect=$('new_sub_plan'),statusSelect=$('new_sub_status');
 planSelect.addEventListener('change',()=>{
  const selectedPlan=availablePlans.find(item=>item.id===planSelect.value);
  const pendingOption=statusSelect.querySelector('option[value="pending"]');
  if(!pendingOption)return;
  pendingOption.disabled=selectedPlan?.is_free_trial===true;
  if(selectedPlan?.is_free_trial===true)statusSelect.value='paid';
  else if(statusSelect.value==='paid'&&pendingOption.disabled===false)statusSelect.value='';
 });
 $('subAssignmentForm').addEventListener('submit',async event=>{
  event.preventDefault();
  const form=$('subAssignmentForm');
  if(!form.reportValidity())return;
  const button=form.querySelector('[type="submit"]');
  const plan=availablePlans.find(item=>item.id===$('new_sub_plan').value);
  if(!plan){toast('الباقة المحددة غير موجودة في سجل الخطط.');return}
  const status=$('new_sub_status').value;
  if(!['paid','pending'].includes(status)){toast('اختر حالة الاشتراك الجديد.');return}
  if(plan.is_free_trial===true&&status!=='paid'){toast('التجربة المجانية تُفعّل فورًا ولا تُرسل للمراجعة.');return}
  if(!Number.isInteger(Number(plan.duration_days))||Number(plan.duration_days)<=0){toast('مدة الباقة المحددة غير صحيحة.');return}
  button.disabled=true;button.textContent='جاري إضافة الاشتراك...';
  try{
   const result=await sb.from('subscriptions').insert({
    user_id:profile.id,full_name:profile.full_name||null,plan_id:plan.id,status,
    notes:$('new_sub_notes').value.trim()||null,is_free_trial:plan.is_free_trial===true,
    duration_days_snapshot:plan.duration_days
   }).select('id').single();
   if(result.error)throw result.error;
   const selectedRole=profile.id===state.currentUserId?profile.role:$('new_sub_role').value;
   if(selectedRole!==profile.role){
    const roleResult=await sb.rpc('admin_set_profile_role',{target_user_id:profile.id,new_role:selectedRole});
    if(roleResult.error){closeModal();toast('تمت إضافة الاشتراك، لكن تعذر تحديث الدور: '+(roleResult.error.message||'خطأ غير معروف'));await loadAll();return}
    profile.role=selectedRole;
   }
   closeModal();toast('تمت إضافة الاشتراك للمستخدم بنجاح.');await loadAll();
  }catch(error){console.error('Admin subscription assignment failed:',error);toast(error?.message||'تعذرت إضافة الاشتراك.')}
  finally{if(button.isConnected){button.disabled=false;button.textContent='إضافة الاشتراك'}}
 });
}
async function saveSub(s){
 const selectedPlan=state.plans.find(p=>p.id===$('s_plan').value);
 const profile=state.profiles.find(p=>p.id===s.user_id);
 if(!profile){toast('تعذر تحديد حساب المستخدم المرتبط بالاشتراك.');return}
 const newRole=$('s_role').value;
 const newAccountType=$('s_account_type').value;
 if(!['user','admin'].includes(newRole)){toast('الدور المحدد غير صالح.');return}
 if(!['patient','professional','pending'].includes(newAccountType)){toast('نوع الحساب المحدد غير صالح.');return}
 if(!selectedPlan){toast('الخطة المحددة غير موجودة');return}
 const payload={
  full_name:$('s_name').value.trim()||null,
  plan_id:selectedPlan.id,
  status:$('s_status').value,
  notes:$('s_notes').value.trim()||null
 };
 // If the admin changes the plan, explicitly refresh the entitlement snapshot
 // so the existing paid/pending subscription receives the selected plan's terms.
 if(selectedPlan.id!==s.plan_id){
  payload.duration_days_snapshot=selectedPlan.duration_days;
 }
 const r=await sb.from('subscriptions').update(payload).eq('id',s.id);
 if(r.error){toast(r.error.message||'تعذر تعديل الاشتراك');return}
 if(newRole!==profile.role){
  const roleResult=await sb.rpc('admin_set_profile_role',{target_user_id:s.user_id,new_role:newRole});
  if(roleResult.error){toast('تم حفظ الاشتراك، لكن تعذر تغيير الدور: '+(roleResult.error.message||'خطأ غير معروف'));await loadAll();return}
  profile.role=newRole;
 }
 if(newAccountType!==profile.account_type){
  const accountTypeResult=await sb.rpc('admin_set_profile_account_type',{target_user_id:s.user_id,new_account_type:newAccountType});
  if(accountTypeResult.error){toast('تم حفظ الاشتراك، لكن تعذر تغيير نوع الحساب: '+(accountTypeResult.error.message||'خطأ غير معروف'));await loadAll();return}
  profile.account_type=newAccountType;
 }
 closeModal();toast('تم حفظ الاشتراك والدور ونوع الحساب بنجاح');await loadAll()
}
function openRoleEditor(profile){
 openModal('تعديل دور المستخدم',`<form id="roleForm"><div class="field"><label for="roleOnlySelect">الدور</label><select id="roleOnlySelect">${roleOptions(profile.role)}</select></div><div class="modal-foot"><button class="btn btn-primary" type="submit">حفظ الدور</button><button class="btn btn-outline" type="button" id="cancelModal">إلغاء</button></div></form>`);
 $('cancelModal').onclick=closeModal;
 $('roleForm').addEventListener('submit',async event=>{
  event.preventDefault();const newRole=$('roleOnlySelect').value;
  if(newRole===profile.role){closeModal();return}
  const confirmed=await window.DPConfirm?.ask({title:"تأكيد تغيير الدور",message:`هل تريد تغيير دور ${profile.full_name||profile.email||"المستخدم"} إلى ${roleLabel(newRole)}؟`,confirmText:"تأكيد"});if(!confirmed)return;
  const button=$('roleForm').querySelector('[type="submit"]');button.disabled=true;
  const result=await sb.rpc('admin_set_profile_role',{target_user_id:profile.id,new_role:newRole});
  if(result.error){button.disabled=false;toast(result.error.message||'تعذر تغيير الدور.');return}
  profile.role=newRole;closeModal();toast('تم تغيير دور المستخدم بنجاح.');await loadAll();
 });
}
function deleteSubscription(s){
 askConfirm('حذف الاشتراك','هل أنت متأكد من حذف اشتراك <b>'+esc(s.full_name||'هذا الطبيب')+'</b>؟<br>سيتم حذف سجل الاشتراك نهائيًا، دون حذف حساب المستخدم أو مرضاه.',async()=>{
  const r=await sb.from('subscriptions').delete().eq('id',s.id);
  if(r.error){toast(r.error.message||'تعذر حذف الاشتراك');return}
  if(s.payment_proof_path){
   const proofResult=await sb.storage.from('subscription-proofs').remove([s.payment_proof_path]);
   if(proofResult.error){toast('تم حذف الاشتراك، لكن تعذر حذف ملف إثبات الدفع.');await loadAll();return}
  }
  toast('تم حذف الاشتراك');await loadAll()
 })
}
async function deletePlan(p){
 const {count,error}=await sb.from('subscriptions').select('id',{count:'exact',head:true}).eq('plan_id',p.id);
 if(error){toast(error.message||'تعذر التحقق من ارتباط الخطة بالاشتراكات.');return}
 if(count>0){toast('لا يمكن حذف خطة مرتبطة باشتراكات. عطّلها بدلًا من حذفها.');return}
 askConfirm('حذف الخطة','هل أنت متأكد من حذف خطة <b>'+esc(p.name)+'</b>؟<br>لن يمكن التراجع عن هذه العملية.',async()=>{
  const r=await sb.from('subscription_plans').delete().eq('id',p.id);if(r.error){toast(r.error.message||'تعذر حذف الخطة');return}toast('تم حذف الخطة');await loadAll()
 })
}
async function proof(id){
 const s=state.subs.find(x=>x.id===id);if(!s?.payment_proof_path)return;
 $('proofBody').innerHTML='جاري تحميل إثبات الدفع...';$('proofBg').style.display='flex';
 const r=await sb.storage.from('subscription-proofs').createSignedUrl(s.payment_proof_path,300);
 if(r.error||!r.data?.signedUrl){$('proofBody').innerHTML='<div class="state">تعذر عرض إثبات الدفع.</div>';return}
 $('proofBody').innerHTML='<img src="'+esc(r.data.signedUrl)+'" style="max-width:100%;max-height:70vh;display:block;margin:auto;border-radius:12px" alt="إثبات الدفع">'
}

const ANNOUNCEMENT_TYPES={
 update:{label:'تحديث جديد',icon:'fa-wand-magic-sparkles',className:'update'},
 announcement:{label:'إعلان مهم',icon:'fa-bullhorn',className:'announcement'},
 tip:{label:'نصيحة واستخدام',icon:'fa-lightbulb',className:'tip'},
 alert:{label:'تنبيه',icon:'fa-triangle-exclamation',className:'alert'}
};
function announcementDate(value){
 if(!value)return 'بدون تاريخ انتهاء';
 const d=new Date(value);
 return Number.isNaN(d.getTime())?'—':d.toLocaleDateString('ar-EG',{year:'numeric',month:'short',day:'numeric'});
}
async function loadAnnouncements(){
 const host=$('announcementList'),box=$('announcementState');
 if(!host||!box)return;
 box.style.display='block';box.textContent='جاري تحميل الإعلانات...';host.style.display='none';
 const {data,error}=await sb.from('announcements').select('id,title,content,type,audience,is_active,priority,starts_at,expires_at,created_at,updated_at').order('priority',{ascending:false}).order('starts_at',{ascending:false}).order('created_at',{ascending:false});
 if(error){box.textContent='تعذر تحميل الإعلانات. تحقق من الاتصال والصلاحيات ثم أعد المحاولة.';console.error('Announcements load failed:',error);return}
 state.announcements=data||[];
 $('announcementCount').textContent=state.announcements.length;
 $('announcementActiveCount').textContent=state.announcements.filter(a=>a.is_active).length;
 renderAnnouncements();
}
function renderAnnouncements(){
 const host=$('announcementList'),box=$('announcementState');
 if(!host||!box)return;
 if(!state.announcements.length){host.replaceChildren();host.style.display='none';box.style.display='block';box.textContent='لا توجد إعلانات حتى الآن. أضف أول إعلان من الزر أعلاه.';return}
 box.style.display='none';host.style.display='grid';
 host.innerHTML=state.announcements.map(a=>{
  const type=ANNOUNCEMENT_TYPES[a.type]||ANNOUNCEMENT_TYPES.update;
  return `<article class="announcement-admin-item ${type.className}">
   <div class="announcement-admin-top"><span class="announcement-admin-type"><i class="fa-solid ${type.icon}"></i> ${type.label}</span><span class="badge ${a.is_active?'paid':'off'}">${a.is_active?'منشور':'مسودة / متوقف'}</span></div>
   <h3>${esc(a.title)}</h3><p>${esc(a.content).replace(/\n/g,'<br>')}</p>
   <div class="announcement-admin-meta"><span><i class="fa-regular fa-calendar"></i> ${announcementDate(a.created_at)}</span><span>${a.expires_at?'ينتهي: '+announcementDate(a.expires_at):'دون تاريخ انتهاء'}</span><span>الظهور: ${a.audience==='patient'?'المريض':a.audience==='professional'?'المختص':'المساحتان'}</span><span>الأولوية: ${Number(a.priority)||0}</span></div>
   <div class="announcement-admin-actions"><button class="btn btn-outline" type="button" data-announcement-edit="${a.id}"><i class="fa-solid fa-pen"></i> تعديل</button><button class="btn btn-outline" type="button" data-announcement-toggle="${a.id}">${a.is_active?'إيقاف النشر':'نشر الآن'}</button><button class="btn btn-danger" type="button" data-announcement-delete="${a.id}"><i class="fa-solid fa-trash"></i> حذف</button></div>
  </article>`;
 }).join('');
}
function openAnnouncementForm(item=null){
 const a=item||{},type=a.type||'update',priority=Number.isInteger(a.priority)?Math.min(100,Math.max(0,a.priority)):0;
 const expiry=a.expires_at?new Date(a.expires_at).toISOString().slice(0,10):'';
 openModal(item?'تعديل الإعلان':'إضافة إعلان جديد',`
  <form id="announcementForm" class="announcement-form">
   <div class="field full"><label for="announcementTitle">عنوان الإعلان</label><input id="announcementTitle" maxlength="140" required value="${esc(a.title||'')}" placeholder="مثال: تحديث جديد في مكتبة الأغذية"></div>
   <div class="field full"><label for="announcementContent">نص الإعلان</label><textarea id="announcementContent" maxlength="5000" required rows="5" placeholder="اكتب تفاصيل الإعلان هنا...">${esc(a.content||'')}</textarea></div>
   <div class="field"><label for="announcementAudience">مكان ظهور الإعلان</label><select id="announcementAudience"><option value="both" ${(a.audience||'both')==='both'?'selected':''}>مساحة المريض والمختص</option><option value="patient" ${a.audience==='patient'?'selected':''}>مساحة المريض فقط</option><option value="professional" ${a.audience==='professional'?'selected':''}>مساحة المختص فقط</option></select></div>
   <div class="field"><label for="announcementType">نوع الإعلان</label><select id="announcementType"><option value="update" ${type==='update'?'selected':''}>تحديث جديد</option><option value="announcement" ${type==='announcement'?'selected':''}>إعلان مهم</option><option value="tip" ${type==='tip'?'selected':''}>نصيحة واستخدام</option><option value="alert" ${type==='alert'?'selected':''}>تنبيه</option></select></div>
   <div class="field"><label for="announcementPriority">الأولوية (0–100، الأعلى يظهر أولًا)</label><input id="announcementPriority" type="number" min="0" max="100" step="1" required value="${priority}"></div>
   <div class="field"><label for="announcementExpiry">تاريخ انتهاء الإعلان (اختياري)</label><input id="announcementExpiry" type="date" value="${expiry}"></div>
   <div class="announcement-form-options"><label class="check"><input id="announcementActive" type="checkbox" ${item?(a.is_active?'checked':''):'checked'}> نشر الإعلان</label></div>
   <div class="modal-foot"><button class="btn btn-primary" type="submit"><i class="fa-solid fa-paper-plane"></i> ${item?'حفظ التعديلات':'نشر الإعلان'}</button><button class="btn btn-outline" type="button" id="announcementCancel">إلغاء</button></div>
  </form>`);
 $('announcementCancel').onclick=closeModal;
 $('announcementForm').onsubmit=event=>saveAnnouncement(event,item?.id||null);
}
async function saveAnnouncement(event,id){
 event.preventDefault();
 if(announcementSaving)return;
 const form=$('announcementForm');
 if(!form.reportValidity())return;
 const title=$('announcementTitle').value.trim(),content=$('announcementContent').value.trim();
 if(title.length<3||!content){toast('أدخل عنوانًا واضحًا ونص الإعلان.');return}
 const priority=Number($('announcementPriority').value);
 if(!Number.isInteger(priority)||priority<0||priority>100){toast('الأولوية يجب أن تكون رقمًا صحيحًا من 0 إلى 100.');$('announcementPriority').focus();return}
 const expiryValue=$('announcementExpiry').value;
 const expiresAt=expiryValue?new Date(expiryValue+'T23:59:59').toISOString():null;
 if(expiresAt&&new Date(expiresAt)<=new Date()){toast('تاريخ الانتهاء يجب أن يكون في المستقبل.');return}
 announcementSaving=true;
 const isActive=$('announcementActive').checked;
 const sendNotification=false;
 const button=form.querySelector('button[type="submit"]');
 const original=button.innerHTML;button.disabled=true;button.textContent='جاري الحفظ...';
 try{
  const {data,error}=await sb.rpc('admin_publish_announcement',{
   p_announcement_id:id||null,p_title:title,p_content:content,
   p_type:$('announcementType').value,p_audience:$('announcementAudience').value,
   p_is_active:isActive,p_priority:priority,p_expires_at:expiresAt,
   p_send_notification:sendNotification
  });
  if(error)throw error;
  if(!data?.success)throw new Error('لم يؤكد النظام حفظ الإعلان.');
  closeModal();
  toast(id?'تم تحديث الإعلان بنجاح.':'تم حفظ الإعلان بنجاح.');
  await loadAnnouncements();
 }catch(error){console.error('Announcement save failed:',error);toast(error?.message||'تعذر حفظ الإعلان.')}
 finally{announcementSaving=false;if(button.isConnected){button.disabled=false;button.innerHTML=original}}
}
async function persistAnnouncementState(item,isActive,sendNotification){
 const {data,error}=await sb.rpc('admin_publish_announcement',{
  p_announcement_id:item.id,p_title:item.title,p_content:item.content,
  p_type:item.type,p_audience:item.audience,p_is_active:isActive,
  p_priority:item.priority,p_expires_at:item.expires_at||null,
  p_send_notification:sendNotification
 });
 if(error)throw error;
 if(!data?.success)throw new Error('لم يؤكد النظام تحديث الإعلان.');
 return data;
}
async function toggleAnnouncement(id){
 if(announcementSaving)return;
 const item=state.announcements.find(a=>a.id===id);if(!item)return;
 announcementSaving=true;
 const activating=!item.is_active;
 try{
  const result=await persistAnnouncementState(item,activating,false);
  toast(activating?'تم نشر الإعلان.':'تم إيقاف نشر الإعلان.');
  await loadAnnouncements();
 }catch(error){console.error('Announcement status update failed:',error);toast(error?.message||'تعذر تحديث حالة الإعلان.')}
 finally{announcementSaving=false}
}
function deleteAnnouncement(id){
 const item=state.announcements.find(a=>a.id===id);if(!item)return;
 askConfirm('حذف الإعلان','هل تريد حذف الإعلان <b>'+esc(item.title)+'</b> نهائيًا؟',async()=>{
  const {error}=await sb.from('announcements').delete().eq('id',id);
  if(error){toast(error.message||'تعذر حذف الإعلان.');return}
  toast('تم حذف الإعلان.');await loadAnnouncements();
 });
}

async function loadPrivacyPolicy(){
 const box=$('privacyPolicyState'),editor=$('privacyPolicyEditor');
 if(!box||!editor)return;
 box.style.display='block';box.textContent='جاري تحميل سياسة الخصوصية...';editor.style.display='none';
 const {data,error}=await sb.from('privacy_policy').select('id,content,updated_at').eq('id',1).maybeSingle();
 if(error){box.textContent='تعذر تحميل سياسة الخصوصية. تحقق من الاتصال والصلاحيات ثم أعد المحاولة.';console.error('Privacy policy load failed:',error);return}
 if(!data){box.textContent='لم يتم العثور على سجل سياسة الخصوصية في قاعدة البيانات.';return}
 state.privacyPolicy=data;
 $('privacyPolicyContent').value=data.content||'';
 $('privacyPolicyDate').value=data.updated_at||'';
 box.style.display='none';editor.style.display='block';
}
function isValidDateOnly(value){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const [year,month,day]=value.split('-').map(Number);
 if(year<1000||month<1||month>12||day<1)return false;
 const date=new Date(Date.UTC(year,month-1,day));
 return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day;
}
async function savePrivacyPolicy(){
 const content=$('privacyPolicyContent')?.value??'';
 const dateInput=$('privacyPolicyDate');
 const updatedAt=dateInput?.value||'';
 dateInput?.setCustomValidity('');
 if(!updatedAt){toast('حدد تاريخ آخر تحديث.');$('privacyPolicyDate')?.focus();return}
 if(!isValidDateOnly(updatedAt)){dateInput?.setCustomValidity('اختر تاريخًا صحيحًا.');dateInput?.reportValidity();toast('تاريخ آخر تحديث غير صالح.');return}
 const button=$('savePrivacyPolicyBtn');
 const original=button.innerHTML;button.disabled=true;button.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i> جاري الحفظ...';
 try{
  const {data,error}=await sb.from('privacy_policy').update({content,updated_at:updatedAt}).eq('id',1).select('id,content,updated_at').single();
  if(error)throw error;
  state.privacyPolicy=data;
  toast('تم حفظ سياسة الخصوصية وتحديثها بنجاح.');
 }catch(error){
  console.error('Privacy policy save failed:',error);
  toast(error?.message||'تعذر حفظ سياسة الخصوصية.');
 }finally{
  button.disabled=false;button.innerHTML=original;
 }
}


function renderProfessionalReviewPager(){
 const host=$('professionalReviewPager'),page=state.professionalReviewPage,total=state.professionalReviewTotal;
 host.replaceChildren();
 const pages=Math.max(1,Math.ceil(total/PAGE_SIZE));
 const info=document.createElement('span');info.textContent='صفحة '+(page+1)+' من '+pages+' — '+total+' ملف';
 const prev=document.createElement('button');prev.type='button';prev.className='btn btn-outline';prev.textContent='السابق';prev.disabled=page===0;prev.onclick=()=>loadProfessionalReviewPage(page-1);
 const next=document.createElement('button');next.type='button';next.className='btn btn-outline';next.textContent='عرض 20 التالية';next.disabled=(page+1)*PAGE_SIZE>=total;next.onclick=()=>loadProfessionalReviewPage(page+1);
 host.append(prev,info,next);
}
function renderProfessionalReviewCounts(counts){
 $('professionalReviewPendingCount').textContent=counts.pending_review||0;
 $('professionalReviewPendingStat').textContent=counts.pending_review||0;
 $('professionalReviewPublishedStat').textContent=counts.published||0;
 $('professionalReviewSuspendedStat').textContent=counts.suspended||0;
}
async function loadProfessionalReviewPage(page=0){
 state.professionalReviewPage=Math.max(0,page);
 const status=$('professionalReviewState'),list=$('professionalReviewList');
 status.style.display='block';status.textContent='جاري تحميل الملفات المهنية...';list.replaceChildren();
 try{
  const from=state.professionalReviewPage*PAGE_SIZE;
  const {data,error}=await sb.rpc('admin_professional_directory_review',{
   p_status:state.professionalReviewFilter,
   p_search:state.professionalReviewSearch.trim(),
   p_limit:PAGE_SIZE,
   p_offset:from
  });
  if(error)throw error;
  const payload=data||{},counts=payload.counts||{};
  renderProfessionalReviewCounts(counts);
  state.professionalReviewTotal=Number(payload.total)||0;
  const profiles=Array.isArray(payload.profiles)?payload.profiles:[];
  const ids=profiles.map(profile=>profile.user_id);
  const accountResult=ids.length?await sb.from('profiles').select('id,full_name,email,phone').in('id',ids):{data:[],error:null};
  if(accountResult.error)throw accountResult.error;
  state.professionalReviewProfiles=profiles;
  const accounts=new Map((accountResult.data||[]).map(account=>[account.id,account]));
  if(!profiles.length){
   const term=state.professionalReviewSearch.trim();
   status.textContent=term?'لا توجد ملفات تطابق البحث.':state.professionalReviewFilter==='pending_review'?'لا توجد ملفات تنتظر الاعتماد حاليًا.':'لا توجد ملفات في هذا القسم.';
   renderProfessionalReviewPager();return;
  }
  list.innerHTML=profiles.map(profile=>{
   const account=accounts.get(profile.user_id)||{},pending=profile.listing_status==='pending_review',published=profile.listing_status==='published',label=pending?'قيد المراجعة':published?'منشور ومعتمد':'موقوف';
   const modes=(profile.service_modes||[]).map(mode=>({online:'أونلاين',in_person:'حضوري',online_and_in_person:'أونلاين وحضوري'}[mode]||mode)).join('، ')||'—',specialties=(profile.specialties||[]).join('، ')||'—';
   const photo=profile.photo_url?'<img class="professional-review-photo" src="'+esc(profile.photo_url)+'" alt="الصورة الشخصية" loading="lazy" referrerpolicy="no-referrer">':'<div class="professional-review-avatar"><i class="fa-solid fa-user-doctor"></i></div>';
   const actions=pending?'<button class="btn btn-primary" type="button" data-professional-decision="published" data-user="'+esc(profile.user_id)+'">اعتماد ونشر</button><button class="btn btn-danger" type="button" data-professional-decision="rejected" data-user="'+esc(profile.user_id)+'">رفض وإعادة للتعديل</button>':published?'<button class="btn btn-warning" type="button" data-professional-decision="suspended" data-user="'+esc(profile.user_id)+'">إيقاف النشر</button>':'<button class="btn btn-primary" type="button" data-professional-decision="published" data-user="'+esc(profile.user_id)+'">إعادة التفعيل والنشر</button>';
   return '<article class="professional-review-card"><div class="professional-review-card-head">'+photo+'<div class="professional-review-identity"><h3>'+esc(profile.display_name)+'</h3><strong>'+esc(profile.professional_title)+'</strong><span>'+esc(account.email||'')+'</span><span class="professional-review-status '+(pending?'pending':published?'published':'suspended')+'">'+label+'</span></div></div><div class="professional-review-details"><div><small>التخصصات</small><p>'+esc(specialties)+'</p></div><div><small>الموقع</small><p>'+esc([profile.city,profile.governorate].filter(Boolean).join('، ')||'—')+'</p></div><div><small>سنوات الخبرة</small><p>'+esc(profile.experience_years??'—')+'</p></div><div><small>طرق تقديم الخدمة</small><p>'+esc(modes)+'</p></div><div class="full"><small>النبذة المهنية</small><p>'+esc(profile.bio||'—')+'</p></div>'+(profile.moderation_note?'<div class="full"><small>ملاحظة الإدارة السابقة</small><p>'+esc(profile.moderation_note)+'</p></div>':'')+'</div><div class="professional-review-card-foot"><span>تاريخ الإرسال: '+esc(dateTime(profile.submitted_at))+'</span><div class="professional-review-actions">'+actions+'</div></div></article>';
  }).join('');
  status.style.display='none';renderProfessionalReviewPager();
 }catch(error){
  console.error('Professional directory review load failed:',error);
  status.textContent='تعذر تحميل الملفات المهنية: '+(error.message||'خطأ غير معروف');
  renderProfessionalReviewPager();
 }
}
async function moderateProfessionalProfile(button){
 const userId=button.dataset.user,decision=button.dataset.professionalDecision,profile=state.professionalReviewProfiles.find(item=>item.user_id===userId);if(!profile)return;
 const applyDecision=async()=>{
  button.disabled=true;
  const {error}=await sb.rpc('moderate_professional_directory_profile',{p_user_id:userId,p_decision:decision,p_note:note});
  if(error){toast(error.message||'تعذر تحديث حالة الملف.');button.disabled=false;return}
  toast(decision==='published'?(profile.listing_status==='suspended'?'تمت إعادة تفعيل الملف ونشره.':'تم اعتماد الملف ونشره.'):decision==='rejected'?'تم رفض الملف وإعادته للمختص للتعديل.':'تم إيقاف نشر الملف.');
  await loadProfessionalReviewPage(state.professionalReviewPage);
 };
 let note='';
 if(decision==='published'){
  const isReactivation=profile.listing_status==='suspended';
  askConfirm(isReactivation?'إعادة تفعيل الملف المهني':'اعتماد ونشر الملف','هل تريد '+(isReactivation?'إعادة تفعيل ونشر':'اعتماد ونشر')+' الملف المهني لـ '+esc(profile.display_name)+'؟ سيعود الملف للظهور في الدليل إذا كان الاشتراك مستوفيًا للشروط.',applyDecision);
  return;
 }
 if(!window.DPConfirm?.askText){toast('نافذة الإدخال المركزية غير متاحة.');return}
 const entered=await window.DPConfirm.askText({
  title:decision==='rejected'?'سبب رفض الملف':'سبب إيقاف النشر',
  message:decision==='rejected'?'اكتب سبب الرفض والملاحظات التي يحتاج المختص لتعديلها:':'اكتب سبب إيقاف النشر:',
  placeholder:decision==='rejected'?'وضح التعديلات المطلوبة من المختص...':'اكتب سبب الإيقاف...',
  confirmText:decision==='rejected'?'تأكيد الرفض':'تأكيد الإيقاف',
  variant:'danger'
 });
 if(entered===null)return;
 note=entered.trim();
 if(!note){toast('يجب كتابة سبب الإجراء.');return}
 await applyDecision();
}

function switchCommunicationView(view){
 if(!['compose','management'].includes(view))return;
 const compose=view==='compose';
 $('communicationViewCompose').hidden=!compose;
 $('communicationViewManagement').hidden=compose;
 $('communicationViewComposeTab').classList.toggle('is-active',compose);
 $('communicationViewManagementTab').classList.toggle('is-active',!compose);
 $('communicationViewComposeTab').setAttribute('aria-selected',String(compose));
 $('communicationViewManagementTab').setAttribute('aria-selected',String(!compose));
 if(!compose){
  window.DPAdminCommunication?.loadHistory?.().catch(error=>{const state=$('communicationHistoryState');if(state)state.textContent='تعذر تحميل سجل التواصل.';console.error('Communication history load failed:',error)});
  loadAnnouncements();
 }
}
function switchTab(tab){
  state.activeTab=tab;document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
  ['requests','plans','doctors','professional-review','communication','jobs','books','coupons','privacy','contact'].forEach(x=>{$('tab-'+x).style.display=x===tab?'block':'none'});
  if(tab==='requests')loadRequestsPage();
  if(tab==='doctors')loadDoctorsPage();
  if(tab==='professional-review')loadProfessionalReviewPage(0);
  if(tab==='communication')window.DPAdminCommunication?.load?.();
  if(tab==='coupons')window.DPAdminRewards?.load?.();
  if(tab==='coupons'){
    document.querySelectorAll('[data-promotion-panel]').forEach(panel=>panel.hidden=panel.dataset.promotionPanel!=='coupons');
    document.querySelectorAll('[data-promotion-view]').forEach(button=>{const active=button.dataset.promotionView==='coupons';button.classList.toggle('is-active',active);button.setAttribute('aria-pressed',String(active));});
    window.DPAdminBooks?.load?.();
  }
  if(tab==='privacy')loadPrivacyPolicy();
  if(tab==='contact')window.DietPlannerAdminContact?.load?.();
}

document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>switchTab(b.dataset.tab));
document.querySelectorAll('[data-promotion-view]').forEach(button=>button.addEventListener('click',()=>{
  const view=button.dataset.promotionView;
  document.querySelectorAll('[data-promotion-view]').forEach(item=>{const active=item===button;item.classList.toggle('is-active',active);item.setAttribute('aria-pressed',String(active));});
  document.querySelectorAll('[data-promotion-panel]').forEach(panel=>panel.hidden=panel.dataset.promotionPanel!==view);
  if(view==='rewards')window.DPAdminRewards?.load?.();
  if(view==='coupons')window.DPAdminBooks?.load?.();
}));
$('newPlanBtn').onclick=()=>openPlan(null);
 $('refreshBtn').onclick=()=>loadRequestsPage(0);
 $('refreshDoctorsBtn').onclick=()=>loadDoctorsPage(0);
 $('professionalReviewRefresh').onclick=()=>loadProfessionalReviewPage(0);
 $('professionalReviewSearch').oninput=()=>{clearTimeout(professionalReviewSearchTimer);professionalReviewSearchTimer=setTimeout(()=>{state.professionalReviewSearch=$('professionalReviewSearch').value.trim();loadProfessionalReviewPage(0)},300)};
 document.querySelectorAll('[data-professional-review-filter]').forEach(button=>button.onclick=()=>{state.professionalReviewFilter=button.dataset.professionalReviewFilter;document.querySelectorAll('[data-professional-review-filter]').forEach(item=>{const active=item===button;item.classList.toggle('selected',active);item.setAttribute('aria-pressed',String(active))});loadProfessionalReviewPage(0)});
 $('professionalReviewList').onclick=event=>{const button=event.target.closest('[data-professional-decision]');if(button)moderateProfessionalProfile(button)};
 if(location.hash==='#professional-review')switchTab('professional-review');
 $('doctorSearch').oninput=()=>{clearTimeout(doctorSearchTimer);doctorSearchTimer=setTimeout(()=>{state.doctorSearch=$('doctorSearch').value.trim();state.doctorPage=0;loadDoctorsPage(0)},300)};
$('refreshPrivacyPolicyBtn').onclick=()=>loadPrivacyPolicy();$('savePrivacyPolicyBtn').onclick=savePrivacyPolicy;
$('communicationViewComposeTab').onclick=()=>switchCommunicationView('compose');$('communicationViewManagementTab').onclick=()=>switchCommunicationView('management');
$('newAnnouncementBtn').onclick=()=>{switchCommunicationView('compose');window.DPAdminCommunication?.openAnnouncementComposer();};$('refreshAnnouncementsBtn').onclick=()=>loadAnnouncements();
$('announcementList').onclick=e=>{
 const edit=e.target.closest('[data-announcement-edit]'),toggle=e.target.closest('[data-announcement-toggle]'),del=e.target.closest('[data-announcement-delete]');
 if(edit){const item=state.announcements.find(a=>a.id===edit.dataset.announcementEdit);if(item)openAnnouncementForm(item)}
 else if(toggle)toggleAnnouncement(toggle.dataset.announcementToggle);
 else if(del)deleteAnnouncement(del.dataset.announcementDelete);
};
 $('requestSearch').oninput=e=>{clearTimeout(requestSearchTimer);requestSearchTimer=setTimeout(()=>{state.requestSearch=e.target.value.trim();state.requestPage=0;loadRequestsPage(0)},300)};
 document.querySelectorAll('[data-request-filter]').forEach(b=>b.onclick=()=>{state.requestStatus=b.dataset.requestFilter;state.requestPage=0;loadRequestsPage(0)});
$('modalClose').onclick=closeModal;$('modalBg').onclick=e=>{if(e.target===e.currentTarget)closeModal()};
$('proofClose').onclick=()=>{$('proofBg').style.display='none'};$('proofBg').onclick=e=>{if(e.target===e.currentTarget)$('proofBg').style.display='none'};

$('requestsBody').onclick=e=>{
 const proofBtn=e.target.closest('[data-proof]'),edit=e.target.closest('[data-edit-sub]'),del=e.target.closest('[data-del-sub]');
 if(proofBtn)proof(proofBtn.dataset.proof);else if(edit){const s=state.subs.find(x=>x.id===edit.dataset.editSub);if(s)openSub(s)}else if(del){const s=state.subs.find(x=>x.id===del.dataset.delSub);if(s)deleteSubscription(s)}
};
$('plansBody').onclick=e=>{
 const edit=e.target.closest('[data-edit-plan]'),del=e.target.closest('[data-del-plan]');
 if(edit){const p=state.plans.find(x=>x.id===edit.dataset.editPlan);if(p)openPlan(p)}else if(del){const p=state.plans.find(x=>x.id===del.dataset.delPlan);if(p)deletePlan(p)}
};
$('doctorsBody').onclick=e=>{
 const edit=e.target.closest('[data-edit-sub]'),del=e.target.closest('[data-del-sub]'),add=e.target.closest('[data-add-sub]');
 if(edit){const s=state.subs.find(x=>x.id===edit.dataset.editSub);if(s)openSub(s)}
 else if(del){const s=state.subs.find(x=>x.id===del.dataset.delSub);if(s)deleteSubscription(s)}
 else if(add){const profile=state.profiles.find(x=>x.id===add.dataset.addSub);if(profile)openSubAssignment(profile)}
};

async function initializeAdminPage(){
 try{
  if(await requireAdmin())await loadAll();
 }catch(error){
  console.error('Admin page initialization failed:',error);
  showAdminGate('تعذر تحميل لوحة الإدارة: '+(error?.message||'حدث خطأ غير متوقع')+' — يمكنك إعادة المحاولة.',true);
 }
}
$('adminGateRetry').onclick=initializeAdminPage;
initializeAdminPage();
})();
