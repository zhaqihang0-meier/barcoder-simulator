// Compare actual canvas pixels and the Web Audio graph at a fixed sample clock.
// Set BARCODER_REFERENCE to an earlier index.html or a URL for an exact A/B check.
const {chromium}=require("playwright");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const assert=require("node:assert/strict");
const url=p=>(/^(file|https?):/.test(p)?p:pathToFileURL(path.resolve(p)).href).split("#")[0]+"#disc";
const target=url(process.env.BARCODER_TEST_URL||path.resolve(__dirname,"../index.html"));
const reference=process.env.BARCODER_REFERENCE;
async function render(browser,source,mode,rate){
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true});
  try{
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.addInitScript(sampleRate=>{
      // Hold the clock still while programming the exact same performance.
      window.AudioContext=class extends OfflineAudioContext {
        constructor(){super(1,sampleRate,sampleRate);window.audioClock=this;}
        resume(){return Promise.resolve();}
      };
      let Workshop;
      Object.defineProperty(window,"BarcoderWorkshop",{
        get:()=>Workshop,
        set:Base=>{Workshop=class extends Base{
          constructor(...args){super(...args);window.platter=this.disc;}
        };}
      });
    },rate);
    await page.goto(source);
    await page.waitForSelector("#p-wheel");
    const data=await page.evaluate(async mode=>{
      const d=window.platter,wheel=d.wheel;
      const hash=async samples=>{
        const digest=await crypto.subtle.digest("SHA-256",samples);
        return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
      };
      const frame=()=>hash(wheel.getContext("2d").getImageData(0,0,wheel.width,wheel.height).data);
      const pixels=[];
      for(const name of ["reference","fan","voices"]){
        d.preset(name);
        d.rotation=0;d.draw();pixels.push(await frame());
        d.rotation=.127;d.draw();pixels.push(await frame());
      }
      await window.__barcoderUnlock();
      d.preset(mode==="bars"?"reference":"voices");
      if(mode==="scratch"){
        const point=(turn,time)=>({x:.36*Math.sin(turn*2*Math.PI),y:-.36*Math.cos(turn*2*Math.PI),time,width:336});
        d.beginScratch(point(.91,0));
        let time=0;
        for(let i=1;i<=48;i++){
          time+=i===18?58:14;
          d.scrub(point(.91+(i<=24?i:48-i)/32,time));
          if(i===5||i===29){d.draw();pixels.push(await frame());}
        }
        // Finish with a stationary hand so both versions render the same
        // gesture. A moving release adds a new tail tested in scratch.cjs.
        d.endPointer(false,time+100);
      }else{
        if(mode==="reverse")d.dir=-1;
        await d.toggle();
        pixels.push(await frame());
      }
      const signal=(await audioClock.startRendering()).getChannelData(0);
      return {side:[wheel.width,wheel.height],pixels,sound:await hash(signal),
        samples:signal.length,audible:signal.some(x=>Math.abs(x)>.02)};
    },mode);
    assert.deepEqual(errors,[]);
    assert.deepEqual(data.side,[1400,1400]);
    assert.ok(data.audible);
    assert.equal(data.samples,rate);
    return data;
  }finally{await page.close();}
}
(async()=>{
  const browser=await chromium.launch({channel:"chrome",headless:true,chromiumSandbox:true});
  try{
    for(const [mode,rate] of [["bars",48000],["forward",44100],["reverse",48000],["scratch",48000]]){
      const actual=await render(browser,target,mode,rate);
      if(reference)assert.deepEqual(actual,await render(browser,url(reference),mode,rate));
      console.log(mode,actual.pixels.length,"frames,",rate,"samples",reference?"identical to reference":"rendered");
    }
  }finally{await browser.close();}
})();
