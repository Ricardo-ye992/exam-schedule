  /* ---------------- Date field display (Chinese placeholder / formatted value) ---------------- */
  const dateField = $('#dateField');
  const dateVal = $('#dateVal');
  const datePh = dateField ? $('.date-ph', dateField) : null;
  let datePointerDown = false;

  function syncDateDisplay() {
    if (!dateField || !dateVal || !datePh) return;
    const raw = dateInput.value;
    let text = '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      const parts = raw.split('-');
      text = parts[0] + '年' + (+parts[1]) + '月' + (+parts[2]) + '日';
    }
    dateVal.textContent = text;
    datePh.hidden = !!text;
  }

  if (dateField) {
    dateField.addEventListener('pointerdown', function () {
      datePointerDown = true;
      window.setTimeout(function () { datePointerDown = false; }, 0);
    }, true);
    dateInput.addEventListener('focus', function () {
      if (!datePointerDown) dateField.classList.add('is-keyboard');
    });
    dateInput.addEventListener('blur', function () {
      dateField.classList.remove('is-keyboard');
      syncDateDisplay();
    });
    dateInput.addEventListener('input', syncDateDisplay);
    dateInput.addEventListener('change', syncDateDisplay);
    dateInput.addEventListener('keydown', function (event) {
      if (event.key === 'Tab') return;
      dateField.classList.add('is-keyboard');
    });
    dateInput.addEventListener('click', function () {
      if (dateField.classList.contains('is-keyboard')) return;
      if (typeof dateInput.showPicker === 'function') {
        try { dateInput.showPicker(); return; } catch (err) { /* reveal native editor instead */ }
      }
      dateField.classList.add('is-keyboard');
    });
  }

  function validateExamForm() {
    clearAllErrors();
    const ctx = { firstInvalid: null };
    const course = courseInput.value.trim();
    const date = dateInput.value;
    const start = startInput.value;
    const end = endInput.value;
    const location = locationInput.value.trim();
    const term = termInput.value.trim();

    if (!course) setFieldError(courseInput, '请填写课程名称', ctx);
    if (!date) setFieldError(dateInput, '请选择考试日期', ctx);
    if (!start) setFieldError(startInput, '请选择开始时间', ctx);
    if (end && start && end <= start) setFieldError(endInput, '结束时间需晚于开始时间', ctx);
    if (!location) setFieldError(locationInput, '请填写考试地点', ctx);
    if (!term) setFieldError(termInput, '请填写学期', ctx);

    return ctx;
  }

  function examSpan(exam) {
    const start = parseLocal(exam.datetime).getTime();
    const rawEnd = exam.endTime ? parseLocal(dateKeyOf(exam.datetime) + 'T' + exam.endTime).getTime() : start;
    return { start: start, end: Math.max(rawEnd, start + 60000) };
  }

  function findScheduleConflicts(fields, ignoreId) {
    const range = examSpan({ datetime: fields.datetime, endTime: fields.endTime });
    const duplicate = [];
    const overlap = [];
    state.exams.forEach(function (exam) {
      if (ignoreId && exam.id === ignoreId) return;
      const sameSlot = exam.datetime === fields.datetime && (exam.endTime || '') === (fields.endTime || '');
      if (sameSlot && exam.course.trim() === fields.course.trim()) {
        duplicate.push(exam);
        return;
      }
      const other = examSpan(exam);
      if (range.start < other.end && other.start < range.end) overlap.push(exam);
    });
    return { duplicate: duplicate, overlap: overlap };
  }

  const conflictDialog = $('#conflictDialog');
  const conflictTitle = $('#conflictTitle');
  const conflictDesc = $('#conflictDesc');
  const cancelConflictBtn = $('#cancelConflictBtn');
  const confirmConflictBtn = $('#confirmConflictBtn');
  let pendingConflict = null;

  function describeConflict(conflicts) {
    if (conflicts.duplicate.length) {
      const first = conflicts.duplicate[0];
      let text = '已有完全相同的《' + first.course + '》（' + formatFullTime(first) + '，' + first.location + '）。';
      if (conflicts.overlap.length) text += '另外还与《' + conflicts.overlap[0].course + '》时间重叠。';
      return { title: '疑似重复的考试', desc: text + '仍要再添加一场吗？' };
    }
    const first = conflicts.overlap[0];
    const text = conflicts.overlap.length > 1
      ? '与已有的《' + first.course + '》等 ' + conflicts.overlap.length + ' 场考试时间重叠。'
      : '与已有的《' + first.course + '》（' + formatFullTime(first) + '）时间重叠。';
    return { title: '考试时间冲突', desc: text + '仍要添加吗？' };
  }

  function commitExam(fields, isEdit, targetId) {
    let exam = isEdit ? state.exams.find(function (e) { return e.id === targetId; }) : null;
    if (isEdit && !exam) {
      closeAddDialog(true);
      return;
    }
    let reactivated = false;
    if (exam) {
      const scheduleChanged = exam.datetime !== fields.datetime || exam.endTime !== fields.endTime;
      const wasLocked = exam.locked === true;
      Object.assign(exam, fields);
      if (scheduleChanged) {
        const newEnd = examEnd(exam).getTime();
        if (wasLocked && newEnd > Date.now()) {
          // Data correction: moving a locked exam to the future reactivates it.
          exam.locked = false;
          exam.manual = false;
          exam.status = 'pending';
          reactivated = true;
        } else if (!exam.locked) {
          exam.manual = false;
          exam.status = newEnd <= Date.now() ? 'completed' : 'pending';
        }
      }
    } else {
      exam = Object.assign({ id: makeId(), status: 'pending', manual: false, locked: false }, fields);
      state.exams.push(exam);
    }
    persistExams();
    resetOcrUi();
    const targetKey = dateKeyOf(exam.datetime);
    const targetCourse = exam.course;
    const targetDate = parseLocal(exam.datetime);

    closeAddDialog(true);

    // Show the whole sorted timetable again so the exam is never hidden by a filter.
    clearFilterState();
    state.calYear = targetDate.getFullYear();
    state.calMonth = targetDate.getMonth();

    renderAll();
    window.requestAnimationFrame(function () {
      scrollToDate(targetKey, true);
      if (isEdit) {
        showToast(reactivated
          ? '已保存《' + shortName(targetCourse) + '》，已按新时间恢复为未完成'
          : '已保存《' + shortName(targetCourse) + '》');
      } else {
        showToast('已添加《' + shortName(targetCourse) + '》');
      }
    });
  }

  examForm.addEventListener('submit', function (event) {
    event.preventDefault();
    const check = validateExamForm();
    if (check.firstInvalid) {
      check.firstInvalid.focus();
      return;
    }

    const fields = {
      course: courseInput.value.trim(),
      datetime: dateInput.value + 'T' + startInput.value,
      endTime: endInput.value || '',
      location: locationInput.value.trim(),
      type: formType,
      term: termInput.value.trim().slice(0, 24),
      notes: notesInput.value.trim().slice(0, 100)
    };
    const isEdit = editingId !== null;
    const existing = isEdit ? state.exams.find(function (e) { return e.id === editingId; }) : null;
    if (isEdit && !existing) {
      closeAddDialog(true);
      return;
    }
    // Only check the schedule when it is new or changed; editing other fields keeps the accepted slot.
    const scheduleChanged = !existing || existing.datetime !== fields.datetime || (existing.endTime || '') !== fields.endTime;
    const conflicts = scheduleChanged
      ? findScheduleConflicts(fields, isEdit ? editingId : null)
      : { duplicate: [], overlap: [] };
    if (conflicts.duplicate.length || conflicts.overlap.length) {
      pendingConflict = { fields: fields, isEdit: isEdit, targetId: editingId };
      const copy = describeConflict(conflicts);
      conflictTitle.textContent = copy.title;
      conflictDesc.textContent = copy.desc;
      confirmConflictBtn.textContent = isEdit ? '仍然保存' : '仍然添加';
      conflictDialog.showModal();
      syncModalClass();
      cancelConflictBtn.focus();
      return;
    }
    commitExam(fields, isEdit, editingId);
  });

  cancelConflictBtn.addEventListener('click', function () {
    if (conflictDialog.open) conflictDialog.close();
  });
  conflictDialog.addEventListener('click', function (event) {
    if (event.target === conflictDialog) conflictDialog.close();
  });
  confirmConflictBtn.addEventListener('click', function () {
    const pending = pendingConflict;
    pendingConflict = null;
    if (conflictDialog.open) conflictDialog.close();
    if (pending) commitExam(pending.fields, pending.isEdit, pending.targetId);
  });
  conflictDialog.addEventListener('close', function () {
    pendingConflict = null;
    syncModalClass();
  });

