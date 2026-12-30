  /* ---------------- List actions ---------------- */
  // Actions that change stored data (everything except the view-only reset-filters) go through
  // ensureWritable(): in read-only mode they are refused with the same toast the toolbar uses,
  // so no click can change the in-memory list or show a fake 「已删除 / 已保存」 confirmation.
  const MUTATING_ACTIONS = ['set-status', 'edit', 'delete', 'add', 'bulk-import'];
  listEl.addEventListener('click', function (event) {
    const actionEl = event.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    if (MUTATING_ACTIONS.indexOf(action) !== -1 && !ensureWritable()) return;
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

