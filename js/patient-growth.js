(() => {
  "use strict";

  const DAY_MS = 86400000;
  const MAX_WHO_AGE_DAYS = 1856;
  const MONTH_DAYS = 30.4375;
  const TABLES = {
    wfa: { male: "WFA_BOYS", female: "WFA_GIRLS" },
    lhfa: { male: "LHFA_BOYS", female: "LHFA_GIRLS" },
    hcfa: { male: "HCFA_BOYS", female: "HCFA_GIRLS" },
    bfa: { male: "BFA_BOYS", female: "BFA_GIRLS" },
    wfl: { male: "WFL_BOYS", female: "WFL_GIRLS" },
    wfh: { male: "WFH_BOYS", female: "WFH_GIRLS" }
  };
  const RESTRICTED_LMS = new Set(["wfa", "bfa", "wfl", "wfh"]);
  const FLAG_LIMITS = { wfa: [-6, 5], lhfa: [-6, 6], bfa: [-5, 5], hcfa: [-5, 5], wfl: [-5, 5], wfh: [-5, 5] };

  function tableFor(indicator, sex) {
    const name = TABLES[indicator]?.[sex];
    const table = name && window.DPWHO2006Data?.[name];
    if (!table) throw new RangeError("WHO reference table is unavailable for this indicator and sex.");
    return table;
  }

  function lookupLms(table, x) {
    if (!Number.isFinite(x)) throw new RangeError("A valid age or length/height is required.");
    const max = table.start + table.step * (table.lms.length - 1);
    if (x < table.start || x > max) throw new RangeError("The measurement is outside the published WHO reference range.");
    const position = (x - table.start) / table.step;
    const lower = Math.floor(position);
    const upper = Math.min(lower + 1, table.lms.length - 1);
    const fraction = position - lower;
    const a = table.lms[lower], b = table.lms[upper];
    if (!a || !b) throw new RangeError("No WHO LMS reference row is available.");
    return {
      l: a[0] + (b[0] - a[0]) * fraction,
      m: a[1] + (b[1] - a[1]) * fraction,
      s: a[2] + (b[2] - a[2]) * fraction
    };
  }

  function valueAtZ(l, m, s, z) {
    if (l === 0) return m * Math.exp(s * z);
    const base = 1 + l * s * z;
    if (base <= 0) return NaN;
    return m * Math.pow(base, 1 / l);
  }

  function lmsZ(value, l, m, s) {
    if (!(value > 0) || !(m > 0) || !(s > 0)) throw new RangeError("A positive measurement is required.");
    return l === 0 ? Math.log(value / m) / s : (Math.pow(value / m, l) - 1) / (l * s);
  }

  function restrictedZ(indicator, value, l, m, s, ordinaryZ) {
    if (!RESTRICTED_LMS.has(indicator) || ordinaryZ >= -3 && ordinaryZ <= 3) return ordinaryZ;
    const minus3 = valueAtZ(l, m, s, -3);
    const minus2 = valueAtZ(l, m, s, -2);
    const plus2 = valueAtZ(l, m, s, 2);
    const plus3 = valueAtZ(l, m, s, 3);
    if (ordinaryZ > 3) return 3 + (value - plus3) / (plus3 - plus2);
    if (ordinaryZ < -3) return -3 + (value - minus3) / (minus2 - minus3);
    return ordinaryZ;
  }

  function zToPercentile(z) {
    if (!Number.isFinite(z) || z < -3 || z > 3) return null;
    const sign = z < 0 ? -1 : 1;
    const a = Math.abs(z) / Math.SQRT2;
    const t = 1 / (1 + 0.3275911 * a);
    const polynomial = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
    const y = 1 - polynomial * Math.exp(-a * a);
    return 50 * (1 + sign * y);
  }

  function evaluate(indicator, sex, value, x) {
    const table = tableFor(indicator, sex);
    const { l, m, s } = lookupLms(table, x);
    const ordinary = lmsZ(value, l, m, s);
    const zScore = restrictedZ(indicator, value, l, m, s, ordinary);
    const flagLimits = FLAG_LIMITS[indicator] || [-5, 5];
    return {
      indicator, value, x, zScore,
      percentile: zToPercentile(zScore),
      median: m,
      flagged: zScore < flagLimits[0] || zScore > flagLimits[1],
      flagLimits
    };
  }

  function localTodayDate() {
    const now = new Date();
    const pad = value => String(value).padStart(2, "0");
    return now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
  }

  function completedAgeYears(birthDate, referenceDate) {
    const parse = value => {
      const match = /^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(String(value || ""));
      return match ? { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) } : null;
    };
    const birth = parse(birthDate), reference = parse(referenceDate);
    if (!birth || !reference) return NaN;
    let years = reference.year - birth.year;
    if (reference.month < birth.month || reference.month === birth.month && reference.day < birth.day) years--;
    return years;
  }

  function ageInDays(birthDate, measurementDate) {
    const parse = value => {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
      if (!match) return NaN;
      return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    };
    const birth = parse(birthDate), measured = parse(measurementDate);
    return Number.isFinite(birth) && Number.isFinite(measured) ? Math.floor((measured - birth) / DAY_MS) : NaN;
  }

  function correctedLengthHeight(log, ageDays) {
    const raw = Number(log.lengthHeight);
    if (!(raw > 0)) return null;
    if (!["recumbent", "standing"].includes(log.position)) return null;
    const under24Months = ageDays < 731;
    if (under24Months && log.position === "standing") return raw + 0.7;
    if (!under24Months && log.position === "recumbent") return raw - 0.7;
    return raw;
  }

  function weightForLengthHeight(log, patient) {
    const ageDays = ageInDays(patient.birth_date, log.date);
    if (!Number.isInteger(ageDays) || ageDays < 0 || ageDays > MAX_WHO_AGE_DAYS) return null;
    const sex = patient.gender === "ذكر" ? "male" : patient.gender === "أنثى" ? "female" : patient.gender;
    const weight = Number(log.weight);
    const lengthHeight = correctedLengthHeight(log, ageDays);
    if (!["male", "female"].includes(sex) || !(weight > 0) || !(lengthHeight > 0)) return null;
    try {
      return ageDays < 731
        ? evaluate("wfl", sex, weight, lengthHeight)
        : evaluate("wfh", sex, weight, lengthHeight);
    } catch (_) {
      return null;
    }
  }

  function indicatorValue(indicator, log, patient) {
    const ageDays = ageInDays(patient.birth_date, log.date);
    if (!Number.isInteger(ageDays) || ageDays < 0 || ageDays > MAX_WHO_AGE_DAYS) return null;
    const sex = patient.gender === "ذكر" ? "male" : patient.gender === "أنثى" ? "female" : patient.gender;
    if (!["male", "female"].includes(sex)) return null;
    const weight = Number(log.weight);
    const lengthHeight = correctedLengthHeight(log, ageDays);
    const head = Number(log.headCircumference);
    try {
      if (indicator === "wfa" && weight > 0) return evaluate("wfa", sex, weight, ageDays);
      if (indicator === "lhfa" && lengthHeight > 0) return evaluate("lhfa", sex, lengthHeight, ageDays);
      if (indicator === "hcfa" && head > 0) return evaluate("hcfa", sex, head, ageDays);
      if (indicator === "bfa" && weight > 0 && lengthHeight > 0) {
        const metres = lengthHeight / 100;
        return evaluate("bfa", sex, weight / (metres * metres), ageDays);
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  function chartMarkup(indicator, sex, patient, logs) {
    const table = tableFor(indicator, sex);
    const xMin = table.start;
    const xMax = table.start + table.step * (table.lms.length - 1);
    const width = 680, height = 270, left = 52, right = 14, top = 18, bottom = 38;
    const plotW = width - left - right, plotH = height - top - bottom;
    const zLines = indicator === "wfa" || indicator === "lhfa" ? [-3, -2, 0, 2, 3] : [-3, -2, -1, 0, 1, 2, 3];
    const samples = [];
    const step = Math.max(1, Math.round((xMax - xMin) / 120));
    for (let x = xMin; x <= xMax; x += step) {
      const lms = lookupLms(table, x);
      const values = zLines.map(z => valueAtZ(lms.l, lms.m, lms.s, z));
      if (values.every(Number.isFinite)) samples.push({ x, values });
    }
    const allValues = samples.flatMap(row => row.values);
    const dataPoints = logs.map(log => ({ log, result: indicatorValue(indicator, log, patient) })).filter(p => p.result);
    const pointValues = dataPoints.map(p => p.result.value);
    const minY = Math.min(...allValues, ...pointValues);
    const maxY = Math.max(...allValues, ...pointValues);
    const yMin = minY - (maxY - minY) * 0.06;
    const yMax = maxY + (maxY - minY) * 0.06;
    const xPos = x => left + ((x - xMin) / (xMax - xMin)) * plotW;
    const yPos = y => top + (1 - ((y - yMin) / (yMax - yMin))) * plotH;
    const colors = zLines.map(z => z === 0 ? "#087F6B" : Math.abs(z) === 1 ? "#3D8F80" : Math.abs(z) === 2 ? "#6488A4" : "#94A3B8");
    const curves = zLines.map((z, i) => {
      const d = samples.map((row, n) => (n ? "L" : "M") + xPos(row.x).toFixed(2) + " " + yPos(row.values[i]).toFixed(2)).join(" ");
      return '<path d="' + d + '" fill="none" stroke="' + colors[i] + '" stroke-width="' + (z === 0 ? 2.5 : 1.25) + '" opacity="' + (z === 0 ? 1 : 0.78) + '"/>';
    }).join("");
    const yTicks = Array.from({ length: 5 }, (_, i) => yMin + (yMax - yMin) * i / 4);
    const grid = yTicks.map(v => '<g><line x1="' + left + '" x2="' + (width - right) + '" y1="' + yPos(v) + '" y2="' + yPos(v) + '" stroke="currentColor" opacity=".12" stroke-dasharray="3 3"/><text x="' + (left - 8) + '" y="' + (yPos(v) + 3) + '" text-anchor="end" fill="currentColor" opacity=".65" font-size="10">' + v.toFixed(1) + '</text></g>').join("");
    const ageTicks = [0, 12, 24, 36, 48, 60].filter(m => m * MONTH_DAYS <= xMax);
    const xAxis = ageTicks.map(m => '<g><line x1="' + xPos(m * MONTH_DAYS) + '" x2="' + xPos(m * MONTH_DAYS) + '" y1="' + top + '" y2="' + (height - bottom) + '" stroke="currentColor" opacity=".08"/><text x="' + xPos(m * MONTH_DAYS) + '" y="' + (height - 13) + '" text-anchor="middle" fill="currentColor" opacity=".7" font-size="10">' + m + '</text></g>').join("");
    const points = dataPoints.map(({ log, result }) => {
      const age = ageInDays(patient.birth_date, log.date);
      const percentile = result.percentile === null ? "NA" : "P" + result.percentile.toFixed(1);
      return '<circle cx="' + xPos(age) + '" cy="' + yPos(result.value) + '" r="4.5" fill="#087F6B" stroke="#fff" stroke-width="1.5"><title>' + String(log.date) + ': ' + Number(result.value).toFixed(1) + ' | Z ' + result.zScore.toFixed(2) + ' | ' + percentile + '</title></circle>';
    }).join("");
    const transitionLine = indicator === "lhfa" || indicator === "bfa"
      ? '<g><line x1="' + xPos(731) + '" x2="' + xPos(731) + '" y1="' + top + '" y2="' + (height - bottom) + '" stroke="#D99A24" stroke-width="1.5" stroke-dasharray="4 3"/><text x="' + (xPos(731) + 5) + '" y="' + (top + 10) + '" fill="#B7791F" font-size="9">24 شهرًا</text></g>'
      : "";
    const unit = indicator === "wfa" ? "kg" : indicator === "bfa" ? "kg/m²" : "cm";
    return '<svg class="growth-chart-svg" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="WHO growth chart">' +
      grid + xAxis + transitionLine + curves + points +
      '<text x="' + (width - right) + '" y="' + (height - 2) + '" text-anchor="end" fill="currentColor" opacity=".65" font-size="10">العمر (شهر)</text>' +
      '<text x="10" y="' + (top + 4) + '" fill="currentColor" opacity=".65" font-size="10">' + unit + '</text></svg>';
  }

  const INDICATORS = [
    { id: "wfa", label: "الوزن للعمر", unit: "kg", metric: "weight" },
    { id: "lhfa", label: "الطول للعمر", unit: "cm", metric: "lengthHeight" },
    { id: "bfa", label: "BMI للعمر", unit: "kg/m²", metric: "bmi" },
    { id: "hcfa", label: "محيط الرأس للعمر", unit: "cm", metric: "headCircumference" }
  ];

  function resultSummary(result, unit) {
    if (!result) return '<div class="growth-result-empty">لا توجد قياسات كافية لهذا المؤشر.</div>';
    const percentile = result.percentile === null ? "NA" : "P" + result.percentile.toFixed(1);
    const flag = result.flagged ? '<p class="growth-result-flag">النتيجة خارج حدود التحقق المرجعية؛ راجع تاريخ القياس والقيمة وأعد القياس عند الحاجة.</p>' : "";
    return '<div class="growth-result-summary"><div><small>Percentile</small><strong>' + percentile + '</strong></div><div><small>Z-score</small><strong>' + result.zScore.toFixed(2) + '</strong></div><div><small>Median</small><strong>' + result.median.toFixed(1) + ' ' + unit + '</strong></div></div>' + flag;
  }

  function render(container, patient, logs) {
    if (!container) return;
    const birth = patient?.birth_date;
    container.hidden = false;
    const sex = patient?.gender === "ذكر" ? "male" : patient?.gender === "أنثى" ? "female" : patient?.gender;
    const todayAge = ageInDays(birth, localTodayDate());
    if (!birth || !["male", "female"].includes(sex) || !Number.isFinite(todayAge) || todayAge < 0) {
      container.innerHTML = '<div class="growth-empty">أدخل تاريخ الميلاد والنوع في البيانات الشخصية لتفعيل متابعة النمو.</div>';
      return;
    }
    if (completedAgeYears(birth, localTodayDate()) >= 19) {
      container.hidden = true;
      container.innerHTML = "";
      return;
    }
    if (todayAge > MAX_WHO_AGE_DAYS) {
      container.innerHTML = '<div class="growth-empty"><strong>مرجع WHO 2007 للأعمار 5–19 سنة غير مفعّل في هذه النسخة.</strong><p>لن نستخدم منحنى WHO 2006 خارج نطاقه العمري.</p></div>';
      return;
    }
    const under24Months = todayAge < 731 || logs.some(log => {
      const age = ageInDays(birth, log.date);
      return Number.isInteger(age) && age >= 0 && age < 731;
    });
    const selected = container.dataset.indicator || "wfa";
    const active = INDICATORS.some(item => item.id === selected) ? selected : "wfa";
    const selectedInfo = INDICATORS.find(item => item.id === active);
    const valid = logs.filter(log => ageInDays(birth, log.date) >= 0 && ageInDays(birth, log.date) <= MAX_WHO_AGE_DAYS);
    const latest = [...valid].reverse().find(log => indicatorValue(active, log, patient));
    const latestResult = latest ? indicatorValue(active, latest, patient) : null;
    const latestSizeResult = [...valid].reverse().map(log => weightForLengthHeight(log, patient)).find(Boolean) || null;
    const termGate = under24Months
      ? '<label class="growth-term-confirm"><input type="checkbox" data-growth-term-confirm> <span>تأكيد سريري: الطفل مولود عند 37 أسبوعًا أو أكثر. (WHO 2006)</span></label>'
      : "";
    const confirmed = !under24Months || container.dataset.termConfirmed === "true";
    const graph = confirmed ? chartMarkup(active, sex, patient, valid) : '<div class="growth-preterm-warning">قبل عرض التقييم، تأكد من أن الطفل مولود عند 37 أسبوعًا أو أكثر. إذا كان مبتسرًا، لا تستخدم WHO 2006 دون تصحيح العمر أو المرجع المناسب. مرجع Fenton غير مضمّن في النسخة التجارية الحالية.</div>';
    container.innerHTML =
      '<section class="growth-monitoring-card">' +
        '<div class="growth-heading"><div><span class="growth-kicker">PEDIATRIC GROWTH · WHO 2006</span><h3>متابعة النمو</h3></div><span class="growth-reference">0–60 شهرًا</span></div>' +
        '<div class="growth-indicators" role="group" aria-label="مؤشر منحنى النمو">' +
          INDICATORS.map(item => '<button type="button" data-growth-indicator="' + item.id + '" class="' + (item.id === active ? 'is-active' : '') + '">' + item.label + '</button>').join("") +
        '</div>' +
        termGate +
        '<div class="growth-chart-title"><strong>' + selectedInfo.label + '</strong><span>WHO Child Growth Standards 2006</span></div>' +
        graph +
        (confirmed ? resultSummary(latestResult, selectedInfo.unit) +
          '<div class="growth-size-summary"><strong>Weight-for-length/height</strong>' +
          (latestSizeResult ? '<span>Z-score ' + latestSizeResult.zScore.toFixed(2) + ' · ' + (latestSizeResult.percentile === null ? 'P NA' : 'P' + latestSizeResult.percentile.toFixed(1)) + '</span>' : '<span>يلزم تسجيل الوزن والطول/الارتفاع معًا.</span>') +
          '</div>' + (latestSizeResult?.flagged ? '<p class="growth-result-flag">النتيجة خارج حدود التحقق المرجعية؛ راجع القياس.</p>' : '') : "") +
        '<p class="growth-footnote">الخطوط المرجعية: −3 إلى +3 SD. النقاط تمثل القياسات المسجلة. يُحوّل الطول/الارتفاع بين القياس مستلقيًا وواقفًا وفق فرق WHO البالغ 0.7 سم عند اختلاف وضع القياس عن العمر.</p>' +
      '</section>';
    container.dataset.indicator = active;
    const termCheckbox = container.querySelector("[data-growth-term-confirm]");
    if (termCheckbox) termCheckbox.checked = container.dataset.termConfirmed === "true";
    if (container.dataset.eventsBound !== "true") {
      container.addEventListener("click", event => {
        const button = event.target.closest("[data-growth-indicator]");
        if (!button) return;
        container.dataset.indicator = button.dataset.growthIndicator;
        render(container, patient, logs);
      });
      container.addEventListener("change", event => {
        if (!event.target.matches("[data-growth-term-confirm]")) return;
        container.dataset.termConfirmed = String(event.target.checked);
        render(container, patient, logs);
      });
      container.dataset.eventsBound = "true";
    }
  }

  window.DietPlannerGrowth = Object.freeze({
    evaluate,
    ageInDays,
    completedAgeYears,
    correctedLengthHeight,
    indicatorValue,
    weightForLengthHeight,
    render
  });
})();