# Changelog

All notable changes to Exam Schedule are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the
project adheres to [Semantic Versioning](https://semver.org/).

> Note: `version: 2` in backup JSON files is the **data schema version**, not an
> application version.

## [Unreleased]

- (nothing yet)

## [1.8.0] - 2027-01-02

Sixth batch: storage wrapper, render benchmark, test-stability helpers, shortcut hint, module map
and the 「本次更新」 dialog (G1–G5, U12).

### Added

- **U12 — 「本次更新」 dialog**: a new build opened for the first time auto-shows the current
  release's entries once (reusing `#changelogDialog` in `thisUpdate` mode: title 「本次更新」,
  only the `APP_VERSION` release, 「知道了」 + 「查看全部版本」). Seen state is
  `final-exam-schedule-seen-version` (written when shown, never on close); first launch records
  the version without showing; read-only mode (V6) neither shows nor writes; hidden tab defers
  to `visibilitychange`; busy (dialog/OCR) skips until idle; `file://`/offline/unknown version
  stay silent. 「查看全部版本」 switches the same dialog to the full 版本历史记录.
- **G4 — search shortcut badge**: a small `kbd` 「/」 appears beside the search icon on desktop
  pointers (hover/focus, empty field); the same hint stays in `#searchHint` (aria-describedby).
- **G5 — module → test suite map** in `docs/ARCHITECTURE.md` (24 `src/js` files → suites + unit
  files).
- **G2 — render benchmark**: `scripts/bench-render.mjs` (100 exams, input→layout) — measured
  **median 0.6–1.5 ms / p90 1.5–1.8 ms**, far under the 50 ms target, so the planned signature
  cache for `renderAll()` was **not** added (no measurable win at this scale; recorded here).

### Changed

- **G1 — storage wrapper**: `storage.get/set/remove` (`02-helpers.js`) replaces all 13 direct
  `localStorage` calls in `03-state`, `17-ics-reminders`, `20-appearance`; a failed write still
  shows the storage warning (via `storage.set()` returning false).
- **G3 — run-all**: a suite with no `SUMMARY` (timeout/crash) is retried once; the slowest 3
  suites are printed.

### Tests

- 22 offline suites, 484 checks (+4: U12 ×3 in `cdp-test-v140`, read-only U12 in
  `cdp-test-v150`); 127 unit tests; lint PASS.

## [1.7.0] - 2026-12-30

Fifth batch: read-only hardening, test coverage, maintainability cleanup and the announcement
group spacing (F1–F6, U11).

### Fixed

- **F1 — read-only mode had 4+ silent write paths**: `saveExams()` now returns `false` when the
  stored data comes from a newer schema; `ensureWritable()` guards the list actions (`set-status`,
  `edit`, `delete`, empty-state `add` / `bulk-import`), the add / bulk buttons, backup import
  (`importBackupBtn` + `applyImport`) and `setExamStatus` / `lockExam`. In read-only mode these
  now show the read-only toast and never mutate the in-memory list or show a fake 「已删除 / 已保存」.
- **F2 — dead code removed**: `normalizeTimeToken()` (unused since the OCR rewrite) and
  `REMIND_24H_MS` (unused constant). Read-only regression assertions added to `cdp-test-v150`.
- **F4 — long parsers split**: `parseIcsText()` → `unfoldIcsText()` + `collectVevents()` +
  `icsBlockToExam()`; `parseExamOcrText()` → `ocrRowParts()` + `ocrFieldsFromText()`. Behaviour
  unchanged (119 existing parser tests still pass); new sub-functions unit-tested.
- **F6 — single list-replacement path**: 4 direct `state.exams = …` assignments (delete, backup
  overwrite, init load, storage sync) now go through `replaceExams(next, {persist})`.

### Added

- **F3 — unit tests 91 → 127**: `tests/unit/ocr-csv.test.mjs` covers OCR extraction
  (`extractDateInfo/TimesInfo/TypeInfo/TermInfo/LocationInfo`, `cleanCourseText`,
  `parseExamOcrText/List`) and CSV/bulk parsing (`splitCsvLine`, `detectDelimiter`,
  `parseBulkText`). New pure functions exposed through `window.__examSchedulePure`.
- **U11 — announcement group spacing**: `.cl-group + .cl-group` gap 14px → **28px** (2×); three
  category names/order/content, entry gap (6px), release gap (20px) and all other styles unchanged.

### Changed

- **F5 — docs numbers corrected**: README says 23 browser suites (~480 offline checks) + 127 unit
  tests; ARCHITECTURE gains the full suite table.
- Tests: 22 offline suites, 480 checks (+3: F1 read-only entries ×1, U11 spacing ×1, plus
  placeholder/notes additions); 127 unit tests.

## [1.6.0] - 2026-12-30

Fourth batch: placeholder clipping, the year-select range, and the UI polish list from the
visual review (U2–U10) plus the single-file update note (V7).

### Fixed

- **U2 — search placeholder clipped at every width**: the hint was 367px wide against 108–342px
  of text room. The placeholder now steps down with the box (four fields → three → two →
  "搜索课程"), measured with a canvas; the full wording and the 「按 / 聚焦」「n 打开」 shortcuts
  move to `aria-describedby="#searchHint"`. Font stays 16px (no iOS zoom).
- **U3 — year select offered past years**: candidates now start at the current academic year
  (2026-2027 … 2030-2031); a stored historical term (e.g. 2025-2026 春) stays selectable while
  editing that exam, and stored exams no longer add their old years to the list.
- **U4 — notes placeholder clipped** at ≥520px (208px text in a 168–196px column): the grid is
  now `minmax(0,1fr) minmax(0,1.2fr)`.
- **U5 — OCR import rows**: the note sits under its button (column layout), so both rows are
  the same height at 390px (was 84px vs 62px).
- **U6 — stats row**: the 「·」 separator uses `--label-2` (was 1.60:1 from `--separator`);
  ≤480px the bar stays on one row from 360px up and at most two rows at 320px (was 65px).
- **U7 — hover feedback** for the two term selects (the segmented control already had it).
- **U8 — focus ring** on the search box is now the same `3px outline + 2px offset` as every
  other control (was a 2px inset shadow).
- **U9 — footer columns**: from 900px the three 日历与提醒 buttons stay on one row (they used to
  wrap with the third one alone).
- **U10 — icon sizes** normalised to 16/18 (13/14/15/17 folded into 16).
- **V7 — single-file copies**: README (快速开始 + 已知限制) and the `file://` about line say the
  downloaded file does not auto-update and point to the online page / Releases.

### Changed

- Tests: new assertions for placeholder fit (U2/U4), year range + historical edit (U3), stats
  separator and narrow bar (U6). 22 suites, 477 checks (+9); 90 unit tests.
- Docs: README feature table notes the year-select range; CONTRIBUTING unchanged.

## [1.5.3] - 2026-12-29

### Fixed

- 「版本历史记录」 dialog title was too large after the v1.5.2 typography pass (34px / 800).
  Back to 20px / 700 (Title 3, -0.01em tracking); the header row is 64px again, aligned with
  the other sheets. Everything else in the dialog is unchanged.

## [1.5.2] - 2026-12-29

Release date format + a basic typography pass on the 「版本历史记录」 dialog (apple-design).

### Changed

- The release date on the right of each version is now a full date in year-month-day order
  (「2026年12月29日」, via `formatDate`), replacing the relative label (今天／昨天／N 周前 …);
  `releaseDate()` replaces `relativeTime()`. The wording of announcements is unchanged.
- 「版本历史记录」 dialog layout (only this dialog): title enlarged to 34px bold (Large Title),
  a hairline separator between releases, entry prefix 「新增：功能 - 」 semibold for hierarchy,
  15px/1.55 entry text, tighter group spacing, date aligned right with `tabular-nums`.
- `cdp-test-v140` asserts the 年月日 date; CONTRIBUTING / ARCHITECTURE updated; 1.5.2 entries
  added to `docs/announcements.json`.

## [1.5.1] - 2026-12-29

Release-history presentation: the in-app dialog now follows the reference style (「版本历史记录」).

### Changed

- Dialog title 更新日志 → 版本历史记录; each release shows the version number on the left and a
  relative time on the right (今天 / 昨天 / N 天前 / N 周前 / N 个月前 / N 年前).
- Entries are rendered as flat lines in the reference format
  「新增：功能 - …」「改进：界面 - …」「修正：功能 - …」, ordered 新增 → 改进 → 修正, tight within a
  group and with extra air between groups.
- `version.json` `releases[].entries` (array) replaces the free-text `announcement`; wording
  comes from `docs/announcements.json` and is validated for format, order and length (≤ 90 chars).
- All six existing releases rewritten in the entry style (no internal item codes or jargon).
- CONTRIBUTING 更新公告写作规范 rewritten around the reference style.
- Tests: unit (announcements 8, 90 total) and `cdp-test-v140/v150` updated for the new structure.

## [1.5.0] - 2026-12-29

Third batch: user-facing update announcements (V8), an optional calendar subscription feed (L3)
and storage migration governance (V6). Project positioning is Chinese-only, for Chinese students.

### Added

- **V8 — user-facing update announcements**: `docs/announcements.json` holds one short Chinese
  summary per release (2–4 sentences, written for students); `scripts/make-version.mjs` merges it
  into `version.json` (`releases[].announcement`) and refuses text with internal item codes
  (U1/L1/M1/V1 …), file names or developer jargon, or raw CHANGELOG bullets. The 「更新日志」
  dialog now shows only those summaries (CHANGELOG stays a secondary link at the bottom).
  `CONTRIBUTING.md` gains «更新公告写作规范».
- **L3 — calendar subscription (optional, OFF by default)**: `feed/exams.json` template →
  `scripts/make-feed.mjs` → `feed/timetable.ics` (RFC 5545, Asia/Shanghai, VALARM 24h).
  `.github/workflows/feed.yml` rebuilds it on template changes and daily; `pages.yml` deploys
  `feed/`. The footer 「日历订阅」 dialog shows the subscription URL, how to subscribe, and a
  clear notice that the URL is public and the feature is disabled until the owner enables it.
  While `enabled` is false the published calendar contains no events.
- **V6 — storage schema & migration governance**: `final-exam-schedule-schema` marker (absent =
  legacy v1-era data, written as 1 on the next save, no rewrite needed thanks to
  `normalizeExam`); a stored schema NEWER than the build switches the page to read-only — a
  banner and a toast explain it, add/bulk/import entries are refused, and `saveExams()` never
  overwrites the newer data; `migrateSchema()` is the hook for future breaking migrations.

### Changed

- `version.json` release entries now carry `announcement` instead of `notes`; lint validates the
  wording rules and `docs/announcements.json` matches `version.json`.
- Unit tests: announcements (6) and feed (7) suites added (88 total).

### Fixed

- The 日历与提醒 group's button list in `cdp-test-ia.mjs` includes the new `feedBtn`.

## [1.4.0] - 2026-12-28

Second batch of the optimisation plan: maintainability (L1/L2), reminder tiers (L5) and the
update experience (V3/V4/V5).

### Added

- **L1 — `src/` + zero-dependency build**: the single file is now assembled from `src/shell/*.html`,
  `src/styles/*.css` (8 files) and `src/js/*.js` (23 files) by `scripts/build.mjs`; the output is
  byte-identical to the previous hand-maintained `index.html`. `npm run build` / `build:check`,
  lint refuses a stale `index.html`, CI verifies the build.
- **L2 — pure-function unit tests**: `npm run test:unit` (node --test, no browser, ~0.6 s) covers
  helpers, ICS, bulk parsing, formatting/edge cases and reminder tiers (75 tests). Tests load
  `src/js` through a tiny DOM stub (`tests/run-unit.mjs`) and `window.__examSchedulePure`.
  While writing them, `isValidExam` was found to accept rolled-over dates like 2027-02-30 — fixed.
- **L5 — reminder tiers**: 3 days / 24 h / 1 h / 30 min; 24 h and 1 h stay always on, 3 d and 30 min
  can be ticked in the 日历与提醒 panel and persist (`final-exam-schedule-remind-prefs`). The page
  reminder, `reminderLevel`, the timer, notification copy and the `.ics` VALARM list all follow
  the active tiers (`-P3D` / `-PT24H` / `-PT1H` / `-PT30M`).
- **V3 — update timing safety**: a newer build never toasts or reloads while a dialog is open or
  OCR is running; the offer is queued and shown when the user is back on the list. Pressing 刷新
  mid-edit keeps the draft and asks to finish first.
- **V5 — version visibility**: the footer version number opens an in-app 「更新日志」 dialog fed by
  `version.json` (generated by `scripts/make-version.mjs` from CHANGELOG, top 5 releases);
  `version.json` newer than `APP_VERSION` marks the version chip with a dot and offers a reload.
  `version.json` is never cached by the service worker and is deployed with Pages.

### Changed

- **V4 — cache policy**: navigations were already network-first since v1.3.0; `version.json` is now
  network-only in the SW, so non-SW tabs and installed PWAs both see a freshly published release
  on the next check/reload.
- Footer about line: `vX.Y.Z` is a real 44 px button (opens 更新日志), plus an update dot.
- README / ARCHITECTURE / CONTRIBUTING explain `src/` → `index.html` build and the new scripts.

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

[Unreleased]: https://github.com/Ricardo-ye992/exam-schedule/compare/v1.8.0...HEAD
[1.8.0]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.8.0
[1.7.0]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.7.0
[1.6.0]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.6.0
[1.5.3]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.5.3
[1.5.2]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.5.2
[1.5.1]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.5.1
[1.5.0]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.5.0
[1.4.0]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.4.0
[1.3.0]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.3.0
[1.2.0]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.2.0
[1.1.0]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.1.0
[1.0.0]: https://github.com/Ricardo-ye992/exam-schedule/releases/tag/v1.0.0
