
  /* ---------------- Version info & 更新日志 (V5) ---------------- */
  // version.json is written by scripts/make-version.mjs and served next to index.html on
  // http(s). It carries every released version (version, date, entries) so the footer version
  // can open the 版本历史记录 dialog with the full history and tell the user when a newer build
  // is published. No truncation: version.json is generated from all CHANGELOG sections.
  const versionBtn = $('#versionBtn');
  const updateDot = $('#updateDot');
  const changelogDialog = $('#changelogDialog');
  const changelogBody = $('#changelogBody');
  const closeChangelogBtn = $('#closeChangelogBtn');
  let versionInfo = null;
  let versionInfoRequest = null;

  // `force` re-fetches: the file changes whenever a release is published, so a cached copy
  // would hide the next release from a tab that has been open for a while.
  function loadVersionInfo(force) {
    if (versionInfo && !force) return Promise.resolve(versionInfo);
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return Promise.resolve(null);
    if (versionInfoRequest && !force) return versionInfoRequest;
    versionInfoRequest = fetch('version.json', { cache: 'no-store' })
      .then(function (res) { return res && res.ok ? res.json() : null; })
      .then(function (data) {
        if (data && data.app === 'exam-schedule' && typeof data.version === 'string') versionInfo = data;
        return versionInfo;
      })
      .catch(function () { return versionInfo; })
      .finally(function () { versionInfoRequest = null; });
    return versionInfoRequest;
  }

  function compareVersions(a, b) {
    const pa = String(a).split('.').map(function (n) { return parseInt(n, 10) || 0; });
    const pb = String(b).split('.').map(function (n) { return parseInt(n, 10) || 0; });
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d !== 0) return d > 0 ? 1 : -1;
    }
    return 0;
  }

  // A newer build is published: mark the version chip with a dot and (through the same toast
  // used by the service-worker path) offer a reload. Never interrupts an open dialog — the
  // V3 flushPendingUpdate path handles that.
  function checkPublishedVersion() {
    return loadVersionInfo(true).then(function (info) {
      if (!info || !info.version) return false;
      const newer = compareVersions(info.version, APP_VERSION) > 0;
      if (updateDot) updateDot.hidden = !newer;
      if (newer && typeof window.__examScheduleOfferUpdate === 'function') window.__examScheduleOfferUpdate(null);
      return newer;
    });
  }

  // 「版本历史记录」dialog — one section per release: version number on the left, the full
  // release date on the right in year-month-day order (「2025年3月8日」, formatDate), then entries
  // in the form
  //   新增／改进／修正：功能／界面 - 描述
  // grouped by category (新增 → 改进 → 修正) and, inside a category, by scope (功能 → 界面), so
  // the same kind of change stays together and never interleaves. The wording comes from
  // docs/announcements.json (→ version.json releases[].entries), written for users — never the
  // developer CHANGELOG.
  const ENTRY_GROUPS = ['新增', '改进', '修正'];
  const ENTRY_SCOPES = ['功能', '界面'];

  // Full date in year-month-day order, e.g. 2025-03-08 → 「2025年3月8日」. Unlike the old
  // relative label (今天／昨天／N 周前) this stays unambiguous no matter when the dialog is opened.
  function releaseDate(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '';
    return formatDate(dateStr);
  }

  function entryTone(entry) {
    // '新增：功能 - …' → { group: '新增', scope: '功能', text: '…' }
    const m = String(entry || '').match(/^\s*(新增|改进|修正)\s*[：:]\s*(功能|界面)\s*[-–—]\s*(.+)$/);
    if (!m) return null;
    return { group: m[1], scope: m[2], text: m[3].trim() };
  }

  // U12: the same dialog has two modes — 'history' (all releases, opened from the version chip)
  // and 'thisUpdate' (only the current version, auto-shown once after an update). Both reuse the
  // same entry parsing / grouping / ordering so wording and layout never diverge.
  function renderChangelog(mode) {
    if (!changelogBody) return;
    const thisUpdate = mode === 'thisUpdate';
    const info = versionInfo;
    let releases = info && Array.isArray(info.releases) && info.releases.length ? info.releases : null;
    if (!releases) {
      changelogBody.innerHTML = '<p class="changelog-empty">没有可显示的更新记录。</p>';
      return;
    }
    if (thisUpdate) {
      releases = releases.filter(function (r) { return r.version === APP_VERSION; });
      if (!releases.length) {
        changelogBody.innerHTML = '<p class="changelog-empty">这一版没有单独写更新说明。</p>';
        return;
      }
    }
    const html = releases.map(function (r) {
      const isCurrent = r.version === APP_VERSION;
      const badge = isCurrent ? '<span class="changelog-badge">当前版本</span>' : '';
      const raw = Array.isArray(r.entries) ? r.entries : [];
      const parsed = raw.map(entryTone).filter(Boolean);
      // 新增 → 改进 → 修正, and within each category 功能 → 界面; unknown scopes keep their order.
      const groups = ENTRY_GROUPS.map(function (g) {
        const inGroup = parsed.map(function (p, i) { return { p: p, i: i }; }).filter(function (x) { return x.p.group === g; });
        if (!inGroup.length) return '';
        inGroup.sort(function (a, b) {
          const sa = ENTRY_SCOPES.indexOf(a.p.scope), sb = ENTRY_SCOPES.indexOf(b.p.scope);
          return (sa === -1 ? 99 : sa) - (sb === -1 ? 99 : sb) || a.i - b.i;
        });
        // Flat entries like the reference: each line carries its own prefix
        // (「新增：功能 - 」) and a category starts with a little more air.
        return '<div class="cl-group">' +
          inGroup.map(function (x) {
            const it = x.p;
            return '<p class="cl-entry"><span class="cl-entry-head">' + esc(it.group) + '：' + esc(it.scope) + ' - </span>' + esc(it.text) + '</p>';
          }).join('') +
        '</div>';
      }).join('');
      const body = groups || '<p class="changelog-empty">这一版没有单独写更新说明。</p>';
      return '<section class="changelog-release">' +
        '<h3 class="cl-head"><span class="cl-ver">' + esc(r.version) + '</span>' + badge +
        '<span class="cl-time">' + esc(releaseDate(r.date)) + '</span></h3>' +
        body +
      '</section>';
    }).join('');
    changelogBody.innerHTML = html + (thisUpdate ? '' :
      '<p class="changelog-more">想看逐条的技术改动记录，可前往仓库的 CHANGELOG.md。</p>');
  }

  // U12 — 「本次更新」: shown once per app version, right after a new build is opened for the
  // first time. `seen` is written the moment the dialog is shown so a refresh/closing never
  // repeats it; read-only mode (V6) never writes local keys, so it does not auto-show.
  function isThisUpdateSeen() { return storage.get(SEEN_VERSION_KEY) === APP_VERSION; }
  function markThisUpdateSeen() { storage.set(SEEN_VERSION_KEY, APP_VERSION); }
  // First launch (no seen key at all) is NOT an update: record the current version silently and
  // never auto-show. Only a *different* recorded version means "you just updated".
  function isFirstLaunch() { return storage.get(SEEN_VERSION_KEY) === null; }
  // Whether the dialog is currently open in 本次更新 mode (so the history open path can reset).
  let changelogMode = 'history';
  function setChangelogMode(mode) {
    changelogMode = mode === 'thisUpdate' ? 'thisUpdate' : 'history';
    const title = $('#changelogTitle');
    if (title) title.textContent = changelogMode === 'thisUpdate' ? '本次更新' : '版本历史记录';
    if (changelogDialog) changelogDialog.classList.toggle('changelog-dialog--this-update', changelogMode === 'thisUpdate');
    const actions = $('#thisUpdateActions');
    if (actions) actions.hidden = changelogMode !== 'thisUpdate';
  }

  function openChangelog() {
    setChangelogMode('history');
    renderChangelog('history');
    if (!changelogDialog.open) changelogDialog.showModal();
    syncModalClass();
    window.requestAnimationFrame(function () { if (changelogBody) changelogBody.focus(); });
    // Refresh in the background for the next open (and to clear the update dot if caught up).
    loadVersionInfo().then(function (info) {
      if (info) { renderChangelog(changelogMode); checkPublishedVersion(); }
    });
  }

  // U12: auto-show the 「本次更新」 dialog once for the current version. Skipped when: read-only
  // (V6, must not write local keys), no current-version entry in version.json, already seen, a
  // dialog/OCR is busy, the tab is hidden, or another tab already showed it (race guard below).
  let thisUpdateShowing = false;
  function maybeShowThisUpdate() {
    if (thisUpdateShowing) return false;
    if (isStorageReadOnly()) return false;
    if (isFirstLaunch()) { markThisUpdateSeen(); return false; }
    if (isThisUpdateSeen()) return false;
    if (typeof userBusy === 'function' && userBusy()) return false;
    if (document.hidden) return false;
    const info = versionInfo;
    const rel = info && Array.isArray(info.releases) ? info.releases.filter(function (r) { return r.version === APP_VERSION; })[0] : null;
    if (!rel || !Array.isArray(rel.entries) || !rel.entries.length) return false;
    thisUpdateShowing = true;
    markThisUpdateSeen();          // write before showing: closing/refreshing never repeats it
    setChangelogMode('thisUpdate');
    renderChangelog('thisUpdate');
    if (changelogDialog && !changelogDialog.open) changelogDialog.showModal();
    syncModalClass();
    window.requestAnimationFrame(function () {
      const okBtn = $('#thisUpdateOkBtn');
      if (okBtn) okBtn.focus(); else if (changelogBody) changelogBody.focus();
    });
    return true;
  }

  // 「知道了」 closes the 本次更新 dialog; 「查看全部版本」 switches to the full history.
  if (typeof document !== 'undefined') {
    document.addEventListener('click', function (event) {
      const t = event.target && event.target.closest ? event.target.closest('#thisUpdateOkBtn, #thisUpdateAllBtn') : null;
      if (!t) return;
      if (t.id === 'thisUpdateAllBtn') {
        setChangelogMode('history');
        renderChangelog('history');
        if (changelogDialog && changelogDialog.open) {
          const closeBtn = $('#closeChangelogBtn');
          if (closeBtn) closeBtn.focus();
        } else if (changelogDialog) {
          changelogDialog.showModal();
          syncModalClass();
        }
      } else if (changelogDialog && changelogDialog.open) {
        changelogDialog.close();
      }
    });
  }

  if (versionBtn) versionBtn.addEventListener('click', openChangelog);
  if (closeChangelogBtn) closeChangelogBtn.addEventListener('click', function () { if (changelogDialog.open) changelogDialog.close(); });
  if (changelogDialog) {
    changelogDialog.addEventListener('click', function (event) { if (event.target === changelogDialog) changelogDialog.close(); });
    changelogDialog.addEventListener('close', function () { syncModalClass(); });
  }
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) { checkPublishedVersion(); maybeShowThisUpdate(); }
  });
  loadVersionInfo().then(function () {
    checkPublishedVersion();
    // defer one tick so init()/renderAll() have settled and the dialog does not fight first paint
    window.setTimeout(maybeShowThisUpdate, 0);
  });
  window.__examScheduleCheckVersion = checkPublishedVersion;
  window.__examScheduleShowThisUpdate = maybeShowThisUpdate;  // test hook (and retry after busy)
