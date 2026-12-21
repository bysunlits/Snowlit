#!/usr/bin/env bash
# Generate responsive AVIF + WebP variants and a ~1KB blurred LQIP placeholder
# from your lossless Hero artwork.
#
# Usage: ./scripts/build_hero_images.sh /path/to/lossless_hero.png
set -euo pipefail

SRC="${1:-}"
OUT_DIR="static/img"

if [[ -z "$SRC" || ! -f "$SRC" ]]; then
  echo "Usage: $0 <path-to-lossless-hero-image>" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"

if command -v node >/dev/null 2>&1 && node -e "require('sharp')" 2>/dev/null; then
  node - "$SRC" "$OUT_DIR" <<'EOF'
const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const [src, outDir] = process.argv.slice(2);
const widths = [1280, 1920, 2560];

(async () => {
  for (const w of widths) {
    await sharp(src)
      .resize({ width: w, withoutEnlargement: true })
      .avif({ quality: 88, effort: 6 })
      .toFile(path.join(outDir, `hero-${w}.avif`));

    await sharp(src)
      .resize({ width: w, withoutEnlargement: true })
      .webp({ quality: 90, effort: 5 })
      .toFile(path.join(outDir, `hero-${w}.webp`));
  }

  // Fallback JPEG at 1920w
  await sharp(src)
    .resize({ width: 1920, withoutEnlargement: true })
    .jpeg({ quality: 90, mozjpeg: true })
    .toFile(path.join(outDir, 'hero.jpg'));

  // ~1KB blurred LQIP data URI for instant paint behind frostSplash
  const lqipBuf = await sharp(src)
    .resize({ width: 32 })
    .blur(2)
    .webp({ quality: 45 })
    .toBuffer();
  fs.writeFileSync(
    path.join(outDir, 'hero-lqip.txt'),
    `data:image/webp;base64,${lqipBuf.toString('base64')}`
  );
  console.log('Generated AVIF/WebP responsive Hero variants + LQIP in', outDir);
})();
EOF
elif command -v ffmpeg >/dev/null 2>&1; then
  for w in 1280 1920 2560; do
    ffmpeg -y -i "$SRC" -vf "scale='min(${w},iw)':-2" -c:v libaom-av1 -crf 24 -still-picture 1 "$OUT_DIR/hero-${w}.avif"
    ffmpeg -y -i "$SRC" -vf "scale='min(${w},iw)':-2" -c:v libwebp -quality 90 "$OUT_DIR/hero-${w}.webp"
  done
  ffmpeg -y -i "$SRC" -vf "scale='min(1920,iw)':-2" -q:v 2 "$OUT_DIR/hero.jpg"
  ffmpeg -y -i "$SRC" -vf "scale=32:-2,gblur=sigma=2" -c:v libwebp -quality 45 "$OUT_DIR/.hero-lqip.webp"
  printf 'data:image/webp;base64,%s' "$(base64 -w 0 "$OUT_DIR/.hero-lqip.webp")" > "$OUT_DIR/hero-lqip.txt"
  rm -f "$OUT_DIR/.hero-lqip.webp"
  echo "Generated Hero variants using ffmpeg in $OUT_DIR"
else
  echo "Error: install either Node 'sharp' (npm i -D sharp) or 'ffmpeg' with libaom-av1/libwebp." >&2
  exit 1
fi
