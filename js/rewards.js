(() => {
 'use strict';
 const sb=window.DietPlannerAccess?.supabaseClient;
 const $=id=>document.getElementById(id);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const date=v=>v?new Date(v).toLocaleDateString('ar-EG',{year:'numeric',month:'long',day:'numeric'}):'—';

 function setRewardsVisibility(visible){
  const tab=$('profileTabRewards'),panel=$('profilePanelRewards');
  if(tab)tab.hidden=!visible;
  if(panel)panel.hidden=true;
  if(!visible&&tab?.getAttribute('aria-selected')==='true'){
   const doctorTab=$('profileTabDoctor');
   doctorTab?.click();
  }
 }

 const progress=(items,type,current)=>items.map(rule=>{
  const threshold=Number(rule.threshold_value||0);
  const achieved=threshold?Math.floor(current/threshold):0;
  const cap=Number(rule.max_rewards_per_user||0);
  const complete=cap>0&&achieved>=cap;
  const target=threshold*(complete?cap:achieved+1);
  return '<article class="my-rewards-progress"><div><strong>'+(type==='referral'?'الإحالات الناجحة':'أيام الاشتراك المدفوعة')+'</strong><span>'+(complete?'اكتملت المكافآت المتاحة':Math.min(current,target).toLocaleString('ar-EG')+' / '+target.toLocaleString('ar-EG')+' · خصم '+Number(rule.discount_percent)+'%')+'</span></div><div class="my-rewards-progress-track"><i style="width:'+(target?Math.min(100,current/target*100):0)+'%"></i></div></article>';
 }).join('');

 function renderRewards(data){
  const host=$('myRewardsContent');
  const referralsOn=data?.referrals_enabled===true;
  const loyaltyOn=data?.loyalty_enabled===true;
  if(!referralsOn&&!loyaltyOn){
   setRewardsVisibility(false);
   if(host)host.replaceChildren();
   return;
  }

  setRewardsVisibility(true);
  if(!host)return;
  const rewards=Array.isArray(data?.rewards)?data.rewards:[];
  const rules=Array.isArray(data?.rules)?data.rules:[];
  const referralRules=rules.filter(x=>x.rule_type==='referral');
  const loyaltyRules=rules.filter(x=>x.rule_type==='loyalty');
  const code=data?.referral_code||'';
  const shareUrl=code?new URL('index.html',location.href):null;
  if(shareUrl)shareUrl.searchParams.set('ref',code);

  const visibleRewards=rewards.filter(r=>
   (r.source_type==='referral'&&referralsOn)||(r.source_type==='loyalty'&&loyaltyOn)
  );
  const rewardRows=visibleRewards.map(r=>
   '<article class="my-reward-item"><div><strong>'+(r.source_type==='referral'?'مكافأة الإحالات':'مكافأة الولاء')+'</strong><small>كوبون '+esc(r.coupon_code||'—')+' · خصم '+Number(r.discount_value||0)+'%</small><small>النطاق: '+(r.target_type==='book'?'الكتب':'الاشتراكات')+' · تنتهي: '+date(r.expires_at)+'</small></div><span>'+(r.status==='issued'?'متاحة':r.status==='redeemed'?'مستخدمة':r.status==='expired'?'منتهية':'ملغاة')+'</span></article>'
  ).join('');

  let out='';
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
  if(visibleRewards.length)out+='<section class="my-rewards-section"><h3>سجل مكافآتي</h3>'+rewardRows+'</section>';
  host.innerHTML=out;

  $('copyReferralCode')?.addEventListener('click',async()=>{
   const button=$('copyReferralCode');
   try{
    await navigator.clipboard.writeText(shareUrl.toString());
   }catch{
    const field=document.createElement('textarea');
    field.value=shareUrl.toString();
    document.body.appendChild(field);field.select();document.execCommand('copy');field.remove();
   }
   if(button)button.textContent='تم نسخ الرابط';
  });
 }

 async function load(){
  const host=$('myRewardsContent');
  if(!host||!sb)return;
  try{
   const {data,error}=await sb.rpc('get_my_rewards_dashboard');
   if(error)throw error;
   renderRewards(data);
  }catch(error){
   console.error('Rewards dashboard failed:',error);
   // Fail closed: do not show a program whose availability could not be verified.
   setRewardsVisibility(false);
   host.replaceChildren();
  }
 }
 document.addEventListener('DOMContentLoaded',load);
 window.DPRewards=Object.freeze({load});
})();