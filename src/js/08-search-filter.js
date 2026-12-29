  /* ---------------- Search & filter ---------------- */
  const searchInput = $('#searchInput');
  const searchClear = $('#searchClear');
  const typeFilter = $('#typeFilter');
  const statusFilter = $('#statusFilter');
  const filterTrigger = $('#filterTrigger');
  const filterBadge = $('#filterBadge');
  const filterPanel = $('#filterPanel');
  const filterBackdrop = $('#filterBackdrop');
  const filterClose = $('#filterClose');
  const filterClear = $('#filterClear');
  const filterDone = $('#filterDone');
  const filterActive = $('#filterActive');

  // Placeholder picked from the widest wording that actually fits the input. The full hint
  // (「搜索课程名称、地点、备注或考试类型…」) is wider than the input at every width, and
  // text-overflow does not apply to placeholders, so the wording steps down with the box
  // instead of being clipped. Shortcut hints live in #searchHint (aria-describedby).
  const SEARCH_PLACEHOLDERS = ['搜索课程、地点、备注或类型', '搜索课程、地点、备注', '搜索课程、地点', '搜索课程'];
  const measureCtx = (function () { try { return document.createElement('canvas').getContext('2d'); } catch (err) { return null; } })();
  function syncSearchPlaceholder() {
    if (!measureCtx || typeof window.getComputedStyle !== 'function') { searchInput.placeholder = SEARCH_PLACEHOLDERS[0]; return; }
    const cs = window.getComputedStyle(searchInput);
    const avail = searchInput.clientWidth;
    if (!avail) { searchInput.placeholder = SEARCH_PLACEHOLDERS[0]; return; }
    measureCtx.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    let pick = SEARCH_PLACEHOLDERS[SEARCH_PLACEHOLDERS.length - 1];
    for (let i = 0; i < SEARCH_PLACEHOLDERS.length; i++) {
      if (measureCtx.measureText(SEARCH_PLACEHOLDERS[i]).width <= avail) { pick = SEARCH_PLACEHOLDERS[i]; break; }
    }
    searchInput.placeholder = pick;
  }
  syncSearchPlaceholder();
  window.addEventListener('resize', syncSearchPlaceholder);

  function updateSearchClear() {
    searchClear.hidden = searchInput.value.length === 0;
  }

  function updateFilterTrigger() {
    const active = [];
    if (state.activeTerm !== '全部') active.push(state.activeTerm);
    if (state.activeType !== '全部') active.push(state.activeType);
    if (state.activeStatus !== '全部') active.push(state.activeStatus);
    filterBadge.hidden = active.length === 0;
    filterBadge.textContent = active.length ? String(active.length) : '';
    filterTrigger.classList.toggle('is-active', active.length > 0);
    filterTrigger.setAttribute('aria-label', active.length ? '筛选（已启用 ' + active.length + ' 项条件）' : '筛选');
    filterActive.textContent = active.length ? '已选：' + active.join(' · ') : '未设置筛选条件';
  }

  function applyFilters() {
    renderTermSwitcher();
    updateSearchClear();
    updateFilterTrigger();
    renderList();
    renderSummary();
  }

  function clearSearch() {
    if (searchTimer) { window.clearTimeout(searchTimer); searchTimer = null; }
    searchInput.value = '';
    state.query = '';
    applyFilters();
  }

  // Clears search + all three filter conditions in place. Callers decide whether to re-render or close the panel.
  function clearFilterState() {
    searchInput.value = '';
    state.query = '';
    state.activeType = '全部';
    state.activeStatus = '全部';
    state.activeTerm = '全部';
    setSegmentedValue(typeFilter, '全部');
    setSegmentedValue(statusFilter, '全部');
    updateSearchClear();
  }

  function resetFilters() {
    clearFilterState();
    closeFilterPanel(false);
    applyFilters();
    renderLegend();
    renderCalendar();
  }

  function openFilterPanel() {
    if (!filterPanel.hidden) return;
    filterPanel.hidden = false;
    filterBackdrop.hidden = false;
    filterTrigger.setAttribute('aria-expanded', 'true');
    syncModalClass();
    const selected = $$('button', statusFilter).find(function (btn) {
      return btn.getAttribute('aria-pressed') === 'true';
    });
    if (selected) selected.focus();
  }

  function closeFilterPanel(returnFocus) {
    if (filterPanel.hidden) return;
    filterPanel.hidden = true;
    filterBackdrop.hidden = true;
    filterTrigger.setAttribute('aria-expanded', 'false');
    syncModalClass();
    if (returnFocus) filterTrigger.focus();
  }

  function bindSegmented(el, onChange) {
    const buttons = $$('button', el);
    function select(btn, viaKeyboard) {
      setSegmentedValue(el, btn.dataset.value);
      onChange(btn.dataset.value, viaKeyboard);
    }
    el.addEventListener('click', function (event) {
      const btn = event.target.closest('button');
      if (!btn || !el.contains(btn)) return;
      select(btn, false);
    });
    el.addEventListener('keydown', function (event) {
      const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
      if (!keys.includes(event.key)) return;
      const current = buttons.indexOf(document.activeElement);
      if (current === -1) return;
      event.preventDefault();
      let nextIndex = current;
      if (event.key === 'ArrowLeft') nextIndex = (current - 1 + buttons.length) % buttons.length;
      if (event.key === 'ArrowRight') nextIndex = (current + 1) % buttons.length;
      if (event.key === 'Home') nextIndex = 0;
      if (event.key === 'End') nextIndex = buttons.length - 1;
      buttons[nextIndex].focus();
      select(buttons[nextIndex], true);
    });
  }

  function setSegmentedValue(el, value) {
    let selectedIndex = 0;
    $$('button', el).forEach(function (btn, index) {
      const selected = btn.dataset.value === value;
      btn.setAttribute('aria-pressed', String(selected));
      btn.tabIndex = selected ? 0 : -1;
      if (selected) selectedIndex = index;
    });
    el.style.setProperty('--seg-index', String(selectedIndex));
  }

  // Typing re-filters on a short debounce: with hundreds of exams each keystroke used to
  // rebuild the whole list (77 ms at 1,000 exams), and a keypress burst only needs the last one.
  let searchTimer = null;
  searchInput.addEventListener('input', function () {
    state.query = searchInput.value;
    if (searchTimer) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(function () {
      searchTimer = null;
      applyFilters();
    }, 60);
  });
  searchInput.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && searchInput.value !== '') {
      event.preventDefault();
      clearSearch();
    }
  });
  searchClear.addEventListener('click', function () {
    clearSearch();
    searchInput.focus();
  });

  bindSegmented(typeFilter, function (value) {
    state.activeType = value;
    applyFilters();
  });

  bindSegmented(statusFilter, function (value) {
    state.activeStatus = value;
    applyFilters();
  });

  filterTrigger.addEventListener('click', function () {
    if (filterPanel.hidden) openFilterPanel();
    else closeFilterPanel(true);
  });
  filterClose.addEventListener('click', function () { closeFilterPanel(true); });
  filterBackdrop.addEventListener('click', function () { closeFilterPanel(true); });
  filterClear.addEventListener('click', function () {
    resetFilters();
    openFilterPanel();
  });
  filterDone.addEventListener('click', function () { closeFilterPanel(true); });
  document.addEventListener('click', function (event) {
    if (filterPanel.hidden) return;
    if (filterTrigger.contains(event.target) || filterPanel.contains(event.target)) return;
    closeFilterPanel(false);
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !filterPanel.hidden) {
      event.preventDefault();
      closeFilterPanel(true);
      return;
    }
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    const tag = target && target.tagName ? target.tagName.toUpperCase() : '';
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (target && target.isContentEditable);
    if (dialogOpen()) return;
    if (event.key === '/' && !typing) {
      event.preventDefault();
      // Focus on the next task: the keypress that triggered us must not land in the box.
      window.setTimeout(function () {
        searchInput.focus();
        if (typeof searchInput.select === 'function') searchInput.select();
      }, 0);
    } else if ((event.key === 'n' || event.key === 'N') && !typing) {
      event.preventDefault();
      openAddBtn.click();
    }
  });
  function dialogOpen() {
    return !!document.querySelector('dialog[open]');
  }
  activeChipsEl.addEventListener('click', function (event) {
    const btn = event.target.closest('[data-chip]');
    if (!btn) return;
    const key = btn.dataset.chip;
    if (key === 'query') {
      clearSearch();
    } else if (key === 'term') {
      state.activeTerm = '全部';
      renderTermSwitcher();
      applyFilters();
      renderLegend();
      renderCalendar();
    } else if (key === 'type') {
      state.activeType = '全部';
      setSegmentedValue(typeFilter, '全部');
      applyFilters();
    } else if (key === 'status') {
      state.activeStatus = '全部';
      setSegmentedValue(statusFilter, '全部');
      applyFilters();
    }
  });

  termSelect.addEventListener('change', function () {
    state.activeTerm = termSelect.value || '全部';
    if (state.activeTerm !== '全部') {
      const scoped = termScopedExams().slice().sort(function (a, b) { return parseLocal(a.datetime) - parseLocal(b.datetime); });
      if (scoped.length) {
        const first = parseLocal(scoped[0].datetime);
        state.calYear = first.getFullYear();
        state.calMonth = first.getMonth();
      }
    }
    applyFilters();
    renderLegend();
    renderCalendar();
  });

