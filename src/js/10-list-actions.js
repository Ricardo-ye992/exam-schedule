  /* ---------------- List actions ---------------- */
  listEl.addEventListener('click', function (event) {
    const actionEl = event.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    if (action === 'set-status') {
      setExamStatus(actionEl.dataset.id, actionEl.dataset.target);
    } else if (action === 'edit') {
      openEditDialog(actionEl.dataset.id);
    } else if (action === 'delete') {
      openDeleteDialog(actionEl.dataset.id);
    } else if (action === 'add') {
      openAddDialog();
    } else if (action === 'bulk-import') {
      openBulkDialog('paste');
    } else if (action === 'reset-filters') {
      resetFilters();
      searchInput.focus();
    }
  });

