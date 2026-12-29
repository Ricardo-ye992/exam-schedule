
  /* ---------------- Calendar subscription feed (L3) ---------------- */
  // The app is single-file with no backend, so "subscribe by URL" only works when the owner
  // publishes a static .ics from this repository (feed/exams.json → feed/timetable.ics, built by
  // scripts/make-feed.mjs and deployed to Pages by .github/workflows/feed.yml). It is OFF by
  // default; the dialog explains how to turn it on and warns that the URL is public.
  const feedBtn = $('#feedBtn');
  const feedDialog = $('#feedDialog');
  const feedLead = $('#feedLead');
  const feedBody = $('#feedBody');
  const feedUrl = $('#feedUrl');
  const feedWarning = $('#feedWarning');
  const copyFeedBtn = $('#copyFeedBtn');
  const closeFeedBtn = $('#closeFeedBtn');

  function feedBaseUrl() {
    // Page URL without the file name: https://user.github.io/repo/ → …/feed/timetable.ics
    const page = location.href.split(/[?#]/)[0];
    const dir = page.slice(0, page.lastIndexOf('/') + 1);
    return dir + 'feed/timetable.ics';
  }

  function feedUrlAvailable() {
    return location.protocol === 'http:' || location.protocol === 'https:';
  }

  function renderFeedDialog() {
    const base = feedUrlAvailable() ? feedBaseUrl() : '（请用 https 打开本页后再使用订阅）';
    feedUrl.textContent = base;
    feedLead.textContent = '在手机或电脑日历里订阅这个地址，日历会自动刷新你在本仓库发布的考试安排；考试改期或新增后无需重新导入。';
    feedWarning.textContent = '注意：订阅地址是公开的，任何拿到链接的人都能读取其中的考试信息。该功能默认关闭；只有在项目里开启订阅模板并重新发布后，这个地址才会包含你的考试。请只填写可以公开的内容。';
  }

  function openFeedDialog() {
    renderFeedDialog();
    if (!feedDialog.open) feedDialog.showModal();
    syncModalClass();
    window.requestAnimationFrame(function () { if (feedBody) feedBody.focus(); });
  }

  if (feedBtn) feedBtn.addEventListener('click', openFeedDialog);
  if (closeFeedBtn) closeFeedBtn.addEventListener('click', function () { if (feedDialog.open) feedDialog.close(); });
  if (feedDialog) {
    feedDialog.addEventListener('click', function (event) { if (event.target === feedDialog) feedDialog.close(); });
    feedDialog.addEventListener('close', function () { syncModalClass(); });
  }
  if (copyFeedBtn) {
    copyFeedBtn.addEventListener('click', function () {
      const text = feedUrl.textContent || '';
      const done = function () { showToast('订阅链接已复制'); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () { showToast('复制失败，请手动选中链接复制'); });
      } else {
        showToast('当前环境不支持一键复制，请手动选中链接复制');
      }
    });
  }
