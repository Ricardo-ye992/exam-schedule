  /* ---------------- Delete confirmation ---------------- */
  const deleteDialog = $('#deleteDialog');
  const deleteDesc = $('#deleteDesc');
  const cancelDeleteBtn = $('#cancelDeleteBtn');
  const confirmDeleteBtn = $('#confirmDeleteBtn');

  function openDeleteDialog(id) {
    const exam = state.exams.find(function (e) { return e.id === id; });
    if (!exam) return;
    pendingDeleteId = id;
    deleteDesc.textContent = '《' + exam.course + '》将从时间表中移除，可在 5 秒内撤销。';
    deleteDialog.showModal();
    syncModalClass();
    cancelDeleteBtn.focus();
  }

  cancelDeleteBtn.addEventListener('click', function () {
    if (deleteDialog.open) deleteDialog.close();
  });

  deleteDialog.addEventListener('click', function (event) {
    if (event.target === deleteDialog) deleteDialog.close();
  });

  confirmDeleteBtn.addEventListener('click', function () {
    const id = pendingDeleteId;
    const exam = state.exams.find(function (e) { return e.id === id; });
    if (!exam) { deleteDialog.close(); return; }
    const name = exam.course;
    const removed = exam;
    const removedIndex = state.exams.indexOf(exam);
    replaceExams(state.exams.filter(function (e) { return e.id !== id; }), { persist: false });
    saveExams();
    deleteDialog.close();
    pendingDeleteId = null;
    renderAll();
    showToast('已删除《' + shortName(name) + '》', {
      actionLabel: '撤销',
      duration: 5000,
      onAction: function () {
        if (state.exams.some(function (e) { return e.id === removed.id; })) return;
        state.exams.splice(Math.min(removedIndex, state.exams.length), 0, removed);
        persistExams();
        renderAll();
        showToast('已撤销删除《' + shortName(name) + '》');
      }
    });
    window.requestAnimationFrame(function () {
      if (document.activeElement === document.body) openAddBtn.focus();
    });
  });

  [examDialog, deleteDialog].forEach(function (dlg) {
    dlg.addEventListener('close', function () {
      syncModalClass();
      if (dlg === examDialog) editingId = null;
      if (dlg === deleteDialog) pendingDeleteId = null;
    });
  });

