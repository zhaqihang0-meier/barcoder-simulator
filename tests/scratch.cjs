// Real mouse input, Web Audio automation and independent touch points in Chrome.
const assert=require("node:assert/strict");
const {chromium}=require("playwright");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const base=process.env.BARCODER_TEST_URL||pathToFileURL(path.resolve(__dirname,"../index.html")).href;
const url=base.split("#")[0]+"#disc";
const out=process.env.BARCODER_TEST_OUTPUT;
const errors=[];
function point(box,t,r=.36){
  return {x:box.x+box.width*(.5+r*Math.sin(2*Math.PI*t)),y:box.y+box.height*(.5-r*Math.cos(2*Math.PI*t))};
}
async function prepare(b,mobile){
  const p=await b.newPage(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:
    {viewport:{width:1350,height:916}});
  p.setDefaultTimeout(7500);
  p.on("pageerror",e=>errors.push(e.message));
  p.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
  await p.addInitScript(()=>{
    window.curves=[];window.motors=[];window.slips=[];
    let Workshop;
    Object.defineProperty(window,"BarcoderWorkshop",{
      get:()=>Workshop,
      set:Base=>{Workshop=class extends Base{
        constructor(...args){super(...args);window.deck=this.disc;}
      };}
    });
    const automate=AudioParam.prototype.setValueCurveAtTime;
    AudioParam.prototype.setValueCurveAtTime=function(data,time,duration){
      curves.push({time,duration,data:Array.from(data)});
      return automate.apply(this,arguments);
    };
    const start=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(time,offset){
      (this.loop?motors:slips).push({time,offset,source:this});
      return start.apply(this,arguments);
    };
    const create=AudioContext.prototype.createAnalyser;
    AudioContext.prototype.createAnalyser=function(){
      window.meter=create.apply(this,arguments);
      return meter;
    };
  });
  await p.goto(url);
  await p.waitForSelector("#p-wheel");
  return p;
}
async function shot(page,name){
  if(out)await page.screenshot({path:path.join(out,name+".png"),scale:"css"});
}
async function freeSpin(b){
  const p=await prepare(b,false);
  const box=await p.locator("#p-wheel").boundingBox();
  const move=async t=>{const a=point(box,t);await p.mouse.move(a.x,a.y);};
  const fling=async sign=>{
    await move(.7);
    await p.mouse.down();
    for(let i=1;i<=6;i++){
      await p.waitForTimeout(12);
      await move(.7+i*.045*sign);
    }
    await p.mouse.up();
  };
  await p.click(".p-inertia summary");
  assert.equal(await p.inputValue("#p-damping"),"40");
  await p.press("#p-damping-slider","Home");
  assert.equal(await p.inputValue("#p-damping"),"0");
  await fling(1);
  assert.ok(await p.evaluate(()=>deck.coasting&&!deck.running&&deck.liveRPM()>0));
  assert.equal(await p.getAttribute("#p-play","aria-pressed"),"false");
  // Verify that the next audio blocks continue through the same marks, at
  // full sample rate, and with no gaps between their absolute start times.
  await p.waitForFunction(()=>slips.length>=4 && deck.clock>slips[2].time);
  assert.ok(await p.evaluate(()=>{
    const r=deck.ramp,rate=meter.context.sampleRate;
    const read=PressCore.circularReader(deck.loopBuffer(1).getChannelData(0));
    const data=new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(data);
    return data.some(x=>Math.abs(x)>.01) && !motors.length &&
      slips.every(({source,time,offset},i)=>{
        const b=source.buffer,first=time-offset,prev=slips[i-1];
        if(prev&&Math.abs(prev.time-prev.offset+prev.source.buffer.duration-first)>1e-7)return false;
        return b.sampleRate===rate && [0,17,b.length-1].every(j=>
          Math.abs(b.getChannelData(0)[j]-read(r.angle(first+j/rate)-deck.head))<1e-5);
      });
  }));
  const end=await p.evaluate(()=>deck.ramp.end);
  await p.keyboard.press("r");
  assert.equal(await p.textContent("#p-ring-read"),"09");
  await p.mouse.wheel(0,100);
  await p.waitForFunction(()=>deck.rpm<300);
  assert.equal(await p.evaluate(()=>deck.ramp.end),end);
  const change=await p.evaluate(()=>{
    const old=deck.ramp,slider=document.querySelector("#p-damping-slider");
    slider.value="78";slider.dispatchEvent(new Event("input"));
    const m=deck.ramp;
    return [m.end<old.end,m.speed(m.start)===old.speed(m.start),
      Math.abs(m.angle(m.start)-PressCore.mod(old.angle(m.start)))<1e-8,PressCore.mod(m.angle(m.end))];
  });
  assert.deepEqual(change.slice(0,3),[true,true,true]);
  assert.equal(await p.inputValue("#p-damping"),"78");
  await p.waitForFunction(()=>!deck.ramp&&!deck.node);
  assert.equal(await p.textContent("#p-speed-read"),"0");
  assert.ok(await p.evaluate(stop=>Math.abs(deck.turn()-stop)<1e-8&&deck.liveRPM()===0,change[3]));
  await p.press("#p-damping-slider","Home");
  await fling(-1);
  assert.ok(await p.evaluate(()=>deck.liveRPM()<0));
  await move(.51);
  await p.mouse.down();
  const held=await p.evaluate(()=>deck.turn());
  await p.mouse.up();
  await p.waitForTimeout(400);
  assert.equal(await p.textContent("#p-ring-read"),"09","braking is not tap-to-pick");
  assert.ok(await p.evaluate(held=>{
    const data=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(data);
    return deck.turn()===held&&!deck.ramp&&!deck.node&&data.every(v=>Math.abs(v)<.001);
  },held));
  await p.press("#p-damping-slider","End");
  await fling(1);
  assert.ok(await p.evaluate(()=>!deck.ramp&&!deck.node&&deck.liveRPM()===0));
  await p.press("#p-damping-slider","Home");
  await fling(-1);
  await p.click("#p-play");
  assert.ok(await p.evaluate(()=>deck.running&&deck.ramp.speed(deck.ramp.start)<0&&deck.node.src.loop));
  await p.keyboard.press("Escape");
  await fling(1);
  await p.keyboard.press("Escape");
  assert.ok(await p.evaluate(()=>!deck.ramp&&!deck.grip&&!deck.running&&!deck.node));
  // A subpixel wobble on lift must not reverse an otherwise steady flick.
  const launch=await p.evaluate(()=>{
    const pt=(turn,time)=>({x:.35*Math.sin(turn*2*Math.PI),y:-.35*Math.cos(turn*2*Math.PI),time,width:400});
    deck.beginScratch(pt(0,100));
    for(let i=1;i<=4;i++)deck.scrub(pt(i*.032,100+i*16));
    deck.scrub(pt(.1278,165));
    deck.endPointer(false,165);
    return deck.liveRPM();
  });
  assert.ok(Math.abs(launch-120)<.01,"release speed after finger wobble: "+launch);
  await p.close();
  console.log("Free spin, seamless audio, damping, natural stop, catching, motor pickup and Escape OK");
}
async function inertia(b){
  const p=await prepare(b,false);
  await p.click(".p-inertia summary");
  assert.equal(await p.inputValue("#p-brake"),"240");
  assert.equal(await p.inputValue("#p-return"),"360");
  for(const id of ["brake","return"]){
    await p.fill("#p-"+id,"600");
    await p.press("#p-"+id,"Enter");
    assert.equal(await p.inputValue("#p-"+id+"-slider"),"600");
  }
  await p.click("#p-play");
  const box=await p.locator("#p-wheel").boundingBox(),a=point(box,.75,.35);
  await p.mouse.move(a.x,a.y);
  await p.mouse.down();
  await p.waitForFunction(()=>deck.liveRPM()<270 && deck.liveRPM()>0);
  assert.equal(await p.inputValue("#p-rpm"),"300","braking must not edit the set point");
  const brakeEnd=await p.evaluate(()=>deck.ramp.end);
  await p.keyboard.press("r");
  assert.equal(await p.evaluate(()=>deck.ramp.end),brakeEnd,"switching rings preserves momentum");
  await p.keyboard.press("t");
  await p.waitForFunction(()=>deck.clock>deck.ramp.end+.1);
  assert.equal(await p.textContent("#p-speed-read"),"0");
  assert.ok(await p.evaluate(()=>{
    const a=new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(a);
    return !deck.node && a.every(x=>Math.abs(x)<.001);
  }),"brake ends in silence");
  const stop=await p.evaluate(()=>deck.turn());
  await p.mouse.up();
  await p.waitForFunction(()=>deck.liveRPM()>30&&deck.liveRPM()<285);
  assert.equal(await p.evaluate(()=>deck.ramp.angle(deck.ramp.start)),stop);
  // Count actual stripe cycles in each third of the rendered audio.
  const [down,up,phaseError]=await p.evaluate(()=>{
    const thirds=({source})=>{
      const a=source.buffer.getChannelData(0),counts=[0,0,0];
      for(let i=1;i<a.length;i++)if(a[i-1]<0&&a[i]>=0)counts[Math.floor(3*i/a.length)]++;
      return counts;
    };
    const {time,offset,source}=motors.at(-1);
    return [thirds(slips[0]),thirds(slips.at(-1)),
      Math.abs(offset/source.buffer.duration-PressCore.mod(deck.turn(time)-deck.head))];
  });
  assert.ok(down[0]>down[1]&&down[1]>down[2]&&up[0]<up[1]&&up[1]<up[2]);
  assert.ok(phaseError<1e-7,"motor must resume at the actual groove");
  await p.mouse.down();
  assert.ok(await p.evaluate(()=>deck.ramp.speed(deck.ramp.start)<300 && deck.liveRPM()>0));
  await p.mouse.up();
  await p.mouse.wheel(0,-100);
  await p.waitForFunction(()=>deck.rpm===315);
  await p.waitForFunction(()=>deck.liveRPM()===315);
  await p.mouse.down();
  await p.waitForFunction(()=>deck.liveRPM()<230);
  await p.mouse.up();
  await p.keyboard.press("Escape");
  await p.waitForFunction(()=>deck.clock>motors.at(-1).time+.15);
  assert.ok(await p.evaluate(()=>{
    const a=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(a);
    return !deck.node&&!deck.grip&&!deck.ramp&&!deck.running&&a.every(x=>Math.abs(x)<.001);
  }),"a cancelled return must not restart later");
  const before=await p.evaluate(()=>slips.length);
  for(const id of ["brake","return"]){
    await p.press("#p-"+id+"-slider","Home");
    assert.equal(await p.inputValue("#p-"+id),"0");
  }
  await p.click("#p-play");
  await p.mouse.move(a.x,a.y);await p.mouse.down();
  assert.ok(await p.evaluate(()=>deck.liveRPM()===0 && !!deck.grip.needle));
  await p.mouse.up();
  assert.ok(await p.evaluate(n=>deck.liveRPM()===315 && slips.length===n,before));
  await p.close();
  console.log("Brake and return cycles",down,up,"phase, re-grip, rate, cancel and zero settings OK");
}
async function desktop(b){
  const p=await prepare(b,false);
  const ring=()=>p.textContent("#p-ring-read");
  const pressed=()=>p.locator("#p-wheel[data-grip]").count();
  const box=await p.locator("#p-wheel").boundingBox();
  const move=async t=>{const a=point(box,t);await p.mouse.move(a.x,a.y);};
  await p.click("#p-voices");
  await move(.93);await p.mouse.down();
  assert.equal(await pressed(),1);
  // Start from rest, cross twelve and immediately return over the same groove.
  for(const t of [.96,.99,1.02,1.05])await move(t);
  await p.waitForFunction(()=>document.querySelector("#p-speed-read").textContent.includes("↻"));
  await p.evaluate(()=>window.split=curves.length);
  for(const t of [1.02,.99,.96,.93])await move(t);
  await p.waitForFunction(()=>document.querySelector("#p-speed-read").textContent.includes("↺"));
  const motion=await p.evaluate(()=>{
    const flat=c=>c.flatMap(item=>item.data);
    const a=flat(curves.slice(0,split)),b=flat(curves.slice(split)).reverse();
    return [curves.length,Math.max(...a)-Math.min(...a),Math.abs(a[0]-b[0]),Math.abs(a.at(-1)-b.at(-1))];
  });
  assert.ok(motion[0]>=8&&motion[1]>.04&&motion[2]<.001&&motion[3]<.001,JSON.stringify(motion));
  await p.waitForFunction(()=>meter.context.currentTime>curves.at(-1).time+curves.at(-1).duration+.2);
  assert.equal(await p.textContent("#p-speed-read"),"0");
  const idle=await p.evaluate(()=>{
    const data=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(data);
    return Math.max(...data.map(Math.abs));
  });
  assert.ok(idle<.001,"held platter must be quiet: "+idle);
  await p.mouse.up();
  assert.equal(await pressed(),0);
  assert.equal(await p.evaluate(()=>motors.length),0);
  await p.click("#p-reference");
  await p.click("#p-reverse");await p.click("#p-play");
  await p.waitForFunction(()=>motors.length===1);
  const deck=await p.locator(".p-deck").boundingBox();
  const scroll=await p.evaluate(()=>scrollY);
  await p.mouse.move(deck.x+8,deck.y+8);
  await p.mouse.wheel(0,-100);
  await p.waitForFunction(()=>+document.querySelector("#p-rpm").value===315);
  assert.ok(await p.evaluate(()=>{
    const src=motors[0].source;
    return Math.abs(src.playbackRate.value/src.buffer.duration-5.25)<.001;
  }));
  await move(.65);
  await p.mouse.wheel(0,100);
  await p.waitForFunction(()=>+document.querySelector("#p-rpm").value===300);
  assert.equal(await p.evaluate(()=>scrollY),scroll);
  console.log("Wheel speed, active audio rate and scroll containment OK");
  await move(.65);await p.mouse.down();
  await move(.71);
  for(const [key,n] of [["1","01"],["q","06"],["t","10"],["r","09"]]){
    await p.keyboard.press(key);
    assert.equal(await ring(),n);
    assert.equal(await pressed(),1);
  }
  await p.keyboard.press("Control+KeyA");
  assert.equal(await ring(),"09");
  await p.evaluate(()=>getSelection().removeAllRanges());
  await move(.82);
  await shot(p,"scratch");
  assert.equal(await p.evaluate(()=>motors.length),1);
  await p.mouse.up();
  // The motor loop is now scheduled *after* a signed return from hand speed.
  assert.ok(await p.evaluate(()=>{
    const glide=slips.at(-1),motor=motors.at(-1);
    return Math.abs(glide.time+glide.source.buffer.duration-glide.offset-motor.time)<1e-5 &&
      glide.time>=curves.at(-1).time+curves.at(-1).duration-1e-5;
  }));
  await p.waitForFunction(()=>meter.context.currentTime>=motors.at(-1).time &&
    document.querySelector("#p-speed-read").textContent==="↺ 300");
  assert.equal(await p.textContent("#p-speed-read"),"↺ 300");
  assert.equal(await p.textContent("#p-tone"),"60 Hz");
  const restart=await p.evaluate(()=>{
    const {source,time,offset}=motors.at(-1);
    return [motors.length,source.buffer.length,source.playbackRate.value/source.buffer.duration,
      offset>=0&&offset<source.buffer.duration,time>=curves.at(-1).time+curves.at(-1).duration-1e-5];
  });
  assert.deepEqual(restart.slice(0,2),[2,12*128]);
  assert.ok(Math.abs(restart[2]-5)<.001&&restart[3]&&restart[4]);
  await p.click("#p-play");
  await p.fill("#p-count","24");await p.press("#p-count","Enter");
  await p.keyboard.press("9");assert.equal(await ring(),"24");
  await p.focus("#p-rpm");await p.keyboard.press("1");assert.equal(await ring(),"24");
  await p.click("#p-pick");
  await move(.41);await p.mouse.down();assert.equal(await pressed(),0);
  await p.mouse.up();
  await p.click("#p-scratch");await move(.5);await p.mouse.down();
  await p.keyboard.press("Escape");assert.equal(await pressed(),0);
  await p.mouse.up();
  await p.mouse.move(5,300);
  await p.mouse.wheel(0,100);
  await p.waitForFunction(()=>scrollY>0);
  await p.close();
  console.log("Mouse scratch, seam, voice return, idle silence, key changes, motor handoff and Escape OK");
}
async function mobile(b){
  const p=await prepare(b,true);
  const cdp=await p.context().newCDPSession(p);
  const rect=await p.locator("#p-wheel").boundingBox();
  const pad=async n=>{
    const box=await p.locator("#p-pads button:nth-child("+n+")").boundingBox();
    assert.ok(box&&box.y+box.height<844);
    return {x:box.x+box.width/2,y:box.y+box.height/2,id:2};
  };
  const send=(type,...touchPoints)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints});
  const finger=t=>({...point(rect,t),id:1});
  await send("touchStart",finger(.7));
  await send("touchMove",finger(.76));
  await send("touchStart",finger(.76),await pad(6));
  await p.waitForFunction(()=>document.getElementById("p-ring-read").textContent==="06");
  await send("touchMove",finger(.8),await pad(8));
  await p.waitForFunction(()=>document.getElementById("p-ring-read").textContent==="08");
  await send("touchEnd",await pad(8));
  assert.equal(await p.locator("#p-wheel[data-grip]").count(),1);
  await send("touchMove",finger(.9));
  assert.equal(await p.locator("#p-wheel[data-grip]").count(),1);
  await shot(p,"scratch-mobile");
  await send("touchStart",finger(.9),{...point(rect,.54,.24),id:3});
  await p.waitForFunction(()=>document.getElementById("p-ring-read").textContent==="03");
  await send("touchMove",finger(.94),{...point(rect,.54,.24),id:3});
  await send("touchCancel");
  await p.waitForFunction(()=>!document.querySelector("#p-wheel[data-grip]"));
  assert.ok(await p.evaluate(()=>curves.length>=3&&scrollY===0));
  assert.ok(await p.evaluate(()=>!deck.coasting),"a cancelled touch is not a throw");
  await p.tap("#p-voices");
  await send("touchStart",finger(.9));
  for(const t of [.96,1.02,1.08,1.14])await send("touchMove",finger(t));
  await send("touchEnd");
  await p.waitForFunction(()=>deck.coasting&&deck.liveRPM()>0&&deck.clock>deck.ramp.start);
  const end=await p.evaluate(()=>deck.ramp.end);
  await p.tap("#p-pads button:nth-child(2)");
  assert.equal(await p.evaluate(()=>deck.ramp.end),end);
  assert.equal(await p.textContent("#p-ring-read"),"02");
  await send("touchStart",finger(.65));
  assert.ok(await p.evaluate(()=>deck.grip.caught&&!deck.coasting&&deck.liveRPM()===0));
  // Grab and throw backwards without releasing between the two gestures.
  for(const t of [.6,.55,.5,.45])await send("touchMove",finger(t));
  await send("touchEnd");
  assert.ok(await p.evaluate(()=>deck.coasting&&deck.liveRPM()<0&&!deck.running));
  await send("touchStart",finger(.74));
  await send("touchEnd");
  assert.ok(await p.evaluate(()=>!deck.ramp&&!deck.node&&deck.liveRPM()===0));
  assert.equal(await p.textContent("#p-ring-read"),"02");
  await p.tap("#p-pads button:nth-child(3)");
  console.log("Touch throw across noon, ring change, catch and immediate reverse throw OK");
  await p.tap("#p-play");
  await p.waitForFunction(()=>deck.running);
  await send("touchStart",finger(.68));
  await p.waitForFunction(()=>deck.liveRPM()===0);
  await send("touchStart",finger(.68),await pad(2));
  await send("touchEnd",await pad(2));
  // Lift during a reverse stroke. The motor must carry it backwards,
  // cross zero once and regain the original forward speed.
  for(const t of [.64,.6,.56,.52])await send("touchMove",finger(t));
  await send("touchEnd");
  const signed=await p.evaluate(()=>{
    const m=deck.ramp;
    const at=m.start,dt=m.end-at;
    return [m.speed(at),m.speed(m.end),m.angle(at+dt*.04)-m.angle(at),
      deck.index,deck.reader.voice.gray.length,deck.node.src.buffer.length];
  });
  assert.ok(signed[0]<0&&signed[1]>0&&signed[2]<0,JSON.stringify(signed));
  assert.deepEqual(signed.slice(3),[1,10197,10197]);
  await p.waitForFunction(()=>!deck.ramp&&deck.liveRPM()===deck.rpm);
  await send("touchStart",finger(.58));
  await send("touchMove",finger(.64));
  await p.waitForFunction(()=>deck.grip.needle && deck.handRPM(performance.now())===0);
  await send("touchEnd");
  assert.equal(await p.evaluate(()=>deck.ramp.speed(deck.ramp.start)),0,"pause clears fling velocity");
  await p.tap("#p-play");
  assert.ok(await p.evaluate(()=>!deck.running && !deck.ramp && !deck.node));
  await p.close();
  console.log("Dual touch on pads and disc, ring changes, reverse release, pause and cancellation OK");
}
(async()=>{
  const b=await chromium.launch({channel:"chrome",headless:true,chromiumSandbox:true});
  try{
    await freeSpin(b);
    await inertia(b);
    await desktop(b);
    await mobile(b);
    assert.deepEqual(errors,[]);
  }finally{await b.close();}
})();
