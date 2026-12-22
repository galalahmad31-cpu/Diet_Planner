(() => {
 'use strict';
 const sb=window.DietPlannerAccess?.supabaseClient,$=id=>document.getElementById(id);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const date=v=>v?new Date(v).toLocaleDateString('ar-EG',{year:'numeric',month:'long',day:'numeric'}):'—';
 async function load(){
  const host=$('myRewardsContent');if(!host||!sb)return;
  host.innerHTML='<p class="my-rewards-muted">جاري تحميل برامج المكافآت...</p>';
  try{
   const {data,error}=await sb.rpc('get_my_rewards_dashboard');if(error)throw error;
   const referralsOn=!!data?.referrals_enabled,loyaltyOn=!!data?.loyalty_enabled;
   const rewards=Array.isArray(data?.rewards)?data.rewards:[];
   const rules=Array.isArray(data?.rules)?data.rules:[];
   const referralRules=rules.filter(x=>x.rule_type==='referral'),loyaltyRules=rules.filter(x=>x.rule_type==='loyalty');
   const code=data?.referral_code||'',shareUrl=code?new URL('index.html',location.href):null;
   if(shareUrl)shareUrl.searchParams.set('ref',code);
   const progress=(items,type,current)=>items.map(rule=>{
    const threshold=Number(rule.threshold_value||0),achieved=threshold?Math.floor(current/threshold):0,cap=Number(rule.max_rewards_per_user||0),complete=cap>0&&achieved>=cap;
    const target=threshold*(complete?cap:achieved+1);
    return '<article class="my-rewards-progress"><div><strong>'+(type==='referral'?'الإحالات الناجحة':'أيام الاشتراك المدفوعة')+'</strong><span>'+(complete?'اكتملت المكافآت المتاحة':Math.min(current,target).toLocaleString('ar-EG')+' / '+target.toLocaleString('ar-EG')+' · خصم '+Number(rule.discount_percent)+'%')+'</span></div><div class="my-rewards-progress-track"><i style="width:'+(target?Math.min(100,current/target*100):0)+'%"></i></div></article>';
   }).join('');
   const rewardRows=rewards.map(r=>'<article class="my-reward-item"><div><strong>'+(r.source_type==='referral'?'مكافأة الإحالات':'مكافأة الولاء')+'</strong><small>كوبون '+esc(r.coupon_code||'—')+' · خصم '+Number(r.discount_value||0)+'%</small><small>تنتهي: '+date(r.expires_at)+'</small></div><span>'+(r.status==='issued'?'متاحة':r.status==='redeemed'?'مستخدمة':r.status==='expired'?'منتهية':'ملغاة')+'</span></article>').join('');
   let out='';
   if(!referralsOn&&!loyaltyOn)out+='<div class="my-rewards-notice">برنامجا الولاء والإحالات غير متاحين حاليًا.</div>';
   if(referralsOn){
    out+='<section class="my-rewards-program"><h3>برنامج الإحالات</h3>';
    if(code)out+='<div class="my-rewards-code"><span>كود الدعوة الشخصي</span><strong dir="ltr">'+esc(code)+'</strong><button type="button" id="copyReferralCode">نسخ رابط الدعوة</button></div>';
    out+='<div class="my-rewards-stats"><div><span>إحالات ناجحة</span><strong>'+Number(data?.qualified_referrals||0).toLocaleString('ar-EG')+'</strong></div><div><span>قيد الانتظار</span><strong>'+Number(data?.pending_referrals||0).toLocaleString('ar-EG')+'</strong></div></div>';
    if(referralRules.length)out+='<section class="my-rewards-section"><h4>التقدم نحو مكافآت الإحالات</h4>'+progress(referralRules,'referral',Number(data?.qualified_referrals||0))+'</section>';
    out+='</section>';
   }
   if(loyaltyOn){
    out+='<section class="my-rewards-program"><h3>برنامج الولاء</h3><div class="my-rewards-stats"><div><span>أيام الاشتراك المدفوعة</span><strong>'+Number(data?.paid_days||0).toLocaleString('ar-EG')+'</strong></div></div>';
    if(loyaltyRules.length)out+='<section class="my-rewards-section"><h4>التقدم نحو مكافآت الولاء</h4>'+progress(loyaltyRules,'loyalty',Number(data?.paid_days||0))+'</section>';
    out+='<p class="my-rewards-muted">تُحتسب أيام الاشتراك المدفوعة فقط، ولا تشمل التجارب المجانية.</p></section>';
   }
   out+='<section class="my-rewards-section"><h3>سجل مكافآتي</h3>'+(rewardRows||'<p class="my-rewards-muted">لا توجد مكافآت مسجلة حتى الآن.</p>')+'</section>';
   host.innerHTML=out;
   $('copyReferralCode')?.addEventListener('click',async()=>{
    try{await navigator.clipboard.writeText(shareUrl.toString());$('copyReferralCode').textContent='تم نسخ الرابط';}
    catch{const f=document.createElement('textarea');f.value=shareUrl.toString();document.body.appendChild(f);f.select();document.execCommand('copy');f.remove();$('copyReferralCode').textContent='تم نسخ الرابط';}
   });
  }catch(e){console.error('Rewards dashboard failed:',e);host.innerHTML='<p class="my-rewards-muted">تعذر تحميل بيانات المكافآت حاليًا. حاول تحديث الصفحة.</p>';}
 }
 document.addEventListener('DOMContentLoaded',load);
 window.DPRewards=Object.freeze({load});
})();