  /* ---------------- Calendar (.ics) export & page reminders ---------------- */
  const ICS_TZ = 'Asia/Shanghai';
  const APP_NAME = 'Exam Schedule';
  const REMIND_KEY = 'final-exam-schedule-remind';
  const REMINDED_KEY = 'final-exam-schedule-reminded';
  const REMIND_PREFS_KEY = 'final-exam-schedule-remind-prefs';
  const REMIND_24H_MS = 24 * 60 * 60 * 1000;
  const REMIND_1H_MS = 60 * 60 * 1000;
  // Optional reminder tiers. '24h' and '1h' are always on (the historical behaviour); the
  // others can be switched on in the 日历与提醒 panel and are persisted in REMIND_PREFS_KEY.
  const REMIND_TIERS = [
    { key: '3d',  ms: 3 * 24 * 60 * 60 * 1000, label: '提前 3 天',  icsTrigger: '-P3D', icsDesc: '3 天后考试：', defaultOn: false },
    { key: '24h', ms: 24 * 60 * 60 * 1000,     label: '提前 24 小时', icsTrigger: '-PT24H', icsDesc: '明天考试：', defaultOn: true },
    { key: '1h',  ms: 60 * 60 * 1000,          label: '提前 1 小时',  icsTrigger: '-PT1H', icsDesc: '1 小时后考试：', defaultOn: true },
    { key: '30m', ms: 30 * 60 * 1000,          label: '提前 30 分钟', icsTrigger: '-PT30M', icsDesc: '30 分钟后考试：', defaultOn: false }
  ];
  const REMIND_TIER_BY_KEY = {};
  REMIND_TIERS.forEach(function (t) { REMIND_TIER_BY_KEY[t.key] = t; });
  let remindTiers = {};
  const BASE_TITLE = 'Exam Schedule';
  const exportCalendarBtn = $('#exportCalendarBtn');
  const remindToggle = $('#remindToggle');
  const remindToggleLabel = $('#remindToggleLabel');
  let remindPref = 'off';
  let reminderTimer = null;
  let remindedMap = {};

  function icsEscape(value) {
    return String(value == null ? '' : value)
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  }
  function icsFold(line) {
    const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
    const size = function (s) { return encoder ? encoder.encode(s).length : s.length; };
    if (size(line) <= 75) return line;
    const parts = [];
    let current = '';
    let currentLen = 0;
    for (const ch of line) {
      const len = size(ch);
      if (currentLen + len > 75) {
        parts.push(current);
        current = ' ' + ch;
        currentLen = 1 + len;
      } else {
        current += ch;
        currentLen += len;
      }
    }
    if (current) parts.push(current);
    return parts.join('\r\n');
  }
  function icsLocal(date) {
    return date.getFullYear() + pad2(date.getMonth() + 1) + pad2(date.getDate()) + 'T' +
      pad2(date.getHours()) + pad2(date.getMinutes()) + '00';
  }
  function icsUtcStamp(date) {
    return date.getUTCFullYear() + pad2(date.getUTCMonth() + 1) + pad2(date.getUTCDate()) + 'T' +
      pad2(date.getUTCHours()) + pad2(date.getUTCMinutes()) + pad2(date.getUTCSeconds()) + 'Z';
  }
  function calendarExams() {
    const now = Date.now();
    return state.exams.filter(function (exam) {
      return exam.status !== 'completed' && !exam.locked && examEnd(exam).getTime() > now;
    });
  }
  function buildIcs(exams) {
    const stamp = icsUtcStamp(new Date());
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Exam Schedule//CN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:' + APP_NAME,
      'X-WR-TIMEZONE:' + ICS_TZ,
      'BEGIN:VTIMEZONE',
      'TZID:' + ICS_TZ,
      'BEGIN:STANDARD',
      'DTSTART:19700101T000000',
      'TZOFFSETFROM:+0800',
      'TZOFFSETTO:+0800',
      'TZNAME:CST',
      'END:STANDARD',
      'END:VTIMEZONE'
    ];
    exams.forEach(function (exam) {
      const start = parseLocal(exam.datetime);
      const end = examEnd(exam);
      lines.push('BEGIN:VEVENT');
      lines.push('UID:' + exam.id + '@exam-schedule.local');
      lines.push('DTSTAMP:' + stamp);
      lines.push('DTSTART;TZID=' + ICS_TZ + ':' + icsLocal(start));
      if (exam.endTime) lines.push('DTEND;TZID=' + ICS_TZ + ':' + icsLocal(end));
      lines.push('SUMMARY:' + icsEscape('【' + exam.type + '】' + exam.course));
      lines.push('LOCATION:' + icsEscape(exam.location));
      const descLines = ['考试类型：' + exam.type, '考试地点：' + exam.location, '考试时间：' + formatFullTime(exam)];
      if (exam.term) descLines.push('学期：' + exam.term);
      if (exam.notes) descLines.push('备注：' + exam.notes);
      lines.push('DESCRIPTION:' + icsEscape(descLines.join('\n')));
      activeRemindTiers().forEach(function (tier) {
        lines.push('BEGIN:VALARM');
        lines.push('ACTION:DISPLAY');
        lines.push('TRIGGER:' + tier.icsTrigger);
        lines.push('DESCRIPTION:' + icsEscape(tier.icsDesc + exam.course));
        lines.push('END:VALARM');
      });
      lines.push('END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    return lines.map(icsFold).join('\r\n') + '\r\n';
  }
  function exportCalendar() {
    const exams = calendarExams();
    if (!exams.length) {
      showToast('没有未完成的考试可导出到日历');
      return;
    }
    try {
      const blob = new Blob([buildIcs(exams)], { type: 'text/calendar;charset=utf-8' });
      downloadBlob('Exam-Schedule-日历-' + dateStamp() + '.ics', blob);
      showToast('已导出日历文件（' + exams.length + ' 场考试，含提前提醒）');
    } catch (err) {
      showToast('导出日历失败，请重试');
    }
  }
  exportCalendarBtn.addEventListener('click', exportCalendar);

  const printBtn = $('#printBtn');
  printBtn.addEventListener('click', function () { window.print(); });

  function readRemindPref() {
    try { return window.localStorage.getItem(REMIND_KEY) === 'on' ? 'on' : 'off'; } catch (err) { return 'off'; }
  }
  function defaultRemindTiers() {
    const out = {};
    REMIND_TIERS.forEach(function (t) { out[t.key] = t.defaultOn; });
    return out;
  }
  function normalizeRemindTiers(input) {
    const out = defaultRemindTiers();
    if (input && typeof input === 'object') {
      REMIND_TIERS.forEach(function (t) {
        if (typeof input[t.key] === 'boolean') out[t.key] = input[t.key];
        if (t.defaultOn) out[t.key] = true; // the two original tiers cannot be turned off
      });
    }
    return out;
  }
  function readRemindTiers() {
    try {
      const raw = window.localStorage.getItem(REMIND_PREFS_KEY);
      if (!raw) return defaultRemindTiers();
      return normalizeRemindTiers(JSON.parse(raw));
    } catch (err) { return defaultRemindTiers(); /* ignore corrupt prefs */ }
  }
  function writeRemindTiers() {
    try { window.localStorage.setItem(REMIND_PREFS_KEY, JSON.stringify(remindTiers)); } catch (err) { /* storage unavailable */ }
  }
  function activeRemindTiers() {
    return REMIND_TIERS.filter(function (t) { return remindTiers[t.key]; });
  }
  function writeRemindPref(value) {
    try { window.localStorage.setItem(REMIND_KEY, value); } catch (err) { /* storage unavailable */ }
  }
  function loadReminded() {
    try {
      const raw = window.localStorage.getItem(REMINDED_KEY);
      const data = raw ? JSON.parse(raw) : {};
      return data && typeof data === 'object' ? data : {};
    } catch (err) { return {}; }
  }
  function reminderKey(exam, level) { return exam.id + '|' + exam.datetime + '|' + level; }
  function saveReminded() {
    const valid = {};
    state.exams.forEach(function (exam) {
      const prefix = exam.id + '|' + exam.datetime + '|';
      Object.keys(remindedMap).forEach(function (key) {
        if (key.indexOf(prefix) === 0) valid[key] = remindedMap[key];
      });
    });
    remindedMap = valid;
    try { window.localStorage.setItem(REMINDED_KEY, JSON.stringify(remindedMap)); } catch (err) { /* storage unavailable */ }
  }
  function reminderLevel(exam, now) {
    if (exam.status === 'completed' || exam.locked) return '';
    const start = parseLocal(exam.datetime).getTime();
    const end = examEnd(exam).getTime();
    if (now >= end) return '';
    // Tightest (smallest ms) active tier whose window [start - ms, start) contains `now`.
    let best = null;
    activeRemindTiers().forEach(function (t) {
      if (now >= start - t.ms && now < start && (!best || t.ms < best.ms)) best = t;
    });
    return best ? best.key : '';
  }
  function notifyExamReminder(exam, level) {
    const start = parseLocal(exam.datetime);
    const diff = Math.max(0, start.getTime() - Date.now());
    const mins = Math.max(1, Math.round(diff / 60000));
    const dayDiff = Math.round((startOfDay(start).getTime() - startOfDay(new Date()).getTime()) / 86400000);
    let head;
    if (mins <= 5) head = '即将开始';
    else if (diff <= REMIND_1H_MS) head = mins + ' 分钟后';
    else if (dayDiff === 0) head = '今天';
    else if (dayDiff === 1) head = '明天';
    else head = dayDiff + ' 天后';
    if (level === '30m') head = '30 分钟后';
    else if (level === '3d') head = '3 天后';
    const title = head + '考试：' + exam.course;
    const body = formatFullTime(exam) + ' · ' + exam.location;
    if ('Notification' in window && window.Notification.permission === 'granted') {
      try {
        const notice = new window.Notification(title, { body: body, tag: 'exam-' + exam.id, lang: 'zh-CN' });
        notice.onclick = function () { window.focus(); notice.close(); };
      } catch (err) { /* fall back to in-page toast */ }
    }
    showToast(head + '考试：《' + shortName(exam.course) + '》');
  }
  function syncReminders() {
    if (remindPref !== 'on') return 0;
    const now = Date.now();
    let count = 0;
    state.exams.forEach(function (exam) {
      const level = reminderLevel(exam, now);
      if (!level) return;
      const key = reminderKey(exam, level);
      if (remindedMap[key]) return;
      remindedMap[key] = now;
      count += 1;
      notifyExamReminder(exam, level);
    });
    if (count) saveReminded();
    return count;
  }
  function scheduleReminderTimer() {
    window.clearTimeout(reminderTimer);
    reminderTimer = null;
    if (remindPref !== 'on') return;
    const now = Date.now();
    let next = Infinity;
    state.exams.forEach(function (exam) {
      if (exam.status === 'completed' || exam.locked) return;
      const start = parseLocal(exam.datetime).getTime();
      if (start <= now) return;
      activeRemindTiers().forEach(function (tier) {
        const t = start - tier.ms;
        if (t > now && t < next) next = t;
      });
    });
    if (next === Infinity) return;
    const delay = Math.min(next - now + 50, 2147483647);
    reminderTimer = window.setTimeout(function () {
      syncReminders();
      scheduleReminderTimer();
      updateTitleCountdown();
    }, delay);
  }
  function updateRemindButton() {
    const on = remindPref === 'on';
    remindToggle.setAttribute('aria-pressed', String(on));
    remindToggleLabel.textContent = on ? '考试提醒已开启' : '开启考试提醒';
    renderRemindTiers();
  }
  function renderRemindTiers() {
    const box = $('#remindTiers');
    if (!box) return;
    box.hidden = remindPref !== 'on';
    $$('input[data-tier]', box).forEach(function (cb) {
      cb.checked = !!remindTiers[cb.dataset.tier];
      if (REMIND_TIER_BY_KEY[cb.dataset.tier] && REMIND_TIER_BY_KEY[cb.dataset.tier].defaultOn) cb.disabled = true;
    });
  }
  function setRemindPref(value) {
    remindPref = value === 'on' ? 'on' : 'off';
    writeRemindPref(remindPref);
    updateRemindButton();
    if (remindPref === 'on') {
      const fired = syncReminders();
      scheduleReminderTimer();
      return fired;
    }
    window.clearTimeout(reminderTimer);
    reminderTimer = null;
    return 0;
  }
  remindToggle.addEventListener('click', function () {
    if (remindPref === 'on') {
      setRemindPref('off');
      showToast('已关闭考试提醒');
      return;
    }
    const enable = function (note) {
      const fired = setRemindPref('on');
      if (!fired) showToast(note);
    };
    if (!('Notification' in window)) {
      enable('当前浏览器不支持系统通知，将在页面内提醒');
      return;
    }
    if (window.Notification.permission === 'granted') {
      enable('考试提醒已开启：考前一天与考前 1 小时提醒你');
      return;
    }
    if (window.Notification.permission === 'denied') {
      enable('系统通知已被浏览器拦截，将在页面内提示');
      return;
    }
    let handled = false;
    const settle = function () {
      if (handled) return;
      handled = true;
      if (window.Notification.permission === 'granted') enable('考试提醒已开启：考前一天与考前 1 小时提醒你');
      else enable('系统通知未获授权，将在页面内提示');
    };
    try {
      const req = window.Notification.requestPermission(settle);
      if (req && typeof req.then === 'function') req.then(settle).catch(settle);
    } catch (err) {
      settle();
    }
  });

  const remindTiersBox = $('#remindTiers');
  if (remindTiersBox) {
    remindTiersBox.addEventListener('change', function (event) {
      const cb = event.target.closest('input[data-tier]');
      if (!cb) return;
      const key = cb.dataset.tier;
      if (!REMIND_TIER_BY_KEY[key] || REMIND_TIER_BY_KEY[key].defaultOn) return;
      remindTiers[key] = cb.checked;
      writeRemindTiers();
      // Re-arm the timer and resync so a freshly enabled tier can fire immediately if already in range.
      if (remindPref === 'on') {
        syncReminders();
        scheduleReminderTimer();
        const onLabels = activeRemindTiers().map(function (t) { return t.label; }).join('、');
        showToast('提醒档位：' + onLabels);
      }
    });
  }

  function updateTitleCountdown() {
    const next = findNextExam();
    if (!next) { document.title = BASE_TITLE; return; }
    const exam = next.exam;
    let prefix;
    if (next.ongoing) {
      prefix = '考试进行中';
    } else {
      const diff = Math.max(0, parseLocal(exam.datetime).getTime() - Date.now());
      const mins = Math.ceil(diff / 60000);
      if (mins < 60) prefix = '距《' + shortName(exam.course) + '》' + Math.max(1, mins) + ' 分钟';
      else if (mins < 24 * 60) prefix = '距《' + shortName(exam.course) + '》' + Math.ceil(mins / 60) + ' 小时';
      else prefix = '距《' + shortName(exam.course) + '》' + Math.ceil(diff / 86400000) + ' 天';
    }
    document.title = prefix + ' · ' + BASE_TITLE;
  }

