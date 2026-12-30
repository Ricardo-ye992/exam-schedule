  /* ---------------- OCR import (on-demand local engine) ---------------- */
  const OCR_VERSION = '7.0.0';
  const OCR_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@' + OCR_VERSION + '/dist/tesseract.min.js';
  // Subresource Integrity for the pinned main script (sha384 of tesseract.js@7.0.0/dist/tesseract.min.js).
  // Worker / wasm / traineddata are fetched by Tesseract itself, so the pin + this hash are the guard.
  const OCR_CDN_SRI = 'sha384-2BQ3U3OdKOb0Uczxqr41I9UvZkzr4V9Hv8uSzMMZAlmhsFClvdZX5wi5fDCzG+tM';
  const OCR_WORKER_PATH = 'https://cdn.jsdelivr.net/npm/tesseract.js@' + OCR_VERSION + '/dist/worker.min.js';
  const OCR_CORE_PATH = 'https://cdn.jsdelivr.net/npm/tesseract.js-core@' + OCR_VERSION;
  const OCR_LANG_PATH = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/chi_sim/4.0.0_best_int';
  const OCR_MAX_BYTES = 10 * 1024 * 1024;
  const ocrTrigger = $('#ocrTrigger');
  const ocrFile = $('#ocrFile');
  const ocrPreview = $('#ocrPreview');
  const ocrImage = $('#ocrImage');
  const ocrStatus = $('#ocrStatus');
  const ocrCancel = $('#ocrCancel');
  const ocrReset = $('#ocrReset');
  const ocrProgress = $('#ocrProgress');
  const ocrProgressFill = $('#ocrProgressFill');
  const ocrResult = $('#ocrResult');
  const ocrState = { busy: false, worker: null, cancelled: false, objectUrl: null, scriptPromise: null };

  function setOcrStatus(text, tone) {
    ocrStatus.textContent = text;
    ocrStatus.classList.toggle('is-error', tone === 'error');
    ocrStatus.classList.toggle('is-done', tone === 'done');
  }
  function setOcrProgress(pct) {
    ocrProgress.hidden = pct === null;
    ocrProgressFill.style.width = (pct === null ? 0 : Math.max(0, Math.min(100, Math.round(pct)))) + '%';
  }
  function clearInferred() {
    ['group-course', 'group-type', 'group-date', 'group-start', 'group-end', 'group-location', 'group-term'].forEach(function (id) {
      const g = document.getElementById(id);
      if (g) g.classList.remove('is-inferred');
    });
  }
  function markInferred(keys) {
    const map = { course: 'group-course', type: 'group-type', date: 'group-date', start: 'group-start', end: 'group-end', location: 'group-location', term: 'group-term' };
    Object.keys(map).forEach(function (k) {
      if (keys.includes(k)) {
        const g = document.getElementById(map[k]);
        if (g) g.classList.add('is-inferred');
      }
    });
  }
  function resetOcrUi() {
    ocrState.cancelled = true;
    if (ocrState.worker) {
      try { ocrState.worker.terminate(); } catch (err) { /* worker already ended */ }
      ocrState.worker = null;
    }
    ocrState.busy = false;
    if (ocrState.objectUrl) { URL.revokeObjectURL(ocrState.objectUrl); ocrState.objectUrl = null; }
    ocrFile.value = '';
    ocrImage.removeAttribute('src');
    ocrPreview.hidden = true;
    ocrResult.hidden = true;
    ocrResult.textContent = '';
    ocrCancel.hidden = true;
    ocrReset.hidden = true;
    setOcrStatus('', '');
    setOcrProgress(null);
    clearInferred();
  }
  function loadOcrScript() {
    if (window.Tesseract) return Promise.resolve();
    if (ocrState.scriptPromise) return ocrState.scriptPromise;
    ocrState.scriptPromise = new Promise(function (resolve, reject) {
      let settled = false;
      const finish = function (fn, value) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        fn(value);
      };
      const script = document.createElement('script');
      script.src = OCR_CDN;
      script.async = true;
      script.integrity = OCR_CDN_SRI;
      script.crossOrigin = 'anonymous';
      script.onload = function () { window.Tesseract ? finish(resolve) : finish(reject, new Error('engine')); };
      script.onerror = function () { ocrState.scriptPromise = null; finish(reject, new Error('network')); };
      // A stalled CDN would otherwise leave the spinner running forever.
      const timer = window.setTimeout(function () { ocrState.scriptPromise = null; finish(reject, new Error('timeout')); }, 20000);
      document.head.appendChild(script);
    });
    return ocrState.scriptPromise;
  }
  function loadOcrImage(file) {
    return new Promise(function (resolve, reject) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        if (ocrState.objectUrl) URL.revokeObjectURL(ocrState.objectUrl);
        ocrState.objectUrl = url;
        ocrImage.src = url;
        resolve(img);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }
  function ocrImageToCanvas(img) {
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (!w || !h) throw new Error('decode');
    const longest = Math.max(w, h);
    const factor = longest > 1800 ? 1800 / longest : (longest < 900 ? Math.min(2, 900 / longest) : 1);
    w = Math.round(w * factor);
    h = Math.round(h * factor);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.filter = 'grayscale(1) contrast(1.18)';
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  }
  function normalizeOcrText(text) {
    // Only collapse inline whitespace — newlines are field/record boundaries (multi-exam notices rely on them).
    return String(text || '').replace(/\r\n?/g, '\n')
      .replace(/[ \t\u00a0]+/g, ' ')
      .replace(/([\u3400-\u9fff]) (?=[\u3400-\u9fff])/g, '$1')
      .replace(/([\u3400-\u9fff]) (?=[：:（）()年月日时分、，,])/g, '$1')
      .replace(/([：:（）()]) (?=[\u3400-\u9fff])/g, '$1')
      .replace(/([\u3400-\u9fff]) (?=\d)/g, '$1')
      .replace(/(\d) (?=[\u3400-\u9fff])/g, '$1')
      .replace(/ *\n */g, '\n')
      .replace(/\n{2,}/g, '\n')
      .trim();
  }
  function validIsoDate(y, m, d) {
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }
  function extractDateInfo(text) {
    const s = String(text || '');
    const full = s.match(/(20\d{2})\s*[年./\-]\s*(\d{1,2})\s*[月./\-]\s*(\d{1,2})\s*日?/);
    if (full && validIsoDate(+full[1], +full[2], +full[3])) {
      return { date: full[1] + '-' + pad2(+full[2]) + '-' + pad2(+full[3]), inferred: false, match: full[0] };
    }
    const nm = s.match(/(?<!\d)(\d{1,2})\s*月\s*(\d{1,2})\s*日?/);
    if (nm) {
      let y = new Date().getFullYear();
      if (validIsoDate(y, +nm[1], +nm[2]) && new Date(y, +nm[1] - 1, +nm[2]).getTime() < Date.now() - 30 * 86400000) y += 1;
      if (validIsoDate(y, +nm[1], +nm[2])) {
        return { date: y + '-' + pad2(+nm[1]) + '-' + pad2(+nm[2]), inferred: true, match: nm[0] };
      }
    }
    return null;
  }
  function extractTimesInfo(text) {
    const s = String(text || '');
    const re = /([01]?\d|2[0-3])\s*[:：]\s*([0-5]\d)\s*(?:[-–—~～至到]\s*([01]?\d|2[0-3])\s*[:：]\s*([0-5]\d))?/g;
    const all = [];
    let m;
    while ((m = re.exec(s)) !== null) {
      all.push({
        start: pad2(+m[1]) + ':' + m[2],
        end: m[3] !== undefined ? pad2(+m[3]) + ':' + m[4] : '',
        match: m[0]
      });
    }
    return { all: all, start: all.length ? all[0].start : '', end: all.length && all[0].end ? all[0].end : '', match: all.length ? all[0].match : '' };
  }
  function extractTypeInfo(text) {
    const s = String(text || '');
    let m;
    if ((m = s.match(/半开卷/))) return { type: '开卷', inferred: true, match: m[0] };
    if ((m = s.match(/开卷/))) return { type: '开卷', inferred: false, match: m[0] };
    if ((m = s.match(/闭卷/))) return { type: '闭卷', inferred: false, match: m[0] };
    if ((m = s.match(/汇报|答辩|展示|报告/))) return { type: '汇报', inferred: false, match: m[0] };
    return null;
  }
  function extractTermInfo(text) {
    const s = String(text || '');
    const m = s.match(/(20\d{2})\s*[-–—~～至]\s*(20\d{2})\s*(秋|春|夏|寒假|暑假)?/);
    if (m) return { term: (m[1] + '-' + m[2] + (m[3] ? ' ' + m[3] : '')).trim(), match: m[0] };
    return null;
  }
  function extractLocationInfo(text) {
    const s = String(text || '');
    const roomRe = /[\u4e00-\u9fa5A-Za-z]{1,8}(?:楼|馆|厅|室|教学楼|实验楼)[\u4e00-\u9fa5A-Za-z]{0,3}\s*\d{2,4}(?:室)?/;
    const room = s.match(roomRe);
    if (room) return { location: room[0].replace(/\s+/g, '').slice(0, 50), match: room[0] };
    const labeled = s.match(/(?:考试地点|地点|考场|教室)\s*[:：]\s*([^\n，,;；]+)/);
    if (labeled) {
      const loc = labeled[1].replace(/(?:开卷|闭卷|汇报|考试类型|考试时间|学期|备注).*$/, '').trim().slice(0, 50);
      if (loc) return { location: loc, match: labeled[0] };
    }
    return null;
  }
  function cleanCourseText(raw, extras) {
    let c = String(raw || '');
    (extras || []).forEach(function (m) { if (m) c = c.replace(m, ' '); });
    c = c.replace(/(?:开卷|闭卷|汇报|考试时间|考试地点|考试类型|学期|备注).*$/, '')
      .replace(/^(?:考试|科目|课程名称|课程)\s*[:：]?\s*/, '')
      .replace(/[，,;；|｜\s]+$/g, '')
      .trim();
    return c.slice(0, 40);
  }
  function flexibleParts(text) {
    const t = normalizeOcrText(text);
    const dateInfo = extractDateInfo(t);
    const timeInfo = extractTimesInfo(t);
    const typeInfo = extractTypeInfo(t);
    const termInfo = extractTermInfo(t);
    const locInfo = extractLocationInfo(t);
    let rest = t;
    [dateInfo, locInfo, termInfo, typeInfo].forEach(function (info) { if (info && info.match) rest = rest.replace(info.match, ' '); });
    timeInfo.all.forEach(function (tm) { rest = rest.replace(tm.match, ' '); });
    rest = rest
      .replace(/[,，|｜\t;；:：]+/g, ' ')
      .replace(/(?:课程名称|考试课程|考试科目|科目|考试时间|考试日期|考试地点|考场|地点|考试类型|类型|学期|备注|说明|序号)/g, ' ');
    const segs = rest.split(/\s+/)
      .map(function (part) { return part.replace(/^[-–—_.·]+|[-–—_.·]+$/g, '').trim(); })
      .filter(function (part) { return part && /[\u3400-\u9fffA-Za-z]{2,}/.test(part); })
      .sort(function (a, b) { return b.length - a.length; });
    const inferred = [];
    if (dateInfo && dateInfo.inferred) inferred.push('date');
    if (!typeInfo) inferred.push('type');
    else if (typeInfo.inferred) inferred.push('type');
    if (!termInfo) inferred.push('term');
    return {
      course: cleanCourseText(segs[0] || '', []),
      date: dateInfo ? dateInfo.date : '',
      start: timeInfo.start || '',
      end: timeInfo.end || '',
      location: locInfo ? locInfo.location : '',
      type: typeInfo ? typeInfo.type : '闭卷',
      term: termInfo ? termInfo.term : '',
      notes: '',
      _inferred: inferred,
      _hasTime: !!timeInfo.start
    };
  }
  function ocrResultFromParts(parts) {
    const inferred = (parts._inferred || []).slice();
    const typeInfo = extractTypeInfo(parts.type || '');
    const type = typeInfo ? typeInfo.type : '闭卷';
    const date = parts.date || '';
    const start = parts.start || '';
    let end = parts.end || '';
    if (end && start && end <= start) { end = ''; if (!inferred.includes('end')) inferred.push('end'); }
    let term = parts.term || '';
    if (!term && /^\d{4}-\d{2}-\d{2}$/.test(date)) term = termForDate(parseLocal(date + 'T00:00'));
    if (end && !start) end = '';
    if (!date && !inferred.includes('date')) inferred.push('date');
    if (!start && !inferred.includes('start')) inferred.push('start');
    if (!parts.location && !inferred.includes('location')) inferred.push('location');
    if (!parts.course && !inferred.includes('course')) inferred.push('course');
    return {
      course: (parts.course || '').trim().slice(0, 40),
      date: date,
      start: start,
      end: end,
      location: (parts.location || '').trim().slice(0, 50),
      type: type,
      term: term,
      notes: parts.notes || '',
      inferred: inferred,
      multi: false
    };
  }
  // Row-style OCR output (a table line that holds the date, no course labels): try to read a
  // single exam from that row. Returns a partial result or null when the text is not row-style.
  function ocrRowParts(text) {
    const t = normalizeOcrText(text);
    if (/(?:课程名称|考试课程|考试科目|课程|科目)\s*[:：]/.test(t)) return null;
    const lines = t.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    const rowLine = lines.find(function (l) {
      return !!extractDateInfo(l) && !/^(?:课程名称|考试课程|考试科目|课程)\s+(?:考试时间|考试日期|时间)/.test(l);
    });
    if (!rowLine) return null;
    const parts = flexibleParts(rowLine);
    if (!parts.date && !parts.course) return null;
    return ocrResultFromParts(parts);
  }

  // Field extraction from a free-form notice (dates, times, type, location, term, course).
  function ocrFieldsFromText(text) {
    const t = normalizeOcrText(text);
    const result = { course: '', date: '', start: '', end: '', location: '', type: '闭卷', term: '', notes: '', inferred: [], multi: false };
    const dateInfo = extractDateInfo(t);
    if (dateInfo) {
      result.date = dateInfo.date;
      if (dateInfo.inferred) result.inferred.push('date');
    }
    const timeInfo = extractTimesInfo(t);
    const dateHits = t.match(/(20\d{2}\s*[年./\-]\s*\d{1,2}\s*[月./\-]\s*\d{1,2}\s*日?)|(\d{1,2}\s*月\s*\d{1,2}\s*日)/g) || [];
    const timeLabelHits = t.match(/考试时间|考试日期/g) || [];
    const courseLabelHits = t.match(/课程名称|考试科目|考试课程/g) || [];
    if (dateHits.length > 1 || timeLabelHits.length > 1 || courseLabelHits.length > 1 ||
        (timeInfo.all.length > 1 && new Set(timeInfo.all.map(function (x) { return x.start; })).size > 1)) result.multi = true;
    if (timeInfo.all.length) {
      result.start = timeInfo.start;
      if (timeInfo.end) {
        if (timeInfo.end > result.start) result.end = timeInfo.end;
        else result.inferred.push('end');
      }
    }

    const typeInfo = extractTypeInfo(t);
    if (typeInfo) {
      result.type = typeInfo.type;
      if (typeInfo.inferred) result.inferred.push('type');
    } else {
      result.inferred.push('type');
    }

    const locInfo = extractLocationInfo(t);
    if (locInfo) result.location = locInfo.location;
    else result.inferred.push('location');

    const termInfo = extractTermInfo(t);
    if (termInfo) result.term = termInfo.term;
    else {
      if (/^\d{4}-\d{2}-\d{2}$/.test(result.date)) result.term = termForDate(parseLocal(result.date + 'T00:00'));
      result.inferred.push('term');
    }

    const quoted = t.match(/《([^》\n]{2,40})》/);
    const labeled = t.match(/(?:课程名称|考试课程|考试科目|课程|科目)\s*[:：]\s*([^\n，,;；]+)/);
    const extras = [dateInfo && dateInfo.match, timeInfo.match, locInfo && locInfo.match, termInfo && termInfo.match, typeInfo && typeInfo.match];
    let course = '';
    if (quoted) course = quoted[1];
    else if (labeled) course = labeled[1];
    else {
      const parts = flexibleParts(t);
      course = parts.course;
    }
    result.course = cleanCourseText(course, extras);
    if (!result.course) result.inferred.push('course');
    return result;
  }

  function parseExamOcrText(text) {
    const row = ocrRowParts(text);
    if (row) return row;
    return ocrFieldsFromText(text);
  }
  function splitOcrBlocks(t) {
    const lines = t.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    const blocks = [];
    let cur = [];
    const hasCourseLabel = function (s) { return /(?:课程名称|考试课程|考试科目|科目|课程)\s*[:：]/.test(s); };
    lines.forEach(function (line) {
      if (cur.length) {
        const curHasDate = cur.some(function (l) { return !!extractDateInfo(l); });
        const curHasTime = cur.some(function (l) { return !!extractTimesInfo(l).start; });
        const curHasCourse = cur.some(hasCourseLabel);
        if ((extractDateInfo(line) && curHasDate) || (hasCourseLabel(line) && curHasDate && (curHasTime || curHasCourse))) {
          blocks.push(cur);
          cur = [];
        }
      }
      cur.push(line);
    });
    if (cur.length) blocks.push(cur);
    return blocks.map(function (b) { return b.join('\n'); });
  }
  function parseExamOcrList(text) {
    const t = normalizeOcrText(text);
    const blocks = splitOcrBlocks(t);
    const list = [];
    blocks.forEach(function (block) {
      const parsed = parseExamOcrText(block);
      if (parsed.course || parsed.date || parsed.start || parsed.location) list.push(parsed);
    });
    if (!list.length) list.push(parseExamOcrText(t));
    return list;
  }
  function applyOcrResult(parsed) {
    clearAllErrors();
    clearInferred();
    courseInput.value = parsed.course;
    dateInput.value = parsed.date;
    syncDateDisplay();
    startInput.value = parsed.start;
    endInput.value = parsed.end;
    locationInput.value = parsed.location;
    setTermSelection(parsed.term || termForDate(parsed.date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parseLocal(parsed.date + 'T00:00') : new Date()));
    notesInput.value = parsed.notes || '';
    formType = parsed.type;
    setSegmentedValue(formTypeEl, formType);
    markInferred(parsed.inferred);
    const found = ['course', 'date', 'start', 'end', 'location', 'term'].filter(function (k) { return !!parsed[k]; }).length
      + (parsed.inferred.includes('type') ? 0 : 1);
    let msg = '已识别 ' + found + ' 项，请核对后点击「' + (editingId !== null ? '保存' : '添加') + '」；蓝色描边为需重点确认的字段。';
    if (parsed.multi) msg += '检测到多组考试时间，本次仅填入第一场，其余请逐张识别或手动添加。';
    ocrResult.textContent = msg;
    ocrResult.hidden = false;
    setOcrStatus('识别完成', 'done');
  }
  async function runOcr(file) {
    if (ocrState.busy || !file) return;
    if (['image/jpeg', 'image/png', 'image/webp'].indexOf(file.type) === -1) {
      ocrPreview.hidden = false;
      setOcrStatus('仅支持 JPG、PNG、WebP 图片', 'error');
      ocrReset.hidden = false;
      return;
    }
    if (file.size > OCR_MAX_BYTES) {
      ocrPreview.hidden = false;
      setOcrStatus('图片不能超过 10 MB，请压缩后重试', 'error');
      ocrReset.hidden = false;
      return;
    }
    clearAllErrors();
    clearInferred();
    ocrResult.hidden = true;
    ocrResult.textContent = '';
    ocrPreview.hidden = false;
    ocrCancel.hidden = false;
    ocrReset.hidden = true;
    setOcrProgress(0);
    ocrState.busy = true;
    ocrState.cancelled = false;
    try {
      const img = await loadOcrImage(file);
      if (ocrState.cancelled) return;
      const canvas = ocrImageToCanvas(img);
      setOcrStatus('正在加载本地 OCR 引擎（首次需联网下载中文模型，约 2 MB）…');
      await loadOcrScript();
      if (ocrState.cancelled) return;
      setOcrStatus('正在识别图片中的考试信息…');
      const worker = await window.Tesseract.createWorker('chi_sim', 1, {
        workerPath: OCR_WORKER_PATH,
        corePath: OCR_CORE_PATH,
        langPath: OCR_LANG_PATH,
        logger: function (info) {
          if (ocrState.cancelled) return;
          if (info.status === 'recognizing text') {
            setOcrProgress((info.progress || 0) * 100);
            setOcrStatus('正在识别文字… ' + Math.round((info.progress || 0) * 100) + '%');
          } else if (String(info.status).indexOf('loading') === 0 || info.status === 'initializing') {
            setOcrStatus('正在准备中文识别模型…');
          }
        }
      });
      ocrState.worker = worker;
      if (ocrState.cancelled) { await worker.terminate(); return; }
      // A stuck worker would leave the dialog spinning forever; cap the recognition time.
      let recognizeTimer = null;
      const res = await Promise.race([
        worker.recognize(canvas),
        new Promise(function (_, reject) {
          recognizeTimer = window.setTimeout(function () { reject(new Error('timeout')); }, 90000);
        })
      ]).finally(function () { window.clearTimeout(recognizeTimer); });
      await worker.terminate();
      ocrState.worker = null;
      if (ocrState.cancelled) return;
      setOcrProgress(100);
      const parsedList = parseExamOcrList(res.data.text).filter(function (p) {
        return p.course || p.date || p.start || p.location;
      });
      if (!parsedList.length) {
        setOcrStatus('未能从图片中识别出考试信息，请检查图片清晰度或直接手动填写。', 'error');
      } else if (parsedList.length > 1) {
        setOcrStatus('识别到 ' + parsedList.length + ' 场考试，请在弹窗中确认导入', 'done');
        openBulkDialog('ocr', parsedList);
      } else {
        applyOcrResult(parsedList[0]);
      }
    } catch (err) {
      if (ocrState.cancelled) return;
      const code = err && err.message;
      const reason = code === 'network'
        ? '无法加载 OCR 引擎，请检查网络后重试。'
        : code === 'timeout'
          ? '加载 OCR 引擎超时，请检查网络后重试，或晚一点再试。'
          : '图片无法处理或引擎加载失败，请重试或手动填写。';
      setOcrStatus(reason, 'error');
      ocrResult.hidden = true;
    } finally {
      ocrState.busy = false;
      ocrCancel.hidden = true;
      ocrReset.hidden = !ocrImage.getAttribute('src');
      setOcrProgress(null);
      if (typeof window.__examScheduleFlushUpdate === 'function') window.__examScheduleFlushUpdate();
    }
  }
  ocrTrigger.addEventListener('click', function () { ocrFile.click(); });
  ocrFile.addEventListener('change', function () { runOcr(ocrFile.files && ocrFile.files[0]); });
  ocrCancel.addEventListener('click', resetOcrUi);
  ocrReset.addEventListener('click', resetOcrUi);

