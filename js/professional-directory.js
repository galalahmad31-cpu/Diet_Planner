(()=> {
"use strict";
const db=window.DietPlannerAccess?.supabaseClient;
const $=id=>document.getElementById(id);
const PAGE_SIZE=20;
const state={profiles:[],offers:new Map(),offset:0,loading:false,user:null,accountType:null,isAdmin:false,requests:new Map(),selectedProfileId:null};
const modeLabels={online:"متابعة أونلاين",in_person:"متابعة حضورية",phone:"متابعة هاتفية"};
const esc=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const arr=value=>Array.isArray(value)?value:[];
const canUsePatientActions=()=>!state.user||(state.accountType==="patient"&&!state.isAdmin);
const field=(label,value,icon)=>'<div class="directory-detail-field"><span><i class="fa-solid '+icon+'" aria-hidden="true"></i>'+label+'</span><strong>'+esc(value||"غير محدد")+'</strong></div>';
function specialtyField(profile){
 const chips=arr(profile.specialties).map(s=>'<span class="directory-chip">'+esc(s)+'</span>').join("");
 return '<div class="directory-detail-field directory-specialty-field"><span><i class="fa-solid fa-stethoscope" aria-hidden="true"></i>التخصصات</span><div class="directory-chips">'+(chips||'<span class="directory-muted">غير محددة</span>')+'</div></div>';
}
function renderOffers(profileId,compact=false){
 const offers=state.offers.get(profileId)||[];
 if(!offers.length)return '<p class="directory-offers-empty">لم يحدد المختص أسعار الخدمات بعد.</p>';
 return '<div class="directory-offers-list">'+offers.map(o=>'<article class="directory-offer"><div class="directory-offer-copy"><strong>'+esc(o.service_name)+'</strong><span>'+esc(o.duration_label||"للمتابعة")+'</span>'+(o.description?'<p>'+esc(o.description)+'</p>':"")+'</div><div class="directory-offer-price">'+(o.original_price?'<del>'+esc(o.original_price)+'</del>':"")+'<strong>'+esc(o.price)+'</strong></div></article>').join("")+'</div>';
}
function filteredProfiles(){
 const q=$("directorySearch").value.trim().toLocaleLowerCase(),gov=$("directoryGovernorate").value,mode=$("directoryMode").value;
 return state.profiles.filter(p=>{
  const haystack=[p.display_name,p.professional_title,p.bio,p.city,p.governorate,...arr(p.specialties)].filter(Boolean).join(" ").toLocaleLowerCase();
  return (!q||haystack.includes(q))&&(!gov||p.governorate===gov)&&(!mode||arr(p.service_modes).includes(mode));
 });
}
function renderProfiles(){
 const list=filteredProfiles();
 $("directoryCards").innerHTML=list.map(p=>{
  const modes=arr(p.service_modes).map(m=>modeLabels[m]||m);
  return '<article class="directory-card"><div class="directory-card-heading"><div><h2>'+esc(p.display_name||"مختص تغذية")+'</h2><p class="directory-professional-title">'+esc(p.professional_title||"")+'</p></div><span class="directory-verified"><i class="fa-solid fa-circle-check"></i> معتمد</span></div><div class="directory-card-facts">'
   +field("الموقع",[p.city,p.governorate].filter(Boolean).join("، "),"fa-location-dot")
   +field("سنوات الخبرة",p.experience_years==null?"غير محددة":p.experience_years+" سنة","fa-briefcase")
   +field("طرق المتابعة",modes.join("، "),"fa-video")
   +specialtyField(p)+'</div><p class="directory-card-bio">'+esc(p.bio||"لم يضف المختص نبذة تعريفية بعد.")+'</p>'
   +'<section class="directory-card-offers"><h3>الخدمات والأسعار</h3>'+renderOffers(p.user_id,true)+'</section>'
   +'<div class="directory-card-actions"><button type="button" class="directory-secondary-button" data-view-profile="'+esc(p.user_id)+'">عرض الملف</button>'+(canUsePatientActions()?'<button type="button" class="directory-primary-button" data-request-profile="'+esc(p.user_id)+'">طلب محادثة</button>':"")+'</div></article>';
 }).join("");
 $("directoryStatus").textContent=list.length?"عدد النتائج المحمّلة: "+list.length:"لا توجد ملفات مهنية مطابقة لمعايير البحث.";
}
function renderGovernorates(){
 const select=$("directoryGovernorate"),selected=select.value;
 const values=[...new Set(state.profiles.map(p=>p.governorate).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ar"));
 select.innerHTML='<option value="">كل المحافظات</option>'+values.map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join("");
 select.value=values.includes(selected)?selected:"";
}
async function loadOffers(profiles){
 const ids=profiles.map(p=>p.user_id).filter(Boolean);
 if(!ids.length)return;
 ids.forEach(id=>state.offers.set(id,[]));
 try{
  const {data,error}=await db.from("professional_directory_offers")
   .select("professional_id,service_name,description,price,original_price,duration_label,sort_order")
   .in("professional_id",ids).eq("is_active",true).order("sort_order").order("created_at");
  if(error)throw error;
  for(const offer of data||[])state.offers.get(offer.professional_id)?.push(offer);
 }catch(error){
  // Offers are supplementary; their failure must never hide verified directory profiles.
  console.error("[Professional Directory] Offers unavailable; profiles will still render:",error);
 }
}
async function loadProfiles(){
 if(state.loading)return;
 const more=$("directoryMore"),status=$("directoryStatus");
 if(!db){status.textContent="تعذر تهيئة الاتصال بقاعدة البيانات. أعد تحميل الصفحة بعد التحقق من الاتصال.";more.hidden=false;more.textContent="إعادة المحاولة";return;}
 state.loading=true;more.disabled=true;
 status.textContent=state.profiles.length?"جاري تحميل المزيد...":"جاري تحميل المتخصصين...";
 try{
  const {data,error}=await db.rpc("list_public_professional_directory",{p_limit:PAGE_SIZE,p_offset:state.offset,p_profile_id:null});
  if(error)throw error;
  const payload=typeof data==="string"?JSON.parse(data):(data||{});
  if(!Array.isArray(payload.profiles))throw new Error("invalid_directory_response");
  const page=payload.profiles.filter(profile=>profile&&profile.user_id);
  await loadOffers(page);
  const known=new Set(state.profiles.map(profile=>profile.user_id));
  state.profiles.push(...page.filter(profile=>!known.has(profile.user_id)));
  state.offset+=page.length;
  renderGovernorates();renderProfiles();
  const hasMore=state.offset<Number(payload.total||0);
  more.hidden=!hasMore;
  more.textContent="عرض المزيد";
  status.textContent=state.profiles.length?"عدد النتائج المحمّلة: "+filteredProfiles().length:"لا توجد ملفات مهنية متاحة حاليًا.";
 }catch(error){
  console.error("[Professional Directory] Load failed:",error);
  status.textContent=state.profiles.length
   ?"تعذر تحميل المزيد من المختصين. يمكنك إعادة المحاولة."
   :"تعذر تحميل المختصين. تحقق من الاتصال ثم أعد المحاولة.";
  more.hidden=false;
  more.textContent="إعادة المحاولة";
 }
 finally{state.loading=false;more.disabled=false;}
}
function requestKey(professionalId){return String(professionalId);}
function currentRequest(professionalId){
 const matches=[...state.requests.values()].filter(item=>item.professional_id===professionalId);
 return matches.find(item=>item.status==="accepted")||matches.find(item=>item.status==="pending")||matches.find(item=>item.status==="restore_pending")||matches.find(item=>item.status==="blocked")||matches[0]||null;
}
function renderRequestPanel(){
 const section=$("directoryRequestSection"),button=$("directoryRequestSubmit"),cancel=$("directoryRequestCancel"),status=$("directoryModalStatus");
 if(!section||!button||!cancel||!status)return;
 if(!canUsePatientActions()){
  section.hidden=true;
  status.textContent="";
  return;
 }
 section.hidden=false;cancel.hidden=true;cancel.disabled=false;button.hidden=false;button.disabled=false;
 if(!state.user){button.textContent="تسجيل الدخول لطلب المحادثة";status.textContent="سجّل الدخول بحساب المريض لإرسال طلب المحادثة.";status.className="directory-modal-status is-error";return;}
 const request=currentRequest(state.selectedProfileId);
 if(request?.status==="accepted"){
  button.textContent="فتح المحادثة";status.textContent="وافق المختص على طلبك. يمكنك بدء المحادثة الآن.";status.className="directory-modal-status is-success";return;
 }
 if(request?.status==="blocked"){button.textContent="طلب استعادة التواصل";status.textContent="التواصل موقوف. يمكنك إرسال طلب استعادة للمختص.";status.className="directory-modal-status is-error";return;}
 if(request?.status==="restore_pending"){button.textContent="طلب الاستعادة قيد الانتظار";button.disabled=true;status.textContent="تم إرسال طلب استعادة التواصل وينتظر موافقة المختص.";status.className="directory-modal-status";return;}
 if(request?.status==="pending"){
  button.textContent="تم إرسال طلب المحادثة";button.disabled=true;cancel.hidden=false;
  status.textContent="طلبك لدى المختص وفي انتظار الموافقة. يمكنك إلغاء الطلب قبل قبوله.";status.className="directory-modal-status";return;
 }
 button.textContent="إرسال طلب المحادثة";
 status.textContent="لا يشترط وجود ملف صحي لإرسال طلب المحادثة. ربط الملف الصحي اختياري ويمكن إجراؤه لاحقًا.";
 status.className="directory-modal-status";
}
async function loadPatientContext(){
 try{
  const accessStatus=await window.DietPlannerAccess?.getAccessStatus?.();
  state.user=accessStatus?.user||null;
  state.accountType=accessStatus?.accountType||null;
  state.isAdmin=accessStatus?.isAdmin===true;
  if(!state.user||state.accountType!=="patient"||state.isAdmin)return;
  const {data,error}=await db.from("professional_connection_requests")
   .select("id,professional_id,status").eq("requested_by",state.user.id);
  if(error)throw error;
  (data||[]).forEach(r=>state.requests.set(requestKey(r.professional_id),{...r,request_id:r.id}));
 }catch(error){console.error("[Professional Directory] Conversation context failed:",error);}
}
async function requestConversation(){
 const button=$("directoryRequestSubmit"),professionalId=state.selectedProfileId;
 if(!canUsePatientActions())return;
 if(!state.user){window.location.href="login.html?next="+encodeURIComponent("professional-directory.html");return;}
 if(!professionalId||button?.disabled)return;
 const message=$("directoryRequestMessage")?.value.trim()||"";
 const restoring=currentRequest(professionalId)?.status==="blocked";
 button.disabled=true;button.textContent=restoring?"جاري إرسال طلب الاستعادة...":"جاري إرسال الطلب...";
 try{
  const {data,error}=await db.rpc("request_professional_connection",{p_professional_id:professionalId,p_message:message});
  if(error)throw error;
  state.requests.set(requestKey(professionalId),{id:data,request_id:data,professional_id:professionalId,status:restoring?"restore_pending":"pending"});
  renderRequestPanel();
  $("directoryModalStatus").textContent=restoring?"تم إرسال طلب استعادة التواصل، في انتظار موافقة المختص.":"تم إرسال طلب المحادثة، في انتظار موافقة المختص. يمكنك إلغاء الطلب قبل قبوله.";
  $("directoryModalStatus").className="directory-modal-status is-success";
 }catch(error){
  console.error("[Professional Directory] Conversation request failed:",error);
  $("directoryModalStatus").textContent=error.message==="conversation_already_accepted"?"المحادثة مقبولة بالفعل. حدّث حالة الطلب لفتح المحادثة.":error.message||"تعذر إرسال طلب المحادثة.";
  $("directoryModalStatus").className="directory-modal-status is-error";
  button.disabled=false;button.textContent="إعادة إرسال الطلب";
 }
}
async function cancelConversationRequest(){
 const professionalId=state.selectedProfileId;
 const request=currentRequest(professionalId);
 const button=$("directoryRequestCancel");
 if(!request?.id||request.status!=="pending"||!button||button.disabled)return;
 button.disabled=true;button.textContent="جاري إلغاء الطلب...";
 try{
  const {error}=await db.rpc("cancel_professional_connection_request",{p_request_id:request.id});
  if(error)throw error;
  state.requests.set(requestKey(professionalId),{...request,status:"cancelled"});
  renderRequestPanel();
  $("directoryModalStatus").textContent="تم إلغاء طلب المحادثة. يمكنك إرسال طلب جديد لاحقًا.";
  $("directoryModalStatus").className="directory-modal-status is-success";
 }catch(error){
  console.error("[Professional Directory] Conversation request cancellation failed:",error);
  button.disabled=false;button.textContent="إلغاء الطلب";
  $("directoryModalStatus").textContent=error.message==="request_not_pending"?"تم تغيير حالة الطلب بالفعل. حدّث الصفحة لمعرفة حالته الحالية.":error.message||"تعذر إلغاء طلب المحادثة.";
  $("directoryModalStatus").className="directory-modal-status is-error";
 }
}
function openProfile(profileId){
 const p=state.profiles.find(x=>x.user_id===profileId);if(!p)return;
 state.selectedProfileId=profileId;
 $("directoryModalTitle").textContent=p.display_name||"ملف المختص";$("directoryModalSubtitle").textContent=p.professional_title||"";
 $("directoryModalDetails").innerHTML=field("الموقع",[p.city,p.governorate].filter(Boolean).join("، "),"fa-location-dot")+field("سنوات الخبرة",p.experience_years==null?"غير محددة":p.experience_years+" سنة","fa-briefcase")+field("طرق المتابعة",arr(p.service_modes).map(m=>modeLabels[m]||m).join("، "),"fa-video");
 $("directoryModalSpecialties").innerHTML=arr(p.specialties).map(s=>'<span class="directory-chip">'+esc(s)+'</span>').join("")||'<span class="directory-muted">لم تُحدد تخصصات</span>';
 $("directoryModalOffers").innerHTML=renderOffers(profileId);
 $("directoryModalBio").textContent=p.bio||"لم يضف المختص نبذة تعريفية بعد.";
 $("directoryModal").hidden=false;document.body.classList.add("directory-modal-open");
 renderRequestPanel();$("directoryModalClose").focus();
}
function closeModal(){$("directoryModal").hidden=true;document.body.classList.remove("directory-modal-open");state.selectedProfileId=null;}
async function openRequestedProfile(){
 const params=new URLSearchParams(window.location.search),profileId=params.get("profile");
 if(!profileId)return;
 let profile=state.profiles.find(item=>item.user_id===profileId);
 if(!profile){
  const {data,error}=await db.rpc("list_public_professional_directory",{p_limit:1,p_offset:0,p_profile_id:profileId});
  if(error){console.error("[Professional Directory] Requested profile load failed:",error);}
  profile=data?.profiles?.[0]||null;
  if(profile){
   await loadOffers([profile]);
   state.profiles.push(profile);
   renderGovernorates();renderProfiles();
  }
 }
 if(profile){openProfile(profileId);}
 else{$("directoryStatus").textContent="هذا الملف غير متاح في الدليل حاليًا؛ قد يكون قيد المراجعة أو تم إيقاف ظهوره.";}
}
document.addEventListener("DOMContentLoaded",()=>{
 $("directoryMore").addEventListener("click",loadProfiles);
 ["directorySearch","directoryGovernorate","directoryMode"].forEach(id=>$(id).addEventListener(id==="directorySearch"?"input":"change",renderProfiles));
 $("directoryCards").addEventListener("click",e=>{const request=e.target.closest("[data-request-profile]");if(request&&canUsePatientActions()){openProfile(request.dataset.requestProfile);return;}const v=e.target.closest("[data-view-profile]");if(v)openProfile(v.dataset.viewProfile);});

 $("directoryRequestSubmit")?.addEventListener("click",()=>{
  const request=currentRequest(state.selectedProfileId);
  if(request?.status==="accepted"){
   const profile=state.profiles.find(x=>x.user_id===state.selectedProfileId);
   window.DietPlannerPatientMessages?.openConversation({name:profile?.display_name||"المختص",subtitle:"محادثة مقبولة"},{role:"patient",professionalId:state.selectedProfileId,counterpartName:profile?.display_name||"المختص",allowStandalone:true});
   return;
  }
  void requestConversation();
 });
 $("directoryRequestCancel")?.addEventListener("click",cancelConversationRequest);
 $("directoryModalClose").addEventListener("click",closeModal);
 $("directoryModal").addEventListener("click",e=>{if(e.target===$("directoryModal"))closeModal();});
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("directoryModal").hidden)closeModal();});
 void (async()=>{await loadPatientContext();await loadProfiles();await openRequestedProfile();})();
});
})();