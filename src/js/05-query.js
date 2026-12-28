  /* ---------------- Query matching ---------------- */
  function tokenize(query) {
    return String(query).toLowerCase().split(/\s+/).filter(Boolean);
  }

  function examMatches(exam, tokens) {
    if (!tokens.length) return true;
    const haystack = (exam.course + ' ' + exam.type + ' ' + exam.location + ' ' + (exam.notes || '')).toLowerCase();
    return tokens.every(function (token) { return haystack.indexOf(token) !== -1; });
  }

  // Wraps every occurrence of the active search tokens in <mark>. Splits the RAW text and
  // escapes each piece, so a token can never cut through an HTML entity ("amp" in &amp;).
  function highlightText(rawText) {
    const text = String(rawText == null ? '' : rawText);
    const tokens = tokenize(state.query);
    if (!tokens.length || !text) return esc(text);
    const re = new RegExp('(' + tokens.map(function (t) { return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')', 'gi');
    return text.split(re).map(function (part, i) {
      return i % 2 === 1 ? '<mark class="search-mark">' + esc(part) + '</mark>' : esc(part);
    }).join('');
  }

  function getVisibleExams() {
    const tokens = tokenize(state.query);
    return state.exams.filter(function (exam) {
      if (state.activeTerm !== '全部' && (exam.term || '') !== state.activeTerm) return false;
      if (state.activeType !== '全部' && exam.type !== state.activeType) return false;
      if (state.activeStatus !== '全部') {
        const isDone = exam.status === 'completed';
        if (state.activeStatus === '已完成' && !isDone) return false;
        if (state.activeStatus === '未完成' && isDone) return false;
      }
      return examMatches(exam, tokens);
    });
  }

  function isFiltering() {
    return state.query.trim() !== '' || state.activeType !== '全部' || state.activeStatus !== '全部' || state.activeTerm !== '全部';
  }

