# Barcoder — Striped Bass

**[Play online](https://zhaqihang0-meier.github.io/barcoder-simulator/)** · [Scanner preview](output/Barcoder-preview.png) · [Voice editor preview](output/Barcoder-voice-preview.png)

**Languages:** [简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md)

Web simulation of a photodiode **barcode bass** in the [ELECTRONICOS FANTASTICOS!](https://www.electronicosfantasticos.com/en/) style, using the Processing **Barcoder** scan model: laser sweeps black-and-white stripes → photodiode sampling → mirror swing (forward + reverse audio) → real-time sound.

**Website by** [極東踊羊Meier · Bilibili ↗](https://space.bilibili.com/410672462?spm_id_from=333.1007.0.0)

**Voice samples**　[Hello](https://zhaqihang0-meier.github.io/barcoder-simulator/#Hello) · [I Love You](https://zhaqihang0-meier.github.io/barcoder-simulator/#ILoveYou) · [Thank You](https://zhaqihang0-meier.github.io/barcoder-simulator/#ThankYou)

Choose a phrase and drag from left to right across the strip. Aim for 0.675 s for Hello and Thank You, or 0.925 s for I Love You. Drag faster to raise pitch or move left to reverse.

The UI is available in **简体中文 / 繁體中文 / English / Español / 日本語** (language bar in the header).

## [Canvas](https://zhaqihang0-meier.github.io/barcoder-simulator/#sheet) and [Turntable](https://zhaqihang0-meier.github.io/barcoder-simulator/#disc)

With the motor off, flick the platter in either direction and release while moving. The faster the flick, the longer it spins. Touch it again to stop or throw it the other way. Under **Scratch inertia**, adjust **Free spin damping** even while the disc is moving. The default is 40%. At 0% only the base friction remains. At 100% the disc stops on release.

With the motor running, tap to slow the disc or hold to brake. The rim gives you more leverage. Flick backwards and release to hear the disc run in reverse, slow down and regain motor speed.

Open **Scratch inertia** to change the brake and return times. The defaults simulate a 240 ms stop at 70% of the radius and a 360 ms return from rest. Set either time to zero for an instant response. The deck shows live RPM while the controls keep the target speed.

Switch tracks while scratching with the keys shown beside each ring. Rings 1–24 use `12345`, `QWERT`, `ASDFG`, `ZXCVB`, then `6789`. On touchscreens, use a second finger to tap the disc or slide across the numbered pads.

Send a score, strip or disc to the canvas, or drop images onto the paper. Drag to position, resize from a corner or enter dimensions in mm. Use the layer list to select covered objects. Export a self-contained SVG, a PNG with DPI metadata or a printout before reloading. “Play sheet” sends the layout back to the scanner.

Start the platter and move the red spot between tracks. The ten-ring preset follows [hide63414’s disc](https://x.com/hide63414/status/1581655679999148032). Each regular track produces bars per turn × RPM ÷ 60 Hz. Voice tracks play one phrase per revolution, forward when turning clockwise. All tracks share the same RPM. “Original speed” matches the selected clip. “Fit to DPI” filters and reduces columns while preserving duration.

Print the [ten-ring CD](output/pdf/Barcoder-CD-10.pdf) or [600 DPI Hello disc](output/pdf/Barcoder-CD-Hello-600.pdf) on A4 at 100%. Check the 50 mm scale. Hello plays at its original speed at about 88.9 RPM clockwise with the spot 48.5 mm from the centre. Larger prints can use A4 tiles with 5 mm overlap.

---

## Run locally

| Method | Notes |
|--------|-------|
| Open directly | Double-click `index.html` (works with `file://`) |
| Windows | Double-click `start.bat` → opens `http://localhost:3456` |
| CLI | `npx --yes serve .` |

Hold the canvas to enable audio, or press **Enable sound**. Focus the canvas and hold Space to scan. Esc stops playback and exits focus view.

---

## Project layout

| Path | Description |
|------|-------------|
| `index.html` | Page entry |
| `js/app.js` | Interaction, rendering and score editor |
| `js/scanner.js` | Optical sampling and mirror playback |
| `js/optics.js` · `js/track.js` | Grayscale audio track, manual scan, reverse and print |
| `js/i18n.js` | UI strings |
| `css/style.css` | Styles |
| `start.bat` | Windows local server shortcut |

---

## Play, voice and score

### Barcode play

**Hold** the mouse on the canvas and scan along the stripes; use the **wheel** to adjust **Scan line width**.

On touchscreens, hold one finger on the stripes. Slide a second finger up to widen the sweep or down to narrow it (0–400 px). At 0%, the beam becomes a point. Drag across the stripes to play and stop moving for silence. Slide the second finger up to resume scanning at the previous mirror frequency without lifting the playing finger. The mouse wheel and width slider work the same way.

In landscape, the score, sheet or disc stays visible on the left as you scroll through controls on the right.

The width indicator shows 50% at 200 px and 100% at 400 px. In the score editor, hold one finger on a row and slide a second finger down for the next row or up for the previous one. Lift the second finger to stay on that row. Tap the corner icon to fill the phone screen or return to editing.

| Barcode type | Description |
|--------------|-------------|
| Wave | Explore changing stripe density and direction |
| Eight vertical stripes | Per-bar density; classic bass practice |
| Box glissando barcode | Horizontal period gradient; horizontal glissando |
| Box radial stripes | Rays from center; 2D pitch |
| Upload image | PNG/JPG, etc.; long strips scroll with wheel |
| Audio → barcode | Grayscale audio track, manual scan, reverse and print |

### Point scan and audio barcodes

Set width to 0 or use Point scan. Drag across the pattern. Halving the time to cross it doubles the pitch. Stop to silence or move left to reverse. In Audio → barcode, choose up to 10 seconds of audio or a grayscale image. The middle row is read at full resolution. Use Scan image to check playback, then drag to scratch. Automatic speed does not affect gestures.

Default 11025 columns/s and 800 mm/s give about 350 dpi. For an existing image adjust columns/s by ear. The preview spot setting models a rectangular blur only. Export a full-width PNG or print A4 landscape at 100%, check the 50 mm ruler and join strips without gaps. The default calibration track is 240 mm long and takes 0.30 s. Actual results depend on print and optics.

Audio defaults to min–max normalization. The GitHub reference preset targets mean 77 and standard deviation 38.4 based on the three sample images. Legacy symmetric is available for audio. Images default to their original gray levels. Adjust baseline, contrast, gamma and inversion while checking the clipping percentage. Changing the preset resets the adjustments. Print comparisons includes a 1.5× wider version of your current settings. Scan it 1.5× faster to preserve pitch. Join matching letters in numeric order across pages.

### Score editor

Compose **row by row**; each row is one barcode. **Frame rate & line width** lock for pitch (`f ≈ rate × width / period`); **scan direction** stays adjustable.

- **Vertical stripes / Glissando stripes** — top matches vertical density; smooth fan below (not pasted)
- **Chord (test)** — interleaved bars; **Weave count** (e.g. 2 notes ×2 → ABAB)
- **Paste note names** — e.g. `G4 G4 A4 …` → **Generate score**; live preview syncs with the score; **X** pinned rows highlight in red
- **Edit selected row** — point at a row, press **X** to pin; change pitch or switch **Vertical stripes** ↔ **Glissando stripes**
- **MIDI input** — **Connect MIDI device**; release all keys to add one row (chord if multiple keys)
- **Export PNG** — **With note names** / **Barcode only**; **Long strip** or **A4 pages (print)**
- **Load demo: Happy Birthday**

**Wheel** scrolls the score; **Delete** removes the pointed/pinned row; hover shows **Live pitch** without clicking.

---

## Mirror / scan

| Control | Default | Notes |
|---------|---------|-------|
| Frame rate (mirror) | 22 Hz | **0** → drag to scan manually |
| Scan line width | 200 px | **0** → point laser (sample along path) |
| Spot width | 2 px | Spatial smoothing along the scan line |
| Sensor response | 0.5 | Lower values attenuate more detail |
| Turn easing | 0% | From linear to sinusoidal sweeps. Scores use linear sweeps. |
| Mirror swing (forward + reverse audio) | on | Barcoder-style ping-pong waveform |
| Barcoder window | on | Edge fade on each segment |

For uniform stripes, `pitch ≈ one-way passes per second × projected scan width / stripe period`. Playback uses the audio clock with phase-matched changes. The optics and mirror are approximations pending hardware calibration.

Use the spot control in point mode to adjust the circular aperture. In the voice editor, move over the strip to inspect actual gray values. Click a pitch in the score preview to pin it. Undo and redo are local to the current page.

Score **Vertical stripes** use fractional periods for accurate pitch; **Barcode play** modes use integer-pixel stripes for crisp rendering.

---

## Quick reference

- **Scan & play:** hold mouse on stripes (red scan line when width > 0)
- **Line width:** wheel (in **Score editor**, wheel scrolls the score)
- **Scan direction:** Horizontal / Vertical / Follow (⊥ motion) / Angle
- **Pin row:** **X** (again to unpin)
- **Delete row:** **Delete**
- **Long image strip:** wheel or ↑↓

---

## Credits

Inspired by **ELECTRONICOS FANTASTICOS!** Barcoder / barcode bass work. This page is an independent web recreation for learning; not affiliated with the official project.
