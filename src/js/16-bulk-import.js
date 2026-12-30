  /* ---------------- Bulk import (CSV / text / ICS) & OCR queue ---------------- */
  const openBulkBtn = $('#openBulkBtn');
  const bulkDialog = $('#bulkDialog');
  const bulkTitle = $('#bulkTitle');
  const bulkIntro = $('#bulkIntro');
  const bulkText = $('#bulkText');
  const bulkFileRow = $('#bulkFileRow');
  const bulkFileBtn = $('#bulkFileBtn');
  const bulkFileInput = $('#bulkFileInput');
  const bulkSummary = $('#bulkSummary');
  const bulkList = $('#bulkList');
  const bulkImportBtn = $('#bulkImportBtn');
  const cancelBulkBtn = $('#cancelBulkBtn');
  const bulkState = { mode: 'paste', items: [], duplicates: 0, invalid: [] };

  function makeExamCandidate(src) {
    const s = src || {};
    const courseRaw = String(s.course || '').replace(/\s+/g, ' ').trim();
    const dateText = String(s.dateTime || s.date || '').trim();
    const dateInfo = extractDateInfo(dateText);
    let timeInfo = extractTimesInfo(dateText);
    if (s.start) {
      const st = extractTimesInfo(s.start);
      if (st.start) timeInfo = { all: st.all, start: st.start, end: st.end || '', match: st.match };
    }
    if (s.end) {
      const en = extractTimesInfo(s.end);
      if (en.start) timeInfo.end = en.start;
    }
    let loc = String(s.location || '').trim().replace(/^(?:考试地点|地点|考场|教室)\s*[:：]\s*/, '');
    if (!loc) {
      const li = extractLocationInfo(dateText);
      if (li) loc = li.location;
    }
    loc = loc.replace(/(?:开卷|闭卷|汇报|考试类型|考试时间|学期|备注).*$/, '').trim();
    if (!courseRaw) return { error: '缺少课程名称' };
    if (!dateInfo) return { error: '缺少或无法识别考试日期' };
    if (!timeInfo.start) return { error: '缺少或无法识别开始时间' };
    if (!loc) return { error: '缺少考试地点' };
    let end = timeInfo.end || '';
    if (end && end <= timeInfo.start) return { error: '结束时间需晚于开始时间' };
    const typeInfo = extractTypeInfo(s.type || '');
    const termInfo = extractTermInfo(s.term || '');
    const term = termInfo ? termInfo.term : termForDate(parseLocal(dateInfo.date + 'T00:00'));
    return {
      exam: {
        id: makeId(),
        course: courseRaw.slice(0, 40),
        datetime: dateInfo.date + 'T' + timeInfo.start,
        endTime: end,
        location: loc.slice(0, 50),
        type: typeInfo ? typeInfo.type : '闭卷',
        status: 'pending',
        manual: false,
        locked: false,
        term: term.slice(0, 24),
        notes: String(s.notes || '').replace(/\s+/g, ' ').trim().slice(0, 100)
      }
    };
  }

  function splitCsvLine(line, delim) {
    const out = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"') {
          if (line[i + 1] === '"') { cur += '"'; i += 1; }
          else quoted = false;
        } else cur += ch;
      } else if (ch === '"') {
        quoted = true;
      } else if (ch === delim) {
        out.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out.map(function (cell) { return cell.trim(); });
  }
  function detectDelimiter(lines) {
    const sample = lines.slice(0, 3).join('\n');
    if (sample.indexOf('\t') !== -1) return '\t';
    if (lines.some(function (l) { return (l.match(/,/g) || []).length >= 2; })) return ',';
    if (lines.some(function (l) { return (l.match(/，/g) || []).length >= 2; })) return '，';
    if (lines.some(function (l) { return (l.match(/;/g) || []).length >= 2; })) return ';';
    return null;
  }
  function detectHeaderMap(cells) {
    const map = {};
    let hits = 0;
    const patterns = [
      ['start', /开始时间|开始/],
      ['end', /结束时间|结束/],
      ['date', /考试日期|日期/],
      ['dateTime', /考试时间|时间/],
      ['location', /考试地点|地点|考场|教室|地址/],
      ['type', /考试类型|类型|考核方式|考试形式|形式/],
      ['term', /学期/],
      ['notes', /备注|说明|要求/],
      ['course', /课程名称|考试课程|考试科目|课程|科目|名称/]
    ];
    cells.forEach(function (cell, idx) {
      const label = String(cell || '').replace(/\s+/g, '');
      if (!label) return;
      for (let i = 0; i < patterns.length; i++) {
        if (patterns[i][1].test(label) && !(patterns[i][0] in map)) {
          map[patterns[i][0]] = idx;
          hits += 1;
          return;
        }
      }
    });
    return hits >= 2 ? map : null;
  }
  function candidateFromCells(cells) {
    const src = { course: '', date: '', start: '', end: '', location: '', type: '', term: '', notes: '' };
    const extras = [];
    const timeCellRe = /^\s*([01]?\d|2[0-3])\s*[:：]\s*[0-5]\d(\s*[-–—~～至到]\s*([01]?\d|2[0-3])\s*[:：]\s*[0-5]\d)?\s*$/;
    cells.forEach(function (cell) {
      const v = String(cell == null ? '' : cell).trim();
      if (!v) return;
      if (!src.date && extractDateInfo(v)) { src.date = v; return; }
      if (timeCellRe.test(v)) {
        const ti = extractTimesInfo(v);
        if (!src.start) {
          src.start = ti.start;
          if (ti.end) src.end = ti.end;
        } else if (!src.end && ti.start) {
          src.end = ti.start;
        }
        return;
      }
      if (!src.type && /^(?:半开卷|开卷|闭卷|汇报|答辩|展示)$/.test(v)) { src.type = v; return; }
      if (!src.term && /^20\d{2}\s*[-–—~～至]\s*20\d{2}/.test(v)) { src.term = v; return; }
      if (!src.location && v.length <= 30 && /(?:楼|馆|厅|室|考场|教室|教学楼|实验楼|校区)/.test(v)) {
        src.location = v;
        return;
      }
      extras.push(v);
    });
    if (!src.course && extras.length) src.course = extras.shift();
    if (extras.length) src.notes = extras.join('；');
    return makeExamCandidate(src);
  }
  function icsUnescapeText(value) {
    return String(value || '')
      .replace(/\\n/gi, '\n')
      .replace(/\\,/g, ',')
      .replace(/\\;/g, ';')
      .replace(/\\\\/g, '\\');
  }
  function parseIcsDateTime(value) {
    const m = String(value || '').trim().match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
    if (!m) return null;
    if (m[7]) {
      const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)));
      return { date: dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate()), time: pad2(dt.getHours()) + ':' + pad2(dt.getMinutes()) };
    }
    return { date: m[1] + '-' + m[2] + '-' + m[3], time: m[4] + ':' + m[5] };
  }
  // Unfold RFC 5545 continuation lines (CRLF + one WSP) and split into lines.
  function unfoldIcsText(text) {
    return String(text || '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  }

  // Collect the lines of every BEGIN:VEVENT … END:VEVENT block (outer blocks only).
  function collectVevents(lines) {
    const rawEvents = [];
    let cur = null;
    lines.forEach(function (line) {
      if (/^BEGIN:VEVENT/i.test(line)) { cur = []; return; }
      if (/^END:VEVENT/i.test(line)) { if (cur) rawEvents.push(cur); cur = null; return; }
      if (cur) cur.push(line);
    });
    return rawEvents;
  }

  // Turn one VEVENT block into an exam candidate. VALARM lines are skipped (their DESCRIPTION is
  // "1 小时后考试：…" and must never override the event fields).
  function icsBlockToExam(block) {
    let summary = '';
    let location = '';
    let description = '';
    let dtstart = '';
    let dtend = '';
    let inAlarm = false;
    block.forEach(function (line) {
      if (/^BEGIN:VALARM/i.test(line)) { inAlarm = true; return; }
      if (/^END:VALARM/i.test(line)) { inAlarm = false; return; }
      if (inAlarm) return;
      const c = line.indexOf(':');
      if (c === -1) return;
      const left = line.slice(0, c);
      const value = line.slice(c + 1);
      const key = left.split(';')[0].toUpperCase();
      if (key === 'SUMMARY') summary = icsUnescapeText(value);
      else if (key === 'LOCATION') location = icsUnescapeText(value);
      else if (key === 'DESCRIPTION') description = icsUnescapeText(value);
      else if (key === 'DTSTART') dtstart = value;
      else if (key === 'DTEND') dtend = value;
    });
    let type = '';
    const tm = summary.match(/^\s*[【\[]\s*(半开卷|开卷|闭卷|汇报)\s*[】\]]/);
    if (tm) { type = tm[1]; summary = summary.slice(tm[0].length).trim(); }
    if (!type) {
      const dm = description.match(/考试类型\s*[:：]\s*(半开卷|开卷|闭卷|汇报)/);
      if (dm) type = dm[1];
    }
    if (!type) {
      const ti = extractTypeInfo(summary);
      if (ti) type = ti.type;
    }
    const course = summary.replace(/^(?:考试|课程)\s*[:：]\s*/, '').trim();
    if (!location) {
      const lm = description.match(/考试地点\s*[:：]\s*([^\n]+)/);
      if (lm) location = lm[1].trim();
    }
    let term = '';
    const termMatch = description.match(/学期\s*[:：]\s*([^\n]+)/);
    if (termMatch) term = termMatch[1].trim();
    let notes = '';
    const noteMatch = description.match(/备注\s*[:：]\s*([^\n]+)/);
    if (noteMatch) notes = noteMatch[1].trim();
    else if (description && !/考试地点\s*[:：]|考试时间\s*[:：]|考试类型\s*[:：]/.test(description)) {
      notes = description.replace(/\s+/g, ' ').trim().slice(0, 100);
    }
    const startD = parseIcsDateTime(dtstart);
    const endD = dtend ? parseIcsDateTime(dtend) : null;
    const endTime = endD && startD && endD.date === startD.date ? endD.time : '';
    const cand = makeExamCandidate({
      course: course,
      date: startD ? startD.date : '',
      start: startD ? startD.time : '',
      end: endTime,
      location: location,
      type: type || '闭卷',
      term: term,
      notes: notes
    });
    return { course: course, cand: cand };
  }

  function parseIcsText(text) {
    const rawEvents = collectVevents(unfoldIcsText(text));
    const items = [];
    const invalid = [];
    rawEvents.forEach(function (block, idx) {
      const r = icsBlockToExam(block);
      if (r.cand.error) invalid.push({ label: 'VEVENT ' + (idx + 1) + (r.course ? '《' + r.course + '》' : ''), reason: r.cand.error });
      else items.push(r.cand.exam);
    });
    return { items: items, invalid: invalid };
  }
  function parseBulkText(text) {
    const raw = String(text || '').trim();
    const empty = { items: [], invalid: [] };
    if (!raw) return empty;
    if (/BEGIN:VCALENDAR/i.test(raw) && /BEGIN:VEVENT/i.test(raw)) return parseIcsText(raw);
    const rawLines = raw.split(/\r?\n/);
    const rows = [];
    rawLines.forEach(function (line, idx) {
      const trimmed = line.replace(/\u00a0/g, ' ').trim();
      if (trimmed) rows.push({ text: trimmed, no: idx + 1 });
    });
    if (!rows.length) return empty;
    const delim = detectDelimiter(rows.map(function (r) { return r.text; }));
    let headerMap = null;
    let startIdx = 0;
    if (delim) {
      const map = detectHeaderMap(splitCsvLine(rows[0].text, delim));
      if (map) { headerMap = map; startIdx = 1; }
    }
    const items = [];
    const invalid = [];
    for (let i = startIdx; i < rows.length; i++) {
      const row = rows[i];
      let cand;
      if (headerMap) {
        const cells = splitCsvLine(row.text, delim);
        const src = {};
        Object.keys(headerMap).forEach(function (field) {
          if (headerMap[field] < cells.length) src[field] = cells[headerMap[field]];
        });
        cand = makeExamCandidate(src);
      } else if (delim) {
        cand = candidateFromCells(splitCsvLine(row.text, delim));
      } else {
        cand = makeExamCandidate(flexibleParts(row.text));
      }
      if (cand.error) invalid.push({ label: '第 ' + row.no + ' 行', reason: cand.error });
      else items.push(cand.exam);
    }
    return { items: items, invalid: invalid };
  }

  function prepareBulkItems(parsedItems, parsedInvalid) {
    const existing = {};
    state.exams.forEach(function (e) { existing[examSignature(e) + '|' + (e.term || '')] = true; });
    const items = [];
    let duplicates = 0;
    parsedItems.forEach(function (exam) {
      const sig = examSignature(exam) + '|' + (exam.term || '');
      const isDup = !!existing[sig];
      if (isDup) duplicates += 1; else existing[sig] = true;
      items.push({ exam: exam, duplicate: isDup, checked: !isDup });
    });
    return { items: items, duplicates: duplicates, invalid: parsedInvalid || [] };
  }
  function refreshBulkFromText() {
    const parsed = parseBulkText(bulkText.value);
    const prepared = prepareBulkItems(parsed.items, parsed.invalid);
    bulkState.items = prepared.items;
    bulkState.duplicates = prepared.duplicates;
    bulkState.invalid = prepared.invalid;
  }
  function renderBulkPreview() {
    const itemsHtml = bulkState.items.map(function (item, index) {
      const e = item.exam;
      const meta = formatFullTime(e) + ' · ' + e.location + ' · ' + e.type + ' · ' + e.term + (e.notes ? ' · ' + e.notes : '');
      return '<li class="bulk-item' + (item.duplicate ? ' is-duplicate' : '') + '">' +
        '<input type="checkbox" data-bulk-index="' + index + '"' + (item.checked ? ' checked' : '') + (item.duplicate ? ' disabled' : '') + ' aria-label="选择《' + esc(e.course) + '》">' +
        '<div class="bulk-item-body">' +
          '<p class="bulk-item-title">' + (item.duplicate ? '<span class="bulk-badge">重复，跳过</span>' : '') + esc(e.course) + '</p>' +
          '<p class="bulk-item-meta">' + esc(meta) + '</p>' +
        '</div></li>';
    }).join('');
    const invalidHtml = bulkState.invalid.map(function (bad) {
      return '<li class="bulk-item is-invalid"><div class="bulk-item-body">' +
        '<p class="bulk-item-title"><span class="bulk-badge bulk-badge--warn">无法导入</span>' + esc(bad.label) + '</p>' +
        '<p class="bulk-item-meta">' + esc(bad.reason) + '</p>' +
      '</div></li>';
    }).join('');
    bulkList.innerHTML = itemsHtml + invalidHtml;
    updateBulkControls();
  }
  function updateBulkControls() {
    const selectable = bulkState.items.filter(function (i) { return !i.duplicate; });
    const checked = selectable.filter(function (i) { return i.checked; }).length;
    const total = bulkState.items.length;
    const parts = [];
    if (total) parts.push((bulkState.mode === 'ocr' ? '识别到 ' : '解析到 ') + total + ' 场考试');
    if (bulkState.duplicates) parts.push(bulkState.duplicates + ' 场重复');
    if (bulkState.invalid.length) parts.push(bulkState.invalid.length + ' 条无法导入');
    if (!total && !bulkState.invalid.length) parts.push(bulkState.mode === 'ocr' ? '未识别到可导入的考试' : '粘贴文本或选择文件后在这里预览');
    else parts.push('已选 ' + checked + ' 场');
    bulkSummary.textContent = parts.join(' · ');
    bulkImportBtn.disabled = checked === 0;
    bulkImportBtn.textContent = checked > 0 ? '导入 ' + checked + ' 项' : '导入';
  }
  function openBulkDialog(mode, ocrList) {
    bulkState.mode = mode === 'ocr' ? 'ocr' : 'paste';
    if (bulkState.mode === 'ocr') {
      bulkTitle.textContent = '确认识别结果';
      bulkIntro.hidden = false;
      bulkIntro.textContent = '已从图片识别出多场考试。勾选要加入时间表的条目，确认后一次导入；与现有考试完全相同的条目会自动跳过。';
      bulkText.hidden = true;
      bulkFileRow.hidden = true;
      const conv = [];
      const inv = [];
      (ocrList || []).forEach(function (item, idx) {
        const cand = makeExamCandidate({ course: item.course, date: item.date, start: item.start, end: item.end, location: item.location, type: item.type, term: item.term, notes: item.notes || '' });
        if (cand.error) inv.push({ label: '识别结果 ' + (idx + 1) + (item.course ? '《' + item.course + '》' : ''), reason: cand.error });
        else conv.push(cand.exam);
      });
      const prepared = prepareBulkItems(conv, inv);
      bulkState.items = prepared.items;
      bulkState.duplicates = prepared.duplicates;
      bulkState.invalid = prepared.invalid;
    } else {
      bulkTitle.textContent = '批量导入';
      bulkIntro.hidden = false;
      bulkIntro.textContent = '粘贴 CSV / 表格文本（每行一场考试），或读取 .csv / .txt / .ics 文件。列顺序不限，支持：课程、日期、开始时间、结束时间、地点、类型、学期、备注。';
      bulkText.hidden = false;
      bulkFileRow.hidden = false;
      bulkFileInput.value = '';
      refreshBulkFromText();
    }
    renderBulkPreview();
    if (!bulkDialog.open) bulkDialog.showModal();
    syncModalClass();
    if (bulkState.mode === 'ocr') {
      const first = bulkList.querySelector('input[type="checkbox"]:not([disabled])');
      if (first) first.focus(); else cancelBulkBtn.focus();
    } else {
      bulkText.focus();
    }
  }
  function importBulkSelected() {
    const chosen = bulkState.items.filter(function (i) { return i.checked && !i.duplicate; });
    if (!chosen.length) return;
    chosen.forEach(function (item) {
      state.exams.push(Object.assign({}, item.exam, { id: makeId() }));
    });
    persistExams();
    const wasOcr = bulkState.mode === 'ocr';
    const dupCount = bulkState.duplicates;
    if (bulkDialog.open) bulkDialog.close();
    if (wasOcr) { resetOcrUi(); closeAddDialog(true); }
    resetFiltersForReveal();
    renderAll();
    showToast('已批量导入 ' + chosen.length + ' 场考试' + (dupCount ? '，跳过 ' + dupCount + ' 场重复' : ''));
  }
  // 批量导入 now lives inside the add sheet: the add sheet closes first (force = skip the draft
  // guard, the user picked another way in), then the bulk sheet opens on top of the list.
  openBulkBtn.addEventListener('click', function () {
    if (!ensureWritable()) return;
    if (examDialog.open) closeAddDialog(true);
    openBulkDialog('paste');
  });
  cancelBulkBtn.addEventListener('click', function () { if (bulkDialog.open) bulkDialog.close(); });
  bulkDialog.addEventListener('click', function (event) {
    if (event.target === bulkDialog) bulkDialog.close();
  });
  bulkDialog.addEventListener('close', function () { syncModalClass(); });
  bulkImportBtn.addEventListener('click', importBulkSelected);
  bulkText.addEventListener('input', function () {
    if (bulkState.mode !== 'paste') return;
    refreshBulkFromText();
    renderBulkPreview();
  });
  bulkList.addEventListener('change', function (event) {
    const cb = event.target.closest('input[data-bulk-index]');
    if (!cb) return;
    const idx = Number(cb.dataset.bulkIndex);
    if (bulkState.items[idx]) bulkState.items[idx].checked = cb.checked;
    updateBulkControls();
  });
  bulkFileBtn.addEventListener('click', function () { bulkFileInput.click(); });
  bulkFileInput.addEventListener('change', function () {
    const file = bulkFileInput.files && bulkFileInput.files[0];
    bulkFileInput.value = '';
    if (!file) return;
    readTextFile(file, {
      maxBytes: 2 * 1024 * 1024,
      tooBigMessage: '文件太大（超过 2 MB），未读取',
      errorMessage: '无法读取文件',
      onText: function (text) {
        bulkText.value = text;
        refreshBulkFromText();
        renderBulkPreview();
      }
    });
  });

