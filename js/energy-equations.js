/* Shared clinical energy equations used by patient profile and quick calculator. */
(function (root) {
  'use strict';

  function schofieldBMR(gender, age, weight) {
    if (!['male', 'female'].includes(gender) || !Number.isFinite(age) || age < 0 || !Number.isFinite(weight) || weight <= 0) return null;
    let bmr, group;
    if (age < 3) {
      bmr = gender === 'male' ? 59.512 * weight - 30.4 : 58.317 * weight - 31.1;
      group = gender === 'male' ? '<3 سنوات — ذكر' : '<3 سنوات — أنثى';
    } else if (age < 10) {
      bmr = gender === 'male' ? 22.706 * weight + 504.3 : 20.315 * weight + 485.9;
      group = gender === 'male' ? '3–10 سنوات — ذكر' : '3–10 سنوات — أنثى';
    } else if (age < 18) {
      bmr = gender === 'male' ? 17.686 * weight + 658.2 : 13.384 * weight + 692.6;
      group = gender === 'male' ? '10–18 سنوات — ذكر' : '10–18 سنة — أنثى';
    } else if (age < 30) {
      bmr = gender === 'male' ? 15.057 * weight + 692.2 : 14.818 * weight + 486.6;
      group = gender === 'male' ? '18–30 سنة — ذكر' : '18–30 سنة — أنثى';
    } else if (age < 60) {
      bmr = gender === 'male' ? 11.472 * weight + 873.1 : 8.126 * weight + 845.6;
      group = gender === 'male' ? '30–60 سنة — ذكر' : '30–60 سنة — أنثى';
    } else {
      bmr = gender === 'male' ? 11.711 * weight + 587.7 : 9.082 * weight + 658.5;
      group = gender === 'male' ? '≥60 سنة — ذكر' : '≥60 سنة — أنثى';
    }
    return { bmr, group };
  }

  function calculateBMR({ equation, gender, age, weight, height }) {
    if (!['male', 'female'].includes(gender) || !Number.isFinite(age) || age < 0 || !Number.isFinite(weight) || weight <= 0) {
      return { error: 'أدخل النوع والعمر والوزن بصورة صحيحة.' };
    }
    if (equation === 'mifflin') {
      if (!Number.isFinite(height) || height < 30 || height > 260) return { error: 'معادلة Mifflin-St Jeor تتطلب طولًا صحيحًا (30–260 سم).' };
      return { bmr: (10 * weight) + (6.25 * height) - (5 * age) + (gender === 'male' ? 5 : -161), group: '—' };
    }
    const result = schofieldBMR(gender, age, weight);
    return result || { error: 'تعذر تحديد معادلة Schofield لهذه البيانات.' };
  }

  root.DPEnergyEquations = Object.freeze({ calculateBMR, schofieldBMR });
})(window);
