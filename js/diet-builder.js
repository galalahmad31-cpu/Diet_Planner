(function(){
'use strict';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const boundRoots=new WeakSet();
function renderTable(rows,{editable=true,caption='أصناف الوجبة',compact=false}={}){
 const list=Array.isArray(rows)?rows:[];
 const body=list.map((row,index)=>{
  const key=esc(row.key??index);
  const foodContent='<div class="dpb-food-content"><span class="dpb-food-name-ar">'+esc(row.name||'صنف غير موجود')+'</span>'+(row.nameEn?'<span class="dpb-food-name-en">'+esc(row.nameEn)+'</span>':'')+'</div>';
  const notesToggle=compact&&editable?'<button type="button" class="dpb-notes-toggle" data-dpb-notes-toggle aria-expanded="false" aria-label="إظهار ملاحظة الصنف" title="ملاحظة الصنف"><i class="fa-regular fa-note-sticky" aria-hidden="true"></i></button>':'';
  const deleteButton=editable?'<button type="button" class="'+(compact?'dpb-inline-delete':'dpb-delete-button')+'" data-dpb-delete '+(row.deleteAction||'')+' aria-label="حذف '+esc(row.name||'الصنف')+'" title="حذف الصنف"><i class="fa-regular fa-trash-can" aria-hidden="true"></i><span class="dpb-delete-label">حذف</span></button>':'';
  return '<tr class="dpb-row" data-dpb-key="'+key+'"><td class="dpb-food" '+(row.pickKey!==undefined?'data-pick="'+esc(row.pickKey)+'"':'')+'>'+foodContent+'</td>'+
   '<td class="dpb-grams">'+(editable?'<input type="number" min="0" step="1" data-dpb-field="grams" value="'+esc(row.grams??0)+'" aria-label="الكمية بالجرام" '+(row.gramsChange||'')+'><span>جم</span>':esc(row.grams??0)+' جم')+'</td>'+
   '<td class="dpb-household">'+esc(row.household||'—')+'</td>'+
   '<td class="dpb-notes">'+(editable?notesToggle+'<input type="text" data-dpb-field="notes" value="'+esc(row.notes||'')+'" placeholder="ملاحظة..." aria-label="ملاحظة الصنف" '+(row.notesChange||'')+'>':esc(row.notes||'—'))+'</td>'+
   (editable?'<td class="dpb-actions no-print">'+deleteButton+'</td>':'')+'</tr>';
 }).join('');
 const columnWidths=compact?(editable?[34,16,25,15,10]:[38,17,29,16]):(editable?[28,14,28,18,12]:[36,14,29,21]);
 const columns='<colgroup>'+columnWidths.map(width=>'<col style="width:'+width+'%">').join('')+'</colgroup>';
 const headers='<th>الصنف</th><th>الكمية</th><th>المقياس المنزلي</th><th>ملاحظة</th>'+(editable?'<th class="no-print">إجراء</th>':'');
 return '<div class="dpb-table-wrap'+(compact?' dpb-table-wrap--compact':'')+'"><table class="dpb-table'+(compact?' dpb-table--compact':'')+'"><caption class="dpb-caption">'+esc(caption)+'</caption>'+columns+'<thead><tr>'+headers+'</tr></thead><tbody>'+(body||'<tr class="dpb-empty-row"><td colspan="'+(editable?5:4)+'" class="dpb-empty">لا توجد أصناف مضافة لهذه الوجبة بعد</td></tr>')+'</tbody></table></div>';
}
function bind(root,handlers){
 if(!root)return;
 if(!boundRoots.has(root)){
  root.addEventListener('input',event=>{
   const field=event.target.closest('[data-dpb-field]');
   if(!field)return;
   const row=field.closest('[data-dpb-key]');
   handlers.onInput?.({key:row?.dataset.dpbKey,field:field.dataset.dpbField,value:field.value,row});
  });
  root.addEventListener('change',event=>{
   const field=event.target.closest('[data-dpb-field]');
   if(!field)return;
   const row=field.closest('[data-dpb-key]');
   handlers.onChange?.({key:row?.dataset.dpbKey,field:field.dataset.dpbField,value:field.value,row});
  });
  root.addEventListener('click',event=>{
   const notesToggle=event.target.closest('[data-dpb-notes-toggle]');
   if(notesToggle){
    const row=notesToggle.closest('[data-dpb-key]');
    const input=row?.querySelector('[data-dpb-field="notes"]');
    if(!row||!input)return;
    const expanded=notesToggle.getAttribute('aria-expanded')==='true';
    notesToggle.setAttribute('aria-expanded',String(!expanded));
    notesToggle.setAttribute('aria-label',expanded?'إظهار ملاحظة الصنف':'إخفاء ملاحظة الصنف');
    row.classList.toggle('dpb-notes-open',!expanded);
    if(!expanded){input.focus();}
    return;
   }
   const button=event.target.closest('[data-dpb-delete]');
   if(!button)return;
   const row=button.closest('[data-dpb-key]');
   handlers.onDelete?.({key:row?.dataset.dpbKey,row});
  });
  boundRoots.add(root);
 }
}
function formatHouseholdNumber(value){
 const n=Number(value);
 if(!Number.isFinite(n))return '—';
 if(Math.abs(n-Math.round(n))<.0001)return String(Math.round(n));
 return String(Math.round(n*100)/100).replace(/\.0+$/,'').replace(/(\.\d*?)0+$/,'$1');
}
function scaleHouseholdMeasure(measure,grams){
 if(!measure)return '—';
 const g=Number(grams);
 if(!Number.isFinite(g)||g<0)return String(measure);
 const factor=g/100;
 const arabic={'٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9'};
 const fractions={'½':.5,'⅓':1/3,'⅔':2/3,'¼':.25,'¾':.75,'⅕':.2,'⅖':.4,'⅗':.6,'⅘':.8,'⅙':1/6,'⅚':5/6,'⅛':.125,'⅜':.375,'⅝':.625,'⅞':.875};
 const normalized=String(measure).replace(/[٠-٩]/g,d=>arabic[d]);
 let text=normalized;
 Object.keys(fractions).forEach(symbol=>{text=text.replaceAll(symbol,formatHouseholdNumber(fractions[symbol]*factor));});
 text=text.replace(/(^|[^\d.])(\d+(?:\.\d+)?)(?=\s|$|[^\d.])/g,(match,prefix,value)=>prefix+formatHouseholdNumber(Number(value)*factor));
 return text===normalized?formatHouseholdNumber(factor)+' × '+text:text;
}
function calculateTotals(meals,foods,{foodIdKey='food_id',gramsKey='quantity_g',foodKeys={},outputKeys={}}={}){
 const map=foods instanceof Map?foods:new Map((Array.isArray(foods)?foods:[]).map(food=>[String(food.id),food]));
 const totals={kcal:0,protein:0,carb:0,fat:0,sodium:0,potassium:0,phosphorus:0};
 const sourceKeys={kcal:'kcal',protein:'protein',carb:'carb',fat:'fat',sodium:'sodium',potassium:'potassium',phosphorus:'phosphorus',...foodKeys};
 (Array.isArray(meals)?meals:[]).forEach(meal=>(Array.isArray(meal?.items)?meal.items:[]).forEach(item=>{
  const food=map.get(String(item?.[foodIdKey]??''));
  if(!food)return;
  const factor=Math.max(0,Number(item?.[gramsKey])||0)/100;
  Object.keys(totals).forEach(key=>{totals[key]+=(Number(food[sourceKeys[key]])||0)*factor;});
 }));
 return Object.keys(outputKeys).length?Object.fromEntries(Object.entries(totals).map(([key,value])=>[outputKeys[key]||key,value])):totals;
}
function renderMealCard({titleInputHtml='',actionsHtml='',rows=[],caption='أصناف الوجبة',editable=true}={}){
 return '<article class="meal-card"><header class="meal-card-header"><div class="meal-title-wrap">'+titleInputHtml+'</div><div class="meal-card-actions no-print">'+actionsHtml+'</div></header>'+renderTable(rows,{editable,caption,compact:true})+'</article>';
}


function addMeal(meals,meal){if(!Array.isArray(meals)||!meal)return false;meals.push(meal);return true;}
function removeMeal(meals,index){if(!Array.isArray(meals)||!Number.isInteger(index)||index<0||index>=meals.length)return null;return meals.splice(index,1)[0]||null;}
function moveMeal(meals,index,direction){if(!Array.isArray(meals))return false;const target=index+direction;if(!Number.isInteger(index)||!Number.isInteger(direction)||index<0||target<0||index>=meals.length||target>=meals.length)return false;[meals[index],meals[target]]=[meals[target],meals[index]];return true;}
function renameMeal(meals,index,name){const meal=meals?.[index];if(!meal||!String(name??'').trim())return false;meal.name=String(name).trim();return true;}
function addFoodItem(meals,mealIndex,item){const meal=meals?.[mealIndex];if(!meal||!item)return false;if(!Array.isArray(meal.items))meal.items=[];meal.items.push(item);return true;}
function updateFoodItem(meals,mealIndex,itemIndex,patch){const item=meals?.[mealIndex]?.items?.[itemIndex];if(!item||!patch||typeof patch!=='object')return false;Object.assign(item,patch);return true;}
function removeFoodItem(meals,mealIndex,itemIndex){const items=meals?.[mealIndex]?.items;if(!Array.isArray(items)||!Number.isInteger(itemIndex)||itemIndex<0||itemIndex>=items.length)return null;return items.splice(itemIndex,1)[0]||null;}

window.DietPlannerDietBuilder=Object.freeze({renderTable,bind,formatHouseholdNumber,scaleHouseholdMeasure,calculateTotals,renderMealCard,addMeal,removeMeal,moveMeal,renameMeal,addFoodItem,updateFoodItem,removeFoodItem});
})();