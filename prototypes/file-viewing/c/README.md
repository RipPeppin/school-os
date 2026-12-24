# Prototype C: the lean store (throwaway, issue 623)

One stored copy per upload, keyed by the sha256 of the stored bytes; a map from the original's sha256
dedups repeats. No previews, no conversion server: `viewer.ts` renders each stored file in the page.

Needs ffmpeg, Playwright's Chromium 1.57 or newer (it plays H.264) and the corpus in `scripts/bench-files/.corpus`.

```sh
pnpm install                                                      # here
node ../../../scripts/bench-files/run.ts pipeline.ts              # sizes, dedup and savings by source
node verify.ts                                                    # fidelity; fails under SSIM 0.95
node measure.ts                                                   # first view, iPhone 13 profile; writes shots/
uv run --no-project openable.py .                                 # other parsers open the shrunk documents
node sweep-photo.ts && node sweep-video.ts h264 30                # how the settings were picked
```

Settings: photos AVIF q40 at 2048 px; video H.264 CRF 30, short side 720, 30 fps; images in documents
1600 px (JPEG q72 mozjpeg, PNG stays PNG). A file that does not parse, or does not get smaller, is
stored as uploaded. Results: `fidelity.json`, `first-view.json`.
