# Exam Schedule

> 一个**单文件、本地优先**的考试时间表 / 考试安排：双击 HTML 就能用，数据只保存在你自己的浏览器里——没有账号、没有后端、没有广告、没有统计上报。

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-1.8.0-informational)](CHANGELOG.md)
[![No dependencies](https://img.shields.io/badge/runtime-zero%20dependencies-brightgreen)](THIRD-PARTY-NOTICES.md)

中文 · [English summary ↓](#english-summary) · **在线体验**：<https://ricardo-ye992.github.io/exam-schedule/>（可「添加到主屏幕」离线使用）

![桌面端浅色](docs/screenshots/desktop-light.png)

---

## 为什么做这个

对大学生来说，期中/期末考试时，考试信息散在教务系统通知、班级群截图、PDF 里：时间、教室、开卷还是闭卷，总要翻聊天记录确认。Exam Schedule 把这些收进一个本地文件：

- **打开就能看**：按时间从早到晚，今天考什么、下一场还有几天一眼可见；
- **不装 App**：一个 `.html` 文件；手机、电脑都能开；
- **不丢数据**：一键导出/导入 JSON 备份，也能导出 `.ics` 进系统日历；
- **不上传**：除「从图片识别」首次需联网下载 OCR 模型外，全程离线。

## 功能

| 模块 | 能做什么 |
| --- | --- |
| 录入 | 打开「添加考试」：手动填写，或用顶部的**从图片识别**（本地 OCR，识别后预填表单，人工确认）与**批量导入**（粘贴 CSV/表格文本或读取 `.csv` / `.txt` / `.ics`，预览勾选后一次加入）；空列表里也有批量导入入口 |
| 查看 | 左侧**月历**：每天以纵向堆叠的小横条表示考试，按时长定宽、按类型着色，超过 3 场折叠为 `+N`；右侧**时间线**按日期分组展示卡片 |
| 搜索与筛选 | 搜索课程名、考试类型、地点或备注（命中处高亮）；按 `/` 聚焦搜索、按 `n` 打开添加弹窗；筛选面板分三组：**学期**（硬性分类）、**考试类型**（开卷/闭卷/汇报）、**完成状态**（未完成/已完成），可与搜索叠加；已生效条件以标签显示，可逐个移除或一键重置 |
| 统计 | 结果栏显示当前列表的已完成 / 未完成与三种类型数量 |
| 状态 | 到期自动变为「已完成」并**锁定**，此后不可手动改回；未到期可手动标记；锁定后如改期到未来，会自动恢复为「未完成」以便纠错 |
| 防错 | 添加/修改时检测**重复**（同课程同时间）与**时间冲突**（区间重叠），弹窗让你选择返回修改或仍然保存 |
| 提醒 | 页脚「日历与提醒」：开启页面提醒（到点系统通知 + 页内提示）；可选档位：提前 3 天 / 24 小时 / 1 小时 / 30 分钟（24h 与 1h 固定开启，3 天与 30 分钟可选并记住）；导出 `.ics` 按所选档位写入 `VALARM`；标签页标题显示倒计时 |
| 数据 | JSON 备份导出/导入（合并或覆盖）；删除后 5 秒内可撤销；打印 / 存为 PDF（黑白高对比版式） |
| 外观 | 浅色 / 深色 / 跟随系统；响应式，适配 320px 到宽屏 |
| 安装 | 作为 **PWA** 添加到手机主屏幕，独立窗口打开；Service Worker 缓存应用外壳，断网也能打开（`file://` 双击使用不受影响，也不会加载该能力）。**升级**：已安装的 PWA 在刷新或回到页面时会发现新版本，弹出「发现新版本，刷新后生效」点击刷新即可；数据保存在本机浏览器，不随升级丢失 |
| 版本历史记录 | 页脚版本号可点开**版本历史记录**（按版本列出 新增／改进／修正：功能／界面 - 描述，右侧显示「2026年12月29日」式完整日期）；`version.json` 比当前版本新时版本号旁出现红点并提示刷新；正在编辑或识别时不会打断，结束后再提示 |
| 日历订阅 | 页脚「日历订阅」可查看订阅地址：在仓库里把 `feed/exams.json` 的 `enabled` 设为 `true` 后发布，手机/电脑日历可用该地址自动刷新考试安排；**默认关闭**（关闭时发布的日历不含任何考试），且订阅地址是公开的，请只填写可公开的内容 |

### 截图

| 深色 | 移动端 |
| --- | --- |
| ![深色](docs/screenshots/desktop-dark.png) | ![移动端](docs/screenshots/mobile-390.png) |

| 筛选面板 | 批量导入 |
| --- | --- |
| ![筛选](docs/screenshots/filter-panel.png) | ![批量导入](docs/screenshots/bulk-import.png) |

更多见 [`docs/screenshots/`](docs/screenshots)。

## 快速开始

**方式一（最快）**：下载仓库里的 [`index.html`](index.html)，双击用浏览器打开。

> **下载版不会自动更新。** 单文件是快照：想获取新版请回到在线体验页 <https://ricardo-ye992.github.io/exam-schedule/>（自动检测新版，页面底部「版本历史记录」可查看每次更新）或 [Releases](https://github.com/Ricardo-ye992/exam-schedule/releases) 重新下载；你自己的考试数据保存在本机浏览器里，重新下载后照常可用（升级前建议先导出备份）。

**方式二（本地服务）**：

```bash
git clone https://github.com/Ricardo-ye992/exam-schedule.git
cd exam-schedule
# 任选其一
python -m http.server 8080     # 然后打开 http://localhost:8080
npx serve .
```

不需要安装依赖，没有构建步骤。首次打开会看到三条**示例数据**（示例课程甲/乙/丙），可直接改成自己的考试，或删除后从零开始。

> 小技巧：导出 `.ics` 后导入手机日历，就能在锁屏上收到提醒；页面提醒只在标签页打开时生效（浏览器限制），所以长期提醒推荐用 `.ics`。

## 数据与隐私

**数据存在哪？** 全部在浏览器的 `localStorage`（键名如下），不上传任何服务器。

| 键 | 内容 |
| --- | --- |
| `final-exam-schedule-v2` | 全部考试（JSON 数组） |
| `final-exam-schedule-theme` | 外观偏好：`light` / `dark` / `system` |
| `final-exam-schedule-remind` | 页面提醒开关：`on` / `off` |
| `final-exam-schedule-reminded` | 已提醒记录，用于避免重复提醒 |

> 旧版本（`final-exam-schedule-v1`）的数据会在首次打开时自动迁移，只保留你自己添加的考试。

**什么时候会联网？** 只有**首次点击「从图片识别」**时，浏览器会从 jsDelivr 下载 Tesseract.js 引擎与简体中文模型（约 5.6 MB，版本锁定 `7.0.0`，详见 [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)）。图片只在本地 canvas 上处理，不会离开你的电脑。除此之外，页面不发任何请求（没有统计、没有字体、没有 CDN 脚本）。

**数据会丢吗？** 清除浏览器站点数据、换设备、重装系统都会让 `localStorage` 清空。请用「数据与工具 → 备份与恢复 → 导出备份」定期备份（`Exam-Schedule-备份-YYYY-MM-DD.json`）。

## 导入导出格式

### 批量导入（CSV / TSV / 纯文本）

每行一场考试，列顺序不限，带表头时会按表头识别；支持逗号、制表符、中文逗号、分号、空格分隔：

```csv
课程名称,考试日期,开始时间,结束时间,考试地点,考试类型,学期,备注
示例课程甲,2027-01-05,19:00,21:00,示例楼 101,闭卷,2026-2027 秋,可带计算器
```

- 可识别表头（同义词）：课程名称 / 考试课程 / 课程 / 科目；考试日期 / 日期；开始时间 / 结束时间；考试地点 / 地点 / 考场；考试类型 / 类型 / 考核方式；学期；备注
- 不带表头时按内容自动判断（日期、时间、类型、学期、地点）
- 也支持读入 `.ics` 文件，或粘贴本应用导出的 `.ics` 做往返导入
- 与现有考试完全相同的条目会标为「重复，跳过」并默认不勾选

### 备份 JSON（`version: 2`）

```json
{
  "app": "exam-schedule",
  "version": 2,
  "exportedAt": "2026-12-26T00:00:00.000Z",
  "exams": [
    { "id": "…", "course": "示例课程甲", "datetime": "2027-01-05T19:00", "endTime": "21:00",
      "location": "示例楼 101", "type": "闭卷", "status": "pending", "manual": false,
      "locked": false, "term": "2026-2027 秋", "notes": "" }
  ]
}
```

> 备份里的 `version` 是**数据结构版本**，与应用版本号（`package.json` 的 `version`）无关。

### 日历文件（`.ics`）

- 仅导出**未完成且未锁定**、尚未结束的考试；每场含两个闹钟：提前 24 小时、提前 1 小时
- `UID` 形如 `<考试id>@exam-schedule.local`，时区固定 `Asia/Shanghai`
- 描述里包含考试类型、地点、时间、学期与备注

## 常见问题（FAQ）

**Q：我的数据会被上传吗？**

不会。没有后端、没有统计、没有账号。唯一的外部请求是首次 OCR 时下载识别引擎与中文模型（从 jsDelivr）。

**Q：换电脑 / 换手机，怎么迁移数据？**

在旧设备「数据与工具 → 导出备份」，把 `.json` 文件发到新设备，再「导入备份」→ 选择合并或覆盖。

**Q：为什么提醒有时候不弹？**

页面提醒依赖浏览器通知权限，且**只在本页面（或标签页）打开时**才能触发；浏览器最小化到后台时定时器会被节流。需要长期可靠的提醒，请用「导出日历 (.ics)」导入手机日历。

**Q：为什么到期后状态改不回去了？**

这是有意的规则：到达截止时间后状态自动变为「已完成」并锁定，避免误改历史记录。如果考试**改期到了未来**，在修改里把时间改晚，保存后会自动恢复为「未完成」。

**Q：支持哪些浏览器？**

近两年的 Chrome / Edge / Firefox / Safari。使用了 `dialog`、`<input type="date">` 等现代标准。

**Q：只能在中文环境用吗？**

目前界面是简体中文，未做多语言。

**Q：为什么是单个大文件，不拆成工程？**

「下载一个文件就能用」是核心定位：没有构建、没有依赖、可以直接 `file://` 打开。仓库里有 **23 套浏览器测试**（离线 22 套约 480 项断言，`npm test` 输出为准；另 1 套 OCR 需联网，`npm run test:ocr`）、**127 条纯函数单测**（`npm run test:unit`）与静态检查（`npm run lint`）来保证质量。

## 关键词与适用场景

- 适合：**大学生**的个人**考试时间表 / 考试安排**——**期末考试**、期中考试、四六级、课程结课考试等的日程整理、**考试提醒**与**考试日历**导出。
- 常见说法：考试时间表、考试安排、期末考试安排、考试倒计时、考试日历（.ics）、拍照识别考试通知、批量导入考试、考试冲突检测。
- 不是：课程表 / 周课表、网课、成绩查询、教务系统爬取。

## 开发与测试

需要 Node.js ≥ 22，以及任意基于 Chromium 的浏览器（Edge / Chrome）。无需 `npm install`。

```bash
npm run lint          # 静态检查：脚本语法、id 唯一、ARIA 引用、无调试残留、版本一致、发布件未过期、src/ 与 index.html 一致
npm run test:unit     # 纯函数单测（node --test，无需浏览器，约 0.6 s）
npm run feed          # 由 feed/exams.json 生成 feed/timetable.ics（默认 enabled=false，不含考试）
npm run build         # 从 src/ 重新生成 index.html（npm run build:check 只校验）
npm test              # 跑全部离线浏览器测试（不含 OCR）
npm run test:ocr      # 额外跑 OCR 测试（需要联网加载模型）
npm run test:one ia   # 只跑文件名包含 ia 的套件
npm run screenshots   # 用示例数据 + 固定时钟重新生成 docs/screenshots/
npm run release       # 生成 release/ 下的单文件、zip 与 SHA256SUMS.txt
```

- 测试脚本位于 [`tests/`](tests/)，使用 Chrome DevTools Protocol 驱动真实页面；`tests/harness.mjs` 会自动寻找并启动无头浏览器（可用 `BROWSER_PATH` 指定，`CDP_ENDPOINT` 指定已运行的调试端口）。
- 带界面的调试：先以 `--remote-debugging-port=9334` 启动浏览器，再运行测试即可复用。
- 截图生成：`npm run screenshots`（使用示例数据，浅/深色与移动端）。

### 发布

| 产物 | 说明 |
| --- | --- |
| `release/exam-schedule-v1.8.0.html` | 与 `index.html` 相同的单文件，可直接下载使用 |
| `release/exam-schedule-v1.8.0.zip` | 单文件 + manifest / sw.js / version.json / 图标 + README / LICENSE / CHANGELOG / 第三方声明 / 架构文档 |
| `release/SHA256SUMS.txt` | 上述两个文件的 SHA-256，可 `sha256sum -c SHA256SUMS.txt` 校验 |

- 发布脚本会先校验 `index.html` 的 SPDX 头、`APP_VERSION` 与 `CHANGELOG.md` 版本一致，不一致直接失败；
- zip 的文件顺序、时间戳（取 CHANGELOG 里的发布日期）与压缩参数固定：同一源码、同一 Node 版本下重复构建，哈希一致；
- Pages 部署会同时发布 `manifest.webmanifest`、`sw.js` 与 `docs/icons/`，在线访问时可安装为 PWA；
- 推送 `v*.*.*` 标签时，[`release.yml`](.github/workflows/release.yml) 会自动重建这些产物并创建 GitHub Release；`main` 分支推送时 [`pages.yml`](.github/workflows/pages.yml) 会把 `index.html` 部署到 GitHub Pages。

- 源码在 `src/`：`src/shell/*.html`（页面骨架）、`src/styles/*.css`（按区域 8 个文件）、`src/js/*.js`（按功能 24 个文件）；`npm run build` 把它们拼成仓库根的 `index.html`（单文件产物，提交在库里）；`version.json` 由 `npm run version` 用 `docs/announcements.json` 的中文条目（`新增／改进／修正：功能／界面 - 描述`）生成；订阅日历由 `npm run feed` 从 `feed/exams.json` 生成到 `feed/timetable.ics`。

更多见 [`CONTRIBUTING.md`](CONTRIBUTING.md) 与 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。

## 已知限制

- 界面仅简体中文；无云同步 / 多设备自动同步（设计如此，可用备份迁移）
- 页面提醒需保持标签页打开；不支持后台驻留
- OCR 首次需要网络下载模型（约 5.6 MB），识别效果依赖图片清晰度
- 单文件约 188 KB（未压缩）；图标为内联 SVG
- 不抓取教务系统，不提供课程表 / 周课表功能
- 下载的单文件（`file://`）不自动更新：没有 Service Worker / 在线检查，需自行重新下载新版；在线体验页（Pages）才有「发现新版本」提示与自动更新检查

## 许可证

[MIT](LICENSE) © 2026 Exam Schedule contributors

第三方依赖与素材说明见 [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)。界面布局参考了 Apple Human Interface Guidelines 的交互惯例，但项目与 Apple 无关，未包含任何 Apple 素材。

---

## English summary

**Exam Schedule** is a single-file, local-first exam timetable for students. Download `index.html`, open it in a browser, and you are done — no install, no build, no account, no backend, no analytics.

What it does:

- **Capture** exams by hand, from an exam-notice photo (on-device OCR via Tesseract.js, loaded on demand), or by bulk import (CSV / TSV / plain text / `.ics`, with preview and duplicate skipping).
- **View** them on a timeline sorted by date, plus a sidebar month calendar where each exam is a small stacked bar (width = duration, colour = exam type).
- **Find** with search and a filter panel (term, exam type, completion status) that combine with each other; active filters appear as removable chips.
- **Stay on top** with due-date auto-completion and locking, duplicate/conflict detection, a page reminder (Notification + in-page toast) and an `.ics` export with 24 h / 1 h alarms, plus a countdown in the tab title.
- **Own the data**: everything lives in `localStorage`; JSON backup export/import (merge or overwrite), 5-second undo on delete, and a clean print / PDF layout.
- **Adapt** to light, dark or system appearance and to screens from 320 px to desktop.

The only network request in the whole app is the first OCR run, which fetches Tesseract.js 7.0.0 and the Simplified Chinese model from jsDelivr (pinned versions, see `THIRD-PARTY-NOTICES.md`). No telemetry, no remote fonts, no third-party scripts otherwise.

Testing: 23 browser suites driven over the Chrome DevTools Protocol (22 offline, ~480 assertions; `npm test` prints the current counts; the 23rd is the OCR suite, `npm run test:ocr`, which needs network) plus 127 pure-function unit tests (`npm run test:unit`) and a zero-dependency static lint (`npm run lint`). Requires Node.js ≥ 22 and a Chromium-based browser; `tests/harness.mjs` launches a headless browser for you.

Known limits: Simplified Chinese UI only, reminders only fire while a tab is open, OCR needs a one-time network fetch, and the app is intentionally a single HTML file rather than a bundled project.

Licensed under MIT. Screenshots and more details are above; issues and pull requests are welcome.
