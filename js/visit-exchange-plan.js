/* =========================================================

 * EXCHANGE-BASED DIET PLAN MODULE
 * Kept isolated in its own IIFE to protect its internal state.
 * ========================================================= */

(function(){
const G=[
 {k:'fruit',n:'الفاكهة',editable:true,defaultSub:'فاكهة كاملة'},
 {k:'veg',n:'الخضروات غير النشوية',editable:true,defaultSub:'الخضروات غير النشوية'},
 {k:'milk',n:'اللبن والزبادي',editable:true,defaultSub:'خالي الدسم'},
 {k:'legumes',n:'البقوليات',editable:true,defaultSub:'البقوليات'},
 {k:'starch',n:'النشويات',editable:false,defaultSub:'الخبز'},
 {k:'meat',n:'اللحوم',editable:false,defaultSub:'خالية الدهون'},
 {k:'fat',n:'الدهون',editable:false,defaultSub:'عديدة عدم التشبع'}
];
const S={ready:false,plan:null,saved:false,editing:false,notes:'',t:{cal:0,pro:0,carb:0,fat:0},r:{},catalog:new Map(),confirm:null};
function resetExchangeRows(){
 G.forEach(g=>S.r[g.k]={count:0,sub:g.defaultSub});
}
resetExchangeRows();
const dbx=window.DietPlannerAccess?.supabaseClient;
  if (!dbx) console.error("Diet Planner access layer is unavailable to the exchange-plan module.");
function escapeHtml(value){return String(value??'').replace(/[&<>'"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[ch]));}
function normalizePlanNotes(value){return String(value??'').replace(/\r\n?/g,'\n').replace(/(?:\\\\n|\\n|\/n)/gi,'\n');}
const n=v=>Number.isFinite(Number(v))?Number(v):0,rnd=(v,d=2)=>Number(n(v).toFixed(d)),esc=escapeHtml;
const normalizeLabel=value=>String(value??'').trim().replace(/ى/g,'ي');
function parseProteinRange(value){
 const raw=String(value??'').trim().replace(/[–—]/g,'-');
 const match=raw.match(/^(-?\d+(?:\.\d+)?)\s*(?:-\s*(-?\d+(?:\.\d+)?))?$/);
 if(!match)throw new Error('قيمة البروتين المرجعية غير صالحة: '+raw);
 const first=Number(match[1]),second=match[2]===undefined?first:Number(match[2]);
 if(!Number.isFinite(first)||!Number.isFinite(second)||first<0||second<first)throw new Error('نطاق البروتين المرجعي غير صالح: '+raw);
 return {min:first,max:second,mid:(first+second)/2};
}
function numericReference(value,label){
 const result=Number(value);
 if(!Number.isFinite(result)||result<0)throw new Error('قيمة '+label+' المرجعية غير صالحة.');
 return result;
}
function selectedExchange(group){
 const options=S.catalog.get(group.n)||[];
 if(!options.length)throw new Error('لا توجد قيم مرجعية مسجلة لمجموعة '+group.n+'.');
 const selected=normalizeLabel(S.r[group.k]?.sub);
 return options.find(item=>normalizeLabel(item.subgroup_name)===selected)||options[0];
}
function vals(group){
 const item=selectedExchange(group);
 const protein=parseProteinRange(item.protein);
 return {
  kcal:numericReference(item.kcal,'السعرات'),
  carb:numericReference(item.carb,'الكربوهيدرات'),
  proMin:protein.min,proMax:protein.max,proMid:protein.mid,
  fat:numericReference(item.fat,'الدهون'),
  subgroup:item.subgroup_name
 };
}
function formatProteinRange(min,max,digits=1){
 return Math.abs(max-min)<0.000001?String(rnd(min,digits)):String(rnd(min,digits))+'–'+String(rnd(max,digits));
}
const isUuid=v=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(v??''));
async function currentExchangeUser(){return await window.DietPlannerAccess?.getCurrentUser?.()||null;}
async function canWriteExchangePlan(){
  const user=await currentExchangeUser();
  if(!user || window.DietPlannerPatientProfileAccess?.canManagePatientCare?.() !== true) return false;
  return (await window.DietPlannerAccess?.hasActiveSubscription?.(user.id)) === true;
}

function ctx(){return {patient_id:window.currentPatientId||new URLSearchParams(location.search).get('patient_id')||new URLSearchParams(location.search).get('id')}}
function status(s,e=false){const x=document.getElementById('exchangePlanStatus');if(x){x.textContent=s;x.className='text-[10px] font-bold '+(e?'text-rose-600':'text-emerald-600')}}
function manual(){
 return G.filter(g=>g.editable).reduce((total,group)=>{
  const value=vals(group),count=n(S.r[group.k].count);
  total.kcal+=count*value.kcal;
  total.carb+=count*value.carb;
  total.proMin+=count*value.proMin;
  total.proMax+=count*value.proMax;
  total.fat+=count*value.fat;
  return total;
 },{kcal:0,carb:0,proMin:0,proMax:0,fat:0});
}
function calc(){
 const base=manual();
 const starch=vals(G.find(group=>group.k==='starch'));
 const remainingCarb=S.t.carb-base.carb;
 S.r.starch.count=starch.carb>0?Math.max(0,rnd(remainingCarb/starch.carb,2)):0;
 const starchProteinMid=S.r.starch.count*starch.proMid;
 const meat=vals(G.find(group=>group.k==='meat'));
 const remainingProtein=S.t.pro-(base.proMin+base.proMax)/2-starchProteinMid;
 S.r.meat.count=meat.proMid>0?Math.max(0,rnd(remainingProtein/meat.proMid,2)):0;
 const fats=vals(G.find(group=>group.k==='fat'));
 const remainingFat=S.t.fat-base.fat-S.r.meat.count*meat.fat;
 S.r.fat.count=fats.fat>0?Math.max(0,rnd(remainingFat/fats.fat,2)):0;
}
function total(){
 return G.reduce((sum,group)=>{
  const value=vals(group),count=n(S.r[group.k].count);
  sum.kcal+=count*value.kcal;
  sum.carb+=count*value.carb;
  sum.proMin+=count*value.proMin;
  sum.proMax+=count*value.proMax;
  sum.fat+=count*value.fat;
  return sum;
 },{kcal:0,carb:0,proMin:0,proMax:0,fat:0});
}
function setLtrText(element,value){
 if(!element)return;
 element.dir='ltr';
 element.style.direction='ltr';
 element.style.unicodeBidi='isolate';
 element.textContent=String(value);
}
function updateRingSummary(t){
 const proteinTarget=S.t.pro;
 const proteinPercent=proteinTarget>0
  ?{min:t.proMin/proteinTarget*100,max:t.proMax/proteinTarget*100}:null;
 const metrics=[
  {key:'cal',value:String(rnd(t.kcal,0)),target:S.t.cal,percent:S.t.cal>0?t.kcal/S.t.cal*100:null},
  {key:'carb',value:String(rnd(t.carb,1)),target:S.t.carb,percent:S.t.carb>0?t.carb/S.t.carb*100:null},
  {key:'pro',value:formatProteinRange(t.proMin,t.proMax,1),target:proteinTarget,percent:proteinPercent?((proteinPercent.min+proteinPercent.max)/2):null,percentLabel:proteinPercent?formatProteinRange(proteinPercent.min,proteinPercent.max,0)+'%':null},
  {key:'fat',value:String(rnd(t.fat,1)),target:S.t.fat,percent:S.t.fat>0?t.fat/S.t.fat*100:null}
 ];
 metrics.forEach(metric=>{
  const ring=document.querySelector('.exchange-ring[data-ring="'+metric.key+'"]');
  if(ring)ring.style.setProperty('--ring-progress',String(metric.percent===null?0:Math.min(100,Math.max(0,metric.percent))));
  const suffix=metric.key[0].toUpperCase()+metric.key.slice(1);
  const percentEl=document.getElementById('exchangePercent'+suffix);
  if(percentEl){const value=metric.percent===null?'لا يوجد هدف':(metric.percentLabel||rnd(metric.percent,0)+'%');if(metric.percentLabel)setLtrText(percentEl,value);else percentEl.textContent=value;}
  const totalEl=document.getElementById('exchangeTotal'+suffix);
  if(totalEl){if(metric.key==='pro')setLtrText(totalEl,metric.value);else totalEl.textContent=metric.value;}
 });
}
function setButtons(){const has=!!S.plan;const save=document.getElementById('exchangeSaveBtn'),edit=document.getElementById('exchangeEditBtn'),del=document.getElementById('exchangeDeleteBtn'),note=document.getElementById('exchangePlanNotes');if(save)save.disabled=!S.editing;if(edit)edit.disabled=!has||S.editing;if(del)del.disabled=!has||S.editing;if(note){note.disabled=!S.editing;if(document.activeElement!==note)note.value=normalizePlanNotes(S.notes)}}
function updateDisplay(){
 calc();
 updateRingSummary(total());
 G.forEach(g=>{
  const row=document.querySelector('[data-ex-row="'+g.k+'"]');
  if(!row)return;
  const r=S.r[g.k],v=vals(g),c=n(r.count),els=row.querySelectorAll('[data-val]');
  [c*v.kcal,c*v.carb,formatProteinRange(c*v.proMin,c*v.proMax,1),c*v.fat].forEach((value,i)=>{
   if(!els[i])return;
   if(i===2)setLtrText(els[i],value);
   else els[i].textContent=rnd(value,1);
  });
  const inp=row.querySelector('[data-count]');
  if(inp&&document.activeElement!==inp)inp.value=r.count;
  const countDisplay=row.querySelector('[data-count-display]');
  if(countDisplay)countDisplay.textContent=rnd(r.count,2);
 });
}
function render(){
 calc();
 const root=document.getElementById('exchangePlanContent');
 if(!root)throw new Error('مكوّن خطة البدائل غير موجود في صفحة المريض (exchangePlanContent).');
 const targets={exchangeTargetCal:S.t.cal?rnd(S.t.cal,0)+' kcal':'—',exchangeTargetPro:S.t.pro?rnd(S.t.pro,1)+' g':'—',exchangeTargetCarb:S.t.carb?rnd(S.t.carb,1)+' g':'—',exchangeTargetFat:S.t.fat?rnd(S.t.fat,1)+' g':'—'};
 Object.entries(targets).forEach(([id,value])=>{const el=root.querySelector('#'+id);if(el)el.textContent=value});
 let body=root.querySelector('#exchangeValuesBody');
 if(!body){
  const table=root.querySelector('.exchange-scroll table');
  if(!table)throw new Error('جدول حصص البدائل غير موجود داخل مكوّن الخطة.');
  body=table.tBodies[0]||table.createTBody();
  body.id='exchangeValuesBody';
 }
 body.innerHTML=G.map(group=>{
  const value=vals(group),row=S.r[group.k],count=n(row.count);
  const options=S.catalog.get(group.n)||[];
  const selected=normalizeLabel(value.subgroup);
  const subgroup=options.length>1
   ?'<select data-sub="'+group.k+'" '+(S.editing?'':'disabled')+' class="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-bold">'+options.map(item=>'<option value="'+esc(item.subgroup_name)+'" '+(normalizeLabel(item.subgroup_name)===selected?'selected':'')+'>'+esc(item.subgroup_name)+'</option>').join('')+'</select>'
   :esc(value.subgroup);
  const countControl=group.editable
   ?'<input data-count="'+group.k+'" '+(S.editing?'':'disabled')+' type="number" min="0" step="0.5" inputmode="decimal" value="'+row.count+'" class="exchange-value-emphasis w-20 mx-auto block text-center bg-white border border-slate-200 rounded-lg px-2 py-1.5 font-extrabold">'
   :'<span data-count-display class="exchange-value-emphasis font-black">'+rnd(row.count,2)+'</span>';
  return '<tr data-ex-row="'+group.k+'" class="border-b border-slate-100 last:border-0"><td class="py-2.5 px-3 font-black">'+esc(group.n)+'</td><td class="py-2.5 px-3">'+subgroup+'</td><td class="py-2.5 px-3 text-center">'+countControl+'</td><td data-val class="py-2.5 px-3 text-center font-bold">'+rnd(count*value.kcal,1)+'</td><td data-val class="py-2.5 px-3 text-center font-bold">'+rnd(count*value.carb,1)+'</td><td data-val dir="ltr" style="direction:ltr;unicode-bidi:isolate" class="py-2.5 px-3 text-center font-bold">'+formatProteinRange(count*value.proMin,count*value.proMax,1)+'</td><td data-val class="py-2.5 px-3 text-center font-bold">'+rnd(count*value.fat,1)+'</td></tr>';
 }).join('');
 updateDisplay();
 setButtons();
}
async function findPlans(){
 const c=ctx();
 if(!c.patient_id)throw new Error('لم يتم تحديد المريض لخطة البدائل.');
 if(!dbx)throw new Error('تعذر الاتصال بقاعدة البيانات.');
 const {data,error}=await dbx.from('nutrition_plans')
  .select('id,patient_id,plan_name,start_date,notes,created_at,updated_at')
  .eq('patient_id',c.patient_id)
  .order('updated_at',{ascending:false})
  .order('created_at',{ascending:false});
 if(error)throw error;
 return data||[];
}
async function loadExchangeCatalog(){
 const {data,error}=await dbx.from('food_exchanges')
  .select('id,sort_order,group_name,subgroup_name,kcal,carb,protein,fat')
  .order('sort_order',{ascending:true,nullsFirst:false})
  .order('id',{ascending:true});
 if(error)throw error;
 const catalog=new Map();
 (data||[]).forEach(item=>{
  const groupName=String(item.group_name??'').trim();
  if(!groupName)return;
  const list=catalog.get(groupName)||[];
  list.push({
   id:String(item.id),
   sort_order:n(item.sort_order),
   group_name:groupName,
   subgroup_name:String(item.subgroup_name??'').trim(),
   kcal:item.kcal,carb:item.carb,protein:item.protein,fat:item.fat
  });
  catalog.set(groupName,list);
 });
 const missing=G.filter(group=>!(catalog.get(group.n)||[]).length).map(group=>group.n);
 if(missing.length)throw new Error('مرجع البدائل لا يحتوي على المجموعات التالية: '+missing.join('، '));
 S.catalog=catalog;
 G.forEach(group=>{
  const options=S.catalog.get(group.n)||[];
  const requested=normalizeLabel(S.r[group.k]?.sub||group.defaultSub);
  const selected=options.find(item=>normalizeLabel(item.subgroup_name)===requested)||options[0];
  S.r[group.k].sub=selected.subgroup_name;
  options.forEach(item=>{valsForValidation(item);});
 });
}
function valsForValidation(item){
 numericReference(item.kcal,'السعرات');
 numericReference(item.carb,'الكربوهيدرات');
 parseProteinRange(item.protein);
 numericReference(item.fat,'الدهون');
}
async function loadExchangeValues(){
 if(!S.plan)return;
 const result=await dbx.from('exchange_values')
  .select('group_name,subgroup_name,exchange_count')
  .eq('plan_id',S.plan);
 if(result.error)throw result.error;
 (result.data||[]).forEach(saved=>{
  const group=G.find(item=>item.n===saved.group_name);
  if(!group)return;
  S.r[group.k].count=n(saved.exchange_count);
  if(saved.subgroup_name){
   const options=S.catalog.get(group.n)||[];
   const match=options.find(item=>normalizeLabel(item.subgroup_name)===normalizeLabel(saved.subgroup_name));
   if(match)S.r[group.k].sub=match.subgroup_name;
  }
 });
 S.saved=(result.data||[]).length>0;
}
async function ensureExchangePlan(skipAuth=false){
  if(!skipAuth && !(await canWriteExchangePlan())){status('إنشاء خطة البدائل متاح أثناء الاشتراك المدفوع فقط',true);return null;}

 if(S.plan && isUuid(S.plan))return S.plan;

 const c=ctx();
 if(!c.patient_id){
  status('لم يتم تحديد المريض لخطة البدائل',true);
  return null;
 }

 const {data:createdPlanId,error:createError}=await dbx.rpc('create_exchange_nutrition_plan',{p_patient_id:c.patient_id});
 if(createError||!createdPlanId){status('تعذر إنشاء خطة البدائل: '+(createError?.message||'لم يتم استلام معرّف الخطة'),true);return null;}
 S.plan=createdPlanId;
 return S.plan;
}
function closeConfirm(){window.DPConfirm?.close?.();}
function openConfirm(title,message,onConfirm){
 if(typeof onConfirm!=="function")return;
 void window.DPConfirm?.ask({title,message,confirmText:"تأكيد",variant:"danger"}).then(confirmed=>{if(confirmed)return onConfirm();});
}
function renderDays(){/* Legacy day-based editor removed: exchange plans use free-form notes. */}
function openPrintSettings(){
  const modal=document.getElementById('printSettingsModal');
  const pb=document.getElementById('executePrintBtn');
  if(!modal||!pb)return;
  pb.dataset.printMode='exchange';
  modal.classList.remove('hidden');
}
function printAll(){
 openPrintSettings();
}
function buildPrintAll(){
 const container=document.getElementById('printPlanContent');
 if(!container)return;
 container.innerHTML=`<section class="print-day"><h2 class="print-day-title">تفاصيل الخطة الغذائية</h2><div class="print-plan-notes">${esc(normalizePlanNotes(S.notes)||'لا توجد تفاصيل مسجلة.').replace(/\n/g,'<br>')}</div></section>`;
}
function executePrintAll(){
 const docName=document.getElementById('settingDocName')?.value?.trim()||'';
 const docSpec=document.getElementById('settingDocSpec')?.value?.trim()||'';
 const hospitalName=document.getElementById('settingClinicName')?.value?.trim()||'';
 const address=document.getElementById('settingAddress')?.value?.trim()||'';
 document.getElementById('printHospitalName').textContent=hospitalName;
 document.getElementById('printDoctorName').textContent=docName;
 document.getElementById('printDoctorSpecialty').textContent=docSpec;
 document.getElementById('printClinicAddress').textContent=address;
 document.getElementById('printReportDate').textContent='تاريخ التقرير: '+new Date().toLocaleDateString('ar-EG');
 const patientName=document.getElementById('patientName')?.textContent?.trim()||'';
 document.getElementById('printPatientName').textContent=patientName&&patientName!=='—'?'لـ : '+patientName:'';
 buildPrintAll();
 document.getElementById('printSettingsModal').classList.add('hidden');
 setTimeout(()=>window.print(),200);
}

async function save(options={}){
 if(!options.skipAuth && !(await canWriteExchangePlan())){status('حفظ خطة البدائل متاح أثناء الاشتراك المدفوع فقط',true);return false;}

 if(!S.editing)return true;
 const planId=await ensureExchangePlan(true);
 if(!planId){status('اعتمد السعرات والماكروز أولاً من الحاسبة',true);return false}
 render();
 const rows=G.map(g=>{
  const r=S.r[g.k],v=vals(g),c=n(r.count);
  return {group_name:g.n,subgroup_name:v.subgroup,exchange_count:c,kcal:rnd(c*v.kcal),carb:rnd(c*v.carb),protein:rnd(c*v.proMid),fat:rnd(c*v.fat)};
 });
 const note=document.getElementById('exchangePlanNotes');
 const normalizedNotes=normalizePlanNotes(note?.value??S.notes).trim();
 const {data,error}=await dbx.rpc('save_exchange_nutrition_plan',{
  p_plan_id:planId,
  p_notes:normalizedNotes,
  p_values:rows
 });
 if(error){status('تعذر حفظ خطة البدائل: '+error.message,true);return false}
 if(data!==true){status('لم تؤكد قاعدة البيانات حفظ خطة البدائل',true);return false}
 S.notes=normalizedNotes;
 S.plan=planId;S.saved=true;S.editing=false;render();setButtons();window.dispatchEvent(new CustomEvent('dp-nutrition-plan-content-changed',{detail:{planId}}));status('تم حفظ خطة البدائل بنجاح');return true;
}
async function saveAndPrintFromSettings(){
 const pb=document.getElementById('executePrintBtn');
 if(pb)pb.disabled=true;
 try{
  if(!(await canWriteExchangePlan())){status('حفظ وطباعة خطة البدائل متاح أثناء الاشتراك المدفوع فقط',true);return false}
  const planId=await ensureExchangePlan(true);
  if(!planId){status('اعتمد السعرات والماكروز أولاً من الحاسبة',true);return false}

  if(S.editing){
   if(!(await save({skipAuth:true})))return false;
  }

  executePrintAll();
  return true;
 }catch(error){
  console.error('Exchange print error:',error);
  status('تعذر حفظ وطباعة خطة البدائل: '+(error?.message||error),true);
  return false;
 }finally{
  if(pb)pb.disabled=false;
 }
}
function edit(){if(!S.plan)return;S.editing=true;render();status('وضع التعديل')}
async function deletePlan(){
 if(!(await canWriteExchangePlan())){status('حذف خطة البدائل متاح أثناء الاشتراك المدفوع فقط',true);return;}
 if(!S.plan)return;
 const deletedPlanId=S.plan;
 openConfirm('حذف خطة البدائل','هل أنت متأكد من حذف خطة البدائل بالكامل؟',async()=>{
  try{
   const {data,error}=await dbx.from('nutrition_plans')
    .delete()
    .eq('id',deletedPlanId)
    .eq('patient_id',ctx().patient_id)
    .select('id')
    .maybeSingle();
   if(error)throw error;
   if(!data?.id)throw new Error('لم يتم حذف الخطة أو لا تملك الصلاحية');
   S.plan=null;S.saved=false;S.editing=true;
   resetExchangeRows();
   render();setButtons();status('تم حذف خطة البدائل بنجاح');
   window.dispatchEvent(new CustomEvent('dp-exchange-plan-deleted',{detail:{planId:deletedPlanId}}));
  }catch(error){
   console.error('Delete exchange plan failed:',error);
   status('تعذر حذف خطة البدائل: '+(error.message||error),true);
  }
 });
}
function setupExchangePlanEvents(){
 const notes=document.getElementById('exchangePlanNotes');
 if(notes&&notes.dataset.eventsReady!=='1'){
  notes.dataset.eventsReady='1';
  const resize=()=>{notes.style.height='auto';notes.style.height=Math.max(notes.scrollHeight,300)+'px'};
  notes.addEventListener('input',()=>{S.notes=notes.value;resize()});
  resize();
 }
 const valuesBody=document.getElementById('exchangeValuesBody');
 if(valuesBody&&valuesBody.dataset.eventsReady!=='1'){
  valuesBody.dataset.eventsReady='1';
  valuesBody.addEventListener('input',event=>{
   const el=event.target.closest('[data-count]');
   if(!el||!S.r[el.dataset.count])return;
   S.r[el.dataset.count].count=Math.max(0,n(el.value));
   updateDisplay();
  });
  valuesBody.addEventListener('change',event=>{
   const el=event.target.closest('[data-sub]');
   if(!el||!S.r[el.dataset.sub])return;
   S.r[el.dataset.sub].sub=el.value;
   updateDisplay();
  });
 }
}
async function init(requestedPlanId=null){
 S.ready=false;
 S.plan=null;S.saved=false;S.editing=false;S.notes='';S.t={cal:0,pro:0,carb:0,fat:0};
 resetExchangeRows();
 setupExchangePlanEvents();
 try{
  if(!dbx)throw new Error('تعذر الاتصال بقاعدة البيانات.');
  const c=ctx();
  if(!c.patient_id)throw new Error('لم يتم تحديد المريض.');
  await loadExchangeCatalog();
  const plans=await findPlans();
  const selectedPlan=requestedPlanId ? plans.find(p=>String(p.id)===String(requestedPlanId))
   : plans.find(p=>String(p.plan_name||'').includes('البدائل'));
  if(requestedPlanId&&!selectedPlan)throw new Error('الخطة المطلوبة غير موجودة لهذا المريض أو لا تملك صلاحية عرضها.');
  const patientEnergy=window.currentPatientEnergy||{};
  S.t={cal:n(patientEnergy.energy_target_calories),pro:n(patientEnergy.energy_target_protein),carb:n(patientEnergy.energy_target_carb),fat:n(patientEnergy.energy_target_fat)};
  if(selectedPlan&&isUuid(selectedPlan.id)){
   const selectedName=String(selectedPlan.plan_name||'');
   if(selectedName.includes('الجرامات'))throw new Error('هذه الخطة مخصصة للجرامات وليست خطة البدائل.');
   const isFreshNumberedPlan=/^الخطة\s+\d+\s+-/.test(selectedName);
   S.plan=selectedPlan.id;
   S.notes=normalizePlanNotes(selectedPlan.notes);
   await loadExchangeValues();
   S.editing=isFreshNumberedPlan || !S.saved;
  }else{S.plan=null;S.notes='';S.editing=true;}
  render();renderDays();setButtons();
  S.ready=true;
 }catch(error){
  S.ready=false;
  console.error('Exchange plan initialization failed:',error);
  status('تعذر تحميل خطة البدائل: '+(error?.message||String(error)),true);
  throw error;
 }
}
window.exchangePlan={init,save,saveAndPrintFromSettings,edit,deletePlan,printAll,openPrintSettings,buildPrintAll,executePrintAll,renderDays,closeConfirmModal:closeConfirm};
})();
