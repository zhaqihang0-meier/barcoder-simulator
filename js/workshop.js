/* Print studio. Print artwork is generated independently of the UI overlays.
   All document coordinates are mm. No files or audio leave the browser. */
(function(root) {
  "use strict";
  const G=root.PressCore,{tau,mod,fmt,clamp}=G;
  const {t,html}=root.PressUI;
  const by=id=>document.getElementById(id);
  const el=id=>by("p-"+id);
  const put=(id,x)=>{
    const node=el(id);
    if(node.textContent!==String(x))node.textContent=x;
  };
  const set=(id,x)=>{
    const node=el(id),value=String(typeof x==="number"?+x.toFixed(4):x);
    if(node.value!==value)node.value=value;
  };
  const action=(id,fn)=>el(id).onclick=fn;
  const on=(id,fn)=>el(id).onchange=e=>fn(e.target.value);
  const input=(id,fn)=>{
    const box=el(id);
    box.addEventListener("keydown",e=>{if(e.key==="Enter")box.blur();});
    box.onchange=()=>fn(clamp(Number(box.value)||0,Number(box.min),Number(box.max)));
  };
  const canvas=(w,h)=>{
    const c=document.createElement("canvas");
    c.width=w; c.height=h;
    return c;
  };
  function bitmap(name,img) {
    const url=img.toDataURL("image/png");
    if(url==="data:,")throw Error("image size");
    return {name,img,url,w:img.width,h:img.height};
  }
  async function decode(url) {
    const image=new Image();
    image.src=url;
    await image.decode();
    return image;
  }
  function download(data,filename) {
    const link=document.createElement("a");
    link.href=URL.createObjectURL(data);
    link.download=filename;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }
  function stripeAsset(count,duty) {
    const img=canvas(Math.min(12288,Math.max(2048,count*12)),16);
    const ctx=img.getContext("2d");
    ctx.fillStyle="white";ctx.fillRect(0,0,img.width,16);
    ctx.fillStyle="black";
    let body='<rect width="100" height="25" fill="white"/><path d="';
    for(let i=0;i<count;i++) {
      ctx.fillRect(i*img.width/count,0,duty*img.width/count,16);
      body+="M"+fmt(i*100/count)+" 0h"+fmt(duty*100/count)+"v25H"+fmt(i*100/count)+"Z";
    }
    return {name:t("bars"),w:100,h:25,img,body:body+'"/>',count,duty};
  }
  function stripAsset(name,gray,rate,speed) {
    // Tile the full row so long sound strips never exceed a raster's width limit.
    const w=gray.length*speed/rate,h=24;
    const img=canvas(Math.min(gray.length,8192),1),ctx=img.getContext("2d");
    let body="";
    for(let start=0;start<gray.length;start+=8192) {
      const len=Math.min(8192,gray.length-start);
      const tile=canvas(len,1),c=tile.getContext("2d"),px=c.createImageData(len,1);
      for(let i=0;i<len;i++){
        px.data.fill(gray[start+i],4*i,4*i+3);px.data[4*i+3]=255;
      }
      c.putImageData(px,0,0);
      ctx.drawImage(tile,start*img.width/gray.length,0,len*img.width/gray.length,1);
      body+='<image x="'+fmt(start*speed/rate)+'" width="'+fmt(len*speed/rate)+'" height="'+h+
        '" preserveAspectRatio="none" xlink:href="'+tile.toDataURL()+'"/>';
    }
    return {name,img,w,h,body};
  }

  class Editor {
    constructor(host) {
      this.host=host;
      this.back=[];
      this.next=[];
    }
    remember(snapshot=this.snapshot()) {
      this.back.push(snapshot);
      if(this.back.length>32)this.back.shift();
      this.next.length=0;
      this.host.controls();
    }
    undo(forward) {
      const stack=forward?this.next:this.back;
      if(!stack.length)return;
      (forward?this.back:this.next).push(this.snapshot());
      this.restore(stack.pop());
      this.refresh();
    }
    edit(fn) {
      this.remember();
      fn();
      this.refresh();
    }
  }

  class Sheet extends Editor {
    constructor(host) {
      super(host);
      this.state={w:210,h:297,items:[],index:-1};
      this.paper=el("paper");
      this.surface=el("sheet");
      this.formats={A4:[210,297],A3:[297,420],A5:[148,210],Letter:[215.9,279.4],"100 × 150":[100,150]};
      this.bind();
    }
    snapshot(){return {...this.state,items:this.state.items.map(item=>({...item}))};}
    restore(snapshot){this.state=snapshot;}
    get current(){return this.state.items[this.state.index];}
    get size(){return [this.state.w,this.state.h];}
    art(){return G.sheetArt(this.state);}
    add(asset,physical=false,at) {
      this.edit(()=>{
        const s=this.state;
        const scale=Math.min(physical?1:Infinity,(s.w-4)/asset.w,(s.h-4)/asset.h);
        const w=asset.w*scale,h=asset.h*scale;
        const x=at?at.x-w/2:(s.w-w)/2;
        const y=at?at.y-h/2:(s.items.length?G.bounds(s.items.at(-1)).bottom+3:Math.min(10,(s.h-h)/2));
        const obj={asset,physical,w,h,x:clamp(x,0,s.w-w),y:y+h<=s.h?Math.max(0,y):Math.max(0,s.h-h-2),angle:0,lock:true};
        s.items.push(obj);
        s.index=s.items.length-1;
        if(physical && scale<.9999)this.host.notice(asset.name+" · "+(scale*100).toFixed(1)+"%");
      });
    }
    addScore(){
      const image=this.host.bridge.score();
      if(!image)return this.host.notice(t("emptyScore"));
      this.add(bitmap(t("score"),image));
    }
    addTrack(name) {
      const track=this.host.bass.track;
      const gray=name?track.examples.get(name):track.gray;
      if(!gray)return this.host.notice(t("emptyVoice"));
      this.add(stripAsset(name||track.name,gray,name?11025:track.rate,track.speed),true);
    }
    addDisc(){
      const wheel=this.host.disc;
      const d=wheel.d.size;
      this.add({name:t("disc")+" Ø"+d,w:d,h:d,img:wheel.render(),body:wheel.art()},true);
    }
    async files(files,at) {
      for(const f of Array.from(files)) {
        const url=URL.createObjectURL(f);
        try {
          const source=await decode(url);
          const {naturalWidth:w,naturalHeight:h}=source;
          let asset;
          if(w>16000 && w>h*4) {
            asset=stripAsset(f.name,BarcoderOptics.centerRow(source),11025,800);
          } else {
            if(w>16384||h>16384||w*h>48e6)throw Error("too big");
            const img=canvas(w,h);
            img.getContext("2d").drawImage(source,0,0);
            asset=bitmap(f.name,img);
          }
          this.add(asset,false,at);
          at=null;
        }catch{this.host.notice(t("error")+" "+f.name);}
        finally{URL.revokeObjectURL(url);}
      }
    }
    bind(){
      const page=this.paper;
      on("format",v=>{
        if(this.formats[v])this.edit(()=>{[this.state.w,this.state.h]=this.formats[v];});
        else el("pw").focus();
      });
      action("turn",()=>this.edit(()=>{const s=this.state; [s.w,s.h]=[s.h,s.w];}));
      for(const k of ["w","h"])input("p"+k,v=>this.edit(()=>this.state[k]=v));
      on("upload",()=>{this.files(el("upload").files);el("upload").value="";});
      el("board").ondragover=e=>{e.preventDefault();el("board").classList.add("receiving");};
      el("board").ondragleave=()=>el("board").classList.remove("receiving");
      el("board").ondrop=e=>{
        e.preventDefault();
        el("board").classList.remove("receiving");
        this.files(e.dataTransfer.files,this.position(e));
      };
      action("score",()=>this.addScore());
      action("strip",()=>this.addTrack());
      action("platter",()=>this.addDisc());
      action("add-bars",()=>this.add(stripeAsset(24,.5),true));
      action("add",()=>{
        const menu=el("pattern"),v=menu.value;
        if(this.host.bass.track.examples.has(v))return this.addTrack(v);
        this.add(bitmap(menu.options[menu.selectedIndex].textContent,this.host.bridge.pattern(v)));
      });
      on("grid",()=>this.draw());
      on("zoom",()=>this.resize());
      new ResizeObserver(()=>this.resize()).observe(el("board"));
      for(const key of ["x","y","w","h","angle"])input(key,v=>{
        if(!this.current)return;
        this.edit(()=>{
          const item=this.current;
          if((key==="w"||key==="h")&&item.lock) {
            const other=key==="w"?"h":"w";
            v=clamp(v,.1,Math.min(2400,2400*item[key]/item[other]));
            item[other]*=v/item[key];
          }
          item[key]=v;
        });
      });
      for(const key of ["bars","black"])input(key,()=>this.edit(()=>{
        this.current.asset=stripeAsset(clamp(Math.round(+el("bars").value),1,2048),clamp(+el("black").value,1,99)/100);
      }));
      on("lock",()=>{this.current.lock=el("lock").checked;});
      action("90",()=>this.edit(()=>this.current.angle=(this.current.angle+90)%360));
      action("native",()=>this.edit(()=>{
        const item=this.current;
        item.x+=(item.w-item.asset.w)/2;
        item.y+=(item.h-item.asset.h)/2;
        item.w=item.asset.w;item.h=item.asset.h;
      }));
      action("center",()=>this.edit(()=>{
        this.current.x=(this.state.w-this.current.w)/2;
        this.current.y=(this.state.h-this.current.h)/2;
      }));
      action("copy",()=>this.edit(()=>{
        const item=this.current,s=this.state;
        s.items.push({...item,x:item.x+4,y:item.y+4});
        s.index=s.items.length-1;
      }));
      action("del",()=>this.edit(()=>{
        const s=this.state;
        s.items.splice(s.index,1);
        s.index=Math.min(s.index,s.items.length-1);
      }));
      for(const [id,step] of [["up",1],["down",-1]])action(id,()=>this.edit(()=>{
        const s=this.state;
        const item=s.items.splice(s.index,1)[0];
        s.index+=step;s.items.splice(s.index,0,item);
      }));
      page.onpointerdown=e=>this.begin(e);
      page.onpointermove=e=>this.move(e);
      page.onlostpointercapture=page.onpointerup=page.onpointercancel=e=>{
        if(this.drag?.id!==e.pointerId)return;
        if(e.type==="pointerup")this.move(e);
        cancelAnimationFrame(this.drag.frame);
        if(this.drag.changed)this.remember(this.drag.previous);
        this.drag=null;this.refresh();
      };
      action("perform",()=>this.host.export("perform"));
    }
    position(e) {
      const box=this.paper.getBoundingClientRect();
      return {x:(e.clientX-box.left)*this.state.w/box.width,y:(e.clientY-box.top)*this.state.h/box.height};
    }
    begin(e) {
      if(this.drag||e.button!==0)return;
      e.preventDefault();
      this.paper.focus({preventScroll:true});
      const p=this.position(e),s=this.state,corner=e.target.dataset.corner;
      if(!corner) {
        s.index=s.items.findLastIndex(item=>{
          const a=item.angle*tau/360,x=p.x-item.x-item.w/2,y=p.y-item.y-item.h/2;
          return Math.abs(x*Math.cos(a)+y*Math.sin(a))<=item.w/2 &&
            Math.abs(y*Math.cos(a)-x*Math.sin(a))<=item.h/2;
        });
      }
      this.refresh();
      if(!this.current)return;
      this.paper.setPointerCapture(e.pointerId);
      this.drag={id:e.pointerId,corner,p,origin:{...this.current},previous:this.snapshot()};
    }
    move(e) {
      const drag=this.drag;
      if(!drag||drag.id!==e.pointerId||!this.current)return;
      const {p,origin:o,corner}=drag,q=this.position(e),item=this.current;
      const dx=q.x-p.x,dy=q.y-p.y;
      if(!drag.changed&&Math.abs(dx)+Math.abs(dy)<.08)return;
      drag.changed=true;
      const snap=x=>el("snap").checked?Math.round(x/5)*5:x;
      if(!corner) {
        item.x=snap(o.x+dx);item.y=snap(o.y+dy);
      } else {
        const a=o.angle*tau/360,c=Math.cos(a),s=Math.sin(a);
        const sx=corner.endsWith("e")?1:-1,sy=corner.startsWith("s")?1:-1;
        let w=clamp(snap(o.w+sx*(c*dx+s*dy)),.1,2400);
        let h=clamp(snap(o.h+sy*(c*dy-s*dx)),.1,2400);
        if(o.lock) {
          const factor=clamp((w*o.w+h*o.h)/(o.w**2+o.h**2),.1/Math.min(o.w,o.h),2400/Math.max(o.w,o.h));
          w=o.w*factor; h=o.h*factor;
        }
        const vx=sx*(w-o.w),vy=sy*(h-o.h);
        item.x=o.x+(o.w-w+c*vx-s*vy)/2;
        item.y=o.y+(o.h-h+s*vx+c*vy)/2;
        item.w=w;item.h=h;
      }
      if(!drag.frame)drag.frame=requestAnimationFrame(()=>{
        drag.frame=0;
        this.inspect();
      });
    }
    key(e){
      if(!this.current||this.drag)return;
      const arrows={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
      if(arrows[e.key]) {
        e.preventDefault();
        const [x,y]=arrows[e.key],step=e.shiftKey?5:1;
        this.edit(()=>{this.current.x+=step*x;this.current.y+=step*y;});
      }else if(["Backspace","Delete"].includes(e.key)) {
        e.preventDefault();el("del").click();
      }else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="d") {
        e.preventDefault();el("copy").click();
      }
    }
    resize(paint=true){
      const board=el("board"),s=this.state;
      if(!board.clientWidth)return;
      const zoom=parseInt(el("zoom").value)||100;
      const scale=Math.min((board.clientWidth-44)/s.w,(board.clientHeight-44)/s.h)*zoom/100;
      this.paper.style.width=Math.max(1,s.w*scale)+"px";
      this.paper.style.height=Math.max(1,s.h*scale)+"px";
      const res=Math.min(4600/Math.max(s.w,s.h),Math.max(1.5,scale*2));
      const w=Math.max(1,Math.round(s.w*res)),h=Math.max(1,Math.round(s.h*res));
      if(this.surface.width!==w||this.surface.height!==h){this.surface.width=w;this.surface.height=h;}
      if(paint)this.draw();
    }
    draw(){
      const s=this.state,c=this.surface,ctx=c.getContext("2d");
      ctx.setTransform(c.width/s.w,0,0,c.height/s.h,0,0);
      ctx.fillStyle="white";ctx.fillRect(0,0,s.w,s.h);
      if(el("grid").checked){
        ctx.lineWidth=s.w/c.width;
        ctx.strokeStyle="#dcdcdc";
        ctx.beginPath();
        for(let i=5;i<s.w;i+=5){ctx.moveTo(i,0);ctx.lineTo(i,s.h);}
        for(let i=5;i<s.h;i+=5){ctx.moveTo(0,i);ctx.lineTo(s.w,i);}
        ctx.stroke();
      }
      for(const {asset,x,y,w,h,angle} of s.items){
        ctx.save();ctx.translate(x+w/2,y+h/2);ctx.rotate(angle*tau/360);
        ctx.drawImage(asset.img,-w/2,-h/2,w,h);ctx.restore();
      }
    }
    inspect(){
      const item=this.current,s=this.state,box=el("selection");
      box.hidden=el("properties").hidden=!item;
      if(item){
        Object.assign(box.style,{left:item.x/s.w*100+"%",top:item.y/s.h*100+"%",
          width:item.w/s.w*100+"%",height:item.h/s.h*100+"%",transform:"rotate("+item.angle+"deg)"});
        for(const key of ["x","y","w","h","angle"])set(key,item[key]);
        el("lock").checked=item.lock;
        el("native").hidden=!item.physical;
        put("selected",item.asset.name);
        el("bar-controls").hidden=!item.asset.count;
        if(item.asset.count){set("bars",item.asset.count);set("black",item.asset.duty*100);}
      }
      el("overflow").hidden=!s.items.some(i=>{
        const b=G.bounds(i);
        return b.x<-.001||b.y<-.001||b.right>s.w+.001||b.bottom>s.h+.001;
      });
      this.draw();
    }
    refresh(){
      const s=this.state;
      set("pw",s.w);set("ph",s.h);
      set("format",Object.keys(this.formats).find(k=>{
        const [w,h]=this.formats[k];return (w===s.w&&h===s.h)||(w===s.h&&h===s.w);
      })||"custom");
      put("paper-info",fmt(s.w)+" × "+fmt(s.h)+" mm");
      el("empty").hidden=!!s.items.length;
      el("up").disabled=!this.current||s.index===s.items.length-1;
      el("down").disabled=!this.current||s.index===0;
      el("layers").replaceChildren(...s.items.map((item,i)=>{
        const button=document.createElement("button");
        button.textContent=String(i+1).padStart(2,"0")+"    "+item.asset.name;
        button.setAttribute("aria-pressed",String(s.index===i));
        button.onclick=()=>{s.index=i;this.refresh();};
        return button;
      }).reverse());
      this.resize(false);
      this.inspect();
      this.host.controls();
    }
  }
  const scratchLeadMs=18;
  class Turntable extends Editor {
    constructor(host){
      super(host);
      this.d=G.disc();
      this.index=9;
      this.rpm=300;
      this.dir=1;
      this.rotation=0;this.ticket=0;
      this.spot=0;
      this.head=.125;
      this.running=false;
      this.ramp=null;
      this.damping=40;
      this.brakeMs=240;
      this.returnMs=360;
      this.wheel=el("wheel");
      this.cycles=new WeakMap();
      this.bind();
      this.rings=G.layout(this.d);
    }
    get size(){return [this.d.size,this.d.size];}
    get lane(){return this.d.rings[this.index];}
    get reader(){return this.rings[this.index];}
    get coasting(){return !this.running&&!!this.ramp;}
    snapshot(){
      return {d:{...this.d,rings:this.d.rings.map(r=>({...r}))},index:this.index,rpm:this.rpm,dir:this.dir};
    }
    restore(snapshot){this.freeze();Object.assign(this,snapshot);}
    art(){return G.discArt(this.d,el("guide").checked);}
    track(name){
      const track=this.host.bass.track;
      if(name==="current")return track.gray?{gray:track.gray.slice(),name:track.name,rate:track.rate,key:name}:null;
      return {gray:track.examples.get(name),rate:11025,name,key:name};
    }
    bindTrack(name) {
      const v=name==="bars"?null:this.track(name);
      if(name!=="bars"&&!v){this.host.notice(t("emptyVoice"));this.fields();return;}
      this.edit(()=>{
        this.lane.voice=v;
        if(v){
          this.lane.phase=0;
          if(!this.running&&!this.coasting)this.rotation=this.head;
          this.speed(60*v.rate/v.gray.length);
        }
      });
    }
    preset(name){
      this.edit(()=>{
        this.freeze();
        this.d=G.disc(name,this.d.size,this.d.bore);
        this.index=this.d.count-1;
        this.rotation=name==="voices"?this.head:0;
        if(name==="voices"){
          ["ThankYou","ILoveYou","Hello"].forEach((key,i)=>{
            const r=this.d.rings[i];
            r.voice=this.track(key); r.phase=0;r.fill=.86;
          });
          this.rpm=60*this.lane.voice.rate/this.lane.voice.gray.length;
        }else this.rpm=300;
        this.dir=1;
      });
    }
    bind(){
      for(const name of ["reference","fan","voices"])action(name,()=>this.preset(name));
      action("play",()=>this.toggle());
      action("reverse",()=>this.speed(this.rpm,-this.dir));
      for(const key of ["damping","brake","return"]){
        const prop=key==="damping"?key:key+"Ms";
        const update=n=>{
          const value=Math.round(n),changed=value!==this[prop];
          this[prop]=value;
          set(key,value);
          set(key+"-slider",value);
          if(changed&&key==="damping"&&this.coasting){
            // Only the friction changes, not the current groove or velocity.
            const at=Math.max(this.clock,this.since),rpm=this.liveRPM(at);
            this.freeze(at);
            this.coast(at,rpm);
          }
        };
        update(this[prop]);
        input(key,update);
        el(key+"-slider").oninput=e=>update(+e.target.value);
      }
      action("original",()=>this.speed(60*this.lane.voice.rate/this.lane.voice.gray.length));
      action("reduce",()=>this.edit(()=>{
        this.lane.voice=G.fitVoice(this.reader,parseInt(el("dpi").value),BarcoderOptics.resample);
      }));
      action("restore",()=>this.edit(()=>this.lane.voice=this.lane.voice.original));
      input("spot",n=>{this.spot=n;set("spot",n);this.sound();});
      el("rate").oninput=()=>this.speed(Math.pow(3600,Number(el("rate").value)/1000));
      input("rpm",n=>this.speed(n));
      this.wheel.closest(".p-deck").addEventListener("wheel",e=>{
        if(e.ctrlKey||e.metaKey||!e.deltaY||Math.abs(e.deltaX)>Math.abs(e.deltaY))return;
        e.preventDefault();
        // Normalise mouse notches and fractional trackpad movement. Equal
        // travel in the opposite direction restores the previous speed.
        const unit=e.deltaMode===1?1/3:e.deltaMode===2?1:1/100;
        const steps=clamp(-e.deltaY*unit,-6,6);
        this.speed(this.rpm*Math.pow(1.05,steps));
      },{passive:false});
      on("speeds",n=>n==="custom"?el("rpm").focus():this.speed(+n));
      el("volume").oninput=()=>{
        by("master-volume").value=el("volume").value;
        by("master-volume").dispatchEvent(new Event("input"));
      };
      const changeSize=(n,bore)=>{
        const factor=n/this.d.size;
        this.d.first*=factor; this.d.margin*=factor;this.d.size=n;
        if(bore!=null)this.d.bore=bore;
      };
      on("diameter",value=>{
        if(value==="custom")return el("size").focus();
        this.edit(()=>changeSize(+value,+value<=120?15:+value===340?8:7.2));
      });
      input("size",n=>this.edit(()=>changeSize(n)));
      for(const key of ["bore","count","margin","inner"])input(key,n=>this.edit(()=>{
        this.d[key==="inner"?"first":key]=n;
      }));
      for(const key of ["phase","width","duty","length","num"])input(key,n=>this.edit(()=>{
        const r=this.lane;
        if(key==="phase")r.phase=n;
        if(key==="width")r.fill=clamp(n/this.reader.pitch,.03,1);
        if(key==="num")r.count=Math.round(n);
        if(key==="length")r.duty=clamp(n*r.count/this.reader.span,.01,.99);
        if(key==="duty")r.duty=n/100;
      }));
      let sliding=false;
      el("num-slider").oninput=e=>{
        if(!sliding)this.remember();
        sliding=true;
        this.lane.count=+e.target.value;this.refresh();
      };
      el("num-slider").onchange=()=>sliding=false;
      action("all",()=>this.edit(()=>{
        for(const r of this.d.rings.slice(0,this.d.count)) {
          r.fill=this.lane.fill;
          if(!this.lane.voice&&!r.voice)r.duty=this.lane.duty;
        }
      }));
      on("source",name=>this.bindTrack(name));
      on("import",async()=>{
        const field=el("import"),file=field.files[0];
        if(!file)return;
        field.value="";
        const {bass}=this.host,track=bass.track,serial=track.serial+1;
        const lane=this.lane,revision=track.revision;
        await bass._loadAudioForBarcode(file);
        if(track.serial!==serial||lane!==this.lane||this.host.mode!=="disc")return;
        if(!track.gray||track.revision===revision)return this.host.notice(t("error"));
        this.bindTrack("current");
      });
      const compact=matchMedia("(max-width:940px),(pointer:coarse)");
      const gesture=mode=>{
        this.wheel.dataset.gesture=mode;
        for(const id of ["scratch","pick"])el(id).setAttribute("aria-pressed",String(mode===id));
        const hint=compact.matches&&mode==="scratch"?"hands":mode+"Hint";
        el("gesture-hint").dataset.press=hint;
        put("gesture-hint",t(hint));
        this.wheel.setAttribute("aria-label",t(mode));
      };
      compact.addEventListener("change",()=>gesture(this.wheel.dataset.gesture));
      for(const mode of ["scratch","pick"])action(mode,()=>gesture(mode));
      gesture("scratch");
      for(const id of ["lanes","pads"])this.bindPads(el(id));
      this.wheel.oncontextmenu=e=>e.preventDefault();
      this.wheel.onpointerdown=e=>{
        if(this.grip&&e.pointerType==="touch"&&this.second==null){
          e.preventDefault();
          this.second=e.pointerId;
          this.wheel.setPointerCapture(e.pointerId);
          this.secondFinger(e);
          return;
        }
        if(this.pointer!=null||e.button!==0)return;
        e.preventDefault();
        this.wheel.focus({preventScroll:true});
        this.wheel.setPointerCapture(e.pointerId);
        this.pointer=e.pointerId;
        const box=this.wheel.getBoundingClientRect(),p=this.position(e,box);
        const radius=(this.tip??this.reader.mid)/this.d.size,angle=this.head*tau;
        const distance=Math.hypot(p.x-radius*Math.sin(angle),p.y+radius*Math.cos(angle))*box.width;
        if(this.wheel.dataset.gesture==="pick"||distance<=(e.pointerType==="touch"?20:11)){
          this.pick(p);return;
        }
        this.beginScratch(p);
      };
      this.wheel.onpointermove=e=>{
        if(e.pointerId===this.second)return this.secondFinger(e);
        if(e.pointerId!==this.pointer)return;
        const box=this.wheel.getBoundingClientRect();
        if(!this.grip){this.pick(this.position(e,box));return;}
        const events=e.getCoalescedEvents?.();
        for(const point of events?.length?events:[e])this.scrub(this.position(point,box));
      };
      this.wheel.onpointerup=e=>{
        if(e.pointerId===this.second){this.second=null;return;}
        if(this.pointer!==e.pointerId)return;
        const p=this.position(e,this.wheel.getBoundingClientRect());
        if(this.grip)this.scrub(p);
        const tap=this.grip&&!this.running&&!this.grip.caught&&!this.grip.moved&&!this.grip.switched&&p.time-this.grip.start.time<220;
        this.endPointer(false,p.time);
        if(tap)this.pick(p);
      };
      this.wheel.onpointercancel=this.wheel.onlostpointercapture=e=>{
        if(this.second===e.pointerId)this.second=null;
        if(this.pointer===e.pointerId)this.endPointer(true);
      };
      this.wheel.onkeydown=e=>{
        if(e.key===" "){e.preventDefault();if(!e.repeat)this.toggle();}
        if(e.key==="ArrowUp"||e.key==="ArrowDown"){
          e.preventDefault();this.select(clamp(this.index+(e.key==="ArrowUp"?1:-1),0,this.d.count-1),true);
        }
      };
    }
    bindPads(grid){
      let id=null;
      const press=button=>{
        const pad=button?.closest("button[data-lane]");
        if(pad&&grid.contains(pad))this.select(+pad.dataset.lane,true);
      };
      grid.onpointerdown=e=>{
        if(id!=null||e.button!==0)return;
        e.preventDefault();
        grid.setPointerCapture(e.pointerId);
        id=e.pointerId;
        press(e.target);
      };
      grid.onpointermove=e=>{
        if(e.pointerId===id)press(document.elementFromPoint(e.clientX,e.clientY));
      };
      grid.onpointerup=grid.onpointercancel=grid.onlostpointercapture=e=>{
        if(e.pointerId===id)id=null;
      };
      grid.onclick=e=>{if(e.detail===0)press(e.target);};
      grid.oncontextmenu=e=>e.preventDefault();
    }
    secondFinger(e){
      if(!this.grip)return;
      const p=this.position(e,this.wheel.getBoundingClientRect());
      const i=G.hit(this.rings,Math.hypot(p.x,p.y)*this.d.size);
      if(i>=0)this.select(i,true);
    }
    showPads(grid,keys){
      const cols=this.d.count<=5?this.d.count:keys?5:Math.ceil(this.d.count/Math.ceil(this.d.count/6));
      grid.style.gridTemplateColumns="repeat("+cols+",minmax(0,1fr))";
      while(grid.childElementCount>this.d.count)grid.lastChild.remove();
      this.rings.forEach((lane,i)=>{
        let b=grid.children[i];
        if(!b){
          b=document.createElement("button");
          b.type="button";
          b.dataset.lane=i;
          b.textContent=String(i+1).padStart(2,"0");
          if(keys){
            const kbd=document.createElement("kbd");
            kbd.textContent=G.ringKeys[i];
            b.append(kbd);
            b.setAttribute("aria-keyshortcuts",G.ringKeys[i]);
          }
          grid.append(b);
        }
        b.title=lane.voice?.name || lane.count+" ×";
        b.setAttribute("aria-pressed",String(!this.gap&&i===this.index));
      });
    }
    position(e,box){
      return {x:(e.clientX-box.left)/box.width-.5,y:(e.clientY-box.top)/box.height-.5,
        time:e.timeStamp,width:box.width};
    }
    pick(p){
      const head=this.head;
      this.head=mod(Math.atan2(p.x,-p.y)/tau);
      this.tip=Math.min(this.d.size/2,Math.hypot(p.x,p.y)*this.d.size);
      const i=G.hit(this.rings,this.tip);
      // A radial move within the same ring has not changed the audio phase.
      if(!this.gap&&i===this.index&&head===this.head){
        if(!this.running)this.draw();
        return;
      }
      this.select(i);
    }
    beginScratch(p){
      const now=this.clock,speed=this.liveRPM(now),caught=this.coasting;
      this.freeze(now);
      const grip=this.grip={start:p,prev:p,position:this.rotation,rpm:0,last:0,travel:0,caught};
      if(this.running){
        this.ramp=G.spinRamp(this.rotation,now,speed,0,this.rpm,this.brakeMs,Math.hypot(p.x,p.y));
      }
      this.wheel.dataset.grip="";
      // Unlock within the pointer gesture, including the first touch on iOS.
      root.__barcoderUnlock().then(()=>{
        if(this.grip===grip&&!this.ramp&&!grip.needle)this.connectNeedle();
      }).catch(()=>this.host.notice(t("error")));
      this.sound();
      if(!this.running)this.animate();
    }
    connectNeedle(){
      const g=this.grip,player=this.host.bass.player;
      if(!g)return;
      // Join the next ring to the last queued sample, even when several
      // keyboard changes arrive within a single audio scheduling interval.
      const tail=g.needle?.end||0;
      g.needle?.stop(!player.enabled);
      g.needle=null;
      if(this.gap||!player.ready||!player.enabled)return;
      const read=G.circularReader(this.loopBuffer(1).getChannelData(0));
      g.needle=new BarcoderOptics.Needle(player.ctx,player.master,read,
        {x:g.position-this.head,y:0,time:g.prev.time},{gain:1,highpass:18,lookahead:scratchLeadMs/1000});
      g.needle.end=tail;
    }
    scrub(p){
      const g=this.grip;
      if(!g.moved){
        if(Math.hypot(p.x-g.start.x,p.y-g.start.y)*p.width<2)return;
        g.moved=true;
        if(this.ramp){
          // An intentional drag grips the record. Spend only the needle's
          // existing audio lookahead on the last slip under the finger.
          const now=this.clock,speed=this.ramp.speed(now);
          this.freeze(now);
          if(speed){
            this.ramp=G.spinRamp(this.rotation,now,speed,0,Math.abs(speed),scratchLeadMs,.35);
            this.sound();
            this.freeze(this.ramp.end);
          }
          g.position=this.rotation;
          g.prev={...g.prev,time:Math.max(g.prev.time,p.time-1000/60)};
          this.connectNeedle();
        }
      }
      let delta=G.scratchStep(g.prev,p),dt=p.time-g.prev.time;
      if(delta&&this.gap)this.select(this.index,true);
      g.prev=p;
      if(!delta)return;
      // Retain whole turns for sound. Wrapping the input before interpolating
      // would play almost a full revolution backwards at the twelve mark.
      g.position+=delta;
      this.rotation=mod(g.position);
      g.needle?.move({x:g.position-this.head,y:0,time:p.time});
      if(!this.running){
        // Accumulate subpixel travel only for the release estimate. A tiny
        // backwards twitch on lift shouldn't turn a forward throw around.
        g.travel=(dt>75?0:g.travel)+delta;
        if(Math.abs(g.travel)*tau*Math.hypot(p.x,p.y)*p.width<1)return;
        delta=g.travel;
        g.travel=0;
        dt=p.time-(g.last||g.start.time);
      }
      const rpm=60000*delta/(dt>85?1000/60:Math.max(dt,1));
      // Estimate momentum for release, never smooth the actual scratch path.
      const blend=p.time-g.last>75||g.rpm*rpm<=0?1:1-Math.exp(-Math.max(dt,1)/28);
      g.rpm+=(rpm-g.rpm)*blend;
      g.last=p.time;
    }
    handRPM(time){
      const g=this.grip;
      // A stationary hand absorbs momentum. A pause before lifting must
      // not fling the disc at the speed of an earlier stroke.
      return clamp(g.rpm,-3600,3600)*clamp((75-(time-g.last))/55,0,1);
    }
    coast(at,speed){
      this.since=at;
      this.ramp=G.freeSpin(this.rotation,at,speed,this.damping);
      this.sound();
      if(!this.ramp)cancelAnimationFrame(this.frame);
      this.readout(this.liveRPM());
      this.draw();
    }
    endPointer(cancel=false,time=performance.now()){
      const id=this.pointer;
      this.pointer=null;
      this.second=null;
      if(id!=null&&this.wheel.hasPointerCapture(id))this.wheel.releasePointerCapture(id);
      const g=this.grip;
      if(!g)return;
      const now=this.clock;
      const speed=this.ramp?this.ramp.speed(now):this.handRPM(time);
      if(this.ramp)this.freeze(now);
      this.grip=null;
      delete this.wheel.dataset.grip;
      g.needle?.stop(cancel);
      // Finish queued hand motion before either kind of release.
      const at=Math.max(now,cancel?0:g.needle?.end||0);
      if(!this.running){
        const fling=!cancel&&g.moved&&Math.abs(speed)>=3;
        this.coastTail=fling&&at>now&&this.damping<100?g.needle:null;
        return this.coast(at,fling?speed:0);
      }
      this.since=at;
      if(!cancel)this.ramp=G.spinRamp(this.rotation,at,speed,this.dir*this.rpm,this.rpm,this.returnMs);
      this.sound();
      this.transport();
      this.draw();
    }
    select(i,center=false) {
      const old=this.index,wasGap=this.gap;
      if(center&&!wasGap&&old===i&&this.tip==null)return;
      if(this.grip)this.grip.switched=true;
      this.gap=i<0;
      if(!this.gap)this.index=i;
      if(center)this.tip=null;
      this.sound();
      if(old!==this.index||wasGap!==this.gap)this.fields();
      if(!this.running&&!this.grip)this.draw();
    }
    // Unwrapped time is measured on the audio clock. Rebase before changing
    // direction or RPM, never by counting animation frames.
    get clock(){return this.host.bass.player.ctx?.currentTime||0;}
    liveRPM(now=this.clock){
      if(this.ramp)return this.ramp.speed(now);
      if(this.grip)return this.handRPM(performance.now());
      return this.running?this.dir*this.rpm:0;
    }
    turn(now=this.clock){
      if(this.ramp)return mod(this.ramp.angle(now));
      if(!this.running||this.grip)return this.rotation;
      return mod(this.rotation+Math.max(0,now-this.since)*this.dir*this.rpm/60);
    }
    freeze(now=this.clock){
      if(!this.running&&!this.ramp)return;
      // A very fast catch may arrive before the last queued hand stroke ends.
      if(this.coasting&&now<this.since)this.coastTail?.stop(true);
      this.rotation=this.turn(now);
      this.since=now;
      this.ramp=null;
    }
    speed(n,dir=this.dir){
      const now=this.clock,speed=this.liveRPM(now);
      const returning=this.running&&!this.grip&&this.ramp&&now<this.ramp.end;
      const reversed=dir!==this.dir;
      if(this.running&&!this.grip)this.freeze(Math.max(now,this.since||0));
      this.dir=dir;
      this.rpm=clamp(n,.1,3600);
      if(returning)this.ramp=G.spinRamp(this.rotation,this.since,speed,dir*this.rpm,this.rpm,this.returnMs);
      this.transport();
      if(this.running&&!this.grip){
        if(returning||reversed)this.sound();
        else if(this.node)this.node.src.playbackRate.value=this.node.src.buffer.duration*this.rpm/60;
      }
      if(this.running)this.blurred=this.movingImage();
    }
    async toggle(){
      if(this.running){this.stop();return;}
      if(this.grip)this.endPointer(true);
      const ticket=++this.ticket;
      try {
        const ctx=await root.__barcoderUnlock();
        if(this.host.mode!=="disc"||ticket!==this.ticket)return;
        const now=ctx.currentTime;
        if(this.coasting){
          const speed=this.liveRPM(now);
          this.freeze(now);
          this.ramp=G.spinRamp(this.rotation,now,speed,this.dir*this.rpm,this.rpm,this.returnMs);
        }
        this.running=true;
        this.since=now;
        this.sound();
        this.blurred=this.movingImage();
        this.transport();
        if(!this.grip)this.animate();
      }catch{this.stop();this.host.notice(t("error"));}
    }
    stop(){
      this.ticket=(this.ticket||0)+1;
      if(!this.running&&!this.ramp&&!this.grip&&this.pointer==null)return;
      this.freeze();this.running=false;
      this.endPointer(true);
      cancelAnimationFrame(this.frame);
      this.silence();
      this.transport();
      this.draw();
    }
    silence(){
      if(!this.node)return;
      const {src,slip,gain,chunks}=this.node;
      const now=gain.context.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0,now,.002);
      // Also cancel the loop queued to start at the end of a return.
      src?.stop(now+.018);
      slip?.stop(now+.018);
      chunks?.forEach(chunk=>chunk.stop(now+.018));
      this.node=null;
    }
    loopBuffer(dir){
      const {reader,spot}=this,ctx=this.host.bass.player.ctx;
      // Keep the original full-length PCM for both directions. Each layout
      // creates new reader objects, so edits cannot reuse a stale waveform.
      let cache=this.cycles.get(reader);
      if(!cache||cache.spot!==spot||cache.ctx!==ctx){
        cache={spot,ctx};
        this.cycles.set(reader,cache);
      }
      if(!cache[dir]){
        const pcm=G.revolution(reader,dir,spot);
        const buffer=ctx.createBuffer(1,pcm.length,ctx.sampleRate);
        buffer.copyToChannel(pcm,0);
        cache[dir]=buffer;
      }
      return cache[dir];
    }
    coastSound(player){
      // Long throws can last many revolutions. Keep two short, contiguous
      // blocks queued on the audio clock instead of rendering the entire
      // throw on pointerup. Each block samples the same signed angle as draw().
      const ctx=player.ctx,rate=ctx.sampleRate,ramp=this.ramp,head=this.head;
      const read=G.circularReader(this.loopBuffer(1).getChannelData(0));
      const start=Math.max(ramp.start,ctx.currentTime);
      const frames=Math.round((ramp.end-start)*rate);
      if(frames<=0)return this.silence();
      const hp=ctx.createBiquadFilter(),gain=ctx.createGain();
      hp.type="highpass";hp.frequency.value=18;hp.Q.value=-3;
      gain.gain.value=0;
      const chunks=new Set(),node={gain,chunks};
      let cursor=0;
      const queue=()=>{
        // Skip any elapsed frames after a long main-thread stall.
        const first=Math.max(cursor,Math.round((ctx.currentTime-start)*rate));
        if(first>=frames)return;
        cursor=Math.min(frames,first+Math.round(.32*rate));
        const clip=ctx.createBuffer(1,cursor-first,rate),data=clip.getChannelData(0);
        for(let i=0;i<data.length;i++)data[i]=read(ramp.angle(start+(first+i)/rate)-head);
        const part=ctx.createBufferSource();
        part.buffer=clip;
        part.connect(hp);
        part.onended=()=>{
          part.disconnect();
          chunks.delete(part);
          if(this.node===node)queue();
          if(!chunks.size){
            hp.disconnect();gain.disconnect();
            if(this.node===node)this.node=null;
          }
        };
        const at=start+first/rate,when=Math.max(at,ctx.currentTime);
        if(when>=at+clip.duration){part.disconnect();return;}
        chunks.add(part);
        part.start(when,when-at);
      };
      queue();
      this.silence();
      if(!chunks.size)return;
      this.node=node;
      hp.connect(gain).connect(player.master);
      const at=Math.max(start,ctx.currentTime);
      gain.gain.setTargetAtTime(1,at,.002);
      gain.gain.setTargetAtTime(0,Math.max(at,ramp.end-.006),.001);
      queue();
    }
    sound(){
      const player=this.host.bass.player;
      if(this.grip&&!this.ramp){
        this.silence();
        return this.connectNeedle();
      }
      if(this.coasting&&!this.gap&&player.enabled&&player.ready)return this.coastSound(player);
      if(!this.running||this.gap||!player.enabled)return this.silence();
      const ctx=player.ctx,dir=this.dir,buf=this.loopBuffer(dir);
      const at=Math.max(ctx.currentTime,this.since),ramp=this.ramp;
      const frames=ramp?Math.max(0,Math.round((ramp.end-at)*ctx.sampleRate)):0;
      if(this.grip&&!frames)return this.silence();
      const gain=ctx.createGain(),hp=ctx.createBiquadFilter();
      hp.type="highpass";hp.frequency.value=18;hp.Q.value=-3;
      gain.gain.value=0;
      const node={gain};
      if(frames){
        // Read the full original ring at each audio sample, including the
        // sign change on a backspin. No frame timers or stepped rate updates.
        const read=G.circularReader(buf.getChannelData(0));
        const slip=node.slip=ctx.createBufferSource();
        const clip=ctx.createBuffer(1,frames,ctx.sampleRate),data=clip.getChannelData(0);
        for(let i=0;i<frames;i++){
          data[i]=read((ramp.angle(at+i/ctx.sampleRate)-this.head)*dir);
        }
        slip.buffer=clip;
        slip.connect(hp);
      }
      if(!this.grip){
        const src=node.src=ctx.createBufferSource();
        src.buffer=buf;src.loop=true;
        src.playbackRate.value=buf.duration*this.rpm/60;
        src.connect(hp);
      }
      // A long ramp can take several audio blocks to prepare on a phone.
      // Keep the previous sound until ready, then skip elapsed samples so
      // the new buffer ends at the exact handoff to the steady loop.
      this.silence();
      hp.connect(gain).connect(player.master);
      const start=Math.max(at,ctx.currentTime),join=at+frames/ctx.sampleRate;
      if(start<join){
        node.slip.start(start,start-at);
      }else if(node.slip){
        node.slip.disconnect();
        node.slip=null;
      }
      if(node.src){
        const steady=Math.max(start,join);
        node.src.start(steady,mod((this.turn(steady)-this.head)*dir)*buf.duration);
      }
      const last=node.src||node.slip;
      const cleanup=()=>{
        node.src?.disconnect();node.slip?.disconnect();hp.disconnect();gain.disconnect();
        if(this.node===node)this.node=null;
      };
      if(!last)return cleanup();
      this.node=node;
      last.onended=cleanup;
      gain.gain.setTargetAtTime(1,start,.002);
      if(this.grip)gain.gain.setTargetAtTime(0,Math.max(start,join-.006),.001);
    }
    animate(){
      // A catch or motor start can take over an already animating free spin.
      cancelAnimationFrame(this.frame);
      if(!this.running&&!this.grip&&!this.ramp)return;
      this.draw();
      if(this.running||this.grip||this.ramp)this.frame=requestAnimationFrame(()=>this.animate());
    }
    movingImage(){
      // Reuse the sampled artwork. Only high-frequency regular rings need
      // motion averaging, even when changing RPM continuously.
      const n=this.image.width;
      if(!this.rings.some(r=>!r.voice&&r.count*this.rpm>360))return this.image;
      this.motion ||= canvas(n,n);
      const ctx=this.motion.getContext("2d");
      ctx.clearRect(0,0,n,n);ctx.drawImage(this.image,0,0);
      this.averageRings(ctx,n,this.rpm);
      return this.motion;
    }
    averageRings(ctx,n,rpm){
      const scale=n/this.d.size;
      for(const r of this.rings){
        if(r.voice||r.count*rpm<=360)continue;
        const gray=Math.round(255*(1-r.duty));
        const alpha=clamp((r.count*rpm/60-6)/16,0,1);
        ctx.beginPath();ctx.arc(n/2,n/2,r.mid*scale,0,tau);
        ctx.lineWidth=r.height*scale+1;
        ctx.strokeStyle="rgba("+gray+","+gray+","+gray+","+alpha+")";ctx.stroke();
      }
    }
    render(){
      const n=1400,c=canvas(n,n),ctx=c.getContext("2d"),scale=n/this.d.size;
      ctx.translate(n/2,n/2);ctx.scale(scale,scale);
      const circle=(r,color)=>{
        ctx.beginPath();ctx.arc(0,0,r,0,tau);
        ctx.fillStyle=color;ctx.fill();
      };
      circle(this.d.size/2,"white");
      const rings=G.layout(this.d);
      for(const r of rings) {
        if(r.voice)continue;
        ctx.fillStyle="black";
        for(let i=0;i<r.count;i++){
          const a=(r.phase/360+i/r.count-.25)*tau,b=a+tau*r.duty/r.count;
          ctx.beginPath();ctx.arc(0,0,r.outer,a,b);ctx.arc(0,0,r.inner,b,a,true);ctx.closePath();ctx.fill();
        }
      }
      if(rings.some(r=>r.voice)){
        const pixels=ctx.getImageData(0,0,n,n),px=pixels.data;
        const lookup=new Array(n*2);
        for(const r of rings)if(r.voice){
          for(let at=Math.round(r.inner*scale*2);at<r.outer*scale*2;at++)lookup[at]=r;
        }
        for(let y=-n/2;y<n/2;y++)for(let x=-n/2;x<n/2;x++){
          const r=lookup[Math.floor(2*Math.sqrt(x*x+y*y))];
          if(!r)continue;
          const v=G.level(r,Math.atan2(x,-y)/tau);
          const at=((y+n/2)*n+x+n/2)*4;
          px[at]=px[at+1]=px[at+2]=v;
        }
        ctx.putImageData(pixels,0,0);
      }
      if(el("guide").checked){
        ctx.strokeStyle="#777";ctx.lineWidth=.1;
        for(const rad of [this.d.size/2-.05,this.d.bore/2]) {
          ctx.beginPath();ctx.arc(0,0,rad,0,tau);ctx.stroke();
        }
      }
      return c;
    }
    drawPlatter(angle,r,speed){
      const c=this.wheel,ctx=c.getContext("2d"),n=c.width;
      ctx.clearRect(0,0,n,n);
      ctx.save();ctx.translate(n/2,n/2);
      ctx.save();ctx.rotate(tau*angle);
      ctx.drawImage(this.running&&!this.grip&&!this.ramp?this.blurred:this.image,-n/2,-n/2);
      if(this.ramp){
        // The rings are concentric. Overlay just their instantaneous
        // anti-flicker strokes without rebuilding the large disc texture.
        ctx.save();ctx.translate(-n/2,-n/2);
        this.averageRings(ctx,n,Math.abs(speed));
        ctx.restore();
      }
      ctx.fillStyle="#151515";
      ctx.fillRect(-3,-n/2,6,22);
      ctx.restore();
      const hole=n*this.d.bore/(2*this.d.size);
      ctx.beginPath();ctx.arc(0,0,hole,0,tau);ctx.fillStyle="#e7e7e5";ctx.fill();
      if(hole>4){ctx.strokeStyle="#aaa";ctx.lineWidth=2;ctx.stroke();}
      ctx.rotate(this.head*tau);
      const pos=(this.tip??r.mid)*n/this.d.size;
      ctx.strokeStyle="#ff3024";ctx.lineWidth=3;
      ctx.beginPath();ctx.moveTo(0,-n/2);ctx.lineTo(0,-pos);ctx.stroke();
      ctx.fillStyle="#ff3024";ctx.shadowColor="#ff3024";ctx.shadowBlur=20;
      ctx.beginPath();ctx.arc(0,-pos,14,0,tau);ctx.fill();
      ctx.shadowBlur=0;ctx.fillStyle="#fff";
      ctx.beginPath();ctx.arc(0,-pos,5,0,tau);ctx.fill();
      ctx.restore();
      if(this.grip){
        const g=this.grip,p=g.prev;
        ctx.beginPath();ctx.arc((.5+p.x)*n,(.5+p.y)*n,32,0,tau);
        ctx.strokeStyle="white";ctx.lineWidth=10;ctx.stroke();
        ctx.strokeStyle="#111";ctx.lineWidth=5;ctx.stroke();
      }
    }
    draw(){
      const now=this.clock,ramp=this.ramp,g=this.grip,r=this.reader;
      if(this.coastTail&&now>=this.coastTail.end)this.coastTail=null;
      const angle=this.turn(now),speed=this.liveRPM(now);
      if(ramp&&!g&&now>=ramp.end)this.freeze(now);
      // Reuse the pixels only for a stationary hand. Every new position is
      // drawn directly at the original 1400 x 1400 resolution.
      if(!g||g.angle!==angle||g.painted!==g.prev||g.reader!==r||g.tip!==this.tip){
        this.drawPlatter(angle,r,speed);
        if(g){g.painted=g.prev;g.angle=angle;g.reader=r;g.tip=this.tip;}
      }
      if(g||ramp)this.readout(speed);
      const p=el("wave"),w=p.getContext("2d");
      w.clearRect(0,0,p.width,p.height);
      w.beginPath();w.strokeStyle="#161616";w.lineWidth=2;
      // A held, braked platter has finished its sound buffer. Keep showing
      // the silent meter until release instead of the printed ring preview.
      const live=g?.needle||this.node||ramp;
      if(live){
        const meter=this.host.bass.player.meter;
        this.signal ||= new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(this.signal);
      }
      for(let i=0;i<p.width;i++){
        const sample=live?this.signal[Math.floor(i*this.signal.length/p.width)]:
          this.gap?0:(G.level(r,this.head-angle-this.dir*i/(p.width*(r.voice?r.voice.gray.length/256:1)))/255-.5)*.6;
        w.lineTo(i,p.height*(.5-sample));
      }
      w.stroke();
    }
    transport(){
      set("rpm",this.rpm);
      set("rate",1000*Math.log(Math.max(1,this.rpm))/Math.log(3600));
      set("speeds",[...el("speeds").options].find(o=>Math.abs(+o.value-this.rpm)<.00001)?.value||"custom");
      el("reverse").setAttribute("aria-pressed",String(this.dir<0));
      el("play").firstChild.dataset.press=this.running?"stop":"start";
      el("play").firstChild.textContent=t(this.running?"stop":"start");
      el("play").setAttribute("aria-pressed",String(this.running));
      // The pitch shown when editing a stopped disc previews the motor setting.
      this.readout(this.running||this.grip||this.ramp?this.liveRPM():this.dir*this.rpm);
    }
    readout(speed){
      const rpm=Math.abs(speed);
      const shown=this.running||this.grip||this.ramp ? +rpm.toFixed(this.grip||this.ramp?1:2) : 0;
      put("speed-read",(!shown?"":speed>0?"↻ ":"↺ ")+shown);
      const r=this.reader;
      put("tone",this.gap?t("gap"):r.voice?
        (rpm*r.voice.gray.length/(60*r.voice.rate)).toFixed(2)+" ×":
        +(r.count*rpm/60).toFixed(2)+" Hz");
    }
    fields(){
      const r=this.reader;
      put("ring-read",this.gap?"—":String(this.index+1).padStart(2,"0"));
      this.showPads(el("lanes"),true);
      this.showPads(el("pads"),false);
      set("source",r.voice?.key||"bars");
      set("num",r.count);set("num-slider",r.count);
      set("phase",r.phase);set("duty",r.duty*100);
      set("length",r.length);set("width",r.height);
      el("width").max=r.pitch;el("width").step="any";
      el("length").max=.99*r.span/r.count;el("length").step="any";
      el("regular").hidden=el("arc-field").hidden=!!r.voice;
      el("voice-meta").hidden=!r.voice;
      if(r.voice){
        const need=Math.ceil(25.4*r.voice.gray.length/(tau*r.inner));
        put("clip",r.voice.name);
        put("sampling",r.voice.gray.length+" px · "+t("required")+" "+need+" dpi");
        const dpi=parseInt(el("dpi").value);
        el("sampling").classList.toggle("p-warning",need>dpi);
        el("reduce").hidden=el("adapt").hidden=need<=dpi;
        el("restore").hidden=!r.voice.original;
        el("reduce").firstChild.textContent=t("reduce")+" · "+dpi+" DPI";
      }
      this.transport();
    }
    refresh(){
      G.validate(this.d);
      this.index=clamp(this.index,0,this.d.count-1);
      this.rings=G.layout(this.d);
      this.gap=false;this.tip=null;
      for(const key of ["size","bore","count","margin"])set(key,this.d[key]);
      set("inner",this.d.first);
      set("spot",this.spot);
      set("diameter",[80,120,175,300,340].includes(this.d.size)?this.d.size:"custom");
      for(const name of ["reference","fan","voices"])el(name).setAttribute("aria-pressed",String(name===this.d.template));
      put("dia-read",fmt(this.d.size)+" mm");
      set("volume",by("master-volume").value);
      this.fields();
      this.image=this.render();
      if(this.running)this.blurred=this.movingImage();
      this.draw();
      this.sound();
      this.host.controls();
    }
  }
  class Workshop {
    constructor(bass,bridge){
      this.bass=bass;this.bridge=bridge;
      this.panel=by("workshop");
      this.panel.innerHTML=html;
      this.sheet=new Sheet(this);
      this.disc=new Turntable(this);
      this.translate();
      action("focus",()=>this.focus(!document.body.classList.contains("disc-focus")));
      action("back",()=>this.editor.undo(false));
      action("next",()=>this.editor.undo(true));
      on("dpi",()=>{this.controls();if(this.mode==="disc")this.disc.fields();});
      on("guide",()=>this.disc.refresh());
      for(const format of ["svg","png","print","tiles"])action(format,()=>this.export(format));
      action("to-sheet",()=>this.send("sheet",()=>this.sheet.addDisc()));
      by("score-to-sheet").onclick=()=>this.send("sheet",()=>this.sheet.addScore());
      by("track-to-sheet").onclick=()=>this.send("sheet",()=>this.sheet.addTrack());
      by("track-to-disc").onclick=()=>this.send("disc",()=>this.disc.bindTrack("current"));
      by("bass-audio-on").addEventListener("change",()=>{
        if(this.mode==="disc")this.disc.sound();
      });
      const stop=()=>this.disc.stop();
      window.addEventListener("blur",stop);
      window.addEventListener("pagehide",stop);
      document.addEventListener("visibilitychange",()=>{if(document.hidden)stop();});
      window.addEventListener("keydown",e=>{
        if(!this.active||by("manual").open)return;
        if(e.key==="Escape"){
          stop();
          if(document.body.classList.contains("disc-focus"))this.focus(false);
        }
        if(this.mode==="disc"&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.isComposing&&
           !e.target.isContentEditable&&!e.target.matches?.("textarea,select,input:not([type=radio]):not([type=checkbox]):not([type=range])")){
          const i=G.keyRing(e.code,this.disc.d.count);
          if(i>=0){
            e.preventDefault();
            if(!e.repeat)this.disc.select(i,true);
            return;
          }
        }
        if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
        if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"){
          e.preventDefault();this.editor.undo(e.shiftKey);
        }else if(this.mode==="sheet")this.sheet.key(e);
      });
    }
    focus(enabled){
      this.bass.setFocus("disc-focus",enabled);
    }
    translate(){
      document.querySelectorAll("[data-press]").forEach(node=>node.textContent=t(node.dataset.press));
      this.disc.wheel.setAttribute("aria-label",t(this.disc.wheel.dataset.gesture));
      el("focus").title=BarcoderI18n.t("ui.focus");
      el("focus").setAttribute("aria-label",el("focus").title);
      for(const node of this.panel.querySelectorAll("[data-i18n]"))node.textContent=BarcoderI18n.t(node.dataset.i18n);
      if(this.active)this.editor.refresh();
    }
    show(mode){
      this.disc.stop();
      if(document.body.classList.contains("disc-focus"))this.focus(false);
      this.mode=mode;
      this.active=mode==="sheet"||mode==="disc";
      this.panel.hidden=!this.active;
      by("panel-bass").hidden=this.active;
      if(!this.active){
        this.bass.visualKey="";
        return;
      }
      this.bass.setFocus("focus",false);
      document.querySelector('[name="bass-play-mode"][value="'+mode+'"]').checked=true;
      this.panel.dataset.mode=mode;
      this.editor=this[mode];
      this.editor.refresh();
      window.scrollTo({top:0});
    }
    send(mode,fn){
      this.bass._setBarcodeType(mode);
      try{fn();}catch{this.notice(t("error"));}
    }
    notice(message){
      clearTimeout(this.toast);
      el("message").textContent=message;
      this.toast=setTimeout(()=>put("message",""),4500);
    }
    controls(){
      if(!this.active)return;
      const editor=this.editor;
      const [w,h]=editor.size;
      el("back").disabled=!editor.back.length;
      el("next").disabled=!editor.next.length;
      const size=G.printSize(w,h,parseInt(el("dpi").value));
      put("pixels",size.width+" × "+size.height+" px");
      el("pixels").classList.toggle("p-warning",!size.valid);
      const empty=this.mode==="sheet"&&!this.sheet.state.items.length;
      const {nx,ny}=G.tiles(w,h);
      el("tiles").hidden=nx*ny===1||(this.mode==="sheet"&&Math.min(w,h)===210&&Math.max(w,h)===297);
      el("tiles").firstChild.textContent=t("tiles")+" × "+nx*ny;
      for(const k of ["png","svg","print","tiles","perform"])el(k).disabled=empty||this.busy;
    }
    tilePages(mount,image,plan) {
      const {width,height,nx,ny,tw,th,overlap}=plan;
      mount.classList.add("tiles");
      for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
        const page=document.createElement("section"),clip=document.createElement("div");
        page.style.width=width+"mm";
        page.style.height=(height-.5)+"mm";
        const label=document.createElement("p");
        label.textContent="X "+(x+1)+"/"+nx+"    Y "+(y+1)+"/"+ny+"    ↔ "+overlap+" mm    100%";
        clip.style.width=tw+"mm";clip.style.height=th+"mm";
        const copy=image.cloneNode();
        copy.style.left=-x*(tw-overlap)+"mm";
        copy.style.top=-y*(th-overlap)+"mm";
        clip.append(copy);
        page.append(clip,label);
        mount.append(page);
      }
    }
    async export(format) {
      if(this.busy)return;
      const editor=this.editor,[w,h]=editor.size,mode=this.mode;
      const dpi=parseInt(el("dpi").value);
      const size=G.printSize(w,h,dpi);
      if(format==="png"&&!size.valid)return this.notice(t("big"));
      const name="Barcoder-"+mode+"-"+fmt(w)+"x"+fmt(h)+"mm";
      this.disc.stop();
      this.busy=true;this.controls();
      let url;
      try {
        const raw=G.svg(w,h,editor.art());
        if(format==="svg")return download(new Blob([raw],{type:"image/svg+xml"}),name+".svg");
        let width=size.width,height=size.height;
        if(format==="perform"){
          const scale=Math.min(3600/w,12000/h,Math.sqrt(24e6/(w*h)));
          width=Math.max(1,Math.round(w*scale));height=Math.max(1,Math.round(h*scale));
        }
        const sized=raw.replace('width="'+fmt(w)+'mm" height="'+fmt(h)+'mm"',
          'width="'+width+'" height="'+height+'"');
        const printing=format==="print"||format==="tiles";
        url=URL.createObjectURL(new Blob([printing?raw:sized],{type:"image/svg+xml"}));
        const image=await decode(url);
        if(printing){
          const mount=document.createElement("div"),style=document.createElement("style");
          mount.id="p-hardcopy";
          const plan=format==="tiles"?G.tiles(w,h):null;
          const [pw,ph]=plan?[plan.width,plan.height]:mode==="sheet"?[w,h]:w<=190?[210,297]:w<=277?[297,420]:[w+20,h+50];
          style.textContent="@media print { @page {size:"+pw+"mm "+ph+"mm; margin:0} }";
          image.style.width=w+"mm";image.style.height=h+"mm";
          mount.append(style);
          if(plan)this.tilePages(mount,image,plan);
          else mount.append(image);
          if(!plan&&mode==="disc"){
            const rule=document.createElement("span");
            rule.textContent="50 mm";mount.append(rule);
          }
          document.body.append(mount);
          document.body.classList.add("printing-press");
          const cleanup=()=>{
            window.removeEventListener("afterprint",cleanup);
            mount.remove();
            document.body.classList.remove("printing-press");
          };
          window.addEventListener("afterprint",cleanup);
          try{
            if(plan)await Promise.all([...mount.querySelectorAll("img")].map(img=>img.decode()));
            window.print();
          }catch(err){cleanup();throw err;}
          return;
        }
        if(format==="perform"){
          if(this.mode!==mode)return;
          const b=this.bass;
          b.imageTicket++;b.imageVersion++;b.imageReader=null;
          b.customImage=image;b.imageScrollY=0;b.imageName=name;
          b._setBarcodeType("image");
          by("bass-image-name").textContent=name;
          window.scrollTo({top:0});
          return;
        }
        const img=canvas(width,height),ctx=img.getContext("2d");
        ctx.fillStyle="white";ctx.fillRect(0,0,width,height);
        ctx.drawImage(image,0,0,width,height);
        download(await BarcoderOptics.printPNG(img,dpi),name+"-"+dpi+"dpi.png");
      }catch(error){
        console.error(error);
        this.notice(t("error"));
      }finally{
        if(url)URL.revokeObjectURL(url);
        this.busy=false;this.controls();
      }
    }
  }
  root.BarcoderWorkshop=Workshop;
})(globalThis);
