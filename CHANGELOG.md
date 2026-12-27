# Changelog

All notable changes to Exam Schedule are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the
project adheres to [Semantic Versioning](https://semver.org/).

> Note: `version: 2` in backup JSON files is the **data schema version**, not an
> application version.

## [Unreleased]

- (nothing yet)

## [1.3.0] - 2026-12-27

First batch of the remaining optimisation plan (U1, M5, M2, M4-rest, M6, V1, V2).

### Added

- **U1 — 批量导入 lives inside 添加考试**: the 添加考试 sheet's entry card now has two rows,
  从图片识别 and 批量导入 (the old page-head button is gone, which also stops the mobile
  summary line from wrapping). The edit sheet hides the bulk row; picking 批量导入 closes the
  add sheet first. An empty timetable offers a secondary 「已有 CSV / 表格？批量导入考试」 link.
- **M5 — backup source/version validation**: `parseBackupText` checks the `app` field (accepts
  `exam-schedule` and the legacy `final-exam-schedule`) and `version`. A foreign app or a
  backup newer than schema 2 is refused with a readable reason instead of silently dropping
  unknown fields; bare arrays still import.
- **M2 — stronger search**: matches course, type, **location and notes**; every hit gets a
  `<mark>` in the card (highlighting splits the raw text and escapes each piece, so a search
  term can never cut through an HTML entity); `/` focuses the search box and `n` opens 添加考试;
  shortcuts are ignored while typing in a field or while a dialog is open.
- **M6 — accessibility gate**: `tests/cdp-test-axe.mjs` (vendored axe-core 4.10.2, no network)
  scans the home view, filter panel, add sheet, bulk sheet, print media and the dark add sheet
  for serious/critical violations. Fixes it surfaced: `#activeChips` now has `role="group"`,
  and the placeholder colour token meets 4.5:1 in both themes (light 0.86, dark 0.72 alpha).
- **V1/V2 — installed PWAs learn about new releases**: `sw.js` carries `BUILD_VERSION`
  (lint-enforced to equal `APP_VERSION`) and names its cache after it, so a release changes
  the worker's bytes. Navigation requests are network-first (a refresh lands on the new HTML),
  the rest of the shell stays cache-first for offline. A new worker waits instead of
  `skipWaiting()`; the page listens for `updatefound` / `controllerchange` and shows
  「发现新版本，刷新后生效」 with a 刷新 button that tells the worker to take over. Tab return
  triggers `registration.update()`. First visits never show the toast.
- **Tests**: new `cdp-test-v110.mjs` sections for M5/M2 and a `cdp-test-sw-update.mjs` suite
  that serves a simulated release over a local http origin (20 suites, 440+ checks offline).

### Changed

- **M4-rest — tesseract.js 5.1.1 → 7.0.0**, with the new sha384 SRI for `tesseract.min.js`;
  OCR suite passes 19/19 (harmless "Parameter not found" wasm warnings from the legacy
  traineddata are filtered out of the console-error assertion). Docs/notices list 7.0.0.
- Search placeholder and label mention location/notes and the `/` shortcut.
- `README` feature table, `docs/ARCHITECTURE.md` dialog table and layout, screenshots.

### Fixed

- Page-head 批量导入 button pushed the summary line onto a second line at 390 px.
- `#activeChips` flagged `aria-prohibited-attr` (aria-label on a role-less div).
- Low-contrast date placeholder (4.22:1 / 4.33:1) in dark and light themes.

## [1.2.0] - 2026-12-27

Polish release from the optimisation review: safe-editing guards (M3) and test-suite cleanup (S7).

### Added

- **Unsaved-changes guard for the exam form**: closing the add/edit sheet with a draft through
  取消 / Esc / backdrop now opens a small confirm dialog (「继续编辑」/「放弃修改」) instead of
  silently throwing the draft away. An untouched form still closes directly.
- **Second confirmation before 覆盖当前数据**: the backup overwrite now names the current and
  incoming exam counts and asks once more before replacing the timetable.
- **`.editorconfig`** matching `.gitattributes` (LF, 2-space indent, trim trailing whitespace).

### Changed

- **Tests**: all 18 suites now share `tests/cdp-client.mjs` (CDP connection, pending map, console
  error collection, `send` / `waitEvent` / `ev`, frozen-clock shim) instead of each carrying its
  own ~35 lines of WebSocket boilerplate; ~1,000 duplicated lines removed.
- **Tests**: removed four dead helpers in `cdp-test-phase4.mjs` that pointed at the deleted
  detail sheet (`#detailDialog` / `.exam-bar-open`), and replaced a hand-rolled load-event wait
  in `cdp-test-edit.mjs` with the shared `waitEvent`.
- `cdp-test-v110.mjs` covers the new guards (unsaved cancel/Esc/backdrop, overwrite confirm +
  cancel + confirm paths).

### Fixed

- Esc on a dirty exam sheet was not preventDefault-able through the native `cancel` event in
  Chromium (the event is delivered non-cancelable), so the guard intercepts `keydown` in the
  capture phase instead.

## [1.1.0] - 2026-12-26

Second release: installable PWA, sample data that never goes stale, and hardening
from the first optimisation pass.

### Added

- **Installable PWA**: `manifest.webmanifest` + `sw.js` cache the app shell so the
  Pages build can be added to the home screen and opened offline. Registered only on
  http(s) origins — the single-file `file://` copy is unchanged and never requests a
  manifest. Icons in `docs/icons/` (192 / 512 / maskable / apple-touch-icon).
- **Multi-tab sync**: a `storage` event reloads the list when another tab on the same
  origin saves, instead of the next save here silently overwriting it.
- **Visible storage failures**: a full quota or private window now raises a toast
  ("未能写入本机存储…请用导出备份") instead of failing silently until refresh.
- **OCR hardening**: `tesseract.min.js` is pinned with Subresource Integrity
  (`OCR_CDN_SRI`), engine load times out after 20 s and recognition after 90 s with
  readable messages.
- **Debounced search** (60 ms) so a keypress burst rebuilds the list once.
- **Tests**: 18th suite `cdp-test-v110.mjs`; every suite now runs with a frozen clock
  (`2026-12-26 10:00`) so the 2027 fixtures never go stale.

### Changed

- **Sample data is relative to today** (+10 / +12 / +13 days) instead of fixed
  `2027-01-05/07/08`: a visitor any month lands on three upcoming exams with a live
  countdown, rather than three already-locked "已完成" entries.
- README: online demo link, PWA note in the feature table, release table for v1.1.0.
- SECURITY.md: SRI status updated; `package.json` now carries author / repository /
  homepage so the maintainer contact in SECURITY.md resolves.
- `scripts/make-release.mjs` also ships the PWA files in the zip.

### Fixed

- `release/` README was frozen at 1.0.0 (the zip still contained the removed roadmap
  section); the 1.1.0 artifacts match the repository again.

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

[Unreleased]: https://github.com/Ricardo-ye992/exam-schedule/compare/v1.3.0...HEAD
[1.3.0]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.3.0
[1.2.0]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.2.0
[1.1.0]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.1.0
[1.0.0]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.0.0
