// Run from barcoder/ with Playwright available. Uses local fixtures only.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const fs = require("node:fs");
const root = path.resolve(__dirname, "..");
const fixtures = path.join(root, "examples");
const out = process.env.BARCODER_TEST_OUTPUT;

(async () => {
  const browser = await chromium.launch({channel:"chrome",headless:true,chromiumSandbox:true});
  try {
    const page = await browser.newPage({viewport:{width:1300,height:1000},deviceScaleFactor:1.5});
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", e => errors.push(String(e)));
    page.on("console", m => { if (m.type()==="error") errors.push(m.text()); });
    await page.addInitScript(() => {
      window.print = () => {};
      // Capture the actual Web Audio buffers, without changing audio routing.
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function(...args) {
        window.lastBuffer = this.buffer;
        if (this.loop) window.sweeps = (window.sweeps || 0) + 1;
        return start.apply(this,args);
      };
      window.curves = 0;
      const curve = AudioParam.prototype.setValueCurveAtTime;
      AudioParam.prototype.setValueCurveAtTime = function(...args) {
        window.curves++;
        return curve.apply(this,args);
      };
    });
    await page.goto(pathToFileURL(path.join(root, "index.html")).href);
    const click = selector => page.locator(selector).click();
    const stage = page.locator("#bass-canvas");
    const startBox = await stage.boundingBox();
    await page.mouse.move(startBox.x+startBox.width/2,startBox.y+startBox.height/2);
    await page.mouse.down();
    await page.waitForFunction(()=>window.sweeps > 0);
    const sweepCount = await page.evaluate(()=>window.sweeps);
    await page.waitForTimeout(180);
    const held = await page.evaluate(()=>{
      const data = lastBuffer.getChannelData(0);
      return [sweeps, lastBuffer.length, 2*Math.round(lastBuffer.sampleRate/22),
        data.every((v,i)=>v===data[data.length-1-i]), data.some(v=>Math.abs(v)>.05)];
    });
    console.log("Sustained stationary sweep",held);
    assert.deepEqual(held,[sweepCount, held[2], held[2], true, true]);
    await page.mouse.up();
    // The wheel should move through zero during one uninterrupted press.
    const number = async (id,value) => {
      await page.fill(id+" + input",String(value));
      await page.press(id+" + input","Enter");
    };
    await number("#bass-mirror-freq",37);
    await number("#bass-scan-width",7);
    await stage.hover();
    await page.mouse.down();
    await page.mouse.wheel(0,100);
    await page.waitForFunction(()=>document.querySelector("#bass-point").getAttribute("aria-pressed")==="true");
    assert.equal(await page.inputValue("#bass-scan-width"),"0");
    assert.ok(await page.isVisible("#bass-scan-width"));
    const before=await page.evaluate(()=>[curves,sweeps]);
    await page.mouse.move(startBox.x+startBox.width*.65,startBox.y+startBox.height/2,{steps:5});
    // Return to the stripe boundary. A short scan inside a solid bar is silent.
    await page.mouse.move(startBox.x+startBox.width/2,startBox.y+startBox.height/2,{steps:5});
    await page.waitForFunction(n=>curves>n,before[0]);
    assert.equal(await page.evaluate(()=>sweeps),before[1]);
    await page.mouse.wheel(0,-100);
    await page.waitForFunction(n=>sweeps>n,before[1]);
    assert.equal(await page.inputValue("#bass-scan-width"),"10");
    assert.equal(await page.inputValue("#bass-mirror-freq"),"37");
    await page.mouse.up();
    await number("#bass-scan-width",0);
    assert.equal(await page.inputValue("#bass-mirror-freq"),"0");
    await number("#bass-scan-width",200);
    assert.equal(await page.inputValue("#bass-mirror-freq"),"37");
    await click("#restore");
    console.log("Wheel and width input switch through zero and restore scan rate");
    await click("#bass-audio-on");
    assert.equal(await page.isChecked("#bass-audio-on"),false);
    await click("#bass-audio-on");
    await click('[name=bass-scan-lock][value=angle]');
    await page.fill('#beam-angle + input','60');
    await page.keyboard.press('Enter');
    await click("#restore");
    assert.ok(await page.isChecked('[name=bass-scan-lock][value=horizontal]'));
    const motion = await page.evaluate(async () => {
      const rate = 48000;
      const ctx = new OfflineAudioContext(1,rate,rate);
      // Known spatial periods. Track consists of 60 cycles then 120.
      const read = x => Math.sin(2*Math.PI*(x < 1 ? 60*x : 120*x));
      const needle = new BarcoderOptics.Needle(ctx,ctx.destination,read,{x:0,y:0,time:0});
      for(let i=1;i<=40;i++) needle.move({x:i/20,y:0,time:i*10});
      for(let i=1;i<=20;i++) needle.move({x:2-i/10,y:0,time:400+i*10});
      const output = (await ctx.startRendering()).getChannelData(0);
      const freq = (start,len) => {
        let count = 0;
        for(let j=Math.round(start*rate);j<Math.round((start+len)*rate);j++) {
          if(output[j]<0 && output[j+1]>=0) count++;
        }
        return Math.round(count/len);
      };
      return [freq(.06,.14),freq(.26,.14),freq(.45,.06),freq(.55,.06),
        output.slice(40000).reduce((m,x)=>Math.max(m,Math.abs(x)),0)];
    });
    console.log("Pointer forward / backward at 2x / idle",motion);
    [300,600,1200,600].forEach((hz,i)=>assert.ok(Math.abs(motion[i]-hz)<20));
    assert.ok(motion[4]<0.0001);
    const long = await page.evaluate(async () => {
      const pixels = Uint8Array.from({length:220500},(_,i)=>i%251);
      const url = URL.createObjectURL(await BarcoderOptics.png(pixels,22050,800));
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        const copy = BarcoderOptics.centerRow(img);
        return [copy.length,copy.findIndex((v,i)=>v!==pixels[i])];
      } finally { URL.revokeObjectURL(url); }
    });
    console.log("10 s PNG width and first mismatch",long);
    assert.deepEqual(long,[220500,-1]);
    await click('[name="bass-barcode-type"][value="box-radial"]');
    assert.ok(await page.isChecked('[name=bass-scan-lock][value=vertical]'));
    await page.waitForFunction(()=>Number(document.getElementById("bass-freq-display").textContent)>20);
    await click('[name="bass-barcode-type"][value="wave"]');
    assert.ok(await page.isChecked('[name=bass-scan-lock][value=horizontal]'));
    await click("#bass-point");
    async function swipe() {
      const stage = page.locator("#bass-canvas");
      await stage.scrollIntoViewIfNeeded();
      const box = await stage.boundingBox();
      const y = box.y + box.height * 0.58;
      await page.mouse.move(box.x + 1, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width - 1, y, {steps:25});
      await page.mouse.move(box.x + 1, y, {steps:12});
      await page.mouse.up();
    }
    await swipe();
    assert.ok(await page.evaluate(() => curves > 20));
    await click('[data-example="Hello"]');
    assert.equal(await page.textContent("#voice-duration"),"0.675 s");
    assert.ok(await page.isChecked('input[value="audio"]'));
    assert.equal(await page.getAttribute(".author-profile","href"),"https://space.bilibili.com/410672462?spm_id_from=333.1007.0.0");
    const beforeSwipe = await page.evaluate(()=>curves);
    await swipe();
    assert.ok(await page.evaluate(()=>curves) > beforeSwipe);
    const input = page.locator("#bass-audio-file");
    for (const name of ["ThankYou", "ILoveYou", "Hello"]) {
      await click('[data-example="'+name+'"]');
      assert.ok(await page.isVisible('[data-example="'+name+'"][aria-pressed=true]'));
      await click("#track-play");
      await page.evaluate(()=>{ window.demoPCM=lastBuffer.getChannelData(0).slice(); });
      await input.setInputFiles(path.join(fixtures, name + ".png"));
      await page.waitForFunction(()=>!document.querySelector('[data-example][aria-pressed=true]'));
      assert.ok(await page.evaluate(async name=>{
        const image=new Image();
        image.src=URL.createObjectURL(document.querySelector("#bass-audio-file").files[0]);
        try {
          await image.decode();
          const row=BarcoderOptics.centerRow(image);
          const embedded=atob(BarcoderExamples[name]);
          return row.length===embedded.length && row.every((v,i)=>v===embedded.charCodeAt(i));
        } finally { URL.revokeObjectURL(image.src); }
      },name));
      await page.waitForFunction(n=>document.querySelector("#bass-audio-status").textContent.startsWith(n),name);
      assert.equal(await page.inputValue("#gray-mode"),"original");
      await page.waitForFunction(()=>document.querySelector("#gray-location").textContent.includes("/255"));
      await click("#track-play");
      assert.ok(await page.evaluate(()=>demoPCM.length===lastBuffer.length &&
        lastBuffer.getChannelData(0).every((v,i)=>v===demoPCM[i])));
      const info = await page.evaluate(()=>({
        status:document.querySelector("#bass-audio-status").textContent,
        duration:lastBuffer.duration,
        peak:lastBuffer.getChannelData(0).reduce((m,x)=>Math.max(m,Math.abs(x)),0)
      }));
      console.log(info);
      assert.ok(Math.abs(info.duration-(name==="ILoveYou"?10197:7441)/11025)<0.0001);
      assert.ok(info.peak>0.09);
      const levels = await page.evaluate(()=>{
        const pcm = Float32Array.from(lastBuffer.getChannelData(0), v=>Math.trunc(v*32000)/32768);
        const signal = BarcoderOptics.resample(pcm,lastBuffer.sampleRate,11025);
        return ["legacy","minmax","reference"].map(mode=>{
          const {min,max,mean,sd,clipped}=BarcoderOptics.mapGray(signal,{mode});
          return {mode,min,max,mean:+mean.toFixed(2),sd:+sd.toFixed(2),clipped};
        });
      });
      console.log(name,levels);
      assert.deepEqual([levels[1].min,levels[1].max,levels[1].clipped],[0,255,0]);
      assert.ok(levels[1].sd > levels[0].sd);
    }
    // Feed the reference image readback as spoken input to the WAV encoder path.
    const wave = await page.evaluate(()=>{
      const data = lastBuffer.getChannelData(0);
      const buf = new ArrayBuffer(44+2*data.length);
      const d = new DataView(buf);
      const put = (p,s)=>new Uint8Array(buf,p,s.length).set(new TextEncoder().encode(s));
      put(0,"RIFF"); put(8,"WAVEfmt "); put(36,"data");
      for (const [p,v] of [[4,buf.byteLength-8],[16,16],[24,lastBuffer.sampleRate],[28,lastBuffer.sampleRate*2],[40,data.length*2]]) d.setUint32(p,v,true);
      for (const [p,v] of [[20,1],[22,1],[32,2],[34,16]]) d.setUint16(p,v,true);
      for(let i=0;i<data.length;i++) d.setInt16(i*2+44,data[i]*32000,true);
      window.before = data.slice();
      return Array.from(new Uint8Array(buf));
    });
    await input.setInputFiles({name:"voice.wav",mimeType:"audio/wav",buffer:Buffer.from(wave)});
    await page.waitForFunction(()=>document.querySelector("#bass-audio-status").textContent.includes("voice.wav"));
    assert.equal(await page.inputValue("#gray-mode"),"minmax");
    const defaults = await page.textContent("#gray-stats");
    await page.selectOption("#gray-mode","legacy");
    assert.notEqual(await page.textContent("#gray-stats"),defaults);
    await page.selectOption("#gray-mode","reference");
    assert.equal(await page.inputValue("#gray-center"),"77");
    if(out) {
      const dl = page.waitForEvent("download");
      await click("#bass-audio-export");
      await (await dl).saveAs(path.join(out,"reference.png"));
    }
    for (const [id,value] of [["center",70],["contrast",130],["gamma",1.2]]) {
      const number = page.locator("#gray-"+id+" + input");
      await number.fill(String(value));
      await number.press("Enter");
      assert.equal(Number(await page.inputValue("#gray-"+id)),value);
    }
    assert.equal(await page.isChecked("#gray-auto"),false);
    await click("#gray-invert");
    assert.ok(await page.locator("#gray-stats.clipping").count());
    await click("#gray-compare");
    assert.equal(await page.locator("#track-pages section").count(),4);
    assert.equal(await page.locator("#track-pages canvas").count(),20);
    const ratios = await page.evaluate(()=>Array.from(document.querySelectorAll("#track-pages section"),s=>{
      const rows=s.querySelectorAll("canvas");
      const pixels=c=>c.getContext("2d").getImageData(0,0,c.width,1).data;
      const a=pixels(rows[3]),b=pixels(rows[4]);
      return a.every((v,i)=>v===b[i]) && Math.abs(parseFloat(rows[4].style.width)/parseFloat(rows[3].style.width)-1.5)<.001;
    }));
    assert.ok(ratios.every(Boolean));
    if(out) await page.pdf({path:path.join(out,"compare.pdf"),preferCSSPageSize:true,printBackground:true});
    await page.evaluate(()=>window.dispatchEvent(new Event("afterprint")));
    await click("#gray-reset");
    assert.equal(await page.isChecked("#gray-invert"),false);
    await page.selectOption("#gray-mode","minmax");
    assert.equal(await page.textContent("#gray-stats"),defaults);
    if(out) await page.screenshot({path:path.join(out,"minmax.png"),fullPage:true,scale:"css"});
    const save = page.waitForEvent("download");
    await click("#bass-audio-export");
    const file = await save;
    const bytes = fs.readFileSync(await file.path());
    assert.equal(bytes.readUInt32BE(16),7441);
    if(out) fs.writeFileSync(path.join(out,"voice.png"), bytes);
    await input.setInputFiles({name:file.suggestedFilename(),mimeType:"image/png",buffer:bytes});
    await page.waitForFunction(()=>document.querySelector("#bass-audio-status").textContent.includes("mmps.png"));
    assert.equal(await page.textContent("#gray-stats"),defaults);
    await click("#track-play");
    const corr = await page.evaluate(()=>{
      const data=lastBuffer.getChannelData(0);
      let aa=0,ab=0,bb=0;
      for(let i=0;i<Math.min(before.length,data.length);i++) {
        aa+=before[i]**2;ab+=before[i]*data[i];bb+=data[i]**2;
      }
      return ab/Math.sqrt(aa*bb);
    });
    console.log("Voice WAV -> PNG -> imported pixels correlation",corr);
    assert.ok(corr>0.9);
    await swipe();
    await click("#bass-audio-print");
    assert.equal(await page.locator("#track-pages canvas").count(),3);
    if(out) {
      await page.pdf({path:path.join(out,"print.pdf"),preferCSSPageSize:true,printBackground:true});
      await page.screenshot({path:path.join(out,"page.png"),fullPage:true,scale:"css"});
    }
    await page.evaluate(()=>window.dispatchEvent(new Event("afterprint")));
    await click("#bass-audio-test");
    await page.setViewportSize({width:390,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.setViewportSize({width:1300,height:1000});
    if(out) {
      const download = page.waitForEvent("download");
      await click("#bass-audio-export");
      await (await download).saveAs(path.join(out,"tones.png"));
    }
    for (const speed of [1,2]) {
      await page.selectOption("#track-rate",String(speed));
      await click("#track-play");
      const info = await page.evaluate(()=>{
        let n=0;
        const b=lastBuffer.getChannelData(0);
        for(let i=Math.floor(b.length*0.27);i<b.length*0.47;i++) if(b[i-1]<0&&b[i]>=0)n++;
        return [lastBuffer.duration,n/(0.2*lastBuffer.duration)];
      });
      console.log("calibration sweep",speed,info);
      assert.ok(Math.abs(info[0]-.3/speed)<.001 && Math.abs(info[1]-900*speed)<40);
    }
    await click("#track-reverse");
    assert.ok(await page.evaluate(()=> {
      const v=lastBuffer.getChannelData(0);
      let n=0;
      for(let i=1;i<v.length/5;i++) if(v[i-1]<0&&v[i]>=0)n++;
      return Math.abs(n/(lastBuffer.duration/5)-6000)<80;
    }));
    await click(".play-mode-option--score");
    await page.fill("#score-bulk-input","A4 C5 E5");
    await click("#score-bulk-generate");
    assert.match(await page.textContent("#score-page-info"),/3/);
    await page.waitForFunction(()=>Number(document.getElementById("bass-freq-display").textContent)>650);
    await click("#score-pin");
    assert.equal(await page.getAttribute("#score-pin","aria-pressed"),"true");
    await click("#score-back");
    assert.equal(await page.inputValue("#score-bulk-input"),"");
    await click("#score-forward");
    assert.equal(await page.inputValue("#score-bulk-input"),"A4 C5 E5");
    await click(".play-mode-option:first-child");
    await click('input[value="vertical"][name="bass-barcode-type"]');
    await click("#line-mode");
    assert.equal(await page.inputValue("#bass-scan-width"),"200");
    await click("#bass-point");
    await swipe();
    await click("#line-mode");
    await click("#focus-view");
    assert.equal(await page.isVisible(".settings"),false);
    await click('[name=bass-barcode-type][value=box]');
    assert.equal(await page.isVisible(".settings"),false);
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible(".settings"),true);
    await click(".play-mode-option--score");
    assert.equal(await page.inputValue("#score-bulk-input"),"A4 C5 E5");
    await click("#score-bulk-sync button:first-child");
    assert.equal(await page.getAttribute("#score-pin","aria-pressed"),"true");
    await page.waitForFunction(()=>document.getElementById("bass-freq-display").textContent==="440");
    await click("#score-bulk-sync button:first-child");
    assert.equal(await page.getAttribute("#score-pin","aria-pressed"),"false");
    const image = page.waitForEvent("download");
    await page.locator('details:has(#score-export) > summary').click();
    await click("#score-export");
    const scoreFile=await image;
    const scoreBytes=fs.readFileSync(await scoreFile.path());
    assert.ok(scoreBytes.readUInt32BE(16)>=900);
    await click(".play-mode-option:first-child");
    await click('[name=bass-barcode-type][value=image]');
    await page.setInputFiles("#bass-image-file",{name:"test.png",mimeType:"image/png",buffer:scoreBytes});
    await page.waitForFunction(()=>document.getElementById("bass-image-name").textContent.includes("test.png"));
    await page.waitForFunction(()=>Number(document.getElementById("bass-freq-display").textContent)>20);
    console.log("curve segments",await page.evaluate(()=>curves));
    // Mobile gestures and all locale packs share the same offline UI.
    const mobile = await browser.newPage({viewport:{width:375,height:812},hasTouch:true,isMobile:true});
    mobile.setDefaultTimeout(6000);
    mobile.on("pageerror", e => errors.push(String(e)));
    await mobile.goto(pathToFileURL(path.join(root, "index.html")).href);
    await mobile.locator("#bass-canvas").tap();
    await mobile.locator("#master-toggle").waitFor({state:"visible"});
    for (const language of ["en","es","zh-TW","ja","zh-CN"]) {
      await mobile.locator(".locale > summary").tap();
      await mobile.locator('[data-locale="'+language+'"]').tap();
      for (const selector of ['[value=audio]', '.play-mode-option--score', '.play-mode-option:first-child']) {
        await mobile.locator(selector).tap();
        assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        assert.ok(!/\b(ui|score|bar|hint|scan|tone)\.\w+/.test(await mobile.innerText("body")));
      }
    }
    console.log("Mobile touch, locales and mode switching passed");
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
