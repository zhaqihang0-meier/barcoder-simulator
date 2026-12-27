const test = require('node:test');
const assert = require('node:assert/strict');
const {scan, endpoints, position} = require('../js/scanner.js');

const line = endpoints(200, 50, 0, 200);
const cfg = {
  scanWidth:200, mirrorFreq:22, mirrorSwing:true, laserWidth:2,
  lerpRatio:.5, barcodeWindow:true, autoVolume:true, turn:0
};
const grating = x => Math.cos(Math.PI * x / 5);
const rms = a => Math.sqrt(a.reduce((sum,x)=>sum+x*x,0) / a.length);

test('a horizontal 10 px grating produces 440 Hz, independent of output device rate',()=>{
  for (const sr of [44100,48000,96000]) {
    const {pcm,rate,hz} = scan(grating,line,cfg,sr);
    assert.equal(hz,440);
    const half = Math.round(sr/22);
    assert.equal(pcm.length,half*2);
    assert.ok(Math.abs(sr*rate/half - 22) < 1e-8);
    assert.ok(pcm.every((v,i)=>Math.abs(v)<=.501 && v===pcm[pcm.length-i-1]));
    assert.ok(rms(pcm)>.2);
    // Verify the output itself against the first two harmonic candidates.
    const energy = f => Math.abs(pcm.reduce((s,v,i)=>s+v*Math.cos(2*Math.PI*i*f/(rate*sr)),0));
    assert.ok(energy(440)>10*energy(220));
  }
});
test('angle projects velocity onto the stripes, and white margins never shorten a pass',()=>{
  const slanted = endpoints(2,25,Math.PI/3,200);
  assert.ok(Math.abs(slanted.p1.x+48)<1e-8);
  assert.ok(Math.abs(slanted.p2.x-52)<1e-8);
  assert.ok(Math.abs(Math.hypot(slanted.p2.x-slanted.p1.x,slanted.p2.y-slanted.p1.y)-200)<1e-8);
  assert.equal(scan(grating,slanted,cfg,48000).hz,220);
  assert.equal(scan(grating,endpoints(200,50,Math.PI/2,200),cfg,48000),null);
  const edge = scan(x=>x<0?1:grating(x),endpoints(0,50,0,200),cfg,48000);
  assert.ok(Math.abs(edge.hz-220)<=11);
  assert.equal(edge.pcm.length,scan(grating,line,cfg,48000).pcm.length);
});
test('solid fields, no contrast, zero frequency and point mode stay silent',()=>{
  for (const v of [-1,0,.9,1]) assert.equal(scan(()=>v,line,cfg,48000),null);
  assert.equal(scan(x=>grating(x)*.0001,line,cfg,48000),null);
  assert.equal(scan(grating,line,{...cfg,scanWidth:0},48000),null);
  assert.equal(scan(grating,line,{...cfg,mirrorFreq:0},48000),null);
});
test('optical blur attenuates fine features and sine easing slows the ends only',()=>{
  const raw = scan(grating,line,{...cfg,autoVolume:false,laserWidth:0},48000);
  const blurred = scan(grating,line,{...cfg,autoVolume:false,laserWidth:12},48000);
  assert.ok(rms(blurred.pcm)<rms(raw.pcm)*.5);
  assert.equal(position(.25,0),.25);
  assert.ok(position(.25,1)<.25 && position(.75,1)>.75);
  const single=scan(grating,line,{...cfg,mirrorSwing:false,turn:1},48000);
  assert.equal(single.pcm.length,raw.pcm.length/2);
  assert.notDeepEqual(single.pcm,raw.pcm.subarray(0,single.pcm.length));
});
