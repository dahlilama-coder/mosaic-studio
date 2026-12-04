# Mosaic desktop apps (Windows)

Three apps are built from this folder:
- **Mosaic Studio** (design editor), shipped as `Mosaic-Studio-win-x64.zip`
- **Mosaic Photo** (photo editor), shipped as `Mosaic-Photo-win-x64.zip`
- **Mosaic Label** (label and barcode designer), shipped as `Mosaic-Label-win-x64.zip`

## Install
1. Unzip the zip somewhere permanent, e.g. `C:\Users\<you>\Apps\`.
2. Open the unzipped folder and double-click the app's `.exe`: **Mosaic Studio.exe**, **Mosaic Photo.exe** or **Mosaic Label.exe**.
3. Optional: right-click the .exe → **Show more options → Send to → Desktop (create shortcut)**,
   or pin it to Start/taskbar once it's running.

The first time, Windows may say "Windows protected your PC". The apps aren't signed
with a paid code-signing certificate. Click **More info → Run anyway**.

## Where things go
- Exports are saved to `Downloads\Mosaic Studio\`, `Downloads\Mosaic Photo\` or `Downloads\Mosaic Label\`.
  The menu **Help → Open exports folder** opens it; press Alt to show the menu bar.
- Mosaic Studio autosaves inside the app. To keep a copy you can back up or move, use
  **Save** in Studio or **File → Save project (.mphoto)** in Photo. Mosaic Label autosaves too; **Save** keeps a `.mlabel` file.
- Printing labels: in Mosaic Label, **Print** opens the Windows print dialog with the page set to the
  label (or sheet) size. Pick your label printer there.
- For Zebra-compatible printers, add each one once under **Tools → Printers**:
  - Use its IP address; **Detect** reads the model and resolution. A Windows printer queue (USB printers too) also works.
  - Network printers are checked before every job. The job stops if the printer is out of labels or ribbon, or the head is open.
  - Printers are saved per computer, by name. A label can be set to always use the printer with a given name.
- **Tools → Settings & permissions** in Mosaic Label:
  - Set an admin password.
  - Choose a folder of approved labels for the **Print station**. It can hold `.mlabel` files, BarTender `.btw` files, or both.
  - Choose where the print log is written. Use a shared folder to collect one log from several computers.
    Serial numbers that must never repeat (such as SSCCs) are counted in `mosaic-label-counters.json` in the same folder.
- BarTender labels (`.btw`) open directly in Mosaic Label: **Open**, drag one in, or put them in the print station's folder.
  If a label that BarTender printed sideways comes out the wrong way round on a Zebra, change **Label setup → Turn on printer**.
- Database passwords you ask Mosaic Label to remember are encrypted with your Windows account (they only work for you, on that computer).

## Rebuilding (developers)
You need Node.js 18+, Python 3 and `zip`. From this folder:
    npm install
    bash build.sh studio   # → dist/Mosaic-Studio-win-x64.zip
    bash build.sh photo    # → dist/Mosaic-Photo-win-x64.zip
    bash build.sh label    # → dist/Mosaic-Label-win-x64.zip
    npm start              # runs whichever app was built last, on this computer
The editors are `../index.html` (Studio), `../photo/index.html` (Photo) and `../label/index.html` (Label). The build copies
one of them in, inlines its local scripts, and swaps Google Fonts for the bundled offline copies in `app/fonts`.
Mosaic Label's desktop features (linked files, databases, raw printing, print log) are in `label-main.js`; its database
drivers are the only `dependencies` in `package.json`, and only the Label build includes them.
