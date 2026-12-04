#!/usr/bin/env bash
# Builds a Windows desktop app.
#   bash build.sh studio  ->  dist/Mosaic-Studio-win-x64.zip  (the design editor, ../index.html)
#   bash build.sh photo   ->  dist/Mosaic-Photo-win-x64.zip   (the photo editor, ../photo/index.html)
#   bash build.sh label   ->  dist/Mosaic-Label-win-x64.zip   (the label designer, ../label/index.html)
set -euo pipefail
cd "$(dirname "$0")"
VERSION=$(node -p "require('./package.json').version")
case "${1:-studio}" in
  studio) NAME="Mosaic Studio"; SRC=../index.html;       BG='#1d1b2c'; ICON=studio ;;
  photo)  NAME="Mosaic Photo";  SRC=../photo/index.html; BG='#18171e'; ICON=photo ;;
  label)  NAME="Mosaic Label";  SRC=../label/index.html; BG='#eef0f4'; ICON=label ;;
  *) echo "usage: bash build.sh [studio|photo|label]"; exit 1 ;;
esac
ZIP="${NAME// /-}-win-x64.zip"
printf '{"name":"%s","background":"%s"}\n' "$NAME" "$BG" > app/app.json

# 1. App page: the shared editor, with Google Fonts swapped for the bundled offline copies.
SRC="$SRC" python3 - <<'PY'
import re,os
html=open(os.environ['SRC'],encoding='utf-8').read()
html=re.sub(r'<link rel="preconnect"[^>]*>\n?','',html)
html=re.sub(r'<link rel="stylesheet" href="https://fonts\.googleapis\.com[^>]*>','<link rel="stylesheet" href="fonts.css">',html)
assert 'fonts.googleapis' not in html
open('app/index.html','w',encoding='utf-8').write(html)
PY

# 2. Icon.
[ -f "build/$ICON/icon.ico" ] && [ -f "build/$ICON/icon-512.png" ] || node tools/make-icon.js "$ICON"
cp "build/$ICON/icon-512.png" app/icon.png

# 3. Package for Windows x64.
rm -rf "dist/$NAME" "dist/$NAME-win32-x64" "dist/$ZIP"
npx electron-packager . "$NAME" --platform=win32 --arch=x64 --out=dist --overwrite --asar \
  --app-version="$VERSION" --ignore='^/(dist|build|tools|build\.sh|README\.md)($|/)' --quiet

# Keep only the English UI language pack (the editor itself is English).
find "dist/$NAME-win32-x64/locales" -name "*.pak" ! -name "en-US.pak" -delete

# 4. Icon + version details on the .exe.
node tools/stamp-exe.js "dist/$NAME-win32-x64/$NAME.exe" "build/$ICON/icon.ico" "$VERSION" "$NAME"

# 5. Zip it.
(cd dist && mv "$NAME-win32-x64" "$NAME" && zip -qr -9 "$ZIP" "$NAME")
ls -lh "dist/$ZIP"
