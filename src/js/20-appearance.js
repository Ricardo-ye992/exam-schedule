  /* ---------------- Appearance ---------------- */
  const THEME_KEY = 'final-exam-schedule-theme';
  const THEME_ORDER = ['system', 'light', 'dark'];
  const THEME_COPY = {
    system: { label: '系统', next: 'light', text: '外观：跟随系统，点击切换为浅色' },
    light:  { label: '浅色', next: 'dark',  text: '外观：浅色，点击切换为深色' },
    dark:   { label: '深色', next: 'system', text: '外观：深色，点击切换为跟随系统' }
  };
  const themeToggle = $('#themeToggle');
  const themeLabel = $('.theme-label', themeToggle);
  const themeColorMeta = $('#themeColorMeta');
  const darkMedia = window.matchMedia('(prefers-color-scheme: dark)');
  let themePref = document.documentElement.dataset.themePref || 'system';
  if (!THEME_ORDER.includes(themePref)) themePref = 'system';

  function applyThemePref(pref) {
    themePref = pref;
    const dark = pref === 'dark' || (pref === 'system' && darkMedia.matches);
    document.documentElement.dataset.themePref = pref;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    if (themeColorMeta) themeColorMeta.setAttribute('content', dark ? '#000000' : '#f2f2f7');
    const copy = THEME_COPY[pref];
    themeLabel.textContent = copy.label;
    themeToggle.setAttribute('aria-label', copy.text);
    themeToggle.title = copy.text;
  }

  themeToggle.addEventListener('click', function () {
    const next = THEME_COPY[themePref].next;
    applyThemePref(next);
    try { window.localStorage.setItem(THEME_KEY, next); } catch (err) { /* storage unavailable */ }
  });

  if (typeof darkMedia.addEventListener === 'function') {
    darkMedia.addEventListener('change', function () {
      if (themePref === 'system') applyThemePref('system');
    });
  }
  applyThemePref(themePref);

