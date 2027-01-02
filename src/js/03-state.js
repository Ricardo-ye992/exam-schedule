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
      const raw = storage.get(LEGACY_STORAGE_KEY);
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

  // ---------------- Storage schema (V6) ----------------
  // - SCHEMA_KEY holds the schema version of what is stored. Absent = data written by a build
  //   before the marker existed → treat as version 1 and write the marker on the next save.
  // - A stored version NEWER than this build understands → read-only: show what is stored, never
  //   save over it (a later release may have added fields; saving would drop them).
  // - migration: legacy v1 key → v2 key is already handled by loadLegacyExtras(); future
  //   breaking changes add a step in migrateSchema() and bump SCHEMA_VERSION.
  let storageReadOnly = false;

  function readStoredSchema() {
    const raw = storage.get(SCHEMA_KEY);
    if (raw === null || raw === '') return null;
    const n = Number(raw);
    return isFinite(n) && n >= 1 ? Math.floor(n) : null;
  }

  function migrateSchema(fromVersion) {
    // Hook for future breaking migrations (e.g. rename a field). Today the only migration is
    // "no marker → 1", which needs no data rewrite because normalizeExam() absorbs shape drift.
    return fromVersion;
  }

  function loadExams() {
    storageReadOnly = false;
    const stored = readStoredSchema();
    if (stored !== null && stored > SCHEMA_VERSION) {
      // Data from a newer release: load it (best effort) but refuse to write anything.
      storageReadOnly = true;
      try {
        const raw = storage.get(STORAGE_KEY);
        const parsed = raw === null ? null : JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.map(normalizeExam).filter(Boolean);
      } catch (err) { /* keep an empty read-only list */ }
      return [];
    }
    if (stored !== null && stored < SCHEMA_VERSION) migrateSchema(stored);
    try {
      const raw = storage.get(STORAGE_KEY);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          // Absent marker → mark as the current schema on the next write (do not write here:
          // loadExams is also called on every storage sync).
          return parsed.map(normalizeExam).filter(Boolean);
        }
      }
    } catch (err) { /* fall through to the initial data */ }
    // First run on v2: the three real exams, plus any self-added entries carried over from v1.
    return cloneDefaultExams().concat(loadLegacyExtras());
  }

  function isStorageReadOnly() { return storageReadOnly === true; }

  // Single write guard for every entry point that mutates the exam list: returns false (and
  // explains why) when the stored data comes from a newer release, so a click can never make
  // the list look edited while the write is silently refused.
  function ensureWritable() {
    if (!isStorageReadOnly()) return true;
    if (typeof showReadOnlyToast === 'function') showReadOnlyToast();
    return false;
  }

  function markSchemaCurrent() {
    if (storageReadOnly) return;
    storage.set(SCHEMA_KEY, String(SCHEMA_VERSION));
  }

  // Returns true when the list was persisted. In read-only mode it refuses and returns false
  // (never overwrite data written by a newer release) so callers can tell "not saved".
  function warnStorageFailure() {
    // A full quota or a private window would otherwise drop every edit silently on refresh.
    // Deferred so it lands *after* the caller's "saved" toast (which would otherwise hide it).
    if (storageWarned) return;
    storageWarned = true;
    window.setTimeout(function () {
      showToast('未能写入本机存储，数据可能不会保留；请用「导出备份」保存一份', { duration: 6000 });
    }, 0);
  }

  function saveExams() {
    if (storageReadOnly) return false;
    let payload;
    try {
      payload = state.exams.map(function (exam) {
        return Object.assign({ locked: false }, exam);
      });
    } catch (err) { return false; }
    // G1: storage.set() swallows the exception and reports false — same warning path as before.
    if (!storage.set(STORAGE_KEY, JSON.stringify(payload))) { warnStorageFailure(); return false; }
    markSchemaCurrent();
    storageWarned = false;
    return true;
  }
  let storageWarned = false;

  // Any mutation of state.exams goes through here: keep sort order, fold due exams into
  // the locked "completed" state, then persist. Callers re-render afterwards.
  function persistExams() {
    sortExams();
    syncAutoCompletion(false);
    saveExams();
  }

  // F6: single place that replaces the whole exam list with a new array (delete, backup overwrite,
  // storage load/sync). Keeps the ordering + auto-completion + persistence sequence identical to
  // the callers it replaced; `persist` defaults to true, pass false for the load/sync paths.
  function replaceExams(next, options) {
    state.exams = Array.isArray(next) ? next : [];
    const persist = !options || options.persist !== false;
    if (persist) persistExams();
    return state.exams;
  }

