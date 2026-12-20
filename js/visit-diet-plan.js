/* =========================================================

 * GRAM-BASED DIET PLAN MODULE
 * Kept isolated in its own IIFE to protect its internal state.
 * ========================================================= */

/* Diet-plan module. Kept isolated in an IIFE to avoid global collisions. */
(function(){

let sb=null;
function getSupabaseClient(){
 const client=window.DietPlannerAccess?.supabaseClient;
 if(!client)throw new Error('خدمة الاتصال بقاعدة البيانات غير جاهزة. تحقق من تحميل auth-access.js ومكتبة Supabase ثم أعد المحاولة.');
 sb=client;
 return client;
}
const params=new URLSearchParams(location.search);
const initialUrlPatientId=params.get('patient_id') || params.get('id');
let initialUrlPlanId=params.get('plan_id');
let isNewPlan=params.get('new_plan')==='1';
let patientId=initialUrlPatientId;
let activePlanStartDate=null, activePlanName=null;

let activeCloudPlanId=null, patientInfo={}, foodDatabase=[], foodById=new Map(), daysData=[], savedDaysData=[], dayEditModes={};
const savingDayIds=new Set();
let daySaveQueue=Promise.resolve();
let fixedMealsDatabase=[], fixedMealsTargetDayId=null, targetMealDayId=null;
let fixedMealsLoadPromise=null, foodsLoadPromise=null, foodsFullyLoaded=false;
const FIXED_DIET_CACHE_V2='fixed-diet-cache-v2';
const FIXED_DIET_CACHE_TTL=5*60*1000;

function num(v){return Number.isFinite(Number(v))?Number(v):0;}
function cloneDays(v){try{return JSON.parse(JSON.stringify(v||[]));}catch{return[];}}
function showToast(msg,type='success'){
 const c=document.getElementById('dietPlanToastContainer'); if(!c)return;
 const t=document.createElement('div'); t.className=(type==='error'?'bg-rose-600':'bg-emerald-600')+' text-white font-bold text-xs px-4 py-3 rounded-xl shadow-lg';
 t.innerHTML='<i class="fa-solid '+(type==='error'?'fa-circle-exclamation':'fa-circle-check')+'"></i> <span class="mr-2">'+escapeHtml(msg)+'</span>';
 c.appendChild(t); setTimeout(()=>t.remove(),3000);
}
function openConfirmModal(title,text,callback){
 if(typeof callback!=="function")return;
 void window.DPConfirm?.ask({title,message:text,confirmText:"تأكيد",variant:"danger"}).then(confirmed=>{if(confirmed)return callback();});
}
function closeConfirmModal(){window.DPConfirm?.close?.();}
function scaleHouseholdMeasure(measure,grams){return window.DietPlannerDietBuilder.scaleHouseholdMeasure(measure,grams)}
function formatHouseholdNumber(v){return window.DietPlannerDietBuilder.formatHouseholdNumber(v)}

async function currentUser(){return await window.DietPlannerAccess?.getCurrentUser?.()||null;}
async function canWriteVisitData(){
  const user=await currentUser();
  if(!user || window.DietPlannerPatientProfileAccess?.canManagePatientCare?.() !== true) return false;
  return (await window.DietPlannerAccess?.hasActiveSubscription?.(user.id)) === true;
}

async function loadPatient(){
 const user=await currentUser();
 if(!user){location.href='index.html';return false;}
 const resolvedPatientId=patientId||window.currentPatientId;
 if(!resolvedPatientId){showToast('لم يتم تحديد المريض','error');return false;}
 const {data:p,error}=await sb.from('patients').select('user_id,energy_target_calories,energy_target_protein,energy_target_carb,energy_target_fat').eq('id',resolvedPatientId).maybeSingle();
 const role=await window.DietPlannerAccess?.getUserRole?.(user.id);
  const hasCareManagementAccess = window.DietPlannerPatientProfileAccess?.canManagePatientCare?.() === true;
  if(error||!p||(p.user_id!==user.id&&role!=='admin'&&!hasCareManagementAccess)){showToast('تعذر تحميل ملف المريض أو لا تملك صلاحية الوصول إليه','error');return false;}
 window.currentPatientId=resolvedPatientId; patientId=resolvedPatientId;
 patientInfo={...p,targetCal:p.energy_target_calories??'',targetPro:p.energy_target_protein??'',targetCarb:p.energy_target_carb??'',targetFat:p.energy_target_fat??''};
 return true;
}

async function loadFoods(options={}){
 const ids=Array.isArray(options.ids)?[...new Set(options.ids.map(String).filter(Boolean))]:null;
 const isFullLoad=!ids;

 if(isFullLoad && foodsFullyLoaded)return true;
 if(foodsLoadPromise){
  await foodsLoadPromise;
  if(isFullLoad&&!foodsFullyLoaded)return loadFoods(options);
  return true;
 }

 foodsLoadPromise=(async()=>{
  let query=sb.from('foods').select('id,name_ar,name_en,is_custom,household,kcal,protein,carb,fat,sodium,potassium,phosphorus').order('name_ar',{ascending:true});
  if(ids?.length)query=query.in('id',ids);
  else if(ids){
   foodDatabase=[];
   return true;
  }

  const {data,error}=await query;
  if(error){
   console.error('Foods load failed:',error);
   showToast('تعذر تحميل مكتبة الأغذية','error');
   return false;
  }

  const rows=data||[];
  const mapped=rows.map(f=>({
   id:String(f.id),
   name:String(f.name_ar??'').trim(),
   name_en:String(f.name_en??'').trim(),
   is_custom:Boolean(f.is_custom),
   household:f.household||'',
   calories:Number(f.kcal||0),
   protein:Number(f.protein||0),
   carbs:Number(f.carb||0),
   fat:Number(f.fat||0),
   sodium:Number(f.sodium||0),
   potassium:Number(f.potassium||0),
   phosphorus:Number(f.phosphorus||0)
  }));

  if(isFullLoad){
   foodDatabase=mapped;
   foodsFullyLoaded=true;
   foodById=new Map(mapped.map(food=>[String(food.id),food]));
  }else{
   const existing=new Map(foodDatabase.map(f=>[String(f.id),f]));
   mapped.forEach(f=>existing.set(String(f.id),f));
   foodDatabase=[...existing.values()];
   foodById=new Map(foodDatabase.map(food=>[String(food.id),food]));
  }

  console.info(`Foods loaded: ${mapped.length}${isFullLoad?' (full library)':' (plan references)'}`);
  return true;
 })().finally(()=>{foodsLoadPromise=null;});

 return foodsLoadPromise;
}

async function ensureAllFoods(){
 return loadFoods();
}

async function loadPlan(shouldRender=true){
  if(isNewPlan && !initialUrlPlanId){
    activeCloudPlanId=null; activePlanStartDate=null; activePlanName=null;
    daysData=[]; savedDaysData=[];
    patientInfo.targetCal=patientInfo.energy_target_calories??'';
    patientInfo.targetPro=patientInfo.energy_target_protein??'';
    patientInfo.targetCarb=patientInfo.energy_target_carb??'';
    patientInfo.targetFat=patientInfo.energy_target_fat??'';
    if(shouldRender)renderDays();
    return;
  }
  let query=sb.from('nutrition_plans').select('id,patient_id,plan_name,start_date,target_fluid,notes,created_at,updated_at')
    .eq('patient_id',window.currentPatientId||patientId);
  if(initialUrlPlanId) query=query.eq('id',initialUrlPlanId);
  else query=query.eq('plan_name','الخطة الغذائية باستخدام الجرامات');
  const {data:plans,error:plansError}=await query.order('updated_at',{ascending:false}).order('created_at',{ascending:false}).limit(1);
  if(plansError)throw plansError;
  const plan=plans?.[0];
  if(!plan){daysData=[];savedDaysData=[];activeCloudPlanId=null;activePlanStartDate=null;activePlanName=null;if(shouldRender)renderDays();return;}
  activeCloudPlanId=plan.id; activePlanStartDate=plan.start_date||null;
  activePlanName=plan.plan_name||'الخطة الغذائية باستخدام الجرامات';
  if(activePlanName.includes('البدائل')){
    throw new Error('هذه الخطة مخصصة للبدائل وليست خطة الجرامات.');
  }
  patientInfo.targetCal=patientInfo.energy_target_calories??'';
  patientInfo.targetPro=patientInfo.energy_target_protein??'';
  patientInfo.targetCarb=patientInfo.energy_target_carb??'';
  patientInfo.targetFat=patientInfo.energy_target_fat??'';

  const {data:dayRows,error:daysError}=await sb.from('plan_days')
    .select('id,plan_id,day_number,day_name,notes')
    .eq('plan_id',plan.id)
    .order('day_number',{ascending:true});
  if(daysError)throw daysError;

  const ids=(dayRows||[]).map(x=>x.id);
  let meals=[];
  if(ids.length){
    const {data:mealRows,error:mealsError}=await sb.from('plan_meals')
      .select('id,day_id,meal_order,meal_name')
      .in('day_id',ids)
      .order('meal_order',{ascending:true});
    if(mealsError)throw mealsError;
    meals=mealRows||[];
  }

  const mids=meals.map(x=>x.id);
  let items=[];
  if(mids.length){
    const {data:itemRows,error:itemsError}=await sb.from('plan_items')
      .select('id,meal_id,food_id,quantity_g,notes')
      .in('meal_id',mids)
      .order('item_order',{ascending:true})
      .order('id',{ascending:true});
    if(itemsError)throw itemsError;
    items=itemRows||[];
  }
  const mealsByDay=new Map();
  const itemsByMeal=new Map();
  meals.forEach(meal=>{const group=mealsByDay.get(meal.day_id)||[];group.push(meal);mealsByDay.set(meal.day_id,group);});
  items.forEach(item=>{const group=itemsByMeal.get(item.meal_id)||[];group.push(item);itemsByMeal.set(item.meal_id,group);});
  daysData=(dayRows||[]).map(d=>({id:d.id,planId:d.plan_id,title:d.day_name||`اليوم ${d.day_number}`,notes:d.notes||'',meals:(mealsByDay.get(d.id)||[]).map(m=>({id:m.id,name:m.meal_name||'وجبة',description:'',items:(itemsByMeal.get(m.id)||[]).map(i=>({itemId:i.id,foodId:String(i.food_id),grams:Number(i.quantity_g)||0,...(i.notes!=null?{notes:i.notes}:{})}))}))}));
  savedDaysData=cloneDays(daysData); dayEditModes={}; if(shouldRender)renderDays();
}

function getPlanFoodIds(){
 const ids=new Set();
 daysData.forEach(day=>(day.meals||[]).forEach(meal=>(meal.items||[]).forEach(item=>{
  if(item.foodId)ids.add(String(item.foodId));
 })));
 return [...ids];
}

function isDayEditing(id){return!!dayEditModes[String(id)];}
function setDayEditMode(id,editing){
 dayEditModes[String(id)]=!!editing;
 const card=document.querySelector(`[data-day-id="${CSS.escape(String(id))}"]`);
  if(!card)return;
 card.classList.toggle('day-locked',!editing);
 card.querySelectorAll('input,select,textarea').forEach(e=>e.disabled=!editing);
 card.querySelectorAll('button').forEach(b=>{if(b.classList.contains('day-action-always')||b.matches('.day-edit-btn,.day-add-meal-btn,.day-fixed-meal-btn,.day-meal-select'))return;b.disabled=!editing;});
 const e=card.querySelector('.day-edit-btn'),s=card.querySelector('.day-save-btn'); if(e)e.disabled=editing||savingDayIds.has(String(id));if(s){s.disabled=!editing||savingDayIds.has(String(id));s.textContent=savingDayIds.has(String(id))?'جارٍ الحفظ...':'حفظ';}
}
function editDay(id){if(daysData.find(d=>String(d.id)===String(id)))setDayEditMode(id,true);}
function saveDay(id){
 // A new plan/day has no database ID until its first RPC completes.
 // Serialize writes so parallel clicks cannot all try to allocate it.
 const task=daySaveQueue.then(()=>saveDayNow(id),()=>saveDayNow(id));
 daySaveQueue=task.catch(()=>{});
 return task;
}

async function saveDayNow(id){
 const dayKey=String(id);
 if(savingDayIds.has(dayKey))return;
 const day=daysData.find(item=>String(item.id)===dayKey);
 if(!day||!isDayEditing(id))return;

 const card=document.querySelector(`[data-day-id="${CSS.escape(dayKey)}"]`);
 const saveButton=card?.querySelector('.day-save-btn');
 savingDayIds.add(dayKey);
 if(saveButton){
  saveButton.disabled=true;
  saveButton.textContent='جارٍ الحفظ...';
  saveButton.setAttribute('aria-busy','true');
 }

 try{
  if(!(window.currentPatientId||patientId))throw new Error('لم يتم تحديد المريض');
  if(!(await canWriteVisitData()))throw new Error('حفظ الخطة الغذائية متاح أثناء الاشتراك المدفوع فقط');

  const user=await currentUser();
  if(!user)throw new Error('تعذر التحقق من المستخدم الحالي');

  const missingFoods=[];
  (day.meals||[]).forEach(meal=>(meal.items||[]).forEach(item=>{
   if(item.foodId&&!foodById.has(String(item.foodId)))missingFoods.push(String(item.foodId));
  }));
  if(missingFoods.length)throw new Error('أصناف غير موجودة في مكتبة الأغذية: '+[...new Set(missingFoods)].join(', '));

  const dayPlanId=day.planId||null;
  if(isPersistedDayId(day.id)&&!dayPlanId)throw new Error('تعذر تحديد الخطة المالكة لهذا اليوم. أعد فتح الخطة ثم حاول الحفظ.');
  if(dayPlanId&&activeCloudPlanId&&String(dayPlanId)!==String(activeCloudPlanId))throw new Error('تغيّر سياق الخطة أثناء التعديل. أعد فتح اليوم من قائمة الخطط قبل الحفظ.');
  const planData={
   id:dayPlanId,
   patient_id:window.currentPatientId||patientId,
   plan_name:activePlanName||'الخطة الغذائية باستخدام الجرامات',
   start_date:activePlanStartDate||new Date().toISOString().slice(0,10),
   notes:null
  };

  const {data,error}=await sb.rpc('save_nutrition_plan_day',{
   p_plan:planData,
   p_day:serializePlanDay(day)
  });
  if(error)throw error;
  if(!data?.plan_id||!data?.day_id)throw new Error('لم تُرجع قاعدة البيانات معرّفات اليوم المحفوظ');

  const newId=String(data.day_id);
  activeCloudPlanId=data.plan_id;
  activePlanName=planData.plan_name;
  day.planId=data.plan_id;
  day.id=newId;

  if(activeDayDetailsId===dayKey)activeDayDetailsId=newId;
  delete dayEditModes[dayKey];
  dayEditModes[newId]=false;

  const savedDay=cloneDays([day])[0];
  const savedIndex=savedDaysData.findIndex(item=>String(item.id)===newId||String(item.id)===dayKey);
  if(savedIndex>=0)savedDaysData[savedIndex]=savedDay;
  else savedDaysData.push(savedDay);

  renderDays();
  window.dispatchEvent(new CustomEvent('dp-nutrition-plan-content-changed',{detail:{planId:activeCloudPlanId}}));
  showToast('تم حفظ هذا اليوم فقط بنجاح');
 }catch(error){
  console.error('Single day save failed:',error);
  showToast(error?.message||'تعذر حفظ هذا اليوم','error');
 }finally{
  savingDayIds.delete(dayKey);
  if(saveButton?.isConnected){
   saveButton.disabled=!isDayEditing(dayKey);
   saveButton.textContent='حفظ';
   saveButton.removeAttribute('aria-busy');
  }
 }
}
async function addNewDay(){
 // The tab initializes asynchronously. Waiting here prevents the first click
 // from racing with loadPlan(), which could otherwise replace the new local day.
 if(!(await init()))return;

 const n=daysData.length+1,stamp=Date.now();
 const day={
  id:'d_'+stamp,
  planId:activeCloudPlanId,
  title:`اليوم ${n}`,
  notes:'',
  meals:[
   {id:'m_'+stamp+'_1',name:'وجبة الإفطار',items:[]},
   {id:'m_'+stamp+'_2',name:'وجبة الغداء',items:[]},
   {id:'m_'+stamp+'_3',name:'وجبة العشاء',items:[]}
  ]
 };

 daysData.push(day);
 dayEditModes[String(day.id)]=true;
 activeDayDetailsId=String(day.id);
 renderDays();
 showToast(`تمت إضافة اليوم ${n} — اضغط حفظ لتخزينه`);
}
function duplicateDay(id){
 const source=daysData.find(d=>String(d.id)===String(id));if(!source)return;
 const stamp=Date.now(),copy=cloneDays([source])[0];
 copy.id='d_'+stamp;copy.title=(source.title||'اليوم')+' — نسخة';
 copy.meals=(copy.meals||[]).map((m,mi)=>({...m,id:'m_'+stamp+'_'+mi,items:(m.items||[]).map((it,ii)=>({...it,itemId:'it_'+stamp+'_'+mi+'_'+ii}))}));
 daysData.push(copy);dayEditModes[String(copy.id)]=true;activeDayDetailsId=String(copy.id);renderDays();showToast('تم نسخ اليوم. عدّل النسخة ثم اضغط حفظ');
}
function updateDayTitle(id,v){const d=daysData.find(x=>String(x.id)===String(id));if(!d||!isDayEditing(id))return;d.title=v;const title=document.querySelector(`[data-day-open="${CSS.escape(String(id))}"] .day-list-title`);if(title)title.textContent=v;}
function updateDayNotes(id,v){const d=daysData.find(x=>String(x.id)===String(id));if(d&&isDayEditing(id))d.notes=v;}
function toggleMealNameEditor(did,mid){
 const day=daysData.find(item=>String(item.id)===String(did));
 if(!day||!isDayEditing(did))return;
 const card=document.querySelector(`[data-meal-id="${CSS.escape(String(mid))}"].day-meal-editor`);
 const input=card?.querySelector('.meal-title-input');
 if(!input)return;
 input.hidden=false;input.focus({preventScroll:true});input.select();
}
function updateMealName(did,mid,v){
 const d=daysData.find(x=>String(x.id)===String(did)),m=d?.meals.find(x=>String(x.id)===String(mid));
 if(!m||!isDayEditing(did))return;
 if(!String(v).trim()){showToast('اسم الوجبة لا يمكن أن يكون فارغًا','error');renderDays();return;}
 if(window.DietPlannerDietBuilder.renameMeal(d.meals,d.meals.indexOf(m),v)){
  const card=document.querySelector(`[data-meal-id="${CSS.escape(String(mid))}"].day-meal-editor`);
  const title=card?.querySelector('.day-meal-title');
  const input=card?.querySelector('.meal-title-input');
  if(title)title.textContent=m.name;
  if(input){input.value=m.name;input.hidden=true;}
 }
}

function deleteDay(id){
 openConfirmModal('حذف اليوم','هل أنت متأكد من حذف هذا اليوم بالكامل؟',async()=>{
  const day=daysData.find(item=>String(item.id)===String(id));
  if(!day)return;

  try{
   if(isPersistedDayId(day.id)){
    const owningPlanId=day.planId||activeCloudPlanId;
    if(!owningPlanId)throw new Error('لم يتم تحديد الخطة المحفوظة لهذا اليوم');
    if(activeCloudPlanId&&String(owningPlanId)!==String(activeCloudPlanId))throw new Error('اليوم لا يتبع الخطة المفتوحة حاليًا. أعد فتح الخطة قبل الحذف.');
    if(!(await canWriteVisitData())){
     showToast('حذف أيام الخطة متاح أثناء الاشتراك المدفوع فقط','error');
     return;
    }
    const {data,error}=await sb.rpc('delete_nutrition_plan_day',{
     p_plan_id:owningPlanId,
     p_day_id:day.id
    });
    if(error)throw error;
    if(data!==true)throw new Error('لم تؤكد قاعدة البيانات حذف اليوم');
   }

   daysData=daysData.filter(item=>String(item.id)!==String(id));
   savedDaysData=savedDaysData.filter(item=>String(item.id)!==String(id));
   delete dayEditModes[String(id)];
   if(activeDayDetailsId===String(id))closeDayDetails();
   renderDays();
   window.dispatchEvent(new CustomEvent('dp-nutrition-plan-content-changed',{detail:{planId:activeCloudPlanId}}));
   showToast('تم حذف هذا اليوم فقط بنجاح');
  }catch(error){
   console.error('Single day delete failed:',error);
   showToast(error?.message||'تعذر حذف هذا اليوم','error');
  }
 });
}

function ensureDietModalPortal(id){
 const modal=document.getElementById(id);
 if(!modal){
  console.error(`Diet plan modal not found: ${id}`);
  showToast('تعذر فتح النافذة المطلوبة. أعد تحميل الصفحة.','error');
  return null;
 }
 if(modal.parentElement!==document.body)document.body.appendChild(modal);
 return modal;
}

function openAddMealModal(id){
 const day=daysData.find(item=>String(item.id)===String(id));
 if(!day)return;
 if(!isDayEditing(day.id))editDay(day.id);
 const modal=ensureDietModalPortal('addMealModal');
 if(!modal)return;
 targetMealDayId=day.id;
 const input=document.getElementById('newMealNameInput');
 if(!input){showToast('حقل اسم الوجبة غير موجود','error');return;}
 input.value='';
 modal.classList.remove('hidden');
 input.focus({preventScroll:true});
}
function closeAddMealModal(){
 const modal=document.getElementById('addMealModal');
 if(modal)modal.classList.add('hidden');
 targetMealDayId=null;
}
function confirmCreateMeal(){const n=document.getElementById('newMealNameInput').value.trim();if(!n){showToast('يرجى كتابة اسم الوجبة','error');return}const d=daysData.find(x=>x.id===targetMealDayId);if(d&&isDayEditing(d.id)){const meal={id:'m_'+Date.now()+'_'+Math.random().toString(36).slice(2),name:n,items:[]};window.DietPlannerDietBuilder.addMeal(d.meals,meal);activeMealDetailsId=String(meal.id);activeDayNotes=false;renderDays();closeAddMealModal();showToast(`تمت إضافة ${n} بنجاح`);}}
function deleteMeal(did,mid){openConfirmModal('حذف الوجبة','هل أنت متأكد من حذف هذه الوجبة بجميع عناصرها؟',()=>{const d=daysData.find(x=>x.id===did);if(d&&isDayEditing(did)){window.DietPlannerDietBuilder.removeMeal(d.meals,d.meals.findIndex(m=>m.id===mid));if(String(activeMealDetailsId)===String(mid))activeMealDetailsId=null;activeDayNotes=false;renderDays();showToast('تم حذف الوجبة بنجاح')}});}

async function openFoodModal(dayId,mealId){
 const day=daysData.find(item=>item.id===dayId),meal=day?.meals.find(item=>item.id===mealId);
 if(!day||!meal||!isDayEditing(dayId))return;
 if(!(await ensureAllFoods()))return;
 const picker=window.DietPlannerFoodPicker;
 if(!picker){showToast('مكوّن اختيار الأغذية غير متاح. أعد تحميل الصفحة.','error');return;}
 picker.open({foods:foodDatabase,title:'إضافة صنف إلى '+(meal.name||'الوجبة'),confirmText:'إضافة للوجبة',grams:100,
  onConfirm:({normalizedFood,grams,notes})=>{
   const targetDay=daysData.find(item=>item.id===dayId),targetMeal=targetDay?.meals.find(item=>item.id===mealId);
   if(!targetDay||!targetMeal||!isDayEditing(targetDay.id))return false;
   window.DietPlannerDietBuilder.addFoodItem(targetDay.meals,targetDay.meals.indexOf(targetMeal),{itemId:'it_'+Date.now()+'_'+Math.random().toString(36).slice(2),foodId:String(normalizedFood.id),grams:Number(grams),notes:notes||''});
   renderDays();showToast('تمت إضافة الصنف بنجاح');return true;
  }
 });
}
const normalizeFoodSearch=value=>{
 const normalize=window.DietPlannerFoodPicker?.normalizeSearch;
 if(typeof normalize!=='function')throw new Error('مكوّن اختيار الأغذية لم يجهز دالة البحث.');
 return normalize(value);
};
const escapeHtml=value=>{
 const escape=window.DPUtils?.escapeHtml;
 if(typeof escape!=='function')throw new Error('أداة تنسيق النصوص DPUtils غير محمّلة.');
 return escape(value);
};

function updateMealItemGrams(did,mid,iid,v){const d=daysData.find(x=>x.id===did),m=d?.meals.find(x=>x.id===mid),it=m?.items.find(x=>x.itemId===iid);if(it&&isDayEditing(did)){window.DietPlannerDietBuilder.updateFoodItem(d.meals,d.meals.indexOf(m),m.items.indexOf(it),{grams:Number(v)||0});renderDays();}}
function updateMealItemNotes(did,mid,iid,v){const d=daysData.find(x=>x.id===did),m=d?.meals.find(x=>x.id===mid),it=m?.items.find(x=>x.itemId===iid);if(it&&isDayEditing(did))window.DietPlannerDietBuilder.updateFoodItem(d.meals,d.meals.indexOf(m),m.items.indexOf(it),{notes:v});}
function deleteFoodItemFromMeal(did,mid,iid){const d=daysData.find(x=>x.id===did),m=d?.meals.find(x=>x.id===mid);if(m&&isDayEditing(did)){window.DietPlannerDietBuilder.removeFoodItem(d.meals,d.meals.indexOf(m),m.items.findIndex(x=>x.itemId===iid));renderDays();}}

function calculateDay(day){return window.DietPlannerDietBuilder.calculateTotals(day?.meals,foodById,{foodIdKey:'foodId',gramsKey:'grams',foodKeys:{kcal:'calories',carb:'carbs'},outputKeys:{kcal:'cal',protein:'pro',carb:'carb',fat:'fat',sodium:'sod',potassium:'pot',phosphorus:'pho'}})}
async function syncFixedMeals(){
 const user=await currentUser();
 if(!user)return;

 const cacheKey=`${FIXED_DIET_CACHE_V2}:${user.id}`;
 const readCache=()=>{
  try{
   const raw=sessionStorage.getItem(cacheKey);
   if(!raw)return null;
   const parsed=JSON.parse(raw);
   if(!parsed || !Number.isFinite(parsed.savedAt) || Date.now()-parsed.savedAt>FIXED_DIET_CACHE_TTL)return null;
   return Array.isArray(parsed.data)?parsed.data:null;
  }catch{return null;}
 };
 const writeCache=data=>{
  try{sessionStorage.setItem(cacheKey,JSON.stringify({savedAt:Date.now(),data}));}catch{}
 };

 const cached=readCache();
 if(cached){
  fixedMealsDatabase=cached;
  return;
 }

 if(fixedMealsLoadPromise)return fixedMealsLoadPromise;
 fixedMealsLoadPromise=(async()=>{
  const [pub,own]=await Promise.all([
   sb.from('diet_templates').select('id,name,description,created_by,target_calories,target_protein,target_carb,target_fat,visibility,created_at').eq('visibility','public').order('created_at',{ascending:false}),
   sb.from('diet_templates').select('id,name,description,created_by,target_calories,target_protein,target_carb,target_fat,visibility,created_at').eq('created_by',user.id).order('created_at',{ascending:false})
  ]);
  if(pub.error||own.error){
   console.error('Fixed diets load failed:',pub.error||own.error);
   fixedMealsDatabase=[];
   return;
  }

  const map=new Map();
  [...(pub.data||[]),...(own.data||[])].forEach(d=>map.set(d.id,d));
  fixedMealsDatabase=[...map.values()]
   .sort((a,b)=>(a.created_by===user.id?0:1)-(b.created_by===user.id?0:1))
   .map(d=>({
    id:d.id,
    name:d.name||'دايت ثابت',
    description:d.description||'',
    created_by:d.created_by,
    target_calories:d.target_calories,
    target_protein:d.target_protein,
    target_carb:d.target_carb,
    target_fat:d.target_fat
   }));
  writeCache(fixedMealsDatabase);
 })();

 try{await fixedMealsLoadPromise;}
 finally{fixedMealsLoadPromise=null;}
}

async function loadFixedDietDetails(dietId){
 const dayResult=await sb.from('diet_template_days')
  .select('id,day_number,day_name')
  .eq('diet_id',dietId)
  .order('day_number',{ascending:true})
  .limit(1);
 if(dayResult.error)throw dayResult.error;
 const day=dayResult.data?.[0];
 if(!day)return null;

 const mealResult=await sb.from('diet_template_meals')
  .select('id,meal_name,meal_order')
  .eq('day_id',day.id)
  .order('meal_order',{ascending:true});
 if(mealResult.error)throw mealResult.error;
 const meals=mealResult.data||[];
 const mealIds=meals.map(m=>m.id);

 let items=[];
 if(mealIds.length){
  const itemResult=await sb.from('diet_template_items')
   .select('id,meal_id,food_id,quantity_g,notes,household_measure')
   .in('meal_id',mealIds)
   .order('item_order',{ascending:true});
  if(itemResult.error)throw itemResult.error;
  items=itemResult.data||[];
 }

 // Group items once instead of scanning the complete item list for every meal.
 const itemsByMeal=new Map();
 items.forEach(item=>{
  const group=itemsByMeal.get(item.meal_id)||[];
  group.push(item);
  itemsByMeal.set(item.meal_id,group);
 });

 return {
  id:dietId,
  meals:meals.map(m=>({
   name:m.meal_name||'وجبة',
   items:(itemsByMeal.get(m.id)||[]).map(i=>({
    foodId:String(i.food_id),
    grams:Number(i.quantity_g)||0,
    notes:i.notes??'',
    household_measure:i.household_measure||''
   }))
  }))
 };
}

function renderFixedMealsList(){
 const list=document.getElementById('fixedMealsList');
 if(!list)return;
 if(list.dataset.applyBound!=='1'){
  list.addEventListener('click',event=>{
   const button=event.target.closest('[data-fixed-diet-index]');
   if(!button||!list.contains(button))return;
   const index=Number(button.dataset.fixedDietIndex);
   if(Number.isInteger(index))window.dietPlan?.applyFixedDiet(index);
  });
  list.dataset.applyBound='1';
 }
 const q=normalizeFoodSearch(document.getElementById('fixedMealsSearch')?.value||'');
 const filtered=fixedMealsDatabase.filter(d=>{
  if(!q)return true;
  return normalizeFoodSearch(d.name).includes(q) || normalizeFoodSearch(d.description).includes(q);
 });
 const count=document.getElementById('fixedMealsCount');
 if(count)count.textContent=filtered.length===fixedMealsDatabase.length
  ? `${filtered.length} نظام`
  : `${filtered.length} من ${fixedMealsDatabase.length}`;
 if(!filtered.length){
  list.innerHTML='<div class="fixed-diets-empty"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><strong>لا توجد نتائج مطابقة</strong><span>جرّب كلمة بحث مختلفة</span></div>';
  return;
 }
 list.innerHTML=filtered.map(d=>{
  const index=fixedMealsDatabase.indexOf(d);
  return `<article class="fixed-diet-row">
   <span class="fixed-diet-icon" aria-hidden="true"><i class="fa-solid fa-utensils"></i></span>
   <div class="fixed-diet-copy">
    <h4>${escapeHtml(d.name)}</h4>
    ${d.description?`<p>${escapeHtml(d.description)}</p>`:''}
   </div>
   <button type="button" class="fixed-diet-apply" data-fixed-diet-index="${index}">تطبيق</button>
  </article>`;
 }).join('');
}
function initFixedMealsSearch(){
 const input=document.getElementById('fixedMealsSearch');
 if(!input||input.dataset.bound==='1')return;
 input.addEventListener('input',renderFixedMealsList);
 input.dataset.bound='1';
}

async function openFixedMeals(dayId){
 const day=daysData.find(item=>String(item.id)===String(dayId));
 if(!day)return;
 if(!isDayEditing(day.id))editDay(day.id);
 const modal=ensureDietModalPortal('fixedMealsModal');
 if(!modal)return;
 fixedMealsTargetDayId=day.id;
 const search=document.getElementById('fixedMealsSearch');
 if(search)search.value='';
 const list=document.getElementById('fixedMealsList');
 if(!list){showToast('قائمة الدايت الثابت غير موجودة','error');return;}
 list.innerHTML='<div class="text-center py-8 text-slate-400 font-bold">جاري تحميل مكتبة الدايت...</div>';
 modal.classList.remove('hidden');
 initFixedMealsSearch();
 await syncFixedMeals();
 if(!list.isConnected)return;
 if(!fixedMealsDatabase.length){
  list.innerHTML='<div class="text-center py-8 text-slate-400 font-bold">لا توجد دايتات منشورة أو دايتات خاصة بك في مكتبة الدايت</div>';
  return;
 }
 renderFixedMealsList();
 search?.focus({preventScroll:true});
}
function closeFixedMeals(){
 const modal=document.getElementById('fixedMealsModal');
 if(modal){
  modal.classList.add('hidden');
 }
 fixedMealsTargetDayId=null;
}
async function applyFixedDiet(i){
 const diet=fixedMealsDatabase[i],day=daysData.find(d=>d.id===fixedMealsTargetDayId);
 if(!diet||!day||!isDayEditing(day.id)){showToast('افتح اليوم بوضع التعديل أولاً','error');return;}

 const install=details=>{
  if(!details?.meals?.length){showToast('هذا الدايت لا يحتوي على وجبات','error');return;}
  day.meals=details.meals.map((m,mi)=>({
   id:'m_'+Date.now()+'_'+mi+'_'+Math.random().toString(36).slice(2),
   name:m.name||`وجبة ${mi+1}`,
   description:'',
   items:m.items.map((it,ii)=>({
    itemId:'it_'+Date.now()+'_'+mi+'_'+ii+'_'+Math.random().toString(36).slice(2),
    foodId:String(it.foodId),
    grams:num(it.grams),
    notes:it.notes||''
   }))
  }));
  activeDayNotes=false;
  activeMealDetailsId=day.meals[0]?String(day.meals[0].id):null;
  day.appliedFixedDietKey=diet.id;
  day.appliedFixedDietName=diet.name;
  renderDays();
  closeFixedMeals();
  showToast(`تم تطبيق «${diet.name}» على اليوم بالكامل`);
 };

 const loadAndInstall=async()=>{
  try{
   const details=await loadFixedDietDetails(diet.id);
   if(!details){showToast('تعذر العثور على تفاصيل هذا الدايت','error');return;}
   const foodIds=[...new Set(details.meals.flatMap(m=>m.items.map(it=>String(it.foodId)).filter(Boolean)))];
   if(foodIds.length && !(await loadFoods({ids:foodIds}))){return;}
   install(details);
  }catch(error){
   console.error('Fixed diet details load failed:',error);
   showToast('تعذر تحميل تفاصيل الدايت','error');
  }
 };

 const has=day.meals.some(m=>m.items?.length);
 if(has){
  openConfirmModal('استبدال محتوى اليوم',`هذا اليوم يحتوي بالفعل على أصناف. تطبيق «${diet.name}» سيستبدل وجبات اليوم الحالية بالكامل. هل تريد المتابعة؟`,loadAndInstall);
 }else{
  await loadAndInstall();
 }
}

function newCloudUuid(){
  return (window.crypto && typeof window.crypto.randomUUID === 'function')
    ? window.crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{
        const r=Math.random()*16|0,v=c==='x'?r:(r&0x3|0x8);
        return v.toString(16);
      });
}

function serializePlanDay(day){
 return {
  id:isPersistedDayId(day.id)?String(day.id):null,
  title:day.title||'',
  notes:day.notes||'',
  meals:(day.meals||[]).map(meal=>{
   // Keep stable database IDs; assign UUIDs once to newly-created local rows.
   if(!isPersistedDayId(meal.id))meal.id=newCloudUuid();
   return {
    id:String(meal.id),
    name:meal.name||'',
    items:(meal.items||[]).map(item=>{
     if(!isPersistedDayId(item.itemId))item.itemId=newCloudUuid();
     const food=foodById.get(String(item.foodId));
     return {
      id:String(item.itemId),
      foodId:item.foodId?String(item.foodId):null,
      grams:num(item.grams),
      household_measure:food?.household
       ? scaleHouseholdMeasure(food.household,num(item.grams))
       : null,
      notes:item.notes??null
     };
    })
   };
  })
 };
}

function isPersistedDayId(id){
 return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id||''));
}

function renderDayCard(d,di){
 const calc=calculateDay(d),meals=d.meals||[];
 const targets={cal:num(patientInfo.targetCal),carb:num(patientInfo.targetCarb),pro:num(patientInfo.targetPro),fat:num(patientInfo.targetFat)};
 const selectedMeal=activeDayNotes?null:(meals.find(meal=>String(meal.id)===String(activeMealDetailsId))||meals[0]||null);
 if(!activeDayNotes)activeMealDetailsId=selectedMeal?String(selectedMeal.id):null;
 const icons=['🍳','🍎','🍽️','🥜','🥣'];
 const mealNavigation=meals.map((meal,index)=>{
  const mealTotals=calculateDay({meals:[meal]});
  const count=(meal.items||[]).filter(item=>foodById.has(String(item.foodId))).length;
  const active=selectedMeal&&String(selectedMeal.id)===String(meal.id);
  return `<button type="button" class="day-meal-nav-item day-action-always${active?' is-active':''}" data-meal-select="${escapeHtml(meal.id)}" aria-pressed="${active?'true':'false'}" onclick="window.dietPlan.selectMeal('${escapeHtml(d.id)}','${escapeHtml(meal.id)}')">
   <span class="day-meal-nav-icon" aria-hidden="true">${icons[index%icons.length]}</span>
   <span class="day-meal-nav-copy"><strong>${escapeHtml(meal.name||'وجبة')}</strong><small>${count} أصناف · ${num(mealTotals.cal)} kcal</small></span>
   <i class="fa-solid fa-chevron-left" aria-hidden="true"></i>
  </button>`;
 }).join('')+`<button type="button" class="day-meal-nav-item day-notes-nav-item day-action-always${activeDayNotes?' is-active':''}" data-day-notes-select aria-pressed="${activeDayNotes?'true':'false'}" onclick="window.dietPlan.selectDayNotes('${escapeHtml(d.id)}')"><span class="day-meal-nav-icon" aria-hidden="true">📝</span><span class="day-meal-nav-copy"><strong>ملاحظات اليوم</strong><small>${d.notes?'توجد ملاحظات محفوظة':'إضافة ملاحظات'}</small></span><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>`;
 let mealEditor='<div class="day-meal-editor-empty">اختر وجبة من القائمة أو أضف وجبة جديدة لبدء إعدادها.</div>';
 if(activeDayNotes){
  mealEditor=`<section class="day-notes-editor" aria-label="ملاحظات اليوم"><header class="day-notes-editor-header"><span class="day-notes-editor-icon" aria-hidden="true">📝</span><div><strong>ملاحظات اليوم</strong><small>اكتب التعليمات أو التنبيهات الخاصة بهذا اليوم</small></div></header><textarea class="day-notes-textarea" rows="8" oninput="window.dietPlan.updateDayNotes('${escapeHtml(d.id)}',this.value);this.style.height='auto';this.style.height=this.scrollHeight+'px'" placeholder="اكتب ملاحظات اليوم هنا بحرية...">${escapeHtml(d.notes||'')}</textarea><p class="day-notes-editor-hint">تُحفظ الملاحظات مع اليوم عند الضغط على زر «حفظ».</p></section>`;
 }
 if(selectedMeal){
  const mealIndex=meals.indexOf(selectedMeal);
  const rows=(selectedMeal.items||[]).map(item=>{
   const food=foodById.get(String(item.foodId));if(!food)return null;
   return {key:item.itemId,name:food.name,nameEn:food.name_en||'',grams:item.grams,household:food.household?scaleHouseholdMeasure(food.household,num(item.grams)):'—',notes:item.notes||'',
    gramsChange:`onchange="window.dietPlan.updateMealItemGrams('${escapeHtml(d.id)}','${escapeHtml(selectedMeal.id)}','${escapeHtml(item.itemId)}',this.value)"`,
    notesChange:`onchange="window.dietPlan.updateMealItemNotes('${escapeHtml(d.id)}','${escapeHtml(selectedMeal.id)}','${escapeHtml(item.itemId)}',this.value)"`,
    deleteAction:`onclick="window.dietPlan.deleteFoodItemFromMeal('${escapeHtml(d.id)}','${escapeHtml(selectedMeal.id)}','${escapeHtml(item.itemId)}')"`};
  }).filter(Boolean);
  const table=window.DietPlannerDietBuilder.renderTable(rows,{caption:'أصناف الوجبة',compact:true});
  const mealTitle=escapeHtml(selectedMeal.name||`وجبة ${mealIndex+1}`);
  mealEditor=`<section class="day-meal-editor" data-meal-id="${escapeHtml(selectedMeal.id)}">
   <header class="day-meal-editor-header">
    <div class="day-meal-editor-title"><span class="day-meal-icon" aria-hidden="true">${icons[mealIndex%icons.length]}</span><div><strong class="day-meal-title">${mealTitle}</strong><small>${rows.length} أصناف مسجلة</small></div></div>
    <div class="day-meal-actions no-print">
     <input hidden value="${mealTitle}" onchange="window.dietPlan.updateMealName('${escapeHtml(d.id)}','${escapeHtml(selectedMeal.id)}',this.value)" aria-label="اسم الوجبة" class="meal-title-input">
     <button type="button" onclick="window.dietPlan.openFoodModal('${escapeHtml(d.id)}','${escapeHtml(selectedMeal.id)}')" class="meal-add-food-btn"><i class="fa-solid fa-plus" aria-hidden="true"></i> إضافة صنف</button>
     <details class="meal-more-menu"><summary aria-label="خيارات الوجبة" title="خيارات الوجبة"><i class="fa-solid fa-ellipsis" aria-hidden="true"></i></summary><div class="meal-more-popover"><button type="button" onclick="window.dietPlan.toggleMealNameEditor('${escapeHtml(d.id)}','${escapeHtml(selectedMeal.id)}')">تغيير الاسم</button><button type="button" class="meal-delete-btn" onclick="window.dietPlan.deleteMeal('${escapeHtml(d.id)}','${escapeHtml(selectedMeal.id)}')">حذف الوجبة</button></div></details>
    </div>
   </header>
   ${table}
  </section>`;
 }
 return `<section class="day-card" data-day-id="${escapeHtml(d.id)}">
  <header class="day-card-header"><div class="day-card-heading"><span class="day-heading-kicker">الخطة اليومية</span><input value="${escapeHtml(d.title||`اليوم ${di+1}`)}" onchange="window.dietPlan.updateDayTitle('${escapeHtml(d.id)}',this.value)" aria-label="اسم اليوم" class="day-title-input"></div>
   <div class="day-card-actions no-print"><button type="button" class="day-edit-btn" onclick="window.dietPlan.editDay('${escapeHtml(d.id)}')"><i class="fa-solid fa-pen" aria-hidden="true"></i><span>تعديل</span></button><button type="button" class="day-save-btn" onclick="window.dietPlan.saveDay('${escapeHtml(d.id)}')"><i class="fa-solid fa-check" aria-hidden="true"></i><span>حفظ</span></button><details class="day-more-menu day-action-always"><summary aria-label="إجراءات اليوم" title="إجراءات اليوم"><i class="fa-solid fa-ellipsis" aria-hidden="true"></i></summary><div class="day-more-popover"><button type="button" class="day-action-always" onclick="window.dietPlan.duplicateDay('${escapeHtml(d.id)}')">نسخ اليوم</button><button type="button" class="day-action-always danger" onclick="window.dietPlan.deleteDay('${escapeHtml(d.id)}')">حذف اليوم</button></div></details></div>
  </header>
  <div class="day-card-body">
   ${window.DietPlannerNutritionSummary.renderTargets(calc,targets,{title:'إجمالي اليوم',subtitle:'القيم المحسوبة من الأصناف والكميات'})}
   <section class="day-tools" aria-label="أدوات اليوم"><div class="day-primary-actions no-print"><button type="button" onclick="window.dietPlan.openAddMealModal('${escapeHtml(d.id)}')" class="day-add-meal-btn"><i class="fa-solid fa-plus" aria-hidden="true"></i> إضافة وجبة</button><button type="button" onclick="window.dietPlan.openFixedMeals('${escapeHtml(d.id)}')" class="day-fixed-meal-btn"><i class="fa-solid fa-book-open" aria-hidden="true"></i> تطبيق وجبة محفوظة</button></div>
   </section>
   <section class="day-meals-workspace" aria-label="محرر وجبات اليوم">
    <nav class="day-meal-navigation" aria-label="اختيار الوجبة">${mealNavigation||'<div class="day-meal-navigation-empty">لم تُضف وجبات لهذا اليوم.</div>'}</nav>
    <div class="day-meal-editor-panel">${mealEditor}</div>
   </section>
  </div>
 </section>`;
}
let activeDayDetailsId=null;
let activeMealDetailsId=null;
let activeDayNotes=false;
function renderActiveDayDetails(){
 if(!activeDayDetailsId)return;
 const dayIndex=daysData.findIndex(d=>String(d.id)===activeDayDetailsId);
 const container=document.querySelector('#daysContainer .day-active-content');
 if(dayIndex<0||!container){activeDayDetailsId=null;return;}
 const day=daysData[dayIndex];
 container.innerHTML=renderDayCard(day,dayIndex);
 setDayEditMode(day.id,!!dayEditModes[String(day.id)]);
 container.querySelectorAll('.day-notes-textarea').forEach(el=>{
  el.style.height='auto';
  el.style.height=Math.max(220,el.scrollHeight)+'px';
 });
}
function openDayDetails(id){
 const day=daysData.find(d=>String(d.id)===String(id));
 if(!day)return;
 activeDayDetailsId=String(day.id);
 activeMealDetailsId=null;
 activeDayNotes=false;
 renderDays();
}
function selectMeal(dayId,mealId){
 const day=daysData.find(item=>String(item.id)===String(dayId));
 if(!day||!(day.meals||[]).some(meal=>String(meal.id)===String(mealId)))return;
 activeDayDetailsId=String(day.id);
 activeMealDetailsId=String(mealId);
 activeDayNotes=false;
 renderDays();
}
function selectDayNotes(dayId){
 const day=daysData.find(item=>String(item.id)===String(dayId));
 if(!day)return;
 activeDayDetailsId=String(day.id);
 activeDayNotes=true;
 renderDays();
 document.querySelector('.day-notes-textarea')?.focus({preventScroll:true});
}
function closeDayDetails(){
 activeDayDetailsId=null;
}
function renderDays(){
 const container=document.getElementById('daysContainer');
 if(!container)return;
 let list=container.querySelector('.day-toolbar-row');
 let content=container.querySelector('.day-active-content');
 if(!list){list=document.createElement('div');list.className='day-toolbar-row no-print';container.prepend(list);}
 if(!content){content=document.createElement('div');content.className='day-active-content';container.append(content);}
 if(!list.dataset.bound){
  list.addEventListener('change',event=>{
   const select=event.target.closest('[data-day-select]');
   if(select&&select.value)openDayDetails(select.value);
  });
  list.dataset.bound='1';
 }
 const actions='<div class="visit-diet-actions"><button type="button" data-action="dietPlan.addNewDay" class="visit-diet-action-button visit-diet-add-button"><i class="fa-solid fa-plus" aria-hidden="true"></i><span>إضافة يوم</span></button><button type="button" data-action="dietPlan.openPrintSettingsModal" class="visit-diet-action-button visit-diet-print-button"><i class="fa-solid fa-print" aria-hidden="true"></i><span>طباعة</span></button></div>';
 if(!daysData.length){
  activeDayDetailsId=null;
  list.innerHTML='<label class="day-select-wrap"><select data-day-select aria-label="اختر اليوم" disabled><option>لا توجد أيام</option></select></label>'+actions;
  content.innerHTML='<div class="day-empty-state">لا توجد أيام غذائية بعد. أضف يومًا جديدًا للبدء.</div>';
  return;
 }
 if(!daysData.some(day=>String(day.id)===activeDayDetailsId)){activeDayDetailsId=String(daysData[0].id);activeMealDetailsId=null;activeDayNotes=false;}
 const options=daysData.map((day,index)=>'<option value="'+escapeHtml(day.id)+'"'+(String(day.id)===activeDayDetailsId?' selected':'')+'>'+escapeHtml(day.title||('اليوم '+(index+1)))+'</option>').join('');
 list.innerHTML='<label class="day-select-wrap"><select data-day-select aria-label="اختر اليوم">'+options+'</select></label>'+actions;
 renderActiveDayDetails();
}
function openPrintSettingsModal(){
 const modal=document.getElementById('printSettingsModal');
 const pb=document.getElementById('executePrintBtn');
 if(pb)pb.dataset.printMode='diet';
 if(modal)modal.classList.remove('hidden');
}
function closePrintSettingsModal(){document.getElementById('printSettingsModal').classList.add('hidden')}
function buildPrintPlan(){
 const container=document.getElementById('printPlanContent');if(!container)return;
 const rows=daysData||[];
 container.innerHTML=rows.length?rows.map((day,di)=>{
   const meals=(day.meals||[]).filter(m=>(m.items||[]).some(it=>foodDatabase.some(f=>String(f.id)===String(it.foodId))));
   return `<section class="print-day"><h2 class="print-day-title">${escapeHtml(day.title||`اليوم ${di+1}`)}</h2>
   ${meals.length?meals.map(meal=>`<div class="print-meal"><h3 class="print-meal-title">${escapeHtml(meal.name||'وجبة')}</h3><table><thead><tr><th>الصنف</th><th style="width:18%;text-align:center">الكمية</th><th style="width:28%;text-align:center">المقياس المنزلي</th><th style="width:22%;text-align:center">ملاحظة</th></tr></thead><tbody>${(meal.items||[]).map(it=>{const f=foodById.get(String(it.foodId));if(!f)return'';return `<tr><td>${escapeHtml(f.name)}${f.name_en?'<br><small class="print-food-name-en">'+escapeHtml(f.name_en)+'</small>':''}</td><td style="text-align:center">${num(it.grams)} جم</td><td style="text-align:center">${f.household?escapeHtml(scaleHouseholdMeasure(f.household,num(it.grams))):'—'}</td><td>${escapeHtml(it.notes||'—')}</td></tr>`}).join('')}</tbody></table></div>`).join(''):`<p class="print-note">لا توجد أصناف مسجلة لهذا اليوم.</p>`}
   ${day.notes?`<p class="print-note">ملاحظات اليوم: ${escapeHtml(day.notes)}</p>`:''}</section>`;
 }).join(''):`<p class="print-note">لا توجد أيام غذائية مسجلة.</p>`;
}
function executePrint(){
 const docName=document.getElementById('settingDocName')?.value?.trim()||'';
 const docSpec=document.getElementById('settingDocSpec')?.value?.trim()||'';
 const hospitalName=document.getElementById('settingClinicName')?.value?.trim()||'';
 const address=document.getElementById('settingAddress')?.value?.trim()||'';
 document.getElementById('printHospitalName').textContent=hospitalName;document.getElementById('printDoctorName').textContent=docName;document.getElementById('printDoctorSpecialty').textContent=docSpec;document.getElementById('printClinicAddress').textContent=address;document.getElementById('printReportDate').textContent='تاريخ التقرير: '+new Date().toLocaleDateString('ar-EG');const visitPatientName = (document.getElementById('patientName')?.textContent || '').trim();
 document.getElementById('printPatientName').textContent = visitPatientName && visitPatientName !== '—' ? 'لـ : ' + visitPatientName : '';
 buildPrintPlan();closePrintSettingsModal();setTimeout(()=>window.print(),200);
}

function goBack(){location.href=`patient-profile.html?id=${encodeURIComponent(window.currentPatientId||patientId)}`;
}

let dietInitPromise=null;
function init(){
 if(dietInitPromise)return dietInitPromise;

 dietInitPromise=(async()=>{
   getSupabaseClient();
   if(!window.DietPlannerDietBuilder)throw new Error('محرك بناء الوجبات غير محمّل.');
   if(typeof window.DietPlannerFoodPicker?.normalizeSearch!=='function')throw new Error('مكوّن اختيار الأغذية غير مكتمل التحميل.');
   if(typeof window.DPUtils?.escapeHtml!=='function')throw new Error('أداة تنسيق النصوص DPUtils غير محمّلة.');
   patientId=params.get('patient_id') || params.get('id') || window.currentPatientId || null;
const ok=await loadPatient();
   if(!ok){dietInitPromise=null;return false;}

   await loadPlan(false);

   const planFoodIds=getPlanFoodIds();
   const foodsLoaded=planFoodIds.length
     ? await loadFoods({ids:planFoodIds})
     : true;

   if(!foodsLoaded){dietInitPromise=null;return false;}

   renderDays();
   return true;
 })().catch(error=>{
   console.error('Diet plan initialization failed:',error);
   dietInitPromise=null;
   showToast('تعذر تهيئة الخطة الغذائية','error');
   return false;
 });

 return dietInitPromise;
}

async function openPlan(planId=null, createNew=false){
 if(dietInitPromise) await dietInitPromise;
 await daySaveQueue;
 closeDayDetails();
 window.DietPlannerFoodPicker?.close();
 closeFixedMeals();
 closeAddMealModal();
 closeConfirmModal();
 patientId=window.currentPatientId||initialUrlPatientId;
 initialUrlPlanId=planId?String(planId):null;
 isNewPlan=Boolean(createNew);
 activeCloudPlanId=null;
 activePlanStartDate=null;
 activePlanName=null;
 activeMealDetailsId=null;
 activeDayNotes=false;
 daysData=[];
 savedDaysData=[];
 dayEditModes={};
 fixedMealsTargetDayId=null;
 targetMealDayId=null;
 dietInitPromise=null;
 return init();
}

window.dietPlan = {escapeHtml, num, cloneDays, showToast, openConfirmModal, closeConfirmModal, scaleHouseholdMeasure, formatHouseholdNumber, currentUser, loadPatient, loadFoods, ensureAllFoods, loadPlan, isDayEditing, setDayEditMode, editDay, saveDay, addNewDay, openDayDetails, selectMeal, selectDayNotes, closeDayDetails, duplicateDay, updateDayTitle, updateDayNotes, toggleMealNameEditor, updateMealName, deleteDay, openAddMealModal, closeAddMealModal, confirmCreateMeal, deleteMeal, openFoodModal, updateMealItemGrams, updateMealItemNotes, deleteFoodItemFromMeal, renderDays, syncFixedMeals, renderFixedMealsList, initFixedMealsSearch, openFixedMeals, closeFixedMeals, applyFixedDiet, newCloudUuid, openPrintSettingsModal, closePrintSettingsModal, executePrint, goBack, init, openPlan};
window.__dpDietPlanLoadError = null;
})();
