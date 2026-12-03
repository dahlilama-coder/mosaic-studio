#!/usr/bin/env bash
# Builds the Windows desktop app: dist/Mosaic-Studio-win-x64.zip
set -euo pipefail
cd "$(dirname "$0")"
VERSION=$(node -p "require('./package.json').version")

# 1. App page: the shared editor, with Google Fonts swapped for the bundled offline copies.
python3 - <<'PY'
import re
html=open('../index.html',encoding='utf-8').read()
html=re.sub(r'<link rel="preconnect"[^>]*>\n?','',html)
html=re.sub(r'<link rel="stylesheet" href="https://fonts\.googleapis\.com[^>]*>','<link rel="stylesheet" href="fonts.css">',html)
assert 'fonts.googleapis' not in html
open('app/index.html','w',encoding='utf-8').write(html)
PY

# 2. Icon.
[ -f build/icon.ico ] && [ -f build/icon-512.png ] || node tools/make-icon.js
cp build/icon-512.png app/icon.png

# 3. Package for Windows x64.
rm -rf dist
npx electron-packager . "Mosaic Studio" --platform=win32 --arch=x64 --out=dist --overwrite --asar \
  --app-version="$VERSION" --ignore='^/(dist|build|tools|build\.sh|README\.md)($|/)' --quiet

# Keep only the English UI language pack (the editor itself is English).
find "dist/Mosaic Studio-win32-x64/locales" -name "*.pak" ! -name "en-US.pak" -delete

# 4. Icon + version details on the .exe.
node tools/stamp-exe.js "dist/Mosaic Studio-win32-x64/Mosaic Studio.exe" build/icon.ico "$VERSION"

# 5. Zip it.
(cd dist && mv "Mosaic Studio-win32-x64" "Mosaic Studio" && zip -qr -9 "Mosaic-Studio-win-x64.zip" "Mosaic Studio")
ls -lh dist/*.zip
