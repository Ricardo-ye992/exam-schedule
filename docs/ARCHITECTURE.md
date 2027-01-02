# Architecture

Exam Schedule ships as **one HTML file** (`index.html`) with one inline `<style>` and one inline
`<script>` (IIFE, `'use strict'`). No framework, no runtime dependency.

Since v1.4.0 the file is **built** from `src/` by `scripts/build.mjs` (zero dependencies):

| Path | Role |
| --- | --- |
| `src/shell/head.html` | `<!DOCTYPE …>` through `<style>` (incl. the theme bootstrap script) |
| `src/styles/NN-*.css` | 8 files in order (tokens → topbar → buttons → shell → timeline → sidebar → dialogs → print) |
| `src/shell/mid.html` | `</style>` … `<script>` + the `<body>` markup |
| `src/js/NN-*.js` | 23 files in order (01-constants … 21-init, 22-test-hooks, 23-changelog) — one IIFE body |
| `src/shell/tail.html` | `})();` `</script></body></html>` |

`npm run build` concatenates them with no extra separators (byte-identical to the pre-split
file); `npm run build:check` fails when `index.html` is stale, and `npm run lint` does the same.
`version.json` is generated from `CHANGELOG.md` by `scripts/make-version.mjs` (`npm run version`).

Everything below refers to sections inside that script (search for the
`/* ---------------- Section ---------------- */` banners).

## Data flow

```
localStorage ──loadExams()──▶ state.exams
                                 │  (single source of truth)
      user edits / imports / OCR │
                                 ▼
          mutate ──persistExams()──▶ sortExams() + syncAutoCompletion(false) + saveExams()
                                 │
                                 ▼
                           renderAll()
     ┌────────────┬──────────────┼───────────────┬──────────────┐
  renderList   renderSummary   renderLegend   renderCalendar  renderNext
  (timeline)   (count/chips/   (type counts)  (month grid,     (next up)
                stats/print)                   stacked bars)
                                 │
                    updateTitleCountdown(), syncReminders(), scheduleReminderTimer()
```

- `state` holds `exams`, the search `query`, `activeType / activeStatus / activeTerm` and the
  calendar month (`calYear`, `calMonth`).
- **All mutations** of `state.exams` end with `persistExams()`, which keeps the array sorted
  by start time, folds due exams into the locked `completed` state and writes `localStorage`.
  Render afterwards (`renderAll()` or `applyFilters()` for filter-only changes).
- **Filters** are applied in `getVisibleExams()`: term ∩ type ∩ status ∩ search tokens.
  `isFiltering()` drives the summary text and which chips appear.
- **Derived views** (stats, calendar, legend) read `termScopedExams()` or the visible list;
  the calendar always covers the whole active term, not the search result.

## Exam object

```ts
{
  id: string,            // crypto.randomUUID()
  course: string,        // ≤ 40 chars
  datetime: string,      // "YYYY-MM-DDTHH:mm" (local time)
  endTime: string,       // "HH:mm" or ""
  location: string,      // ≤ 50 chars
  type: '开卷' | '闭卷' | '汇报',
  status: 'pending' | 'completed',
  manual: boolean,       // set by a manual toggle (cleared when locked)
  locked: boolean,       // true once the deadline passed or the exam is auto-completed
  term: string,          // ≤ 24 chars, e.g. "2026-2027 秋" (inferred from date if missing)
  notes: string          // ≤ 100 chars
}
```

`normalizeExam()` is the single gate: it rejects invalid records and fills defaults
(including the term inferred by `termForDate`).

## Status & locking rules

| Situation | Result |
| --- | --- |
| now < end | `pending` / `completed` as set manually; `locked: false` |
| now ≥ end | `completed`, `locked: true`, `manual: false` — manual changes refused |
| editing a locked exam to a **future** slot | unlocked, `status: 'pending'` (data correction) |
| editing a locked exam but it stays in the past | stays locked |

`examEnd()` computes the deadline (start time if no `endTime`). `syncAutoCompletion()` is called
on every `persistExams()`, on a timer, on `visibilitychange`, and at init.

## Templates & rendering

- `examCardTemplate(exam)` → `.exam-card` article: title, type badge, edit/delete icon buttons,
  time + location + notes rows, status toggle button (disabled when locked).
- `dayTemplate(key, exams)` → `.day-group` section: day rail (number, weekday, count) plus a
  `.day-stack` of cards.
- `renderList()` groups the visible exams by date and replaces `#examList` innerHTML.
- `renderCalendar()` builds the month grid (Monday-first). Each exam day is a `.cal-cell`
  holding a date number and `.cal-stack` of up to 3 `.cal-bar` (width proportional to duration
  relative to the longest exam of the day, colour = type, `.is-done` at 50 % opacity), plus
  `.cal-more` `+N` when the day has more. The cell stretches to the row height so every date
  in a row shares a baseline.
- `renderNext()` picks the ongoing exam first, otherwise the earliest upcoming one.
- `renderSummary()` writes `#resultSummary`, `#activeChips`, `#printMeta`, `#statsLine`.

## Dialogs

| Dialog | Purpose | Notes |
| --- | --- | --- |
| `#examDialog` | add / edit an exam | `requestSubmit` goes through `validateExamForm()`; `commitExam()` handles duplicate/overlap prompts (`#conflictDialog`); the entry card holds two rows — 从图片识别 (`#ocrTrigger`) and 批量导入 (`#openBulkBtn`, hidden in edit mode via `setBulkImportRowVisible(false)`) |
| `#deleteDialog` | confirm delete | 5 s undo toast (`showToast(..., { actionLabel, onAction })`) |
| `#backupDialog` | import JSON: merge / overwrite | `parseBackupText()` → `applyImport(mode)` |
| `#bulkDialog` | bulk import + OCR queue | `openBulkDialog('paste' \| 'ocr')`; paste text, file pick or OCR results |
| `#conflictDialog` | duplicate / overlap warning | 「返回修改」 or 「仍然添加/保存」 |
| `#discardDialog` | unsaved exam-form draft | opened by 取消 / Esc / backdrop only when the form differs from its baseline; 「继续编辑」 or 「放弃修改」 |
| `#feedDialog` | 日历订阅 | shows `…/feed/timetable.ics`, subscribe steps, and the public-URL / default-OFF warning; copy button |
| `#overwriteDialog` | backup overwrite confirmation | second step after 「覆盖当前数据」: names both counts, 「取消」 or 「覆盖导入」 |

`syncModalClass()` toggles `html.dialog-open` (scroll lock) whenever a `<dialog>` is open or
the filter panel is open.

## Import pipelines

- **Bulk text** → `parseBulkText()`: if `BEGIN:VCALENDAR`+`BEGIN:VEVENT` → `parseIcsText()`;
  otherwise detect delimiter (tab, comma, Chinese comma, semicolon) → either header-mapped
  columns (`detectHeaderMap`) or positional/heuristic `candidateFromCells()`; plain text lines
  go through `flexibleParts()` (the same extractors the OCR parser uses).
- **`makeExamCandidate(src)`** validates one candidate (course, date, start, location required)
  and fills type (default 闭卷) and term (inferred from date).
- **Duplicates** for bulk import use `examSignature(exam) + '|' + term`; existing or in-batch
  duplicates are disabled and counted.
- **ICS** → `parseIcsText()`: unfold continuation lines, read `SUMMARY` / `LOCATION` /
  `DESCRIPTION` / `DTSTART` / `DTEND`, ignore `VALARM` blocks, strip `【类型】` from the summary,
  convert UTC times to local when `Z` is present.
- **OCR** → Tesseract.js (`worker.recognize(canvas)`) → `normalizeOcrText()` (collapses inline
  whitespace but keeps newlines) → `parseExamOcrList()` splits blocks with `splitOcrBlocks()`;
  one result prefills the form (`applyOcrResult`), several open the confirm queue.

## Export pipelines

- `downloadBlob(filename, blob)` is the only place that creates an `<a download>`; both
  exports use it.
- **Backup**: `buildBackupPayload()` → `{ app: 'exam-schedule', version: 2, exportedAt, exams }`
  (`normalizeExam` applied). Import: `parseBackupText()` accepts an array or `{exams}`, drops
  invalid records and re-ids colliding ids.
- **ICS**: `buildIcs(exams)` — RFC 5545 with `VTIMEZONE Asia/Shanghai`, CRLF, 75-byte folding
  (`icsFold`), escaping (`icsEscape`), `UID:<id>@exam-schedule.local`, two `VALARM`s
  (`-PT24H`, `-PT1H`). Only pending, unlocked, future exams (`calendarExams()`).
- **Print**: `@media print` hides all chrome, forces black on white, A4.

## Reminders

- `reminderLevel(exam, now)`: `'1h'` within 60 min before start, `'24h'` between 24 h and 1 h.
- `syncReminders()` fires `notifyExamReminder()` at most once per `id|datetime|level`
  (persisted in `final-exam-schedule-reminded`), using `Notification` when permission is
  granted and falling back to an in-page toast.
- `scheduleReminderTimer()` arms a timeout for the next threshold; a 60 s interval and
  `visibilitychange` act as backstops.

## Service worker & updates (v1.3.0)

- `sw.js` carries `const BUILD_VERSION = 'x.y.z'` (lint fails if it drifts from `package.json`);
  `CACHE_VERSION = 'exam-schedule-' + BUILD_VERSION` names the cache, so a release changes the
  worker's bytes and the browser installs the new one on the next update check.
- Navigations (`mode === 'navigate'`, `/`, `index.html`) are **network-first** with a cache
  fallback; the rest of the shell stays cache-first. Old caches are deleted on `activate`.
- `install` never calls `skipWaiting()`: a new worker waits until the page posts `SKIP_WAITING`
  (the 「刷新」 button of the update toast). `registerServiceWorker()` listens to `updatefound`
  (`statechange === 'installed'` while a controller exists) and `controllerchange`, shows
  「发现新版本，刷新后生效」, and calls `registration.update()` when the tab becomes visible.
  An uncontrolled first load never shows the toast.
- Never register `sw.js?v=<version>`: that pins the browser's update check to the old URL and
  the update would never be noticed.
- `version.json` (app/version/releases from CHANGELOG) is **network-only** in the SW; when its
  version is newer than `APP_VERSION` the footer version chip gets a dot and the same
  「发现新版本」 toast is offered. The version chip opens the 「版本历史记录」 dialog (#changelogDialog), which renders releases[].entries in the 「新增／改进／修正：功能／界面 - 描述」 style with the full release date in year-month-day order (e.g. 「2025年3月8日」).
- V3: `userBusy()` (an open `<dialog>` or a running OCR) suppresses the toast/reload; the offer
  is queued (`pendingUpdateOffer`) and flushed on dialog `close` / OCR end. A reload requested
  mid-edit keeps the draft and asks the user to finish first.

## Storage schema & migration (V6)

- `final-exam-schedule-schema` (a number) marks the schema of the stored exam list. Absent → legacy
  data from before the marker: loads normally (normalizeExam absorbs shape drift), and the marker
  is written as `1` on the next save — no data rewrite.
- A stored schema NEWER than `SCHEMA_VERSION` → **read-only**: banner + toast explain why, add /
  bulk / import entries refuse to open, and `saveExams()` never overwrites (a newer release may
  have added fields). `migrateSchema(from)` is the hook for future breaking migrations.
- Backup JSON still uses its own `version` field (schema 2) validated by `parseBackupText`.

## Storage keys

| Key | Owner |
| --- | --- |
| `final-exam-schedule-v2` | exam array |
| `final-exam-schedule-v1` | legacy data read once for migration |
| `final-exam-schedule-theme` | `light` / `dark` / `system` |
| `final-exam-schedule-remind` | `on` / `off` |
| `final-exam-schedule-reminded` | map of fired reminders |

Keys keep the historical `final-exam-schedule-*` prefix so existing users do not lose data.

## Constants worth knowing

`APP_VERSION` (top of script), `STORAGE_KEY`, `DEFAULT_EXAMS` (sample data),
`OCR_VERSION` / `OCR_CDN` / `OCR_WORKER_PATH` / `OCR_CORE_PATH` / `OCR_LANG_PATH`,
`BACKUP_APP`, `APP_NAME` / `BASE_TITLE`, `ICS_TZ`.

## Tests

Pure helpers are unit-tested in Node (`npm run test:unit` → `node --test tests/unit/*.test.mjs`,
**127 tests**, no browser: `announcements` / `bulk` / `edge` / `feed` / `format` / `helpers` / `ics` /
`ocr-csv` / `reminders`). `tests/run-unit.mjs` evaluates `src/js/*.js` against a small DOM stub and
reads `window.__examSchedulePure` (installed by `src/js/22-test-hooks.js`).

### Browser suites (23)

| Suite | Covers |
| --- | --- |
| `cdp-test.mjs` | Baseline: cards, search, filters, stats, title countdown |
| `cdp-test-phase1/2/3/4.mjs` | Add/edit/bulk/ICS/backup/print, term + notes, layout at 320–1440, naming |
| `cdp-test-edit.mjs`, `cdp-test-datefield.mjs`, `cdp-test-segment.mjs` | Form editing, date field, segmented controls |
| `cdp-test-filterpanel.mjs`, `cdp-test-status.mjs`, `cdp-test-statusfilter.mjs`, `cdp-test-term-select.mjs` | Filter sheet, status rules, term select (category order U3), placeholder fit (U2/U6) |
| `cdp-test-calendar-bars.mjs`, `cdp-test-visual.mjs`, `cdp-test-theme.mjs`, `cdp-test-ia.mjs` | Calendar bars, screenshots, light/dark theming, IA (footer groups) |
| `cdp-test-v2.mjs`, `cdp-test-v110.mjs`, `cdp-test-v140.mjs`, `cdp-test-v150.mjs` | Version-specific behaviour: v2 → v1.6.0 (announcements, feed, read-only, update dialog) |
| `cdp-test-sw-update.mjs`, `cdp-test-axe.mjs` | Service-worker update flow over local http; axe-core accessibility gate |
| `cdp-test-ocr.mjs` | OCR import (needs network: jsDelivr + model) |

`tests/cdp-test-*.mjs` are standalone scripts: each connects to a Chromium DevTools endpoint
(provided by `tests/harness.mjs`), drives the real page and prints `PASS/FAIL` lines plus a
`SUMMARY: n/m passed` line. `tests/run-all.mjs` runs them all; `npm run lint` runs the static
checks. See `CONTRIBUTING.md`.

### Module → test suite map (G5)

Every `src/js/*.js` module maps to the suites that would catch a regression in it (plus the unit
tests where the module has pure helpers). Use this when changing a module — run the listed suites
first, then the full `npm test`.

| Module (`src/js/`) | Browser suites that cover it | Unit tests (`tests/unit/`) |
| --- | --- | --- |
| `01-constants.js` | all (shared constants), `cdp-test-v2`, `cdp-test-v150` (version/keys) | `helpers`, `format` |
| `02-helpers.js` | `cdp-test`, `cdp-test-edit`, `cdp-test-v110` (storage / dedupe helpers) | `helpers`, `edge` |
| `03-state.js` | `cdp-test`, `cdp-test-phase2/3/4`, `cdp-test-v150` (read-only), `cdp-test-v140` (version) | `helpers`, `edge` |
| `04-format.js` | `cdp-test`, `cdp-test-phase3/4`, `cdp-test-calendar-bars` | `format` |
| `05-query.js` | `cdp-test`, `cdp-test-filterpanel`, `cdp-test-statusfilter` | `helpers` |
| `06-templates.js` | `cdp-test`, `cdp-test-edit`, `cdp-test-status` | `helpers` |
| `07-render.js` | `cdp-test`, `cdp-test-phase3/4`, `cdp-test-calendar-bars`, `cdp-test-visual` | `format`, `helpers` |
| `08-search-filter.js` | `cdp-test`, `cdp-test-filterpanel`, `cdp-test-edit`, `cdp-test-ia` | `helpers` |
| `09-calendar-nav.js` | `cdp-test-calendar-bars`, `cdp-test-phase4` | `format` |
| `10-list-actions.js` | `cdp-test`, `cdp-test-edit`, `cdp-test-status`, `cdp-test-v150` (read-only guards) | `helpers` |
| `11-add-dialog.js` | `cdp-test-edit`, `cdp-test-phase3/4`, `cdp-test-term-select`, `cdp-test-ia` | `helpers`, `format` |
| `12-ocr.js` | `cdp-test-ocr` (network), `cdp-test-v2`, `cdp-test-v150` (read-only) | `ocr-csv` |
| `13-datefield.js` | `cdp-test-datefield`, `cdp-test-edit`, `cdp-test-phase3` | `format`, `edge` |
| `14-delete-confirm.js` | `cdp-test`, `cdp-test-phase4` | `helpers` |
| `15-backup.js` | `cdp-test-v2`, `cdp-test-v110`, `cdp-test-v150` (read-only), `cdp-test-phase2` | `bulk`, `edge` |
| `16-bulk-import.js` | `cdp-test-phase2`, `cdp-test-ia`, `cdp-test-term-select`, `cdp-test-v150` | `bulk`, `ocr-csv` |
| `17-ics-reminders.js` | `cdp-test-phase2`, `cdp-test-v110` (toast/sync), `cdp-test-v150` | `ics`, `reminders` |
| `18-status.js` | `cdp-test-status`, `cdp-test-statusfilter`, `cdp-test-phase3`, `cdp-test-v150` (read-only) | `helpers` |
| `19-toast.js` | `cdp-test`, `cdp-test-v110` (storage toast), `cdp-test-v140` (update toast) | `helpers` |
| `20-appearance.js` | `cdp-test-theme`, `cdp-test-visual`, `cdp-test-phase4` | `helpers` |
| `21-init.js` | `cdp-test`, `cdp-test-sw-update`, `cdp-test-v140` (update offer), `cdp-test-v150` | `helpers` |
| `22-test-hooks.js` | `cdp-test-v150` (pure hooks used by `run-unit`) | all unit files (via `run-unit`) |
| `23-changelog.js` | `cdp-test-v140` (版本历史记录), `cdp-test-v150` (file:// fallback), `cdp-test-v2` | `announcements` |
| `24-feed.js` | `cdp-test-v150` (日历订阅 dialog) | `feed` |

Every suite freezes the page clock at **2026-12-26 10:00** (a `Date` shim injected with
`Page.addScriptToEvaluateOnNewDocument`); Node-side expectations use `TEST_NOW` / `testDateKey()`
from `tests/harness.mjs` so suites never depend on the wall clock. `tests/cdp-test-v110.mjs`
covers the 1.1.0 behaviour (relative sample data, storage-failure toast, cross-tab sync, search
debounce, OCR SRI/offline-PWA guards) and the 1.2.0 draft guards (unsaved cancel/Esc/backdrop,
overwrite confirmation).

## Repository layout

| Path | Purpose |
| --- | --- |
| `index.html` | The whole application: inline CSS + JS, sample data, `APP_VERSION` |
| `src/` | The hand-maintained source: `shell/*.html`, `styles/*.css`, `js/*.js` (see top of this file) |
| `scripts/build.mjs` | Concatenates `src/` into `index.html` (byte-stable); `--check` fails when stale |
| `scripts/make-version.mjs` | Writes `version.json` (ALL releases from CHANGELOG + `docs/announcements.json` entries, newest first — no "latest N" cut-off) for the 版本历史记录 dialog and the newer-build dot |
| `tests/unit/*.test.mjs`, `tests/run-unit.mjs` | Node unit tests for pure helpers (DOM-stub loader, no browser) |
| `version.json` | Release feed served next to `index.html` (never cached by the service worker) |
| `docs/announcements.json` | Per-version Chinese entry arrays in the 「新增／改进／修正：功能／界面 - 描述」 style (source for `version.json` releases[].entries; 更新公告写作规范 in CONTRIBUTING) |
| `feed/exams.json`, `feed/timetable.ics` | Optional calendar-subscription template → static feed (L3); template is OFF by default (`enabled:false` → empty calendar); built by `scripts/make-feed.mjs`, refreshed by `.github/workflows/feed.yml` |
| `scripts/make-feed.mjs` | `feed/exams.json` → `feed/timetable.ics` (RFC 5545, Asia/Shanghai, VALARM); `--check` verifies freshness |
| `scripts/lint.mjs` | Zero-dependency static gate: script syntax, unique ids, ARIA references, no debug leftovers, SPDX + version consistency, and release/ freshness (committed html + SHA256SUMS match `index.html`) |
| `scripts/make-screenshots.mjs` | Rebuilds `docs/screenshots/*.png` from sample data with a frozen clock (`Emulation.setTimezoneOverride` + a `Date` shim) |
| `scripts/make-release.mjs` | Writes `release/exam-schedule-v<version>.html`, a reproducible `.zip` (own zip writer + `node:zlib`) and `SHA256SUMS.txt`; refuses to run when `APP_VERSION`, `package.json` and `CHANGELOG.md` disagree |
| `scripts/gen-ocr-fixtures.mjs` | Draws the four OCR fixture images in `tests/fixtures/` with a headless canvas |
| `tests/harness.mjs` | Resolves paths, seeds `tests/out`, locates/starts a headless Chromium, exposes the DevTools endpoint; `makeReloadSafeEv(rawEv)` wraps a page evaluator so `location.reload()` waits for the fresh document to finish `init()` instead of sleeping a fixed time |
| `tests/cdp-client.mjs` | Shared DevTools client: connects to the page target, tracks pending calls, collects `errors`, exposes `send` / `waitEvent` / `ev` and the frozen clock (`CLOCK_SHIM_SOURCE` / `FROZEN_NOW`) |
| `tests/cdp-test-sw-update.mjs` | Serves a simulated release over a local http origin and checks V1/V2: new BUILD_VERSION → reload lands on new HTML → update toast → 刷新 → new worker, old caches dropped, user data kept |
| `tests/cdp-test-axe.mjs` + `tests/vendor/axe.min.js` | Accessibility gate with vendored axe-core 4.10.2 (no network): home, filter panel, add sheet, bulk sheet, print, dark add sheet — no serious/critical violations |
| `.editorconfig` | Editor defaults matching `.gitattributes` (LF, 2-space indent, trim trailing whitespace) |
| `tests/run-all.mjs` | Runs every suite (OCR is opt-in via `--ocr`), aggregates `SUMMARY` lines, exits non-zero on failure |
| `manifest.webmanifest`, `sw.js`, `docs/icons/` | PWA: installable shell + offline cache. `index.html` injects the manifest link and registers the worker only on http(s); `file://` never touches them |
| `scripts/gen-pwa-icons.mjs` | Draws the four PWA icons from the same indigo calendar glyph as the favicon |
| `.github/workflows/ci.yml` | Lint + offline suites on push/PR; uploads `tests/out` on failure |
| `.github/workflows/pages.yml` | Lint, then publish `index.html` to GitHub Pages from `main` |
| `.github/workflows/release.yml` | On `v*.*.*` tags: lint, rebuild release artifacts, verify tag == `package.json`, create the GitHub Release |

The release zip is deterministic: entries are written in a fixed order with a fixed timestamp
(the release date from `CHANGELOG.md`) and fixed deflate level, so rebuilding the same sources
with the same Node/zlib release yields the same SHA-256.

