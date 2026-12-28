  /* ---------------- State ---------------- */
  const state = {
    exams: [],
    query: '',
    activeType: '全部',
    activeStatus: '全部',
    activeTerm: '全部',
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth()
  };
  let formType = '闭卷';
  let editingId = null;
  let pendingDeleteId = null;
  let toastTimer = null;

  function sortExams() {
    state.exams.sort(function (a, b) {
      const diff = parseLocal(a.datetime).getTime() - parseLocal(b.datetime).getTime();
      if (diff !== 0) return diff;
      return a.course.localeCompare(b.course, 'zh-CN');
    });
  }

  function cloneDefaultExams() {
    return defaultExams();
  }

  function loadLegacyExtras() {
    try {
      const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw === null) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      // Drop the previous six demo entries; keep only exams the user added themselves.
      return parsed
        .filter(function (exam) { return exam && !LEGACY_SEED_IDS.includes(exam.id); })
        .map(normalizeExam)
        .filter(Boolean);
    } catch (err) {
      return [];
    }
  }

  function loadExams() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.map(normalizeExam).filter(Boolean);
      }
    } catch (err) { /* fall through to the initial data */ }
    // First run on v2: the three real exams, plus any self-added entries carried over from v1.
    return cloneDefaultExams().concat(loadLegacyExtras());
  }

  function saveExams() {
    try {
      const payload = state.exams.map(function (exam) {
        return Object.assign({ locked: false }, exam);
      });
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      storageWarned = false;
    } catch (err) { /* storage unavailable: keep working in memory */
      // A full quota or a private window would otherwise drop every edit silently on refresh.
      // Deferred so it lands *after* the caller's "saved" toast (which would otherwise hide it).
      if (!storageWarned) {
        storageWarned = true;
        window.setTimeout(function () {
          showToast('未能写入本机存储，数据可能不会保留；请用「导出备份」保存一份', { duration: 6000 });
        }, 0);
      }
    }
  }
  let storageWarned = false;

  // Any mutation of state.exams goes through here: keep sort order, fold due exams into
  // the locked "completed" state, then persist. Callers re-render afterwards.
  function persistExams() {
    sortExams();
    syncAutoCompletion(false);
    saveExams();
  }

