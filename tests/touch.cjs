// Real multi-touch input in Chrome. Run against a local copy or BARCODER_TEST_URL.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const url = (process.env.BARCODER_TEST_URL || pathToFileURL(path.resolve(__dirname,"../index.html")).href).split("#")[0];
const output = process.env.BARCODER_TEST_OUTPUT;

async function exercise(page) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type,...touchPoints) => cdp.send("Input.dispatchTouchEvent", {type,touchPoints});
  const point = (id,x,y) => ({id,x:Math.round(x),y:Math.round(y)});
  const width = async () => Number(await page.inputValue("#bass-scan-width"));
  const meter = page.locator(".sweep-meter");
  const position = () => page.textContent("#scan-position");
  const painted = () => page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  const beamPixel = offset => page.evaluate(dx=>{
    const {ctx,mouseX,mouseY}=instrument;
    const p=ctx.getTransform().transformPoint({x:mouseX+dx,y:mouseY});
    return [...ctx.getImageData(Math.floor(p.x),Math.floor(p.y),1,1).data];
  },offset);
  const meterBox = () => meter.evaluate(el=>{
    const digits=el.querySelector("#sweep-width").firstChild;
    const glyph=char=>{
      const i=digits.data.indexOf(char),r=new Range();
      r.setStart(digits,i);
      r.setEnd(digits,i+1);
      return r;
    };
    return [el,...el.children,glyph("."),glyph("%")].map(n=>{
      const r=n.getBoundingClientRect();
      return [r.x,r.y,r.width,r.height];
    });
  });
  const check = async value => {
    await page.waitForFunction(v=>Number(document.querySelector("#bass-scan-width").value)===v,value,{timeout:1300});
    assert.equal(await width(),value);
    assert.equal(await page.inputValue("#bass-scan-width + input"),String(value));
    assert.equal((await page.textContent("#sweep-width")).trim(),(value/4).toFixed(2)+"%");
    assert.equal(await meter.evaluate(el=>getComputedStyle(el,"::before").content),"none");
  };
  await page.goto(url);
  await page.tap('.patterns label:has([value=vertical])');
  await page.evaluate(()=>{
    const play=BarcoderScanner.Player.prototype.play;
    BarcoderScanner.Player.prototype.play=function(cycle){
      window.player=this;
      return play.call(this,cycle);
    };
  });
  const c=await page.locator("#bass-canvas").boundingBox();
  const scan=point(1,c.x+c.width*.63,c.y+c.height*.56);
  const slide=point(2,c.x+c.width*.16,c.y+c.height*.66);
  const up={...slide,y:slide.y-60};
  await touch("touchStart",scan);
  await page.waitForFunction(()=>window.player?.active);
  const start=await position();
  const initialPitch=Number(await page.textContent("#bass-freq-display"));
  assert.ok(initialPitch>0);
  await touch("touchStart",scan,slide);
  const initialBox=await meterBox();
  await check(200);
  await touch("touchMove",scan,{...slide,x:slide.x+73,y:slide.y+12});
  await touch("touchMove",scan,{...slide,x:slide.x+73,y:slide.y+13});
  await painted();
  await check(200);
  await touch("touchMove",scan,slide);
  await touch("touchMove",scan,up);
  await check(260);
  assert.ok(await meter.isVisible());
  await page.waitForFunction(hz=>Number(document.querySelector("#bass-freq-display").textContent)>hz,initialPitch);
  assert.equal(await position(),start);
  assert.deepEqual(await beamPixel(0),[255,35,25,255],"unbroken red line through the beam center");
  assert.deepEqual(await meterBox(),initialBox);
  if(output)await page.screenshot({path:path.join(output,"touch-sweep.png"),scale:"css"});
  const shifted={...scan,x:scan.x+28};
  await touch("touchMove",shifted,{...slide,y:slide.y+21});
  await check(179);
  assert.deepEqual(await meterBox(),initialBox);
  await page.waitForFunction(start=>document.querySelector("#scan-position").textContent!==start,start);
  // With an explicit id CDP ends that contact, leaving the others down.
  await touch("touchEnd",{...slide,y:slide.y+21});
  assert.ok(!await meter.isVisible());
  assert.ok(await page.evaluate(()=>!!player.active));
  assert.equal(await width(),179);

  // The second touch may start on unused screen space outside the frame.
  const edge=point(3,6,480);
  await touch("touchStart",shifted,edge);
  await touch("touchMove",shifted,{...edge,y:110});
  await check(400);
  assert.deepEqual(await meterBox(),initialBox);
  await touch("touchMove",shifted,{...edge,y:125});
  await check(385);
  await touch("touchMove",shifted,{...edge,y:509});
  await check(1);
  assert.equal(await page.getAttribute("#line-mode","aria-pressed"),"true");
  await touch("touchMove",shifted,{...edge,y:650});
  await check(0);
  await painted();
  assert.equal(await page.getAttribute("#bass-point","aria-pressed"),"true");
  assert.equal(await page.inputValue("#bass-mirror-freq"),"0");
  assert.deepEqual(await beamPixel(0),[255,255,255,255]);
  assert.deepEqual(await meterBox(),initialBox);
  assert.ok(await page.evaluate(()=>!player.active && instrument.needle?.end===0 &&
    instrument.canvas.hasPointerCapture(instrument.pointerId) &&
    instrument.canvas.hasPointerCapture(instrument.secondTouch.id)));
  await touch("touchMove",scan,{...edge,y:650});
  await page.waitForFunction(()=>instrument.needle?.end>0 && instrument.lastProfile?.some(v=>Math.abs(v)>.01));
  await touch("touchMove",scan,edge);
  await check(170);
  await page.waitForFunction(()=>player.active && !instrument.needle);
  assert.equal(await page.inputValue("#bass-mirror-freq"),"22");
  assert.equal(await page.getAttribute("#line-mode","aria-pressed"),"true");
  assert.deepEqual(await beamPixel(0),[255,35,25,255]);
  await touch("touchMove",shifted,{...edge,y:479});
  await check(171);
  assert.equal(await page.evaluate(()=>scrollY),0);
  await touch("touchEnd",shifted);
  assert.ok(!await meter.isVisible());
  assert.ok(await page.evaluate(()=>!player.active&&!document.body.classList.contains("touch-scanning")));
  await touch("touchMove",{...edge,y:420});
  await touch("touchEnd");
  assert.equal(await width(),171);
  await touch("touchStart",scan);
  await touch("touchStart",scan,slide);
  await touch("touchCancel");
  assert.ok(!await meter.isVisible());
  assert.ok(await page.evaluate(()=>!player.active&&!document.body.classList.contains("touch-scanning")));

  await page.tap("#bass-point");
  await page.evaluate(()=>scrollTo(0,0));
  await touch("touchStart",scan);
  await painted();
  assert.deepEqual(await beamPixel(0),[255,255,255,255],"point mode retains its white center");
  assert.deepEqual(await beamPixel(4),[255,37,24,255],"point mode retains its red ring");
  await touch("touchStart",scan,slide);
  await check(0);
  await touch("touchMove",shifted,{...slide,y:slide.y+22});
  await touch("touchEnd",{...slide,y:slide.y+22});
  assert.ok(!await meter.isVisible());
  assert.ok(await page.evaluate(()=>!!instrument.needle && !player.active));
  await touch("touchStart",shifted,edge);
  await touch("touchMove",shifted,{...edge,y:430});
  await check(50);
  await page.waitForFunction(()=>player.active && !instrument.needle);
  await touch("touchMove",shifted,{...edge,y:510});
  await check(0);
  await touch("touchEnd");
  assert.ok(await page.evaluate(()=>!instrument.needle && !player.active && !instrument.secondTouch));
  await page.tap("#line-mode");
  assert.equal(await width(),50);
  await page.fill("#bass-scan-width + input","171");
  await page.press("#bass-scan-width + input","Enter");
  await page.evaluate(()=>scrollTo(0,0));
  await page.mouse.move(scan.x,scan.y);
  await page.mouse.wheel(80,0);
  await painted();
  assert.equal(await width(),171);
  await page.mouse.wheel(0,-100);
  await page.waitForFunction(()=>document.querySelector("#bass-scan-width").value==="181");
  console.log("Independent scan, pitch, width limits, release order, cancellation, point mode and wheel OK");

  await page.setViewportSize({width:844,height:390});
  await page.tap("#focus-view");
  await fullScreenCanvas(page);
  const box=await page.locator("#bass-canvas").boundingBox();
  const left=point(1,box.x+box.width*.25,box.y+box.height*.56);
  const right=point(2,box.x+box.width*.75,box.y+box.height*.5);
  await touch("touchStart",left);
  await touch("touchStart",left,right);
  const fullBox=await meterBox();
  const across={...left,y:left.y-85};
  await touch("touchMove",across,{...right,x:right.x-150,y:right.y+31});
  await painted();
  await check(181);
  assert.deepEqual(await meterBox(),fullBox,"crossing the middle cannot move the meter");
  await touch("touchMove",across,right);
  await touch("touchMove",left,{...right,y:right.y+31});
  await check(150);
  assert.deepEqual(await meterBox(),fullBox);
  if(output)await page.screenshot({path:path.join(output,"touch-sweep-landscape.png"),scale:"css"});
  await touch("touchEnd");
  await page.tap("#focus-view");
  await page.waitForFunction(()=>!document.fullscreenElement);
  await page.tap('.play-mode-option:has([value=score])');
  await page.tap("#score-add-note");
  const score=await page.locator("#bass-canvas").boundingBox();
  const a=point(1,score.x+20,score.y+12),b=point(2,score.x+score.width-25,score.y+60);
  await touch("touchStart",a);
  await touch("touchStart",a,b);
  await touch("touchMove",a,{...b,y:b.y+50});
  await touch("touchEnd");
  assert.equal(await width(),150);
  assert.ok(!await meter.isVisible());
  assert.ok(await page.isDisabled("#bass-scan-width"));
  console.log("Landscape focus gesture and score calibration lock OK");
}

async function fullScreenCanvas(page){
  await page.waitForFunction(()=>{
    const c=document.querySelector("#bass-canvas"),r=c.getBoundingClientRect();
    return r.x===0 && r.y===0 && Math.abs(r.width-innerWidth)<1 && Math.abs(r.height-innerHeight)<1 &&
      c.height>=Math.floor(r.height*devicePixelRatio);
  });
}

async function scoreGestures(page){
  const cdp=await page.context().newCDPSession(page);
  const touch=(type,...touchPoints)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints});
  const row=async index=>{
    await page.waitForFunction(i=>instrument._scoreRowUnderMouse()?.globalIndex===i,index,{timeout:1400});
    assert.equal(await page.evaluate(()=>instrument.scoreLocked.scanWidth),150);
  };
  const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  // One ordinary row, one long glide, then another ordinary row.
  await page.selectOption("#score-row-kind","gliss");
  await page.locator("#score-gliss-height").evaluate(el=>{el.value="300";el.dispatchEvent(new Event("input"));});
  await page.tap("#score-add-note");
  await page.selectOption("#score-row-kind","stripes");
  await page.tap("#score-add-note");
  assert.deepEqual(await page.evaluate(()=>instrument.scoreNotes.map(r=>r.kind)),["stripes","gliss","stripes"]);
  await page.evaluate(()=>scrollTo(0,0));
  await page.tap("#focus-view");
  await fullScreenCanvas(page);
  await page.setViewportSize({width:390,height:844});
  await fullScreenCanvas(page);
  if(output)await page.screenshot({path:path.join(output,"score-focus.png"),scale:"css"});
  assert.equal(await page.evaluate(()=>instrument.displayHeight),248);
  const right={id:1,x:282,y:116},left={id:2,x:54,y:164};
  await touch("touchStart",right);
  await row(0);
  await touch("touchStart",right,left);
  for(let i=1;i<=21;i++){
    await touch("touchMove",right,{...left,y:left.y+i*5});
    if(i===7||i===14||i===21){
      await frame();
      await row(i/7-1);
    }
  }
  await touch("touchEnd",{...left,y:left.y+105});
  await touch("touchMove",{...right,x:right.x-20});
  await frame();
  await row(2);
  await touch("touchStart",right,left);
  await touch("touchMove",right,{...left,y:left.y-46});
  await row(1);
  await touch("touchEnd");
  await page.tap("#focus-view");
  await page.waitForFunction(()=>!document.fullscreenElement);
  await page.setViewportSize({width:844,height:390});
  await page.fill("#score-bulk-input",Array(28).fill("A4").join(" "));
  page.once("dialog",dialog=>dialog.accept());
  await page.tap("#score-bulk-generate");
  await page.evaluate(()=>{
    const up=document.getElementById("score-up");
    for(let i=0;i<30&&!up.disabled;i++)up.click();
    scrollTo(0,0);
  });
  await page.tap("#focus-view");
  await fullScreenCanvas(page);
  const scan={id:1,x:610,y:55},control={id:2,x:103,y:52};
  await touch("touchStart",scan);
  await row(2);
  await touch("touchStart",scan,control);
  for(let i=1;i<=4;i++){
    for(let dy=4;dy<=32;dy+=4)await touch("touchMove",scan,{...control,y:control.y+(i-1)*32+dy});
    await row(2+i);
    assert.ok(Math.abs(await page.evaluate(()=>instrument.mouseY)-55*880/390)<1);
  }
  await touch("touchMove",scan,{...control,y:360});
  await row(7);
  await page.waitForTimeout(90);
  await row(7);
  await touch("touchCancel");
  assert.ok(await page.evaluate(()=>!instrument.mouseDown&&!instrument.secondTouch&&!instrument.scoreOffsetY));
  if(await page.evaluate(()=>!!document.fullscreenElement)){
    await page.evaluate(()=>document.exitFullscreen());
  }else await page.tap("#focus-view");
  await page.waitForFunction(()=>!document.fullscreenElement&&!document.body.classList.contains("focus"));
  // A browser without the native Fullscreen API should fill its visible viewport too.
  await page.evaluate(()=>Object.defineProperty(document,"fullscreenEnabled",{configurable:true,value:false}));
  await page.tap("#focus-view");
  await fullScreenCanvas(page);
  assert.ok(await page.evaluate(()=>!document.fullscreenElement));
  await page.tap("#focus-view");
  await page.evaluate(()=>{delete document.fullscreenEnabled;});
  console.log("Short score, long glide, re-grip, slow scrolling, flick, cancellation and rotation OK");
}

async function landscape(page){
  const viewports=[[568,320,"zh-CN"],[667,375,"es"],[844,390,"zh-TW"],[915,412,"ja"],[1024,768,"en"]];
  for (const [width,height,locale] of viewports) {
    await page.setViewportSize({width,height});
    await page.evaluate(lang=>document.querySelector('.lang-btn[data-locale="'+lang+'"]').click(),locale);
    for (const [mode,stage,controls,last] of [
      ["barcode","#bass-canvas","#line-mode"],
      ["score","#bass-canvas","#score-pitch","#score-bulk-input"],
      ["sheet","#p-board","#p-pw","#p-svg"],
      ["disc","#p-wheel","#p-pads","#p-png"]
    ]) {
      await page.evaluate(()=>scrollTo(0,0));
      await page.tap('.play-mode-option:has([value='+mode+'])');
      await page.waitForSelector(controls);
      const rect=selector=>page.locator(selector).boundingBox();
      const before=await rect(stage),panel=await rect(controls);
      const label=width+" "+mode;
      assert.ok(before.x+before.width<=panel.x && before.y>=0 && before.y+before.height<=height+1,label+" columns");
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+" overflow");
      if(mode==="sheet") {
        const zoom=await rect("#p-zoom");
        assert.ok(zoom.y+zoom.height<=height+1,label+" zoom");
        if(width===568)await page.tap("#p-add-bars");
        assert.ok(await page.isVisible("#p-selection"));
      }
      if(mode==="disc") {
        const transport=await rect(".p-transport");
        assert.ok(transport.y+transport.height<=height,label+" transport");
        assert.equal(await page.locator(stage).evaluate(el=>el.width),1400);
        await page.tap("#p-pads button:first-child");
        assert.equal(await page.textContent("#p-ring-read"),"01");
      }
      if(last){
        await page.locator(last).scrollIntoViewIfNeeded();
        const after=await rect(stage),target=await rect(last);
        assert.ok(after.y>=-1 && after.y+after.height<=height+1,label+" sticky preview");
        assert.ok(target.y>=-1 && target.y+target.height<=height+1,label+" controls");
      }
    }
    console.log(width,height,locale,"landscape OK");
  }
}

(async()=>{
  const browser=await chromium.launch({channel:"chrome",headless:true,chromiumSandbox:true});
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true});
    const errors=[];
    page.setDefaultTimeout(4500);
    page.on("pageerror",e=>errors.push(e.message));
    await page.addInitScript(()=>{
      let Workshop;
      Object.defineProperty(window,"BarcoderWorkshop",{
        get:()=>Workshop,
        set:Base=>{Workshop=class extends Base{
          constructor(bass,bridge){super(bass,bridge);window.instrument=bass;}
        };}
      });
    });
    await exercise(page);
    await scoreGestures(page);
    await landscape(page);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
})();
