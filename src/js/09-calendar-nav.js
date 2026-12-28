  /* ---------------- Calendar navigation ---------------- */
  $('#calPrev').addEventListener('click', function () {
    state.calMonth -= 1;
    if (state.calMonth < 0) { state.calMonth = 11; state.calYear -= 1; }
    renderCalendar();
  });
  $('#calNext').addEventListener('click', function () {
    state.calMonth += 1;
    if (state.calMonth > 11) { state.calMonth = 0; state.calYear += 1; }
    renderCalendar();
  });

  calGridEl.addEventListener('click', function (event) {
    const btn = event.target.closest('button[data-cal-date]');
    if (!btn) return;
    scrollToDate(btn.dataset.calDate, true);
  });


  function scrollToDate(key, moveFocus) {
    let group = listEl.querySelector('.day-group[data-date="' + key + '"]');
    if (!group) {
      resetFilters();
      group = listEl.querySelector('.day-group[data-date="' + key + '"]');
    }
    if (!group) return;
    group.classList.add('is-flash');
    window.setTimeout(function () { group.classList.remove('is-flash'); }, 1800);
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    group.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    if (moveFocus) {
      const heading = group.querySelector('.day-label');
      if (heading) heading.focus({ preventScroll: true });
    }
  }

