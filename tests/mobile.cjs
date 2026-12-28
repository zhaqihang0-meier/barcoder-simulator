// Chrome mobile emulation. Times measure the Web Audio queue, excluding
// OS and speaker latency. Use BARCODER_TEST_OUTPUT to save layout proofs.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const base=process.env.BARCODER_TEST_URL||pathToFileURL(path.resolve(__dirname,"../index.html")).href;
const out=process.env.BARCODER_TEST_OUTPUT;
(async()=>{
  const browser=await chromium.launch({channel:"chrome",headless:true,chromiumSandbox:true});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true});
    const cdp=await page.context().newCDPSession(page);
    page.setDefaultTimeout(6000);
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.addInitScript(()=>{
      const create=AudioContext.prototype.createConstantSource;
      const automate=AudioParam.prototype.setValueCurveAtTime;
      const draw=CanvasRenderingContext2D.prototype.drawImage;
      window.leads=[];window.ends=[];window.paints=0;
      window.sources=0;window.jumps=0;
      let previous;
      AudioContext.prototype.createConstantSource=function(){
        sources++;
        previous=undefined;
        window.ctx=this;
        return create.apply(this,arguments);
      };
      AudioParam.prototype.setValueCurveAtTime=function(values,t,d){
        if(window.ctx){
          if(previous!==undefined&&Math.abs(values[0]-previous)>1e-6)jumps++;
          previous=values.at(-1);
          leads.push((t-ctx.currentTime)*1000);
          ends.push((t+d-ctx.currentTime)*1000);
        }
        return automate.apply(this,arguments);
      };
      CanvasRenderingContext2D.prototype.drawImage=function(){
        if(this.canvas.id==="p-wheel")paints++;
        return draw.apply(this,arguments);
      };
    });
    await page.goto(base.split("#")[0]+"#disc");
    const box=selector=>page.locator(selector).boundingBox();
    const shot=async name=>{
      if(out)await page.screenshot({path:path.join(out,name+".png"),scale:"css"});
    };
    for(const [width,height] of [[320,568],[375,667],[844,390],[390,844]]){
      await page.setViewportSize({width,height});
      await page.waitForTimeout(90);
      const disc=await box("#p-wheel"),pads=await box("#p-pads"),buttons=await box(".p-transport");
      console.log(width,"disc width",Math.round(disc.width),"pad bottom",Math.round(pads.y+pads.height),
        "transport bottom",Math.round(buttons.y+buttons.height));
      await shot("mobile-"+width);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      assert.ok(disc.width>190);
      assert.ok(pads.y+pads.height<=height);
      assert.deepEqual(await page.evaluate(()=>{
        const wheel=document.getElementById("p-wheel");
        return [wheel.width,wheel.height];
      }),[1400,1400]);
      await page.tap("#p-focus");
      await page.waitForSelector("body.disc-focus");
      await shot("focused-"+width);
      const controls=await box(".p-gesture"),full=await box("#p-wheel");
      assert.ok(controls.y+controls.height<=height+1&&full.y+full.height<=height+1);
      await page.tap("#p-focus");
      await page.waitForSelector("body.disc-focus",{state:"detached"});
    }
    await page.tap("#p-voices");
    await page.evaluate(()=>scrollTo(0,0));
    const disc=await box("#p-wheel");
    const send=(type,a)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints:a==null?[]:[
      {x:disc.x+disc.width*(.5+.36*Math.sin(a)),y:disc.y+disc.height*(.5-.36*Math.cos(a)),id:1}
    ]});
    await cdp.send("Emulation.setCPUThrottlingRate",{rate:4});
    await send("touchStart",3);
    for(let i=1;i<=65;i++)await send("touchMove",3+i*.12);
    await send("touchEnd");
    await cdp.send("Emulation.setCPUThrottlingRate",{rate:1});
    const result=await page.evaluate(()=>{
      const stats=arr=>{
        const a=arr.slice().sort((x,y)=>x-y);
        return {count:a.length,median:a[Math.floor(a.length/2)],p95:a[Math.floor(a.length*.95)],peak:a.at(-1)};
      };
      return {scheduledMs:stats(leads),endMs:stats(ends),paints,sources,jumps};
    });
    console.log(result);
    assert.deepEqual(errors,[]);
    assert.ok(result.scheduledMs.count>=30);
    assert.equal(result.sources,1,"one uninterrupted audio source per stroke");
    assert.equal(result.jumps,0,"no lost curve endpoints");
    assert.ok(result.paints>0,"the original full-resolution canvas is drawn");
    await page.tap("#p-play");
    await page.waitForSelector('#p-play[aria-pressed=true]');
    await page.tap("#p-reverse");
    await page.waitForSelector('#p-reverse[aria-pressed=true]');
    await page.tap("#p-play");
    await page.waitForSelector('#p-play[aria-pressed=false]');
    await page.tap('.play-mode-option:has([value=sheet])');
    await page.tap("#p-add-bars");
    await page.evaluate(()=>scrollTo(0,0));
    const selection=await box("#p-selection");
    const drag=(type,x)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints:x==null?[]:[
      {x:selection.x+selection.width/2+x,y:selection.y+selection.height/2,id:1}
    ]});
    await drag("touchStart",0);
    await drag("touchMove",25);
    await drag("touchEnd");
    assert.ok((await box("#p-selection")).x>selection.x+15);
    await shot("phone-sheet");
    await page.tap('.play-mode-option:has([value=audio])');
    await page.waitForSelector("#track-play");
    await shot("phone-audio");
    const strip=await box("#bass-canvas");
    const before=await page.evaluate(()=>leads.length);
    for(let i=0;i<=12;i++)await cdp.send("Input.dispatchTouchEvent",{
      type:i===0?"touchStart":"touchMove",
      touchPoints:[{x:strip.x+10+(strip.width-20)*i/12,y:strip.y+strip.height/2,id:1}]
    });
    await send("touchEnd");
    assert.ok(await page.evaluate(n=>leads.length>n&&sources===2&&jumps===0,before));
    await page.tap('.play-mode-option:has([value=score])');
    await page.waitForSelector("#score-add-note");
    await shot("phone-score");
    assert.deepEqual(errors,[]);
    console.log("Touch navigation, performance view, sheet drag and point scan OK");
  }finally{await browser.close();}
})();
