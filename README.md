# Mosaic Studio & Mosaic Photo

**Mosaic Studio** is a design editor for social posts, posters, presentations and more.
It has templates, text, shapes, image uploads, backgrounds, layers and multiple pages.
It exports to PNG, JPG, PDF, MP4 video and animated GIF.

**Mosaic Photo** is a photo editor:
- **Layers:** blend modes, opacity, merge and flatten.
- **Painting:** brush, eraser, clone stamp, paint bucket and gradient.
- **Selections:** rectangle, ellipse, lasso and magic wand, with feathering.
- **Editing:** free transform, crop, and editable text layers.
- **Adjustments:** levels, brightness/contrast, hue/saturation, exposure, color balance and more.
- **Filters:** blur, sharpen, noise, pixelate and vignette.
- **Saving:** full undo history, export to PNG/JPG/WebP, and a project file that keeps the layers.

## Download for Windows
1. Go to **[Releases](../../releases/latest)**.
2. Download `Mosaic-Studio-win-x64.zip` and/or `Mosaic-Photo-win-x64.zip`.
3. Unzip somewhere permanent and double-click the `.exe` inside.

The first time, Windows may say "Windows protected your PC" because the apps aren't
code-signed. Click **More info → Run anyway**.

Exports go to `Downloads\Mosaic Studio` or `Downloads\Mosaic Photo`.

## Use them in a browser
Open `index.html` (Studio) or `photo/index.html` (Photo) in any modern browser. No install needed.

## Project layout
- `index.html`: Mosaic Studio, the whole editor in one file with no dependencies.
- `photo/index.html`: Mosaic Photo, also one file with no dependencies.
- `desktop/`: the Windows app wrapper (Electron) shared by both apps. See `desktop/README.md`.
- `.github/workflows/release.yml` — builds both Windows apps on every push to `main` and
  publishes them on the Releases page. Bump `version` in `desktop/package.json` to start a new release.
