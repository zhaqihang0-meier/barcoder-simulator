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
  const check = async value => {
    await page.waitForFunction(v=>Number(document.querySelector("#bass-scan-width").value)===v,value,{timeout:1300});
    assert.equal(await width(),value);
    assert.equal(await page.inputValue("#bass-scan-width + input"),String(value));
    assert.equal(await page.textContent("#sweep-width"),String(value));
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
  await touch("touchMove",scan,up);
  await check(260);
  assert.ok(await meter.isVisible());
  await page.waitForFunction(hz=>Number(document.querySelector("#bass-freq-display").textContent)>hz,initialPitch);
  assert.equal(await position(),start);
  if(output)await page.screenshot({path:path.join(output,"touch-sweep.png"),scale:"css"});
  const shifted={...scan,x:scan.x+28};
  await touch("touchMove",shifted,{...slide,y:slide.y+21});
  await check(179);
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
  await touch("touchMove",shifted,{...edge,y:125});
  await check(385);
  await touch("touchMove",shifted,{...edge,y:650});
  await check(1);
  await touch("touchMove",shifted,edge);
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
  await touch("touchStart",scan,slide);
  await touch("touchMove",shifted,up);
  assert.equal(await width(),0);
  assert.ok(!await meter.isVisible());
  await touch("touchEnd");
  await page.tap("#line-mode");
  assert.equal(await width(),171);
  await page.evaluate(()=>scrollTo(0,0));
  await page.mouse.move(scan.x,scan.y);
  await page.mouse.wheel(0,-100);
  await page.waitForFunction(()=>document.querySelector("#bass-scan-width").value==="181");
  console.log("Independent scan, pitch, width limits, release order, cancellation, point mode and wheel OK");

  await page.setViewportSize({width:844,height:390});
  await page.tap("#focus-view");
  const box=await page.locator("#bass-canvas").boundingBox();
  const left=point(1,box.x+box.width*.25,box.y+box.height*.56);
  const right=point(2,box.x+box.width*.75,box.y+box.height*.5);
  await touch("touchStart",left);
  await touch("touchStart",left,right);
  await touch("touchMove",left,{...right,y:right.y+31});
  await check(150);
  await touch("touchEnd");
  await page.tap("#focus-view");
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
    await exercise(page);
    await landscape(page);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
})();
