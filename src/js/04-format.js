  /* ---------------- Date formatting ---------------- */
  function dateKeyOf(iso) { return iso.slice(0, 10); }

  function dateParts(key) {
    const p = key.split('-').map(Number);
    return { y: p[0], m: p[1], d: p[2] };
  }

  function weekdayOfKey(key) {
    const p = dateParts(key);
    return WEEKDAYS[new Date(p.y, p.m - 1, p.d).getDay()];
  }

  function formatDate(key) {
    const p = dateParts(key);
    return p.y + '年' + p.m + '月' + p.d + '日';
  }

  function formatFullTime(exam) {
    const p = dateParts(dateKeyOf(exam.datetime));
    const t = exam.datetime.slice(11);
    return p.y + '年' + p.m + '月' + p.d + '日 ' + t + (exam.endTime ? '–' + exam.endTime : '');
  }

  function examEnd(exam) {
    const start = parseLocal(exam.datetime);
    if (!exam.endTime) return start;
    const t = exam.endTime.split(':').map(Number);
    return new Date(start.getFullYear(), start.getMonth(), start.getDate(), t[0], t[1], 0, 0);
  }

  function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  function shortName(name) {
    return name.length > 16 ? name.slice(0, 16) + '…' : name;
  }

