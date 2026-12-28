  /* ---------------- Toast ---------------- */
  const toastEl = $('#toast');
  const toastTextEl = $('#toastText');
  const toastActionEl = $('#toastAction');
  let toastActionHandler = null;

  function hideToast() {
    toastEl.classList.remove('is-visible');
    toastActionEl.hidden = true;
    toastActionEl.textContent = '';
    toastActionHandler = null;
  }

  function showToast(message, options) {
    const opts = options || {};
    const hasAction = !!opts.actionLabel && typeof opts.onAction === 'function';
    toastTextEl.textContent = message;
    toastActionEl.hidden = !hasAction;
    toastActionEl.textContent = hasAction ? opts.actionLabel : '';
    toastActionHandler = hasAction ? opts.onAction : null;
    toastEl.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(hideToast, opts.duration || (hasAction ? 5000 : 3600));
  }

  toastActionEl.addEventListener('click', function () {
    const handler = toastActionHandler;
    hideToast();
    if (handler) handler();
  });

