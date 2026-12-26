# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| 1.0.x | ✅ |
| < 1.0 | ❌ (pre-release) |

## Reporting a vulnerability

Please **do not** open a public issue for security problems.

- Open a private report via GitHub → the repository's **Security → Report a vulnerability**
  (GitHub Private Vulnerability Reporting), or contact the maintainer listed in `package.json`.
- Include: affected version (bottom of the 「数据与工具」 panel), browser, steps to reproduce,
  and impact. Redact any real personal data from attachments.

We aim to acknowledge within 3 days and to ship a fix or mitigation within 14 days for
issues rated high.

## Security model (what to know)

Exam Schedule is a **single HTML file with no backend**. It does not transmit exam data.

- **Storage**: all data stays in `localStorage` under `final-exam-schedule-*` keys.
  Clearing site data deletes everything; export a JSON backup to keep a copy.
- **Network**: the only outbound requests are the pinned OCR assets from
  `cdn.jsdelivr.net` (`tesseract.js@5.1.1`, `tesseract.js-core@5.1.1`,
  `@tesseract.js-data/chi_sim@4.0.0_best_int`), loaded only after the user clicks
  「从图片识别」. No analytics, no remote fonts, no other scripts.
- **OCR images** are processed on a local canvas and never uploaded.
- **Untrusted input**: imported backups, batch-imported text, ICS files, OCR text and all
  form fields pass through `esc()` before being rendered as HTML. ICS output escapes
  `\r`, `\n`, `;`, `,` and `\`.
- **File reads** are capped (backup 5 MB, bulk import 2 MB, OCR image 10 MB) and parsed
  with `JSON.parse` / text parsing, never `eval` or dynamic `Function`.

### Known limitations

- Anyone with access to the browser profile can read the data in `localStorage`; the app
  does not encrypt stored data (there is no password or key management).
- A compromised CDN could still serve different OCR workers/wasm/traineddata (those are
  fetched by Tesseract.js itself and cannot carry SRI). The main `tesseract.min.js`
  script is integrity-pinned via `OCR_CDN_SRI` (sha384), and all asset versions are
  pinned in `index.html` (`OCR_VERSION`).
- The app is not audited against a formal threat model; it is a personal, offline-first tool.

## Dependencies

There are no bundled runtime dependencies. The three OCR assets are listed with
licences and versions in [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).
