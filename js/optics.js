/* Optical sound tracks. Each gray byte is one column of the original raster. */
(function (root) {
  "use strict";

  // Windowed sinc resampling. Limit bandwidth BEFORE decimation.
  function resample(mono, sourceRate, rate) {
    const n = Math.max(1, Math.round(mono.length * rate / sourceRate));
    const scale = Math.min(1, rate / sourceRate);
    const cutoff = 0.88 * scale;
    const radius = Math.ceil(20 / scale);
    const kernels = new Map();
    const audio = new Float32Array(n);
    // Remove only a constant offset before filtering. A second high-pass
    // changes the relative sizes of positive and negative speech peaks.
    let mean = 0;
    for (const v of mono) mean += v;
    mean /= Math.max(1, mono.length);
    const legacy = new Float32Array(n);
    const pole = Math.exp(-2 * Math.PI * 45 / rate);
    let dc = 0;
    for (let i = 0; i < n; i++) {
      const pos = i * sourceRate / rate;
      const base = Math.floor(pos);
      const phase = Math.round((pos - base) * 512);
      let kernel = kernels.get(phase);
      if (!kernel) {
        kernel = new Float32Array(radius * 2);
        let norm = 0;
        for (let j = 0; j < kernel.length; j++) {
          const x = j - radius + 1 - phase / 512;
          const y = Math.PI * cutoff * x;
          const w = 0.5 + 0.5 * Math.cos(Math.PI * x / radius);
          kernel[j] = w * (y === 0 ? 1 : Math.sin(y) / y);
          norm += kernel[j];
        }
        for (let j = 0; j < kernel.length; j++) kernel[j] /= norm;
        kernels.set(phase, kernel);
      }
      const start = base - radius + 1;
      let value = 0, weight = 0;
      for (let j = Math.max(0, -start); j < Math.min(kernel.length, mono.length - start); j++) {
        value += mono[start + j] * kernel[j];
        weight += kernel[j];
      }
      dc += (1 - pole) * (value - dc);
      legacy[i] = value - dc;
      audio[i] = value - mean * weight;
    }
    return { audio, legacy };
  }

  function stats(values) {
    let min = Infinity, max = -Infinity, sum = 0, energy = 0;
    for (const v of values) {
      min = Math.min(min, v);
      max = Math.max(max, v);
      sum += v;
      energy += v * v;
    }
    const mean = sum / values.length;
    const sd = Math.sqrt(Math.max(0, energy / values.length - mean * mean));
    return { min, max, mean, sd };
  }

  // The three supplied PNG center rows have mean levels 74.13, 66.71,
  // 90.60 and standard deviations 41.89, 38.43, 34.90 (equal weight).
  function mapGray(source, options = {}) {
    const { mode = "minmax", contrast = 100, gamma = 1, invert = false } = options;
    const values = source.image || (mode === "legacy" ? source.legacy : source.audio);
    const { min, max, mean, sd } = stats(values);
    let pivot = mean, center = 128, scale = 0;
    if (mode === "original" && source.image) {
      center = mean;
      scale = 1;
    } else if (mode === "legacy") {
      pivot = 0;
      scale = 120 / Math.max(Math.abs(min), Math.abs(max), 0.01);
    } else if (max - min > 1e-6) {
      scale = 255 / (max - min);
      center = (mean - min) * scale;
      if (mode === "reference") {
        center = 77;
        // Limit extra gain on recordings containing isolated loud clicks.
        scale = Math.min(scale * 1.5, 38.4 / sd);
      }
    }
    center = options.center ?? center;
    const gray = new Uint8Array(values.length);
    let clipped = 0;
    const gain = scale * contrast / 100;
    for (let i = 0; i < values.length; i++) {
      const v = center + (values[i] - pivot) * gain;
      if (v < -1e-6 || v > 255 + 1e-6) clipped++;
      const limited = Math.min(255, Math.max(0, v));
      const level = gamma === 1 ? limited : 255 * Math.pow(limited / 255, gamma);
      gray[i] = invert ? 255 - Math.round(level) : Math.round(level);
    }
    return { gray, center, clipped, ...stats(gray) };
  }

  function encode(mono, sourceRate, rate, options) {
    return mapGray(resample(mono, sourceRate, rate), options).gray;
  }

  // Read a horizontal scan from the unscaled file, even beyond canvas width limits.
  function centerRow(image) {
    const w = image.naturalWidth, h = image.naturalHeight;
    const gray = new Uint8Array(w);
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(w, 4096);
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    for (let x = 0; x < w; x += canvas.width) {
      const len = Math.min(canvas.width, w - x);
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, len, 1);
      ctx.drawImage(image, x, Math.floor(h / 2), len, 1, 0, 0, len, 1);
      const data = ctx.getImageData(0, 0, len, 1).data;
      for (let j = 0; j < len; j++) {
        const p = j * 4;
        gray[x + j] = Math.round((data[p] + data[p + 1] + data[p + 2]) / 3);
      }
    }
    return gray;
  }

  // Optional rectangular optical aperture in units of original pixels.
  function lineReader(gray, diameter = 0) {
    let level = gray;
    if (diameter > 1) {
      const sum = new Float64Array(gray.length + 1);
      for (let i = 0; i < gray.length; i++) sum[i + 1] = sum[i] + gray[i];
      const integral = x => {
        const j = Math.floor(x);
        return sum[j] + (x - j) * (gray[j] || 0);
      };
      level = Float32Array.from(gray, (_, i) => {
        const a = Math.max(0, i + 0.5 - diameter / 2);
        const b = Math.min(gray.length, i + 0.5 + diameter / 2);
        return (integral(b) - integral(a)) / (b - a);
      });
    }
    return x => {
      const p = Math.max(0, Math.min(level.length - 1, x));
      const i = Math.floor(p);
      const a = level[i], b = level[Math.min(i + 1, level.length - 1)];
      return (a + (b - a) * (p - i) - 128) / 128;
    };
  }

  function rasterReader(ctx, w, h) {
    const pw = ctx.canvas.width, ph = ctx.canvas.height;
    const pixels = ctx.getImageData(0, 0, pw, ph).data;
    function value(i) {
      return (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 382.5 - 1;
    }
    return (x, y) => {
      x = Math.max(0, Math.min(pw - 1, x * pw / w - 0.5));
      y = Math.max(0, Math.min(ph - 1, y * ph / h - 0.5));
      const i = Math.floor(x), j = Math.floor(y);
      const offset = (j * pw + i) * 4;
      const right = i < pw - 1 ? 4 : 0, down = j < ph - 1 ? pw * 4 : 0;
      const tx = x - i, ty = y - j;
      return (1 - ty) * ((1 - tx) * value(offset) + tx * value(offset + right))
        + ty * ((1 - tx) * value(offset + down) + tx * value(offset + down + right));
    };
  }

  // A circular spot averages a patch of the printed pattern in both axes.
  // Quadrature points are precomputed once per gesture in logical pixels.
  function spotReader(read, diameter) {
    if (!(diameter > 0) || !read) return read;
    const taps = [];
    const radius = diameter/2;
    const steps = Math.max(1,Math.ceil(radius*1.5));
    let sum = 0;
    for (let j=-steps; j<=steps; j++) {
      for (let i=-steps; i<=steps; i++) {
        const r2 = (i*i+j*j)/(steps*steps);
        if (r2>1) continue;
        const weight = Math.exp(-2*r2);
        taps.push([i*radius/steps,j*radius/steps,weight]);
        sum+=weight;
      }
    }
    return (x,y) => {
      let v=0;
      for (let i=0;i<taps.length;i++) {
        const tap=taps[i];
        v+=tap[2]*read(x+tap[0],y+tap[1]);
      }
      return v/sum;
    };
  }

  // Sample continuous motion, including both endpoints for AudioParam automation.
  function trace(read, a, b, frames) {
    const data = new Float32Array(frames + 1);
    for (let i = 0; i <= frames; i++) {
      const u = i / frames;
      data[i] = read(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u);
    }
    return data;
  }

  // A held point produces a DC level. AC coupling suppresses it, even between events.
  class Needle {
    constructor(ctx, output, read, start, {gain=.38,highpass=24,lookahead}={}) {
      this.ctx = ctx;
      // Offline rendering intentionally queues the complete trajectory.
      this.live = typeof ctx.startRendering !== "function";
      this.lookahead = lookahead ?? (this.live ? .005 : .032);
      this.read = read;
      this.prev = start;
      this.base = read(start.x, start.y);
      const hp = this.hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = highpass;
      hp.Q.value = -3;
      this.gain = ctx.createGain();
      this.gain.gain.value = gain;
      hp.connect(this.gain).connect(output);
      this.startSource();
    }

    startSource(initial = 0) {
      const source = this.source = this.ctx.createConstantSource();
      source.offset.value = initial;
      source.connect(this.hp);
      source.onended = () => {
        source.disconnect();
        if (source !== this.source) return;
        this.hp.disconnect();
        this.gain.disconnect();
      };
      source.start();
      this.end = 0;
    }

    move(point) {
      const a = this.prev;
      const elapsed = (point.time - a.time) / 1000;
      if (elapsed <= 0) return;
      this.prev = point;
      if (a.x === point.x && a.y === point.y) return;
      // After a pause only the final input interval represents motion.
      const dt = elapsed > (this.live ? .048 : .085) ? 1 / 60 : elapsed;
      const frames = Math.max(2, Math.round(dt * this.ctx.sampleRate));
      const data = trace(this.read, a, point, frames);
      const now = this.ctx.currentTime;
      // The device clock can stall while the first touch wakes the audio
      // hardware. Replacing the source drops stale input, even in browsers
      // where cancelling automation leaves an in-progress curve active.
      if (this.live && this.end > now + .032) {
        this.source.stop();
        this.startSource(data[0] - this.base);
      }
      for (let i = 0; i < data.length; i++) data[i] -= this.base;
      const restart = this.end < now + 0.001 || elapsed > 0.085;
      const at = restart ? Math.max(this.end, now + this.lookahead) : this.end;
      const duration = frames / this.ctx.sampleRate;
      this.source.offset.setValueCurveAtTime(data, at, duration);
      // Web Audio clamps a late start to the render clock. On a busy phone
      // the clock may have advanced while the browser copied the curve.
      this.end = Math.max(at, this.ctx.currentTime) + duration + 1e-8;
      return { data, dt, dx: point.x - a.x, dy: point.y - a.y };
    }

    stop(immediate = false) {
      const at = immediate ? this.ctx.currentTime : Math.max(this.end, this.ctx.currentTime);
      this.gain.gain.setTargetAtTime(0, at, 0.003);
      this.source.stop(at + 0.018);
    }
  }

  // 8-bit grayscale PNG. Up-filter identical rows to avoid a huge RGBA canvas.
  function integer(n) {
    const bytes = new Uint8Array(4);
    new DataView(bytes.buffer).setUint32(0, n);
    return bytes;
  }

  function chunk(type, body) {
    const data = new Uint8Array(4 + body.length);
    data.set(new TextEncoder().encode(type));
    data.set(body, 4);
    let crc = -1;
    for (const b of data) {
      crc ^= b;
      for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return [integer(body.length), data, integer(~crc)];
  }

  async function png(gray, rate, speed) {
    const ppm = Math.round(1000 * rate / speed);
    const height = Math.max(1, Math.min(2067, Math.round(ppm * 0.15), Math.floor(24e6 / gray.length)));
    const row = new Uint8Array(gray.length + 1);
    row[0] = 2;
    const stream = new CompressionStream("deflate");
    const bytes = new Response(stream.readable).arrayBuffer();
    const writer = stream.writable.getWriter();
    await writer.write(new Uint8Array([0]));
    await writer.write(gray);
    for (let i = 1; i < height; i++) await writer.write(row);
    await writer.close();
    return new Blob([
      new Uint8Array([137,80,78,71,13,10,26,10]),
      ...chunk("IHDR", new Uint8Array([...integer(gray.length), ...integer(height), 8,0,0,0,0])),
      ...chunk("pHYs", new Uint8Array([...integer(ppm), ...integer(ppm), 1])),
      ...chunk("IDAT", new Uint8Array(await bytes)),
      ...chunk("IEND", new Uint8Array(0))
    ], { type: "image/png" });
  }

  // Canvas encoders often default to 96 dpi. Set the intended paper scale
  // explicitly, preserving the compressed pixels and all other PNG chunks.
  async function printPNG(canvas,dpi) {
    const file=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
    if(!file) throw new Error("PNG");
    const bytes=await file.arrayBuffer(), view=new DataView(bytes);
    const ppm=Math.round(dpi/0.0254);
    const parts=[bytes.slice(0,8)];
    for(let i=8;i<bytes.byteLength;) {
      const end=i+12+view.getUint32(i);
      const tag=view.getUint32(i+4);
      if(tag!==0x70485973)parts.push(file.slice(i,end)); // pHYs
      if(tag===0x49484452)parts.push(...chunk("pHYs",new Uint8Array([...integer(ppm),...integer(ppm),1])));
      i=end;
    }
    return new Blob(parts,{type:"image/png"});
  }

  const api = { resample, mapGray, encode, centerRow, lineReader, rasterReader, spotReader, trace, Needle, png, printPNG };
  if (typeof module !== "undefined") module.exports = api;
  else root.BarcoderOptics = api;
})(globalThis);
