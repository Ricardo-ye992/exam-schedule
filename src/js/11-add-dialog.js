  /* ---------------- Add / edit dialog ---------------- */
  const examDialog = $('#examDialog');
  const examForm = $('#examForm');
  const dialogTitle = $('#dialogTitle');
  const dialogSubmit = $('#dialogSubmit');
  const dialogIntro = $('#dialogIntro');
  const openAddBtn = $('#openAddBtn');
  const cancelAddBtn = $('#cancelAddBtn');
  const formTypeEl = $('#formType');
  const courseInput = $('#courseInput');
  const dateInput = $('#dateInput');
  const startInput = $('#startInput');
  const endInput = $('#endInput');
  const locationInput = $('#locationInput');
  const termInput = $('#termInput');
  const termYearSel = $('#termYear');
  const termHalfSel = $('#termHalf');
  const notesInput = $('#notesInput');

  function syncModalClass() {
    document.documentElement.classList.toggle('dialog-open', !!document.querySelector('dialog[open]') || !filterPanel.hidden);
  }

  function setFieldError(input, message, ctx) {
    const group = input.closest('.field-group');
    group.classList.add('has-error');
    // A hidden input cannot show aria-invalid or take focus: flag its visible controls instead.
    const isHidden = input.type === 'hidden';
    const targets = isHidden ? $$('select, input:not([type="hidden"])', group) : [input];
    targets.forEach(function (el) { el.setAttribute('aria-invalid', 'true'); });
    const textEl = group.querySelector('.field-error span');
    if (textEl) textEl.textContent = message;
    if (ctx && !ctx.firstInvalid) ctx.firstInvalid = targets[0] || input;
  }

  function clearFieldError(input) {
    const group = input.closest('.field-group');
    if (!group) return;
    group.classList.remove('has-error');
    $$('select, input', group).forEach(function (el) { el.removeAttribute('aria-invalid'); });
    input.removeAttribute('aria-invalid');
    const textEl = group.querySelector('.field-error span');
    if (textEl) textEl.textContent = '';
  }

  function clearAllErrors() {
    [courseInput, dateInput, startInput, endInput, locationInput, termInput].forEach(clearFieldError);
  }

  bindSegmented(formTypeEl, function (value) {
    formType = value;
  });

  const ADD_COPY = {
    title: '添加考试',
    submit: '添加',
    intro: '填写后会自动按考试时间排入时间表，并保存在当前浏览器中。'
  };
  const EDIT_COPY = {
    title: '修改考试',
    submit: '保存',
    intro: '修改后会自动重新排序，并同步更新下一场考试与日历。'
  };

  function setBulkImportRowVisible(visible) {
    const row = $('#bulkImportRow');
    if (row) row.hidden = !visible;
  }

  function setDialogCopy(copy) {
    dialogTitle.textContent = copy.title;
    dialogSubmit.textContent = copy.submit;
    dialogIntro.textContent = copy.intro;
  }

  function showExamDialog() {
    examDialog.showModal();
    syncModalClass();
    window.requestAnimationFrame(function () { courseInput.focus(); });
  }

  /* Term field: 学年 select + 秋季/春季 select → hidden #termInput holds "2026-2027 秋". */
  const TERM_HALVES = ['秋', '春'];
  // Candidates start at the current academic year and run 4 years ahead: past academic years
  // are no longer offered as new choices. `current` keeps a stored term selectable when editing
  // an older exam (otherwise select.value would fall back to an empty selection), and stored
  // exams no longer add their old years to the list.
  function collectTermYears(current) {
    const base = parseTermValue(termForDate(new Date()));
    const baseYear = base ? Number(base.year) : new Date().getFullYear();
    const set = [];
    for (let y = baseYear; y <= baseYear + 4; y++) set.push(String(y));
    if (current && !set.includes(current)) set.push(current);
    return set.sort();
  }
  function syncTermFromSelects() {
    termInput.value = composeTerm(termYearSel.value, termHalfSel.value);
  }
  function setTermSelection(value) {
    let parsed = parseTermValue(value);
    const fallback = parseTermValue(termForDate(new Date())) || { year: String(new Date().getFullYear()), half: '秋' };
    if (!parsed) parsed = fallback;
    if (!parsed.half) parsed.half = fallback.half;
    const years = collectTermYears(parsed.year);
    termYearSel.innerHTML = years.map(function (y) {
      return '<option value="' + esc(y) + '">' + esc(y) + '-' + esc(String(Number(y) + 1)) + '</option>';
    }).join('');
    const halves = TERM_HALVES.slice();
    if (!halves.includes(parsed.half)) halves.push(parsed.half);
    termHalfSel.innerHTML = halves.map(function (h) {
      return '<option value="' + esc(h) + '">' + esc(termHalfLabel(h)) + '</option>';
    }).join('');
    termYearSel.value = parsed.year;
    termHalfSel.value = parsed.half;
    syncTermFromSelects();
  }
  [[termYearSel, 'change'], [termHalfSel, 'change']].forEach(function (pair) {
    pair[0].addEventListener(pair[1], function () {
      syncTermFromSelects();
      clearFieldError(termInput);
    });
  });

  function openAddDialog() {
    editingId = null;
    examForm.reset();
    resetOcrUi();
    syncDateDisplay();
    clearAllErrors();
    setTermSelection(state.activeTerm !== '全部' ? state.activeTerm : termForDate(new Date()));
    notesInput.value = '';
    formType = '闭卷';
    setSegmentedValue(formTypeEl, '闭卷');
    setDialogCopy(ADD_COPY);
    setBulkImportRowVisible(true);
    captureFormBaseline();
    showExamDialog();
  }

  function openEditDialog(id) {
    const exam = state.exams.find(function (e) { return e.id === id; });
    if (!exam) return;
    editingId = id;
    examForm.reset();
    resetOcrUi();
    clearAllErrors();
    courseInput.value = exam.course;
    dateInput.value = dateKeyOf(exam.datetime);
    startInput.value = exam.datetime.slice(11);
    endInput.value = exam.endTime || '';
    locationInput.value = exam.location;
    setTermSelection(exam.term || '');
    notesInput.value = exam.notes || '';
    formType = exam.type;
    setSegmentedValue(formTypeEl, exam.type);
    syncDateDisplay();
    setDialogCopy(EDIT_COPY);
    setBulkImportRowVisible(false);
    captureFormBaseline();
    showExamDialog();
  }

  // Unsaved-changes guard: cancel / backdrop click / Esc only close the sheet at once when nothing
  // was typed since it opened; otherwise a small confirm dialog asks before throwing the draft away.
  let formBaseline = '';
  let discardReturnFocus = null;
  function formDraftSnapshot() {
    return JSON.stringify({
      course: courseInput.value,
      date: dateInput.value,
      start: startInput.value,
      end: endInput.value,
      location: locationInput.value,
      type: formType,
      term: termInput.value,
      notes: notesInput.value
    });
  }
  function captureFormBaseline() { formBaseline = formDraftSnapshot(); }
  function isExamFormDirty() { return examDialog.open && formDraftSnapshot() !== formBaseline; }

  const discardDialog = $('#discardDialog');
  const discardDesc = $('#discardDesc');
  const cancelDiscardBtn = $('#cancelDiscardBtn');
  const confirmDiscardBtn = $('#confirmDiscardBtn');

  function openDiscardConfirm() {
    if (discardDialog.open || !examDialog.open) return;
    discardDesc.textContent = editingId !== null
      ? '这次修改还没有保存，关闭后改动会丢失。'
      : '填写的内容还没有添加，关闭后这些内容会丢失。';
    discardDialog.showModal();
    syncModalClass();
    cancelDiscardBtn.focus();
  }

  function closeAddDialog(force) {
    if (!examDialog.open) return;
    if (!force && isExamFormDirty()) {
      discardReturnFocus = document.activeElement;
      openDiscardConfirm();
      return;
    }
    examDialog.close();
  }

  cancelDiscardBtn.addEventListener('click', function () { if (discardDialog.open) discardDialog.close(); });
  discardDialog.addEventListener('click', function (event) {
    if (event.target === discardDialog) discardDialog.close();
  });
  discardDialog.addEventListener('close', function () {
    syncModalClass();
    if (discardReturnFocus && examDialog.open && typeof discardReturnFocus.focus === 'function') {
      try { discardReturnFocus.focus(); } catch (err) { /* element no longer in the tree */ }
    }
    discardReturnFocus = null;
  });
  confirmDiscardBtn.addEventListener('click', function () {
    discardReturnFocus = null;
    if (discardDialog.open) discardDialog.close();
    if (examDialog.open) examDialog.close();
  });

  openAddBtn.addEventListener('click', function () { if (isStorageReadOnly()) { showReadOnlyToast(); return; } openAddDialog(); });
  cancelAddBtn.addEventListener('click', function () { closeAddDialog(); });

  examDialog.addEventListener('click', function (event) {
    if (event.target === examDialog) closeAddDialog();
  });
  // Esc with a draft: intercept the keydown in the capture phase. Chromium ships the native
  // 'cancel' event as non-cancelable in some builds (headless included), so preventDefault()
  // there does not stop the dialog from closing; keydown prevention does on every browser.
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || !examDialog.open || discardDialog.open) return;
    if (!isExamFormDirty()) return;
    event.preventDefault();
    event.stopPropagation();
    discardReturnFocus = document.activeElement;
    window.setTimeout(openDiscardConfirm, 0);
  }, true);
  // Fallback for environments that deliver a cancelable 'cancel' without a keydown.
  examDialog.addEventListener('cancel', function (event) {
    if (!isExamFormDirty()) return;
    event.preventDefault();
    if (discardReturnFocus === null) discardReturnFocus = document.activeElement;
    window.setTimeout(openDiscardConfirm, 0);
  });

  examForm.addEventListener('input', function (event) {
    if (event.target.classList.contains('text-input')) clearFieldError(event.target);
  });

