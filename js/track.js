/* Gray optical soundtrack editor. The original audio is used only to create pixels. */
(function (root) {
  "use strict";
  const optics = root.BarcoderOptics;
  const el = id => document.getElementById(id);
  const t = (key, args) => root.BarcoderI18n.t(key, args);

  function stripCanvas(gray, width) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = 1;
    const ctx = canvas.getContext("2d");
    const pixels = ctx.createImageData(width, 1);
    for (let i = 0; i < width; i++) {
      const a = Math.floor(gray.length * i / width);
      const b = Math.max(a + 1, Math.floor(gray.length * (i + 1) / width));
      let v = 0;
      for (let j = a; j < b; j++) v += gray[j];
      pixels.data.fill(Math.round(v / (b - a)), i * 4, i * 4 + 3);
      pixels.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas;
  }

  // The entire strip is partitioned at pixel boundaries. No margins inside joins.
  function printTrack(variants, rate, speed) {
    const doc = document.createElement("div");
    doc.id = "track-pages";
    const compare = variants.length > 1;
    const length = variants[0].gray.length;
    const capacity = Math.floor(rate * 250 / (compare ? speed * 1.5 : speed));
    const count = Math.ceil(length / capacity);
    // Balance the cuts so the last piece is never a tiny sliver.
    const perRow = Math.ceil(length / count);
    let page;
    for (let i = 0; i < count; i++) {
      if (compare || i % 5 === 0) {
        page = document.createElement("section");
        doc.append(page);
        const header = document.createElement("header");
        header.textContent = "BARCODER   /   " + rate + " px/s   ·   " + speed + " mm/s   ·   " +
          (length / rate).toFixed(3) + " s    /    " + (compare ? t("tone.join") : t("bar.join"));
        const ruler = document.createElement("b");
        ruler.textContent = "50 mm";
        header.append(ruler);
        page.append(header);
      }
      for (const [index, variant] of variants.entries()) {
        const part = variant.gray.subarray(i * perRow, (i + 1) * perRow);
        const sweep = speed * (variant.wide ? 1.5 : 1);
        const mm = part.length * sweep / rate;
        const title = document.createElement("div");
        const group = compare ? String.fromCharCode(65 + index) : "";
        title.textContent = group + (i + 1) + "/" + count + "   →   " + mm.toFixed(2) +
          " mm   ·   " + sweep + " mm/s   ·   " + variant.label;
        const canvas = stripCanvas(part, part.length);
        canvas.style.width = mm + "mm";
        page.append(title, canvas);
      }
    }
    document.getElementById("track-pages")?.remove();
    document.body.append(doc);
    document.body.classList.add("printing-track");
    window.addEventListener("afterprint", () => {
      doc.remove();
      document.body.classList.remove("printing-track");
    }, { once: true });
    window.print();
  }

  class SoundTrack {
    constructor(player, cancelGesture, bindRange) {
      this.player = player;
      this.cancelGesture = cancelGesture;
      this.serial = 0;
      this.rate = Number(el("bass-audio-cps").value);
      this.speed = 800;
      this.spot = 0;
      this.gray = null;
      this.source = null;
      this.name = "";
      this.examples = new Map();
      for (const button of document.querySelectorAll("[data-example]")) {
        const name = button.dataset.example;
        const gray = Uint8Array.from(atob(root.BarcoderExamples[name]), c => c.charCodeAt(0));
        this.examples.set(name, gray);
        const thumb = stripCanvas(gray, 420);
        thumb.setAttribute("aria-hidden", "true");
        button.prepend(thumb);
      }
      this.bindToneControls(bindRange);
      el("bass-audio-cps").onchange = e => {
        this.rate = Number(e.target.value);
        this.refresh(true);
      };
      el("bass-audio-test").onclick = () => {
        this.serial++;
        el("bass-audio-file").value = "";
        const samples = new Float32Array(14400);
        const tones = [300, 900, 1800, 3000];
        for (let i = 0; i < samples.length; i++) {
          const j = i % 3600;
          const gain = Math.min(1, j / 180, (3599 - j) / 180);
          samples[i] = gain * Math.sin(2 * Math.PI * tones[Math.floor(i / 3600)] * j / 48000);
        }
        this.setAudio(samples, 48000, "300-900-1800-3000Hz");
      };
      el("bass-audio-export").onclick = async () => {
        const opt = this.settings();
        const tag = [opt.mode, opt.center ?? "auto", opt.contrast, opt.gamma, opt.invert ? "inv" : "pos"].join("-");
        const name = this.name.replace(/\.[^.]+$/, "") + "-" + tag + "-" + this.rate + "cps-" + this.speed + "mmps.png";
        try {
          const file = await optics.png(this.gray, this.rate, this.speed);
          const a = document.createElement("a");
          a.href = URL.createObjectURL(file);
          a.download = name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        } catch (err) {
          this.status(t("bar.audioFail", { msg: err.message }));
        }
      };
      el("bass-audio-print").onclick = () => this.print(false);
      el("gray-compare").onclick = () => this.print(true);
      el("track-play").onclick = () => this.play(false);
      el("track-reverse").onclick = () => this.play(true);
      el("track-stop").onclick = () => { this.cancelGesture(); this.stop(); };
      el("track-rate").onchange = () => { if (this.source) this.play(this.reverse); };
    }

    bindToneControls(bindRange) {
      for (const key of ["center", "contrast", "gamma"]) {
        bindRange(el("gray-" + key), {
          onChange: () => {
            if (key === "center") el("gray-auto").checked = false;
            this.refresh(false);
          }
        });
      }
      el("gray-auto").onchange = el("gray-invert").onchange = () => this.refresh(false);
      el("gray-mode").onchange = el("gray-reset").onclick = () => {
        this.resetTone();
        this.refresh(false);
      };
    }

    setRange(key, value) {
      const input = el("gray-" + key);
      input.value = value;
      input._barcoderNum.value = input.value;
    }

    resetTone() {
      el("gray-auto").checked = true;
      el("gray-invert").checked = false;
      this.setRange("center", 128);
      this.setRange("gamma", 1);
      this.setRange("contrast", 100);
    }

    settings() {
      return {
        mode: el("gray-mode").value,
        center: el("gray-auto").checked ? null : Number(el("gray-center").value),
        contrast: Number(el("gray-contrast").value),
        gamma: Number(el("gray-gamma").value),
        invert: el("gray-invert").checked
      };
    }

    print(compare) {
      this.stop();
      this.cancelGesture();
      const opt = this.settings();
      const label = t("tone." + opt.mode) + "   B " + this.mapping.center.toFixed(1) +
        "   C " + opt.contrast + "%   γ " + opt.gamma + (opt.invert ? "   INV" : "");
      const current = { gray: this.gray, label };
      const variants = [];
      if (compare) {
        for (const mode of [this.mono ? "legacy" : "original", "minmax", "reference"]) {
          const mapped = optics.mapGray(this.signal, {mode});
          variants.push({ gray: mapped.gray, label: t("tone." + mode) + "   B " + mapped.center.toFixed(1) });
        }
        if (opt.center != null || opt.contrast !== 100 || opt.gamma !== 1 || opt.invert) variants.push(current);
        variants.push({ ...current, wide: true, label: "1.5×   " + label });
      } else {
        variants.push(current);
      }
      printTrack(variants, this.rate, this.speed);
    }

    status(message) {
      el("bass-audio-status").textContent = message;
    }

    setAudio(mono, sr, name) {
      this.selectExample(null);
      if (this.signal?.image) {
        this.resetTone();
        el("gray-mode").value = "minmax";
      }
      el("gray-mode").querySelector('[value="original"]').disabled = true;
      el("gray-mode").querySelector('[value="legacy"]').disabled = false;
      this.name = name;
      this.mono = mono;
      this.sr = sr;
      this.refresh(true);
    }

    selectExample(name) {
      this.currentExample = name;
      for (const button of document.querySelectorAll("[data-example]")) {
        button.setAttribute("aria-pressed", String(button.dataset.example === name));
      }
      this.onExampleChange?.();
    }

    loadExample(name) {
      const gray = this.examples.get(name);
      if (!gray) return;
      ++this.serial;
      el("bass-audio-file").value = "";
      el("track-rate").value = "1";
      el("bass-audio-cps").value = "11025";
      this.rate = 11025;
      if (this.spot) el("bass-spot")._barcoderSetValue(0);
      this.setImage(gray, name + ".png", name);
    }

    setImage(gray, filename, example = null) {
      this.selectExample(example);
      this.mono = null;
      this.signal = { image: gray };
      this.resetTone();
      el("gray-mode").querySelector('[value="original"]').disabled = false;
      el("gray-mode").querySelector('[value="legacy"]').disabled = true;
      el("gray-mode").value = "original";
      this.name = filename;
      this.refresh(false);
    }

    async importImage(file, serial) {
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        if (serial !== this.serial) return;
        const gray = optics.centerRow(img);
        const meta = file.name.match(/-(\d+)cps-(\d+)mmps\.png$/i);
        if (meta && [...el("bass-audio-cps").options].some(o => o.value === meta[1])) {
          this.rate = Number(meta[1]);
          el("bass-audio-cps").value = meta[1];
          el("bass-speed")._barcoderSetValue(Number(meta[2]));
        }
        this.setImage(gray, file.name);
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    refresh(encode) {
      this.stop();
      this.cancelGesture();
      if (encode && this.mono) this.signal = optics.resample(this.mono, this.sr, this.rate);
      if (!this.signal) return;
      const opt = this.settings();
      this.mapping = optics.mapGray(this.signal, opt);
      this.gray = this.mapping.gray;
      if (opt.center == null) this.setRange("center", Math.round(this.mapping.center));
      this.revision = (this.revision || 0) + 1;
      this.preview = stripCanvas(this.gray, Math.min(2400, this.gray.length));
      this.read = optics.lineReader(this.gray, this.spot * this.rate / this.speed);
      for (const id of ["track-play", "track-reverse", "track-stop", "bass-audio-export", "bass-audio-print", "gray-compare"]) {
        el(id).disabled = false;
      }
      this.summary();
    }

    summary() {
      if (!this.gray) return;
      const { min, max, mean, sd, clipped } = this.mapping;
      const report = el("gray-stats");
      report.textContent = t("tone.stats", {
        min, max, mean: mean.toFixed(1), sd: sd.toFixed(1),
        clip: (100 * clipped / this.gray.length).toFixed(2)
      });
      report.classList.toggle("clipping", clipped > 0);
      const seconds = this.gray.length / this.rate;
      el("voice-duration").textContent = seconds.toFixed(3) + " s";
      this.status(this.name + "   ·   " + this.gray.length + " px   ·   " + seconds.toFixed(3) +
        " s   ·   " + (seconds * this.speed).toFixed(1) + " mm   ·   " +
        (25.4 * this.rate / this.speed).toFixed(0) + " dpi   ·   " +
        (this.speed / this.rate).toFixed(3) + " mm/px");
    }

    stop() {
      if (this.source) {
        this.source.stop();
        this.source.disconnect();
        this.source = null;
      }
      el("track-position").textContent = "—";
    }

    play(reverse) {
      this.cancelGesture();
      this.stop();
      const ctx = this.player.ctx;
      if (!this.gray || !ctx || !this.player.enabled) return;
      if (ctx.state === "suspended") ctx.resume();
      this.reverse = reverse;
      const duration = this.gray.length / this.rate / Number(el("track-rate").value);
      const frames = Math.max(1, Math.round(duration * ctx.sampleRate));
      const buf = ctx.createBuffer(1, frames, ctx.sampleRate);
      const data = buf.getChannelData(0);
      const step = this.gray.length / frames;
      const pole = Math.exp(-2 * Math.PI * 24 / ctx.sampleRate);
      let dc = this.read(reverse ? this.gray.length - 1 : 0);
      for (let i = 0; i < frames; i++) {
        const v = this.read(reverse ? this.gray.length - 1 - i * step : i * step);
        dc += (1 - pole) * (v - dc);
        data[i] = 0.38 * (v - dc) * Math.min(1, i / 100, (frames - i) / 100);
      }
      const src = ctx.createBufferSource();
      this.source = src;
      src.buffer = buf;
      src.connect(this.player.master);
      src.onended = () => { if (this.source === src) this.stop(); };
      this.started = ctx.currentTime;
      src.start(this.started);
    }

    // Magnify individual columns, independent of the downsampled overview.
    inspect(fraction) {
      const box = document.querySelector(".inspection");
      box.hidden = !this.gray;
      if (!this.gray) return;
      const index = Math.max(0, Math.min(this.gray.length-1, Math.floor(this.gray.length*fraction)));
      const key = this.revision + "/" + index;
      if (this.detailKey === key) return;
      this.detailKey = key;
      const canvas = el("gray-detail");
      const ctx = canvas.getContext("2d");
      const count = Math.min(192, this.gray.length);
      const first = Math.min(this.gray.length-count, Math.max(0, index-Math.floor(count/2)));
      const step = canvas.width/count;
      for (let i=0; i<count; i++) {
        const v = this.gray[first+i];
        ctx.fillStyle = "rgb("+v+","+v+","+v+")";
        ctx.fillRect(Math.floor(i*step),0,Math.ceil(step)+1,canvas.height);
      }
      ctx.fillStyle = "#ff3021";
      ctx.fillRect(Math.floor((index-first+.5)*step)-2,0,4,canvas.height);
      el("gray-location").textContent = "#"+(index+1)+"   "+this.gray[index]+"/255";
      document.querySelector(".track-time").textContent = (fraction*this.gray.length/this.rate).toFixed(3)+" s";
    }

    draw(ctx, w, h) {
      if (!this.preview) {
        ctx.fillStyle = "#555";
        ctx.save();
        ctx.textAlign="center";
        ctx.font = "24px sans-serif";
        ctx.fillText(t("bar.pickAudio"), w/2, h/2+10, w*.9);
        ctx.restore();
        return null;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.preview, 0, 0, w, h);
      if (!this.source) return null;
      const fraction = Math.min(1, (this.player.ctx.currentTime - this.started) / this.source.buffer.duration);
      const x = this.reverse ? 1 - fraction : fraction;
      el("track-position").textContent = (x * this.gray.length / this.rate).toFixed(2) + " s";
      return x * w;
    }
  }
  root.BarcoderTrack = SoundTrack;
})(globalThis);
