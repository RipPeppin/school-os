# Prototype A: the server converts (#623)

Throwaway. The server makes a smaller, viewable copy after upload; the phone only views it.

```sh
docker run -d --name bench-gotenberg-a -p 3101:3000 gotenberg/gotenberg:8 gotenberg --api-timeout=300s
pnpm install --ignore-workspace
node measure.ts                  # quality and first view (Chromium, iPhone 13); writes measurements.json, shots/
node ../../../scripts/bench-files/run.ts pipeline.ts keep-originals.ts drop-originals.ts
node sweep.ts && node sweep-docs.ts   # how the settings were picked
```

## Results (two runs, identical bytes; `results/`)

| Variant | Stored of 178.04 MB | Against accepted | In app |
| --- | --- | --- | --- |
| `a-server-converts` (Office originals kept) | 82.45 MB | 2.2x smaller | 8/8 |
| `keep-originals` (every original kept) | 188.19 MB | 0.9x (grows) | 8/8 |
| `drop-originals` (no originals) | 10.15 MB | 17.5x smaller | 8/8 |

Baseline accepts 41.42 of 178.04 MB, stores it as uploaded and opens nothing in the app. Five-class duplicates
are stored five times here (variant C's job).

| File | Original MB | Viewing copy MB | First view MB | Cold / cached open s | SSIM | Convert s |
| --- | --- | --- | --- | --- | --- | --- |
| photo-12mp.jpg (AVIF q60, 2048 px) | 2.52 | 0.46 + 0.01 thumb | 0.46 | 0.8 / 0.7 | 0.985 (0.951 vs 4032 px) | 1.4 |
| screenshot-phone.png (lossless WebP) | 0.20 | 0.06 + 0.01 thumb | 0.06 | 0.3 / 0.3 | 1.000 | 0.3 |
| worksheet.docx | 10.78 | 0.21 | 0.22 | 1.6 / 0.8 | 0.989, 0.990 | 2.6 |
| lesson-slides.pptx | 18.41 | 0.82 | 0.83 | 2.1 / 1.4 | 0.978 to 1.000 (12 pages) | 9 to 11 |
| gradebook.xlsx | 0.01 | 0.02 | 0.02 | 1.2 / 0.4 | 1.000 | 0.5 |
| scanned-letter.pdf | 2.42 | 0.60 | 0.35 | 2.0 / 1.2 | 0.992 | 1.2 |
| reading-text.pdf | 7.26 | 0.33 | 0.34 | 1.6 / 0.9 | 0.998 to 1.000 | 0.7 |
| video-1080p-30s.mp4 (H.264 720p30) | 64.31 | 5.42 + 0.08 poster | 0.08 (poster) | 0.3 / 0.3 | 0.953 | 7 to 9 |

- Link: the local server is paced at 10 Mbit/s with 60 ms per request. Not a real phone: desktop Edge
  with the iPhone 13 viewport, so decode and render times are optimistic.
- Viewer code is extra on the first document only: pdf.js legacy min build, 555 KB gzipped.
- Video: tapping play took 0.6 s and 0.5 MB more.
- AV1 (SVT preset 8, crf 35): 4.34 MB, SSIM 0.955, 10 s to encode. 20% smaller than H.264, but iPhones
  before 15 Pro can't play it, so it is not stored.
- Document SSIM: page rendered 1170 px wide by MuPDF, against the uploaded PDF, or for Office files
  against LibreOffice's own export with lossless, full-size images. It measures compression loss only,
  **not** how close the layout is to Microsoft Office (not installed here). Mostly-white pages flatter SSIM.
- Image/video SSIM: ffmpeg, against the original scaled to the copy's size (video: also 30 fps).
- Same viewer on the untouched originals: photo 2.8 s; scanned PDF 2.7 s / 0.99 MB; reading PDF 8.9 s / 7.3 MB.

## Tried and dropped

- **Linearising** (qpdf): no measurable change in pdf.js first-view bytes or time on these files (the
  scan even read more: 353 vs 286 KB). Still in the code; production can drop it.
- **WebP for photos**: q75 is 573 KB at SSIM 0.985; AVIF q60 is 459 KB at the same score.
- **AVIF for screenshots**: q50 69 KB at 0.999; lossless WebP is 64 KB at 1.000.
- **Office images at 75 dpi**: slides 252 KB but SSIM 0.943. **300 dpi**: 2.7 MB for +0.014. LibreOffice
  only allows 75/150/300/600/1200.
- **PDF images at 100 dpi q70**: scan 275 KB at 0.979; kept 150 dpi q80 so a zoomed page stays readable.
- **pdf.js unminified, uncompressed**: 3.5 MB of code, 4.4 s to open any document.
- **PDF recompression by Gotenberg's PDF engines**: not run. Its docs say `optimize` never lowers image
  quality, so images are rewritten with mupdf + sharp instead.
- **Ghostscript**: not installed, not needed.

## Libraries and licences

Gotenberg 8.40 (MIT), LibreOffice 26.8 (MPL-2.0), qpdf 12.2 (Apache-2.0), MuPDF.js 1.28 (AGPL-3.0),
sharp 0.35 (Apache-2.0) with libvips (LGPL-3.0) and libaom/libwebp (BSD), pdf.js 6.5 (Apache-2.0),
ffmpeg with x264 (GPL) and SVT-AV1 (BSD), Playwright (Apache-2.0, measuring only).

## Risks

- **Untrusted files**: LibreOffice, MuPDF, libvips and ffmpeg all parse hostile input. Production needs
  them sandboxed (no network, non-root, read-only, CPU/memory/time limits), patched often, and Office
  external links and macros blocked. This prototype does none of that; ffmpeg and sharp run on the host.
- **Server load**: needs a job queue. Slides take ~10 s; 30 s of video takes ~7 s on 32 threads, far
  longer on a school's small VM (not measured there). Gotenberg image is 2.4 GB on disk; RAM not measured.
- **Drop originals is destructive**: teachers lose the editable Office file and full-size photos.
  Office originals are 72 of the default variant's 82 MB (29 MB if the worksheet were stored once). It must stay
  the school's setting.
- **Fidelity**: missing Office fonts are substituted, which can move line and slide breaks. Animations,
  notes, comments and spreadsheet formulas are gone from the PDF.
- **Spreadsheets**: one page per sheet shows everything, but a 41-column gradebook is unreadable until
  zoomed, and the canvas blurs when zoomed. A real viewer needs to re-render on zoom or show a table.
- **Arabic/RTL**: a test docx converted with correct shaping, direction and harakat using substitute
  fonts (`shots/arabic-docx.png`). Text copy/search order in the PDF looked scrambled with MuPDF's
  extraction; pdf.js's text layer is untested.
- **Accessibility**: this viewer paints a canvas, so a screen reader gets only "Page 1 of N". A real one
  needs the pdf.js text layer, paging, zoom and keyboard controls; scans have no text at all (no OCR);
  tagged-PDF output was not checked. Video has no captions.
- **Phone**: documents render on the device (one canvas per page; render only visible pages). AVIF needs
  iOS 16+. Real CPU and battery were not measured.
- **Offline**: nothing is cached. A PDF read by range is only partly on the device; offline needs a
  service worker that saves the whole file and the viewer code.
- **Privacy**: image and video metadata (GPS) is stripped; PDF and Office author metadata is not.
