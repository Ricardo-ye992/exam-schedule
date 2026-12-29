# Contributing to Exam Schedule

Thanks for helping! This project is deliberately small: **one HTML file delivered to users,
zero runtime dependencies, zero bundler**. Please keep that spirit.

## Ground rules

1. **No runtime dependencies, no bundler.** The delivered artifact is `index.html`
   and must keep working from `file://`. Since v1.4.0 `index.html` is built from `src/`
   by `scripts/build.mjs` (plain concatenation, no dependencies) — edit `src/`, run
   `npm run build`, commit both. Don't add frameworks, bundlers, or CDN
   scripts (the OCR loader is the only allowed external fetch and its versions are pinned).
2. **No real exam data.** Use the sample data (`示例课程甲/乙/丙`, `示例楼 101`…) or
   clearly fictional names in code, tests, fixtures, issues and screenshots. Never
   commit a real timetable, student number, name or screenshot of a real notice.
3. **Keep it local-first.** No analytics, no network calls other than the pinned OCR assets,
   no accounts.
4. **All user-visible text goes through `esc()`** before it is injected into HTML;
   all parsed dates/strings must be validated, never `eval`ed.
5. **Don't break the status rules.** Reaching the deadline completes and locks an exam;
   manual changes after locking must be refused; moving a locked exam to the future
   reactivates it. These rules are covered by tests — update them only if the rule itself changes.

## Local workflow

Requirements: Node.js ≥ 22, and any Chromium-based browser (Edge or Chrome).

```bash
npm run build         # src/ -> index.html (build:check only verifies)
npm run lint          # static checks (syntax, ids, ARIA refs, debug leftovers, version, src == index.html)
npm run test:unit     # pure-function unit tests (node --test, no browser)
npm test              # all offline browser suites
npm run test:ocr      # include the OCR suite (needs network for jsDelivr)
npm run test:one ia   # run one suite by filename fragment
npm run version       # regenerate version.json from CHANGELOG.md
npm run screenshots   # regenerate docs/screenshots/ from sample data + a fixed clock
npm run release       # rebuild release/ (single HTML + zip + SHA256SUMS.txt)
```

No `npm install` is needed. `tests/harness.mjs` finds and starts a headless browser
for you; set `BROWSER_PATH` to point at a specific binary, or `CDP_ENDPOINT` to reuse a
running DevTools endpoint (default `http://127.0.0.1:9334`).

## Releasing

1. Bump `version` in `package.json`, `APP_VERSION` in `src/js/01-constants.js`, `BUILD_VERSION`
   in `sw.js` and the top section of `CHANGELOG.md` together; **write the user-facing
   announcement for that version in `docs/announcements.json`** (see «更新公告写作规范» below);
   then `npm run build` and `npm run version` (`npm run lint` fails if any of them disagree).
2. `npm run screenshots` if the UI changed; `npm run release` to rebuild `release/`.
3. Commit, then `git tag -a vX.Y.Z -m "Exam Schedule vX.Y.Z"` and push the tag. The
   `Release` workflow rebuilds the artifacts on a clean machine, checks that the tag
   matches `package.json`, and creates the GitHub Release with `SHA256SUMS.txt`.
4. Pushing `main` also deploys `index.html` to GitHub Pages via `pages.yml` (enable
   Pages → Source: GitHub Actions once in the repository settings).

## 更新公告写作规范（docs/announcements.json）

应用里的「版本历史记录」弹窗给**用户**看，不是给开发者看的。每个版本在 `docs/announcements.json`
里写一个条目数组（键是版本号），由 `scripts/make-version.mjs` 并入 `version.json` 的
`releases[].entries`，弹窗按下面的样式展示；逐条的技术记录留在 `CHANGELOG.md`，弹窗底部只给一个链接。

**样式（固定，来自参考图）：**

```
版本历史记录

9.56                                   2 周前
新增：功能 - 宽屏自适应多列开关（设置>界面与交互>列表设置）
改进：功能 - 评论、回帖等展开页面适配圆角卡片与液态玻璃效果
修正：功能 - 从手机号登录切换至账号密码登录时卡屏的问题
```

- 版本号在左、相对时间（今天 / 昨天 / N 天前 / N 周前 / N 个月前 / N 年前）在右，由页面按日期自动算。
- 条目格式必须是：`新增|改进|修正：功能|界面 - 描述`（全角冒号、空格、半角连字符、空格）。
- 条目按 **新增 → 改进 → 修正** 的顺序排列，组与组之间留空；同组内一行一条。

**写作要求：**

1. **面向用户、只写中文**。项目只面向中国大学生，公告不写英文、不做双语。
2. **一行说清一件事**：每条以「新增／改进／修正：功能／界面 - 」开头，后面写用户能感知到的变化，
   不超过约 40 字，句末不加句号；不要逐条罗列细碎改动（例如只改测试、只改文档的不写）。
3. **不要出现内部编号、分类或项目术语**：不写 U1 / L1 / M1 / V1 这类清单编号，不写函数名、文件名、
   脚本名、测试名，也不写「零依赖构建」「axe」「SW 版本化」「SRI」这类开发术语。
4. **不要直接搬运 CHANGELOG 条目**：用自己的话重写，不复制英文条目，也不照抄中文技术描述。
5. **只讲用户能感知到的变化**：不写「更新说明现在面向普通用户来写」这类关于说明本身的话——那不是用户得到的变化。
6. `npm run version` 会拒收不符合条目格式、顺序不对、单条过长（> 90 字）、缺少当前版本条目、含内部编号/术语或
   文件名的内容；`npm run lint` 也会校验 `version.json` 与 `docs/announcements.json` 一致。

### Where things live

Source is in `src/` (`shell/`, `styles/`, `js/`); `index.html` is their concatenation.
The script is one IIFE split by `/* ---------------- Section ---------------- */` banners:

- **Constants & initial exam data** — storage keys, sample data, `APP_VERSION`
- **Small helpers** — `$`, `$$`, `icon()`, `esc()`, date helpers
- **State & storage** — `state`, `loadExams`, `saveExams`, `persistExams`
- **Templates** — `examCardTemplate`, `dayTemplate`, `emptyStateTemplate`
- **Renderers** — `renderList`, `renderSummary`, `renderCalendar`, `renderNext`, `renderLegend`
- **Search & filter** — `updateFilterTrigger`, `applyFilters`, `resetFilters`, `clearFilterState`
- **Add / edit dialog** — form validation, OCR prefill, `commitExam`
- **OCR import** — Tesseract loading and text parsing
- **Bulk import** — CSV / ICS parsing, preview, `importBulkSelected`
- **Backup, calendar export, reminders** — `downloadBlob`, `readTextFile`, `buildIcs`, `syncReminders`
- **Theme, today label, init()**

Prefer editing existing section helpers over adding new top-level globals.

## Pull requests

- One concern per PR; describe **what changed**, **why**, and **which tests cover it**.
- Run `npm run build:check && npm run lint && npm run test:unit && npm test` before opening; CI runs the same.
- New behaviour needs a test in `tests/` (follow the existing `cdp-test-*.mjs` style:
  `check(name, cond, detail)` lines and a final `SUMMARY`).
- UI changes: attach before/after screenshots (light and dark) with sample data only.
- Keep the existing copy in Chinese; if you add strings, match the tone of nearby text.

## Issues

- Use the issue templates; include browser + `APP_VERSION` (bottom of the 「数据与工具」 panel).
- **Redact before posting**: replace real course names, rooms, student numbers and names, or
  better, export a backup from the sample data instead.
- Bug reports ideally include: steps, expected, actual, console errors, and whether the
  data was imported via backup/CSV/OCR.

## Security

Please don't open a public issue for anything that could expose user data. See
[SECURITY.md](SECURITY.md).
