  /* ---------------- Completion status ---------------- */
  let autoTimer = null;

  function lockExam(exam, notify) {
    if (!ensureWritable()) return;
    exam.status = 'completed';
    exam.locked = true;
    exam.manual = false;
    saveExams();
    renderAll();
    scheduleAutoCompletion();
    if (notify) showToast('《' + shortName(exam.course) + '》已结束，状态已锁定为已完成');
  }

  function setExamStatus(id, target) {
    if (!ensureWritable()) return;
    const exam = state.exams.find(function (e) { return e.id === id; });
    if (!exam || (target !== 'completed' && target !== 'pending')) return;
    // Once the deadline is reached, the status is locked and every manual change is refused.
    if (exam.locked || examEnd(exam).getTime() <= Date.now()) {
      if (!exam.locked) {
        lockExam(exam, false);
      }
      showToast('《' + shortName(exam.course) + '》已结束，状态已锁定为已完成');
      return;
    }
    if (exam.status === target) return;
    exam.status = target;
    exam.manual = target === 'completed';
    saveExams();
    renderAll();
    scheduleAutoCompletion();
    showToast('已标记《' + shortName(exam.course) + '》为' + (target === 'completed' ? '已完成' : '未完成'));
  }

  function syncAutoCompletion(notify) {
    const now = new Date();
    let changed = false;
    state.exams.forEach(function (exam) {
      if (exam.locked) return;
      if (examEnd(exam).getTime() <= now.getTime()) {
        exam.status = 'completed';
        exam.locked = true;
        exam.manual = false;
        changed = true;
        if (notify) showToast('《' + shortName(exam.course) + '》已结束，状态已锁定为已完成');
      }
    });
    if (changed) {
      saveExams();
      renderAll();
    }
    scheduleAutoCompletion();
  }

  function scheduleAutoCompletion() {
    window.clearTimeout(autoTimer);
    const now = Date.now();
    let next = Infinity;
    state.exams.forEach(function (exam) {
      if (exam.locked) return;
      const end = examEnd(exam).getTime();
      if (end > now && end < next) next = end;
    });
    if (next === Infinity) return;
    const delay = Math.min(next - now + 50, 2147483647);
    autoTimer = window.setTimeout(function () { syncAutoCompletion(true); }, delay);
  }

