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
    window.curves=[];window.motors=[];
    const automate=AudioParam.prototype.setValueCurveAtTime;
    AudioParam.prototype.setValueCurveAtTime=function(data,time,duration){
      curves.push({time,duration,data:Array.from(data)});
      return automate.apply(this,arguments);
    };
    const start=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(time,offset){
      if(this.loop)motors.push({time,offset,source:this});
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
  await p.close();
  console.log("Dual touch on pads and disc, track changes mid-scratch, cancellation OK");
}
(async()=>{
  const b=await chromium.launch({channel:"chrome",headless:true,chromiumSandbox:true});
  try{
    await desktop(b);
    await mobile(b);
    assert.deepEqual(errors,[]);
  }finally{await b.close();}
})();
