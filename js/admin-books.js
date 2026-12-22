(() => {
 "use strict";
 const access=window.DietPlannerAccess,sb=access?.supabaseClient;
 const $=id=>document.getElementById(id);
 const state={books:[],plans:[],links:new Map(),orders:[],coupons:[],couponUses:[],subscriptionCoupons:[],subscriptionCouponUses:[],profiles:new Map(),professionalUsers:[],audienceRules:new Map(),settings:null,filter:"all",loaded:false,busy:false,couponBusy:false,editingCouponId:null,couponUseCount:0,editingCouponKind:null,couponAudience:{included:new Set(),excluded:new Set()}};
 const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const money=v=>Number(v||0).toLocaleString("ar-EG",{maximumFractionDigits:2})+" ج.م";
 const date=v=>v?new Date(v).toLocaleString("ar-EG",{dateStyle:"medium",timeStyle:"short"}):"—";
 const isValidDeliveryUrl=value=>{try{const url=new URL(value);return (url.protocol==="https:"||url.protocol==="http:")&&!!url.hostname&&!/\s/.test(value)}catch{return false}};
 const coverUrl=path=>path?sb.storage.from("book-covers").getPublicUrl(path).data.publicUrl:"";
 let toastTimer=null;
 function toast(message){const box=$("booksAdminToast");box.textContent=message;box.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>box.classList.remove("show"),2800)}
 function setState(id,message,show=false){$(id).textContent=message;$(id).hidden=show}
 function statusLabel(status){return ({pending:"قيد المراجعة",approved:"تم التأكيد",rejected:"مرفوض"})[status]||status}
 function confirmDialog({title,message,confirmText="تأكيد",danger=false}){
  return new Promise(resolve=>{
   const previousFocus=document.activeElement;
   const overlay=document.createElement("div");
   overlay.className="books-admin-confirm-overlay";
   overlay.innerHTML='<section class="books-admin-confirm" role="alertdialog" aria-modal="true" aria-labelledby="booksConfirmTitle" aria-describedby="booksConfirmMessage"><div class="books-admin-confirm-icon '+(danger?"is-danger":"")+'"><i class="fa-solid '+(danger?"fa-trash-can":"fa-circle-check")+'" aria-hidden="true"></i></div><span class="books-admin-confirm-kicker">DIET PLANNER</span><h2 id="booksConfirmTitle"></h2><p id="booksConfirmMessage"></p><div class="books-admin-confirm-actions"><button type="button" class="books-admin-confirm-cancel">إلغاء</button><button type="button" class="books-admin-confirm-submit '+(danger?"is-danger":"")+'"></button></div></section>';
   overlay.querySelector("#booksConfirmTitle").textContent=title;
   overlay.querySelector("#booksConfirmMessage").textContent=message;
   const cancel=overlay.querySelector(".books-admin-confirm-cancel");
   const submit=overlay.querySelector(".books-admin-confirm-submit");
   submit.textContent=confirmText;
   let settled=false;
   const finish=value=>{
    if(settled)return;
    settled=true;
    document.removeEventListener("keydown",onKeydown);
    overlay.remove();
    document.body.style.overflow=previousOverflow;
    if(previousFocus&&typeof previousFocus.focus==="function")previousFocus.focus();
    resolve(value);
   };
   const previousOverflow=document.body.style.overflow;
   const onKeydown=event=>{if(event.key==="Escape"){event.preventDefault();finish(false)}};
   cancel.addEventListener("click",()=>finish(false));
   submit.addEventListener("click",()=>finish(true));
   overlay.addEventListener("click",event=>{if(event.target===overlay)finish(false)});
   document.addEventListener("keydown",onKeydown);
   document.body.appendChild(overlay);
   document.body.style.overflow="hidden";
   submit.focus();
  });
 }
 async function createCoverVariants(source) {
  const bitmap = await createImageBitmap(source);
  const make = async (maxWidth, maxHeight, quality) => {
   const scale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
   const width = Math.max(1, Math.round(bitmap.width * scale));
   const height = Math.max(1, Math.round(bitmap.height * scale));
   const canvas = document.createElement("canvas");
   canvas.width = width; canvas.height = height;
   const context = canvas.getContext("2d", { alpha: true });
   if (!context) throw new Error("تعذر تجهيز صورة الغلاف في المتصفح.");
   context.drawImage(bitmap, 0, 0, width, height);
   const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", quality));
   if (!blob) throw new Error("تعذر ضغط صورة الغلاف.");
   if (blob.type !== "image/webp") {
    throw new Error("المتصفح لم ينتج صورة WebP. حدّث المتصفح أو جرّب Chrome قبل رفع الغلاف؛ لم يتم رفع صيغة بديلة.");
   }
   return { blob, extension: "webp", contentType: "image/webp" };
  };
  try {
   const [thumbnail, detail] = await Promise.all([make(320, 420, 0.74), make(720, 960, 0.82)]);
   return { thumbnail, detail };
  } finally { bitmap.close?.(); }
 }
 async function uploadCoverVariants(bookId, source) {
  const variants = await createCoverVariants(source);
  const token = crypto.randomUUID();
  const thumbPath = "covers/optimized/" + bookId + "-" + token + "-thumb." + variants.thumbnail.extension;
  const detailPath = "covers/optimized/" + bookId + "-" + token + "-detail." + variants.detail.extension;
  const bucket = sb.storage.from("book-covers");
  const uploaded = [];
  try {
   const thumbResult = await bucket.upload(thumbPath, variants.thumbnail.blob, { contentType: variants.thumbnail.contentType, cacheControl: "31536000", upsert: false });
   if (thumbResult.error) throw thumbResult.error;
   uploaded.push(thumbPath);
   const detailResult = await bucket.upload(detailPath, variants.detail.blob, { contentType: variants.detail.contentType, cacheControl: "31536000", upsert: false });
   if (detailResult.error) throw detailResult.error;
   uploaded.push(detailPath);
   return { thumbPath, detailPath, uploaded };
  } catch (error) {
   if (uploaded.length) await bucket.remove(uploaded);
   throw error;
  }
 }
 async function removeOldCoverPaths(paths) {
  const unique = [...new Set((paths || []).filter(Boolean))];
  if (!unique.length) return null;
  const { error } = await sb.storage.from("book-covers").remove(unique);
  return error || null;
 }
 function renderBooks(){
  const list=$("booksAdminList");
  if(!state.books.length){list.hidden=true;setState("booksAdminState","لا توجد كتب حتى الآن. أضف أول كتاب.");return}
  setState("booksAdminState","",true);list.hidden=false;
  list.innerHTML=state.books.map(book=>{
   const url=coverUrl(book.cover_thumb_path || book.cover_path);
   return '<article class="books-admin-book">'+(url?'<img src="'+esc(url)+'" alt="">':'<div class="books-admin-book-placeholder"><i class="fa-solid fa-book"></i></div>')+
    '<div class="books-admin-book-copy"><strong>'+esc(book.title)+'</strong><small>'+esc(book.category||"بدون تصنيف")+' · '+(book.is_free?"مجاني":esc(money(book.price)))+' · '+esc(({draft:"مسودة",published:"منشور",archived:"مؤرشف"})[book.status]||book.status)+'</small>'+
    '<div class="books-admin-book-actions"><button type="button" data-book-edit="'+esc(book.id)+'">تعديل</button><button type="button" data-book-delete="'+esc(book.id)+'">حذف</button></div></div></article>';
  }).join("");
 }
 function renderOrders(){
  const filtered=state.orders.filter(order=>state.filter==="all"||order.status===state.filter);
  const list=$("booksOrdersList");
  document.querySelectorAll("[data-book-order-filter]").forEach(button=>button.classList.toggle("active",button.dataset.bookOrderFilter===state.filter));
  if(!filtered.length){list.hidden=true;setState("booksOrdersState","لا توجد طلبات في هذا التصنيف.");return}
  setState("booksOrdersState","",true);list.hidden=false;
  list.innerHTML=filtered.map(order=>{
   const profile=state.profiles.get(order.user_id)||{};
   const linkReady=state.links.has(order.book_id);
   return '<article class="books-admin-order"><div class="books-admin-order-main"><strong>'+esc(order.books?.title||"كتاب محذوف")+'</strong>'+
    '<p>المستخدم: '+esc(profile.full_name||"مستخدم")+' · '+esc(profile.email||"")+'</p>'+(order.coupon_code_snapshot?'<p>الكوبون: '+esc(order.coupon_code_snapshot)+' · الأصل: '+esc(money(order.original_amount))+' · الخصم: '+esc(money(order.discount_amount))+' · النهائي: '+esc(money(order.amount))+'</p>':'<p>القيمة: '+esc(money(order.amount))+'</p>')+'<p>'+esc(date(order.created_at))+'</p>'+
    '<span class="books-admin-status '+esc(order.status)+'">'+esc(statusLabel(order.status))+'</span></div><div class="books-admin-order-actions">'+
    '<button type="button" data-order-proof="'+esc(order.payment_proof_path)+'">عرض الإيصال</button>'+
    (order.status==="pending"?'<button type="button" data-order-approve="'+esc(order.id)+'" '+(!linkReady?'disabled title="أضف رابط تسليم الكتاب أولًا"':'')+'>تأكيد الدفع</button><button type="button" data-order-reject="'+esc(order.id)+'">رفض</button>':'')+
    '</div></article>';
  }).join("");
 }
 function renderCoupons(){
 const list=$("couponsAdminList"),items=[...state.coupons.filter(c=>!c.owner_user_id).map(c=>({...c,coupon_kind:"book"})),...state.subscriptionCoupons.filter(c=>!c.owner_user_id).map(c=>({...c,coupon_kind:"subscription"}))].sort((x,y)=>new Date(y.created_at||0)-new Date(x.created_at||0));
 if(!items.length){list.hidden=true;setState("couponsAdminState","لا توجد كوبونات حتى الآن.");return}setState("couponsAdminState","",true);list.hidden=false;
 list.innerHTML=items.map(c=>'<article class="book-coupon-admin-item"><div><strong>'+esc(c.code)+' <span class="coupon-kind-tag">'+(c.coupon_kind==="book"?"كتب":"اشتراكات")+'</span></strong><small>'+esc(c.title||"كوبون خصم")+' · '+esc(c.discount_type==="percent"?c.discount_value+"%":c.discount_type==="fixed"?c.discount_value+" ج.م خصم":"سعر نهائي "+c.discount_value+" ج.م")+' · '+(c.max_uses==null?"بلا حد استخدام":"الحد: "+c.max_uses)+'</small><small>'+(c.coupon_kind==="book"?(c.applies_to_all?"كل الكتب":"كتب محددة"):(c.applies_to_all===false?"باقات محددة":"كل الباقات"))+" · "+(c.is_active?"نشط":"موقوف")+'</small></div><div class="book-coupon-admin-item-actions"><button type="button" data-coupon-edit="'+esc(c.id)+'" data-coupon-kind="'+c.coupon_kind+'">تعديل</button><button type="button" data-coupon-toggle="'+esc(c.id)+'" data-coupon-kind="'+c.coupon_kind+'" data-active="'+String(c.is_active)+'">'+(c.is_active?"إيقاف":"تفعيل")+'</button></div></article>').join("");
 }
 function renderCouponUses(){
 const list=$("couponsAdminUsesList"),items=[...state.couponUses.map(u=>({...u,coupon_kind:"book",used_at:u.applied_at,entity_label:u.books?.title||"كتاب",status_label:({applied_not_submitted:"أدخل الكود ولم يرسل الإيصال",submitted:"أرسل الإيصال — قيد المراجعة",approved:"تم اعتماد الدفع",rejected:"مرفوض — يمكن إعادة الإرسال"})[u.state]||u.state})),...state.subscriptionCouponUses.map(u=>({...u,coupon_kind:"subscription",used_at:u.created_at,entity_label:"اشتراك",status_label:"طلب اشتراك"}))].sort((x,y)=>new Date(y.used_at||0)-new Date(x.used_at||0));
 if(!items.length){list.hidden=true;setState("couponsAdminUsesState","لم يُستخدم أي كوبون حتى الآن.");return}setState("couponsAdminUsesState","",true);list.hidden=false;
 list.innerHTML=items.map(u=>{const p=state.profiles.get(u.user_id)||{},status=u.coupon_kind==="book"&&u.state==="submitted"&&u.book_orders?.status==="pending"?"أرسل الإيصال — قيد المراجعة":u.status_label;return '<article class="book-coupon-use-item"><div><strong>'+esc(u.code_snapshot)+' · '+esc(u.entity_label)+' <span class="coupon-kind-tag">'+(u.coupon_kind==="book"?"كتب":"اشتراكات")+'</span></strong><small>'+esc(p.full_name||p.email||u.user_id)+' · '+esc(date(u.used_at))+'</small><small>الأصل: '+esc(money(u.original_amount))+' · الخصم: '+esc(money(u.discount_amount))+' · النهائي: '+esc(money(u.final_amount))+'</small></div><span class="book-coupon-use-state">'+esc(status)+'</span></article>'}).join("");
 }
 function syncCouponAudienceFields(){
  const mode=$("couponAudienceMode").value;$("couponIncludedUsersField").hidden=mode!=="selected";
  $("couponAudienceSummary").textContent=mode==="selected"?"سيظهر الكوبون للمختصين المحددين فقط، مع تطبيق قائمة الاستثناء عليهم.":"سيظهر الكوبون لكل المختصين، باستثناء الأسماء التي تحددها أدناه.";
  renderCouponAudiencePicker("included");renderCouponAudiencePicker("excluded");
 }
 function renderCouponAudiencePicker(type){
  const included=type==="included",key=included?"included":"excluded",prefix=included?"couponIncluded":"couponExcluded";
  const selected=state.couponAudience[key],query=$(prefix+"Search").value.trim().toLocaleLowerCase();
  const matches=state.professionalUsers.filter(user=>[user.full_name,user.email].filter(Boolean).join(" ").toLocaleLowerCase().includes(query));
  const visible=matches.slice(0,60),host=$(prefix+"Results");
  host.innerHTML=visible.map(user=>'<label class="coupon-audience-option"><input type="checkbox" data-coupon-audience-user="'+esc(user.id)+'" data-coupon-audience-type="'+key+'" '+(selected.has(user.id)?"checked":"")+'><span class="coupon-audience-person"><strong>'+esc(user.full_name||"مختص بدون اسم")+'</strong><small dir="ltr">'+esc(user.email||"—")+'</small></span></label>').join("")||'<p class="coupon-audience-empty">'+(query?"لا توجد نتائج مطابقة.":"لا يوجد مختصون متاحون.")+'</p>';
  $(prefix+"Count").textContent=selected.size+(included?" محدد":" مستثنى");
  $(prefix+"ResultsInfo").textContent=matches.length>60?"يتم عرض أول 60 نتيجة — استخدم البحث لتحديد المختص بدقة.":"عدد النتائج: "+matches.length;
  $(prefix+"Clear").disabled=selected.size===0;
 }
 function setCouponAudience(kind,id){
  const rule=state.audienceRules.get(kind+":"+id);$("couponAudienceMode").value=rule?.audience_mode==="selected"?"selected":"all_professionals";
  state.couponAudience.included=new Set(rule?.included_user_ids||[]);state.couponAudience.excluded=new Set(rule?.excluded_user_ids||[]);
  syncCouponAudienceFields();
 }
 function syncCouponTargetFields(){
  const book=$("couponAdminKind").value==="book";
  $("couponAdminBooksField").hidden=!book;$("couponAdminAllBooksField").hidden=!book;
  $("couponAdminPlansField").hidden=book;$("couponAdminAllPlansField").hidden=book;
  $("couponAdminBooks").disabled=!book||$("couponAdminAllBooks").checked||state.couponUseCount>0;
  $("couponAdminPlans").disabled=book||$("couponAdminAllPlans").checked||state.couponUseCount>0;
 }
 function resetCouponForm(){
  state.editingCouponId=null;state.couponUseCount=0;state.editingCouponKind=null;
  $("couponAdminForm").reset();["Code","Type","Value"].forEach(k=>$("couponAdmin"+k).disabled=false);
  $("couponAdminKind").disabled=false;$("couponAdminAllBooks").disabled=false;$("couponAdminAllPlans").disabled=false;
  $("couponAudienceMode").value="all_professionals";state.couponAudience.included.clear();state.couponAudience.excluded.clear();$("couponIncludedSearch").value="";$("couponExcludedSearch").value="";syncCouponAudienceFields();syncCouponTargetFields();$("couponAdminSave").textContent="إنشاء الكوبون";
  $("couponAdminCancel").hidden=true;$("couponAdminNotice").hidden=true;
 }
 async function openCouponForm(coupon,kind){
  const btn=$("couponAdminSave");btn.disabled=true;
  try{
   let count=0,selectedBooks=[],selectedPlans=[];
   if(kind==="book"){
    const r=await Promise.all([sb.from("book_coupon_uses").select("id",{count:"exact",head:true}).eq("coupon_id",coupon.id),sb.from("book_coupon_books").select("book_id").eq("coupon_id",coupon.id)]);
    if(r[0].error)throw r[0].error;if(r[1].error)throw r[1].error;
    count=r[0].count||0;selectedBooks=(r[1].data||[]).map(x=>x.book_id);
   }else{
    const r=await Promise.all([sb.from("subscription_coupon_uses").select("id",{count:"exact",head:true}).eq("coupon_id",coupon.id),sb.from("subscription_coupon_plans").select("plan_id").eq("coupon_id",coupon.id)]);
    if(r[0].error)throw r[0].error;if(r[1].error)throw r[1].error;
    count=r[0].count||0;selectedPlans=(r[1].data||[]).map(x=>x.plan_id);
   }
   state.editingCouponId=coupon.id;state.couponUseCount=count||0;state.editingCouponKind=kind;
   $("couponAdminKind").value=kind;$("couponAdminKind").disabled=true;
   $("couponAdminCode").value=coupon.code;$("couponAdminTitle").value=coupon.title||"";
   $("couponAdminType").value=coupon.discount_type;$("couponAdminValue").value=coupon.discount_value;
   $("couponAdminStart").value=toDateTimeLocal(coupon.starts_at);$("couponAdminEnd").value=toDateTimeLocal(coupon.expires_at);
   $("couponAdminLimit").value=coupon.max_uses??"";setCouponAudience(kind,coupon.id);
   $("couponAdminAllBooks").checked=kind==="book"?coupon.applies_to_all:true;
   $("couponAdminAllPlans").checked=kind==="subscription"?coupon.applies_to_all!==false:true;
   [...$("couponAdminBooks").options].forEach(o=>o.selected=selectedBooks.includes(o.value));
   [...$("couponAdminPlans").options].forEach(o=>o.selected=selectedPlans.includes(o.value));
   const used=count>0;
   $("couponAdminCode").disabled=used;$("couponAdminType").disabled=used;$("couponAdminValue").disabled=used;
   $("couponAdminAllBooks").disabled=used;$("couponAdminAllPlans").disabled=used;syncCouponTargetFields();
   $("couponAdminSave").textContent="حفظ التعديلات";$("couponAdminCancel").hidden=false;
   $("couponAdminNotice").hidden=false;
   $("couponAdminNotice").textContent=used
    ?"استخدم هذا الكوبون "+count+" مرة. لا يمكن تغيير الكود أو نوع/قيمة الخصم أو نطاق العناصر المستهدفة؛ يمكن تعديل الوصف والصلاحية والحد الأقصى."
    :"لم يُستخدم الكوبون بعد؛ يمكنك تعديل جميع البيانات والعناصر المستهدفة.";
   $("couponAdminForm").scrollIntoView({behavior:"smooth",block:"start"});
  }catch(error){
   console.error(error);toast(error.message||"تعذر فتح الكوبون للتعديل.");
   state.editingCouponId=null;state.editingCouponKind=null;state.couponUseCount=0;syncCouponTargetFields();
  }finally{btn.disabled=false}
 }
 async function saveCoupon(event){
  event.preventDefault();if(state.couponBusy||state.busy)return;
  const kind=$("couponAdminKind").value,code=$("couponAdminCode").value.trim().toUpperCase(),title=$("couponAdminTitle").value.trim();
  const type=$("couponAdminType").value,value=Number($("couponAdminValue").value),allBooks=$("couponAdminAllBooks").checked;
  const allPlans=$("couponAdminAllPlans").checked,selectedBooks=[...$("couponAdminBooks").selectedOptions].map(o=>o.value);
  const selectedPlans=[...$("couponAdminPlans").selectedOptions].map(o=>o.value),limitRaw=$("couponAdminLimit").value;
  const start=$("couponAdminStart").value,end=$("couponAdminEnd").value;
  if(!/^[A-Z0-9_-]{3,40}$/.test(code))return toast("الكود يجب أن يتكون من 3 إلى 40 حرفًا أو رقمًا.");
  if(!Number.isFinite(value)||value<=0||(type==="percent"&&value>100))return toast("قيمة الخصم غير صحيحة.");
  if(kind==="book"&&!allBooks&&!selectedBooks.length)return toast("اختر كتابًا واحدًا على الأقل أو فعّل خيار كل الكتب.");
  if(kind==="subscription"&&!allPlans&&!selectedPlans.length)return toast("اختر باقة اشتراك واحدة على الأقل أو فعّل خيار جميع الباقات.");
  if(start&&end&&new Date(end)<=new Date(start))return toast("تاريخ الانتهاء يجب أن يكون بعد تاريخ البداية.");
  const max=limitRaw===""?null:Number(limitRaw);
  if(max!==null&&(!Number.isInteger(max)||max<1))return toast("الحد الأقصى يجب أن يكون عددًا صحيحًا موجبًا.");
  if(state.editingCouponId&&max!==null&&max<state.couponUseCount)return toast("الحد الأقصى أقل من عدد مرات الاستخدام المسجلة.");
  const appliesToAll=kind==="book"?allBooks:allPlans;
  const payload={code,title,discount_type:type,discount_value:value,applies_to_all:appliesToAll,
   plan_ids:kind==="subscription"&&!allPlans?selectedPlans:[],
   starts_at:start?new Date(start).toISOString():null,expires_at:end?new Date(end).toISOString():null,max_uses:max};
  const audienceMode=$("couponAudienceMode").value,includedIds=[...state.couponAudience.included],excludedIds=[...state.couponAudience.excluded];
  if(audienceMode==="selected"&&!includedIds.length)return toast("حدد مختصًا واحدًا على الأقل.");
  const btn=$("couponAdminSave");state.couponBusy=true;btn.disabled=true;
  try{
   const wasEditing=Boolean(state.editingCouponId);
   let savedCouponId=state.editingCouponId;
   const saveAudience=async couponId=>{
    const audience=await sb.rpc("admin_save_coupon_audience",{p_coupon_kind:kind,p_coupon_id:couponId,p_audience_mode:audienceMode,p_included_user_ids:includedIds,p_excluded_user_ids:excludedIds});
    if(audience.error)throw audience.error;
   };
   const saveCouponRecord=async()=>{
    if(kind==="subscription"){
     const result=await sb.rpc("admin_save_subscription_coupon",{p_coupon_id:state.editingCouponId,p_coupon:payload});
     if(result.error)throw result.error;
    }else if(state.editingCouponId){
     const result=await sb.rpc("admin_update_book_coupon",{p_coupon_id:state.editingCouponId,p_coupon:{...payload,applies_to_all:allBooks},p_book_ids:selectedBooks});
     if(result.error)throw result.error;
    }else{
     const result=await sb.rpc("admin_create_book_coupon",{p_coupon:{...payload,applies_to_all:allBooks},p_book_ids:selectedBooks});
     if(result.error)throw result.error;
    }
   };
   if(wasEditing){
    // Apply the new audience before the coupon revision trigger dispatches its single notice.
    await saveAudience(savedCouponId);
    await saveCouponRecord();
   }else{
    await saveCouponRecord();
    const lookup=await sb.from(kind==="subscription"?"subscription_coupons":"book_coupons").select("id").eq("code",code).single();
    if(lookup.error)throw lookup.error;
    savedCouponId=lookup.data.id;
    await saveAudience(savedCouponId);
   }
   const editing=wasEditing;resetCouponForm();
   toast(editing?"تم تحديث الكوبون مع الحفاظ على سجل الاستخدام.":"تم إنشاء الكوبون.");
   state.loaded=false;await loadAll(true);
resetCouponForm();
   toast(editing?"تم تحديث الكوبون مع الحفاظ على سجل الاستخدام.":"تم إنشاء الكوبون.");
   state.loaded=false;await loadAll(true);
  }catch(error){console.error(error);toast(error.message||"تعذر حفظ الكوبون.")}
  finally{state.couponBusy=false;btn.disabled=false}
 }
 async function toggleCoupon(id,kind,active){const r=await sb.from(kind==="book"?"book_coupons":"subscription_coupons").update({is_active:!active,updated_at:new Date().toISOString()}).eq("id",id);if(r.error){toast(r.error.message||"تعذر تحديث حالة الكوبون.");return}state.loaded=false;await loadAll(true)}
 function toDateTimeLocal(value){
  if(!value)return "";
  const d=new Date(value);if(Number.isNaN(d.getTime()))return "";
  return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
 }
 function switchBooksView(view){
  const allowed=["payment","manage","orders"];
  if(!allowed.includes(view))return;
  allowed.forEach(key=>{
   const active=key===view;
   $("booksAdminView"+key).hidden=!active;
   const tab=$("booksAdminTab"+key);
   tab.classList.toggle("is-active",active);
   tab.setAttribute("aria-selected",String(active));
  });
  if(!state.loaded&&!state.busy)void loadAll();
 }
 async function loadAll(force=false){
  if(state.busy||state.loaded&&!force)return;
  state.busy=true;
  const setLoading=(id,message)=>{const el=$(id);el.hidden=false;el.textContent=message};
  setLoading("booksAdminState","جاري تحميل الكتب...");
  setLoading("booksOrdersState","جاري تحميل الطلبات...");
  setLoading("couponsAdminState","جاري تحميل الكوبونات...");
  setLoading("couponsAdminUsesState","جاري تحميل سجل الاستخدام...");
  const withTimeout=(promise,label)=>new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(new Error("انتهت مهلة تحميل "+label+" بعد 12 ثانية.")),12000);
   Promise.resolve(promise).then(value=>{clearTimeout(timer);resolve(value)},error=>{clearTimeout(timer);reject(error)});
  });
  const read=async(query,label)=>{const result=await withTimeout(query,label);if(result.error)throw result.error;return result.data??[]};
  const readAll=async(buildQuery,label)=>{
   const rows=[],pageSize=1000;let offset=0;
   while(true){
    const result=await withTimeout(buildQuery().range(offset,offset+pageSize-1),label);
    if(result.error)throw result.error;
    const batch=result.data||[];rows.push(...batch);
    if(batch.length<pageSize)break;
    offset+=pageSize;
   }
   return rows;
  };
  const tasks=await Promise.allSettled([
   read(sb.from("books").select("*").order("sort_order",{ascending:true}).order("created_at",{ascending:false}),"الكتب"),
   read(sb.from("book_delivery_links").select("book_id,delivery_url"),"روابط تسليم الكتب"),
   read(sb.from("book_orders").select("id,user_id,book_id,amount,original_amount,discount_amount,coupon_id,coupon_code_snapshot,coupon_use_id,payment_proof_path,status,created_at,books(title)").order("created_at",{ascending:false}),"طلبات الكتب"),
   withTimeout((async()=>{const result=await sb.from("book_store_settings").select("*").eq("id",true).maybeSingle();if(result.error)throw result.error;return result.data||{}})(),"إعدادات الكتب"),
   read(sb.from("book_coupons").select("*").order("created_at",{ascending:false}),"كوبونات الكتب"),
   read(sb.from("book_coupon_uses").select("*,books!book_coupon_uses_book_id_fkey(title),book_orders!book_coupon_uses_order_id_fkey(status)").order("applied_at",{ascending:false}).limit(200),"سجل استخدام كوبونات الكتب"),
   read(sb.from("subscription_coupons").select("*").order("created_at",{ascending:false}),"كوبونات الاشتراكات"),
   read(sb.from("subscription_coupon_uses").select("*").order("created_at",{ascending:false}).limit(200),"سجل استخدام كوبونات الاشتراكات"),
   read(sb.from("subscription_plans").select("id,name,price,is_active,is_free_trial").eq("is_active",true).eq("is_free_trial",false).gt("price",0).order("price",{ascending:true}),"باقات الاشتراك"),
   readAll(()=>sb.from("profiles").select("id,full_name,email").eq("account_type","professional").order("full_name").order("id"),"المختصون"),
   read(sb.from("coupon_audience_rules").select("*"),"استهداف الكوبونات")
  ]);
  const value=(index,fallback=[])=>tasks[index].status==="fulfilled"?tasks[index].value:fallback;
  const failure=index=>tasks[index].status==="rejected"?tasks[index].reason:null;
  try{
   if(!failure(0)){state.books=value(0);renderBooks()}
   else setState("booksAdminState","تعذر تحميل الكتب: "+(failure(0).message||"خطأ غير معروف"));
   if(!failure(1))state.links=new Map(value(1).map(item=>[item.book_id,item.delivery_url]));
   else {state.links.clear();console.error("Book delivery links load failed:",failure(1))}
   if(!failure(2)){state.orders=value(2);renderOrders()}
   else setState("booksOrdersState","تعذر تحميل طلبات الشراء: "+(failure(2).message||"خطأ غير معروف"));
   if(!failure(3)){
    state.settings=value(3);
    $("booksPaymentMethod").value=state.settings.payment_method||"";
    $("booksPaymentDetails").value=state.settings.payment_details||"";
    $("booksPaymentInstructions").value=state.settings.payment_instructions||"";
   }else console.error("Book settings load failed:",failure(3));
   if(!failure(4))state.coupons=value(4);else state.coupons=[];
   if(!failure(5))state.couponUses=value(5);else state.couponUses=[];
   if(!failure(6))state.subscriptionCoupons=value(6);else state.subscriptionCoupons=[];
   if(!failure(7))state.subscriptionCouponUses=value(7);else state.subscriptionCouponUses=[];
   if(!failure(8))state.plans=value(8);else state.plans=[];
   if(!failure(9))state.professionalUsers=value(9);else state.professionalUsers=[];
   if(!failure(10))state.audienceRules=new Map(value(10).map(rule=>[rule.coupon_kind+":"+rule.coupon_id,rule]));else state.audienceRules.clear();
   const couponErrors=[4,6].filter(i=>failure(i));
   if(couponErrors.length===2)setState("couponsAdminState","تعذر تحميل الكوبونات: "+couponErrors.map(i=>failure(i).message||"خطأ غير معروف").join(" · "));
   else {
    renderCoupons();
    if(couponErrors.length)setState("couponsAdminState","تم تحميل جزء من الكوبونات فقط. تعذر تحميل أحد النوعين: "+(failure(couponErrors[0]).message||"خطأ غير معروف"));
   }
   const useErrors=[5,7].filter(i=>failure(i));
   if(useErrors.length===2)setState("couponsAdminUsesState","تعذر تحميل سجل الاستخدام: "+useErrors.map(i=>failure(i).message||"خطأ غير معروف").join(" · "));
   else {
    renderCouponUses();
    if(useErrors.length)setState("couponsAdminUsesState","تم تحميل جزء من سجل الاستخدام فقط. تعذر تحميل أحد النوعين: "+(failure(useErrors[0]).message||"خطأ غير معروف"));
   }
   $("couponAdminBooks").innerHTML=state.books.filter(book=>!book.is_free).map(book=>'<option value="'+esc(book.id)+'">'+esc(book.title)+'</option>').join("");
   $("couponAdminPlans").innerHTML=state.plans.map(plan=>'<option value="'+esc(plan.id)+'">'+esc(plan.name)+" · "+esc(money(plan.price))+'</option>').join("");
   syncCouponAudienceFields();
   syncCouponTargetFields();
   const ids=[...new Set([...state.orders.map(order=>order.user_id),...state.couponUses.map(use=>use.user_id),...state.subscriptionCouponUses.map(use=>use.user_id)])];
   state.profiles.clear();
   if(ids.length){
    try{
     const profiles=await sb.from("profiles").select("id,full_name,email").in("id",ids);
     if(profiles.error)throw profiles.error;
     (profiles.data||[]).forEach(profile=>state.profiles.set(profile.id,profile));
     renderOrders();renderCouponUses();
    }catch(profileError){console.error("Coupon/order profile lookup failed:",profileError)}
   }
   for(let i=0;i<tasks.length;i++)if(failure(i))console.error("Admin books data request failed ["+i+"]:",failure(i));
   state.loaded=true;
  }finally{state.busy=false}
 }
 function openForm(book=null){
  $("booksAdminForm").reset();$("booksAdminId").value=book?.id||"";
  $("booksAdminDialogTitle").textContent=book?"تعديل الكتاب":"إضافة كتاب";
  $("booksAdminTitle").value=book?.title||"";$("booksAdminAuthor").value=book?.author||"";
  $("booksAdminCategory").value=book?.category||"";$("booksAdminPrice").value=book?.price??0;
  $("booksAdminFree").checked=book?.is_free===true;$("booksAdminStatus").value=book?.status||"draft";
  $("booksAdminDescription").value=book?.description||"";
  $("booksAdminFeatures").value=Array.isArray(book?.features)?book.features.join("\n"):"";
  $("booksAdminDeliveryUrl").value=book?state.links.get(book.id)||"":"";
  $("booksAdminSort").value=book?.sort_order??0;$("booksAdminCover").value="";
  $("booksAdminPrice").disabled=!!book?.is_free;
  $("booksAdminModal").hidden=false;
 }
 function closeForm(){$("booksAdminModal").hidden=true}
 async function saveBook(event){
  event.preventDefault();if(state.busy)return;
  const id=$("booksAdminId").value||null,title=$("booksAdminTitle").value.trim(),isFree=$("booksAdminFree").checked;
  const telegram=$("booksAdminDeliveryUrl").value.trim(),status=$("booksAdminStatus").value,file=$("booksAdminCover").files[0];
  if(!title){toast("اكتب اسم الكتاب.");return}
  if(status==="published"&&!isValidDeliveryUrl(telegram)){toast("أضف رابط تسليم صالحًا (HTTP أو HTTPS) قبل نشر الكتاب.");return}
  if(telegram&&!isValidDeliveryUrl(telegram)){toast("الرابط غير صالح. استخدم عنوانًا يبدأ بـ https:// أو http://");return}
  if(file&&(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>5*1024*1024)){toast("الغلاف يجب أن يكون JPG أو PNG أو WEBP وبحد أقصى 5MB.");return}
  const existing=state.books.find(book=>book.id===id);
  const payload={title,author:$("booksAdminAuthor").value.trim(),category:$("booksAdminCategory").value.trim(),description:$("booksAdminDescription").value.trim(),features:$("booksAdminFeatures").value.split("\n").map(x=>x.trim()).filter(Boolean),price:isFree?0:Number($("booksAdminPrice").value),is_free:isFree,status,sort_order:Math.max(0,Number($("booksAdminSort").value)||0),updated_at:new Date().toISOString()};
  if(!isFree&&(!Number.isFinite(payload.price)||payload.price<=0)){toast("حدد سعرًا أكبر من صفر للكتاب المدفوع.");return}
  state.busy=true;const button=$("booksAdminSave");button.disabled=true;button.textContent="جاري الحفظ...";
  let uploaded=[];
  let bookSaved=false;
  try{
   const bookStorageId=id||crypto.randomUUID();
  if(file){
    const variants=await uploadCoverVariants(bookStorageId,file);
    uploaded=variants.uploaded;
    payload.cover_path=variants.detailPath;
    payload.cover_thumb_path=variants.thumbPath;
    if(!id)payload.id=bookStorageId;
   }
   let saved;
   if(id){const result=await sb.from("books").update(payload).eq("id",id).select("*").single();if(result.error)throw result.error;saved=result.data}
   else{const result=await sb.from("books").insert(payload).select("*").single();if(result.error)throw result.error;saved=result.data}
   bookSaved=true;
   if(telegram){const linkResult=await sb.from("book_delivery_links").upsert({book_id:saved.id,delivery_url:telegram,updated_at:new Date().toISOString()},{onConflict:"book_id"});if(linkResult.error)throw linkResult.error}
   else if(id){const removed=await sb.from("book_delivery_links").delete().eq("book_id",saved.id);if(removed.error)throw removed.error}
   if(file&&existing){
    const cleanupError=await removeOldCoverPaths([existing.cover_path,existing.cover_thumb_path]);
    if(cleanupError)console.warn("Previous cover cleanup failed:",saved.id,cleanupError);
   }
   toast("تم حفظ الكتاب وضغط غلافي العرض والتفاصيل.");
   closeForm();state.loaded=false;
   state.busy=false;
   await loadAll(true);
  }catch(error){
   if(uploaded.length&&!bookSaved)await sb.storage.from("book-covers").remove(uploaded);
   console.error("Book save failed:",error);toast(error.message||"تعذر حفظ الكتاب.")
  }finally{state.busy=false;button.disabled=false;button.textContent="حفظ الكتاب"}
 }
 async function deleteBook(id,button){
  const book=state.books.find(item=>item.id===id);
  if(!book||state.busy)return;
  const confirmed=await confirmDialog({title:"تأكيد حذف الكتاب",message:"هل تريد حذف «"+book.title+"» نهائيًا؟ لا يمكن التراجع عن هذا الإجراء.",confirmText:"حذف الكتاب",danger:true});
  if(!confirmed)return;
  state.busy=true;
  if(button){button.disabled=true;button.textContent="جاري الحذف..."}
  try{
   const {count,error:ordersError}=await sb.from("book_orders").select("id",{count:"exact",head:true}).eq("book_id",id);
   if(ordersError)throw ordersError;
   if(count>0){
    toast("لا يمكن حذف هذا الكتاب لوجود "+count+" طلب شراء مرتبط به. غيّر حالته إلى «مؤرشف» بدلًا من الحذف.");
    return;
   }
   const {error:deleteError}=await sb.from("books").delete().eq("id",id);
   if(deleteError){
    if(deleteError.code==="23503")throw new Error("لا يمكن حذف الكتاب لوجود سجلات مرتبطة به. تم الحفاظ على السجلات.");
    throw deleteError;
   }
   let coverCleanupFailed=false;
   if(book.cover_path || book.cover_thumb_path){
    const {error:storageError}=await sb.storage.from("book-covers").remove([book.cover_path,book.cover_thumb_path].filter(Boolean));
    if(storageError){coverCleanupFailed=true;console.error("Deleted book cover cleanup failed:",storageError)}
   }
   state.books=state.books.filter(item=>item.id!==id);
   state.links.delete(id);
   renderBooks();
   toast(coverCleanupFailed?"تم حذف الكتاب، لكن تعذر حذف صورة الغلاف من التخزين.":"تم حذف الكتاب وصورة غلافه.");
  }catch(error){
   console.error("Book deletion failed:",error);
   toast(error.message||"تعذر حذف الكتاب.");
  }finally{
   state.busy=false;
   if(button){button.disabled=false;button.textContent="حذف"}
  }
 }
 async function saveSettings(){
  const button=$("booksSettingsSave");button.disabled=true;
  try{const {error}=await sb.from("book_store_settings").update({payment_method:$("booksPaymentMethod").value.trim(),payment_details:$("booksPaymentDetails").value.trim(),payment_instructions:$("booksPaymentInstructions").value.trim(),updated_at:new Date().toISOString()}).eq("id",true);if(error)throw error;toast("تم حفظ بيانات التحويل.");state.loaded=false;await loadAll(true)}
  catch(error){console.error(error);toast(error.message||"تعذر حفظ إعدادات الدفع.")}
  finally{button.disabled=false}
 }
 async function reviewOrder(id,status){
  const order=state.orders.find(item=>item.id===id);if(!order||order.status!=="pending")return;
  if(status==="approved"&&!state.links.has(order.book_id)){toast("لا يمكن التأكيد قبل إضافة رابط تسليم الكتاب.");return}
  const approved=status==="approved";
  const confirmed=await confirmDialog({title:approved?"تأكيد الدفع وإتاحة الكتاب":"تأكيد رفض الطلب",message:approved?"سيتم تسجيل استلام التحويل وإتاحة رابط الكتاب للمستخدم. هل تريد المتابعة؟":"سيتم رفض طلب الشراء ولن يتم إتاحة رابط الكتاب. هل تريد المتابعة؟",confirmText:approved?"تأكيد الدفع":"تأكيد الرفض",danger:!approved});
  if(!confirmed)return;
  try{const {error}=await sb.rpc("review_book_order",{p_order_id:id,p_status:status});if(error)throw error;toast(status==="approved"?"تم تأكيد الدفع وإتاحة رابط الكتاب.":"تم رفض الطلب.");state.loaded=false;await loadAll(true)}
  catch(error){console.error(error);toast(error.message||"تعذر تحديث حالة الطلب.")}
 }
 async function openProof(path,button){
  const popup=window.open("about:blank","_blank");
  if(popup)popup.opener=null;
  button.disabled=true;
  try{
   const {data,error}=await sb.storage.from("book-payment-proofs").createSignedUrl(path,300);
   if(error)throw error;
   if(popup)popup.location.replace(data.signedUrl);
   else window.location.assign(data.signedUrl);
  }catch(error){popup?.close();console.error(error);toast("تعذر فتح إيصال التحويل.")}
  finally{button.disabled=false}
 }
 async function init(){
  if(!sb)return;
  const status=await access.getAccessStatus();
  if(!status.authenticated||!status.isAdmin)return;
  $("booksNewBtn").addEventListener("click",()=>openForm());
  $("couponAdminForm").addEventListener("submit",saveCoupon);$("couponAdminCancel").addEventListener("click",resetCouponForm);
  ["included","excluded"].forEach(type=>{
   const prefix=type==="included"?"couponIncluded":"couponExcluded";
   $(prefix+"Search").addEventListener("input",()=>renderCouponAudiencePicker(type));
   $(prefix+"ClearSearch").addEventListener("click",()=>{$(prefix+"Search").value="";renderCouponAudiencePicker(type);$(prefix+"Search").focus();});
   $(prefix+"Clear").addEventListener("click",()=>{state.couponAudience[type].clear();renderCouponAudiencePicker(type);});
  });
  $("couponIncludedResults").addEventListener("change",event=>{const input=event.target.closest("[data-coupon-audience-user]");if(input){state.couponAudience.included[input.checked?"add":"delete"](input.dataset.couponAudienceUser);renderCouponAudiencePicker("included");}});
  $("couponExcludedResults").addEventListener("change",event=>{const input=event.target.closest("[data-coupon-audience-user]");if(input){state.couponAudience.excluded[input.checked?"add":"delete"](input.dataset.couponAudienceUser);renderCouponAudiencePicker("excluded");}});
  $("couponAdminRefresh").addEventListener("click",()=>{state.loaded=false;void loadAll(true)});
  $("couponAdminKind").addEventListener("change",syncCouponTargetFields);$("couponAudienceMode").addEventListener("change",syncCouponAudienceFields);
  $("couponAdminAllBooks").addEventListener("change",syncCouponTargetFields);
  $("couponAdminAllPlans").addEventListener("change",syncCouponTargetFields);
  $("couponsAdminList").addEventListener("click",e=>{const edit=e.target.closest("[data-coupon-edit]"),toggle=e.target.closest("[data-coupon-toggle]");if(edit){const kind=edit.dataset.couponKind,c=(kind==="book"?state.coupons:state.subscriptionCoupons).find(x=>x.id===edit.dataset.couponEdit);if(c)openCouponForm(c,kind)}else if(toggle)toggleCoupon(toggle.dataset.couponToggle,toggle.dataset.couponKind,toggle.dataset.active==="true")});
  $("booksAdminClose").addEventListener("click",closeForm);$("booksAdminCancel").addEventListener("click",closeForm);
  $("booksAdminModal").addEventListener("click",event=>{if(event.target===$("booksAdminModal"))closeForm()});
  $("booksAdminForm").addEventListener("submit",saveBook);
  $("booksAdminFree").addEventListener("change",event=>{const price=$("booksAdminPrice");price.disabled=event.target.checked;if(event.target.checked)price.value="0";else if(Number(price.value)<=0)price.value="1"});
  $("booksSettingsSave").addEventListener("click",saveSettings);
  $("booksOrdersRefresh").addEventListener("click",()=>loadAll(true));
  document.querySelectorAll("[data-book-order-filter]").forEach(button=>button.addEventListener("click",()=>{state.filter=button.dataset.bookOrderFilter;renderOrders()}));
  $("booksAdminList").addEventListener("click",event=>{const deleteButton=event.target.closest("[data-book-delete]"),editButton=event.target.closest("[data-book-edit]");if(deleteButton)deleteBook(deleteButton.dataset.bookDelete,deleteButton);else if(editButton){const book=state.books.find(item=>item.id===editButton.dataset.bookEdit);if(book)openForm(book)}});
  $("booksOrdersList").addEventListener("click",event=>{const proof=event.target.closest("[data-order-proof]"),approve=event.target.closest("[data-order-approve]"),reject=event.target.closest("[data-order-reject]");if(proof)openProof(proof.dataset.orderProof,proof);else if(approve)reviewOrder(approve.dataset.orderApprove,"approved");else if(reject)reviewOrder(reject.dataset.orderReject,"rejected")});
  $("booksAdminSubtabs").addEventListener("click",event=>{
   const button=event.target.closest("[data-books-view]");
   if(button)switchBooksView(button.dataset.booksView);
  });
  document.querySelector('[data-tab="books"]')?.addEventListener("click",()=>switchBooksView("payment"));
 }
 document.querySelector('[data-tab="coupons"]')?.addEventListener("click",()=>{if(!state.loaded&&!state.busy)void loadAll()});
 window.DPAdminBooks=Object.freeze({load:()=>loadAll()});
 init().catch(error=>{console.error(error);toast("تعذر تشغيل إدارة مكتبة الكتب.")});
})();