# Changelog

All notable changes to Exam Schedule are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the
project adheres to [Semantic Versioning](https://semver.org/).

> Note: `version: 2` in backup JSON files is the **data schema version**, not an
> application version.

## [Unreleased]

- (nothing yet)

## [1.0.0] - 2026-12-26

First public release. Single-file, local-first exam timetable.

### Added

- **Exam management**: add, edit, delete (with 5-second undo) exams with course,
  date/time, end time, location, type (开卷 / 闭卷 / 汇报), term and notes.
- **Lists and views**: timeline sorted by date; sidebar month calendar with
  stacked bars per exam day (width = duration, colour = type, `+N` overflow);
  next-up card; type legend; stats line.
- **Search & filters**: search by course or type; filter panel grouped by
  term, exam type and completion status, combinable, with removable chips and
  one-click reset.
- **Status rules**: automatic completion at the deadline, locked afterwards;
  manual toggle before the deadline; editing a locked exam to a future slot
  reactivates it as pending.
- **Conflict detection**: duplicate (same course and slot) and overlapping
  exams prompt a dialog before saving.
- **OCR import**: on-device recognition via Tesseract.js 5.1.1 (pinned, loaded
  on demand from jsDelivr); single result prefills the form, multiple results
  open a confirmation queue; full-width Chinese text supported.
- **Bulk import**: paste CSV / TSV / plain text or pick a `.csv` / `.txt` /
  `.ics` file; preview list with checkboxes, duplicate skipping, invalid-row
  reasons.
- **Backup & restore**: JSON export (`version: 2`), import with merge or
  overwrite, size limit 5 MB.
- **Calendar & reminders**: `.ics` export (RFC 5545, `Asia/Shanghai`, two
  `VALARM`s at 24 h and 1 h); page reminders (Notification + toast fallback,
  persisted, deduplicated); tab title countdown.
- **Printing**: print / save as PDF stylesheet (A4, high-contrast, current
  view only).
- **Appearance**: light / dark / system theme, reduced-motion and contrast
  support, responsive from 320 px.
- **Accessibility**: labelled controls, focus ring, 44 px touch targets,
  keyboard-navigable segmented controls and dialogs.
- **Tests**: 18 browser suites (400+ assertions) driven over the Chrome
  DevTools Protocol plus a zero-dependency static lint.

[Unreleased]: https://github.com/Ricardo-ye992/exam-schedule/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.0.0
