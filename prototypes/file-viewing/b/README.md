# Prototype B: the device does it (throwaway, issue 623)

The uploader's browser shrinks files; the server only stores bytes. Needs Playwright's Chromium 1.57 or newer (H.264 and AAC encoders): `pnpm exec playwright install chromium-headless-shell`.

    pnpm install --ignore-workspace     # the "ignored build scripts: esbuild" error is harmless
    node ../../../scripts/bench-files/run.ts pipeline.ts
    node sweep.ts                       # size vs SSIM for the lossy settings
    node measure.ts                     # phone first view, screenshots, document SSIM (after the two below)

`measure.ts` compares documents with LibreOffice renders (Microsoft Office was not available):

    mkdir -p out/ref/orig out/ref/opt
    for n in worksheet.docx lesson-slides.pptx gradebook.xlsx; do
      cp ../../../scripts/bench-files/.corpus/$n out/ref/orig/; cp out/store/$n out/ref/opt/; done
    docker build -t b-proto-lo -f src/libreoffice.Dockerfile src
    MSYS_NO_PATHCONV=1 docker run --rm --network none -v "$(cygpath -w "$PWD/out/ref"):/w" b-proto-lo sh -c \
      'for d in orig opt; do soffice --headless --convert-to pdf --outdir /w/$d /w/$d/*.docx /w/$d/*.pptx /w/$d/*.xlsx; done'

`src/arabic.py` (uv) and `src/arabic.mjs` are the Arabic/RTL check, judged by eye.
