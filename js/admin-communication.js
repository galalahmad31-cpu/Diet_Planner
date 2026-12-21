(() => {
  "use strict";
  const db = window.DietPlannerAccess?.supabaseClient;
  if (!db) return;
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
  let busy = false, historyActionBusy = false, searchTimer = null, searchSequence = 0;
  const selectedRecipients = new Map();
  const excludedRecipients = new Map();
  const historyById = new Map();
  const modes = {notification:"إشعار",announcement:"إعلان",both:"إعلان وإشعار"};
  function setState(message){const node=$("communicationState");if(node)node.textContent=message||"";}
  function syncMode(){
    const mode=$("communicationPublishMode").value, hasNotice=mode!=="announcement", hasAnnouncement=mode!=="notification";
    $("communicationAudienceField").hidden=!hasNotice;
    $("communicationAnnouncementAudienceField").hidden=!hasAnnouncement;
    $("communicationAnnouncementTypeField").hidden=!hasAnnouncement;
    $("communicationPriorityField").hidden=!hasAnnouncement;
    $("communicationExpiryField").hidden=!hasAnnouncement;
    $("communicationCouponField").hidden=!hasNotice;
    $("communicationCoupon").required=false;
    $("communicationBody").maxLength=hasNotice?500:5000;
    $("communicationBody").rows=hasAnnouncement?4:3;
    $("communicationRecipientsField").hidden=!hasNotice||$("communicationAudience").value!=="selected_users";
    $("communicationExclusionsField").hidden=!hasNotice;
    $("communicationSend").innerHTML='<i class="fa-solid fa-paper-plane"></i> '+(mode==="both"?"نشر الإعلان وإرسال الإشعار":mode==="announcement"?"نشر الإعلان":"إرسال الإشعار");
    renderSelectedRecipients();
  }
  function syncAudience(){
    const hasNotice=$("communicationPublishMode").value!=="announcement";
    const visible=hasNotice&&$("communicationAudience").value==="selected_users";
    $("communicationRecipientsField").hidden=!visible;
    $("communicationExclusionsField").hidden=!hasNotice;
    renderSelectedRecipients();renderExcludedRecipients();
  }
  function renderSelectedRecipients(){
    renderRecipientChips("communicationSelectedRecipients",selectedRecipients,"مستخدم");
  }
  function renderExcludedRecipients(){
    renderRecipientChips("communicationExcludedRecipients",excludedRecipients,"مستثنى");
  }
  function renderRecipientChips(hostId,collection,label){
    const host=$(hostId);if(!host)return;
    const items=[...collection.values()];
    host.innerHTML=items.length?'<div class="communication-selected-heading">'+(label==="مستثنى"?"الحسابات المستثناة: ":"تم اختيار ")+items.length.toLocaleString("ar-EG")+'</div>'+items.map(user=>'<span class="communication-recipient-chip">'+esc(user.full_name||user.email||"مستخدم")+'<button type="button" data-remove-'+(label==="مستثنى"?"excluded":"recipient")+'="'+esc(user.id)+'" aria-label="إزالة">×</button></span>').join(""):'<span class="communication-empty-selection">'+(label==="مستثنى"?"لم يتم تحديد أي استثناء.":"لم يتم اختيار أي مستخدم بعد.")+'</span>';
  }
  function renderRecipientResults(users,message,hostId,excluded=false){
    const host=$(hostId);if(!host)return;
    if(message){host.textContent=message;return;}
    if(!users.length){host.textContent="لا توجد نتائج مطابقة.";return;}
    const collection=excluded?excludedRecipients:selectedRecipients;
    users=users.filter(user=>user.role!=="admin");
    host.innerHTML=users.map(user=>{const chosen=collection.has(user.id),kind=user.account_type==="patient"?"مريض":user.account_type==="professional"?"مختص":"حساب";
      return '<button type="button" class="communication-recipient-result'+(chosen?' selected':'')+'" data-'+(excluded?"add-excluded":"add-recipient")+'="'+esc(user.id)+'" aria-pressed="'+String(chosen)+'"><span class="communication-recipient-result-check">'+(chosen?'✓':'+')+'</span><span class="communication-recipient-result-info"><strong>'+esc(user.full_name||"بدون اسم")+'</strong><small>'+esc(user.email||user.phone||"لا توجد وسيلة اتصال")+'</small></span><span class="communication-recipient-account">'+kind+'</span></button>';
    }).join("");
  }
  async function searchAccounts(inputId,resultsId,excluded=false){
    const term=$(inputId).value.trim(),sequence=++searchSequence;
    if(term.length<2){renderRecipientResults([],"اكتب حرفين على الأقل لبدء البحث.",resultsId,excluded);return;}
    const safeTerm=term.replace(/[,%()]/g," ").trim();if(!safeTerm){renderRecipientResults([],"أدخل اسمًا أو بريدًا أو رقم هاتف صالحًا.",resultsId,excluded);return;}
    renderRecipientResults([],"جاري البحث...",resultsId,excluded);
    try{
      const {data,error}=await db.from("profiles").select("id,full_name,email,phone,account_type,role").neq("role","admin").or("full_name.ilike.%"+safeTerm+"%,email.ilike.%"+safeTerm+"%,phone.ilike.%"+safeTerm+"%").order("full_name",{ascending:true}).limit(20);
      if(error)throw error;
      if(sequence!==searchSequence)return;
      renderRecipientResults(data||[],null,resultsId,excluded);
    }catch(error){console.error("Communication account search failed:",error);if(sequence===searchSequence)renderRecipientResults([],"تعذر البحث عن المستخدمين. تحقق من الاتصال والصلاحيات.",resultsId,excluded);}
  }
  function searchRecipients(){return searchAccounts("communicationRecipientSearch","communicationRecipientResults",false);}
  function searchExcludedRecipients(){return searchAccounts("communicationExclusionSearch","communicationExclusionResults",true);}
  function scheduleRecipientSearch(){clearTimeout(searchTimer);searchTimer=setTimeout(searchRecipients,250);}
  function scheduleExclusionSearch(){clearTimeout(searchTimer);searchTimer=setTimeout(searchExcludedRecipients,250);}
  async function loadCoupons(){
    const select=$("communicationCoupon");
    const [books,subscriptions]=await Promise.all([
      db.from("book_coupons").select("id,code,title,discount_type,discount_value,starts_at,expires_at,max_uses").eq("is_active",true).order("created_at",{ascending:false}),
      db.from("subscription_coupons").select("id,code,title,discount_type,discount_value,starts_at,expires_at,max_uses").eq("is_active",true).order("created_at",{ascending:false})
    ]);
    if(books.error)throw new Error("تعذر تحميل كوبونات الكتب: "+books.error.message);
    if(subscriptions.error)throw new Error("تعذر تحميل كوبونات الاشتراكات: "+subscriptions.error.message);
    const now=Date.now(),isValid=c=>(!c.starts_at||new Date(c.starts_at).getTime()<=now)&&(!c.expires_at||new Date(c.expires_at).getTime()>now);
    const bookCoupons=(books.data||[]).filter(isValid),subscriptionCoupons=(subscriptions.data||[]).filter(isValid);
    const option=c=>'<option value="'+c.kind+':'+esc(c.id)+'">'+esc(c.code)+' — '+esc(c.title||"كوبون")+' ('+(c.discount_type==="percent"?Number(c.discount_value).toLocaleString("ar-EG")+"%":c.discount_type==="final_price"?"سعر نهائي "+Number(c.discount_value).toLocaleString("ar-EG")+" ج":"خصم "+Number(c.discount_value).toLocaleString("ar-EG")+" ج")+')</option>';
    select.innerHTML='<option value="">بدون كوبون</option>'+
      (bookCoupons.length?'<optgroup label="كوبونات الكتب">'+bookCoupons.map(c=>option({...c,kind:"book"})).join("")+'</optgroup>':'')+
      (subscriptionCoupons.length?'<optgroup label="كوبونات الاشتراكات">'+subscriptionCoupons.map(c=>option({...c,kind:"subscription"})).join("")+'</optgroup>':'');
    if(!bookCoupons.length&&!subscriptionCoupons.length)select.innerHTML='<option value="">لا توجد كوبونات نشطة وصالحة حاليًا</option>';
  }
  async function loadHistory(){
    const state=$("communicationHistoryState"),host=$("communicationHistory");
    state.textContent="جاري تحميل السجل...";host.replaceChildren();historyById.clear();
    const {data,error}=await db.from("admin_communication_campaigns")
      .select("id,title,body,audience,event_type,coupon_type,coupon_code_snapshot,recipient_count,sent_at,updated_at")
      .order("sent_at",{ascending:false}).limit(50);
    if(error)throw error;
    if(!data?.length){state.textContent="لا توجد إشعارات مرسلة حتى الآن.";return;}
    const labels={all:"كل المستخدمين",active_subscribers:"المشتركون النشطون",professionals:"المختصون",patients:"المرضى",selected_users:"أشخاص محددون"};
    data.forEach(item=>historyById.set(item.id,item));
    host.innerHTML=data.map(item=>{
      const couponLabel=item.coupon_type==="book"?" · كوبون كتب: "+esc(item.coupon_code_snapshot||""):
        item.coupon_type==="subscription"?" · كوبون اشتراك: "+esc(item.coupon_code_snapshot||""):" · إشعار";
      const editedLabel=item.updated_at?" · تم التعديل "+esc(new Date(item.updated_at).toLocaleString("ar-EG")):"";
      return '<article class="communication-history-item" data-campaign-id="'+esc(item.id)+'">'+
        '<strong>'+esc(item.title)+'</strong><p>'+esc(item.body)+'</p>'+
        '<small>'+esc(labels[item.audience]||item.audience)+' · '+Number(item.recipient_count).toLocaleString("ar-EG")+' مستلم · '+esc(new Date(item.sent_at).toLocaleString("ar-EG"))+couponLabel+editedLabel+'</small>'+
        '<div class="communication-history-actions">'+
          '<button type="button" class="communication-history-action communication-history-edit" data-communication-edit="'+esc(item.id)+'"><i class="fa-solid fa-pen"></i> تعديل</button>'+
          '<button type="button" class="communication-history-action communication-history-delete" data-communication-delete="'+esc(item.id)+'"><i class="fa-solid fa-trash"></i> حذف</button>'+
        '</div></article>';
    }).join("");
    state.textContent="آخر "+data.length.toLocaleString("ar-EG")+" حملة";
  }
  function openCampaignEditor(id){
    const item=historyById.get(id),dialog=$("communicationEditDialog");
    if(!item||!dialog){$("communicationHistoryState").textContent="تعذر فتح الإشعار؛ حدّث السجل وحاول مجددًا.";return;}
    $("communicationEditTitle").value=item.title;
    $("communicationEditBody").value=item.body;
    $("communicationEditState").textContent="";
    $("communicationEditNote").textContent=item.coupon_code_snapshot
      ?"الجمهور والكوبون ثابتان. يجب الاحتفاظ بسطر «كود الخصم: "+item.coupon_code_snapshot+"» كما هو."
      :"يمكن تعديل العنوان والنص فقط؛ الجمهور وتاريخ الإرسال لا يتغيران.";
    dialog.dataset.campaignId=id;
    dialog.showModal();
    $("communicationEditTitle").focus();
  }
  async function saveCampaignEdit(event){
    event.preventDefault();
    if(historyActionBusy)return;
    const dialog=$("communicationEditDialog"),id=dialog.dataset.campaignId;
    const title=$("communicationEditTitle").value.trim(),body=$("communicationEditBody").value.trim();
    if(title.length<3||title.length>160||!body||body.length>500){$("communicationEditState").textContent="تحقق من العنوان (3–160 حرفًا) والنص (1–500 حرف).";return;}
    const button=$("communicationEditSave");historyActionBusy=true;button.disabled=true;
    $("communicationEditState").textContent="جاري حفظ التعديل ومزامنته مع المستلمين...";
    try{
      const {data,error}=await db.rpc("admin_update_communication_campaign",{p_campaign_id:id,p_title:title,p_body:body});
      if(error)throw error;
      if(!data?.success)throw new Error("لم يؤكد النظام حفظ التعديل.");
      dialog.close();
      try{
        await loadHistory();
        $("communicationHistoryState").textContent="تم تعديل الإشعار وتحديث "+Number(data.updated_notifications||0).toLocaleString("ar-EG")+" إشعار لدى المستلمين.";
      }catch(refreshError){
        console.error("Communication history refresh after update failed:",refreshError);
        $("communicationHistoryState").textContent="تم حفظ التعديل، لكن تعذر تحديث عرض السجل. اضغط تحديث السجل.";
      }
    }catch(error){
      console.error("Communication campaign update failed:",error);
      $("communicationEditState").textContent=error?.message||"تعذر تعديل الإشعار.";
    }finally{historyActionBusy=false;button.disabled=false;}
  }
  async function deleteCampaign(id){
    if(historyActionBusy)return;
    const item=historyById.get(id);if(!item)return;
    if(!window.DPConfirm?.ask){$("communicationHistoryState").textContent="نافذة التأكيد غير متاحة؛ أعد تحميل الصفحة.";return;}
    const confirmed=await window.DPConfirm.ask({
      title:"حذف الإشعار المرسل؟",
      message:"سيُحذف الإشعار من صناديق المستلمين ويُزال من سجل التواصل. سيظل سجل تدقيقي داخلي للعملية. إذا كانت الحملة قد نشرت إعلانًا أيضًا، فلن يُحذف الإعلان من قسم الإعلانات.",
      confirmText:"حذف الإشعار",
      variant:"danger"
    });
    if(confirmed!==true)return;
    historyActionBusy=true;
    $("communicationHistoryState").textContent="جاري حذف الإشعار من المستلمين...";
    try{
      const {data,error}=await db.rpc("admin_delete_communication_campaign",{p_campaign_id:id});
      if(error)throw error;
      if(!data?.success)throw new Error("لم يؤكد النظام حذف الإشعار.");
      try{
        await loadHistory();
        $("communicationHistoryState").textContent="تم حذف الإشعار من "+Number(data.deleted_notifications||0).toLocaleString("ar-EG")+" صندوق إشعارات.";
      }catch(refreshError){
        console.error("Communication history refresh after deletion failed:",refreshError);
        $("communicationHistoryState").textContent="تم الحذف، لكن تعذر تحديث عرض السجل. اضغط تحديث السجل.";
      }
    }catch(error){
      console.error("Communication campaign deletion failed:",error);
      $("communicationHistoryState").textContent=error?.message||"تعذر حذف الإشعار.";
    }finally{historyActionBusy=false;}
  }
  async function load(){
    try{await loadCoupons();renderRecipientResults([],"اكتب حرفين على الأقل لبدء البحث.");}
    catch(error){console.error("Communication center load failed:",error);setState("تعذر تحميل إعدادات النشر: "+(error?.message||"خطأ غير معروف"));}
  }
  async function publish(event){
    event.preventDefault();if(busy)return;
    const form=$("communicationCampaignForm");if(!form.reportValidity())return;
    const mode=$("communicationPublishMode").value,title=$("communicationTitle").value.trim(),body=$("communicationBody").value.trim();
    const hasNotice=mode!=="announcement",hasAnnouncement=mode!=="notification",audience=$("communicationAudience").value;
    const couponSelection=hasNotice?($("communicationCoupon").value||""):"";
    const couponParts=couponSelection?couponSelection.split(":"):[];
    const couponType=couponParts.length===2&&["book","subscription"].includes(couponParts[0])?couponParts[0]:null;
    const couponId=couponType?couponParts[1]:null;
    if(couponSelection&&!couponId){setState("اختيار الكوبون غير صالح. حدّث القائمة وحاول مرة أخرى.");return;}
    const recipientIds=hasNotice&&audience==="selected_users"?[...selectedRecipients.keys()]:null;
    const excludedRecipientIds=hasNotice&&excludedRecipients.size?[...excludedRecipients.keys()]:null;
    if(recipientIds&&excludedRecipientIds&&recipientIds.some(id=>excludedRecipients.has(id))){setState("لا يمكن استثناء مستخدم تم اختياره ضمن الجمهور المحدد نفسه.");return;}
    const priority=Number($("communicationPriority").value),expiryValue=$("communicationExpiry").value;
    const expiresAt=expiryValue?new Date(expiryValue+"T23:59:59").toISOString():null;
    if(hasNotice&&body.length>500){setState("نص الإشعار يجب ألا يتجاوز 500 حرف.");return;}
    if(hasAnnouncement&&(title.length>140||body.length>5000)){setState("عنوان الإعلان 140 حرفًا كحد أقصى، والمحتوى 5000 حرف.");return;}
    if(hasAnnouncement&&(!Number.isInteger(priority)||priority<0||priority>100)){setState("أولوية الإعلان يجب أن تكون رقمًا صحيحًا من 0 إلى 100.");return;}
    if(hasNotice&&audience==="selected_users"&&!recipientIds.length){setState("اختر مستخدمًا واحدًا على الأقل.");return;}
    if(expiresAt&&new Date(expiresAt)<=new Date()){setState("تاريخ انتهاء الإعلان يجب أن يكون في المستقبل.");return;}
    const button=$("communicationSend");busy=true;button.disabled=true;setState("");
    try{
      if(!window.DPConfirm?.ask)throw new Error("نافذة التأكيد غير متاحة؛ أعد تحميل الصفحة.");
      const audienceLabel=audience==="selected_users"?recipientIds.length+" مستخدم محدد":({all:"كل المستخدمين",active_subscribers:"المشتركون النشطون",professionals:"المختصون",patients:"المرضى"}[audience]);
      const confirmed=await window.DPConfirm.ask({title:"تأكيد "+modes[mode],message:mode==="both"?"سيُنشر الإعلان وتُرسل نسخة إشعار إلى "+audienceLabel+" ضمن معاملة واحدة.":mode==="announcement"?"سيظهر الإعلان في الصفحة الرئيسية للجمهور المحدد.":"سيُرسل الإشعار إلى "+audienceLabel+".",confirmText:"تأكيد النشر"});
      if(confirmed!==true)return;
      const {data,error}=await db.rpc("admin_publish_communication",{p_mode:mode,p_title:title,p_body:body,p_notification_audience:hasNotice?audience:null,p_recipient_ids:recipientIds,p_excluded_recipient_ids:excludedRecipientIds,p_coupon_id:couponId,p_coupon_type:couponType,p_announcement_audience:hasAnnouncement?$("communicationAnnouncementAudience").value:null,p_announcement_type:hasAnnouncement?$("communicationAnnouncementType").value:null,p_announcement_priority:hasAnnouncement?priority:null,p_announcement_expires_at:hasAnnouncement?expiresAt:null});
      if(error)throw error;if(!data?.success)throw new Error("لم يؤكد النظام اكتمال عملية النشر.");
      const pieces=[];if(data.announcement_id)pieces.push("نُشر الإعلان");if(data.recipient_count!==undefined&&hasNotice)pieces.push("أُرسل الإشعار إلى "+Number(data.recipient_count).toLocaleString("ar-EG")+" حساب");
      setState(pieces.join("، ")+" بنجاح.");form.reset();selectedRecipients.clear();$("communicationPublishMode").value="notification";$("communicationAudience").value="all";$("communicationRecipientSearch").value="";syncMode();syncAudience();renderRecipientResults([],"اكتب حرفين على الأقل لبدء البحث.");
      await Promise.all([loadHistory(),new Promise(resolve=>{const refresh=$("refreshAnnouncementsBtn");if(refresh){refresh.click();window.setTimeout(resolve,0);}else resolve();})]);
    }catch(error){console.error("Unified communication publishing failed:",error);setState(error?.message||"تعذر إتمام النشر.");}
    finally{busy=false;button.disabled=false;syncMode();}
  }
  function openAnnouncementComposer(){
    $("communicationPublishMode").value="announcement";syncMode();
    $("communicationComposeTitle")?.scrollIntoView({behavior:"smooth",block:"center"});
    $("communicationTitle")?.focus();
  }
  $("communicationPublishMode")?.addEventListener("change",syncMode);
  $("communicationAudience")?.addEventListener("change",syncAudience);
  $("communicationRecipientSearch")?.addEventListener("input",scheduleRecipientSearch);
  $("communicationExclusionSearch")?.addEventListener("input",scheduleExclusionSearch);
  $("communicationRecipientResults")?.addEventListener("click",event=>{
    const button=event.target.closest("[data-add-recipient]");if(!button)return;const id=button.dataset.addRecipient;
    if(selectedRecipients.has(id))selectedRecipients.delete(id);else{
      if(selectedRecipients.size>=500){setState("يمكن اختيار 500 مستخدم كحد أقصى.");return;}
      const label=button.querySelector("strong")?.textContent||"",detail=button.querySelector("small")?.textContent||"",account=button.querySelector(".communication-recipient-account")?.textContent||"";
      selectedRecipients.set(id,{id,full_name:label,email:detail,account_type:account==="مريض"?"patient":account==="مختص"?"professional":null});
    }searchRecipients();renderSelectedRecipients();
  });
  $("communicationSelectedRecipients")?.addEventListener("click",event=>{const button=event.target.closest("[data-remove-recipient]");if(!button)return;selectedRecipients.delete(button.dataset.removeRecipient);renderSelectedRecipients();searchRecipients();});
  $("communicationRecipientResults")?.addEventListener("click",event=>{
    const button=event.target.closest("[data-add-recipient]");if(!button)return;const id=button.dataset.addRecipient;
    if(selectedRecipients.has(id))selectedRecipients.delete(id);else{
      if(selectedRecipients.size>=500){setState("يمكن اختيار 500 مستخدم كحد أقصى.");return;}
      const label=button.querySelector("strong")?.textContent||"",detail=button.querySelector("small")?.textContent||"",account=button.querySelector(".communication-recipient-account")?.textContent||"";
      selectedRecipients.set(id,{id,full_name:label,email:detail,account_type:account==="مريض"?"patient":account==="مختص"?"professional":null});
    }searchRecipients();renderSelectedRecipients();
  });
  $("communicationExclusionResults")?.addEventListener("click",event=>{
    const button=event.target.closest("[data-add-excluded]");if(!button)return;const id=button.dataset.addExcluded;
    if(excludedRecipients.has(id))excludedRecipients.delete(id);else{
      if(excludedRecipients.size>=500){setState("يمكن استثناء 500 مستخدم كحد أقصى.");return;}
      const label=button.querySelector("strong")?.textContent||"",detail=button.querySelector("small")?.textContent||"",account=button.querySelector(".communication-recipient-account")?.textContent||"";
      excludedRecipients.set(id,{id,full_name:label,email:detail,account_type:account==="مريض"?"patient":account==="مختص"?"professional":null});
    }searchExcludedRecipients();renderExcludedRecipients();
  });
  $("communicationExcludedRecipients")?.addEventListener("click",event=>{
    const button=event.target.closest("[data-remove-excluded]");if(!button)return;excludedRecipients.delete(button.dataset.removeExcluded);renderExcludedRecipients();searchExcludedRecipients();
  });
  $("communicationCampaignForm")?.addEventListener("submit",publish);
  $("communicationRefresh")?.addEventListener("click",()=>loadHistory().catch(error=>{$("communicationHistoryState").textContent="تعذر تحديث السجل.";console.error(error);}));
  $("communicationHistory")?.addEventListener("click",event=>{
    const edit=event.target.closest("[data-communication-edit]");
    if(edit){openCampaignEditor(edit.dataset.communicationEdit);return;}
    const remove=event.target.closest("[data-communication-delete]");
    if(remove)void deleteCampaign(remove.dataset.communicationDelete);
  });
  $("communicationEditForm")?.addEventListener("submit",saveCampaignEdit);
  $("communicationEditCancel")?.addEventListener("click",()=>$("communicationEditDialog").close());
  $("communicationEditDialog")?.addEventListener("click",event=>{
    if(event.target===$("communicationEditDialog"))$("communicationEditDialog").close();
  });
  window.DPAdminCommunication={load,loadHistory,openAnnouncementComposer};
  syncMode();syncAudience();
  renderRecipientResults([],"اكتب حرفين على الأقل لبدء البحث.","communicationRecipientResults");
  renderRecipientResults([],"اكتب حرفين على الأقل لبدء البحث.","communicationExclusionResults",true);
})();