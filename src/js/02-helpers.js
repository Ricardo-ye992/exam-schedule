  /* ---------------- Small helpers ---------------- */
  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));

  const ICON_PATHS = {
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    pin: '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
    pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>',
    circle: '<circle cx="12" cy="12" r="9"/>',
    checkCircle: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    calendarPlus: '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/><path d="M12 14v4"/><path d="M10 16h4"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    chevronLeft: '<path d="m15 18-6-6 6-6"/>',
    chevronRight: '<path d="m9 18 6-6-6-6"/>',
    note: '<path d="M4 5h16"/><path d="M4 12h16"/><path d="M4 19h10"/>'
  };

  function icon(name, className) {
    return '<svg' + (className ? ' class="' + className + '"' : '') + ' viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON_PATHS[name] + '</svg>';
  }

  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function parseLocal(iso) {
    const parts = iso.split('T');
    const d = parts[0].split('-').map(Number);
    const t = parts[1].split(':').map(Number);
    return new Date(d[0], d[1] - 1, d[2], t[0], t[1], 0, 0);
  }

  function isValidExam(exam) {
    if (!exam || typeof exam !== 'object') return false;
    if (typeof exam.course !== 'string' || !exam.course.trim()) return false;
    if (typeof exam.location !== 'string' || !exam.location.trim()) return false;
    if (!TYPES.includes(exam.type)) return false;
    if (typeof exam.datetime !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(exam.datetime)) return false;
    const parsed = parseLocal(exam.datetime);
    if (isNaN(parsed.getTime())) return false;
    // Date() rolls invalid days/times over (2027-02-30 -> Mar 2, 25:00 -> next day); reject
    // anything that does not round-trip so a bad backup/bulk row cannot silently shift.
    const ymd = exam.datetime.slice(0, 16);
    if (parsed.getFullYear() + '-' + pad2(parsed.getMonth() + 1) + '-' + pad2(parsed.getDate()) + 'T' + pad2(parsed.getHours()) + ':' + pad2(parsed.getMinutes()) !== ymd) return false;
    if (exam.endTime && !/^\d{2}:\d{2}$/.test(exam.endTime)) return false;
    if (exam.endTime && (Number(exam.endTime.slice(0, 2)) > 23 || Number(exam.endTime.slice(3, 5)) > 59)) return false;
    return true;
  }

  function termForDate(date) {
    const y = date.getFullYear();
    const m = date.getMonth() + 1;
    if (m >= 8) return y + '-' + (y + 1) + ' 秋';
    if (m === 1) return (y - 1) + '-' + y + ' 秋';
    return (y - 1) + '-' + y + ' 春';
  }

  // Term values stay in the canonical "2026-2027 秋" form; the form edits them as two selects.
  function parseTermValue(value) {
    const m = String(value || '').trim().match(/^(\d{4})\s*[-–—~～至]\s*(\d{4})\s*(.*)$/);
    if (!m) return null;
    return { year: m[1], half: (m[3] || '').trim() };
  }
  function termYearLabel(year) { return year + '-' + (Number(year) + 1); }
  function termHalfLabel(half) {
    if (half === '秋') return '秋季';
    if (half === '春') return '春季';
    return half || '学期';
  }
  function composeTerm(year, half) {
    if (!year || !half) return '';
    return termYearLabel(year) + ' ' + half;
  }

  function normalizeExam(exam) {
    if (!isValidExam(exam)) return null;
    const rawTerm = typeof exam.term === 'string' ? exam.term.trim() : '';
    return {
      id: typeof exam.id === 'string' && exam.id ? exam.id : makeId(),
      course: exam.course.trim().slice(0, 40),
      datetime: exam.datetime,
      endTime: exam.endTime || '',
      location: exam.location.trim().slice(0, 50),
      type: exam.type,
      status: exam.status === 'completed' ? 'completed' : 'pending',
      manual: exam.manual === true,
      locked: exam.locked === true,
      term: (rawTerm || termForDate(parseLocal(exam.datetime))).slice(0, 24),
      notes: typeof exam.notes === 'string' ? exam.notes.trim().slice(0, 100) : ''
    };
  }

  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'exam-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  /* ---------------- Local storage (G1) ---------------- */
  // Thin wrapper around localStorage: every read/write goes through try/catch so a private
  // window / full quota never throws. `get` returns null on failure, set/remove return boolean.
  // Keys keep their existing names (final-exam-schedule-*).
  const storage = {
    get: function (key) {
      try { return window.localStorage.getItem(key); } catch (err) { return null; }
    },
    set: function (key, value) {
      try { window.localStorage.setItem(key, value); return true; } catch (err) { return false; }
    },
    remove: function (key) {
      try { window.localStorage.removeItem(key); return true; } catch (err) { return false; }
    }
  };
