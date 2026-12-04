# Mosaic Studio, Mosaic Photo, Mosaic Label & Mosaic Wholesale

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
- **Barcodes:**
  - Linear: Code 128, GS1-128, Code 39, EAN-13, UPC-A, UPC-E, EAN-8, ITF-14, Interleaved 2 of 5, Codabar and GS1 DataBar.
  - 2D: QR, GS1 QR, Data Matrix, GS1 Data Matrix, PDF417 and Aztec.
  - Check digits and GS1 application identifiers are verified for you.
- **Design:** text, boxes, ellipses, lines and pictures, with snapping, alignment and rotation.
- **Data:**
  - Fill labels from pasted cells, CSV or Excel (.xlsx) files.
  - Windows app only: link a file that is re-read every time you print, or query SQL Server, MySQL/MariaDB, PostgreSQL, SQLite or Access.
- **Filters and prompts:** print only the records that match a filter, and ask questions at print time (batch number, weight…). Number prompts can have an allowed range.
- **Logic:**
  - Formulas like `{{= IF(Qty > 0, "In stock", "Sold out")}}`.
  - Date maths and formats like `{{date+30:DD/MM/YYYY}}`, and number formats.
  - Per-object "print when" rules, and pictures chosen by a data field.
- **Printing:**
  - Any printer through the print dialog, or a PDF at the exact label or sheet size.
  - Zebra-compatible printers in ZPL: save a .zpl file, or in the Windows app send straight to a network printer (port 9100) or a Windows printer queue.
  - Printers are saved by name. Network Zebras are checked before each job, and the job stops if a printer is out of labels or ribbon, or its head is open. A label can have its own printer.
  - RFID: writes EPC tags, including GS1 SGTIN-96.
- **Food labels:**
  - Allergens in ingredient lists are bolded automatically, using a word list you can edit.
  - `ALLERGENS()` lists the allergens found, for a "Contains:" line.
  - Weighed packs: the operator types the weight and presses Enter to print. Out-of-range weights are refused.
  - Price-embedded barcodes, and SSCC numbers that never repeat, even across restarts and computers.
- **Print station:** a print-only screen for operators, plus an admin password and a print log.
- **BarTender labels:** open your existing BarTender .btw files (saved in BarTender 2016 or later) with **Open**, by dragging them in, or from the print station's folder.
  - Text (font, size, bold, letter width, alignment), pictures and the label size come across. Objects BarTender keeps outside the label are left out.
  - A report lists anything to check, such as barcodes (brought in as Code 128) and objects Mosaic can't read yet.
  - Labels BarTender prints sideways are turned the same way for Zebra printers. Change it under **Label setup → Turn on printer**.
  - The password is checked on the computer itself: it keeps operators in the station, but it is not a security system.
- **Templates:**
  - Weighed retail pack and GS1 case label (GTIN, weight, dates, lot, SSCC).
  - Shipping label, product label, asset tag, address labels, name badge, bin label and event ticket.

**Mosaic Wholesale** is online ordering and a back office for food distributors. It's a website you put online, not a Windows app:
- **Customer ordering:** customers order from their phone, with an order guide of their usual items.
- **Order inbox:** orders sent by text, email or photo are read into draft orders (with AI if you add a Claude API key).
- **Sales rep tools:** reps see who stopped ordering or stopped buying a product, with suggested orders.
- **Invoices and payments:** invoices, payments, aging, and optional card payments.

See [`wholesale/README.md`](wholesale/README.md) to try it and put it online.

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
- `label/`: Mosaic Label. `index.html` is the editor; `barcodes.js`, `logic.js`, `xlsx.js`, `zpl.js` and `btw.js` hold the barcode encoders, formulas, Excel reader, ZPL output and BarTender file reader (no dependencies). Run `node --test 'label/test/*.test.js'` to test the BarTender reader.
- `wholesale/`: Mosaic Wholesale, a Node.js web app (server, database and web pages). `render.yaml` at the top deploys it on Render.
- `desktop/`: the Windows app wrapper (Electron) shared by all three apps. See `desktop/README.md`.
- `.github/workflows/release.yml` — builds the Windows apps on every push to `main` and
  publishes them on the Releases page. Bump `version` in `desktop/package.json` to start a new release.
