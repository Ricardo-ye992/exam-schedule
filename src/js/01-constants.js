  /* ---------------- Constants & initial exam data ---------------- */
  const APP_VERSION = '1.8.0';
  const STORAGE_KEY = 'final-exam-schedule-v2';
  // Schema version of the stored exam list. Absent means "v1 era" (the key was written without a
  // marker); a value greater than this build understands switches the page to read-only so a
  // newer release's data is never silently downgraded or overwritten (V6).
  const SCHEMA_KEY = 'final-exam-schedule-schema';
  const SCHEMA_VERSION = 1;
  const LEGACY_STORAGE_KEY = 'final-exam-schedule-v1';
  // U12: last app version whose 「本次更新」 dialog was shown (per release, shown once).
  const SEEN_VERSION_KEY = 'final-exam-schedule-seen-version';
  const LEGACY_SEED_IDS = ['seed-math', 'seed-english', 'seed-ds', 'seed-linear', 'seed-marx', 'seed-se'];
  const TYPES = ['开卷', '闭卷', '汇报'];
  const TYPES_ORDER = ['闭卷', '开卷', '汇报'];
  const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  // Sample data shown on first launch — fictional courses so forks never inherit real exam details.
  // Dates are anchored to "today" (+10 / +12 / +13 days) instead of a fixed calendar date, so a
  // visitor always lands on upcoming (pending) exams and the countdown/next-up cards are useful;
  // a fixed date would silently turn all three into locked "已完成" once it had passed.
  const SAMPLE_OFFSETS = [
    { id: 'sample-a', days: 10, course: '示例课程甲', start: '19:00', end: '21:00', location: '示例楼 101', type: '闭卷' },
    { id: 'sample-b', days: 12, course: '示例课程乙', start: '19:00', end: '21:00', location: '示例楼 202', type: '闭卷' },
    { id: 'sample-c', days: 13, course: '示例课程丙', start: '19:00', end: '21:00', location: '示例楼 303', type: '开卷' }
  ];
  function defaultExams(fromDate) {
    const base = fromDate || new Date();
    return SAMPLE_OFFSETS.map(function (item) {
      const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + item.days);
      return normalizeExam({
        id: item.id,
        course: item.course,
        datetime: day.getFullYear() + '-' + pad2(day.getMonth() + 1) + '-' + pad2(day.getDate()) + 'T' + item.start,
        endTime: item.end,
        location: item.location,
        type: item.type,
        status: 'pending'
      });
    }).filter(Boolean);
  }

