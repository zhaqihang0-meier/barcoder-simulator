/**
 * Barcoder 页面入口（普通 script，支持 file:// 与本地服务器）
 */
(function () {
  "use strict";

  function t(key, params) {
    if (typeof BarcoderI18n !== "undefined" && BarcoderI18n.t) {
      return BarcoderI18n.t(key, params);
    }
    return key;
  }

  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

  function hzToNoteName(hz) {
    if (!hz || hz < 20 || hz > 20000) return "—";
    const semitones = Math.round(12 * Math.log2(hz / 440));
    const note = NOTE_NAMES[((semitones % 12) + 12 + 9) % 12];
    const octave = 4 + Math.floor((semitones + 9) / 12);
    return note + octave;
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  const BAR_COUNT = 8;
  const touchInput = window.matchMedia("(any-pointer:coarse)");
  const CANVAS_WIDTH = 900;
  const CANVAS_HEIGHT = 880;
  /** 语音转条码：最长音频（秒） */
  const AUDIO_BARCODE_MAX_SEC = 10;
  /** 宽铺满后高度不超过视口此倍数时，整图缩放入一屏（避免短谱频繁抽拉） */
  const IMAGE_ONE_SCREEN_RATIO = 1.45;
  /** 导出 PNG 时的倍率（打印更清晰） */
  const BARCODE_EXPORT_SCALE = 4;
  /** 语音条码预览高度。读图使用原始像素，与显示缩放无关。 */
  const AUDIO_BARCODE_VIEW_HEIGHT = 240;
  /** 绘制时条纹周期下限（像素），保证黑白各至少 1px */
  const BARCODE_MIN_PERIOD_PX = 2;
  /** A4 @ 96dpi（× BARCODE_EXPORT_SCALE ≈ 300dpi 打印） */
  const A4_PAGE_W = 794;
  const A4_PAGE_H = 1123;
  const A4_PAGE_MARGIN = 40;
  const A4_PAGE_FOOTER = 28;

  function pxSnap(v) {
    return Math.round(v);
  }

  function prepareBarcodeCtx(ctx) {
    ctx.imageSmoothingEnabled = false;
    if (typeof ctx.imageSmoothingQuality !== "undefined") ctx.imageSmoothingQuality = "low";
  }

  /** 曲线/放射纹等流线条码：抗锯齿平滑边缘 */
  function prepareSmoothBarcodeCtx(ctx) {
    ctx.imageSmoothingEnabled = true;
    if (typeof ctx.imageSmoothingQuality !== "undefined") ctx.imageSmoothingQuality = "high";
  }

  function glissCurveSteps(totalH, barW, exportScale) {
    const mul = Math.max(1, exportScale || 1);
    const base = Math.ceil(Math.max(totalH * 1.8, barW * 0.55));
    return clamp(base * mul, 96, 640);
  }

  function periodPxForDraw(period, minPx) {
    const floor = minPx != null ? minPx : BARCODE_MIN_PERIOD_PX;
    return Math.max(floor, pxSnap(period));
  }

  function downloadCanvasPng(canvas, filename) {
    const a = document.createElement("a");
    a.download = filename || "barcoder.png";
    a.href = canvas.toDataURL("image/png");
    a.click();
  }

  function syncCanvasResolution(canvas, ctx, logW, logH, fill) {
    const dpr = window.devicePixelRatio || 1;
    const cw = canvas.clientWidth;
    if (cw <= 0) return canvas._barcoderScale || 1;
    const scaleX = cw / logW;
    const scale = Math.min(Math.max(1, dpr*scaleX), 3);
    const bw = Math.round(logW * scale);
    const bh = Math.max(Math.round(logH * scale), fill ? Math.round(canvas.clientHeight*dpr) : 0);
    if (canvas.width !== bw || canvas.height !== bh || canvas._barcoderScale !== scale) {
      canvas.width = bw;
      canvas.height = bh;
      canvas._barcoderScale = scale;
    }
    ctx.setTransform(scale, 0, 0, fill ? bh/logH : scale, 0, 0);
    canvas._displayRatio = fill ? (canvas.clientHeight/logH)/(cw/logW) : 1;
    return scale;
  }

  function barcoderPitchHz(mirrorFreq, scanSpan, period) {
    if (!period || period <= 0 || mirrorFreq <= 0) return 0;
    return (mirrorFreq * scanSpan) / period;
  }

  function getVerticalBarsLayout(w, h) {
    const marginY = Math.round(h * 0.025);
    const marginX = Math.round(w * 0.025);
    const startX = marginX;
    const barW = Math.max(160, w - startX - marginX);
    const availH = h - marginY * 2;
    const gap = Math.max(8, Math.round(availH * 0.014));
    const barH = Math.max(48, Math.floor((availH - (BAR_COUNT - 1) * gap) / BAR_COUNT));
    return {
      barW,
      barH,
      startX,
      startY: marginY,
      gap,
    };
  }

  // Draw two interleaved waves as a continuous optical grating. Each
  // stripe is bounded by the same monotone coordinate field.
  function drawWave(ctx, w, h, density) {
    const count = Math.round(55 * density);
    const xAt = (u, v) => {
      const x = u * 2 - 1, y = v * 2 - 1;
      const r = Math.hypot(x * 1.14, y * .76);
      const warp = .096 * Math.sin(y*3.4 + x*2.6) +
        .062 * Math.sin(5.4*r - 1.7*y + .6) + .034*Math.cos(3*x - 4*y);
      return (u + warp) * w;
    };
    ctx.fillStyle="#080808";
    for(let i=-Math.ceil(count*.22);i<count*1.23;i++){
      ctx.beginPath();
      const a=i/count;
      for(let j=0;j<=150;j++){
        const v=j/150;
        ctx.lineTo(xAt(a,v),v*h);
      }
      for(let j=150;j>=0;j--){
        const v=j/150;
        const duty=.49+.18*Math.sin(a*7+v*4)*Math.cos(v*6-a*3);
        ctx.lineTo(xAt(a+duty/count,v),v*h);
      }
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawRectStripesV(ctx, dx, dy, w, h, period, duty, stripeNum, minPeriodPx, drawBorder) {
    prepareBarcodeCtx(ctx);
    dx = pxSnap(dx);
    dy = pxSnap(dy);
    w = pxSnap(w);
    h = pxSnap(h);
    const p = periodPxForDraw(period, minPeriodPx);
    const d = duty != null ? duty : 0.5;
    const bw = Math.max(1, pxSnap(p * d));
    const ww = Math.max(1, p - bw);
    let x = dx;
    const xEnd = dx + w;
    let i = 0;
    while (x < xEnd && i < stripeNum) {
      const blackW = Math.min(bw, xEnd - x);
      if (blackW > 0) {
        ctx.fillStyle = "#000";
        ctx.fillRect(pxSnap(x), dy, blackW, h);
      }
      x += blackW;
      if (x >= xEnd) break;
      const whiteW = Math.min(ww, xEnd - x);
      if (whiteW > 0) {
        ctx.fillStyle = "#fff";
        ctx.fillRect(pxSnap(x), dy, whiteW, h);
      }
      x += whiteW;
      i++;
    }
    if (drawBorder !== false) {
      ctx.strokeStyle = "#bbb";
      ctx.lineWidth = 1;
      ctx.strokeRect(dx + 0.5, dy + 0.5, w - 1, h - 1);
    }
  }

  /** 与 drawRectStripesV 同周期的黑白条带（用于滑音扇形段） */
  function scoreStripeRuns(barW, period, duty) {
    const p = Math.max(SCORE_STRIPE_PERIOD_MIN, period);
    const d = duty != null ? duty : 0.5;
    const runs = [];
    let x = 0;
    while (x < barW) {
      const bw = p * d;
      const ww = p * (1 - d);
      const xBlackEnd = Math.min(x + bw, barW);
      if (xBlackEnd > x) runs.push({ x0: x, x1: xBlackEnd, black: true });
      const xWhiteEnd = Math.min(x + p, barW);
      if (xWhiteEnd > xBlackEnd) runs.push({ x0: xBlackEnd, x1: xWhiteEnd, black: false });
      x += p;
    }
    return runs;
  }

  function getGlissandoBoxGeom(w, h) {
    return {
      x: Math.round(w * 0.025),
      y: Math.round(h * 0.04),
      w: Math.round(w * 0.95),
      h: Math.round(h * 0.92),
      minPeriod: 6,
      maxPeriod: 72,
    };
  }

  /** 方框内竖纹：左密（高音）→ 右疏（低音），参考 twin fan 横向渐变 */
  function drawBoxGlissando(ctx, w, h, globalDensity) {
    prepareBarcodeCtx(ctx);
    const g = getGlissandoBoxGeom(w, h);
    const minP = Math.max(BARCODE_MIN_PERIOD_PX, g.minPeriod / globalDensity);
    const maxP = Math.max(minP + 6, g.maxPeriod / globalDensity);

    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);

    let x = pxSnap(g.x);
    let black = true;
    const xEnd = g.x + g.w;
    while (x < xEnd) {
      const t = clamp((x - g.x) / g.w, 0, 1);
      const period = periodPxForDraw(minP + t * (maxP - minP));
      const bw = Math.max(1, pxSnap(period * 0.5));
      const ww = Math.max(1, period - bw);
      if (black) {
        ctx.fillStyle = "#000";
        ctx.fillRect(x, g.y, Math.min(bw, xEnd - x), g.h);
      } else {
        ctx.fillStyle = "#fff";
        ctx.fillRect(x, g.y, Math.min(ww, xEnd - x), g.h);
      }
      x += black ? bw : ww;
      black = !black;
    }

  }

  function boxRadialApex(w, h) {
    const g = getGlissandoBoxGeom(w, h);
    return { g, ax: g.x, ay: g.y + g.h * 0.5 };
  }

  /** 左密右疏：左侧仍最密，但整体周期拉大便于扫描辨音 */
  function cyclesAtBoxRadial(px, w, h, globalDensity) {
    const g = getGlissandoBoxGeom(w, h);
    const t = clamp((px - g.x) / g.w, 0, 1);
    const d = Math.max(0.15, globalDensity);
    const minC = 0.1 + 0.38 * Math.pow(d, 0.6);
    const maxC = Math.max(0.02, 0.04 + 0.1 * Math.pow(d, 0.45));
    return minC + t * (maxC - minC);
  }

  function radialFanAngleRange(g, ax, ay) {
    const minA = Math.atan2(g.y - ay, 2);
    const maxA = Math.atan2(g.y + g.h - ay, 2);
    return { minA, maxA };
  }

  /** 自左中点扇形展开的直线射线角度表（左密右疏，角度铺满方框） */
  function buildRadialRayAngles(w, h, globalDensity) {
    const { g, ax, ay } = boxRadialApex(w, h);
    const { minA, maxA } = radialFanAngleRange(g, ax, ay);
    const d = Math.max(0.15, globalDensity);
    const slices = Math.max(120, Math.floor(64 + 100 * Math.pow(d, 0.75)));
    const weights = [];
    let total = 0;
    for (let s = 0; s < slices; s++) {
      const u = (s + 0.5) / slices;
      const theta = minA + u * (maxA - minA);
      const xHit = ax + Math.cos(theta) * g.w * 0.85;
      const dens = cyclesAtBoxRadial(xHit, w, h, globalDensity);
      weights.push(dens);
      total += dens;
    }
    const angles = [minA];
    let acc = 0;
    for (let s = 0; s < slices; s++) {
      acc += weights[s] / total;
      angles.push(minA + acc * (maxA - minA));
    }
    angles[angles.length - 1] = maxA;
    return { g, ax, ay, angles };
  }

  /** 方框内自左边中点：直线射线铺满方框（无上下三角留白） */
  function drawBoxRadialFan(ctx, w, h, globalDensity) {
    prepareSmoothBarcodeCtx(ctx);
    const { g, ax, ay, angles } = buildRadialRayAngles(w, h, globalDensity);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(g.x, g.y, g.w, g.h);
    ctx.clip();
    const rMax = Math.hypot(g.w, g.h) * 2;
    for (let i = 0; i < angles.length - 1; i++) {
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + Math.cos(angles[i]) * rMax, ay + Math.sin(angles[i]) * rMax);
      ctx.lineTo(ax + Math.cos(angles[i + 1]) * rMax, ay + Math.sin(angles[i + 1]) * rMax);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? "#000" : "#fff";
      ctx.fill();
    }
    ctx.restore();
  }

  function getImageDisplayPlan(w, h, img) {
    if (!img || !img.complete) {
      return { mode: "empty", scale: 1, drawH: 0, maxScroll: 0, scrollable: false };
    }
    const widthScale = w / img.width;
    const widthFitH = img.height * widthScale;
    if (widthFitH <= h) {
      return { mode: "width-fit", scale: widthScale, drawH: widthFitH, maxScroll: 0, scrollable: false };
    }
    if (widthFitH <= h * IMAGE_ONE_SCREEN_RATIO) {
      const fitScale = Math.min(w / img.width, h / img.height);
      const drawH = img.height * fitScale;
      return { mode: "screen-fit", scale: fitScale, drawH, maxScroll: 0, scrollable: false };
    }
    return {
      mode: "strip-scroll",
      scale: widthScale,
      drawH: widthFitH,
      maxScroll: widthFitH - h,
      scrollable: true,
    };
  }

  function drawScrollableImage(ctx, w, h, img, scrollY) {
    prepareBarcodeCtx(ctx);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    const plan = getImageDisplayPlan(w, h, img);
    if (plan.mode === "empty") return plan;
    const drawW = Math.round(img.width * plan.scale);
    const dx = Math.round((w - drawW) * 0.5);
    if (plan.mode === "width-fit" || plan.mode === "screen-fit") {
      const dy = Math.round((h - plan.drawH) * 0.5);
      ctx.drawImage(img, 0, 0, img.width, img.height, dx, dy, drawW, Math.round(plan.drawH));
      return plan;
    }
    const maxScroll = plan.maxScroll;
    scrollY = clamp(scrollY, 0, maxScroll);
    const sy = scrollY / plan.scale;
    const sh = h / plan.scale;
    ctx.drawImage(img, 0, sy, img.width, sh, 0, 0, w, h);
    return plan;
  }

  function imageStripMetrics(w, h, img) {
    const plan = getImageDisplayPlan(w, h, img);
    return { drawH: plan.drawH, maxScroll: plan.maxScroll, scrollable: plan.scrollable };
  }

  /** 单声道混合 */
  function mixAudioBufferToMono(audioBuffer) {
    const len = audioBuffer.length;
    const out = new Float32Array(len);
    const nCh = audioBuffer.numberOfChannels;
    for (let ch = 0; ch < nCh; ch++) {
      const src = audioBuffer.getChannelData(ch);
      for (let i = 0; i < len; i++) out[i] += src[i] / nCh;
    }
    return out;
  }

  /** 截取前 maxSec 秒 */
  function trimAudioBuffer(ctx, audioBuffer, maxSec) {
    if (audioBuffer.duration <= maxSec) return audioBuffer;
    const sr = audioBuffer.sampleRate;
    const len = Math.floor(maxSec * sr);
    const out = ctx.createBuffer(audioBuffer.numberOfChannels, len, sr);
    for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
      out.copyToChannel(audioBuffer.getChannelData(ch).subarray(0, len), ch);
    }
    return out;
  }

  function drawBassScene(ctx, w, h, barDensities, globalDensity, mode, customImage, imageScrollY) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    if (mode === "audio") return;
    if (mode === "image") {
      if (customImage && customImage.complete) {
        drawScrollableImage(ctx, w, h, customImage, imageScrollY || 0);
      }
      return;
    }
    if(mode==="wave")return drawWave(ctx,w,h,globalDensity);
    if (mode === "vertical") {
      prepareBarcodeCtx(ctx);
      const L = getVerticalBarsLayout(w, h);
      for (let i = 0; i < BAR_COUNT; i++) {
        const y0 = L.startY + i * (L.barH + L.gap);
        const d = barDensities[i] * globalDensity;
        const period = periodPxForDraw(clamp(100 / d, BARCODE_MIN_PERIOD_PX, 100));
        const stripeNum = clamp(Math.floor(L.barW / period) + 2, 3, 4096);
        drawRectStripesV(ctx, L.startX, y0, L.barW, L.barH, period, 0.5, stripeNum, BARCODE_MIN_PERIOD_PX, false);
      }
    } else if (mode === "box-radial") {
      drawBoxRadialFan(ctx, w, h, globalDensity);
    } else {
      drawBoxGlissando(ctx, w, h, globalDensity);
    }
  }

  const NOTE_SEMITONE = {
    C: 0,
    "C#": 1,
    Db: 1,
    D: 2,
    "D#": 3,
    Eb: 3,
    E: 4,
    F: 5,
    "F#": 6,
    Gb: 6,
    G: 7,
    "G#": 8,
    Ab: 8,
    A: 9,
    "A#": 10,
    Bb: 10,
    B: 11,
  };

  /** 每个半音可选音名（黑键含升、降两种写法） */
  const CHROMATIC_SPELLINGS = [
    ["C"],
    ["C#", "Db"],
    ["D"],
    ["D#", "Eb"],
    ["E"],
    ["F"],
    ["F#", "Gb"],
    ["G"],
    ["G#", "Ab"],
    ["A"],
    ["A#", "Bb"],
    ["B"],
  ];

  function noteToHz(noteName, octave) {
    const semi = NOTE_SEMITONE[noteName];
    if (semi === undefined) return 440;
    const midi = (octave + 1) * 12 + semi;
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  /** 解析 "C#4" / "Db4" / "B0" */
  function parsePitchToken(token) {
    const m = String(token).match(/^([A-G](?:#|b)?)(\d+)$/);
    if (!m) return null;
    const note = m[1];
    if (NOTE_SEMITONE[note] === undefined) return null;
    return { note, octave: parseInt(m[2], 10) };
  }

  const SCORE_BULK_REST = new Set(["-", "_", ".", "r", "rest", "休", "z", "x"]);

  /** 批量输入：支持 C4、缺省八度、休止符、C4+E4 合音、(C4 E4 G4) */
  function parseSinglePitchLoose(str) {
    const s = String(str).trim();
    if (!s) return null;
    const m = s.match(/^([A-Ga-g])(#|b)?(\d+)?$/);
    if (!m) return null;
    const note = m[1].toUpperCase() + (m[2] || "");
    if (NOTE_SEMITONE[note] === undefined) return null;
    const octave = m[3] != null ? parseInt(m[3], 10) : 4;
    if (octave < SCORE_OCTAVE_MIN || octave > SCORE_OCTAVE_MAX) return null;
    return { note, octave };
  }

  function tokenizeScoreBulkText(text) {
    const tokens = [];
    let i = 0;
    const s = String(text).trim();
    while (i < s.length) {
      while (i < s.length && /[\s,;|、\n\r]/.test(s[i])) i++;
      if (i >= s.length) break;
      if (s[i] === "(") {
        let depth = 1;
        let j = i + 1;
        while (j < s.length && depth > 0) {
          if (s[j] === "(") depth++;
          else if (s[j] === ")") depth--;
          j++;
        }
        tokens.push(s.slice(i + 1, j - 1));
        i = j;
        continue;
      }
      let j = i;
      while (j < s.length && !/[\s,;|、\n\r(]/.test(s[j])) j++;
      tokens.push(s.slice(i, j));
      i = j;
    }
    return tokens;
  }

  function parseScoreBulkToken(raw) {
    const token = String(raw).trim();
    if (!token) return null;
    if (SCORE_BULK_REST.has(token.toLowerCase()) || token === "休") {
      return { rest: true };
    }
    if (/[+&]/.test(token)) {
      const parts = token.split(/[+&]/).filter(Boolean);
      const pitches = [];
      for (let p = 0; p < parts.length; p++) {
        const parsed = parseSinglePitchLoose(parts[p]);
        if (!parsed) return { error: token };
        pitches.push(parsed);
      }
      if (!pitches.length) return { error: token };
      return { pitches };
    }
    if (/[\s,]/.test(token)) {
      const parts = token.split(/[\s,]+/).filter(Boolean);
      const pitches = [];
      for (let p = 0; p < parts.length; p++) {
        const parsed = parseSinglePitchLoose(parts[p]);
        if (!parsed) return { error: token };
        pitches.push(parsed);
      }
      if (!pitches.length) return { error: token };
      return { pitches };
    }
    const single = parseSinglePitchLoose(token);
    if (single) return { pitches: [single] };
    return { error: token };
  }

  function parseScoreBulkText(text) {
    const tokens = tokenizeScoreBulkText(text);
    const entries = [];
    const errors = [];
    for (let t = 0; t < tokens.length; t++) {
      const r = parseScoreBulkToken(tokens[t]);
      if (!r) continue;
      if (r.error) errors.push(r.error);
      else if (r.rest) entries.push({ rest: true });
      else entries.push({ pitches: r.pitches });
    }
    return { entries, errors };
  }

  function scoreRowBulkParts(row) {
    if (row.rest) return [{ text: "-", voiceIndex: 0, sep: false }];
    const voices = getRowVoices(row);
    const parts = [];
    voices.forEach((v, i) => {
      if (i > 0) parts.push({ text: "+", voiceIndex: -1, sep: true });
      const name = v.note != null ? v.note + v.octave : "?";
      parts.push({ text: name, voiceIndex: i, sep: false });
    });
    return parts;
  }

  function scoreRowToBulkToken(row) {
    return scoreRowBulkParts(row)
      .map((p) => p.text)
      .join("");
  }

  function scoreRowsToBulkText(rows) {
    if (!rows.length) return "";
    return rows.map(scoreRowToBulkToken).join(" ");
  }

  function buildScoreRowFromBulkEntry(entry, lk) {
    if (entry.rest) {
      return {
        rest: true,
        label: t("score.rowRest"),
        hz: 0,
        period: 0,
        targetHz: 0,
        voices: [],
      };
    }
    const voices = entry.pitches.map((p) => buildScoreVoice(p.note, p.octave, lk));
    const row = {
      rest: false,
      kind: "stripes",
      voices,
      hz: voices[0].hz,
      period: voices[0].period,
      targetHz: voices[0].targetHz,
      chordWeave: voices.length > 1 ? 2 : 1,
    };
    row.label = scoreRowDisplayLabel(row);
    return row;
  }

  function midiNoteToPitch(midiNote) {
    if (midiNote < 0 || midiNote > 127) return null;
    const octave = Math.floor(midiNote / 12) - 1;
    if (octave < SCORE_OCTAVE_MIN || octave > SCORE_OCTAVE_MAX) return null;
    return { note: NOTE_NAMES[midiNote % 12], octave };
  }

  const SCORE_OCTAVE_MIN = 0;
  const SCORE_OCTAVE_MAX = 8;

  function populateScorePitchSelect(selectEl, includeRest) {
    if (!selectEl || selectEl.options.length > 1) return;
    selectEl.innerHTML = "";
    if (includeRest) {
      const restOpt = document.createElement("option");
      restOpt.value = "rest";
      restOpt.textContent = t("score.rest");
      selectEl.appendChild(restOpt);
    }
    for (let o = SCORE_OCTAVE_MIN; o <= SCORE_OCTAVE_MAX; o++) {
      const group = document.createElement("optgroup");
      group.label = t("score.octave", { n: o });
      for (let i = 0; i < CHROMATIC_SPELLINGS.length; i++) {
        for (const name of CHROMATIC_SPELLINGS[i]) {
          const opt = document.createElement("option");
          opt.value = name + o;
          opt.textContent = name + o;
          if (name === "C" && o === 4) opt.selected = true;
          group.appendChild(opt);
        }
      }
      selectEl.appendChild(group);
    }
  }

  const SCORE_STRIPE_PERIOD_MIN = 1;
  const SCORE_STRIPE_PERIOD_MAX = 120;

  function scorePitchRange(mirrorFreq, scanWidth) {
    const span = Math.max(scanWidth, 1);
    const m = Math.max(mirrorFreq, 1);
    const product = span * m;
    return {
      minHz: product / SCORE_STRIPE_PERIOD_MAX,
      maxHz: product / SCORE_STRIPE_PERIOD_MIN,
    };
  }

  function periodFromTargetHz(hz, mirrorFreq, scanWidth) {
    const span = Math.max(scanWidth, 1);
    const m = Math.max(mirrorFreq, 1);
    const ideal = (span * m) / Math.max(hz, 20);
    return clamp(ideal, SCORE_STRIPE_PERIOD_MIN, SCORE_STRIPE_PERIOD_MAX);
  }

  /** 乐谱竖纹：保留小数周期，与 f = mirrorFreq×scanWidth/period 一致 */
  function drawScoreRectStripesV(ctx, dx, dy, w, h, period, duty, stripeNum, minPeriodPx, drawBorder) {
    prepareBarcodeCtx(ctx);
    const p = Math.max(minPeriodPx != null ? minPeriodPx : SCORE_STRIPE_PERIOD_MIN, period);
    const d = duty != null ? duty : 0.5;
    for (let i = 0; i < stripeNum; i++) {
      const x0 = dx + p * i;
      if (x0 >= dx + w) break;
      const bw = p * d;
      const ww = p * (1 - d);
      ctx.fillStyle = "#000";
      ctx.fillRect(x0, dy, Math.min(bw, dx + w - x0), h);
      if (x0 + bw < dx + w) {
        ctx.fillStyle = "#fff";
        ctx.fillRect(x0 + bw, dy, Math.min(ww, dx + w - x0 - bw), h);
      }
    }
    if (drawBorder !== false) {
      ctx.strokeStyle = "#bbb";
      ctx.lineWidth = 1;
      ctx.strokeRect(dx + 0.5, dy + 0.5, w - 1, h - 1);
    }
  }

  function achievedHzFromPeriod(period, mirrorFreq, scanWidth) {
    return barcoderPitchHz(Math.max(mirrorFreq, 1), Math.max(scanWidth, 1), period);
  }

  /** 生日快乐 · 用户指定旋律（25 音） */
  const HAPPY_BIRTHDAY_SCORE = [
    ["G", 4],
    ["G", 4],
    ["A", 4],
    ["G", 4],
    ["C", 5],
    ["B", 4],
    ["G", 4],
    ["G", 4],
    ["A", 4],
    ["G", 4],
    ["D", 5],
    ["C", 5],
    ["G", 4],
    ["G", 4],
    ["G", 5],
    ["E", 5],
    ["C", 5],
    ["B", 4],
    ["A", 4],
    ["F", 5],
    ["F", 5],
    ["E", 5],
    ["C", 5],
    ["D", 5],
    ["C", 5],
  ];

  function scoreRowStep(L) {
    return L.rowH + L.rowGap;
  }

  function scoreTotalHeight(L, rowCount) {
    if (rowCount <= 0) return L.topPad;
    return L.topPad + rowCount * scoreRowStep(L);
  }

  function scoreRowDrawHeight(row, slotH) {
    if (!isGlissRow(row)) return slotH;
    return slotH * normalizeGliss(row).lengthMul;
  }

  function scoreRowYTop(L, rows, index) {
    if (L.source!==rows) {L.source=rows; L.tops=[L.topPad];}
    while(L.tops.length<=index){
      const i=L.tops.length-1;
      L.tops.push(L.tops[i]+scoreRowDrawHeight(rows[i],L.rowH)+L.rowGap);
    }
    return L.tops[index];
  }

  function scoreRowsTotalHeight(L, rows) {
    if (!rows.length) return L.topPad;
    let h = L.topPad;
    for (let i = 0; i < rows.length; i++) {
      h += scoreRowDrawHeight(rows[i], L.rowH);
      if (i < rows.length - 1) h += L.rowGap;
    }
    return h;
  }

  function scoreMaxScroll(L, rows, viewH) {
    const rowsArr = typeof rows === "number" ? null : rows;
    if (rowsArr) {
      return Math.max(0, scoreRowsTotalHeight(L, rowsArr) - viewH);
    }
    const rowCount = rows;
    return Math.max(0, L.topPad + rowCount * scoreRowStep(L) - viewH);
  }

  /** 加音后仅滚到刚好能看见新行 */
  function scoreScrollForRowCount(L, rows, viewH) {
    const rowCount = rows.length;
    if (rowCount <= 0) return 0;
    const maxScroll = scoreMaxScroll(L, rows, viewH);
    if (maxScroll <= 0) return 0;
    const lastTop = scoreRowYTop(L, rows, rowCount - 1);
    const lastH = scoreRowDrawHeight(rows[rowCount - 1], L.rowH);
    return clamp(lastTop + lastH + 8 - viewH, 0, maxScroll);
  }

  function chordWeaveCount(row) {
    const n = getRowVoices(row).length;
    if (n <= 1) return 1;
    return Math.max(1, Math.min(8, row.chordWeave || 1));
  }

  function chordTotalSegments(row) {
    const n = getRowVoices(row).length;
    if (n <= 1) return 1;
    return n * chordWeaveCount(row);
  }

  function chordVoiceIndexAtX(row, localX, stripW) {
    const voices = getRowVoices(row);
    const n = voices.length;
    if (n <= 1) return 0;
    const total = chordTotalSegments(row);
    const segW = stripW / total;
    const segIdx = clamp(Math.floor(localX / segW), 0, total - 1);
    return segIdx % n;
  }

  function normalizeGliss(row) {
    const g = row.gliss || row.radial;
    if (!g) return { dir: "lower", lengthMul: 1 };
    let lengthMul = 1;
    if (g.lengthMul != null) {
      lengthMul = clamp(g.lengthMul, 1, 4);
    } else if (g.heightFrac != null) {
      const hf = g.heightFrac;
      lengthMul = hf <= 1 ? clamp(1 + (1 - hf) * 2, 1, 4) : clamp(hf, 1, 4);
    }
    return {
      dir: g.dir === "higher" ? "higher" : "lower",
      lengthMul,
    };
  }

  /** 滑音总高度；100% = 与普通行同高 */
  function glissMetrics(slotH, gliss) {
    const g = typeof gliss.dir === "string" ? gliss : normalizeGliss({ gliss });
    const lengthMul = g.lengthMul;
    const totalH = slotH * lengthMul;
    return { gliss: g, lengthMul, totalH };
  }

  /** 0→1：顶段保持竖直，随后平滑弯向扇形（流线过渡） */
  function glissProgress(y, totalH) {
    const t = clamp(y / Math.max(totalH, 1), 0, 1);
    const bendStart = 0.14;
    if (t <= bendStart) return 0;
    const u = (t - bendStart) / (1 - bendStart);
    return u * u * (3 - 2 * u);
  }

  function glissCurveX(xt, y, totalH, cx, fan) {
    const s = glissProgress(y, totalH);
    const ff = 1 + s * (fan - 1);
    return cx + (xt - cx) * ff;
  }

  function glissFanAtY(y, totalH, pTop, gliss) {
    const pEnd = glissEndPeriod(pTop, gliss);
    const fan = glissFanScale(pTop, pEnd, gliss.dir);
    const ff = 1 + glissProgress(y, totalH) * (fan - 1);
    return clamp(pTop * ff, SCORE_STRIPE_PERIOD_MIN, SCORE_STRIPE_PERIOD_MAX);
  }

  /** 滑音末端周期；延伸越长（lengthMul 越大）音程幅度越大 */
  function glissEndPeriod(targetP, gliss) {
    const lengthMul = gliss.lengthMul != null ? gliss.lengthMul : 1;
    const sweep = 0.35 + (lengthMul - 1) * 1.6;
    if (gliss.dir === "lower") {
      return clamp(targetP * (1 + sweep), SCORE_STRIPE_PERIOD_MIN, SCORE_STRIPE_PERIOD_MAX);
    }
    return clamp(targetP / (1 + sweep), SCORE_STRIPE_PERIOD_MIN, targetP);
  }

  /** 扇形系数：<1 收拢，>1 扩散 */
  function glissFanScale(pTop, pEnd, dir) {
    const ratio = pEnd / pTop;
    if (dir === "lower") return clamp(ratio, 1, 4.5);
    return clamp(ratio, 0.18, 1);
  }

  function periodAtScoreGliss(localX, localY, row, barW, slotH) {
    const voice = getRowVoices(row)[0];
    if (!voice || !(voice.period > 0)) return 0;
    const { gliss, lengthMul, totalH } = glissMetrics(slotH, normalizeGliss(row));
    const pTop = voice.period;
    if (lengthMul <= 1) return pTop;
    return glissFanAtY(clamp(localY, 0, totalH), totalH, pTop, gliss);
  }

  /**
   * 每条纹从顶到底为一条流线：顶段与竖纹同周期同疏密，随后平滑弯向扩散/收拢。
   */
  function drawScoreGliss(ctx, x, y, barW, slotH, row, options) {
    options = options || {};
    const voice = getRowVoices(row)[0];
    if (!voice || !(voice.period > 0)) return;
    const { gliss, lengthMul, totalH } = glissMetrics(slotH, normalizeGliss(row));
    const pTop = voice.period;
    const stripeNum = clamp(Math.floor(barW / pTop) + 2, 3, 4096);

    if (lengthMul <= 1) {
      drawScoreRectStripesV(ctx, x, y, barW, slotH, pTop, 0.5, stripeNum, SCORE_STRIPE_PERIOD_MIN, false);
      return;
    }

    prepareSmoothBarcodeCtx(ctx);
    const pEnd = glissEndPeriod(pTop, gliss);
    const fan = glissFanScale(pTop, pEnd, gliss.dir);
    const cx = barW * 0.5;
    const runs = scoreStripeRuns(barW, pTop, 0.5);
    const stepMul = options.forExport ? BARCODE_EXPORT_SCALE : 1;
    const steps = glissCurveSteps(totalH, barW, stepMul);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, barW, totalH);
    ctx.clip();

    for (let r = 0; r < runs.length; r++) {
      const run = runs[r];
      const xt0 = run.x0;
      const xt1 = run.x1;
      ctx.fillStyle = run.black ? "#000" : "#fff";
      ctx.beginPath();
      ctx.moveTo(x + xt0, y);
      ctx.lineTo(x + xt1, y);
      for (let s = 1; s <= steps; s++) {
        const ly = (s / steps) * totalH;
        ctx.lineTo(x + glissCurveX(xt1, ly, totalH, cx, fan), y + ly);
      }
      for (let s = steps - 1; s >= 0; s--) {
        const ly = (s / steps) * totalH;
        ctx.lineTo(x + glissCurveX(xt0, ly, totalH, cx, fan), y + ly);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawScoreStripesChord(ctx, x, y, barW, barH, row, voices) {
    prepareBarcodeCtx(ctx);
    const n = voices.length;
    const total = chordTotalSegments(row);
    const segW = barW / total;
    for (let s = 0; s < total; s++) {
      const v = voices[s % n];
      if (!v || !(v.period > 0)) continue;
      const sx = x + s * segW;
      const stripeNum = clamp(Math.floor(segW / v.period) + 2, 3, 4096);
      drawScoreRectStripesV(ctx, sx, y, segW, barH, v.period, 0.5, stripeNum, SCORE_STRIPE_PERIOD_MIN, false);
    }
  }

  function buildScoreVoice(note, octave, lk) {
    const targetHz = noteToHz(note, octave);
    const period = periodFromTargetHz(targetHz, lk.mirrorFreq, lk.scanWidth);
    const hz = achievedHzFromPeriod(period, lk.mirrorFreq, lk.scanWidth);
    return { note, octave, hz, targetHz, period };
  }

  function getRowVoices(row) {
    if (!row || row.rest) return [];
    if (row.voices && row.voices.length > 0) return row.voices;
    return [
      {
        note: row.note,
        octave: row.octave,
        hz: row.hz,
        targetHz: row.targetHz,
        period: row.period,
      },
    ];
  }

  function isGlissRow(row) {
    return row.kind === "gliss" || row.kind === "radial";
  }

  function scoreRowDisplayLabel(row) {
    if (row.rest) return t("score.rowRest");
    let prefix = "";
    if (isGlissRow(row)) {
      const g = normalizeGliss(row);
      prefix = g.dir === "higher" ? "↑" : "↓";
    }
    const voices = getRowVoices(row);
    const body = voices
      .map((v) => {
        if (v.note == null) return row.label || "?";
        let s = v.note + v.octave;
        return s;
      })
      .join("+");
    const weave =
      voices.length > 1 && chordWeaveCount(row) > 1 ? "×" + chordWeaveCount(row) : "";
    return prefix + body + weave;
  }

  /** 左侧音名标签分段（便于按分音着色） */
  function scoreRowLabelSegments(row) {
    if (row.rest) return [{ text: t("score.rowRest"), voiceIndex: 0, meta: false }];
    const voices = getRowVoices(row);
    const segs = [];
    if (isGlissRow(row)) {
      const g = normalizeGliss(row);
      segs.push({ text: g.dir === "higher" ? "↑" : "↓", voiceIndex: -1, meta: true });
    }
    voices.forEach((v, i) => {
      if (i > 0) segs.push({ text: "+", voiceIndex: -1, meta: true });
      let s = v.note != null ? v.note + v.octave : "?";
      segs.push({ text: s, voiceIndex: i, meta: false });
    });
    const weave =
      voices.length > 1 && chordWeaveCount(row) > 1 ? "×" + chordWeaveCount(row) : "";
    if (weave) segs.push({ text: weave, voiceIndex: -1, meta: true });
    return segs;
  }

  function fillScoreRowLabel(ctx, row, x, y, highlight, pinVoiceIndex) {
    const segs = scoreRowLabelSegments(row);
    const labelColor = "#666";
    const pinNoteColor = "#d00";
    let cx = x;
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      let color = labelColor;
      if (highlight === "pin") {
        if (seg.meta) color = labelColor;
        else if (row.rest) color = pinNoteColor;
        else if (pinVoiceIndex >= 0 && seg.voiceIndex === pinVoiceIndex) color = pinNoteColor;
        else if (pinVoiceIndex < 0 && seg.voiceIndex === 0) color = pinNoteColor;
      }
      ctx.fillStyle = color;
      ctx.fillText(seg.text, cx, y);
      cx += ctx.measureText(seg.text).width;
    }
  }

  function recalcScoreRow(row, lk) {
    if (row.rest) return;
    const voices = getRowVoices(row);
    voices.forEach((v) => {
      if (v.note == null) {
        const th = v.targetHz || v.hz || 440;
        v.period = periodFromTargetHz(th, lk.mirrorFreq, lk.scanWidth);
        v.hz = achievedHzFromPeriod(v.period, lk.mirrorFreq, lk.scanWidth);
        return;
      }
      const targetHz = noteToHz(v.note, v.octave);
      v.targetHz = targetHz;
      v.period = periodFromTargetHz(targetHz, lk.mirrorFreq, lk.scanWidth);
      v.hz = achievedHzFromPeriod(v.period, lk.mirrorFreq, lk.scanWidth);
    });
    row.voices = voices;
    row.label = scoreRowDisplayLabel(row);
    if (voices.length > 0) {
      row.hz = voices[0].hz;
      row.period = voices[0].period;
    }
  }

  function voiceAtStripX(row, localX, stripW) {
    const voices = getRowVoices(row);
    if (voices.length <= 1) return voices[0] || null;
    const idx = chordVoiceIndexAtX(row, localX, stripW);
    return voices[idx];
  }

  function periodAtScoreRowLocal(row, localX, localY, barW, slotH) {
    if (row.rest) return 0;
    if (isGlissRow(row)) return periodAtScoreGliss(localX, localY, row, barW, slotH);
    const voice = voiceAtStripX(row, localX, barW);
    return voice ? voice.period : 0;
  }

  function getScoreLayout(w, h, options) {
    options = options || {};
    const padX = options.withLabels === false ? 12 : 48;
    const topPad = 12;
    const rowH = 44;
    const rowGap = 2;
    const stripW = w - padX * 2;
    return { padX, topPad, rowH, rowGap, stripW };
  }

  function drawScoreRow(ctx, x, y, barW, slotH, row, highlight, options) {
    options = options || {};
    const voices = row.rest ? [] : getRowVoices(row);
    const n = Math.max(1, voices.length);
    const drawH = scoreRowDrawHeight(row, slotH);
    if (row.rest) {
      prepareBarcodeCtx(ctx);
      ctx.fillStyle = options.sensor ? "#fff" : "#ececec";
      ctx.fillRect(pxSnap(x), pxSnap(y), pxSnap(barW), pxSnap(drawH));
    } else if (voices.length === 0) {
      prepareBarcodeCtx(ctx);
      ctx.fillStyle = "#fee";
      ctx.fillRect(pxSnap(x), pxSnap(y), pxSnap(barW), pxSnap(drawH));
    } else if (isGlissRow(row)) {
      drawScoreGliss(ctx, x, y, barW, slotH, row, options);
    } else if (n > 1) {
      drawScoreStripesChord(ctx, x, y, barW, drawH, row, voices);
    } else {
      prepareBarcodeCtx(ctx);
      const v = voices[0];
      if (v && v.period > 0) {
        const stripeNum = clamp(Math.floor(barW / v.period) + 2, 3, 4096);
        drawScoreRectStripesV(ctx, x, y, barW, drawH, v.period, 0.5, stripeNum, SCORE_STRIPE_PERIOD_MIN, false);
      }
    }
    if (!options.forExport) {
      if (highlight === "pin") {
        ctx.strokeStyle = "#d62e21";
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 0.5, y + 0.5, barW - 1, drawH - 1);
      } else if (highlight === "hover") {
        ctx.strokeStyle = "#e00";
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 0.5, y + 0.5, barW - 1, drawH - 1);
      } else {
        ctx.strokeStyle = "#bbb";
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, barW - 1, drawH - 1);
      }
      ctx.fillStyle = "#666";
      ctx.font = n > 1 ? "10px sans-serif" : "11px sans-serif";
      const labelY = y + Math.min(drawH, slotH) * 0.65;
      const pinVi = highlight === "pin" ? (options.pinVoiceIndex != null ? options.pinVoiceIndex : 0) : -1;
      const ratio = ctx.canvas._displayRatio || 1;
      ctx.save();
      ctx.translate(x-36,labelY);
      ctx.scale(1,1/ratio);
      fillScoreRowLabel(ctx, row, 0, 0, highlight, pinVi);
      ctx.restore();
    } else if (options.withLabels) {
      ctx.fillStyle = "#444";
      ctx.font = n > 1 ? "10px sans-serif" : "11px sans-serif";
      ctx.fillText(scoreRowDisplayLabel(row), x - 36, y + Math.min(drawH, slotH) * 0.65);
    }
  }

  function drawScoreSheet(ctx, w, h, rows, scrollY, hoverIdx, pinIdx, pinVoiceIdx, clean=false) {
    const L = getScoreLayout(w, h);
    const maxScroll = scoreMaxScroll(L, rows, h);
    scrollY = clamp(scrollY, 0, maxScroll);
    const pin = pinIdx >= 0 && pinIdx < rows.length ? pinIdx : -1;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    for (let i = 0; i < rows.length; i++) {
      const y = scoreRowYTop(L, rows, i) - scrollY;
      const rh = scoreRowDrawHeight(rows[i], L.rowH);
      if (y + rh < 0 || y > h) continue;
      const row = rows[i];
      let hl = false;
      if (i === pin) hl = "pin";
      else if (i === hoverIdx) hl = "hover";
      const rowOpts =
        hl === "pin" ? { pinVoiceIndex: pinVoiceIdx != null ? pinVoiceIdx : 0 } : {};
      drawScoreRow(ctx, L.padX, y, L.stripW, L.rowH, row, hl, clean ? {forExport:true,withLabels:false,sensor:true} : rowOpts);
    }
    ctx.restore();
    if(clean)return scrollY;
    if (rows.length === 0) {
      ctx.fillStyle = "#999";
      ctx.font = "25px sans-serif";
      ctx.textAlign="center";
      ctx.fillText(t("canvas.emptyScore"), w/2, h*.45);
      ctx.textAlign="left";
    }
    if (rows.length > 0) {
      ctx.fillStyle = "#888";
      ctx.font = "11px sans-serif";
      const touch=touchInput.matches;
      if (scrollY > 2) ctx.fillText(touch?"▲":t("canvas.scrollUp"), 8, 14);
      if (scrollY < maxScroll - 2) ctx.fillText(touch?"▼":t("canvas.scrollDown"), touch?w-18:w-88, h-8);
      if (pin >= 0) {
        ctx.fillStyle = "#d62e21";
        ctx.fillText(t("canvas.pinnedRow", { n: pin + 1 }), w - 130, 14);
      }
    }
    return scrollY;
  }

  function buildScoreRowHit(i, row, px, L) {
    if (row.rest) {
      return { globalIndex: i, row, voice: null, voiceIndex: 0 };
    }
    const localX = px - L.padX;
    const voices = getRowVoices(row);
    if (row.kind === "radial") row.kind = "gliss";
    if (isGlissRow(row)) {
      const v = voices[0] || null;
      return { globalIndex: i, row, voice: v, voiceIndex: 0 };
    }
    if (voices.length <= 1) {
      return { globalIndex: i, row, voice: voices[0] || null, voiceIndex: 0 };
    }
    const vIdx = chordVoiceIndexAtX(row, localX, L.stripW);
    return { globalIndex: i, row, voice: voices[vIdx], voiceIndex: vIdx };
  }

  /** 按行中心最近匹配，行间空隙也算入上一/下一行，避免缝隙处选中闪烁 */
  function hitTestScoreRow(px, py, w, h, rows, scrollY) {
    const L = getScoreLayout(w, h);
    if (rows.length === 0) return null;
    scrollY = clamp(scrollY, 0, scoreMaxScroll(L, rows, h));
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < rows.length; i++) {
      const y0 = scoreRowYTop(L, rows, i) - scrollY;
      const rh = scoreRowDrawHeight(rows[i], L.rowH);
      if (y0 + rh + L.rowGap < 0 || y0 > h) continue;
      const yMid = y0 + rh * 0.5;
      const reach = rh * 0.5 + L.rowGap;
      const d = Math.abs(py - yMid);
      if (d > reach) continue;
      if (d < bestDist - 0.01 || (Math.abs(d - bestDist) <= 0.01 && i < bestIdx)) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) return null;
    const hx = clamp(px, L.padX, L.padX + L.stripW - 1);
    return buildScoreRowHit(bestIdx, rows[bestIdx], hx, L);
  }

  function computeScorePageRanges(rows, L, contentH) {
    if (!rows.length) return [];
    const ranges = [];
    let start = 0;
    let y = L.topPad;
    for (let i = 0; i < rows.length; i++) {
      const rh = scoreRowDrawHeight(rows[i], L.rowH);
      const gap = i > start ? L.rowGap : 0;
      if (y + gap + rh > L.topPad + contentH && i > start) {
        ranges.push({ start, end: i });
        start = i;
        y = L.topPad;
      } else if (gap) {
        y += L.rowGap;
      }
      y += rh;
    }
    if (start < rows.length) ranges.push({ start, end: rows.length });
    return ranges;
  }

  function drawScoreExportRows(ctx, L, rows, options, startIdx, endIdx, yBase) {
    const pageOrigin = scoreRowYTop(L, rows, startIdx);
    const withLabels = options.withLabels !== false;
    for (let i = startIdx; i < endIdx; i++) {
      const y = scoreRowYTop(L, rows, i) - pageOrigin + yBase;
      drawScoreRow(ctx, L.padX, y, L.stripW, L.rowH, rows[i], false, {
        forExport: true,
        withLabels,
      });
    }
  }

  function downloadPngSequence(items) {
    items.forEach((item, i) => {
      setTimeout(() => downloadCanvasPng(item.canvas, item.filename), i * 400);
    });
  }

  function scoreCanvas(rows, options) {
    options = options || {};
    const withLabels = options.withLabels !== false;
    const baseW = 900;
    const L = getScoreLayout(baseW, 880, { withLabels });
    const contentH = scoreRowsTotalHeight(L, rows) + 20;
    const baseH = Math.max(contentH, L.topPad + L.rowH + 20);
    const scale = Math.min(BARCODE_EXPORT_SCALE, 16000/baseH, Math.sqrt(4.8e7/(baseW*baseH)));
    const c = document.createElement("canvas");
    c.width = baseW * scale;
    c.height = baseH * scale;
    const ctx = c.getContext("2d");
    ctx.scale(scale, scale);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, baseW, baseH);
    drawScoreExportRows(ctx, L, rows, options, 0, rows.length, L.topPad);
    return c;
  }

  function exportScoreSheetPng(rows, filename, options) {
    downloadCanvasPng(scoreCanvas(rows, options), filename || "barcoder-score.png");
  }

  function exportScoreSheetA4Png(rows, options) {
    options = options || {};
    const withLabels = options.withLabels !== false;
    const scale = BARCODE_EXPORT_SCALE;
    const baseW = A4_PAGE_W;
    const baseH = A4_PAGE_H;
    const L = getScoreLayout(baseW, baseH, { withLabels });
    const contentH = baseH - A4_PAGE_MARGIN * 2 - A4_PAGE_FOOTER;
    const ranges = computeScorePageRanges(rows, L, contentH);
    const labelTag = withLabels ? "labeled" : "barcode";
    const downloads = [];
    for (let p = 0; p < ranges.length; p++) {
      const { start, end } = ranges[p];
      const c = document.createElement("canvas");
      c.width = baseW * scale;
      c.height = baseH * scale;
      const ctx = c.getContext("2d");
      ctx.scale(scale, scale);
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, baseW, baseH);
      drawScoreExportRows(ctx, L, rows, options, start, end, A4_PAGE_MARGIN);
      if (ranges.length > 1) {
        ctx.fillStyle = "#888";
        ctx.font = "10px sans-serif";
        ctx.textAlign = "right";
        ctx.fillText(
          t("score.exportPage", { n: p + 1, total: ranges.length }),
          baseW - A4_PAGE_MARGIN,
          baseH - 12
        );
        ctx.textAlign = "left";
      }
      const num = String(p + 1).padStart(2, "0");
      downloads.push({
        canvas: c,
        filename: "barcoder-score-a4-" + labelTag + "-p" + num + ".png",
      });
    }
    downloadPngSequence(downloads);
  }

  function hitTestVerticalBar(w, h, px, py) {
    const L = getVerticalBarsLayout(w, h);
    for (let i = 0; i < BAR_COUNT; i++) {
      const y0 = L.startY + i * (L.barH + L.gap);
      if (px >= L.startX && px <= L.startX + L.barW && py >= y0 && py <= y0 + L.barH) return i;
    }
    return -1;
  }

  function snapRangeValue(val, min, max, step) {
    let v = clamp(val, min, max);
    if (step > 0) {
      v = Math.round(v / step) * step;
      const dec = (String(step).split(".")[1] || "").length;
      if (dec > 0) v = parseFloat(v.toFixed(dec));
      v = clamp(v, min, max);
    }
    return v;
  }

  function formatRangeStep(val, step) {
    const dec = (String(step).split(".")[1] || "").length;
    return dec > 0 ? val.toFixed(dec) : String(Math.round(val));
  }

  /** 滑块旁追加数字框，可键入精确数值；与滑块双向同步 */
  function attachRangeNumberEditor(rangeEl, options) {
    if (!rangeEl || rangeEl.dataset.numLinked === "1") return null;
    options = options || {};
    rangeEl.dataset.numLinked = "1";
    const min = parseFloat(rangeEl.min);
    const max = parseFloat(rangeEl.max);
    const step = parseFloat(rangeEl.step) || 1;
    const valEl =
      options.valEl || (options.valId ? document.getElementById(options.valId) : null);

    const num = document.createElement("input");
    num.type = "number";
    num.className = "range-num-input";
    num.min = String(min);
    num.max = String(max);
    num.step = String(step);
    num.value = rangeEl.value;
    num.title = typeof BarcoderI18n !== "undefined" ? BarcoderI18n.t("ui.preciseValue") : "";
    num.setAttribute("data-i18n-title", "ui.preciseValue");
    num.setAttribute("aria-label", num.title);
    num.autocomplete = "off";

    const row = document.createElement("div");
    row.className = "range-row";
    rangeEl.parentNode.insertBefore(row, rangeEl);
    row.appendChild(rangeEl);
    row.appendChild(num);

    const apply = (raw) => {
      const n = parseFloat(raw);
      const v = snapRangeValue(Number.isFinite(n) ? n : Number(rangeEl.value), min, max, step);
      rangeEl.value = String(v);
      num.value = String(v);
      const disp = options.formatDisplay
        ? options.formatDisplay(v)
        : formatRangeStep(v, step);
      if (valEl) valEl.textContent = disp;
      if (options.onChange) options.onChange(v);
      return v;
    };

    rangeEl.addEventListener("input", () => apply(rangeEl.value));
    num.addEventListener("change", () => apply(num.value));
    num.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        apply(num.value);
        num.blur();
      }
    });

    rangeEl._barcoderNum = num;
    rangeEl._barcoderSetValue = apply;
    return { num, apply };
  }

  function setRangeControlValue(rangeId, value) {
    const el = document.getElementById(rangeId);
    if (!el) return;
    if (el._barcoderSetValue) el._barcoderSetValue(value);
    else {
      el.value = String(value);
      const valEl = document.getElementById(rangeId + "-val");
      if (valEl) valEl.textContent = String(value);
    }
  }

  class StripedBassMode {
    constructor(canvas, player) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      canvas.width = CANVAS_WIDTH;
      canvas.height = CANVAS_HEIGHT;
      this._onCanvasResize = () => { this.visualKey = ""; };
      window.addEventListener("resize", this._onCanvasResize);
      this.player = player;
      this.mirrorFreq = 22;
      this.scanWidth = 200;
      this.laserWidth = 2;
      this.lerpRatio = 0.5;
      this.mirrorSwing = true;
      this.barcodeWindow = true;
      this.autoVolume = true;
      this.globalDensity = 1;
      this.barDensities = [1,1.5,2,3,5,8,12,18];
      this.barcodeType = "wave";
      this.pointSpot=1;
      this.angle=30;
      this.turn=0;
      this.scoreRevision=0;
      this.history=["[]"];
      this.revision=0;
      this.imageVersion=0;
      this.imageTicket=0;
      this.defaultScanAxis = "horizontal";
      this.scanLockMode = "horizontal";
      this.customImage = null;
      this.mouseX = CANVAS_WIDTH / 2;
      this.mouseY = 305;
      this.prevMouseX = CANVAS_WIDTH / 2;
      this.prevMouseY = CANVAS_HEIGHT / 2;
      this.smoothVX = 0;
      this.smoothVY = 0;
      this.mouseDown = false;

      this.running = false;
      this.audioOn = true;


      this.lastProfile = new Float32Array(0);
      this.scoreNotes = [];
      this.scoreScrollY = 0;
      this.scoreLocked = null;
      this.imageScrollY = 0;
      this.pointerId = null;
      this.secondTouch = null;
      this.scoreOffsetY = 0;
      this.sweepMeter = document.querySelector(".sweep-meter");
      this.sweepWidth = document.getElementById("sweep-width");
      this.needle = null;
      this.track = new BarcoderTrack(player, () => this._releasePointer(true), attachRangeNumberEditor);
      this.midiAccess = null;
      this.midiEnabled = false;
      this.midiInputId = "";
      this.midiActiveNotes = new Set();
      /** 当前一次按键手势内按下的音（全部抬起后写入一行；多音为合音） */
      this.midiChordNotes = new Set();
      this.scoreEditIndex = -1;
      this.scoreEditVoiceIndex = 0;
      this.scorePinIndex = -1;
      this.scorePinVoiceIndex = 0;

      this._scoreEditTextKey = "";
      this._scorePanelKey = "";
      this._lastBarcodePreset = "wave";
      this._bulkInputEditing = false;
      this._bindControls();
      this._bindAudioBarcodeControls();
      this._bindScoreControls();
      this._buildDensitySliders();
      this._bindCanvas();
      this._studio();
      this._updateModePanels();
      this._updateScanLockUi();
    }

    _syncCanvasResolution() {
      const { w, h } = this._logicalCanvasSize();
      const fill = touchInput.matches && document.body.classList.contains("focus");
      // Fit short scores to the performance surface only. The optical reader,
      // calibration and print layout keep their original coordinate system.
      this.displayHeight = h;
      if (fill && this.barcodeType==="score" && this.scoreNotes.length) {
        const layout=getScoreLayout(w,h);
        this.displayHeight=Math.min(h,scoreRowsTotalHeight(layout,this.scoreNotes)+layout.topPad);
      }
      syncCanvasResolution(this.canvas, this.ctx, w, this.displayHeight, fill);
    }

    _logicalCanvasSize() {
      return { w: CANVAS_WIDTH, h: this.barcodeType === "audio" ? AUDIO_BARCODE_VIEW_HEIGHT : ["image","score"].includes(this.barcodeType) ? CANVAS_HEIGHT : 610 };
    }

    _bindControls() {
      attachRangeNumberEditor(document.getElementById("point-spot"),{onChange:v=>this.pointSpot=v});
      attachRangeNumberEditor(document.getElementById("beam-angle"),{onChange:v=>this.angle=v});
      attachRangeNumberEditor(document.getElementById("beam-turn"),{onChange:v=>this.turn=v/100});
      attachRangeNumberEditor(document.getElementById("bass-mirror-freq"), {
        valId: "bass-mirror-val",
        formatDisplay: (v) => (v <= 0 ? t("scan.manual") : String(v)),
        onChange: (v) => {
          if(!v && !this.settingBeam && this.barcodeType!=='audio')return this._usePoint(true);
          this.mirrorFreq = v;


        },
      });
      attachRangeNumberEditor(document.getElementById("bass-scan-width"), {
        valId: "bass-scan-width-val",
        onChange: (v) => {
          const changedMode = (this.scanWidth === 0) !== (v === 0);
          if (changedMode && !this.settingBeam) return this._usePoint(v === 0, v);
          this.scanWidth = v;
          if(changedMode)this._syncPointButton();
          if(this.secondTouch?.mode==="width")this._showSweepWidth();
        },
      });
      attachRangeNumberEditor(document.getElementById("bass-laser-width"), {
        valId: "bass-laser-width-val",
        onChange: (v) => {
          this.laserWidth = v;


        },
      });
      attachRangeNumberEditor(document.getElementById("bass-lerp"), {
        valId: "bass-lerp-val",
        onChange: (v) => (this.lerpRatio = v),
      });
      attachRangeNumberEditor(document.getElementById("bass-global-density"), {
        valId: "bass-density-val",
        formatDisplay: (v) => formatRangeStep(v, 0.05),
        onChange: (v) => (this.globalDensity = v),
      });
      document.getElementById("bass-mirror-swing").addEventListener("change", (e) => {
        this.mirrorSwing = e.target.checked;
      });
      document.getElementById("bass-barcode-window").addEventListener("change", (e) => {
        this.barcodeWindow = e.target.checked;
      });
      document.getElementById("bass-auto-volume").addEventListener("change", (e) => {
        this.autoVolume = e.target.checked;
      });
      // A browser can suppress the compatibility click immediately after
      // a fast swipe. Only activate on release within the same mode tab.
      document.querySelector(".bass-play-mode").addEventListener("pointerup",e=>{
        if(e.pointerType!=="touch"||!e.isPrimary)return;
        const tab=e.target.closest(".play-mode-option");
        const radio=tab?.querySelector("input");
        if(radio&&!radio.checked&&tab.contains(document.elementFromPoint(e.clientX,e.clientY)))radio.click();
      });
      document.querySelectorAll('input[name="bass-play-mode"]').forEach((r) => {
        r.addEventListener("change", () => {
          if (!r.checked) return;
          if (r.value !== "barcode") this._setBarcodeType(r.value);
          else this._setBarcodeType(this._lastBarcodePreset || "wave");
        });
      });
      document.querySelectorAll('input[name="bass-barcode-type"]').forEach((r) => {
        r.addEventListener("change", () => {
          if (!r.checked) return;
          this._setBarcodeType(r.value);
        });
      });
      document.querySelectorAll('input[name="bass-default-scan"]').forEach((r) => {
        r.addEventListener("change", () => {
          if (!r.checked) return;
          this.defaultScanAxis = r.value;
          this._updateStageLabel();
        });
      });
      document.querySelectorAll('input[name="bass-scan-lock"]').forEach((r) => {
        r.addEventListener("change", () => {
          if (!r.checked) return;
          this.scanLockMode = r.value;
          this._updateScanLockUi();
          this._updateStageLabel();
        });
      });
      const imgFile = document.getElementById("bass-image-file");
      if (imgFile) {
        imgFile.addEventListener("change", (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;
          const ticket=++this.imageTicket;
          const url = URL.createObjectURL(file);
          const img = new Image();
          img.onload = () => {
            URL.revokeObjectURL(url);
            if(ticket!==this.imageTicket)return;
            this.imageReader=null;
            this.imageVersion++;
            this.customImage = img;
            this.imageName = file.name;
            this.imageScrollY = 0;
            if(this.barcodeType==="image")this._setBarcodeType("image");
            const nameEl = document.getElementById("bass-image-name");
            if (nameEl) nameEl.textContent = t("bar.loaded", { name: file.name });
            this._updateStageLabel();
          };
          img.onerror = () => {URL.revokeObjectURL(url);if(ticket===this.imageTicket)alert(t("bar.loadFail"));};
          img.src = url;
        });
      }

      document.getElementById("bass-audio-on").addEventListener("change", (e) => {
        this.audioOn = e.target.checked;
        this._soundLabel();
        this._applyAudioGate();
        if (!this.audioOn) {
          this._releasePointer(true);
          this.track.stop();
          this.player.stop();
        }
      });
    }

    _syncPointButton() {
      const point=this.scanWidth===0;
      const panel=document.getElementById("panel-bass");
      panel.classList.toggle("point",point);
      document.getElementById("bass-point").setAttribute("aria-pressed",String(point));
      document.getElementById("line-mode").setAttribute("aria-pressed",String(!point));
      this._updateStageLabel();
    }

    _usePoint(point, resumeWidth) {
      if(this.barcodeType==="score"||this.barcodeType==="audio")return;
      if(point===(this.scanWidth===0))return;
      // Change the sound source at the current beam position. Both fingers
      // stay captured, including when the width comes back up from zero.
      this._stopScan(true);
      if(point)this.beforePoint=[this.mirrorFreq||22,this.scanWidth||200];
      const [freq,width]=point?[0,0]:(this.beforePoint||[22,200]);
      this.settingBeam=true;
      setRangeControlValue("bass-scan-width",resumeWidth ?? width);
      setRangeControlValue("bass-mirror-freq",freq);
      this.settingBeam=false;
      this.cycleKey="";
      this.lastProfile=null;
      this._updatePitchDisplay(0);
      if (this.mouseDown) this._startScan(performance.now());
    }

    _soundLabel() {
      document.getElementById("sound-label").textContent=t(this.audioOn?"ui.on":"ui.off");
      document.querySelector(".audio-button").classList.toggle("muted-audio",!this.audioOn);
      document.getElementById("lang-code").textContent=BarcoderI18n.locale.split("-")[0].toUpperCase();
    }

    setFocus(mode,enabled) {
      if (document.body.classList.contains(mode) === enabled) return;
      document.body.classList.toggle(mode,enabled);
      document.getElementById(mode==="focus"?"focus-view":"p-focus").setAttribute("aria-pressed",String(enabled));
      this._onCanvasResize();
      window.scrollTo({top:0,behavior:"instant"});
      // The viewport layout also works in browsers that disallow native fullscreen.
      const root = document.documentElement;
      if (enabled && touchInput.matches && document.fullscreenEnabled && !document.fullscreenElement) {
        this.fullscreenMode = mode;
        root.requestFullscreen({navigationUI:"hide"}).then(()=>{
          if (!this.fullscreenMode && document.fullscreenElement===root) document.exitFullscreen().catch(()=>{});
        }).catch(()=>{this.fullscreenMode=null;});
      } else if (!enabled && this.fullscreenMode===mode) {
        this.fullscreenMode=null;
        if (document.fullscreenElement===root) document.exitFullscreen().catch(()=>{});
      }
    }

    _studio() {
      const byId=id=>document.getElementById(id);
      byId("line-mode").onclick=()=>this._usePoint(false);
      byId("bass-point").onclick=()=>this._usePoint(true);
      byId("master-volume").oninput=e=>{
        this.player.setVolume(Number(e.target.value)/100);
        byId("volume-val").textContent=e.target.value+"%";
      };
      byId("manual-open").onclick=()=>byId("manual").showModal();
      byId("manual-close").onclick=()=>byId("manual").close();
      const locale=document.querySelector(".locale");
      document.addEventListener("click",e=>{if(!locale.contains(e.target)||e.target.closest(".lang-btn"))locale.open=false;});
      byId("focus-view").onclick=()=>this.setFocus("focus",!document.body.classList.contains("focus"));
      document.addEventListener("fullscreenchange",()=>{
        if (!document.fullscreenElement && this.fullscreenMode) {
          this._releasePointer(true);
          this.setFocus(this.fullscreenMode,false);
        }
      });
      byId("restore").onclick=()=>{
        this._releasePointer(true);
        this._usePoint(false);
        for(const [id,v] of Object.entries({"bass-mirror-freq":22,"bass-scan-width":200,
          "bass-lerp":.5,"bass-laser-width":2,"beam-turn":0,"beam-angle":30,"point-spot":1,"bass-global-density":1}))
          setRangeControlValue(id,v);
        for(const id of ["bass-mirror-swing","bass-auto-volume","bass-barcode-window"])
          if(!byId(id).checked)byId(id).click();
        this._setAxis(this.barcodeType==="box-radial"?"vertical":"horizontal");
        document.querySelector('[name="bass-default-scan"][value="horizontal"]').checked=true;
        this.defaultScanAxis="horizontal";
        this.barDensities=[1,1.5,2,3,5,8,12,18];
        this._buildDensitySliders();
        this._syncPointButton();
      };
      byId("score-pin").onclick=()=>this._toggleScoreRowPin();
      byId("score-up").onclick=()=>this._scrollScore(-1);
      byId("score-down").onclick=()=>this._scrollScore(1);
      byId("score-back").onclick=()=>this._restoreScore(-1);
      byId("score-forward").onclick=()=>this._restoreScore(1);
      window.addEventListener("keydown",e=>{
        if(e.key==="Escape") {
          this._releasePointer(true);
          this.track.stop();
          if(document.body.classList.contains("focus"))byId("focus-view").click();
          locale.open=false;
        }
        if(byId("manual").open)return;
        if(this.barcodeType==="score" && document.activeElement?.type!=="number" && document.activeElement?.tagName!=="TEXTAREA" && (e.ctrlKey||e.metaKey) && e.key.toLowerCase()==="z"){
          e.preventDefault();
          this._restoreScore(e.shiftKey?1:-1);
        }
        if(e.code==="Space" && document.activeElement===this.canvas) {
          e.preventDefault();
          if(e.repeat)return;
          window.__barcoderUnlock().catch(()=>{});
          if(this.barcodeType==="audio") {
            if(this.track.source)this.track.stop();else this.track.play(false);
          } else if(this._scanSettings().scanWidth>0 && this.pointerId==null) {
            this.keyboard=true;
            this.mouseDown=true;
          }
        }
      });
      window.addEventListener("keyup",e=>{if(e.code==="Space" && this.keyboard)this._releasePointer();});
      this._soundLabel();
    }

    _syncHistoryControls() {
      const set = (id, disabled) => document.getElementById(id).disabled = disabled;
      set("score-back", this.revision < 1);
      set("score-forward", this.revision >= this.history.length - 1);
      for (const id of ["score-undo-note","score-clear","score-export","score-pin","score-to-sheet"]) {
        set(id, !this.scoreNotes.length);
      }
      document.getElementById("score-pin").setAttribute("aria-pressed", String(this.scorePinIndex >= 0));
      set("score-up", this.scoreScrollY <= 0);
      set("score-down", this.scoreScrollY >= scoreMaxScroll(getScoreLayout(CANVAS_WIDTH, CANVAS_HEIGHT),this.scoreNotes,CANVAS_HEIGHT));
    }

    _recordScore() {
      if(this.restoring || this.barcodeType!=="score")return;
      const data=JSON.stringify(this.scoreNotes);
      if(this.history[this.revision]===data)return;
      this.history.length=this.revision+1;
      this.history.push(data);
      if(this.history.length>32)this.history.shift();
      this.revision=this.history.length-1;
      this.scoreRevision++;
      document.getElementById("score-bulk-status").textContent="";
    }

    _restoreScore(delta) {
      if(!this.history[this.revision+delta])return;
      this.restoring=true;
      document.getElementById("score-bulk-status").textContent="";
      this.scoreNotes=JSON.parse(this.history[this.revision+=delta]);
      this.scoreEditIndex=-1;
      this._clearScoreRowPin();
      this._recalcAllScorePeriods();
      this.scoreRevision++;
      this._clampScoreScroll();
      this._aimAtScoreRow(this.scoreNotes.length-1);
      this.bulkDirty=false;
      this._syncScoreEditUi();
      this._updateScoreSummary();
      this.history[this.revision]=JSON.stringify(this.scoreNotes);
      this.restoring=false;
    }

    _bindAudioBarcodeControls() {
      this.track.onExampleChange = () => this._syncExampleLink();
      for (const button of document.querySelectorAll("[data-example]")) {
        button.addEventListener("click", () => this._openExample(button.dataset.example));
      }
      const fileEl = document.getElementById("bass-audio-file");
      fileEl.addEventListener("change", () => {
        if (fileEl.files[0]) this._loadAudioForBarcode(fileEl.files[0]);
      });
      for (const key of ["speed", "spot"]) {
        attachRangeNumberEditor(document.getElementById("bass-" + key), {
          valId: "bass-" + key + "-val",
          onChange: v => {
            this.track[key] = v;
            this.track.refresh(false);
          },
        });
      }
    }

    _syncExampleLink() {
      if (location.protocol !== "https:" && location.protocol !== "http:") return;
      const workspace = key=>key==="disc"||key==="sheet";
      const current=location.hash.slice(1);
      if (current && !workspace(current) && !this.track.examples.has(current)) return;
      const name = workspace(this.barcodeType) ? this.barcodeType :
        this.barcodeType === "audio" && this.track.currentExample;
      const hash = name ? "#" + name : "";
      if (location.hash !== hash) history.replaceState(history.state, "", location.pathname + location.search + hash);
    }

    _openExample(name) {
      if (!this.track.examples.has(name)) return;
      this.track.loadExample(name);
      if (this.barcodeType !== "audio") this._setBarcodeType("audio");
      this.mouseX = this.prevMouseX = 0;
      this.mouseY = this.prevMouseY = AUDIO_BARCODE_VIEW_HEIGHT / 2;
      this.canvas.focus({preventScroll:true});
      requestAnimationFrame(() => {
        if (this.barcodeType === "audio") this.canvas.scrollIntoView({block:"nearest"});
      });
    }

    async _getDecodeContext() {
      if (sharedCtx && sharedCtx.state !== "closed") {
        if (sharedCtx.state === "suspended") await sharedCtx.resume();
        return sharedCtx;
      }
      if (typeof window.__barcoderUnlock === "function") {
        return window.__barcoderUnlock();
      }
      throw new Error(t("bar.audioNeedUnlock"));
    }

    async _loadAudioForBarcode(file) {
      const track = this.track;
      const serial = ++track.serial;
      track.stop();
      track.status(t("bar.audioDecoding"));
      try {
        if (file.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(file.name)) {
          await track.importImage(file, serial);
          return;
        }
        const ctx = await this._getDecodeContext();
        const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
        if (serial !== track.serial) return;
        const trimmed = trimAudioBuffer(ctx, buffer, AUDIO_BARCODE_MAX_SEC);
        track.setAudio(mixAudioBufferToMono(trimmed), trimmed.sampleRate, file.name);
      } catch (err) {
        if (serial === track.serial) track.status(t("bar.audioFail", { msg: err.message || String(err) }));
      }
    }

    _audioPreset(enter) {
      const ids = ["bass-mirror-freq", "bass-scan-width"];
      this.settingBeam=true;
      if (enter) this.beforeTrack = [this.mirrorFreq, this.scanWidth];
      ids.forEach((id, i) => {
        const input = document.getElementById(id);
        setRangeControlValue(id, enter ? 0 : this.beforeTrack[i]);
        input.disabled = input._barcoderNum.disabled = enter;
      });
      this.settingBeam=false;
    }

    _bindScoreControls() {
      populateScorePitchSelect(document.getElementById("score-pitch"), true);
      populateScorePitchSelect(document.getElementById("score-edit-pitch"), false);
      populateScorePitchSelect(document.getElementById("score-chord-pitch"), false);
      const add = document.getElementById("score-add-note");
      if (add) add.addEventListener("click", () => this._addScoreNote());
      const undo = document.getElementById("score-undo-note");
      if (undo) undo.addEventListener("click", () => this._undoScoreNote());
      const clear = document.getElementById("score-clear");
      if (clear) clear.addEventListener("click", () => this._clearScore());
      const exp = document.getElementById("score-export");
      if (exp) exp.addEventListener("click", () => this._exportScore());
      const bd = document.getElementById("score-load-birthday");
      if (bd) bd.addEventListener("click", () => this._loadHappyBirthday());
      const bulkGen = document.getElementById("score-bulk-generate");
      if (bulkGen) bulkGen.addEventListener("click", () => this._generateScoreFromBulk());
      const bulkInput = document.getElementById("score-bulk-input");
      if (bulkInput) {
        bulkInput.addEventListener("input",()=>{this.bulkDirty=true;});
        bulkInput.addEventListener("focus", () => {
          this._bulkInputEditing = true;
        });
        bulkInput.addEventListener("blur", () => {
          this._bulkInputEditing = false;
          this._syncBulkFromScore();
        });
      }
      const editApply = document.getElementById("score-edit-apply");
      if (editApply) editApply.addEventListener("click", () => this._applyScoreEditPitch());
      const chordAdd = document.getElementById("score-chord-add");
      if (chordAdd) chordAdd.addEventListener("click", () => this._addScoreChordVoice());
      const chordSingle = document.getElementById("score-chord-single");
      if (chordSingle) chordSingle.addEventListener("click", () => this._revertScoreRowSingle());
      const rowKind = document.getElementById("score-row-kind");
      if (rowKind) {
        rowKind.addEventListener("change", () => this._updateScoreAddKindUi());
      }
      attachRangeNumberEditor(document.getElementById("score-gliss-height"), {
        valId: "score-gliss-height-val",
      });
      attachRangeNumberEditor(document.getElementById("score-chord-weave"), {
        valId: "score-chord-weave-val",
        onChange: () => this._applyChordWeaveFromUi(),
      });
      const glissApply = document.getElementById("score-edit-kind-apply");
      if (glissApply) glissApply.addEventListener("click", () => this._applyScoreEditKind());
      const editKind = document.getElementById("score-edit-kind");
      if (editKind) editKind.addEventListener("change", () => this._updateScoreEditKindUi());
      attachRangeNumberEditor(document.getElementById("score-edit-gliss-height"), {
        valId: "score-edit-gliss-height-val",
      });
      this._updateScoreAddKindUi();
      const midiConnect = document.getElementById("score-midi-connect");
      if (midiConnect) midiConnect.addEventListener("click", () => this._requestMidiAccess());
      const midiEnable = document.getElementById("score-midi-enable");
      if (midiEnable) {
        midiEnable.addEventListener("change", (e) => {
          this.midiEnabled = e.target.checked;
          this._updateMidiStatus();
        });
      }
      const midiInput = document.getElementById("score-midi-input");
      if (midiInput) {
        midiInput.addEventListener("change", (e) => {
          this.midiInputId = e.target.value;
          this._bindMidiInput();
          this._updateMidiStatus();
        });
      }
    }

    _setAxis(axis) {
      document.querySelector('[name="bass-scan-lock"][value="'+axis+'"]').checked=true;
      this.scanLockMode=axis;
      this._updateScanLockUi();
    }

    _setBarcodeType(value) {
      const prev = this.barcodeType;
      this._releasePointer(true);
      this.track.stop();
      if (prev === "audio" && value !== prev) this._audioPreset(false);
      const editor=value==="sheet"||value==="disc";
      if (!editor && value !== "score" && value!=="audio" && value !== prev) this._lastBarcodePreset = value;
      if (value === "score") {
        if (prev !== "score") this._enterScoreMode();
      } else if (prev === "score") {
        this._leaveScoreMode();
      }
      // At the fan's centre the rays are horizontal. Sweep across them.
      if (prev==="box-radial" && value!==prev) this._setAxis(this.beforeFan || "horizontal");
      if (value==="box-radial" && prev!==value) {
        this.beforeFan=this.scanLockMode;
        this._setAxis("vertical");
      }
      this.barcodeType = value;
      this.mouseX=this.prevMouseX=CANVAS_WIDTH/2;
      const {w,h}=this._logicalCanvasSize();
      this.mouseY=h/2;
      if(value==="vertical") {
        const l=getVerticalBarsLayout(w,h);
        this.mouseY=l.startY+4*(l.barH+l.gap)+l.barH/2;
      }
      if(value==="score" && this.scoreNotes.length) this._aimAtScoreRow(0);
      this.prevMouseY=this.mouseY;
      this.smoothVX=this.smoothVY=0;
      this._updatePitchDisplay(0);
      this.surface=null;
      this.lastProfile=null;
      this.visualKey=this.cycleKey="";
      this.playKey=null;
      if(value!=="image")this.imageReader=null;
      if(value==="score" || editor) {
        const pattern = document.querySelector('input[name="bass-barcode-type"]:checked');
        if (pattern) pattern.checked=false;
      }
      this._syncPointButton();
      if (value !== "score") {
        const radio = document.querySelector('input[name="bass-barcode-type"][value="' + value + '"]');
        if (radio) radio.checked = true;
      }

      this.scoreEditIndex = -1;
      this._clearScoreRowPin();
      this._scorePanelKey = "";
      this._scoreEditTextKey = "";
      this._updateModePanels();
      this.workshop?.show(value);
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        this.canvas.animate([{opacity:.55},{opacity:1}], {duration:180,easing:"ease-out"});
      }
      this._syncScoreEditUi();
      if (value === "audio" && prev !== value) this._audioPreset(true);
      if (value === "audio") {
        if (!this.track.gray && !this.track.serial) {
          this.track.loadExample("Hello");
          this.mouseX = this.prevMouseX = 0;
        }
        this.track.summary();
      }
      document.getElementById("bass-point").disabled = value === "audio" || value === "score";
      this._syncExampleLink();
    }

    _enterScoreMode() {
      const mf=this.mirrorFreq || this.beforePoint?.[0] || 22;
      this.scoreLocked = {
        mirrorFreq: mf,
        scanWidth: this.scanWidth || this.beforePoint?.[1] || 200,
        turn:0,
        laserWidth: this.laserWidth,
        lerpRatio: this.lerpRatio,
        mirrorSwing: this.mirrorSwing,
        barcodeWindow: this.barcodeWindow,
        autoVolume: this.autoVolume,
      };
      this._recalcAllScorePeriods();
      // Recalibrating the same notes on entry is not an edit.
      this.history[this.revision]=JSON.stringify(this.scoreNotes);
      this._setControlsLocked(true);
      this._updateScoreSummary();
      this._updateStageLabel();
      this._updateMidiStatus();
    }

    _leaveScoreMode() {
      this._setControlsLocked(false);
      this.scoreLocked = null;
      this._updateStageLabel();
    }

    _setControlsLocked(locked) {
      const ids = [
        "bass-mirror-freq",
        "bass-scan-width",
        "bass-laser-width",
        "bass-lerp",
        "bass-global-density",
        "bass-mirror-swing",
        "bass-barcode-window",
        "bass-auto-volume",
      ];
      ids.forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
          el.disabled = locked;
          if (el._barcoderNum) el._barcoderNum.disabled = locked;
        }
      });
      this._updateScanLockUi();
    }

    _updateScanLockUi() {
      document.getElementById("angle-wrap").classList.toggle("hidden",this.scanLockMode!=="angle");
      const idleOn = this.scanLockMode === "follow";
      const note = document.getElementById("bass-idle-scan-note");
      const wrap = document.getElementById("bass-idle-scan-wrap");
      if (note) note.classList.toggle("hidden", !idleOn);
      if (wrap) wrap.classList.toggle("hidden", !idleOn);
      document.querySelectorAll('input[name="bass-default-scan"]').forEach((el) => {
        el.disabled = !idleOn;
      });
    }

    _updateScoreSummary(scrollOnly=false) {
      const el = document.getElementById("score-locked-summary");
      const info = document.getElementById("score-page-info");
      if (!this.scoreLocked) {
        this._syncBulkFromScore();
        return;
      }
      if (el && !scrollOnly) {
        const range = scorePitchRange(this.scoreLocked.mirrorFreq, this.scoreLocked.scanWidth);
        el.textContent = t("score.locked", {
          mf: this.scoreLocked.mirrorFreq,
          sw: this.scoreLocked.scanWidth,
          min: Math.round(range.minHz),
          max: Math.round(range.maxHz),
          nmin: hzToNoteName(range.minHz),
          nmax: hzToNoteName(range.maxHz),
        });
      }
      const w = CANVAS_WIDTH;
      const h = CANVAS_HEIGHT;
      const L = getScoreLayout(w, h);
      let firstRow = -1;
      let lastRow = -1;
      for (let i = 0; i < this.scoreNotes.length; i++) {
        const y0 = scoreRowYTop(L, this.scoreNotes, i) - this.scoreScrollY;
        const rh = scoreRowDrawHeight(this.scoreNotes[i], L.rowH);
        if (y0 + rh < 0 || y0 > h) continue;
        if (firstRow < 0) firstRow = i;
        lastRow = i;
      }
      if (info) {
        if (touchInput.matches) {
          const rows=firstRow<0 ? "0" : (firstRow+1)+"–"+(lastRow+1);
          info.textContent = rows + " / " + this.scoreNotes.length;
        } else if (this.scoreNotes.length === 0) {
          info.textContent = t("score.pageEmpty");
        } else if (firstRow < 0) {
          info.textContent = t("score.pageTotal", { n: this.scoreNotes.length });
        } else {
          info.textContent = t("score.pageView", {
            a: firstRow + 1,
            b: lastRow + 1,
            n: this.scoreNotes.length,
          });
        }
      }
      if(scrollOnly)this._syncHistoryControls();
      else this._syncBulkFromScore();
    }

    _renderBulkSyncPanel() {
      const el = document.getElementById("score-bulk-sync");
      if (!el) return;
      const pin = this.scorePinIndex;
      const pinVi = this.scorePinVoiceIndex;
      const key = [this.scoreRevision, this.scoreNotes.length, pin, pinVi].join("/");
      if (key===this.bulkPreviewKey) return;
      this.bulkPreviewKey=key;
      const scroll = el.scrollTop;
      el.replaceChildren();
      if (this.scoreNotes.length === 0) {
        el.textContent = "—";
        el.classList.add("score-bulk-sync--empty");
        return;
      }
      el.classList.remove("score-bulk-sync--empty");
      for (let i = 0; i < this.scoreNotes.length; i++) {
        if (i > 0) el.appendChild(document.createTextNode(" "));
        const row = this.scoreNotes[i];
        const parts = scoreRowBulkParts(row);
        const rowPinned = i === pin;
        for (let p = 0; p < parts.length; p++) {
          const part = parts[p];
          const span = document.createElement(part.sep ? "span" : "button");
          span.className = "score-bulk-token";
          if (!part.sep) {
            span.type = "button";
            span.setAttribute("aria-pressed",String(rowPinned && part.voiceIndex===pinVi));
            span.onclick = () => this._selectBulkVoice(i,part.voiceIndex);
          }
          if (
            rowPinned &&
            !part.sep &&
            (row.rest || pinVi < 0 || part.voiceIndex === pinVi)
          ) {
            span.classList.add("score-bulk-token--pinned");
          }
          span.textContent = part.text;
          el.appendChild(span);
        }
      }
      el.scrollTop=scroll;
    }

    _selectBulkVoice(index, voice) {
      if (this.scorePinIndex===index && this.scorePinVoiceIndex===voice) {
        this._toggleScoreRowPin();
        return;
      }
      const layout=getScoreLayout(CANVAS_WIDTH,CANVAS_HEIGHT);
      const y=scoreRowYTop(layout,this.scoreNotes,index);
      if (y<this.scoreScrollY || y+layout.rowH>this.scoreScrollY+CANVAS_HEIGHT) {
        this.scoreScrollY=y-CANVAS_HEIGHT/2;
        this._clampScoreScroll();
      }
      this._aimAtScoreRow(index);
      const row=this.scoreNotes[index];
      if (!row.rest && getRowVoices(row).length>1) {
        const segments=getRowVoices(row).length*chordWeaveCount(row);
        this.mouseX=this.prevMouseX=layout.padX+(voice+.5)*layout.stripW/segments;
      }
      this.scorePinIndex=this.scoreEditIndex=index;
      this.scorePinVoiceIndex=this.scoreEditVoiceIndex=voice;
      this._updateScoreSummary();
      this._syncScoreEditUi();
    }

    _syncBulkFromScore(forceText) {
      const input = document.getElementById("score-bulk-input");
      const editing = this._bulkInputEditing && document.activeElement === input;
      this._recordScore();
      this._syncHistoryControls();
      if (input && (forceText || (!editing && !this.bulkDirty))) {
        input.value = scoreRowsToBulkText(this.scoreNotes);
      }
      this._renderBulkSyncPanel();
    }

    _updatePitchDisplay(pitch) {
      const fd = document.getElementById("bass-freq-display");
      const nd = document.getElementById("bass-note-display");
      if (fd) fd.textContent = pitch > 0 ? pitch.toFixed(0) : "—";
      if (nd) nd.textContent = pitch > 20 ? hzToNoteName(pitch) : "—";
    }

    _scoreHoverPitch(w, h) {
      const hit = hitTestScoreRow(
        this.mouseX,
        this.mouseY,
        w,
        h,
        this.scoreNotes,
        this.scoreScrollY
      );
      if (!hit || hit.row.rest) return 0;
      const lk = this.scoreLocked;
      if (!lk) return 0;
      const L = getScoreLayout(w, h);
      const localX = clamp(this.mouseX - L.padX, 0, Math.max(0, L.stripW - 1));
      const rowY = scoreRowYTop(L, this.scoreNotes, hit.globalIndex) - this.scoreScrollY;
      const localY = this.mouseY - rowY;
      const period = periodAtScoreRowLocal(hit.row, localX, localY, L.stripW, L.rowH);
      if (period > 0) {
        return barcoderPitchHz(lk.mirrorFreq, Math.max(lk.scanWidth, 1), period);
      }
      const v = hit.voice || getRowVoices(hit.row)[0];
      return v ? v.hz || v.targetHz || 0 : 0;
    }

    _clampScoreScroll() {
      const w = CANVAS_WIDTH;
      const h = CANVAS_HEIGHT;
      const L = getScoreLayout(w, h);
      this.scoreScrollY = clamp(this.scoreScrollY, 0, scoreMaxScroll(L, this.scoreNotes, h));
    }

    _scrollScore(deltaY) {
      const step = scoreRowStep(getScoreLayout(CANVAS_WIDTH, CANVAS_HEIGHT));
      this.scoreScrollY += deltaY > 0 ? step : -step;
      this._clampScoreScroll();
      this._updateScoreSummary(true);
    }

    _stepScoreTouch(touch) {
      const travel = touch.y - touch.anchor;
      if (Math.abs(travel) < touch.stride) return;
      const dir = Math.sign(travel);
      // One adjacent row per frame. Discard excess travel on a flick so the
      // page never keeps advancing after the finger has stopped.
      touch.anchor = Math.abs(travel) >= 2*touch.stride ? touch.y : touch.anchor + dir*touch.stride;
      const rows = this.scoreNotes;
      const layout = getScoreLayout(CANVAS_WIDTH,CANVAS_HEIGHT);
      const hit = this._scoreRowUnderMouse();
      if (!hit) return;
      const index = hit.globalIndex + dir;
      if (!rows[index]) return;
      const center = scoreRowYTop(layout,rows,index) + scoreRowDrawHeight(rows[index],layout.rowH)/2;
      const before = this.scoreScrollY;
      // Move the paper beneath the beam. At either edge (including a short
      // score) move the beam by the remainder and keep it there on re-grip.
      this.scoreScrollY = clamp(Math.round(center-this.mouseY),0,scoreMaxScroll(layout,rows,CANVAS_HEIGHT));
      const y = center - this.scoreScrollY;
      this.scoreOffsetY += y-this.mouseY;
      this.mouseY = this.prevMouseY = y;
      if (before !== this.scoreScrollY) this._updateScoreSummary(true);
    }

    _imageStripMetrics() {
      return imageStripMetrics(CANVAS_WIDTH, CANVAS_HEIGHT, this.customImage);
    }

    _clampImageScroll() {
      const { maxScroll } = this._imageStripMetrics();
      this.imageScrollY = clamp(this.imageScrollY, 0, maxScroll);
    }

    _scrollImage(deltaY) {
      const step = 46;
      this.imageScrollY += deltaY > 0 ? step : -step;
      this._clampImageScroll();
    }

    _scrollImageKeys(dir) {
      const { scrollable } = this._imageStripMetrics();
      if (!scrollable) return;
      const step = 46;
      this.imageScrollY += dir > 0 ? step : -step;
      this._clampImageScroll();
    }

    _recalcAllScorePeriods() {
      if (!this.scoreLocked) return;
      const lk = this.scoreLocked;
      this.scoreNotes.forEach((row) => recalcScoreRow(row, lk));
    }

    _updateScoreAddKindUi() {
      const kind = document.getElementById("score-row-kind");
      const wrap = document.getElementById("score-gliss-add-wrap");
      const isGliss = kind && kind.value === "gliss";
      if (wrap) wrap.classList.toggle("hidden", !isGliss);
    }

    _readGlissAddOpts() {
      const dirEl = document.getElementById("score-gliss-dir");
      const heightEl = document.getElementById("score-gliss-height");
      return {
        dir: dirEl && dirEl.value === "higher" ? "higher" : "lower",
        lengthMul: heightEl ? parseInt(heightEl.value, 10) / 100 : 1,
      };
    }

    _pushScoreNoteRow(opts) {
      if (!this.scoreLocked) this._enterScoreMode();
      const lk = this.scoreLocked;
      if (opts.rest) {
        this.scoreNotes.push({
          rest: true,
          label: t("score.rowRest"),
          hz: 0,
          period: 0,
          targetHz: 0,
          voices: [],
        });
      } else {
        const voice = buildScoreVoice(opts.note, opts.octave, lk);
        const kind = opts.kind || "stripes";
        const row = {
          rest: false,
          kind,
          voices: [voice],
          hz: voice.hz,
          period: voice.period,
          targetHz: voice.targetHz,
          chordWeave: 1,
        };
        if (kind === "gliss") {
          row.gliss = opts.gliss || { dir: "lower", lengthMul: 1 };
        }
        row.label = scoreRowDisplayLabel(row);
        this.scoreNotes.push(row);
      }
      const w = CANVAS_WIDTH;
      const h = CANVAS_HEIGHT;
      const L = getScoreLayout(w, h);
      this.scoreScrollY = scoreScrollForRowCount(L, this.scoreNotes, h);
      this._aimAtScoreRow(this.scoreNotes.length-1);
      this._updateScoreSummary();
    }

    _addScoreNote() {
      const pitch = document.getElementById("score-pitch").value;
      if (pitch === "rest") {
        this._pushScoreNoteRow({ rest: true });
        return;
      }
      const parsed = parsePitchToken(pitch);
      if (!parsed) return;
      const kindEl = document.getElementById("score-row-kind");
      const kind = kindEl ? kindEl.value : "stripes";
      if (kind === "gliss") {
        const gliss = this._readGlissAddOpts();
        this._pushScoreNoteRow({ ...parsed, kind: "gliss", gliss });
      } else {
        this._pushScoreNoteRow({ ...parsed, kind: "stripes" });
      }
    }

    _scoreEditRowIndex() {
      if (this.scorePinIndex >= 0 && this.scorePinIndex < this.scoreNotes.length) {
        return this.scorePinIndex;
      }
      return this.scoreEditIndex;
    }

    _scoreEditVoiceIndexResolved() {
      if (this.scorePinIndex >= 0 && this.scorePinIndex < this.scoreNotes.length) {
        return this.scorePinVoiceIndex;
      }
      return this.scoreEditVoiceIndex;
    }

    _clearScoreRowPin() {
      this.scorePinIndex = -1;
      this.scorePinVoiceIndex = 0;
      this._syncHistoryControls();
      this._renderBulkSyncPanel();
    }

    _toggleScoreRowPin() {
      if (this.barcodeType !== "score") return;
      if (this.scorePinIndex >= 0) {
        this._clearScoreRowPin();

        this._scorePanelKey = "";
        this._syncScoreEditUi();
        return;
      }
      const hit = this._scoreRowUnderMouse() || (this.scoreEditIndex >= 0 ?
        {globalIndex:this.scoreEditIndex, voiceIndex:this.scoreEditVoiceIndex} : null);
      if (!hit) return;
      this.scorePinIndex = hit.globalIndex;
      this.scorePinVoiceIndex = hit.voiceIndex;
      this._syncHistoryControls();
      this.scoreEditIndex = hit.globalIndex;
      this.scoreEditVoiceIndex = hit.voiceIndex;

      this._scorePanelKey = "";
      this._syncScoreEditUi(hit);
      this._renderBulkSyncPanel();
    }

    _getScoreEditRow() {
      const idx = this._scoreEditRowIndex();
      if (idx < 0 || idx >= this.scoreNotes.length) return null;
      const row = this.scoreNotes[idx];
      if (row.rest) return null;
      return row;
    }

    _applyScoreEditPitch() {
      const row = this._getScoreEditRow();
      if (!row) {
        alert(t("alert.aimRow"));
        return;
      }
      if (!this.scoreLocked) this._enterScoreMode();
      const parsed = parsePitchToken(document.getElementById("score-edit-pitch").value);
      if (!parsed) return;
      const voices = getRowVoices(row);
      const vi = clamp(this._scoreEditVoiceIndexResolved(), 0, voices.length - 1);
      voices[vi] = buildScoreVoice(parsed.note, parsed.octave, this.scoreLocked);
      row.voices = voices;
      recalcScoreRow(row, this.scoreLocked);
      this._syncScoreEditUi();
    }

    _addScoreChordVoice() {
      const row = this._getScoreEditRow();
      if (!row) {
        alert(t("alert.aimRow"));
        return;
      }
      if (!this.scoreLocked) this._enterScoreMode();
      const voices = getRowVoices(row);
      if (voices.length >= 6) {
        alert(t("alert.chordMax"));
        return;
      }
      const parsed = parsePitchToken(document.getElementById("score-chord-pitch").value);
      if (!parsed) return;
      voices.push(buildScoreVoice(parsed.note, parsed.octave, this.scoreLocked));
      row.kind = "stripes";
      row.gliss = null;
      row.radial = null;
      if (!row.chordWeave) row.chordWeave = 1;
      row.voices = voices;
      recalcScoreRow(row, this.scoreLocked);
      this._syncScoreEditUi();
    }

    _revertScoreRowSingle() {
      const row = this._getScoreEditRow();
      if (!row) {
        alert(t("alert.aimRow"));
        return;
      }
      const voices = getRowVoices(row);
      if (voices.length <= 1) return;
      row.voices = [voices[0]];
      row.chordWeave = 1;
      recalcScoreRow(row, this.scoreLocked);
      this.scoreEditVoiceIndex = 0;
      if (this.scorePinIndex >= 0) this.scorePinVoiceIndex = 0;
      this._syncScoreEditUi();
    }

    _applyChordWeaveFromUi() {
      const row = this._getScoreEditRow();
      if (!row || isGlissRow(row)) return;
      const voices = getRowVoices(row);
      if (voices.length <= 1) return;
      const weaveEl = document.getElementById("score-chord-weave");
      if (!weaveEl) return;
      const weave = parseInt(weaveEl.value, 10) || 1;
      if (weave === chordWeaveCount(row)) return;
      row.chordWeave = weave;
      row.label = scoreRowDisplayLabel(row);
      this._scoreEditTextKey = "";
      this._syncScoreEditUi();
      this._renderBulkSyncPanel();
    }

    _readGlissEditOpts() {
      const dirEl = document.getElementById("score-edit-gliss-dir");
      const heightEl = document.getElementById("score-edit-gliss-height");
      return {
        dir: dirEl && dirEl.value === "higher" ? "higher" : "lower",
        lengthMul: heightEl ? parseInt(heightEl.value, 10) / 100 : 1,
      };
    }

    _updateScoreEditKindUi() {
      const kindEl = document.getElementById("score-edit-kind");
      const wrap = document.getElementById("score-edit-gliss-wrap");
      const isGliss = kindEl && kindEl.value === "gliss";
      if (wrap) wrap.classList.toggle("hidden", !isGliss);
    }

    _applyScoreEditKind() {
      const row = this._getScoreEditRow();
      if (!row || row.rest) {
        alert(t("alert.aimRow"));
        return;
      }
      const voices = getRowVoices(row);
      if (voices.length > 1) {
        alert(t("alert.glissSingleOnly"));
        return;
      }
      const kindEl = document.getElementById("score-edit-kind");
      const kind = kindEl ? kindEl.value : "stripes";
      if (kind === "gliss") {
        row.kind = "gliss";
        row.gliss = this._readGlissEditOpts();
        row.radial = null;
      } else {
        row.kind = "stripes";
        row.gliss = null;
        row.radial = null;
      }
      row.label = scoreRowDisplayLabel(row);
      this._scorePanelKey = "";
      this._scoreEditTextKey = "";
      this._clampScoreScroll();
      this._updateScoreSummary();
      this._syncScoreEditUi();
      this._renderBulkSyncPanel();
    }

    _applyGlissEditFromUi() {
      this._applyScoreEditKind();
    }

    _scoreRowToStripes() {
      const kindEl = document.getElementById("score-edit-kind");
      if (kindEl) kindEl.value = "stripes";
      this._updateScoreEditKindUi();
      this._applyScoreEditKind();
    }

    _updateScoreEditPanels(row) {
      const chordField = document.querySelector(".score-chord-field");
      const kindRow = document.getElementById("score-edit-kind-row");
      const kindActions = document.getElementById("score-edit-kind-actions");
      const kindEl = document.getElementById("score-edit-kind");
      const glissOpt = kindEl && kindEl.querySelector('option[value="gliss"]');
      const weaveEl = document.getElementById("score-chord-weave");
      const weaveVal = document.getElementById("score-chord-weave-val");
      const chordSingle = document.getElementById("score-chord-single");
      if (!row || row.rest) {
        if (chordField) chordField.classList.add("inactive");
        if (kindRow) kindRow.classList.add("hidden");
        if (kindActions) kindActions.classList.add("hidden");
        const glissWrap = document.getElementById("score-edit-gliss-wrap");
        if (glissWrap) glissWrap.classList.add("hidden");
        return;
      }
      const voices = getRowVoices(row);
      const isGliss = isGlissRow(row);
      const multi = voices.length > 1;
      if (kindRow) kindRow.classList.toggle("hidden", false);
      if (kindActions) kindActions.classList.toggle("hidden", false);
      if (glissOpt) glissOpt.disabled = multi;
      if (kindEl) {
        kindEl.value = isGliss ? "gliss" : "stripes";
        if (multi && isGliss) {
          row.kind = "stripes";
          row.gliss = null;
          row.radial = null;
          kindEl.value = "stripes";
        }
      }
      if (isGlissRow(row)) {
        const g = normalizeGliss(row);
        const dirEl = document.getElementById("score-edit-gliss-dir");
        const heightEl = document.getElementById("score-edit-gliss-height");
        if (dirEl) dirEl.value = g.dir;
        if (heightEl) {
          const pct = Math.round(g.lengthMul * 100);
          if (heightEl._barcoderSetValue) heightEl._barcoderSetValue(pct);
          else heightEl.value = String(pct);
        }
      }
      this._updateScoreEditKindUi();
      const canChord = !isGlissRow(row);
      if (chordField) chordField.classList.toggle("inactive", !canChord);
      if (weaveEl) {
        weaveEl.disabled = !multi || !canChord;
        if (weaveEl._barcoderNum) weaveEl._barcoderNum.disabled = weaveEl.disabled;
        if (multi && canChord) {
          const wv = chordWeaveCount(row);
          if (weaveEl._barcoderSetValue) weaveEl._barcoderSetValue(wv);
          else {
            weaveEl.value = String(wv);
            if (weaveVal) weaveVal.textContent = weaveEl.value;
          }
        }
      }
      if (chordSingle) chordSingle.disabled = !multi || !canChord;
    }

    _syncScoreEditUi(hit) {
      const targetEl = document.getElementById("score-edit-target");
      const voiceEl = document.getElementById("score-edit-voice-info");
      const editPitch = document.getElementById("score-edit-pitch");
      if (!targetEl) {
        this._syncBulkFromScore();
        return;
      }
      const idx = this._scoreEditRowIndex();
      const pinned = this.scorePinIndex >= 0;
      const row = idx >= 0 ? this.scoreNotes[idx] : null;
      const panelKey = row
        ? idx + ":" + row.kind + ":" + (row.rest ? "r" : getRowVoices(row).length)
        : "none";
      if (panelKey !== this._scorePanelKey) {
        this._scorePanelKey = panelKey;
        this._updateScoreEditPanels(row);
      }
      if (idx < 0 || !row) {
        targetEl.textContent = t("edit.aimPin");
        if (voiceEl) voiceEl.textContent = "";
        this._syncBulkFromScore();
        return;
      }
      if (row.rest) {
        targetEl.textContent = pinned
          ? t("edit.rowRestPin", { n: idx + 1 })
          : t("edit.rowRest", { n: idx + 1 });
        if (voiceEl) voiceEl.textContent = pinned ? t("edit.unpin") : "";
        this._syncBulkFromScore();
        return;
      }
      const voices = getRowVoices(row);
      const vi = clamp(this._scoreEditVoiceIndexResolved(), 0, voices.length - 1);
      const v = voices[vi];
      const textKey = idx + ":" + vi + ":" + scoreRowDisplayLabel(row) + ":" + pinned;
      if (textKey === this._scoreEditTextKey) {
        this._renderBulkSyncPanel();
        return;
      }
      this._scoreEditTextKey = textKey;
      targetEl.textContent = pinned
        ? t("edit.rowPin", { n: idx + 1, label: scoreRowDisplayLabel(row) })
        : t("edit.row", { n: idx + 1, label: scoreRowDisplayLabel(row) });
      if (voiceEl) {
        const parts = [];
        if (pinned) parts.push(t("edit.unpin"));
        else parts.push(t("edit.pin"));
        if (isGlissRow(row)) {
          const g = normalizeGliss(row);
          parts.push(
            g.dir === "lower" ? t("edit.glissLow") : t("edit.glissHigh"),
            t("edit.scanH")
          );
        } else if (voices.length > 1) {
          parts.push(t("edit.voice", { i: vi + 1, n: voices.length }));
          if (chordWeaveCount(row) > 1) {
            parts.push(t("edit.weave", { w: chordWeaveCount(row) }));
          }
        }
        voiceEl.textContent = parts.join(" · ");
      }
      if (editPitch && v && v.note != null) {
        editPitch.value = v.note + v.octave;
      }
      this._syncBulkFromScore();
    }

    async _requestMidiAccess() {
      if (!navigator.requestMIDIAccess) {
        alert(t("alert.midiUnsupported"));
        return;
      }
      try {
        this.midiAccess = await navigator.requestMIDIAccess({ sysex: false });
        this.midiAccess.onstatechange = () => this._refreshMidiInputs();
        this._refreshMidiInputs();
        const enable = document.getElementById("score-midi-enable");
        if (enable && !enable.checked) {
          enable.checked = true;
          this.midiEnabled = true;
        }
      } catch (err) {
        alert(t("alert.midiFail", { msg: err && err.message ? err.message : String(err) }));
        this._updateMidiStatus();
      }
    }

    _refreshMidiInputs() {
      const sel = document.getElementById("score-midi-input");
      if (!sel || !this.midiAccess) return;
      const prev = this.midiInputId;
      sel.innerHTML = "";
      if (this.midiAccess.inputs.size === 0) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = t("score.midiNoDevice");
        sel.appendChild(opt);
        sel.disabled = true;
        this.midiInputId = "";
        this._updateMidiStatus();
        return;
      }
      this.midiAccess.inputs.forEach((input, id) => {
        const opt = document.createElement("option");
        opt.value = id;
        opt.textContent = input.name || id;
        sel.appendChild(opt);
      });
      sel.disabled = false;
      if (prev && this.midiAccess.inputs.has(prev)) {
        sel.value = prev;
        this.midiInputId = prev;
      } else {
        this.midiInputId = sel.options[0].value;
        sel.value = this.midiInputId;
      }
      this._bindMidiInput();
      this._updateMidiStatus();
    }

    _bindMidiInput() {
      if (!this.midiAccess) return;
      this.midiAccess.inputs.forEach((input) => {
        input.onmidimessage = null;
      });
      if (!this.midiInputId) return;
      const input = this.midiAccess.inputs.get(this.midiInputId);
      if (input) input.onmidimessage = (e) => this._onMidiMessage(e);
    }

    _onMidiMessage(e) {
      if (!this.midiEnabled || this.barcodeType !== "score") return;
      const data = e.data;
      if (!data || data.length < 2) return;
      const status = data[0] & 0xf0;
      const note = data[1];
      const vel = data.length > 2 ? data[2] : 0;
      if (status === 0x90) {
        if (vel > 0) this._handleMidiNoteOn(note, vel);
        else this._handleMidiNoteOff(note);
      } else if (status === 0x80) {
        this._handleMidiNoteOff(note);
      }
    }

    _handleMidiNoteOn(note, vel) {
      if (this.midiActiveNotes.has(note)) return;
      this.midiActiveNotes.add(note);
      this.midiChordNotes.add(note);
      const pitch = midiNoteToPitch(note);
      if (pitch) {
        const sel = document.getElementById("score-pitch");
        if (sel) sel.value = pitch.note + pitch.octave;
      }
    }

    _handleMidiNoteOff(note) {
      this.midiActiveNotes.delete(note);
      if (this.midiActiveNotes.size === 0) this._commitMidiChordRow();
    }

    /** 一次手势的全部琴键抬起后：单音一行，多音合并为合音行 */
    _commitMidiChordRow() {
      if (this.midiChordNotes.size === 0) return;
      const midiNums = Array.from(this.midiChordNotes).sort((a, b) => a - b);
      this.midiChordNotes.clear();

      if (!this.scoreLocked) this._enterScoreMode();
      const lk = this.scoreLocked;
      const voices = [];
      for (let i = 0; i < midiNums.length && voices.length < 6; i++) {
        const pitch = midiNoteToPitch(midiNums[i]);
        if (pitch) voices.push(buildScoreVoice(pitch.note, pitch.octave, lk));
      }
      if (voices.length === 0) return;

      const row = {
        rest: false,
        kind: "stripes",
        voices,
        hz: voices[0].hz,
        period: voices[0].period,
        targetHz: voices[0].targetHz,
        chordWeave: voices.length > 1 ? 8 : 1,
      };
      row.label = scoreRowDisplayLabel(row);
      this.scoreNotes.push(row);

      const w = CANVAS_WIDTH;
      const h = CANVAS_HEIGHT;
      const L = getScoreLayout(w, h);
      this.scoreScrollY = scoreScrollForRowCount(L, this.scoreNotes, h);
      this._aimAtScoreRow(this.scoreNotes.length-1);
      this._updateScoreSummary();

      const sel = document.getElementById("score-pitch");
      const last = voices[voices.length - 1];
      if (sel && last.note != null) sel.value = last.note + last.octave;
    }

    _updateMidiStatus() {
      const el = document.getElementById("score-midi-status");
      if (!el) return;
      if (!navigator.requestMIDIAccess) {
        el.textContent = t("midi.unsupported");
        return;
      }
      if (!this.midiAccess) {
        el.textContent = t("midi.disconnected");
        return;
      }
      const input = this.midiInputId && this.midiAccess.inputs.get(this.midiInputId);
      const name = input ? input.name || this.midiInputId : t("midi.noDevice");
      const rec = this.midiEnabled ? t("midi.recording") : t("midi.connected");
      if (this.barcodeType !== "score") {
        el.textContent = name + " · " + rec + t("midi.needScore");
      } else {
        el.textContent = name + " · " + rec;
      }
    }

    _undoScoreNote() {
      this._deleteScoreRowAt(this.scoreNotes.length-1);
    }

    _deleteScoreRowAt(index) {
      if (index < 0 || index >= this.scoreNotes.length) return;
      if (index === this.scorePinIndex) this._clearScoreRowPin();
      else if (this.scorePinIndex > index) this.scorePinIndex--;
      this.scoreNotes.splice(index, 1);
      if (this.scoreEditIndex >= this.scoreNotes.length) this.scoreEditIndex = this.scoreNotes.length - 1;
      if (this.scoreEditIndex < 0) this.scoreEditIndex = -1;
      this._clampScoreScroll();
      this._updateScoreSummary();

      this._syncScoreEditUi();
    }

    _aimAtScoreRow(index) {
      if (this.mouseDown || !this.scoreNotes[index]) return;
      const layout=getScoreLayout(CANVAS_WIDTH,CANVAS_HEIGHT);
      const y=scoreRowYTop(layout,this.scoreNotes,index)-this.scoreScrollY;
      this.mouseY=this.prevMouseY=clamp(y+layout.rowH/2,layout.topPad+layout.rowH/2,CANVAS_HEIGHT-layout.rowH/2);
      this.mouseX=this.prevMouseX=CANVAS_WIDTH/2;
    }

    _scoreRowUnderMouse() {
      if (this.barcodeType !== "score") return null;
      const w = CANVAS_WIDTH;
      const h = CANVAS_HEIGHT;
      return hitTestScoreRow(this.mouseX, this.mouseY, w, h, this.scoreNotes, this.scoreScrollY);
    }

    _keydownTargetsFormField() {
      const el = document.activeElement;
      if (!el) return false;
      const tag = el.tagName;
      return tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || el.isContentEditable;
    }

    _clearScore() {
      if (this.scoreNotes.length && !confirm(t("alert.clearConfirm"))) return;
      this.scoreNotes = [];
      document.getElementById("score-bulk-status").textContent="";
      this.scoreScrollY=0;
      this._clearScoreRowPin();
      this.scoreEditIndex=-1;
      this.bulkDirty=false;
      this._updateScoreSummary();
      this._syncScoreEditUi();
    }

    _loadHappyBirthday() {
      if (!this.scoreLocked) this._enterScoreMode();
      const lk = this.scoreLocked;
      this.bulkDirty=false;
      this.scoreEditIndex=-1;
      this._clearScoreRowPin();
      this.scoreNotes = HAPPY_BIRTHDAY_SCORE.map(([n, o]) => {
        const voice = buildScoreVoice(n, o, lk);
        const row = {
          rest: false,
          kind: "stripes",
          voices: [voice],
          hz: voice.hz,
          period: voice.period,
          targetHz: voice.targetHz,
          chordWeave: 1,
        };
        row.label = scoreRowDisplayLabel(row);
        return row;
      });
      this.scoreScrollY = 0;
      this._aimAtScoreRow(0);
      this._updateScoreSummary();
    }

    _generateScoreFromBulk() {
      const input = document.getElementById("score-bulk-input");
      const status = document.getElementById("score-bulk-status");
      const text = input ? input.value.trim() : "";
      if (!text) {
        alert(t("score.bulkEmpty"));
        return;
      }
      const { entries, errors } = parseScoreBulkText(text);
      if (errors.length) {
        const msg = t("score.bulkErrors", {
          n: errors.length,
          detail: errors.slice(0, 4).join(", "),
        });
        if (status) status.textContent = msg;
        alert(msg);
        return;
      }
      if (!entries.length) {
        alert(t("score.bulkEmpty"));
        return;
      }
      const modeEl = document.querySelector('input[name="score-bulk-mode"]:checked');
      const append = modeEl && modeEl.value === "append";
      if (!append && this.scoreNotes.length && !confirm(t("score.bulkReplaceConfirm"))) return;
      if (!this.scoreLocked) this._enterScoreMode();
      const lk = this.scoreLocked;
      this.bulkDirty=false;
      const newRows = entries.map((e) => buildScoreRowFromBulkEntry(e, lk));
      if (append) {
        this.scoreNotes.push(...newRows);
      } else {
        this.scoreEditIndex=-1;
        this._clearScoreRowPin();
        this.scoreNotes = newRows;
        this.scoreScrollY = 0;
      }
      const w = CANVAS_WIDTH;
      const h = CANVAS_HEIGHT;
      const L = getScoreLayout(w, h);
      this.scoreScrollY = scoreScrollForRowCount(L, this.scoreNotes, h);
      this._aimAtScoreRow(this.scoreNotes.length-1);
      this._updateScoreSummary();
      if (status) status.textContent = t("score.bulkOk", { n: newRows.length });
    }

    _exportScore() {
      if (this.scoreNotes.length < 1) {
        alert(t("alert.exportEmpty"));
        return;
      }
      const picked = document.querySelector('input[name="score-export-labels"]:checked');
      const withLabels = !picked || picked.value === "with";
      const formatEl = document.querySelector('input[name="score-export-format"]:checked');
      const format = formatEl ? formatEl.value : "strip";
      const options = { withLabels };
      if (format === "a4") {
        exportScoreSheetA4Png(this.scoreNotes, options);
        return;
      }
      exportScoreSheetPng(this.scoreNotes, withLabels ? "barcoder-score-labeled.png" : "barcoder-score.png", options);
    }

    _heading(){
      document.getElementById("instrument-title").textContent=t(this.barcodeType==="audio"?"bar.audio":this.barcodeType==="score"?"score.legend":"ui.settings");
      this._soundLabel();
    }

    _updateStageLabel() {
      const el = document.querySelector(".scan-line-label");
      if (!el) return;
      const touch = touchInput.matches;
      if (this.barcodeType === "score") {
        el.textContent = t(touch ? "hint.touchScore" : "hint.scanScore");
      } else if (this.barcodeType === "audio") {
        el.textContent = t("hint.scanAudio", {
          sec: this.track.gray ? (this.track.gray.length / this.track.rate).toFixed(2) : "—",
        });
      } else if (touch && this.scanWidth) {
        el.textContent = t("hint.touchSweep");
      } else if (this.barcodeType === "image" && this._imageStripMetrics().scrollable) {
        el.textContent = t("hint.scanImage");
      } else {
        el.textContent=t(this.scanWidth?"ui.scanHint":"ui.scratch");
      }
    }

    _applyAudioGate() {
      this.player.setEnabled(this.audioOn);
    }

    _updateModePanels() {
      const v = this.barcodeType === "vertical";
      const box = this.barcodeType === "box";
      const fan = this.barcodeType === "box-radial";
      const img = this.barcodeType === "image";
      const audio = this.barcodeType === "audio";
      const score = this.barcodeType === "score";
      const panel = document.getElementById("panel-bass");
      if (panel) panel.classList.toggle("panel--score-mode", score);
      const playBarcode = document.querySelector('input[name="bass-play-mode"][value="barcode"]');
      const playScore = document.querySelector('input[name="bass-play-mode"][value="score"]');
      if(playBarcode)playBarcode.checked=!score&&!audio&&!["sheet","disc"].includes(this.barcodeType);
      document.getElementById("wave-hint").classList.toggle("hidden",this.barcodeType!=="wave");
      panel.dataset.mode=this.barcodeType;
      if (score || audio) this.setFocus("focus",false);
      this._heading();
      if (playScore) playScore.checked = score;
      const barcodePanel = document.getElementById("bass-barcode-panel");
      if (barcodePanel) barcodePanel.classList.toggle("hidden", score);
      document.getElementById("bass-per-bar-wrap").classList.toggle("hidden", !v);
      document.getElementById("bass-vertical-hint").classList.toggle("hidden", !v);
      document.getElementById("bass-box-hint").classList.toggle("hidden", !box);
      const fanHint = document.getElementById("bass-fan-hint");
      if (fanHint) fanHint.classList.toggle("hidden", !fan);
      const imgHint = document.getElementById("bass-image-hint");
      if (imgHint) imgHint.classList.toggle("hidden", !img);
      const audioHint = document.getElementById("bass-audio-hint");
      if (audioHint) audioHint.classList.toggle("hidden", !audio);
      const scoreHint = document.getElementById("bass-score-hint");
      if (scoreHint) scoreHint.classList.toggle("hidden", !score);
      const uploadWrap = document.getElementById("bass-image-upload-wrap");
      if (uploadWrap) uploadWrap.classList.toggle("hidden", !img);
      document.getElementById("bass-image-name").classList.toggle("hidden", !img);
      const audioWrap = document.getElementById("bass-audio-barcode-wrap");
      const demos = document.getElementById("voice-examples");
      const target = audio ? this.canvas.closest(".frame") : audioWrap;
      if (demos.nextElementSibling !== target) target.before(demos);
      if (audioWrap) audioWrap.classList.toggle("hidden", !audio);
      document.getElementById("track-controls").classList.toggle("hidden", !audio);
      panel.classList.toggle("panel--audio", audio);
      const densityWrap = document.getElementById("bass-density-wrap");
      if (densityWrap) densityWrap.classList.toggle("hidden", img || audio);
      const scorePanel = document.getElementById("bass-score-panel");
      if (scorePanel) scorePanel.classList.toggle("hidden", !score);
      this._updateMidiStatus();
      this._updateStageLabel();
    }

    _localPeriodAtMouse(w, h) {
      if (this.barcodeType === "score") {
        const hit = hitTestScoreRow(this.mouseX, this.mouseY, w, h, this.scoreNotes, this.scoreScrollY);
        if (!hit || hit.row.rest) return 0;
        const L = getScoreLayout(w, h);
        const localX = this.mouseX - L.padX;
        const rowY = scoreRowYTop(L, this.scoreNotes, hit.globalIndex) - this.scoreScrollY;
        const localY = this.mouseY - rowY;
        return periodAtScoreRowLocal(hit.row, localX, localY, L.stripW, L.rowH);
      }
      if (this.barcodeType === "image" || this.barcodeType === "audio") return 0;
      if (this.barcodeType === "vertical") {
        const idx = hitTestVerticalBar(w, h, this.mouseX, this.mouseY);
        if (idx < 0) return 0;
        const d = this.barDensities[idx] * this.globalDensity;
        return periodPxForDraw(clamp(100 / d, BARCODE_MIN_PERIOD_PX, 100));
      }
      return 0;
    }

    /** 线扫使用振镜设置，单点由 Needle 独立处理。 */
    _scanSettings() {
      if (this.barcodeType === "score" && this.scoreLocked) {
        return {
          ...this.scoreLocked,
          scanLockMode: this.scanLockMode,
          defaultScanAxis: this.defaultScanAxis,
        };
      }
      return this;
    }

    _buildDensitySliders() {
      const wrap = document.getElementById("bass-density-sliders");
      if (!wrap) return;
      wrap.innerHTML = "";
      for (let i = 0; i < BAR_COUNT; i++) {
        const label = document.createElement("label");
        label.innerHTML =
          t("bar.strip", { n: i + 1 }) +
          ' <span id="bar-d-' +
          i +
          '">' +
          this.barDensities[i].toFixed(1) +
          '</span>×<input type="range" min="0.5" max="40" step="0.5" value="' +
          this.barDensities[i] +
          '">';
        const input = label.querySelector('input[type="range"]');
        const idx = i;
        attachRangeNumberEditor(input, {
          valId: "bar-d-" + idx,
          formatDisplay: (v) => formatRangeStep(v, 0.5),
          onChange: (v) => {
            this.barDensities[idx] = v;
          },
        });
        wrap.appendChild(label);
      }
    }

    _canvasPos(e, rect = this.canvas.getBoundingClientRect()) {
      const { w, h } = this._logicalCanvasSize();
      const sx = w / rect.width;
      const sy = (this.displayHeight || h) / rect.height;
      return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
    }

    _showSweepWidth() {
      const percent = 100*this.scanWidth / Number(document.getElementById("bass-scan-width").max);
      // One pixel is 0.25%. Keep the decimal point and percent sign stationary.
      this.sweepWidth.textContent = percent.toFixed(2).padStart(6)+"%";
    }

    _slideSweepWidth(touch, e) {
      const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
      if (!dx && !dy) return;
      // Rebase on sideways travel so its vertical drift never gets replayed
      // when the player turns the same finger up or down.
      if (Math.abs(dx) >= Math.abs(dy)) {
        touch.x = e.clientX;
        touch.y = e.clientY;
        touch.sideways = true;
        return;
      }
      if (touch.sideways && Math.abs(dy) < 3) return;
      touch.sideways = false;
      touch.x = e.clientX;
      touch.y = e.clientY;
      touch.width = clamp(touch.width - dy, 0, 400);
      const width = Math.round(touch.width);
      if (width !== this.scanWidth) setRangeControlValue("bass-scan-width",width);
    }

    _endSecondTouch() {
      const touch = this.secondTouch;
      if (!touch) return;
      this.secondTouch = null;
      this.sweepMeter.hidden = true;
      if (this.canvas.hasPointerCapture(touch.id)) this.canvas.releasePointerCapture(touch.id);
    }

    _releasePointer(immediate = false) {
      this._endSecondTouch();
      this.scoreOffsetY = 0;
      document.body.classList.remove("touch-scanning");
      const id = this.pointerId;
      this.pointerId = null;
      if (id != null && this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
      this.mouseDown = false;
      this.keyboard=false;
      this._stopScan(immediate);
    }

    _startScan(time) {
      if (!this.audioOn || !this.player.ready) return;
      if (this._scanSettings().scanWidth>0) {
        const {w,h}=this._logicalCanvasSize();
        this._scanCycle(this._scanEndpoints(w,h,.01),w,h,true);
        return;
      }
      const read = this._pointReader();
      if (!read) return;
      const sample = this.barcodeType==="audio" ? read : BarcoderOptics.spotReader(read,this.pointSpot);
      if (this.player.ctx.state === "suspended") this.player.ctx.resume();
      this.needle = new BarcoderOptics.Needle(this.player.ctx, this.player.master, sample,
        {x:this.mouseX,y:this.mouseY,time});
    }

    _stopScan(immediate) {
      this.playKey=null;
      if (this.needle) {
        this.needle.stop(immediate);
        this.needle = null;
        document.getElementById("point-speed").textContent="0 px/s";
        this.lastProfile=null;
        this._updatePitchDisplay(0);
        if (this.barcodeType === "audio") document.getElementById("track-position").textContent = "—";
      }
      this.player.stop();
    }

    _surface(w,h) {
      const score=this.barcodeType==="score";
      const key=score ? ["score",this.scoreRevision,this.scoreScrollY].join("/") :
        [this.barcodeType,this.globalDensity,...this.barDensities,this.imageScrollY,this.imageVersion].join("/");
      if(this.surface?.key===key) return this.surface;
      const canvas=document.createElement("canvas");
      const scale=score ? 3 : 2;
      canvas.width=w*scale;
      canvas.height=h*scale;
      const ctx=canvas.getContext("2d",{willReadFrequently:true});
      ctx.scale(scale,scale);
      if(score) {
        drawScoreSheet(ctx,w,h,this.scoreNotes,this.scoreScrollY,-1,-1,-1,true);
      } else {
        drawBassScene(ctx,w,h,this.barDensities,this.globalDensity,this.barcodeType,this.customImage,this.imageScrollY);
      }
      let reader;
      const sample=(x,y)=>{
        if(x<0||x>=w||y<0||y>=h)return 1;
        if(!reader) reader=BarcoderOptics.rasterReader(ctx,w,h);
        return reader(x,y);
      };
      return this.surface={canvas,key,sample};
    }

    _pointReader() {
      const { w,h }=this._logicalCanvasSize();
      if (this.barcodeType === "audio") {
        const track=this.track;
        return track.gray ? (x=>track.read(x*track.gray.length/w)) : null;
      }
      if(this.barcodeType!=="image") return this._surface(w,h).sample;
      const img=this.customImage;
      if(!img)return null;
      // Read the original raster, independent of zoom and preview resolution.
      const plan=getImageDisplayPlan(w,h,img);
      const drawW=img.width*plan.scale, left=(w-drawW)/2;
      const top=plan.scrollable?-this.imageScrollY:(h-plan.drawH)/2;
      if(!this.imageReader) {
        const surface=document.createElement("canvas");
        const scale=Math.min(1,16000/Math.max(img.width,img.height),Math.sqrt(24e6/(img.width*img.height)));
        surface.width=Math.max(1,Math.round(img.width*scale));
        surface.height=Math.max(1,Math.round(img.height*scale));
        const ctx=surface.getContext("2d",{willReadFrequently:true});
        ctx.fillStyle="#fff";
        ctx.fillRect(0,0,surface.width,surface.height);
        ctx.drawImage(img,0,0,surface.width,surface.height);
        this.imageReader=BarcoderOptics.rasterReader(ctx,drawW,plan.drawH);
      }
      const read=this.imageReader;
      return (x,y)=>x<left||x>=left+drawW||y<top||y>=top+plan.drawH||y<0||y>=h?1:read(x-left,y-top);
    }

    _bindCanvas() {
      const position = (e,rect) => {
        const p = this._canvasPos(e,rect);
        const { w, h } = this._logicalCanvasSize();
        this.mouseX = clamp(p.x, 0, w);
        this.mouseY = clamp(p.y + this.scoreOffsetY, 0, h);
        return { x: this.mouseX, y: this.mouseY, time: e.timeStamp };
      };
      const move = e => {
        if (this.secondTouch?.id === e.pointerId) {
          const touch = this.secondTouch;
          if (touch.mode === "score") touch.y = e.clientY;
          else this._slideSweepWidth(touch,e);
          return;
        }
        if (e.pointerType === "touch" && this.pointerId == null) return;
        if (this.pointerId != null && e.pointerId !== this.pointerId) return;
        if (!this.needle) { position(e); return; }
        const events = e.getCoalescedEvents?.();
        const rect=this.canvas.getBoundingClientRect();
        let last;
        for (const event of events?.length ? events : [e]) {
          const p = position(event,rect);
          const result = this.needle.move(p);
          if(result)last={p,result};
        }
        if(last){
          const {p,result}=last;
          this.motionStopped=false;
          this.lastMotion = performance.now();
          this.lastProfile = result.data;
          if (this.barcodeType === "audio") {
            const seconds = this.track.gray.length / this.track.rate;
            const speed = result.dx * seconds / (CANVAS_WIDTH * result.dt);
            document.getElementById("track-position").textContent =
              (p.x * seconds / CANVAS_WIDTH).toFixed(2) + " s   " + speed.toFixed(2) + "×";
          } else {
            const speed = Math.hypot(result.dx,result.dy)/result.dt;
            document.getElementById("point-speed").textContent=Math.round(speed)+" px/s";
          }
        }
      };
      const frame = this.canvas.closest(".frame");
      frame.addEventListener("dragover", e => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        frame.classList.add("receiving");
      });
      frame.addEventListener("dragleave", () => frame.classList.remove("receiving"));
      frame.addEventListener("drop", e => {
        frame.classList.remove("receiving");
        e.preventDefault();
        const file=e.dataTransfer.files[0];
        if(!file)return;
        if(file.type.startsWith("audio/") || this.barcodeType==="audio") {
          if(this.barcodeType!=="audio")this._setBarcodeType("audio");
          this._loadAudioForBarcode(file);
        } else if(file.type.startsWith("image/")) {
          if(this.barcodeType!=="image")this._setBarcodeType("image");
          const input=document.getElementById("bass-image-file");
          input.files=e.dataTransfer.files;
          input.dispatchEvent(new Event("change"));
        }
      });
      // A second finger can start on either side of the beam or off the canvas.
      // A score has a fixed sweep. Only its row changes under the second finger.
      document.addEventListener("pointerdown", e => {
        if (e.pointerType !== "touch" || this.pointerId == null || this.secondTouch ||
            !document.body.classList.contains("touch-scanning") ||
            e.target.closest("button,input,select,textarea,label:not(:has(input[type=range])),summary,a,dialog,[contenteditable]")) return;
        e.preventDefault();
        this.canvas.setPointerCapture(e.pointerId);
        if (this.barcodeType==="score") {
          const row = scoreRowStep(getScoreLayout(CANVAS_WIDTH,CANVAS_HEIGHT));
          const stride = clamp(row*this.canvas.getBoundingClientRect().height/this.displayHeight,32,46);
          this.secondTouch = {mode:"score",id:e.pointerId,y:e.clientY,anchor:e.clientY,stride};
          return;
        }
        this.secondTouch = {mode:"width",id:e.pointerId,x:e.clientX,y:e.clientY,width:this.scanWidth,sideways:false};
        this._showSweepWidth();
        this.sweepMeter.hidden = false;
      }, true);
      this.canvas.addEventListener("pointerdown", e => {
        if (this.pointerId != null || e.button !== 0) return;
        if ((this.barcodeType==="image" && !this.customImage) ||
            (this.barcodeType==="audio" && !this.track.gray)) {
          document.getElementById("bass-"+this.barcodeType+"-file").click();
          return;
        }
        e.preventDefault();
        this.track.stop();
        this.canvas.focus({preventScroll:true});
        this.pointerId = e.pointerId;
        this.canvas.setPointerCapture(e.pointerId);
        this.mouseDown = true;
        if (e.pointerType === "touch" && this.barcodeType !== "audio") {
          document.body.classList.add("touch-scanning");
        }

        const p = position(e);
        this.prevMouseX = p.x;
        this.prevMouseY = p.y;

        this._startScan(p.time);
      });
      this.canvas.addEventListener("pointermove", move);
      this.canvas.addEventListener("pointerup", e => {
        if (this.secondTouch?.id === e.pointerId) {
          move(e);
          if(this.secondTouch.mode==="score")this._stepScoreTouch(this.secondTouch);
          this._endSecondTouch();
          return;
        }
        if (this.pointerId !== e.pointerId) return;
        if (this.needle) move(e);
        this._releasePointer();
      });
      for (const type of ["pointercancel", "lostpointercapture"]) {
        this.canvas.addEventListener(type, e => {
          if (this.secondTouch?.id === e.pointerId) this._endSecondTouch();
          if (this.pointerId === e.pointerId) this._releasePointer(true);
        });
      }
      const silence = () => { this._releasePointer(true); this.track.stop(); };
      window.addEventListener("blur", silence);
      window.addEventListener("pagehide", silence);
      document.addEventListener("visibilitychange", () => { if (document.hidden) silence(); });
      this.canvas.addEventListener(
        "wheel",
        (e) => {
          if (this.barcodeType === "audio"||e.ctrlKey||e.metaKey) return;
          if (this.barcodeType === "score") {
            if (!scoreMaxScroll(getScoreLayout(CANVAS_WIDTH,CANVAS_HEIGHT), this.scoreNotes, CANVAS_HEIGHT)) return;
            e.preventDefault();
            this._scrollScore(e.deltaY);
            return;
          }
          if (this.barcodeType === "image" && this._imageStripMetrics().scrollable) {
            if (this.needle) return;
            e.preventDefault();
            this._scrollImage(e.deltaY);
            return;
          }
          if(Math.abs(e.deltaX)>=Math.abs(e.deltaY))return;
          e.preventDefault();
          setRangeControlValue("bass-scan-width",this.scanWidth+(e.deltaY>0?-10:10));
        },
        { passive: false }
      );
      window.addEventListener("keydown", (e) => {
        if(e.ctrlKey||e.metaKey||e.altKey||document.getElementById("manual").open||this._keydownTargetsFormField())return;
        if (this.barcodeType === "score" && (e.key === "x" || e.key === "X")) {
          if (this._keydownTargetsFormField()) return;
          e.preventDefault();
          this._toggleScoreRowPin();
          return;
        }
        if (this.barcodeType === "score" && (e.key === "Delete" || e.key === "Backspace")) {
          if (this._keydownTargetsFormField()) return;
          const idx =
            this.scorePinIndex >= 0 ? this.scorePinIndex : (this._scoreRowUnderMouse() || {}).globalIndex;
          if (idx != null && idx >= 0) {
            e.preventDefault();
            this._deleteScoreRowAt(idx);
          }
          return;
        }
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        if (this.barcodeType === "score") {
          e.preventDefault();
          this._scrollScore(e.key === "ArrowDown" ? 1 : -1);
          return;
        }
        if (this.barcodeType !== "image" || !this._imageStripMetrics().scrollable) return;
        e.preventDefault();
        this._scrollImageKeys(e.key === "ArrowDown" ? 1 : -1);
      });
    }

    _scanEndpoints(w, h, dt) {
      const mx=clamp(this.mouseX,0,w), my=clamp(this.mouseY,0,h);
      const cfg=this._scanSettings();
      const follow=cfg.scanLockMode==="follow";
      const a=1-Math.exp(-dt/.046);
      this.smoothVX+=( (mx-this.prevMouseX)/dt-this.smoothVX)*a;
      this.smoothVY+=( (my-this.prevMouseY)/dt-this.smoothVY)*a;
      let angle=cfg.scanLockMode==="vertical"?Math.PI/2:0;
      if (follow) {
        const moving=Math.hypot(this.smoothVX,this.smoothVY)>18;
        angle=moving?Math.atan2(this.smoothVX,-this.smoothVY):
          (cfg.defaultScanAxis==="vertical"?Math.PI/2:0);
        if(Math.cos(angle)<0) angle+=Math.PI;
      }
      if (cfg.scanLockMode==="angle") angle=this.angle*Math.PI/180;
      return BarcoderScanner.endpoints(mx,my,angle,cfg.scanWidth);
    }

    _scanCycle(beam,w,h,active) {
      const cfg=this._scanSettings();
      const {p1,p2}=beam;
      if(!cfg.scanWidth || !cfg.mirrorFreq || this.barcodeType==="audio")return;
      if ((this.barcodeType==="score" && this.scoreNotes.length===0) ||
          (this.barcodeType==="image" && !this.customImage)) {
        this.cycleKey="";
        this.playKey=null;
        this.lastProfile=null;
        this.player.stop();
        this._updatePitchDisplay(0);
        return;
      }
      const surface=this._surface(w,h);
      const key=[surface.key,p1.x.toFixed(2),p1.y.toFixed(2),p2.x.toFixed(2),p2.y.toFixed(2),
        cfg.mirrorFreq,cfg.laserWidth,cfg.lerpRatio,cfg.mirrorSwing,cfg.barcodeWindow,cfg.autoVolume,
        cfg.turn,this.player.ctx?.sampleRate].join(":");
      if(this.cycleKey!==key) {
        this.cycleKey=key;
        const reader=this._pointReader();
        this.cycle=BarcoderScanner.scan(reader,beam,cfg,this.player.ctx?.sampleRate||48000);
        this.lastProfile=this.cycle?.profile||null;
        const period=this._localPeriodAtMouse(w,h);
        const projected=Math.abs(p2.x-p1.x);
        const regular=this.barcodeType==="vertical"||this.barcodeType==="score";
        let hz=this.cycle?.hz||0;
        if(regular && period && this.cycle)
          hz=barcoderPitchHz(cfg.mirrorFreq,projected,period);
        this._updatePitchDisplay(hz);
      }
      if(active && this.playKey!==key) {
        this.playKey=key;
        this.player.play(this.cycle);
      }
    }

    start() {
      if(this.running)return;
      this.running=true;
      this.lastTs=performance.now();
      this._loop();
    }

    _scope() {
      const canvas=document.getElementById("scope");
      if (!canvas.clientWidth) return;
      const ctx=canvas.getContext("2d");
      const {width:w,height:h}=canvas;
      let values=this.lastProfile;
      if(this.barcodeType==="audio" && this.track.gray) {
        const track=this.track;
        const first=clamp(Math.round(this.mouseX/CANVAS_WIDTH*track.gray.length)-128,0,Math.max(0,track.gray.length-256));
        values=Float32Array.from({length:Math.min(256,track.gray.length)},(_,i)=>track.read(first+i));
        const mean=values.reduce((s,x)=>s+x,0)/values.length;
        for(let i=0;i<values.length;i++)values[i]-=mean;
      }
      if(this.player.ready && (this.mouseDown||this.track.source)) {
        if(!this.signal)this.signal=new Float32Array(this.player.meter.fftSize);
        this.player.meter.getFloatTimeDomainData(this.signal);
        values=this.signal;
      }
      ctx.clearRect(0,0,w,h);
      ctx.strokeStyle="#141414";
      ctx.lineWidth=Math.max(2,w/canvas.clientWidth);
      ctx.beginPath();
      const n=values?.length||0;
      for(let i=0;i<w;i++){
        const sample=n?values[Math.floor(i*n/w)]:0;
        ctx.lineTo(i,h/2-clamp(sample,-1,1)*h*.43);
      }
      ctx.stroke();
    }

    _drawBeam(beam,w,h) {
      const ctx=this.ctx;
      const {p1,p2,mx,my}=beam;
      const isTrack=this.barcodeType==="audio";
      if(isTrack&&!this.track.gray)return;
      if(this.barcodeType==="score"&&!this.scoreNotes.length)return;
      if(this.barcodeType==="image"&&!this.customImage)return;
      ctx.save();
      const ratio=this.canvas._displayRatio || 1;
      ctx.scale(1,1/ratio);
      ctx.strokeStyle="#ff2319";
      ctx.lineWidth=this.mouseDown?3.5:2.6;
      ctx.shadowColor="#ff140e";
      ctx.shadowBlur=this.mouseDown?15:7;
      ctx.beginPath();
      if (isTrack || p1.x!==p2.x || p1.y!==p2.y) {
        ctx.moveTo(isTrack?mx:p1.x,isTrack?0:p1.y*ratio);
        ctx.lineTo(isTrack?mx:p2.x,(isTrack?h:p2.y)*ratio);
        ctx.stroke();
      } else {
        ctx.fillStyle="#ff2518";
        ctx.arc(mx,my*ratio,this.mouseDown?7:5,0,Math.PI*2);
        ctx.fill();
        ctx.shadowBlur=0;
        ctx.fillStyle="white";
        ctx.beginPath();
        ctx.arc(mx,my*ratio,2,0,Math.PI*2);
        ctx.fill();
      }
      ctx.restore();
    }

    _loop() {
      if(!this.running)return;
      if(this.workshop?.active) {
        requestAnimationFrame(()=>this._loop());
        return;
      }
      try {
        const now=performance.now(), dt=clamp((now-this.lastTs)/1000,.001,.1);
        this.lastTs=now;
        const {w,h}=this._logicalCanvasSize();
        if(this.secondTouch?.mode==="score")this._stepScoreTouch(this.secondTouch);
        const beam=this._scanEndpoints(w,h,dt);
        const cfg=this._scanSettings();
        const score=this.barcodeType==="score";
        const audio=this.barcodeType==="audio";
        const active=this.mouseDown && this.audioOn && this.player.ready;
        const idle=this.needle && now-this.lastMotion>110;
        const visualKey=[this.canvas.width,this.canvas.height,this.canvas._barcoderScale,this.barcodeType,
          this.imageVersion,this.imageScrollY,this.scoreScrollY,this.scoreRevision,this.scorePinIndex,
          this.scorePinVoiceIndex,this.globalDensity,...this.barDensities,this.track.serial,this.track.revision,
          this.mouseX,this.mouseY,beam.p1.x.toFixed(2),beam.p1.y.toFixed(2),cfg.scanWidth,cfg.mirrorFreq,
          cfg.laserWidth,cfg.lerpRatio,cfg.mirrorSwing,cfg.barcodeWindow,cfg.autoVolume,cfg.turn,
          this.player.ready,this.mouseDown,!!this.track.source,BarcoderI18n.locale].join(":");
        if (visualKey!==this.visualKey || this.track.source) {
          this.visualKey=visualKey;
          this._syncCanvasResolution();
          const ctx=this.ctx;
          if(score) {
            const hit=hitTestScoreRow(beam.mx,beam.my,w,h,this.scoreNotes,this.scoreScrollY);
            if (this.scorePinIndex>=this.scoreNotes.length) this._clearScoreRowPin();
            if(this.scorePinIndex>=0) {
              this.scoreEditIndex=this.scorePinIndex;
              this.scoreEditVoiceIndex=this.scorePinVoiceIndex;
            } else if(hit && !this.mouseDown &&
              (hit.globalIndex!==this.scoreEditIndex || hit.voiceIndex!==this.scoreEditVoiceIndex)) {
              this.scoreEditIndex=hit.globalIndex;
              this.scoreEditVoiceIndex=hit.voiceIndex;
              this._syncScoreEditUi(hit);
            }
            this.scoreScrollY=drawScoreSheet(ctx,w,h,this.scoreNotes,this.scoreScrollY,
              hit?hit.globalIndex:-1,this.scorePinIndex,this.scorePinVoiceIndex);
          } else if(audio) {
            ctx.fillStyle="#fff";
            ctx.fillRect(0,0,w,h);
            const x=this.track.draw(ctx,w,h);
            if(x!=null)beam.mx=x;
            this.track.inspect(beam.mx/w);
          } else {
            ctx.imageSmoothingEnabled=true;
            ctx.imageSmoothingQuality="high";
            ctx.drawImage(this._surface(w,h).canvas,0,0,w,h);
            if(this.barcodeType==="image"&&!this.customImage) {
              ctx.fillStyle="#636363";
              ctx.textAlign="center";
              ctx.font="20px sans-serif";
              ctx.fillText(t("bar.pickImage"),w/2,h/2,w*.9);
              ctx.textAlign="left";
            }
          }
          this._scanCycle(beam,w,h,active);
          if(score && !active && cfg.scanLockMode==="horizontal")this._updatePitchDisplay(this._scoreHoverPitch(w,h));
          this._drawBeam(beam,w,h);
          document.getElementById("scan-position").textContent=
            "X "+String(Math.round(beam.mx)).padStart(3,"0")+"   Y "+String(Math.round(beam.my)).padStart(3,"0");
          this._scope();
        } else if(active && now-(this.lastScope||0)>30) {
          this.lastScope=now;
          this._scope();
        }
        if(idle && !this.motionStopped) {
          this.motionStopped=true;
          document.getElementById("point-speed").textContent="0 px/s";
          this._updatePitchDisplay(0);
          if(audio)document.getElementById("track-position").textContent="0×";
        }
        this.prevMouseX=this.mouseX;
        this.prevMouseY=this.mouseY;
      } catch(err) {
        this.player.stop();
        console.error("Barcoder loop error:",err);
      }
      requestAnimationFrame(()=>this._loop());
    }
  }

  let sharedCtx = null;
  let bassMode = null;
  const barcoderPlayer = new BarcoderScanner.Player();

  function startEngines(ctx) {
    sharedCtx = ctx;
    barcoderPlayer.init(ctx);
    bassMode._applyAudioGate();
    bassMode.start();
  }

  function mountUnlock() {
    const btn=document.getElementById("audio-unlock-btn");
    const status=document.getElementById("audio-unlock-status");
    let pending;
    async function doUnlock() {
      if(pending)return pending;
      try {
        if(!sharedCtx || sharedCtx.state==="closed"){
          const Ctx=window.AudioContext||window.webkitAudioContext;
          startEngines(new Ctx({latencyHint:"interactive"}));
        }
        pending=sharedCtx.state==="running"?Promise.resolve(sharedCtx):sharedCtx.resume().then(()=>sharedCtx);
        await pending;
        status.textContent="";
        document.getElementById("audio-unlock-overlay").hidden=true;
        document.getElementById("master-toggle").hidden=false;
        bassMode._soundLabel();
        return sharedCtx;
      } catch(e) {
        status.textContent=t("unlock.fail",{msg:e.message});
        throw e;
      } finally {
        pending=null;
      }
    }
    window.__barcoderUnlock=doUnlock;
    const ensure=()=>doUnlock().catch(()=>{});
    // Some touch browsers only grant activation at the end of a gesture.
    // An earlier resume() may still be pending after a direct deep link.
    document.addEventListener("touchend",()=>{
      if(bassMode.audioOn&&pending&&sharedCtx?.state==="suspended"){
        sharedCtx.resume().catch(()=>{});
      }
    },{passive:true});
    // Give the audio device the duration of the tap to start. Keep the click
    // fallback for browsers that grant activation only on release.
    const prepareAudio=e=>{
      if(!bassMode.audioOn||sharedCtx?.state==="running")return;
      if(!touchInput.matches)return;
      const mode=e.target.closest(".play-mode-option")?.querySelector("input")?.value;
      if((mode&&mode!=="sheet")||e.target.closest("#p-presets,#p-pads,#p-focus,#p-play,#p-reverse,#p-scratch,#p-pick,#track-to-disc,[data-example]"))ensure();
    };
    document.addEventListener("pointerdown",prepareAudio,{capture:true,passive:true});
    document.addEventListener("click",prepareAudio,true);
    btn.addEventListener("click",ensure);
    bassMode.canvas.addEventListener("pointerdown",ensure,true);
    for(const id of ["track-play","track-reverse"]) document.getElementById(id).addEventListener("click",ensure,true);
  }

  function refreshPitchSelects() {
    const ids = ["score-pitch", "score-edit-pitch", "score-chord-pitch"];
    ids.forEach((id) => {
      const sel = document.getElementById(id);
      if (!sel) return;
      const prev = sel.value;
      const includeRest = id === "score-pitch";
      populateScorePitchSelect(sel, includeRest);
      if (prev) sel.value = prev;
    });
  }

  function onLocaleChange() {
    if (!bassMode) return;
    bassMode.workshop?.translate();
    const canvas = bassMode.canvas;
    if (canvas) canvas.setAttribute("aria-label", t("canvas.stage"));
    refreshPitchSelects();
    bassMode._buildDensitySliders();
    bassMode._updateStageLabel();
    bassMode.track.summary();
    if (bassMode.imageName) document.getElementById("bass-image-name").textContent=t("bar.loaded",{name:bassMode.imageName});
    bassMode._syncPointButton();
    bassMode._heading();
    bassMode._updateScoreSummary();
    bassMode._updateMidiStatus();
    bassMode._scoreEditTextKey="";
    bassMode._syncScoreEditUi();
    const mirrorVal = document.getElementById("bass-mirror-val");
    if (mirrorVal && bassMode.mirrorFreq <= 0) mirrorVal.textContent = t("scan.manual");
  }

  // Some browsers swallow the first click after a swipe or two-finger gesture.
  // Confirm a tap on release, never on a drag, then suppress the duplicate click.
  function bindPerformanceTap(button) {
    let tap;
    button.addEventListener("touchstart",e=>{
      tap=e.targetTouches.length===1?e.targetTouches[0]:null;
    },{passive:true});
    button.addEventListener("touchcancel",()=>{tap=null;},{passive:true});
    button.addEventListener("touchend",e=>{
      const p=e.changedTouches[0],start=tap;
      tap=null;
      if(!start||!e.cancelable||p.identifier!==start.identifier)return;
      if(Math.hypot(p.clientX-start.clientX,p.clientY-start.clientY)>12)return;
      if(!button.contains(document.elementFromPoint(p.clientX,p.clientY)))return;
      e.preventDefault();
      button.click();
    },{passive:false});
  }

  function init() {
    if (typeof BarcoderI18n !== "undefined") {
      BarcoderI18n.onChange = onLocaleChange;
      BarcoderI18n.init();
    }
    const bassCanvas = document.getElementById("bass-canvas");
    if (!bassCanvas) {
      console.error("Barcoder: canvas not found");
      return;
    }
    bassCanvas.setAttribute("aria-label",t("canvas.stage"));
    bassMode = new StripedBassMode(bassCanvas, barcoderPlayer);
    mountUnlock();
    bassMode.workshop = new BarcoderWorkshop(bassMode, {
      score:()=>bassMode.scoreNotes.length ? scoreCanvas(bassMode.scoreNotes, {
        withLabels:document.querySelector('[name=score-export-labels]:checked').value==="with"
      }) : null,
      pattern:(name)=>{
        const c=document.createElement("canvas");
        c.width=2700; c.height=1830;
        const ctx=c.getContext("2d");
        ctx.scale(3,3);
        drawBassScene(ctx,900,610,bassMode.barDensities,bassMode.globalDensity,name,null,0);
        return c;
      }
    });
    document.querySelectorAll("#focus-view,.scan-switch button,.score-top button,#score-add-note,#score-bulk-generate,#p-presets button,.p-performance button:not([data-lane])")
      .forEach(bindPerformanceTap);
    bassMode.start();
    const openLinkedExample = () => {
      const name=location.hash.slice(1);
      if(name==="disc"||name==="sheet")bassMode._setBarcodeType(name);
      else bassMode._openExample(name);
    };
    window.addEventListener("hashchange",openLinkedExample);
    openLinkedExample();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
