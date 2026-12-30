  /* ---------------- Init ---------------- */
  function renderTodayLabel() {
    const now = new Date();
    $('#todayLabel').textContent = '今天 · ' + (now.getMonth() + 1) + '月' + now.getDate() + '日 ' + WEEKDAYS[now.getDay()];
  }

  function pickInitialCalendarMonth() {
    const next = findNextExam();
    const ref = next ? parseLocal(next.exam.datetime) : new Date();
    state.calYear = ref.getFullYear();
    state.calMonth = ref.getMonth();
  }

  function showReadOnlyToast() {
    showToast('当前为只读模式：数据来自更新版本的页面，无法修改；请刷新页面后再试', { duration: 5000 });
  }

  function showReadOnlyNotice() {
    const banner = $('#readOnlyBanner');
    if (banner) banner.hidden = false;
    showToast('这页数据来自更新版本的 Exam Schedule，已进入只读模式；请刷新页面以更新后使用', { duration: 8000 });
  }

  // V7: a copy opened from file:// is a snapshot — it has no service worker and no version
  // check, so say so once in the about line (the http(s) page keeps its update dot + 版本历史记录).
  function showLocalCopyNote() {
    if (location.protocol !== 'file:') return;
    const about = $('#aboutLine');
    if (!about || $('#localCopyNote')) return;
    const note = document.createElement('span');
    note.id = 'localCopyNote';
    note.className = 'about-note';
    note.textContent = ' · 下载版不自动更新：请到在线页获取新版';
    about.appendChild(note);
  }

  function init() {
    const verEl = $('#appVersion');
    if (verEl) verEl.textContent = 'v' + APP_VERSION;
    showLocalCopyNote();
    replaceExams(loadExams(), { persist: false });
    sortExams();
    syncAutoCompletion(false);
    setSegmentedValue(typeFilter, '全部');
    setSegmentedValue(statusFilter, '全部');
    setSegmentedValue(formTypeEl, '闭卷');
    renderTodayLabel();
    pickInitialCalendarMonth();
    renderAll();
    updateSearchClear();
    updateFilterTrigger();
    remindPref = readRemindPref();
    remindTiers = readRemindTiers();
    remindedMap = loadReminded();
    updateRemindButton();
    syncReminders();
    scheduleReminderTimer();
    // V6: data written by a newer release → read-only, with a clear banner so the user knows
    // why edits will not stick (and that the page itself is fine).
    if (isStorageReadOnly()) showReadOnlyNotice();
    // Refresh "today"/countdown labels if the page stays open across midnight.
    window.setInterval(function () {
      if (document.hidden) return;
      syncAutoCompletion(true);
      syncReminders();
      scheduleReminderTimer();
      renderTodayLabel();
      renderNext();
      renderCalendar();
      updateTitleCountdown();
    }, 60000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        syncAutoCompletion(true);
        syncReminders();
        scheduleReminderTimer();
        updateTitleCountdown();
      }
    });
    // Second tab open on the same file: pick up edits made in the other tab instead of
    // letting the next save here silently overwrite them.
    window.addEventListener('storage', function (event) {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      replaceExams(loadExams(), { persist: false });
      sortExams();
      syncAutoCompletion(false);
      renderAll();
      updateFilterTrigger();
      showToast('已同步其他标签页的修改', { duration: 2400 });
    });
  }

  // PWA: the manifest link and the service worker only make sense over http(s). A static
  // <link rel="manifest"> would make file:// copies log a CORS error, so both are attached
  // from script only when the page is served by an http(s) origin.
  // A new service worker only counts as an update when it belongs to a DIFFERENT build than this
  // page: the first-ever visit also fires updatefound (no controller yet) and must stay silent.
  let updateToastShown = false;
  let pendingUpdateOffer = false;   // an update was noticed while busy (worker may be null for version.json)
  let pendingUpdateWorker = null;   // a waiting worker we have not told the user about yet
  let pendingUpdateReload = false;  // user pressed 刷新 while a sheet was open — reload once idle

  // "Busy" = something the user is in the middle of: an open dialog (add/edit draft, import,
  // confirm) or an OCR run. While busy we never toast or reload — the offer is deferred until
  // the user is back on the plain list, so a running edit or recognition is never interrupted.
  function userBusy() {
    if (typeof ocrState !== 'undefined' && ocrState.busy) return true;
    return !!document.querySelector('dialog[open]');
  }

  function applyUpdate(worker) {
    try { if (worker) worker.postMessage('SKIP_WAITING'); } catch (err) { /* worker already gone */ }
    // Reload once the new worker takes over; if it never does, reload anyway so a stuck
    // waiting worker can never leave the user without a way forward.
    let reloaded = false;
    const doReload = function () { if (!reloaded) { reloaded = true; location.reload(); } };
    if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('controllerchange', doReload, { once: true });
    window.setTimeout(doReload, 1200);
  }

  function showUpdateToast(worker) {
    if (updateToastShown) return;
    if (userBusy()) { pendingUpdateWorker = worker; pendingUpdateOffer = true; return; }
    updateToastShown = true;
    showToast('发现新版本，刷新后生效', {
      actionLabel: '刷新',
      duration: 12000,
      onAction: function () {
        if (userBusy() || isExamFormDirty()) {
          // Mid-edit: do not throw the draft away — remember the request and finish once idle.
          pendingUpdateWorker = worker;
          pendingUpdateReload = true;
          pendingUpdateOffer = true;
          showToast('请先完成或关闭当前编辑，再刷新更新', { duration: 4000 });
          return;
        }
        applyUpdate(worker);
      }
    });
  }

  // Called when a dialog closes / OCR ends: now that the user is idle, either finish a deferred
  // reload or show the deferred 「发现新版本」 offer.
  function flushPendingUpdate() {
    if (!pendingUpdateOffer || userBusy()) return;
    const worker = pendingUpdateWorker;
    pendingUpdateWorker = null;
    pendingUpdateOffer = false;
    if (pendingUpdateReload) {
      pendingUpdateReload = false;
      applyUpdate(worker);
      return;
    }
    updateToastShown = false;
    showUpdateToast(worker);
  }
  document.addEventListener('close', function () { window.setTimeout(flushPendingUpdate, 0); }, true);
  window.__examScheduleFlushUpdate = flushPendingUpdate; // test hook (also called after OCR ends)
  // version.json says a newer build exists: reuse the same 「发现新版本」 offer (no worker to
  // talk to — the reload alone picks up the new HTML because navigations are network-first).
  window.__examScheduleOfferUpdate = function () { showUpdateToast(null); };

  function registerServiceWorker() {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    try {
      if (!document.querySelector('link[rel="manifest"]')) {
        const link = document.createElement('link');
        link.rel = 'manifest';
        link.href = 'manifest.webmanifest';
        document.head.appendChild(link);
      }
    } catch (err) { /* manifest is optional */ }
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', function () {
      // sw.js carries BUILD_VERSION inside its own bytes; no query is needed for the browser
      // to notice a new build (a ?v= query would pin update checks to the OLD url forever).
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        function maybeOffer(worker) {
          // Only when this page is already controlled: an uncontrolled first load is not an update.
          if (worker && worker.state === 'installed' && navigator.serviceWorker.controller) showUpdateToast(worker);
        }
        if (reg.waiting) maybeOffer(reg.waiting);
        reg.addEventListener('updatefound', function () {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', function () { maybeOffer(installing); });
          maybeOffer(installing);
        });
        // Long-lived tabs: ask the browser to check for a new worker when the tab returns.
        document.addEventListener('visibilitychange', function () {
          if (!document.hidden) reg.update().catch(function () { /* offline */ });
        });
      }).catch(function () { /* offline / blocked: page still works */ });
      // Another tab clicked 刷新 and the new worker took over here: offer the same toast.
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.addEventListener('controllerchange', function () {
          if (!updateToastShown) showUpdateToast(null);
        });
      }
    });
  }

  init();
  registerServiceWorker();
