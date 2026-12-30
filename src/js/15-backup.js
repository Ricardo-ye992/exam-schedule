  /* ---------------- Backup export / import ---------------- */
  const BACKUP_APP = 'exam-schedule';
  const BACKUP_VERSION = 2;
  // v1 backups (and the fixtures written by older builds) carried the historical app name.
  const BACKUP_APP_ALIASES = [BACKUP_APP, 'final-exam-schedule'];
  const exportBackupBtn = $('#exportBackupBtn');
  const importBackupBtn = $('#importBackupBtn');
  const importBackupInput = $('#importBackupInput');
  const backupDialog = $('#backupDialog');
  const backupDialogDesc = $('#backupDialogDesc');
  const mergeBackupBtn = $('#mergeBackupBtn');
  const overwriteBackupBtn = $('#overwriteBackupBtn');
  const cancelBackupBtn = $('#cancelBackupBtn');
  let pendingImport = null;

  function dateStamp() {
    const now = new Date();
    return now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
  }

  function buildBackupPayload() {
    return {
      app: BACKUP_APP,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      exams: state.exams.map(normalizeExam).filter(Boolean)
    };
  }

  // Single download path used by both exports (JSON backup and .ics calendar).
  // Shared text-file reader with size guard, used by backup import and bulk import.
  function readTextFile(file, options) {
    if (file.size > options.maxBytes) { showToast(options.tooBigMessage); return; }
    const reader = new FileReader();
    reader.onload = function () { options.onText(String(reader.result || '')); };
    reader.onerror = function () { showToast(options.errorMessage); };
    reader.readAsText(file);
  }

  function downloadBlob(filename, blob) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function exportBackup() {
    try {
      const blob = new Blob([JSON.stringify(buildBackupPayload(), null, 2)], { type: 'application/json' });
      downloadBlob('Exam-Schedule-备份-' + dateStamp() + '.json', blob);
      showToast('已导出备份（' + state.exams.length + ' 场考试）');
    } catch (err) {
      showToast('导出失败，请重试');
    }
  }

  function parseBackupText(text) {
    let data;
    try { data = JSON.parse(text); } catch (err) { return { error: '备份文件不是有效的 JSON' }; }
    // A bare array is accepted for older hand-written backups; wrapped files must say who
    // wrote them and at which schema version, and a newer version is refused instead of
    // silently dropping fields this build does not know.
    if (data && !Array.isArray(data) && typeof data === 'object' && data.app !== undefined) {
      if (BACKUP_APP_ALIASES.indexOf(String(data.app)) === -1) {
        return { error: '这个文件不是 Exam Schedule 的备份（app 字段为「' + String(data.app).slice(0, 40) + '」）' };
      }
      const ver = Number(data.version);
      if (!isFinite(ver) || ver < 1) {
        return { error: '备份文件缺少有效的 version 字段' };
      }
      if (ver > BACKUP_VERSION) {
        return { error: '这份备份来自更新的版本（version ' + ver + '，本页面只支持到 ' + BACKUP_VERSION + '），请先更新页面后再导入' };
      }
    }
    const rawExams = Array.isArray(data) ? data : (data && Array.isArray(data.exams) ? data.exams : null);
    if (!rawExams) return { error: '备份文件格式不正确' };
    const seen = {};
    const exams = [];
    rawExams.forEach(function (item) {
      const exam = normalizeExam(item);
      if (!exam) return;
      if (seen[exam.id]) exam.id = makeId();
      seen[exam.id] = true;
      exams.push(exam);
    });
    if (!exams.length) return { error: '备份文件里没有可导入的考试' };
    return { exams: exams, skipped: rawExams.length - exams.length };
  }

  function examSignature(exam) {
    return [exam.course.trim(), exam.datetime, exam.endTime || '', exam.location.trim(), exam.type].join('|');
  }

  function openBackupDialog(parsed) {
    pendingImport = parsed;
    const summary = '备份文件包含 ' + parsed.exams.length + ' 场考试' +
      (parsed.skipped ? '（已忽略 ' + parsed.skipped + ' 条无效记录）' : '') +
      '，当前时间表有 ' + state.exams.length + ' 场。';
    backupDialogDesc.textContent = summary + '「合并导入」会保留现有数据并跳过重复项；「覆盖当前数据」会用备份完全替换当前时间表。';
    backupDialog.showModal();
    syncModalClass();
    cancelBackupBtn.focus();
  }

  function resetFiltersForReveal() {
    clearFilterState();
  }

  function applyImport(mode) {
    if (!ensureWritable()) { pendingImport = null; if (backupDialog.open) backupDialog.close(); return; }
    const parsed = pendingImport;
    pendingImport = null;
    if (!parsed) return;
    let added = 0;
    let skipped = 0;
    if (mode === 'overwrite') {
      replaceExams(parsed.exams.slice(), { persist: false });
      added = state.exams.length;
    } else {
      const existing = {};
      state.exams.forEach(function (e) { existing[examSignature(e)] = true; });
      parsed.exams.forEach(function (item) {
        const sig = examSignature(item);
        if (existing[sig]) { skipped += 1; return; }
        let exam = item;
        if (state.exams.some(function (e) { return e.id === exam.id; })) exam = Object.assign({}, exam, { id: makeId() });
        existing[sig] = true;
        state.exams.push(exam);
        added += 1;
      });
    }
    persistExams();
    if (backupDialog.open) backupDialog.close();
    resetFiltersForReveal();
    renderAll();
    showToast(mode === 'overwrite'
      ? '已用备份覆盖，共 ' + state.exams.length + ' 场考试'
      : '已合并导入 ' + added + ' 场考试' + (skipped ? '，跳过 ' + skipped + ' 场重复' : ''));
  }

  exportBackupBtn.addEventListener('click', exportBackup);
  importBackupBtn.addEventListener('click', function () { if (!ensureWritable()) return; importBackupInput.click(); });
  importBackupInput.addEventListener('change', function () {
    const file = importBackupInput.files && importBackupInput.files[0];
    importBackupInput.value = '';
    if (!file) return;
    readTextFile(file, {
      maxBytes: 5 * 1024 * 1024,
      tooBigMessage: '备份文件太大（超过 5 MB），未导入',
      errorMessage: '无法读取备份文件',
      onText: function (text) {
        const parsed = parseBackupText(text);
        if (parsed.error) { showToast(parsed.error + '，未导入任何数据'); return; }
        openBackupDialog(parsed);
      }
    });
  });
  // Overwrite replaces the whole timetable, so it asks once more before doing it.
  const overwriteDialog = $('#overwriteDialog');
  const overwriteDesc = $('#overwriteDesc');
  const cancelOverwriteBtn = $('#cancelOverwriteBtn');
  const confirmOverwriteBtn = $('#confirmOverwriteBtn');
  mergeBackupBtn.addEventListener('click', function () { applyImport('merge'); });
  overwriteBackupBtn.addEventListener('click', function () {
    if (!pendingImport) return;
    overwriteDesc.textContent = '当前时间表有 ' + state.exams.length + ' 场考试，将被备份中的 ' +
      pendingImport.exams.length + ' 场完全替换，此操作不能撤销。';
    overwriteDialog.showModal();
    syncModalClass();
    cancelOverwriteBtn.focus();
  });
  cancelOverwriteBtn.addEventListener('click', function () {
    if (overwriteDialog.open) overwriteDialog.close();
  });
  overwriteDialog.addEventListener('click', function (event) {
    if (event.target === overwriteDialog) overwriteDialog.close();
  });
  confirmOverwriteBtn.addEventListener('click', function () {
    if (overwriteDialog.open) overwriteDialog.close();
    applyImport('overwrite');
  });
  overwriteDialog.addEventListener('close', function () { syncModalClass(); });
  cancelBackupBtn.addEventListener('click', function () { if (backupDialog.open) backupDialog.close(); });
  backupDialog.addEventListener('click', function (event) {
    if (event.target === backupDialog) backupDialog.close();
  });
  backupDialog.addEventListener('close', function () {
    pendingImport = null;
    syncModalClass();
  });

