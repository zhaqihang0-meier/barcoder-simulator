const test = require("node:test");
const assert = require("node:assert/strict");
const {encode,mapGray,lineReader,trace,rasterReader,spotReader,png,Needle} = require("../js/optics.js");
const {inflateSync} = require("node:zlib");

test("Live scratch preserves every sample and one continuous source when the device clock stalls",()=>{
  const node=()=>({connect:next=>next,disconnect(){}});
  let sources=0,stops=0;
  const segments=[];
  const ctx={
    sampleRate:48000,currentTime:0,
    createGain:()=>({...node(),gain:{setTargetAtTime(){}}}),
    createBiquadFilter:()=>({...node(),frequency:{},Q:{}}),
    createConstantSource(){
      sources++;
      return {...node(),start(){},stop(){stops++;},offset:{
        setValueCurveAtTime(pcm,at,duration){segments.push({pcm,at,duration});}
      }};
    }
  };
  let point={x:0,y:0,time:0};
  const read=x=>Math.sin(2*x);
  const needle=new Needle(ctx,{},read,point,{lookahead:.018});
  let expectedStart=.018;
  for(const [x,ms] of [[1,16],[2,16],[3,16],[4,58],[5,16],[4,20],[3,10]]){
    const next={x,y:0,time:point.time+ms};
    needle.move(next);
    const {pcm,at,duration}=segments.at(-1);
    assert.ok(Math.abs(at-expectedStart)<1e-6);
    assert.equal(duration,ms/1000);
    assert.deepEqual(pcm,trace(read,point,next,ms*48));
    expectedStart+=duration;
    point=next;
  }
  assert.equal(sources,1);
  assert.equal(stops,0);
  needle.stop();
  assert.equal(stops,1);
});

test("min-max preserves asymmetric peaks and ignores a constant offset",()=>{
  const audio = Float32Array.of(-1,0,0,3);
  const base = mapGray({audio});
  assert.deepEqual([...base.gray],[0,64,64,255]);
  assert.equal(base.clipped,0);
  assert.deepEqual(mapGray({audio:audio.map(v=>v+70)}).gray,base.gray);
  assert.ok(encode(new Float32Array(4800).fill(.24),48000,11025).every(v=>v===128));
});

test("manual tweaks start from the same source, clamp and invert without wrapping",()=>{
  const image=Uint8Array.of(0,64,128,192,255);
  const source={image};
  const mode="original";
  assert.deepEqual(mapGray(source,{mode}).gray,image);
  const test = mapGray(source,{mode,center:127.8,contrast:200,invert:true});
  // The second value is 0.2 before rounding, inside the range.
  assert.equal(test.clipped,3);
  assert.deepEqual([...test.gray],[255,255,127,0,0]);
  assert.equal(mapGray(source,{mode,gamma:2}).gray[2],64);
  assert.deepEqual([...mapGray(source,{mode}).gray],[0,64,128,192,255]);
});

test("reference estimates and silence are stable",()=>{
  const mode="reference";
  const audio=Float32Array.from({length:1000},(_,i)=>Math.sin(2*Math.PI*i/100));
  const result=mapGray({audio},{mode});
  assert.ok(Math.abs(result.mean-77)<0.1 && Math.abs(result.sd-38.4)<.15);
  assert.ok(encode(new Float32Array(100),44100,11025,{mode,center:61}).every(v=>v===61));
});

test("signed voice waveform survives resampling and PNG round trip",async()=>{
  const tone = t=>Math.sin(2*Math.PI*960*t) + 0.42*Math.sin(2*Math.PI*2570*t);
  const input=Float32Array.from({length:48000},(_,i)=>tone(i/48000));
  const gray=encode(input,48000,11025);
  assert.equal(gray.length,11025);
  const bin=Buffer.from(await (await png(gray,11025,800)).arrayBuffer());
  const idat=bin.indexOf("IDAT");
  const raw=inflateSync(bin.subarray(idat+4,idat+4+bin.readUInt32BE(idat-4)));
  assert.deepEqual(raw.subarray(1,11026),Buffer.from(gray));
  const read=lineReader(raw.subarray(1,11026));
  let aa=0,ab=0,bb=0;
  for(let i=240;i<input.length-240;i++){
    const v=read(i*11025/48000);
    aa+=input[i]**2;
    bb+=v*v;
    ab+=v*input[i];
  }
  assert.ok(ab/Math.sqrt(aa*bb)>.995);
});

test("silence stays at middle gray and DC yields no transitions",()=>{
  const gray=encode(new Float32Array(44100),44100,8000);
  assert.ok(gray.every(x=>x===128));
  for(const level of [0,128,255]){
    const read=lineReader(gray.fill(level),3.6);
    const data=trace(read,{x:15,y:0},{x:7999,y:0},1000);
    assert.ok(data.every(x=>x===data[0]));
  }
});

test("out-of-band tone is filtered before decimation",()=>{
  const input=Float32Array.from({length:48000},(_,i)=>
    0.6*Math.sin(2*Math.PI*640*i/48000)+0.4*Math.sin(2*Math.PI*6300*i/48000));
  const gray=encode(input,48000,8000);
  function amplitude(f){
    let x=0,y=0;
    for(let i=400;i<7600;i++) {
      x+=(gray[i]-128)*Math.cos(2*Math.PI*f*i/8000);
      y+=(gray[i]-128)*Math.sin(2*Math.PI*f*i/8000);
    }
    return Math.hypot(x,y);
  }
  assert.ok(amplitude(1700)<amplitude(640)*.005);
});

test("sample order reverses, speed scales and a wide spot smooths detail",()=>{
  const track=Uint8Array.of(0,100,200,13,48,255,89,50,30);
  const a={x:0,y:0}, b={x:8,y:0};
  const read=lineReader(track);
  const forward=trace(read,a,b,1000);
  assert.ok(trace(read,b,a,1000).every((v,i)=>Math.abs(v-forward[1000-i])<1e-7));
  assert.deepEqual(trace(read,a,b,500),forward.filter((_,i)=>i%2===0));
  assert.ok(lineReader(track,3)(5)<read(5));
});

test("2D raster interpolates across edges in both axes",()=>{
  const data=Uint8Array.of(0,0,0,255,255,255,255,255,255,255,255,255,0,0,0,255);
  const read=rasterReader({canvas:{width:2,height:2},getImageData:()=>({data})},2,2);
  assert.equal(read(.5,.5),-1);
  assert.equal(read(1.5,.5),1);
  assert.equal(read(1,1),0);
  assert.equal(read(1.5,1.5),-1);
});

test("a finite point reads both axes and preserves uniform reflectance",()=>{
  const field=(x,y)=>Math.cos(Math.PI*x)*Math.cos(Math.PI*y);
  assert.equal(spotReader(field,0),field);
  assert.ok(Math.abs(spotReader(()=>-.4,5)(1,2)+.4)<1e-6);
  assert.ok(Math.abs(spotReader(field,5)(0,0))<.1);
  assert.ok(Math.abs(spotReader(x=>x,3)(0,2))<1e-6);
  assert.ok(Math.abs(spotReader((_,y)=>y,3)(0,2)-2)<1e-6);
});
