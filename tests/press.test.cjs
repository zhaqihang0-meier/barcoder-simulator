const test=require("node:test");
const assert=require("node:assert/strict");
const G=require("../js/press-core.js");
const {resample,trace}=require("../js/optics.js");

test("Free spin loses speed without reversing, carries a fast throw farther and always stops",()=>{
  const slow=G.freeSpin(.95,2,60,40),fast=G.freeSpin(.95,2,180,40);
  const reverse=G.freeSpin(.95,2,-180,40);
  assert.ok(slow.end<fast.end && slow.angle(100)<fast.angle(100));
  assert.equal(reverse.end,fast.end);
  assert.equal(reverse.angle(1),.95);
  assert.equal(reverse.speed(2),-180);
  for(let t=2.01;t<fast.end;t+=.01){
    assert.ok(fast.speed(t)>0&&fast.speed(t)<fast.speed(t-.01));
    assert.equal(fast.speed(t),-reverse.speed(t));
    assert.ok(Math.abs(fast.angle(t)+reverse.angle(t)-1.9)<1e-10);
    const rpm=(fast.angle(t+1e-6)-fast.angle(t-1e-6))*30e6;
    assert.ok(Math.abs(rpm-fast.speed(t))<.001);
  }
  assert.equal(reverse.speed(reverse.end),0);
  assert.equal(fast.angle(fast.end),fast.angle(100));
  assert.ok(fast.angle(100)>2 && reverse.angle(100)<0);
});

test("Live damping changes preserve the groove and speed, with zero drag setting still settling",()=>{
  const light=G.freeSpin(.1,0,-120,0);
  assert.ok(Number.isFinite(light.end));
  const angle=light.angle(.25),rpm=light.speed(.25);
  const heavy=G.freeSpin(angle,.25,rpm,80);
  assert.equal(heavy.angle(.25),angle);
  assert.equal(heavy.speed(.25),rpm);
  assert.ok(heavy.end<light.end&&heavy.angle(100)>light.angle(100));
  assert.equal(G.freeSpin(0,0,200,100),null);
  assert.equal(G.freeSpin(0,0,0,20),null);
});

test("Platter speed and the derivative of disc position agree through braking and reverse release",()=>{
  const brake=G.spinRamp(.83,4,300,0,300,240,.35);
  assert.equal(brake.angle(3),.83);
  assert.equal(brake.speed(3),300);
  assert.equal(brake.speed(5),0);
  assert.equal(brake.angle(5),brake.angle(6));
  assert.ok(brake.angle(5)>1,"the unwrapped angle continues across noon");
  assert.equal(brake.end,4.24);
  const reverse=G.spinRamp(-2,3,-180,300,300,360);
  assert.ok(reverse.angle(3.025)<-2);
  assert.equal(reverse.speed(4),300);
  assert.ok(Math.abs(reverse.angle(5)-reverse.angle(4)-5)<1e-10);
  for(const m of [brake,reverse,G.spinRamp(.2,0,-500,-300,300,360)]) {
    const direction=Math.sign(m.speed(m.end+1)-m.speed(m.start));
    for(let t=m.start+.001;t<m.end;t+=.001) {
      const speed=(m.angle(t+1e-6)-m.angle(t-1e-6))*30e6;
      assert.ok(Math.abs(speed-m.speed(t))<.001);
      assert.ok((m.speed(t)-m.speed(t-.001))*direction>=0);
    }
  }
});

test("A touch near the edge brakes faster and a re-grip starts at the actual speed",()=>{
  const inner=G.spinRamp(.3,0,300,0,300,240,.2);
  const outer=G.spinRamp(.3,0,300,0,300,240,.47);
  assert.ok(inner.end>outer.end&&inner.angle(1)>outer.angle(1));
  const t=.09,back=G.spinRamp(outer.angle(t),t,outer.speed(t),300,300,360);
  assert.equal(back.angle(t),outer.angle(t));
  assert.equal(back.speed(t),outer.speed(t));
  const grab=G.spinRamp(back.angle(.13),.13,back.speed(.13),0,300,240,.47);
  assert.equal(grab.angle(.13),back.angle(.13));
  assert.ok(grab.end-.13<outer.end);
  assert.equal(G.spinRamp(0,0,300,0,300,0,.35),null);
  assert.equal(G.spinRamp(0,0,300,300,300,360),null);
});

test("At twice the hand speed the same time interval crosses twice as many bars",()=>{
  const reader=G.circularReader(G.revolution(G.layout(G.disc())[9],1));
  const cycles=turns=>{
    const pcm=trace(reader,{x:.9,y:0},{x:.9+turns,y:0},12000);
    return pcm.reduce((n,v,i)=>n+(i>0&&v>=0&&pcm[i-1]<0),0);
  };
  assert.deepEqual([.5,1,-1,0].map(cycles),[9,18,18,0]);
});

test("Hand movement crosses noon in both directions without skipping a turn",()=>{
  const point=t=>({x:.4*Math.sin(t*G.tau),y:-.4*Math.cos(t*G.tau)});
  const path=[.92,.99,.02,.23,.47,.73,.92,.99,.02];
  const travel=values=>values.slice(1).reduce((n,t,i)=>n+G.scratchStep(point(values[i]),point(t)),0);
  assert.equal(G.fmt(travel(path)),1.1);
  assert.equal(G.fmt(travel(path.reverse())),-1.1);
  assert.equal(G.scratchStep(point(0),point(.5)),0);
  assert.equal(G.scratchStep(point(0),{x:0,y:0}),0);
});
test("A scratch reads the same turn in either direction and interpolates over the join",()=>{
  const read=G.circularReader(Float32Array.of(0,.5,1,-1));
  assert.deepEqual([read(-.125),read(0),read(.125)],[-.5,0,.25]);
  assert.equal(read(.875),read(-.125));
  const r={...G.layout(G.disc())[3],voice:{gray:Uint8Array.of(6,100,25,128,254)},phase:0};
  const pcm=G.revolution(r,1),scan=G.circularReader(pcm);
  for(let i=0;i<pcm.length;i++){
    assert.ok(Math.abs(scan(i/pcm.length)-pcm[i])<1e-6);
    assert.ok(Math.abs(scan(-(i+1)/pcm.length)-pcm[pcm.length-i-1])<1e-6);
  }
});
test("One distinct physical shortcut per ring, limited to the active lanes",()=>{
  assert.equal(G.ringKeys.length,24);
  assert.equal(new Set(G.ringKeys).size,24);
  [...G.ringKeys].forEach((key,i)=>{
    const code=(/\d/.test(key)?"Digit":"Key")+key;
    assert.equal(G.keyRing(code,24),i);
    assert.equal(G.keyRing(code,i),-1);
  });
  assert.equal(G.keyRing("KeyQ",10),5);
  assert.equal(G.keyRing("F1",24),-1);
});

test("Oversized artwork fits A4 tiles with exactly a 5 mm overlap",()=>{
  for(const [w,h] of [[300,300],[340,340],[420,297],[200,100],[1200,1200]]){
    const {width,height,tw,th,nx,ny,overlap}=G.tiles(w,h);
    assert.equal(overlap,5);
    assert.ok(tw<=width-20 && th<=height-30);
    assert.equal(G.fmt(tw*nx-overlap*(nx-1)),w);
    assert.equal(G.fmt(th*ny-overlap*(ny-1)),h);
  }
  assert.equal(G.tiles(300,300).nx,2);
  assert.equal(G.tiles(300,300).ny,2);
});

test("A finite spot averages across the seam and attenuates fine stripes",()=>{
  const r={...G.layout(G.disc())[0],voice:{gray:Uint8Array.of(0,255,0,255)},phase:0};
  const dry=G.revolution(r,1),soft=G.revolution(r,1,r.span/2);
  assert.ok(Math.abs(dry[0])>.3);
  assert.ok(soft.every(x=>Math.abs(x)<1e-6));
});
test("DPI fit low-passes a voice and preserves duration and original columns",()=>{
  const gray=Uint8Array.from({length:11025},(_,i)=>i%2?255:0);
  const r={...G.layout(G.disc())[2],voice:{gray,rate:11025}};
  const fit=G.fitVoice(r,300,resample);
  assert.equal(fit.gray.length,G.capacity(r,300));
  assert.equal(fit.gray.length/fit.rate,1);
  assert.equal(fit.original.gray,gray);
  assert.ok(fit.gray.slice(50,-50).every(x=>Math.abs(x-127.5)<2));
  assert.equal(G.fitVoice({...r,voice:fit},2400,resample),r.voice);
});

test("CD matches the ten tracks measured from the reference, inside out",()=>{
  const d=G.disc(),rings=G.layout(d);
  assert.deepEqual(rings.map(r=>r.count),[1,2,3,4,5,6,9,10,12,18]);
  assert.equal(G.fmt(rings[0].inner),20.4);
  assert.equal(G.fmt(rings.at(-1).outer),55.2);
  assert.equal(G.hit(rings,0),-1);
  for(const r of rings){
    assert.equal(G.hit(rings,r.mid),r.i);
    assert.equal(G.hit(rings,r.outer+.1),-1);
    assert.equal(G.level(r,r.phase/360+.25/r.count),0);
    assert.equal(G.level(r,r.phase/360+.75/r.count),255);
    assert.equal((G.paths(r).match(/M/g)||[]).length,r.count);
    const pcm=G.revolution(r,1);
    const cycles=pcm.reduce((n,x,i)=>n+(x>0&&pcm[(i+1)%pcm.length]<0),0);
    assert.equal(cycles,r.count);
  }
});

test("FanHarp count, arc and relative radial width survive resizing",()=>{
  const rings=G.layout(G.disc("fan",340,8));
  assert.deepEqual(rings.map(r=>r.count),[24,27,30,32,36,40,45,48]);
  for(const r of rings){
    assert.ok(Math.abs(r.span/3-r.length*r.count)<1e-9);
    assert.equal(r.height,r.pitch*.8);
  }
});
test("Hole, hub, rim and all ring boundaries remain ordered for extreme inputs",()=>{
  for(const size of [40,80,120,420])for(const count of [1,24]) {
    const d=G.validate({...G.disc(),size,count,bore:500,first:600,margin:600});
    let outer=d.bore/2;
    for(const r of G.layout(d)){
      assert.ok(outer<r.inner && r.inner<r.outer && r.outer<d.size/2);
      outer=r.outer;
    }
  }
});

test("Clockwise reads original grayscale in order and reverse traverses the same marks",()=>{
  const gray=Uint8Array.of(1,253,30,110,245,253,2,6);
  const r={...G.layout(G.disc())[0],phase:0,voice:{gray}};
  const fwd=G.revolution(r,1),rev=G.revolution(r,-1);
  assert.deepEqual(fwd,rev.reverse());
  const avg=gray.reduce((a,b)=>a+b)/gray.length;
  for(let i=0;i<gray.length;i++){
    assert.equal(G.level(r,-(i+.5)/gray.length),gray[i]);
    assert.ok(Math.abs(fwd[i]-(gray[i]-avg)*.34/127.5)<1e-6);
  }
  assert.match(G.paths(r),/fill="#fdfdfd"/);
  assert.equal((G.paths(r).match(/M/g)||[]).length,gray.length);
  r.phase=90;
  assert.equal(G.level(r,.25-.5/gray.length),1);
});
test("Printed artwork uses mm dimensions, proper rotation and optional cut guides",()=>{
  const d=G.disc();
  const svg=G.svg(120,120,G.discArt(d));
  assert.match(svg,/width="120mm" height="120mm"/);
  assert.match(svg,/<circle r="7.5"/);
  assert.doesNotMatch(G.discArt(d,false),/stroke/);
  const item={x:10,y:10,w:30,h:10,angle:90,asset:{url:"data:image/png;base64,AA"}};
  assert.deepEqual([G.bounds(item).x,G.bounds(item).bottom],[20,30]);
  assert.match(G.sheetArt({items:[item]}),/translate\(25 15\) rotate\(90\) translate\(-15 -5\)/);
  assert.deepEqual(G.printSize(210,297,300),{width:2480,height:3508,valid:true});
  assert.equal(G.printSize(420,420,1200).valid,false);
});
