# Mosaic Studio

A design editor for social posts, posters, presentations and more — with templates, text,
shapes, image uploads, backgrounds, layers, multiple pages, and export to PNG, JPG, PDF,
MP4 video and animated GIF.

## Download for Windows
Go to **[Releases](../../releases/latest)**, download `Mosaic-Studio-win-x64.zip`, unzip it
somewhere permanent and double-click **Mosaic Studio.exe**.

The first time, Windows may say "Windows protected your PC" (the app isn't code-signed):
click **More info → Run anyway**. Exports are saved to `Downloads\Mosaic Studio`.

## Use it in a browser
Open `index.html` in any modern browser — no install needed.

## Project layout
- `index.html` — the whole editor (one file, no dependencies).
- `desktop/` — the Windows app wrapper (Electron). See `desktop/README.md`.
- `.github/workflows/release.yml` — builds the Windows app on every push to `main` and
  publishes it on the Releases page. Bump `version` in `desktop/package.json` to start a new release.
