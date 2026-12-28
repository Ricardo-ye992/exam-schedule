
  /* ---------------- Test hooks (pure functions for node --test) ---------------- */
  // Only these pure helpers are exposed; the page never reads this object at runtime.
  if (typeof window !== 'undefined') {
    window.__examSchedulePure = {
      esc: esc,
      parseLocal: parseLocal,
      isValidExam: isValidExam,
      termForDate: termForDate,
      parseTermValue: parseTermValue,
      composeTerm: composeTerm,
      termYearLabel: termYearLabel,
      termHalfLabel: termHalfLabel,
      normalizeExam: normalizeExam,
      examEnd: examEnd,
      examSpan: examSpan,
      examSignature: examSignature,
      formatDate: formatDate,
      formatFullTime: formatFullTime,
      shortName: shortName,
      tokenize: tokenize,
      examMatches: examMatches,
      highlightText: highlightText,
      makeExamCandidate: makeExamCandidate,
      parseIcsDateTime: parseIcsDateTime,
      parseIcsText: parseIcsText,
      parseBulkText: parseBulkText,
      icsEscape: icsEscape,
      icsFold: icsFold,
      buildIcs: buildIcs,
      defaultExams: defaultExams,
      reminderLevel: reminderLevel,
      activeRemindTiers: activeRemindTiers,
      REMIND_TIERS: REMIND_TIERS,
      setRemindTiersForTest: function (tiers) { remindTiers = normalizeRemindTiers(tiers || {}); }
    };
  }
