(() => {
  'use strict';

  const sb = window.DietPlannerAccess?.supabaseClient;
  const $ = (id) => document.getElementById(id);
  const state = { user: null, plans: [], subscriptions: [], selectedPlanId: null, selectedPaymentMethodId: null, currentSubscription: null, couponPreview: null, couponRequest: 0, confirm: null, toastTimer: null, modalReturnFocus: null };

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#039;' }[c]));

  function toast(message) {
    const el = $('subscriptionToast') || $('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.remove('hidden');
    el.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.classList.remove('show');
      if (el.id === 'subscriptionToast') el.classList.add('hidden');
    }, 3000);
  }

  function errorMessage(error, trial = false) {
    const m = String(error?.message || error || '').toLowerCase();
    if (m.includes('authentication required')) return 'انتهت جلسة الدخول. سجل الدخول مرة أخرى.';
    if (m.includes('permission denied') || error?.code === '42501') return 'لا توجد صلاحية لتنفيذ العملية حاليًا.';
    if (m.includes('plan is not available') || m.includes('subscription plan is not available')) return 'خطة الاشتراك غير متاحة حاليًا.';
    if (m.includes('invalid plan duration') || m.includes('invalid subscription duration')) return 'مدة خطة الاشتراك غير صحيحة.';
    if (m.includes('free trial has already been used')) return 'لقد تم استخدام التجربة المجانية لهذا الحساب من قبل.';
    if (m.includes('already have an active subscription')) return 'لديك اشتراك فعال بالفعل.';
    return trial ? 'تعذر بدء التجربة المجانية حاليًا.' : 'تعذر إنشاء طلب الاشتراك حاليًا.';
  }

  function showError(context, error, trial = false) {
    console.error(context, error);
    toast(errorMessage(error, trial));
  }

  async function loadUser() {
    if (!sb) throw new Error('Supabase client is unavailable');
    const { data, error } = await sb.auth.getUser();
    if (error) throw error;
    if (!data?.user) {
      state.user = null;
      return false;
    }
    state.user = data.user;
    return true;
  }

  async function loadData() {
    const { data: plans, error: planError } = await sb
      .from('subscription_plans').select('*').eq('is_active', true).order('price', { ascending: true });
    if (planError) throw planError;

    const { data: subscriptions, error: subError } = await sb
      .from('subscriptions')
      .select('id,user_id,start_date,expiry_date,status,notes,created_at,updated_at,full_name,plan_id,payment_proof_path,is_free_trial')
      .eq('user_id', state.user.id)
      .order('created_at', { ascending: false });
    if (subError) throw subError;

    state.plans = plans || [];
    state.subscriptions = subscriptions || [];
    render();

    // Open the requested plan directly when arriving from the profile page.
    const requestedPlanId = new URLSearchParams(window.location.search).get('plan');
    if (requestedPlanId && state.plans.some(plan => String(plan.id) === requestedPlanId)) {
      openSubscribe(requestedPlanId);
    }
  }

  function todayKey() {
    if (typeof window.DPDate?.todayKey === 'function') return window.DPDate.todayKey();
    const now = new Date();
    return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  }

  function activeSubscription() {
    const today = todayKey();
    return state.subscriptions.find(s => s.status === 'paid' && s.start_date && s.expiry_date && s.start_date <= today && s.expiry_date >= today) || null;
  }

  function pendingSubscription() {
    return state.subscriptions.find(s => s.status === 'pending') || null;
  }

  function trialUsed() {
    return state.subscriptions.some(s => s.is_free_trial === true || state.plans.some(p => String(p.id) === String(s.plan_id) && p.is_free_trial === true));
  }

  function getPaymentMethods(plan) {
    if (Array.isArray(plan?.payment_methods)) return plan.payment_methods.filter(item => item && item.name && item.details);
    const legacy = String(plan?.payment_method || '').trim();
    return legacy && !plan?.is_free_trial ? [{ id: 'legacy', name: 'طريقة الدفع الحالية', details: legacy, instructions: '' }] : [];
  }

  function renderPaymentMethods(plan) {
    return getPaymentMethods(plan).map(method => '<div class="subscription-payment-method"><strong>' + esc(method.name) + '</strong><span>' + esc(method.details) + '</span>' + (method.instructions ? '<small>' + esc(method.instructions) + '</small>' : '') + '</div>').join('');
  }

  function render() {
    const c = $('plans');
    if (!c) return;
    const active = activeSubscription();
    const pending = pendingSubscription();
    if (!state.plans.length) {
      c.innerHTML = '<div class="empty">لا توجد خطط اشتراك متاحة حاليًا.</div>';
      return;
    }
    c.innerHTML = state.plans.map(plan => {
      const isActive = active?.plan_id === plan.id;
      const isPending = pending?.plan_id === plan.id;
      const used = plan.is_free_trial === true && trialUsed();
      let button;
      if (isActive) button = '<button class="btn btn-outline" disabled>الخطة مفعّلة</button>';
      else if (isPending) button = '<button class="btn btn-outline" data-action="open-pending" data-id="' + esc(pending.id) + '">الطلب قيد المراجعة</button>';
      else if (used) button = '<button class="btn btn-outline" disabled>تم استخدام التجربة</button>';
      else if (plan.is_free_trial === true && active) button = '<button class="btn btn-outline" disabled>غير متاحة أثناء الاشتراك الحالي</button>';
      else button = '<button class="btn btn-primary" data-action="subscribe" data-id="' + esc(plan.id) + '">' + (plan.is_free_trial ? 'ابدأ التجربة' : 'اشتراك') + '</button>';
      const methods = renderPaymentMethods(plan);
      return '<div class="card"><div class="card-top"><h3>' + esc(plan.name) + '</h3><span class="badge">اشتراك</span></div><div class="price">' + Number(plan.price).toLocaleString('ar-EG') + ' <span style="font-size:13px;font-weight:700">جنيه</span></div><div class="duration"><i class="fa-regular fa-calendar"></i> ' + Number(plan.duration_days) + ' يوم</div>' + (methods ? '<div class="method"><strong>طرق التحويل</strong><div class="subscription-payment-methods">' + methods + '</div></div>' : '') + (plan.description ? '<div class="description">' + esc(plan.description) + '</div>' : '') + '<div class="card-actions">' + button + '</div></div>';
    }).join('');
  }

  function setTrialMode(isTrial) {
    const proof = $('paymentProof')?.closest('.form-group');
    const note = $('paymentNote')?.closest('.form-group');
    const coupon = $('subscriptionCouponGroup');
    if (coupon) coupon.style.display = isTrial ? 'none' : '';
    const method = $('paymentMethodGroup');
    if (method) method.style.display = isTrial ? 'none' : '';
    if (proof) proof.style.display = isTrial ? 'none' : '';
    if (note) note.style.display = isTrial ? 'none' : '';
    if ($('submitSubscriptionBtn')) $('submitSubscriptionBtn').textContent = isTrial ? 'بدء التجربة المجانية' : 'إرسال طلب الاشتراك';
  }

  function showSubscriptionPanel() {
    const overlay = $('subscribeModal');
    const dialog = overlay?.querySelector('[role="dialog"]');
    if (!overlay || !dialog) return;
    state.modalReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    overlay.hidden = false;
    overlay.setAttribute('aria-hidden', 'false');
    document.body.classList.add('subscription-modal-open');
    const firstField = dialog.querySelector('input:not([type="hidden"]):not([disabled]),select:not([disabled]),textarea:not([disabled]),button:not([disabled])');
    (firstField || dialog).focus({ preventScroll: true });
  }

  function resetModal() {
    if ($('submitSubscriptionBtn')) { $('submitSubscriptionBtn').style.display = 'inline-block'; $('submitSubscriptionBtn').disabled = false; }
    if ($('pendingActions')) $('pendingActions').style.display = 'none';
    if ($('paymentProof')) $('paymentProof').value = '';
    if ($('paymentNote')) $('paymentNote').value = '';
    if ($('subscriptionCouponCode')) $('subscriptionCouponCode').value = '';
    if ($('subscriptionCouponResult')) { $('subscriptionCouponResult').textContent = ''; $('subscriptionCouponResult').hidden = true; }
    state.couponPreview = null;
    state.couponRequest += 1;
    if ($('paymentMethodSelect')) $('paymentMethodSelect').innerHTML = '';
    if ($('paymentMethodDetails')) $('paymentMethodDetails').textContent = '';
    state.selectedPaymentMethodId = null;
    const title = $('profileSubscribeTitle');
    if (title) title.textContent = 'الاشتراك في الخطة';
    const info = $('selectedPlanInfo');
    if (info) { info.style.display = ''; info.textContent = ''; }
    setTrialMode(false);
  }

  function closeModal() {
    const overlay = $('subscribeModal');
    if (overlay) {
      overlay.hidden = true;
      overlay.setAttribute('aria-hidden', 'true');
    }
    document.body.classList.remove('subscription-modal-open');
    state.selectedPlanId = null;
    state.currentSubscription = null;
    resetModal();
    if (state.modalReturnFocus?.isConnected) state.modalReturnFocus.focus({ preventScroll: true });
    state.modalReturnFocus = null;
  }

  function updateSelectedPaymentMethod() {
    const plan = state.plans.find(item => item.id === state.selectedPlanId);
    const methods = getPaymentMethods(plan);
    const selected = methods.find(item => String(item.id) === String($('paymentMethodSelect')?.value)) || methods[0];
    state.selectedPaymentMethodId = selected?.id ?? null;
    const details = $('paymentMethodDetails');
    if (details) details.innerHTML = selected
      ? '<strong>' + esc(selected.name) + '</strong><span>' + esc(selected.details) + '</span>' + (selected.instructions ? '<small>' + esc(selected.instructions) + '</small>' : '')
      : 'لا توجد طريقة دفع متاحة لهذه الخطة. يرجى التواصل مع الإدارة.';
  }

  function configurePaymentMethods(plan) {
    const methods = getPaymentMethods(plan);
    const select = $('paymentMethodSelect');
    const group = $('paymentMethodGroup');
    if (!select || !group) return;
    select.innerHTML = methods.map((method,index) => '<option value="' + esc(method.id ?? index) + '">' + esc(method.name) + '</option>').join('');
    select.disabled = methods.length === 0;
    select.onchange = updateSelectedPaymentMethod;
    group.style.display = plan?.is_free_trial ? 'none' : '';
    updateSelectedPaymentMethod();
  }

  async function applySubscriptionCoupon() {
    const planId = state.selectedPlanId;
    const code = String($('subscriptionCouponCode')?.value || '').trim().toUpperCase();
    const button = $('applySubscriptionCouponBtn');
    const result = $('subscriptionCouponResult');
    if (!planId || !code) {
      state.couponPreview = null;
      if (result) { result.textContent = 'أدخل كود الخصم أولًا.'; result.hidden = false; }
      return;
    }
    if (!/^[A-Z0-9_-]{3,40}$/.test(code)) {
      state.couponPreview = null;
      if (result) { result.textContent = 'صيغة الكود غير صحيحة.'; result.hidden = false; }
      return;
    }
    const requestId = ++state.couponRequest;
    if (button) { button.disabled = true; button.textContent = 'جاري التحقق...'; }
    if (result) { result.textContent = 'جارٍ التحقق من الكوبون...'; result.hidden = false; }
    try {
      const { data, error } = await sb.rpc('preview_subscription_coupon', { p_plan_id: planId, p_code: code });
      if (error) throw error;
      if (requestId !== state.couponRequest || state.selectedPlanId !== planId) return;
      if (!data?.coupon_id || data.code !== code) throw new Error('تعذر التحقق من الكوبون.');
      state.couponPreview = data;
      if (result) {
        result.textContent = 'تم تطبيق ' + (data.title || data.code) + ' — السعر قبل الخصم: ' +
          Number(data.original_amount).toLocaleString('ar-EG') + ' ج.م، الخصم: ' +
          Number(data.discount_amount).toLocaleString('ar-EG') + ' ج.م، المستحق: ' +
          Number(data.final_amount).toLocaleString('ar-EG') + ' ج.م.';
        result.hidden = false;
      }
    } catch (error) {
      if (requestId !== state.couponRequest) return;
      state.couponPreview = null;
      if (result) { result.textContent = error?.message === 'coupon_usage_limit_reached'
        ? 'تم الوصول إلى الحد الأقصى لاستخدام هذا الكوبون.'
        : 'الكوبون غير صالح أو منتهي أو غير متاح لهذه الخطة.'; result.hidden = false; }
    } finally {
      if (requestId === state.couponRequest && button) { button.disabled = false; button.textContent = 'تطبيق الكوبون'; }
    }
  }

  async function loadReferralInviteeCoupon(planId) {
    const input=$('subscriptionCouponCode');
    if(!input||input.value.trim())return;
    try{
      const {data,error}=await sb.rpc('get_my_referral_invitee_coupon',{p_plan_id:planId});
      if(error)throw error;
      if(!data?.code||state.selectedPlanId!==planId)return;
      input.value=data.code;
      await applySubscriptionCoupon();
      const result=$('subscriptionCouponResult');
      if(result&&state.couponPreview?.code===data.code){
        result.textContent='تم تفعيل خصم الدعوة تلقائيًا ('+Number(data.discount_percent).toLocaleString('ar-EG')+'%)، صالح حتى '+new Date(data.expires_at).toLocaleDateString('ar-EG')+' — '+result.textContent;
      } else if(result&&!state.couponPreview) {
        result.textContent='وجدنا خصم إحالة لهذا الحساب، لكن تعذر تطبيقه على هذه الباقة. اختر باقة أخرى أو أدخل كودًا آخر.';
        result.hidden=false;
      }
    }catch(error){
      console.error('Invitee referral benefit could not be loaded:',error);
      const result=$('subscriptionCouponResult');
      if(result){result.textContent='تعذر تحميل خصم الدعوة تلقائيًا. يمكنك إدخال الكود يدويًا.';result.hidden=false;}
    }
  }

  function openSubscribe(planId) {
    const plan = state.plans.find(p => p.id === planId);
    if (!state.user) return toast('من فضلك سجل الدخول أولًا.');
    if (!plan) return;
    if (!Number.isInteger(Number(plan.duration_days)) || Number(plan.duration_days) <= 0) return toast('مدة خطة الاشتراك غير صحيحة.');
    if (plan.is_free_trial === true && trialUsed()) return toast('لقد تم استخدام التجربة المجانية لهذا الحساب من قبل.');
    if (plan.is_free_trial === true && activeSubscription()) return toast('لا يمكن بدء التجربة المجانية أثناء وجود اشتراك فعّال.');

    resetModal();
    state.selectedPlanId = plan.id;
    const title = $('profileSubscribeTitle');
    if (title) title.textContent = `الاشتراك في الخطة - ${plan.name || 'الخطة'}`;
    const info = $('selectedPlanInfo');
    if (info) {
      info.style.display = '';
      info.innerHTML = `<strong>${esc(plan.name)}</strong>${String(plan.description || '').trim() ? `<span class="profile-selected-plan-description">${esc(String(plan.description).trim())}</span>` : ''}<span>المدة: ${Number(plan.duration_days)} يوم</span><span>السعر: ${Number(plan.price).toLocaleString('ar-EG')} جنيه</span>`;
    }
    configurePaymentMethods(plan);
    setTrialMode(plan.is_free_trial === true);
    showSubscriptionPanel();
    if(plan.is_free_trial!==true)void loadReferralInviteeCoupon(plan.id);
  }

  function openPending(id) {
    const sub = state.subscriptions.find(s => s.id === id);
    if (!sub) return;
    const plan = state.plans.find(p => p.id === sub.plan_id);
    state.currentSubscription = sub;
    state.selectedPlanId = sub.plan_id;
    const title = $('profileSubscribeTitle');
    if (title) title.textContent = `طلب الاشتراك - ${plan?.name || 'الخطة'}`;
    const info = $('selectedPlanInfo');
    if (info) {
      info.style.display = '';
      info.innerHTML = $('profilePlansList')
        ? '<strong>حالة الطلب: قيد المراجعة</strong>'
        : `<strong>${esc(plan?.name || 'الخطة')}</strong><br>الحالة: <strong>قيد المراجعة</strong><br>${plan ? `المدة: ${Number(plan.duration_days)} يوم<br>السعر: ${Number(plan.price).toLocaleString('ar-EG')} جنيه<br>` : ''}${sub.notes ? `الملاحظات: ${esc(sub.notes)}` : ''}`;
    }
    $('paymentProof').value = '';
    $('paymentNote').value = sub.notes || '';
    if ($('paymentMethodGroup')) $('paymentMethodGroup').style.display = 'none';
    $('submitSubscriptionBtn').style.display = 'none';
    $('pendingActions').style.display = 'flex';
    showSubscriptionPanel();
  }

  async function submitSubscription() {
    const plan = state.plans.find(p => p.id === state.selectedPlanId);
    if (!state.user || !plan) return;

    const trial = plan.is_free_trial === true;
    const button = $('submitSubscriptionBtn');
    const file = $('paymentProof').files[0];
    const note = $('paymentNote').value.trim();
    const couponCode = String($('subscriptionCouponCode')?.value || '').trim().toUpperCase();
    if (!trial && couponCode && (!state.couponPreview || state.couponPreview.code !== couponCode)) return toast('تحقق من الكوبون أولًا قبل إرسال الطلب.');
    const selectedMethod = getPaymentMethods(plan).find(method => String(method.id) === String(state.selectedPaymentMethodId));
    const fullName = state.user.user_metadata?.full_name || state.user.user_metadata?.name || state.user.email || null;

    if (!Number.isInteger(Number(plan.duration_days)) || Number(plan.duration_days) <= 0) return toast('مدة خطة الاشتراك غير صحيحة.');
    if (trial && trialUsed()) return toast('لقد تم استخدام التجربة المجانية لهذا الحساب من قبل.');
    if (trial && activeSubscription()) return toast('لا يمكن بدء التجربة المجانية أثناء وجود اشتراك فعّال.');
    if (!trial) {
      if (!selectedMethod) return toast('اختر طريقة التحويل المناسبة أولًا.');
      if (!file) return toast('من فضلك أرفق صورة التحويل.');
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return toast('يرجى اختيار صورة صحيحة.');
      if (file.size > 5 * 1024 * 1024) return toast('حجم الصورة يجب ألا يتجاوز 5 ميجابايت.');
    }

    button.disabled = true;
    button.textContent = trial ? 'جاري بدء التجربة...' : 'جاري إرسال الطلب...';

    let filePath = null;
    try {
      if (!trial) {
        const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' })[file.type];
        filePath = `${state.user.id}/transfer-${Date.now()}.${ext}`;
        const { error } = await sb.storage.from('subscription-proofs').upload(filePath, file, { cacheControl: '3600', upsert: false });
        if (error) throw error;
      }

      const { data, error } = await sb.rpc('create_subscription', {
        p_plan_id: plan.id,
        p_full_name: fullName,
        p_notes: trial ? null : ([
          'طريقة الدفع المختارة: ' + selectedMethod.name,
          'بيانات التحويل: ' + selectedMethod.details,
          selectedMethod.instructions ? 'تعليمات: ' + selectedMethod.instructions : '',
          note ? 'ملاحظات المستخدم: ' + note : ''
        ].filter(Boolean).join('\n')),
        p_payment_proof_path: filePath,
        p_coupon_code: trial ? null : (state.couponPreview?.code || null)
      });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error || 'تعذر إتمام عملية الاشتراك.');

      filePath = null;
      closeModal();
      toast(trial ? 'تم بدء التجربة المجانية بنجاح.' : 'تم إرسال طلب الاشتراك بنجاح، وسيتم مراجعته وتفعيله يدويًا.');
      await loadData();
      window.dispatchEvent(new CustomEvent('dietplanner:subscription-updated'));
    } catch (error) {
      console.error('subscription failed:', error);
      if (filePath) await sb.storage.from('subscription-proofs').remove([filePath]).catch(() => {});
      showError('subscription failed', error, trial);
    } finally {
      button.disabled = false;
      button.textContent = trial ? 'بدء التجربة المجانية' : 'إرسال طلب الاشتراك';
    }
  }

  async function replacePendingProof() {
    const sub = state.currentSubscription;
    const file = $('paymentProof').files[0];
    if (!sub || sub.status !== 'pending') return toast('لا يمكن تعديل إثبات الدفع الآن.');
    if (!file) return toast('اختر صورة الإثبات الجديدة أولًا.');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) return toast('صورة غير صالحة أو أكبر من 5 ميجابايت.');

    const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' })[file.type];
    const newPath = `${state.user.id}/transfer-${Date.now()}.${ext}`;
    try {
      const upload = await sb.storage.from('subscription-proofs').upload(newPath, file, { cacheControl: '3600', upsert: false });
      if (upload.error) throw upload.error;
      const update = await sb.from('subscriptions').update({ payment_proof_path: newPath }).eq('id', sub.id).eq('user_id', state.user.id).eq('status', 'pending').select('id');
      if (update.error) throw update.error;
      if (!update.data?.length) throw new Error('تغيّرت حالة طلب الاشتراك؛ لم يتم استبدال إثبات الدفع.');
      if (sub.payment_proof_path) await sb.storage.from('subscription-proofs').remove([sub.payment_proof_path]).catch(() => {});
      closeModal();
      toast('تم تعديل إثبات الدفع بنجاح.');
      await loadData();
      window.dispatchEvent(new CustomEvent('dietplanner:subscription-updated'));
    } catch (error) {
      await sb.storage.from('subscription-proofs').remove([newPath]).catch(() => {});
      showError('replace proof failed', error);
    }
  }

  async function cancelPending() {
    const sub = state.currentSubscription;
    if (!sub || sub.status !== 'pending') return false;
    const confirmed = await window.DPConfirm?.ask({ title: 'إلغاء طلب الاشتراك؟', message: 'هل أنت متأكد من إلغاء طلب الاشتراك؟', confirmText: 'إلغاء الطلب', variant: 'danger' });
    if (!confirmed) return false;
    try {
      const { data, error } = await sb.rpc('cancel_pending_subscription', { p_subscription_id: sub.id });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.message || 'تعذر إلغاء طلب الاشتراك.');
      if (sub.payment_proof_path) await sb.storage.from('subscription-proofs').remove([sub.payment_proof_path]).catch(() => {});
      closeModal();
      toast('تم إلغاء طلب الاشتراك.');
      await loadData();
      window.dispatchEvent(new CustomEvent('dietplanner:subscription-updated'));
      return true;
    } catch (error) {
      showError('cancel subscription failed', error);
      return false;
    }
  }

  document.addEventListener('click', (e) => {
    if (e.target === $('subscribeModal')) {
      closeModal();
      return;
    }
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const { action, id } = el.dataset;
    if (action === 'subscribe') openSubscribe(id);
    else if (action === 'open-pending') openPending(id);
    else if (action === 'submit-subscription') submitSubscription();
    else if (action === 'apply-subscription-coupon') applySubscriptionCoupon();
    else if (action === 'replace-proof') replacePendingProof();
    else if (action === 'cancel-pending') cancelPending();
    else if (action === 'close-modal') closeModal();
    else if (action === 'dashboard') window.location.href = 'app.html';
    else if (action === 'profile') window.location.href = 'profile.html';
  });

  document.addEventListener('keydown', (event) => {
    const overlay = $('subscribeModal');
    if (!overlay || overlay.hidden) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal();
      return;
    }
    if (event.key !== 'Tab') return;
    const dialog = overlay.querySelector('[role="dialog"]');
    const focusable = [...(dialog?.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])') || [])]
      .filter(element => element.getClientRects().length);
    if (!focusable.length) {
      event.preventDefault();
      dialog?.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  let subscriptionDataPromise = null;

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      if (!(await loadUser())) return;
      subscriptionDataPromise = loadData();
      await subscriptionDataPromise;
    } catch (error) {
      console.error('subscription page initialization failed:', error);
      const c = $('plans');
      if (c) c.innerHTML = '<div class="empty">تعذر تحميل صفحة الاشتراكات. أعد تحميل الصفحة.</div>';
    }
  });

  // Public entry point for profile-page plan details. Wait for the same
  // authenticated plan/subscription data used by the dedicated plans page.
  window.openSubscribeModal = async (planId) => {
    try {
      if (!state.user && !(await loadUser())) {
        toast('لعرض تفاصيل الاشتراك وتنفيذه، يرجى تسجيل الدخول أولًا.');
        return false;
      }
      if (!subscriptionDataPromise) subscriptionDataPromise = loadData();
      await subscriptionDataPromise;

      const requestedId = String(planId);
      const matchingPending = pendingSubscription();
      if (matchingPending && String(matchingPending.plan_id) === requestedId) {
        openPending(matchingPending.id);
        return true;
      }

      openSubscribe(requestedId);
      return state.selectedPlanId != null;
    } catch (error) {
      showError('opening inline subscription form failed', error);
      return false;
    }
  };
  window.cancelPendingSubscriptionForPlan = async (planId) => {
    const pending = state.subscriptions.find(s => s.status === 'pending' && String(s.plan_id) === String(planId));
    if (!pending) return false;
    state.currentSubscription = pending;
    state.selectedPlanId = pending.plan_id;
    return await cancelPending();
  };
  window.closeSubscribeModal = closeModal;
  window.submitSubscription = submitSubscription;
  window.replacePendingProof = replacePendingProof;
  window.cancelPendingSubscription = cancelPending;
})();
