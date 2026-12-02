(function(){
'use strict';
const supabase=window.DietPlannerAccess?.supabaseClient;
const $=id=>document.getElementById(id);let user=null,profile=null,isAdmin=false,articles=[],editingId=null,timer;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
const date=v=>v?new Intl.DateTimeFormat('ar-EG',{dateStyle:'medium',timeStyle:'short'}).format(new Date(v)):'—';
function toast(m,error=false){const t=$('toast');t.textContent=m;t.className='fixed bottom-5 left-1/2 z-[100] -translate-x-1/2 rounded-xl px-5 py-3 text-sm font-bold text-white shadow-xl toast '+(error?'bg-red-600':'bg-brand-600');clearTimeout(timer);timer=setTimeout(()=>t.classList.add('hidden'),2800)}
const safe = html => window.DietPlannerArticleContent.sanitize(html);
/* =========================================================
 * ARTICLE TEXT DIRECTION
 * ========================================================= */
function getTextDirection(text){
  const value=String(text||'').trim();
  if(!value)return null;
  const firstStrong=value.match(/[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]|[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/);
  if(!firstStrong)return 'ltr';
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(firstStrong[0])?'rtl':'ltr';
}
function syncTextDirection(root){
  if(!root)return;
  const blocks=root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,blockquote,td,th');
  blocks.forEach(block=>{
    const direction=getTextDirection(block.textContent);
    if(direction)block.setAttribute('dir',direction);
  });
}

async function load(){let query=supabase.from('articles').select('id,created_by,title,author_name,visibility,published_at,created_at,updated_at').order('updated_at',{ascending:false});if(!isAdmin)query=query.eq('visibility','public').not('published_at','is',null).lte('published_at',new Date().toISOString());const{data,error}=await query;if(error)throw error;articles=data||[];render()}
function render(){
 const q=$('search').value.trim().toLowerCase();
 const visible=articles.filter(a=>!q||[a.title,a.author_name].some(x=>String(x||'').toLowerCase().includes(q)));
 $('grid').innerHTML='';
 $('empty').classList.toggle('hidden',visible.length>0);
 $('articleCount').textContent=visible.length+' مقال';
 visible.forEach(a=>{
  const pub=a.visibility==='public',detailUrl='/articles/'+encodeURIComponent(a.id);
  const el=document.createElement('article');
  el.className='article-list-item';
  el.innerHTML=`<a href="${detailUrl}" class="article-list-link">
    <span class="article-list-icon"><i class="fa-solid fa-book-open"></i></span>
    <span class="article-list-copy"><strong>${esc(a.title)}</strong><small>${esc(a.author_name)} · ${date(a.published_at||a.updated_at)}</small></span>
    <i class="fa-solid fa-chevron-left article-list-chevron"></i>
   </a>
   ${isAdmin?`<div class="article-list-actions"><span class="article-list-status ${pub?'is-public':'is-private'}">${pub?'منشور':'خاص'}</span><button data-a="edit" data-id="${esc(a.id)}" title="تعديل المقال" aria-label="تعديل المقال"><i class="fa-solid fa-pen"></i></button><button data-a="delete" data-id="${esc(a.id)}" title="حذف المقال" aria-label="حذف المقال"><i class="fa-solid fa-trash"></i></button></div>`:''}`;
  $('grid').appendChild(el);
 });
}
async function openEditor(a=null){if(!isAdmin)return;if(a&&typeof a.content!=='string'){try{const{data,error}=await supabase.from('articles').select('id,created_by,title,author_name,content,visibility,published_at,created_at,updated_at').eq('id',a.id).maybeSingle();if(error)throw error;if(!data)return toast('المقال غير متاح للتعديل.','error');Object.assign(a,data)}catch(error){console.error('Article editor load failed:',error);return toast('تعذر تحميل محتوى المقال للتعديل.','error')}}editingId=a?.id||null;$('modalTitle').textContent=a?'تعديل المقال':'إضافة مقال';$('title').value=a?.title||'';$('author').value=a?.author_name||profile?.full_name||'';$('editor').innerHTML=safe(a?.content||'');syncTextDirection($('editor'));$('public').checked=a?.visibility==='public';$('pubDate').textContent=a?.published_at?date(a.published_at):'سيُحدد عند النشر';$('updDate').textContent=a?.updated_at?date(a.updated_at):'عند الحفظ';state();$('editModal').classList.remove('hidden');document.body.classList.add('overflow-hidden')}
function closeEditor(){$('editModal').classList.add('hidden');document.body.classList.remove('overflow-hidden');editingId=null}
function state(){$('toggleText').textContent=$('public').checked?'عام':'خاص';$('state').textContent=$('public').checked?'عام — متاح للمستخدمين':'خاص — ظاهر لك فقط'}
async function save(){if(!isAdmin||!user)return toast('هذه العملية متاحة للإدارة فقط.','error');syncTextDirection($('editor'));const title=$('title').value.trim(),author=$('author').value.trim(),content=safe($('editor').innerHTML).trim(),visibility=$('public').checked?'public':'private';if(!title)return toast('اكتب اسم المقال أولًا.','error');if(!author)return toast('اكتب اسم المؤلف.','error');if(!content||content==='<br>')return toast('اكتب محتوى المقال أولًا.','error');$('save').disabled=true;try{if(editingId){const old=articles.find(a=>a.id===editingId),p={title,author_name:author,content,visibility};if(visibility==='public'&&!old?.published_at)p.published_at=new Date().toISOString();const{error}=await supabase.from('articles').update(p).eq('id',editingId);if(error)throw error;toast('تم تعديل المقال.')}else{const p={created_by:user.id,title,author_name:author,content,visibility};if(visibility==='public')p.published_at=new Date().toISOString();const{error}=await supabase.from('articles').insert(p);if(error)throw error;toast('تم إنشاء المقال.')}closeEditor();await load()}catch(e){console.error(e);toast(e.message||'حدث خطأ أثناء الحفظ.','error')}finally{$('save').disabled=false}}
async function del(id){if(!isAdmin)return;const article=articles.find(x=>x.id===id);if(!article)return;const confirmed=await window.DPConfirm?.ask({title:'حذف المقال؟',message:`هل تريد حذف «${article.title}»؟ لا يمكن التراجع عن الحذف.`,confirmText:'حذف',variant:'danger'});if(!confirmed)return;const{error}=await supabase.from('articles').delete().eq('id',id);if(error)return toast(error.message,'error');toast('تم حذف المقال.');load()}
$('addBtn').onclick=()=>openEditor();$('closeEdit').onclick=$('cancel').onclick=closeEditor;$('save').onclick=save;$('public').onchange=state;$('search').oninput=render;
$('toolbar').onmousedown=e=>{const b=e.target.closest('.tool');if(b){e.preventDefault();$('editor').focus();document.execCommand(b.dataset.cmd,false,null)}};$('format').onchange=e=>{$('editor').focus();document.execCommand('formatBlock',false,e.target.value);syncTextDirection($('editor'))};$('size').onchange=e=>{$('editor').focus();document.execCommand('fontSize',false,e.target.value);syncTextDirection($('editor'))};$('color').oninput=e=>{$('editor').focus();document.execCommand('foreColor',false,e.target.value)};$('highlight').oninput=e=>{$('editor').focus();document.execCommand('hiliteColor',false,e.target.value)};$('link').onclick=()=>{const u=prompt('أدخل الرابط:');if(u){$('editor').focus();document.execCommand('createLink',false,u)}};

function getSelectedTableCell(){
  const sel=window.getSelection();
  if(!sel||!sel.rangeCount)return null;
  let n=sel.anchorNode;
  if(n&&n.nodeType===3)n=n.parentElement;
  return n?.closest?.('#editor td, #editor th')||null;
}
function selectCell(cell){
  document.querySelectorAll('#editor .selected-cell').forEach(x=>x.classList.remove('selected-cell'));
  if(cell)cell.classList.add('selected-cell');
}
function addTable(){
  const table=document.createElement('table');
  const tbody=document.createElement('tbody');
  for(let r=0;r<3;r++){
    const tr=document.createElement('tr');
    for(let c=0;c<3;c++){
      const td=document.createElement('td');
      td.innerHTML='<br>';
      td.contentEditable='true';
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  $('editor').appendChild(table);
  const first=table.querySelector('td');
  if(first){selectCell(first);first.focus();}
}
function tableAction(type){
  const cell=getSelectedTableCell();
  if(!cell)return toast('حدد خلية داخل الجدول أولًا.','error');
  const row=cell.parentElement, table=cell.closest('table');
  if(type==='addRow'){
    const tr=document.createElement('tr');
    const count=row.children.length;
    for(let i=0;i<count;i++){const td=document.createElement('td');td.innerHTML='<br>';td.contentEditable='true';tr.appendChild(td)}
    row.after(tr);selectCell(tr.children[Math.min(cell.cellIndex,count-1)]);
  }
  if(type==='deleteRow'){
    if(table.rows.length<=1)return toast('لا يمكن حذف الصف الأخير.','error');
    const idx=row.rowIndex;row.remove();const next=table.rows[Math.min(idx,table.rows.length-1)];selectCell(next?.cells[Math.min(cell.cellIndex,(next?.cells.length||1)-1)]);
  }
  if(type==='addCol'){
    const idx=cell.cellIndex;
    [...table.rows].forEach(tr=>{const td=document.createElement('td');td.innerHTML='<br>';td.contentEditable='true';tr.insertBefore(td,tr.children[idx]||null)});
    selectCell(table.rows[cell.parentElement.rowIndex]?.cells[idx]);
  }
  if(type==='deleteCol'){
    if((table.rows[0]?.cells.length||0)<=1)return toast('لا يمكن حذف العمود الأخير.','error');
    const idx=cell.cellIndex;[...table.rows].forEach(tr=>{if(tr.cells[idx])tr.deleteCell(idx)});
    const next=table.rows[Math.min(cell.parentElement.rowIndex,table.rows.length-1)];selectCell(next?.cells[Math.min(idx,(next?.cells.length||1)-1)]);
  }
}
$('insertTable').onclick=addTable;
$('addRow').onclick=()=>tableAction('addRow');
$('deleteRow').onclick=()=>tableAction('deleteRow');
$('addCol').onclick=()=>tableAction('addCol');
$('deleteCol').onclick=()=>tableAction('deleteCol');
$('deleteTable').onclick=()=>{
  const cell=getSelectedTableCell(), table=cell?.closest('table');
  if(!table)return toast('حدد خلية داخل الجدول أولًا.','error');
  table.remove();
};
$('cellBgColor').oninput=e=>{
  const cell=getSelectedTableCell();
  if(!cell)return toast('حدد خلية داخل الجدول أولًا.','error');
  cell.style.backgroundColor=e.target.value;
};
$('editor').addEventListener('input',()=>syncTextDirection($('editor')));
$('editor').addEventListener('click',e=>{
  const cell=e.target.closest('#editor td,#editor th');
  selectCell(cell);
});
$('editor').addEventListener('focusin',e=>{
  const cell=e.target.closest('#editor td,#editor th');
  if(cell)selectCell(cell);
});
$('grid').onclick=e=>{
 const action=e.target.closest('[data-a]');
 if(action){e.preventDefault();e.stopPropagation();const a=articles.find(x=>x.id===action.dataset.id);if(!a)return;if(action.dataset.a==='edit'&&isAdmin)openEditor(a);if(action.dataset.a==='delete'&&isAdmin)del(a.id);return;}
 // Follow the anchor normally: both click and refresh use /api/article for identical markup.
};
$('editModal').onclick=e=>{if(e.target===$('editModal'))closeEditor()};document.onkeydown=e=>{if(e.key==='Escape')closeEditor()};
(async()=>{try{
  if(!supabase){throw new Error('تعذر تهيئة الاتصال الآمن بالتطبيق')}
  const accessStatus=await window.DietPlannerAccess?.getAccessStatus?.();
  user=accessStatus?.user||null;
  isAdmin=accessStatus?.isAdmin===true;
  // Public reading is allowed without login or subscription. Admin status only controls editorial actions.
  if(isAdmin&&user){const{data:p,error:profileError}=await supabase.from('profiles').select('full_name').eq('id',user.id).maybeSingle();if(profileError)throw profileError;profile=p||{};}
  $('addBtn').classList.toggle('hidden',!isAdmin);
  await load();
  $('loading').style.display='none';
  // Article details are rendered only by the canonical /articles/:id server route.
}catch(e){
  console.error(e);
  $('loading').innerHTML='<div class="rounded-2xl bg-white p-6 text-center"><div class="text-red-600 font-bold">تعذر تحميل المقالات</div><div class="mt-2 text-xs text-slate-400">'+esc(e.message)+'</div></div>';
}})();
})();
