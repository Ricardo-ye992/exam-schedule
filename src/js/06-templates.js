  /* ---------------- Templates ---------------- */
  function examCardTemplate(exam) {
    const done = exam.status === 'completed';
    const locked = exam.locked === true;
    const statusTarget = done ? 'pending' : 'completed';
    const statusAction = locked ? '已结束，状态已锁定为已完成' : (done ? '标记为未完成' : '标记为已完成');
    const statusText = done ? '已完成' : '未完成';
    return '' +
      '<article class="exam-card' + (done ? ' is-completed' : '') + '" data-id="' + esc(exam.id) + '">' +
        '<div class="exam-head">' +
          '<h3 class="exam-course">' + highlightText(exam.course) + '</h3>' +
          '<span class="type-badge"><span class="type-dot" data-type="' + exam.type + '" aria-hidden="true"></span>' + exam.type + '</span>' +
          '<div class="card-actions">' +
            '<button type="button" class="icon-btn edit-btn" data-action="edit" data-id="' + esc(exam.id) + '" aria-label="修改考试：' + esc(exam.course) + '" title="修改考试">' + icon('pencil') + '</button>' +
            '<button type="button" class="icon-btn delete-btn" data-action="delete" data-id="' + esc(exam.id) + '" aria-label="删除考试：' + esc(exam.course) + '" title="删除考试">' + icon('trash') + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="exam-info">' +
          '<p class="exam-when">' + icon('clock', 'exam-icon') +
            '<time datetime="' + exam.datetime + '"><span class="visually-hidden">考试时间：</span>' + formatFullTime(exam) + '</time>' +
          '</p>' +
          '<p class="exam-where">' + icon('pin', 'exam-icon') +
            '<span><span class="visually-hidden">考试地点：</span>' + highlightText(exam.location) + '</span>' +
          '</p>' +
          (exam.notes ? '<p class="exam-notes">' + icon('note', 'exam-icon') +
            '<span><span class="visually-hidden">备注：</span>' + highlightText(exam.notes) + '</span>' +
          '</p>' : '') +
        '</div>' +
        '<div class="exam-foot">' +
          '<button type="button" class="status-toggle' + (done ? ' is-completed' : '') + (locked ? ' is-locked' : '') + '" data-action="set-status" data-target="' + statusTarget + '" data-id="' + esc(exam.id) + '"' + (locked ? ' disabled aria-disabled="true"' : '') + ' aria-label="' + statusAction + '：' + esc(exam.course) + '" title="' + statusAction + '：' + esc(exam.course) + '">' +
            icon(locked ? 'lock' : done ? 'checkCircle' : 'circle') +
            '<span>' + statusText + '</span>' +
          '</button>' +
        '</div>' +
      '</article>';
  }

  function dayTemplate(key, exams) {
    const p = dateParts(key);
    const wd = weekdayOfKey(key);
    const headingId = 'day-' + key;
    return '' +
      '<section class="day-group" data-date="' + key + '" aria-labelledby="' + headingId + '">' +
        '<div class="day-rail">' +
          '<span class="day-num" aria-hidden="true">' + pad2(p.d) + '</span>' +
          '<h2 class="day-label" id="' + headingId + '" tabindex="-1">' +
            '<span aria-hidden="true">' + p.m + '月</span>' +
            '<span aria-hidden="true">' + wd + '</span>' +
            '<span class="visually-hidden">' + p.y + '年' + p.m + '月' + p.d + '日 ' + wd + '，' + exams.length + ' 场考试</span>' +
          '</h2>' +
          '<span class="day-count" aria-hidden="true">' + exams.length + ' 场</span>' +
        '</div>' +
        '<div class="day-stack">' + exams.map(examCardTemplate).join('') + '</div>' +
      '</section>';
  }

  function emptyStateTemplate() {
    if (state.exams.length === 0) {
      return '' +
        '<div class="empty-state">' +
          '<span class="empty-icon" aria-hidden="true">' + icon('calendarPlus') + '</span>' +
          '<h2 class="empty-title">还没有考试安排</h2>' +
          '<p class="empty-text">添加第一场考试，时间表会自动按日期排好。</p>' +
          '<button class="btn btn--tinted" type="button" data-action="add">' + icon('calendarPlus') + '添加第一场考试</button>' +
          '<p class="empty-alt">已有 CSV / 表格？<button class="link-btn" type="button" data-action="bulk-import">批量导入考试</button></p>' +
        '</div>';
    }
    return '' +
      '<div class="empty-state">' +
        '<span class="empty-icon" aria-hidden="true">' + icon('search') + '</span>' +
        '<h2 class="empty-title">没有找到相关考试</h2>' +
        '<p class="empty-text">没有符合当前搜索或筛选条件的考试，试试其他课程名称或考试类型。</p>' +
        '<button class="btn btn--tinted" type="button" data-action="reset-filters">清除搜索和筛选</button>' +
      '</div>';
  }

