(() => {
/* =========================================================

 * ENERGY / MACRO CALCULATOR
 * ========================================================= */

const calcDb = window.DietPlannerAccess?.supabaseClient;
if (!calcDb) console.error("Diet Planner access layer is unavailable to the calculator.");
const urlParams = new URLSearchParams(window.location.search);
let calcResolvedPatientId = urlParams.get('id') || urlParams.get('patient') || urlParams.get('patient_id');
let calcInitialized = false;
let calcEventsBound = false;
let lastEnergyCalculation = null;
let selectedEnergyEquation = 'mifflin';
let calcPatientDemographics = null;

function calcShowToast(msg, type = 'success') {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const bgColor = type === 'error' ? 'bg-rose-600' : 'bg-emerald-600';
    const toast = document.createElement('div');
    toast.className = `${bgColor} text-white font-bold text-xs px-4 py-3 rounded-xl shadow-lg flex items-center gap-2 transition-all transform translate-y-2 opacity-0 pointer-events-auto`;
    toast.innerHTML = `<i class="fa-solid ${type === 'error' ? 'fa-circle-exclamation' : 'fa-circle-check'}"></i> <span>${msg}</span>`;
    container.appendChild(toast);
    setTimeout(() => toast.classList.remove('translate-y-2', 'opacity-0'), 10);
    setTimeout(() => {
        toast.classList.add('opacity-0', 'translate-y-2');
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

function getPatientAgeFromRecord(birthDate, storedAge) {
    if (birthDate) {
        const parts = String(birthDate).slice(0, 10).split('-').map(Number);
        if (parts.length === 3 && parts.every(Number.isFinite)) {
            const [year, month, day] = parts;
            const today = new Date();
            let age = today.getFullYear() - year;
            if (today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day)) age -= 1;
            return age >= 0 ? age : null;
        }
    }
    if (storedAge == null || storedAge === '') return null;
    const fallback = Number(storedAge);
    return Number.isFinite(fallback) && fallback >= 0 ? fallback : null;
}

function renderPatientDemographics() {
    const data = calcPatientDemographics || {};
    const values = {
        energyPatientGender: data.gender === 'male' ? 'ذكر' : data.gender === 'female' ? 'أنثى' : 'غير مسجل',
        energyPatientAge: Number.isFinite(data.age) ? String(data.age) + ' سنة' : 'غير مسجل',
        energyPatientHeight: Number.isFinite(data.height) ? String(data.height) + ' سم' : 'غير مسجل'
    };
    Object.entries(values).forEach(([id, value]) => {
        const node = document.getElementById(id);
        if (node) node.textContent = value;
    });
}
function canApproveEnergyTargets() {
    return window.DietPlannerPatientProfileAccess?.canManagePatientCare?.() === true;
}

        function selectEnergyEquation(eq) {
            selectedEnergyEquation = eq === 'schofield' ? 'schofield' : 'mifflin';

            const mifflinBtn = document.getElementById('eqBtnMifflin');
            const schofieldBtn = document.getElementById('eqBtnSchofield');

            const active = 'flex-1 lg:flex-none px-5 py-2.5 rounded-lg text-xs font-extrabold transition bg-white text-emerald-700 shadow-sm';
            const inactive = 'flex-1 lg:flex-none px-5 py-2.5 rounded-lg text-xs font-extrabold transition text-slate-500';
            if (mifflinBtn) mifflinBtn.className = selectedEnergyEquation === 'mifflin' ? active : inactive;
            if (schofieldBtn) schofieldBtn.className = selectedEnergyEquation === 'schofield' ? active : inactive;

            const equationLabel = document.getElementById('resEquation');
            if (equationLabel) equationLabel.textContent =
                selectedEnergyEquation === 'mifflin' ? 'Mifflin-St Jeor' : 'Schofield';

        }

        function calculateSelectedEnergy() {
            lastEnergyCalculation = null;
            const pendingButton = document.getElementById('approveEnergyTargetsBtn');
            if (pendingButton) pendingButton.disabled = true;
            const gender = calcPatientDemographics?.gender;
            const age = calcPatientDemographics?.age;
            const height = calcPatientDemographics?.height;
            const weight = parseFloat(document.getElementById('energyWeight').value);
            const activity = Number(document.getElementById('calcActivity').value);
            const stress = Number(document.getElementById('calcStress').value);

            if (!['male', 'female'].includes(gender) || !Number.isFinite(age) || age < 0) {
                calcShowToast('بيانات النوع أو تاريخ الميلاد غير مكتملة. حدّث بيانات المريض أولاً.', 'error');
                return;
            }
            if (!Number.isFinite(weight) || weight <= 0) {
                calcShowToast('أدخل الوزن الحالي بشكل صحيح أولاً', 'error');
                return;
            }
            if (!Number.isFinite(activity) || activity <= 0 || activity > 3.5) {
                calcShowToast('أدخل معامل النشاط البدني كرقم أكبر من صفر ولا يتجاوز 3.5', 'error');
                return;
            }
            if (!Number.isFinite(stress) || stress <= 0 || stress > 5) {
                calcShowToast('أدخل معامل الإجهاد كرقم أكبر من صفر ولا يتجاوز 5', 'error');
                return;
            }

            let bmr;
            let group;

            if (selectedEnergyEquation === 'mifflin') {
                if (!Number.isFinite(height) || height < 30 || height > 260) {
                    calcShowToast('أدخل الطول لأن معادلة Mifflin-St Jeor تحتاج الطول', 'error');
                    return;
                }
                bmr = (10 * weight) + (6.25 * height) - (5 * age) + (gender === 'male' ? 5 : -161);
                group = '—';
            } else {
                const s = schofieldBMR(gender, age, weight);
                if (!s) {
                    calcShowToast('تعذر تحديد معادلة Schofield لهذه البيانات', 'error');
                    return;
                }
                bmr = s.bmr;
                group = s.group;
            }

            const roundedBmr = Math.round(bmr);
            const tdee = Math.round(roundedBmr * activity * stress);
            lastEnergyCalculation = { bmr: roundedBmr, tdee, group, activity, stress };
            const approveButton = document.getElementById('approveEnergyTargetsBtn');
            if (approveButton) approveButton.disabled = !canApproveEnergyTargets();

            document.getElementById('resBMR').textContent = roundedBmr;
            document.getElementById('resTDEE').textContent = tdee;

            document.getElementById('resEquation').textContent =
                selectedEnergyEquation === 'mifflin' ? 'Mifflin-St Jeor' : 'Schofield';

            updateTargetAndMacros();
        }

        // Schofield 1985 / FAO-WHO-UNU equations, BMR from body weight.
        // kcal/day; W = body weight in kg.
        function schofieldBMR(gender, age, weight) {
            let bmr = 0;
            let group = '';

            if (age < 3) {
                if (gender === 'male') {
                    bmr = 59.512 * weight - 30.4;
                    group = '<3 سنوات — ذكر';
                } else {
                    bmr = 58.317 * weight - 31.1;
                    group = '<3 سنوات — أنثى';
                }
            } else if (age < 10) {
                if (gender === 'male') {
                    bmr = 22.706 * weight + 504.3;
                    group = '3–10 سنوات — ذكر';
                } else {
                    bmr = 20.315 * weight + 485.9;
                    group = '3–10 سنوات — أنثى';
                }
            } else if (age < 18) {
                if (gender === 'male') {
                    bmr = 17.686 * weight + 658.2;
                    group = '10–18 سنوات — ذكر';
                } else {
                    bmr = 13.384 * weight + 692.6;
                    group = '10–18 سنة — أنثى';
                }
            } else if (age < 30) {
                if (gender === 'male') {
                    bmr = 15.057 * weight + 692.2;
                    group = '18–30 سنة — ذكر';
                } else {
                    bmr = 14.818 * weight + 486.6;
                    group = '18–30 سنة — أنثى';
                }
            } else if (age < 60) {
                if (gender === 'male') {
                    bmr = 11.472 * weight + 873.1;
                    group = '30–60 سنة — ذكر';
                } else {
                    bmr = 8.126 * weight + 845.6;
                    group = '30–60 سنة — أنثى';
                }
            } else {
                if (gender === 'male') {
                    bmr = 11.711 * weight + 587.7;
                    group = '≥60 سنة — ذكر';
                } else {
                    bmr = 9.082 * weight + 658.5;
                    group = '≥60 سنة — أنثى';
                }
            }

            return { bmr, group };
        }

        function updateTargetAndMacros() {
            const tdee = parseInt(document.getElementById('resTDEE').textContent) || 0;
            const rawAdj = document.getElementById('calcAdjustment').value;
            const adj = (rawAdj === '' || rawAdj === '-' || isNaN(parseInt(rawAdj, 10))) ? 0 : parseInt(rawAdj, 10);
            
            const targetCal = tdee > 0 ? (tdee + adj) : (adj > 0 ? adj : 0);
            document.getElementById('finalTargetCal').textContent = Math.max(0, targetCal);

            const pPercent = parseFloat(document.getElementById('macroProPercent').value) || 0;
            const cPercent = parseFloat(document.getElementById('macroCarbPercent').value) || 0;
            const fPercent = parseFloat(document.getElementById('macroFatPercent').value) || 0;
            const totalPercent = pPercent + cPercent + fPercent;

            const alertEl = document.getElementById('macroTotalAlert');
            if (totalPercent !== 100) {
                alertEl.textContent = `المجموع الحالي: ${totalPercent}% (يجب أن يكون 100%)`;
                alertEl.className = "mt-2 text-[10px] font-bold text-center p-1 rounded bg-rose-100 text-rose-700 block";
            } else {
                alertEl.classList.add('hidden');
            }

            if (targetCal > 0 && totalPercent === 100) {
                document.getElementById('macroProGrams').textContent = Math.round((targetCal * (pPercent/100)) / 4) + 'g';
                document.getElementById('macroCarbGrams').textContent = Math.round((targetCal * (cPercent/100)) / 4) + 'g';
                document.getElementById('macroFatGrams').textContent = Math.round((targetCal * (fPercent/100)) / 9) + 'g';
            } else {
                document.getElementById('macroProGrams').textContent = '0g';
                document.getElementById('macroCarbGrams').textContent = '0g';
                document.getElementById('macroFatGrams').textContent = '0g';
            }
        }


async function loadCalculatorPatientData() {
    const authUser = await window.DietPlannerAccess?.getCurrentUser?.();
    if (!authUser) {
        calcShowToast('يجب تسجيل الدخول أولاً', 'error');
        return false;
    }
    if (!calcResolvedPatientId) {
        calcShowToast('لم يتم تحديد المريض', 'error');
        return false;
    }

    const { data, error } = await calcDb
        .from('patients')
        .select('*')
        .eq('id', calcResolvedPatientId)
        .maybeSingle();

    if (error || !data) {
        console.error('Patient energy calculator patient load failed:', error);
        calcShowToast('تعذر تحميل بيانات المريض', 'error');
        return false;
    }

    const genderValue = ['male', 'ذكر'].includes(data.gender) ? 'male' : ['female', 'أنثى'].includes(data.gender) ? 'female' : null;
    const patientAge = getPatientAgeFromRecord(data.birth_date, data.age);
    const patientHeight = data.height == null || data.height === '' ? null : Number(data.height);
    calcPatientDemographics = { gender: genderValue, age: patientAge, height: patientHeight };
    renderPatientDemographics();
    document.getElementById('calcActivity').value = String(data.energy_activity_factor ?? '1.55');
    document.getElementById('calcStress').value = String(data.energy_stress_factor ?? '1');

    const hasApproved = Number(data.energy_target_calories) > 0 && !!data.energy_approved_at;
    if (hasApproved) {
        document.getElementById('energyWeight').value = data.energy_weight_kg ?? '';
        document.getElementById('macroProPercent').value = data.energy_protein_percent ?? 30;
        document.getElementById('macroCarbPercent').value = data.energy_carb_percent ?? 40;
        document.getElementById('macroFatPercent').value = data.energy_fat_percent ?? 30;
        document.getElementById('calcAdjustment').value = data.energy_adjustment ?? 0;
        selectEnergyEquation(data.energy_equation || 'mifflin');
        calculateSelectedEnergy();
        const demographicsChanged = !genderValue || !Number.isFinite(patientAge) || data.energy_gender !== genderValue || Number(data.energy_age) !== Number(patientAge) || (data.energy_height_cm == null ? null : Number(data.energy_height_cm)) !== patientHeight;
        if (demographicsChanged) {
            const status = document.getElementById('energyApprovalStatus');
            if (status) {
                status.classList.remove('is-approved');
                status.classList.add('is-error');
                status.textContent = 'تغيرت بيانات المريض منذ آخر اعتماد؛ راجع الحساب وأعد اعتماد الاحتياجات.';
            }
        }
        document.getElementById('calcAdjustment').value = data.energy_adjustment ?? 0;
        updateTargetAndMacros();

        const status = document.getElementById('energyApprovalStatus');
        if (status) {
            status.classList.add('is-approved');
            status.textContent = 'الاحتياجات معتمدة ومحفوظة لهذا المريض — آخر اعتماد: ' +
                new Date(data.energy_approved_at).toLocaleDateString('ar-EG');
        }
        return true;
    }

    const { data: weights, error: weightError } = await calcDb
        .from('weight_logs')
        .select('weight,measurement_date,created_at')
        .eq('patient_id', calcResolvedPatientId)
        .order('measurement_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(1);

    if (!weightError && weights?.[0]?.weight != null) {
        document.getElementById('energyWeight').value = Number(weights[0].weight);
    }

    document.getElementById('macroProPercent').value = 30;
    document.getElementById('macroCarbPercent').value = 40;
    document.getElementById('macroFatPercent').value = 30;
    document.getElementById('calcAdjustment').value = '-500';
    selectEnergyEquation('mifflin');
    updateTargetAndMacros();

    const status = document.getElementById('energyApprovalStatus');
    if (status) status.textContent = 'أدخل البيانات أو راجعها، ثم احسب الاحتياج واعتمده للمريض.';
    const approveButton = document.getElementById('approveEnergyTargetsBtn');
    if (approveButton) approveButton.disabled = true;
    return true;
}

function markEnergyCalculationStale() {
    lastEnergyCalculation = null;
    const button = document.getElementById('approveEnergyTargetsBtn');
    if (button) button.disabled = true;
    const status = document.getElementById('energyApprovalStatus');
    if (status) {
        status.classList.remove('is-approved');
        status.textContent = 'تم تغيير بيانات الحساب؛ أعد حساب الاحتياج قبل الاعتماد.';
    }
}

async function applyCustomTargetToPatient() {
    if (!canApproveEnergyTargets()) {
        calcShowToast('اعتماد الاحتياجات يتطلب ملكية الملف بصلاحية سارية أو ارتباط متابعة نشطًا.', 'error');
        return;
    }
    if (!lastEnergyCalculation) {
        calcShowToast('احسب الاحتياج بعد إدخال البيانات أولاً', 'error');
        return;
    }

    updateTargetAndMacros();
    const targetCal = Number(document.getElementById('finalTargetCal').textContent) || 0;
    const proGrams = parseInt(document.getElementById('macroProGrams').textContent, 10) || 0;
    const carbGrams = parseInt(document.getElementById('macroCarbGrams').textContent, 10) || 0;
    const fatGrams = parseInt(document.getElementById('macroFatGrams').textContent, 10) || 0;
    const proteinPercent = Number(document.getElementById('macroProPercent').value);
    const carbPercent = Number(document.getElementById('macroCarbPercent').value);
    const fatPercent = Number(document.getElementById('macroFatPercent').value);

    if (Math.abs(proteinPercent + carbPercent + fatPercent - 100) > 0.001) {
        calcShowToast('يجب أن يكون مجموع نسب الماكروز 100% بالضبط', 'error');
        return;
    }
    if (!calcResolvedPatientId || targetCal <= 0) {
        calcShowToast('راجع السعرات المستهدفة قبل الاعتماد', 'error');
        return;
    }

    const payload = {
        energy_equation: selectedEnergyEquation,
        energy_weight_kg: Number(document.getElementById('energyWeight').value),
        energy_activity_factor: lastEnergyCalculation.activity,
        energy_stress_factor: lastEnergyCalculation.stress,
        energy_bmr: lastEnergyCalculation.bmr,
        energy_tdee: lastEnergyCalculation.tdee,
        energy_adjustment: Number(document.getElementById('calcAdjustment').value) || 0,
        energy_target_calories: targetCal,
        energy_protein_percent: proteinPercent,
        energy_carb_percent: carbPercent,
        energy_fat_percent: fatPercent,
        energy_target_protein: proGrams,
        energy_target_carb: carbGrams,
        energy_target_fat: fatGrams
    };

    const button = document.getElementById('approveEnergyTargetsBtn');
    if (button) {
        button.disabled = true;
        button.dataset.originalText = button.innerHTML;
        button.textContent = 'جاري الاعتماد...';
    }

    const { data: updated, error } = await calcDb.rpc('approve_patient_energy_targets', {
        p_patient_id: calcResolvedPatientId,
        p_payload: payload
    });

    if (button) {
        button.disabled = false;
        button.innerHTML = button.dataset.originalText || 'اعتماد الاحتياجات للمريض';
        delete button.dataset.originalText;
    }

    if (error || !updated?.energy_approved_at) {
        console.error('Patient energy approval failed:', error);
        const reason = error?.message || '';
        calcShowToast(
            reason.includes('care_agreement_expired_read_only')
                ? 'انتهى اتفاق المتابعة؛ الملف متاح للقراءة فقط.'
                : 'تعذر اعتماد الاحتياجات. تحقق من صلاحية التعديل والاتصال.',
            'error'
        );
        return;
    }

    const status = document.getElementById('energyApprovalStatus');
    if (status) {
        status.classList.remove('is-error');
        status.classList.add('is-approved');
        status.textContent = 'تم اعتماد وحفظ احتياجات المريض بنجاح — ' +
            new Date(updated.energy_approved_at).toLocaleDateString('ar-EG');
    }
    calcShowToast('تم اعتماد وحفظ الطاقة والماكروز للمريض بنجاح');
}

function bindPatientEnergyCalculator() {
    if (calcEventsBound) return;
    calcEventsBound = true;
    document.getElementById('eqBtnMifflin')?.addEventListener('click', () => {
        selectEnergyEquation('mifflin');
        markEnergyCalculationStale();
    });
    document.getElementById('eqBtnSchofield')?.addEventListener('click', () => {
        selectEnergyEquation('schofield');
        markEnergyCalculationStale();
    });
    document.getElementById('calculateEnergyBtn')?.addEventListener('click', calculateSelectedEnergy);
    document.getElementById('approveEnergyTargetsBtn')?.addEventListener('click', applyCustomTargetToPatient);

    ['energyWeight', 'calcActivity', 'calcStress'].forEach(id => {
        document.getElementById(id)?.addEventListener('input', markEnergyCalculationStale);
        document.getElementById(id)?.addEventListener('change', markEnergyCalculationStale);
    });
    ['calcAdjustment', 'macroProPercent', 'macroCarbPercent', 'macroFatPercent'].forEach(id => {
        document.getElementById(id)?.addEventListener('input', updateTargetAndMacros);
    });
}

async function initCalculator() {
    if (calcInitialized) return true;

    const params = new URLSearchParams(window.location.search);
    calcResolvedPatientId = params.get('id') || params.get('patient') || params.get('patient_id');
    if (!calcResolvedPatientId) {
        calcShowToast('لم يتم تحديد المريض', 'error');
        return false;
    }

    try {
        bindPatientEnergyCalculator();
        const loaded = await loadCalculatorPatientData();
        calcInitialized = loaded === true;
        return calcInitialized;
    } catch (error) {
        console.error('Patient energy calculator initialization failed:', error);
        calcInitialized = false;
        calcShowToast('تعذر تحميل حاسبة الطاقة والماكروز', 'error');
        return false;
    }
}

window.initCalculator = initCalculator;
window.selectEnergyEquation = selectEnergyEquation;
window.calculateSelectedEnergy = calculateSelectedEnergy;
window.updateTargetAndMacros = updateTargetAndMacros;
window.applyCustomTargetToPatient = applyCustomTargetToPatient;
})();