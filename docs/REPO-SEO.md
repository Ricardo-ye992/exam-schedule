# 仓库中文关键词覆盖评估（让中文用户搜得到 Exam Schedule）

> 评估日期：2026-12-29 ｜ 评估对象：`Ricardo-ye992/exam-schedule`（v1.5.3）
> 结论摘要：**仓库元数据（GitHub About 的 description / topics）目前全是英文**，而 GitHub 的仓库搜索在
> 不写 `in:` 时**只查 name、description、topics 三处**，其中 **topics 不能填中文**（只允许小写字母、数字、
> 连字符）。因此中文用户用「考试时间表」「考试安排」「期末考试」搜不到这个仓库。**最有效的改动是
> GitHub About 的 Description 加入带空格分隔的中文关键词**，其次是在 README 顶部与开场段落自然出现这些词。

---

## 一、先说结论：为什么现在中文搜不到

已核对 GitHub 文档与官方行为：

| 事实 | 依据 |
| --- | --- |
| 仓库搜索默认只查 **name + description + topics**，不查 README | GitHub Docs › Searching for repositories：*When you omit the qualifier, only the repository name, description, and topics are searched.* 要看 README 必须显式写 `in:readme` |
| **topics 只能是小写字母、数字、连字符**，≤50 字符，最多 20 个 | GitHub Docs › Classifying your repository with topics |
| GitHub 会把**一连串中文当成一个词**；要命中就要**用空格把关键词隔开** | 例如写「期末考试时间表」只能整体匹配；写成「期末 考试 时间表」才能被单个词搜到 |
| 本仓库现状 | About description 是纯英文（174 字符）；topics 7 个全是英文；README 有中文但 GitHub 默认搜索不读 README |

实测（GitHub Search API）：

- `考试时间表` → 53 个仓库，本仓库不在前列；`期末考试时间表` → 7 个，本仓库不在列；
- 排在前面的仓库，description 里都自然写着「课表 考试时间 成绩」这类**空格分隔的中文词**。
- 本仓库 stars/forks = 0，属于新仓库：**关键词决定能否被「检索到」，排序仍取决于真实使用与传播**（不要靠堆砌关键词）。

---

## 二、现状盘点（缺什么）

### 2.1 GitHub About（**最大缺口**，只能在网页设置）

| 字段 | 现在 | 问题 |
| --- | --- | --- |
| Description | `A local-first, single-file exam timetable for students — search, filters, calendar timeline, reminders, .ics export and on-device OCR. No build step, no backend, no accounts.` | **0 个中文词**：中文用户搜「考试时间表 / 考试安排 / 期末考试 / 提醒」都命中不了 |
| Topics | `calendar` `exam-schedule` `ics` `local-first` `ocr` `single-file` `timetable` | 全是英文（正常）；缺少 `exam-timetable`、`student-tools`、`pwa`、`offline-first`、`student` 等能扩大相关圈层的词 |
| Website | `https://ricardo-ye992.github.io/exam-schedule/` | 正确，无需改 |

### 2.2 仓库内文件

| 位置 | 现在 | 问题 |
| --- | --- | --- |
| `README.md` 第 1 行 | `# Exam Schedule` | 标题只有英文名（**建议保留**，改名会破坏链接/品牌/测试） |
| `README.md` 第 3 行引用块 | 「一个**单文件、本地优先**的考试时间表…」 | 有「考试时间表」，但**缺「考试安排 / 期末考试 / 大学生 / 提醒」**等用户常搜的词 |
| `README.md` §为什么做这个 | 「期中/期末时，考试信息散在…」 | 只有「期中/期末」，没有「期末考试」「大学生」 |
| `package.json` `description` / `keywords` | 全英文（`keywords` 7 个英文） | 可补 2–3 个中文词（npm 元数据不影响运行时） |
| `manifest.webmanifest` `description` | 已是中文（「单文件、本地优先的考试时间表…」） | 基本够，可补「期末考试 / 提醒」二词 |
| `index.html` `<meta name="description">` | 中文：「Exam Schedule：按时间从早到晚查看课程、考试时间…」 | 可把「课程」换成/并列为「考试安排」以便搜索引擎命中；**`<title>` 与页面 `<h1>` 不要动**（测试与品牌依赖） |
| `docs/` | 只有 `ARCHITECTURE.md` 与 `announcements.json` | 无「关键词/仓库元信息」说明 → 本文档补齐 |

---

## 三、具体修改清单与可直接替换的文案

> 原则：① 中文词之间用**空格**隔开（GitHub 把连续中文当一个词）；② 只放与功能真实相关的词（本工具是**考试**时间表，不是课表/网课/成绩工具，不写「课表」「成绩」「教务」等会误导的词）；③ 不改仓库名、包名、页面标题、存储键，避免破坏链接与测试。

### 3.1 GitHub About › Description（**手动**，仓库首页右上角 ⚙ → About → Edit）

**替换为（推荐，195 字符，上限足够）：**

```
考试时间表 考试安排：面向大学生的期末考试、期中 考试 日程与提醒，支持拍照识别、批量导入、冲突检测与 .ics 日历导出；单文件 离线可用。A local-first, single-file exam timetable for students — timeline, filters, reminders, on-device OCR, .ics export. No backend.
```

覆盖到的中文检索词：**考试时间表、考试安排、大学生、期末考试、期中考试、考试、日程、提醒、拍照识别、批量导入、冲突检测、日历导出、单文件、离线**。

**若想更短（119 字符）：**

```
大学生 考试时间表 考试安排｜期末考试 提醒 拍照识别 批量导入 日历导出；单文件 本地优先 离线可用。Single-file, local-first exam timetable for students — on-device OCR, reminders, .ics export.
```

### 3.2 GitHub About › Topics（**手动**，可增加 8 个；仍只用英文小写）

建议最终 topics（共 15 个，≤20）：

```
exam-schedule  exam-timetable  timetable  calendar  ics  ocr  local-first  single-file  pwa  offline-first  student  student-tools  study-tools  exam-reminder  calendar-subscription
```

新增的 8 个：`exam-timetable`、`pwa`、`offline-first`、`student`、`student-tools`、`study-tools`、`exam-reminder`、`calendar-subscription`（前 7 个已确认在 github.com/topics 存在）。
**不要尝试中文 topic**（GitHub 只接受 `[a-z0-9-]`）。

### 3.3 `README.md`（已在本轮改好，见第四节）

- 顶部引用块补「**期末考试 / 大学生 / 提醒**」；
- 「为什么做这个」首句补「**大学生**」「**期末考试**」；
- 增加一行「**关键词 / 适用场景**」在 FAQ 之后（自然句，不堆砌）。

### 3.4 `package.json` `description` + `keywords`

`description` 加一句中文前缀（与 GitHub 同步，npm 也能搜到）：

```
考试时间表 考试安排：大学生期末考试日程管理与提醒（单文件、本地优先）。A local-first, single-file exam timetable for students — timeline, filters, reminders, on-device OCR. No backend.
```

`keywords` 增加：`考试时间表`、`考试安排`、`期末考试`、`大学生`、`提醒`（原有英文词保留）。

### 3.5 `manifest.webmanifest` `description`

```
单文件、本地优先的考试时间表 考试安排：期末考试 提醒、时间线、搜索筛选、.ics 导出与本地 OCR。
```

### 3.6 `index.html` `<meta name="description">`（可改；`<title>` 与 `<h1>` 不动）

```
Exam Schedule 考试时间表 考试安排：按时间从早到晚查看课程、考试时间、地点与考试类型，支持搜索、筛选、批量导入、OCR 识别与离线使用。
```

> 注意：`<title>Exam Schedule</title>`、页面 `<h1>我的考试安排</h1>`、`APP_NAME/BASE_TITLE`、`X-WR-CALNAME`、`PRODID` 均**不动**（测试断言与品牌/日历兼容）。

---

## 四、本轮已执行的改动

| 文件 | 改动 |
| --- | --- |
| `README.md` | 引用块改「…考试时间表 考试安排…」；「为什么做这个」首句加「对大学生来说」「期末考试」；FAQ 后新增「关键词与适用场景」段落（见下） |
| `package.json` | `description` 加中文；`keywords` 加 5 个中文词 |
| `manifest.webmanifest` | `description` 补「考试安排」「期末考试」「提醒」 |
| `src/shell/head.html` | `<meta name="description">` 加「考试时间表 考试安排」（`index.html` 由 `npm run build` 重建） |
| `docs/REPO-SEO.md` | 本文件 |

待你在 GitHub 网页上执行（**代码库里改不了**）：按 §3.1 改 About 的 Description，按 §3.2 加 Topics。

---

## 五、不要做的事

- **不要改仓库名 `exam-schedule`**：会破坏所有已有链接、Pages 地址、clone 命令与测试里的 `exam-schedule` 引用。
- **不要堆不相关词**（`课表`/`网课`/`成绩查询`/`教务系统`/`考研`/`四六级`）：与功能不符，属于关键词堆砌，会降低可信度（README 里明确写了「不抓取教务系统，不提供课程表 / 周课表功能」）。
- **不要为 SEO 改 `README.md` 顶部大标题** 或 `index.html` 的 `<title>`：品牌和测试依赖「Exam Schedule」。
- 关键词只决定能否被搜到；排序还取决于 star 与活跃度，不建议刷关键词。

---

## 六、建议的验证方法（改完 1–3 分钟后生效）

在 GitHub 搜索框试：

```
考试安排 in:description,readme
考试时间表 in:description,readme
期末考试 提醒 in:description
大学生 考试 in:description
topic:exam-timetable
```

索引有几十秒到几分钟延迟，搜不到属正常。
