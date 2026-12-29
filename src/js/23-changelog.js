
  /* ---------------- Version info & 更新日志 (V5) ---------------- */
  // version.json is written by scripts/make-version.mjs and served next to index.html on
  // http(s). It carries the latest few releases (version, date, notes) so the footer version
  // can open an in-app 更新日志 dialog and tell the user when a newer build is published.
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

  // 「版本历史记录」dialog — one section per release: version number on the left, relative
  // time on the right (「2 周前」 style), then entries in the form
  //   新增／改进／修正：功能／界面 - 描述
  // grouped in that order (新增 → 改进 → 修正). The wording comes from docs/announcements.json
  // (→ version.json releases[].entries), written for users — never the developer CHANGELOG.
  const ENTRY_GROUPS = ['新增', '改进', '修正'];
  // 2–4 sentence-equivalent clauses are fine in one entry; keep the list compact on small screens.

  function relativeTime(dateStr) {
    if (!dateStr) return '';
    const then = parseLocal(dateStr + 'T00:00').getTime();
    if (!isFinite(then)) return '';
    const days = Math.floor((Date.now() - then) / 86400000);
    if (days <= 0) return '今天';
    if (days === 1) return '昨天';
    if (days < 7) return days + ' 天前';
    if (days < 30) return Math.floor(days / 7) + ' 周前';
    if (days < 365) return Math.floor(days / 30) + ' 个月前';
    return Math.floor(days / 365) + ' 年前';
  }

  function entryTone(entry) {
    // '新增：功能 - …' → { group: '新增', scope: '功能', text: '…' }
    const m = String(entry || '').match(/^\s*(新增|改进|修正)\s*[：:]\s*(功能|界面)\s*[-–—]\s*(.+)$/);
    if (!m) return null;
    return { group: m[1], scope: m[2], text: m[3].trim() };
  }

  function renderChangelog() {
    if (!changelogBody) return;
    const info = versionInfo;
    const releases = info && Array.isArray(info.releases) && info.releases.length ? info.releases : null;
    if (!releases) {
      changelogBody.innerHTML = '<p class="changelog-empty">没有可显示的更新记录。</p>';
      return;
    }
    const html = releases.map(function (r) {
      const isCurrent = r.version === APP_VERSION;
      const badge = isCurrent ? '<span class="changelog-badge">当前版本</span>' : '';
      const raw = Array.isArray(r.entries) ? r.entries : [];
      const parsed = raw.map(entryTone).filter(Boolean);
      const groups = ENTRY_GROUPS.map(function (g) {
        const items = parsed.filter(function (p) { return p.group === g; });
        if (!items.length) return '';
        // Flat entries like the reference: 新增 entries first, then 改进, then 修正; each line
        // carries its own prefix (「新增：功能 - 」) and a group starts with a little more air.
        return '<div class="cl-group">' +
          items.map(function (it) {
            return '<p class="cl-entry"><span class="cl-entry-head">' + esc(it.group) + '：' + esc(it.scope) + ' - </span>' + esc(it.text) + '</p>';
          }).join('') +
        '</div>';
      }).join('');
      const body = groups || '<p class="changelog-empty">这一版没有单独写更新说明。</p>';
      return '<section class="changelog-release">' +
        '<h3 class="cl-head"><span class="cl-ver">' + esc(r.version) + '</span>' + badge +
        '<span class="cl-time">' + esc(relativeTime(r.date)) + '</span></h3>' +
        body +
      '</section>';
    }).join('');
    changelogBody.innerHTML = html +
      '<p class="changelog-more">想看逐条的技术改动记录，可前往仓库的 CHANGELOG.md。</p>';
  }

  function openChangelog() {
    renderChangelog();
    if (!changelogDialog.open) changelogDialog.showModal();
    syncModalClass();
    window.requestAnimationFrame(function () { if (changelogBody) changelogBody.focus(); });
    // Refresh in the background for the next open (and to clear the update dot if caught up).
    loadVersionInfo().then(function (info) {
      if (info) { renderChangelog(); checkPublishedVersion(); }
    });
  }

  if (versionBtn) versionBtn.addEventListener('click', openChangelog);
  if (closeChangelogBtn) closeChangelogBtn.addEventListener('click', function () { if (changelogDialog.open) changelogDialog.close(); });
  if (changelogDialog) {
    changelogDialog.addEventListener('click', function (event) { if (event.target === changelogDialog) changelogDialog.close(); });
    changelogDialog.addEventListener('close', function () { syncModalClass(); });
  }
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) checkPublishedVersion();
  });
  loadVersionInfo().then(function () { checkPublishedVersion(); });
  window.__examScheduleCheckVersion = checkPublishedVersion;
