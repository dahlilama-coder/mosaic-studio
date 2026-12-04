# Mosaic Studio, Mosaic Photo & Mosaic Label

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

**Mosaic Label** is a label and barcode designer:
- **Barcodes:** Code 128, Code 39, EAN-13, UPC-A, EAN-8, ITF-14 and QR codes, with check digits added for you.
- **Design:** text, boxes, ellipses, lines and pictures, with snapping, alignment and rotation.
- **Data:** fill labels from a spreadsheet (CSV) with `{{Column}}` fields, plus serial numbers and dates.
- **Printing:** thermal label printers (one label per page) or sheets of labels, at 203, 300 or 600 dpi.
- **Output:** print directly, or export a PDF at the exact label or sheet size.
- **Templates:** shipping label, product label, asset tag, address labels, name badge, bin label and event ticket.

## Download for Windows
1. Go to **[Releases](../../releases/latest)**.
2. Download `Mosaic-Studio-win-x64.zip`, `Mosaic-Photo-win-x64.zip` and/or `Mosaic-Label-win-x64.zip`.
3. Unzip somewhere permanent and double-click the `.exe` inside.

The first time, Windows may say "Windows protected your PC" because the apps aren't
code-signed. Click **More info → Run anyway**.

Exports go to `Downloads\Mosaic Studio`, `Downloads\Mosaic Photo` or `Downloads\Mosaic Label`.

## Use them in a browser
Open `index.html` (Studio), `photo/index.html` (Photo) or `label/index.html` (Label) in any modern browser. No install needed.

## Project layout
- `index.html`: Mosaic Studio, the whole editor in one file with no dependencies.
- `photo/index.html`: Mosaic Photo, also one file with no dependencies.
- `label/index.html`: Mosaic Label, also one file with no dependencies.
- `desktop/`: the Windows app wrapper (Electron) shared by all three apps. See `desktop/README.md`.
- `.github/workflows/release.yml` — builds the Windows apps on every push to `main` and
  publishes them on the Releases page. Bump `version` in `desktop/package.json` to start a new release.
