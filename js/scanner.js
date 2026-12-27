/* Spatial scans in logical coordinates. One Hz here means one traverse per
   second, matching the project's printed-score calibration. */
(function (root) {
  "use strict";
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function endpoints(x, y, angle, width) {
    const dx = Math.cos(angle) * width / 2, dy = Math.sin(angle) * width / 2;
    // The beam continues into the white margin beyond the image. Clamping
    // endpoints here would change its velocity and angle near the edge.
    return {mx:x, my:y, p1:{x:x-dx,y:y-dy}, p2:{x:x+dx,y:y+dy}};
  }

  function position(u, swing) {
    return u + swing * ((1 - Math.cos(Math.PI*u))/2 - u);
  }

  // Approximate a finite spot with a symmetric spatial low-pass. No phase
  // shift and no hard nulls at integer stripe widths.
  function soften(samples, radius) {
    if (radius <= 0) return;
    const k = 1 - Math.exp(-1 / radius);
    for (let i = 1; i < samples.length; i++) samples[i] = samples[i-1] + k*(samples[i]-samples[i-1]);
    for (let i = samples.length-2; i >= 0; i--) samples[i] = samples[i+1] + k*(samples[i]-samples[i+1]);
  }

  function scan(read, beam, settings, sampleRate) {
    const { p1, p2 } = beam;
    const {scanWidth, mirrorFreq, mirrorSwing, laserWidth, lerpRatio, barcodeWindow, autoVolume} = settings;
    if (!(mirrorFreq > 0 && scanWidth > 0) || !read) return null;
    const dx=p2.x-p1.x, dy=p2.y-p1.y;
    const n = Math.max(32, Math.ceil(scanWidth*4));
    const raw = new Float32Array(n+1);
    let lo=Infinity, hi=-Infinity;
    for(let i=0;i<=n;i++) {
      const v = read(p1.x+dx*(i/n),p1.y+dy*(i/n));
      raw[i]=v;
      lo=Math.min(lo,v);
      hi=Math.max(hi,v);
    }
    if(hi-lo < 1/255) return null;
    const turn = clamp(settings.turn || 0,0,1);
    const frames = Math.max(2,Math.round(sampleRate/mirrorFreq));
    // As beam speed increases, spread samples over a larger spatial interval.
    const spacing = n/frames * (1+0.571*turn);
    soften(raw, Math.hypot(laserWidth*n/scanWidth/5, spacing*0.45));
    soften(raw, (1-lerpRatio)*n/scanWidth*0.35);
    const profile = new Float32Array(Math.min(n,frames));
    let mean=0;
    for(let i=0;i<profile.length;i++){
      const t=position((i+.5)/profile.length,turn)*n, j=Math.min(n-1,Math.floor(t));
      profile[i]=raw[j]+(raw[j+1]-raw[j])*(t-j);
      mean+=profile[i];
    }
    mean/=profile.length;
    let peak=0, crossings=0, last=0;
    for(let i=0;i<profile.length;i++){
      const v=profile[i]-mean;
      profile[i]=v;
      peak=Math.max(peak,Math.abs(v));
      if(Math.abs(v)>.005) {
        if(last*v<0) crossings++;
        last=v;
      }
    }
    if(peak<.004) return null;
    // A limited automatic gain keeps contrast audible. Never rescale a tiny
    // difference to a full volume pulse.
    const gain = autoVolume ? Math.min(1.6,.5/peak) : .38;
    const pcm = new Float32Array(frames*(mirrorSwing?2:1));
    for(let i=0;i<frames;i++){
      const u=(i+.5)/frames, x=clamp(u*profile.length-.5,0,profile.length-1);
      const j=Math.floor(x);
      const value=profile[j]+(profile[Math.min(j+1,profile.length-1)]-profile[j])*(x-j);
      const edge = Math.min(1,Math.min(u,1-u)*16);
      const windowGain = barcodeWindow ? .5-.5*Math.cos(edge*Math.PI) : 1;
      pcm[i]=value*gain*windowGain;
      if(mirrorSwing) pcm[pcm.length-1-i]=pcm[i];
    }
    return { pcm, profile, rate: frames*mirrorFreq/sampleRate, hz: crossings*mirrorFreq/2 };
  }

  // Loop both passes on the audio clock. Only replace the cycle if the
  // optical input changes. Keep mirror phase through the short crossfade.
  class Player {
    constructor() {
      this.enabled = false;
      this.ready = false;
      this.volume = .68;
      this.active = null;
    }
    init(ctx) {
      if (this.ready) return;
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0;
      this.meter = ctx.createAnalyser();
      this.meter.fftSize = 2048;
      this.master.connect(this.meter).connect(ctx.destination);
      this.ready = true;
    }
    setEnabled(on) {
      this.enabled = on;
      if (!on) this.stop();
      this.setVolume(this.volume);
    }
    setVolume(v) {
      this.volume = clamp(v,0,1);
      if(this.ready) this.master.gain.setTargetAtTime(this.enabled ? this.volume : 0,this.ctx.currentTime,.009);
    }
    stop() {
      if(!this.active) return;
      const {src,amp} = this.active;
      const t=this.ctx.currentTime;
      amp.gain.setTargetAtTime(0,t,.0018);
      src.stop(t+.013);
      this.active=null;
    }
    play(cycle) {
      if(!this.ready || !this.enabled || !cycle) { this.stop(); return; }
      const {pcm, rate}=cycle, ctx=this.ctx, t=ctx.currentTime;
      // A parallel drag across uniform stripes often produces identical PCM.
      // Keep the live source (and its phase) untouched in that case.
      const previous = this.active?.cycle;
      if (previous && rate===previous.rate && pcm.length===previous.pcm.length &&
          pcm.every((v,i)=>v===previous.pcm[i])) return;
      const next=ctx.createBufferSource(), amp=ctx.createGain();
      const buffer=ctx.createBuffer(1,pcm.length,ctx.sampleRate);
      buffer.copyToChannel(pcm,0);
      next.buffer=buffer;
      next.loop=true;
      next.playbackRate.value=rate;
      const old=this.active;
      const phase=old ? (old.phase+(t-old.at)*old.hz)%1 : 0;
      this.stop();
      next.connect(amp).connect(this.master);
      next.onended=()=>{next.disconnect();amp.disconnect();};
      amp.gain.value=0;
      amp.gain.setTargetAtTime(1,t,.0018);
      next.start(t,phase*buffer.duration);
      this.active={src:next,amp,at:t,phase,hz:rate/buffer.duration,cycle};
    }
  }
  const api={scan, endpoints, position, Player};
  if(typeof module !== "undefined") module.exports=api;
  else root.BarcoderScanner=api;
})(globalThis);
