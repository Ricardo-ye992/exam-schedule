# Third-party notices

Exam Schedule ships as a single HTML file. It bundles **no** runtime dependencies.
A few third-party resources are fetched by the browser **only when the user starts
the optional image-OCR feature**; everything else runs from the HTML file itself.

## Runtime assets loaded on demand (OCR only)

| Asset | Version | License | Where it is loaded from | When |
| --- | --- | --- | --- | --- |
| `tesseract.js` (`dist/tesseract.min.js`, `dist/worker.min.js`) | 7.0.0 (pinned in `index.html` → `OCR_VERSION`; main script verified by `OCR_CDN_SRI` sha384) | Apache-2.0 | `https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/` | First click on 「从图片识别」 |
| `tesseract.js-core` (`tesseract-core-simd-lstm.wasm.js` and siblings) | 7.0.0 | Apache-2.0 | `https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0/` | First click on 「从图片识别」 |
| `@tesseract.js-data/chi_sim` (`chi_sim.traineddata.gz`, ~1.7 MB) | `4.0.0_best_int` | MIT | `https://cdn.jsdelivr.net/npm/@tesseract.js-data/chi_sim/4.0.0_best_int/` | First click on 「从图片识别」 |

Versions are pinned so an upstream release cannot change behaviour silently.
If jsDelivr is unreachable the app shows a readable error and the rest of the
app keeps working offline. To self-host, change the four `OCR_*` constants near
the top of the OCR section in `index.html`.

- tesseract.js — <https://github.com/naptha/tesseract.js> (Apache-2.0)
- tesseract.js-core — <https://github.com/naptha/tesseract.js-core> (Apache-2.0)
- tessdata — <https://github.com/tesseract-ocr/tessdata> (Apache-2.0); the
  `@tesseract.js-data/chi_sim` npm package carrying the Simplified Chinese model
  is published under MIT.

## Icons

The 12 inline SVG icon paths in `index.html` → `ICON_PATHS` follow the
Lucide / Feather visual style (24×24 grid, 1.8–2 px round strokes).
They are small generic glyphs (clock, pin, pencil, trash, lock, search, …).
If you believe a specific path is copied verbatim from Lucide (ISC) or
Feather (MIT), add the corresponding copyright line here and in the README
acknowledgements — both licenses are compatible with this project's MIT license.

## Fonts

No web fonts are bundled or fetched. The UI uses the operating system font
stack (`-apple-system`, `Segoe UI`, `PingFang SC`, `Microsoft YaHei`, …), as
Apple's Human Interface Guidelines recommend for system text.

## Design references

The layout borrows patterns from Apple's Human Interface Guidelines
(segmented controls, sheets, a calendar timeline inspired by iOS Calendar).
No Apple artwork, SF Symbols, or SF font files are included, and the project is
not affiliated with or endorsed by Apple.
