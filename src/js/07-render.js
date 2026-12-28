  /* ---------------- Renderers ---------------- */
  const listEl = $('#examList');
  const resultSummaryEl = $('#resultSummary');
  const activeChipsEl = $('#activeChips');
  const pageSummaryEl = $('#pageSummary');
  const legendEl = $('#legend');
  const calGridEl = $('#calGrid');
  const calTitleEl = $('#calTitle');
  const nextContentEl = $('#nextContent');
  const termSelect = $('#termSelect');
  const statsLineEl = $('#statsLine');
  const printMetaEl = $('#printMeta');
  let lastTermOptions = '';

  function allTerms() {
    const terms = [];
    state.exams.forEach(function (exam) {
      const t = (exam.term || '').trim();
      if (t && !terms.includes(t)) terms.push(t);
    });
    return terms.sort(function (a, b) { return b.localeCompare(a, 'zh-CN'); });
  }

  function termScopedExams() {
    if (state.activeTerm === '全部') return state.exams;
    return state.exams.filter(function (exam) { return (exam.term || '') === state.activeTerm; });
  }

  function renderTermSwitcher() {
    const terms = allTerms();
    if (state.activeTerm !== '全部' && !terms.includes(state.activeTerm)) state.activeTerm = '全部';
    const sig = terms.join('\u0001');
    if (sig !== lastTermOptions) {
      lastTermOptions = sig;
      termSelect.innerHTML = '<option value="全部">全部学期</option>' + terms.map(function (t) {
        return '<option value="' + esc(t) + '">' + esc(t) + '</option>';
      }).join('');
    }
    termSelect.value = state.activeTerm;
  }

  function renderStats() {
    const visible = getVisibleExams();
    if (!visible.length) {
      statsLineEl.hidden = true;
      statsLineEl.innerHTML = '';
      return;
    }
    const done = visible.filter(function (e) { return e.status === 'completed'; }).length;
    const pending = visible.length - done;
    const counts = { '闭卷': 0, '开卷': 0, '汇报': 0 };
    visible.forEach(function (e) { counts[e.type] = (counts[e.type] || 0) + 1; });
    statsLineEl.hidden = false;
    statsLineEl.innerHTML = '<span>已完成 <strong>' + done + '</strong></span>' +
      '<span>未完成 <strong>' + pending + '</strong></span>' +
      TYPES_ORDER.map(function (t) { return '<span>' + t + ' <strong>' + counts[t] + '</strong></span>'; }).join('');
  }

  function renderList() {
    const visible = getVisibleExams();
    if (!visible.length) {
      listEl.innerHTML = emptyStateTemplate();
      return;
    }
    const groups = [];
    visible.forEach(function (exam) {
      const key = dateKeyOf(exam.datetime);
      const last = groups[groups.length - 1];
      if (last && last.key === key) last.exams.push(exam);
      else groups.push({ key: key, exams: [exam] });
    });
    listEl.innerHTML = groups.map(function (g) { return dayTemplate(g.key, g.exams); }).join('');
  }

  function renderSummary() {
    renderTermSwitcher();
    renderStats();
    const total = state.exams.length;
    const visibleCount = getVisibleExams().length;
    resultSummaryEl.textContent = isFiltering()
      ? '找到 ' + visibleCount + ' 场考试 · 共 ' + total + ' 场'
      : '共 ' + total + ' 场考试';

    const chips = [];
    if (state.query.trim()) chips.push({ key: 'query', label: '搜索：' + state.query.trim() });
    if (state.activeTerm !== '全部') chips.push({ key: 'term', label: state.activeTerm });
    if (state.activeType !== '全部') chips.push({ key: 'type', label: state.activeType });
    if (state.activeStatus !== '全部') chips.push({ key: 'status', label: state.activeStatus });
    activeChipsEl.innerHTML = chips.map(function (chip) {
      return '<button class="filter-chip" type="button" data-chip="' + chip.key + '" aria-label="移除筛选条件 ' + esc(chip.label) + '">' +
        esc(chip.label) +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>' +
        '</button>';
    }).join('');

    const metaParts = [];
    if (state.activeTerm !== '全部') metaParts.push('学期：' + state.activeTerm);
    if (isFiltering()) metaParts.push('当前显示 ' + visibleCount + ' 场 / 共 ' + total + ' 场');
    printMetaEl.textContent = metaParts.join(' · ');

    if (total === 0) {
      pageSummaryEl.textContent = '还没有安排考试，添加第一场开始规划。';
      return;
    }
    const sorted = state.exams.slice().sort(function (a, b) { return parseLocal(a.datetime) - parseLocal(b.datetime); });
    const firstKey = dateKeyOf(sorted[0].datetime);
    const lastKey = dateKeyOf(sorted[sorted.length - 1].datetime);
    const first = dateParts(firstKey);
    const last = dateParts(lastKey);
    let range;
    if (total === 1) {
      range = formatDate(firstKey);
    } else if (first.y === last.y) {
      range = first.y + '年' + first.m + '月' + first.d + '日 – ' + last.m + '月' + last.d + '日';
    } else {
      range = formatDate(firstKey) + ' – ' + formatDate(lastKey);
    }
    pageSummaryEl.textContent = total + ' 场考试 · ' + range;
  }

  function findNextExam() {
    const now = new Date();
    const sorted = state.exams.slice()
      .filter(function (exam) { return exam.status !== 'completed'; })
      .sort(function (a, b) { return parseLocal(a.datetime) - parseLocal(b.datetime); });
    // An exam in progress takes priority over the next upcoming one.
    const ongoing = sorted.find(function (exam) {
      return parseLocal(exam.datetime).getTime() <= now.getTime() && examEnd(exam).getTime() > now.getTime();
    });
    if (ongoing) return { exam: ongoing, ongoing: true };
    const upcoming = sorted.find(function (exam) { return parseLocal(exam.datetime).getTime() >= now.getTime(); });
    if (upcoming) return { exam: upcoming, ongoing: false };
    return null;
  }

  function countdownLabel(exam) {
    const now = new Date();
    const start = parseLocal(exam.datetime);
    const dayDiff = Math.round((startOfDay(start).getTime() - startOfDay(now).getTime()) / 86400000);
    if (dayDiff <= 0) return '今天';
    if (dayDiff === 1) return '明天';
    return dayDiff + ' 天后';
  }

  function renderNext() {
    const next = findNextExam();
    if (!next) {
      nextContentEl.innerHTML = '<p class="next-empty"><strong>暂无后续考试</strong>已安排的考试都已结束，或还没有添加考试。</p>';
      return;
    }
    const exam = next.exam;
    const pill = next.ongoing ? '进行中' : countdownLabel(exam);
    nextContentEl.innerHTML = '' +
      '<h3 class="next-course">' + esc(exam.course) + '</h3>' +
      '<p class="next-row next-row--when">' + icon('clock') + '<time datetime="' + exam.datetime + '">' + formatFullTime(exam) + '</time></p>' +
      '<p class="next-row next-row--where">' + icon('pin') + '<span>' + esc(exam.location) + '</span></p>' +
      '<div class="next-foot">' +
        '<span class="type-badge"><span class="type-dot" data-type="' + exam.type + '" aria-hidden="true"></span>' + exam.type + '</span>' +
        '<span class="countdown">' + pill + '</span>' +
      '</div>';
  }

  function renderLegend() {
    const counts = { '闭卷': 0, '开卷': 0, '汇报': 0 };
    termScopedExams().forEach(function (exam) { counts[exam.type] = (counts[exam.type] || 0) + 1; });
    legendEl.innerHTML = TYPES_ORDER.map(function (type) {
      return '<span class="legend-item" role="listitem"><span class="legend-swatch" data-type="' + type + '" aria-hidden="true"></span>' + type + ' <span class="legend-count">' + counts[type] + '</span></span>';
    }).join('');
  }

  /* Calendar helpers (sidebar month grid) */
  const CAL_MINUTES_MAX = 24 * 60;
  const CAL_DEFAULT_DURATION = 45;  // minutes when an exam has no end time

  function calMinutes(hhmm) {
    const p = String(hhmm || '').split(':').map(Number);
    return (p[0] || 0) * 60 + (p[1] || 0);
  }
  function calExamRange(exam) {
    const start = calMinutes(exam.datetime.slice(11, 16));
    let end = start + CAL_DEFAULT_DURATION;
    if (exam.endTime) {
      const e = calMinutes(exam.endTime);
      if (e > start) end = e;
    }
    return { start: start, end: Math.min(CAL_MINUTES_MAX, end) };
  }

  function renderCalendar() {
    const y = state.calYear;
    const m = state.calMonth;
    calTitleEl.textContent = y + '年' + (m + 1) + '月';
    calGridEl.setAttribute('aria-label', y + '年' + (m + 1) + '月有考试的日期');

    const examMap = new Map();
    termScopedExams().forEach(function (exam) {
      const key = dateKeyOf(exam.datetime);
      const p = dateParts(key);
      if (p.y !== y || p.m !== m + 1) return;
      if (!examMap.has(key)) examMap.set(key, []);
      examMap.get(key).push(exam);
    });
    examMap.forEach(function (list) {
      list.sort(function (a, b) { return calMinutes(a.datetime.slice(11, 16)) - calMinutes(b.datetime.slice(11, 16)) || a.course.localeCompare(b.course, 'zh-CN'); });
    });

    const firstWeekday = (new Date(y, m, 1).getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const now = new Date();
    const cells = [];

    for (let i = 0; i < firstWeekday; i++) cells.push('<span class="cal-cell" aria-hidden="true"></span>');

    for (let d = 1; d <= daysInMonth; d++) {
      const key = y + '-' + pad2(m + 1) + '-' + pad2(d);
      const list = examMap.get(key);
      const isToday = now.getFullYear() === y && now.getMonth() === m && now.getDate() === d;
      if (list && list.length) {
        const wd = weekdayOfKey(key);
        const typeText = TYPES_ORDER.filter(function (t) { return list.some(function (e) { return e.type === t; }); }).join('、');
        const label = formatDate(key) + ' ' + wd + '，' + list.length + ' 场考试（' + typeText + '）';
        // Up to 3 stacked bars per cell; extra exams fold into a "+N" chip.
        const shown = list.slice(0, 3);
        const bars = shown.map(function (e) {
          // bar width encodes duration relative to the longest exam that day (min 45 min so short exams stay visible)
          const r = calExamRange(e);
          const longest = Math.max.apply(null, list.map(function (x) { return calExamRange(x).end - calExamRange(x).start; }));
          const pct = Math.max(30, Math.round(((r.end - r.start) / Math.max(45, longest)) * 100));
          return '<span class="cal-bar' + (e.status === 'completed' ? ' is-done' : '') + '" data-type="' + esc(e.type) + '" style="width:' + pct + '%" aria-hidden="true"></span>';
        }).join('');
        const more = list.length > 3 ? '<span class="cal-more" aria-hidden="true">+' + (list.length - 3) + '</span>' : '';
        cells.push(
          '<button type="button" class="cal-cell has-exam' + (isToday ? ' is-today' : '') + '" data-cal-date="' + key + '" aria-label="' + label + '" title="' + label + '">' +
            '<span class="cal-daynum">' + d + '</span>' +
            '<span class="cal-stack" aria-hidden="true">' + bars + '</span>' + more +
          '</button>'
        );
      } else {
        cells.push('<span class="cal-cell' + (isToday ? ' is-today' : '') + '"' + (isToday ? ' aria-label="今天，' + (m + 1) + '月' + d + '日"' : ' aria-hidden="true"') + '><span class="cal-daynum">' + d + '</span></span>');
      }
    }
    calGridEl.innerHTML = cells.join('');
  }

  function renderAll() {
    sortExams();
    renderTermSwitcher();
    updateFilterTrigger();
    renderList();
    renderSummary();
    renderNext();
    renderLegend();
    renderCalendar();
    updateTitleCountdown();
    syncReminders();
    scheduleReminderTimer();
  }

