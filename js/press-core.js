/* All layout lengths are millimetres. Angles start at 12 o'clock, clockwise.
   Rings follow the inside-out slot model of the FanHarp editor. */
(function(root) {
  "use strict";
  const tau = Math.PI*2, mod = x => x-Math.floor(x);
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const fmt = n => +n.toFixed(5);
  const reference = [1,2,3,4,5,6,9,10,12,18];
  const phases = [330,83.33333,76.66667,40,63.33333,56.66667,10,7.33333,6.66667,10];
  const fan = [24,27,30,32,36,40,45,48];
  const ringKeys="12345QWERTASDFGZXCVB6789";
  function keyRing(code,count) {
    if(!/^(Key[A-Z]|Digit[1-9])$/.test(code))return -1;
    const index=ringKeys.indexOf(code.at(-1));
    return index<count?index:-1;
  }

  function ring(i, template="reference") {
    const harp=template==="fan";
    const count=(harp?fan:reference)[i] || 24+i*2;
    const offset=harp ? ([0,0,0,2,0,1,0,0][i]||0)*120/count : (phases[i]||0);
    return {count, phase:offset, duty:harp?1/3:.5, fill:harp?.8:2/3, voice:null};
  }

  function disc(template="reference", size=120, bore=15) {
    const n=template==="fan"?8:template==="voices"?3:10;
    // The reference's visible tracks span 34–92% of the radius, including
    // half a stripe at both ends. The slot boundaries lie just beyond them.
    const d={template,size,bore,count:n,first:size*(template==="fan"?.2:.165), margin:size*.035,
      rings:Array.from({length:24},(_,i)=>ring(i,template))};
    return validate(d);
  }

  function validate(d) {
    d.size=clamp(d.size,40,420);
    d.count=clamp(Math.round(d.count),1,24);
    d.bore=clamp(d.bore,0,d.size*.7);
    const min=d.bore/2+1, max=d.size/2-Math.max(2,d.count*.18);
    d.margin=clamp(d.margin,.25,Math.max(.25,max-min));
    d.first=clamp(d.first,min,Math.max(min,max-d.margin));
    return d;
  }

  function layout(d) {
    const pitch=(d.size/2-d.first-d.margin)/d.count;
    return d.rings.slice(0,d.count).map((r,i)=>{
      const mid=d.first+(i+.5)*pitch, height=r.fill*pitch;
      const span=tau*mid;
      return {...r,i,mid,pitch,span,height,inner:mid-height/2,outer:mid+height/2,
        length:span*r.duty/r.count};
    });
  }

  function hit(rings,radius) {
    return rings.findIndex(r=>radius>=r.inner && radius<=r.outer);
  }

  // A stationary sensor at angle h sees disc angle (h - rotation).
  // Gray columns run counterclockwise so a clockwise platter reads forward.
  function level(r,angle) {
    const local=angle-r.phase/360;
    if (!r.voice) return mod(local*r.count)<r.duty ? 0:255;
    const a=r.voice.gray;
    return a[Math.min(a.length-1,Math.floor(mod(-local)*a.length))];
  }

  // Approximate a finite optical spot by integrating a tangential window.
  // Wrap the integral at the seam instead of fading both ends to zero.
  function integrate(pcm,width) {
    if(width<=1)return pcm;
    const n=pcm.length,sums=new Float64Array(n+1);
    for(let i=0;i<n;i++)sums[i+1]=sums[i]+pcm[i];
    const integral=x=>{
      const turns=Math.floor(x/n),p=x-turns*n,i=Math.floor(p);
      return turns*sums[n]+sums[i]+((sums[i+1]-sums[i])||0)*(p-i);
    };
    for(let i=0;i<n;i++){
      const x=i+.5;
      pcm[i]=(integral(x+width/2)-integral(x-width/2))/width;
    }
    return pcm;
  }
  function revolution(r,dir,spot=0) {
    const n=r.voice ? r.voice.gray.length : r.count*128;
    const pcm=new Float32Array(n);
    let sum=0;
    for(let i=0;i<n;i++) {
      pcm[i]=level(r,-dir*(i+.5)/n)/127.5-1;
      sum+=pcm[i];
    }
    const dc=sum/n;
    for(let i=0;i<n;i++) pcm[i]=(pcm[i]-dc)*.34;
    return integrate(pcm,n*spot/r.span);
  }

  // Positions are turns, measured clockwise from noon. Use the short arc
  // across the seam and ignore ill-defined movement through the spindle.
  function scratchStep(a,b) {
    const dx=b.x-a.x,dy=b.y-a.y;
    const t=clamp(-(a.x*dx+a.y*dy)/(dx*dx+dy*dy||1),0,1);
    if(Math.hypot(a.x+t*dx,a.y+t*dy)<.05)return 0;
    return Math.atan2(a.x*b.y-a.y*b.x,a.x*b.x+a.y*b.y)/tau;
  }

  // Signed RPM, turns and AudioContext seconds. The time controls describe
  // a full change between rest and nominal RPM. A finger acting farther
  // from the spindle exerts more torque (reference radius = 70% of rim).
  function spinRamp(angle,start,from,to,nominal,ms,radius) {
    const braking=radius!=null;
    const leverage=braking ? .35/clamp(radius,.2,.5) : 1;
    const duration=ms*.001*leverage*Math.min(2,Math.abs(to-from)/nominal);
    if(!(duration>=.001))return null;
    // Approximate friction by nearly constant torque. The motor tapers
    // more strongly as it approaches its set point. Integrate exactly so
    // even a reversal between display frames follows the same audio path.
    const k=braking ? .35 : .85,delta=to-from;
    const end=start+duration;
    return {
      start,end,
      speed(time){
        if(time>=end)return to;
        const u=Math.max(0,time-start)/duration;
        return from+delta*u*(1+k*(1-u));
      },
      angle(time){
        const u=clamp((time-start)/duration,0,1);
        const travel=from*u+delta*u*u*((1+k)/2-k*u/3);
        return angle+(duration*travel+Math.max(0,time-end)*to)/60;
      }
    };
  }

  // A free platter has both bearing friction and speed-dependent drag.
  // Integrate d|rpm|/dt = -k * (|rpm| + friction) only until rest. This
  // leaves a finite stopping distance even at the lightest setting.
  function freeSpin(angle,start,from,damping) {
    if(!from||damping>=100)return null;
    const k=.18+.63*damping/(100-damping),friction=60;
    const sign=Math.sign(from),initial=Math.abs(from);
    const duration=Math.log1p(initial/friction)/k,end=start+duration;
    if(duration<.001)return null;
    return {
      start,end,
      speed(time){
        if(time<=start)return from;
        if(time>=end)return 0;
        return sign*Math.max(0,(initial+friction)*Math.exp(-k*(time-start))-friction);
      },
      angle(time){
        const t=clamp(time-start,0,duration);
        const travel=-(initial+friction)*Math.expm1(-k*t)/k-friction*t;
        return angle+sign*travel/60;
      }
    };
  }
  function circularReader(pcm) {
    return turns=>{
      const p=mod(turns)*pcm.length;
      const i=Math.floor(p),a=pcm[i%pcm.length],b=pcm[(i+1)%pcm.length];
      return a+(b-a)*(p-i);
    };
  }

  function capacity(r,dpi) {
    return Math.max(1,Math.floor(tau*r.inner*dpi/25.4));
  }
  function fitVoice(r,dpi,resample) {
    const voice=r.voice,original=voice.original||voice;
    const limit=capacity(r,dpi);
    if(original.gray.length<=limit)return original;
    // Filter before reducing the column count. Keep original duration and
    // mean density so playback speed and gray balance do not drift.
    const source=original.gray;
    const mean=source.reduce((a,b)=>a+b,0)/source.length;
    const signal=resample(source,source.length,limit).audio;
    const gray=Uint8Array.from(signal,x=>clamp(Math.round(x+mean),0,255));
    return {...original,original,gray,rate:original.rate*limit/source.length};
  }

  function point(radius,t) {
    return fmt(radius*Math.sin(tau*t))+" "+fmt(-radius*Math.cos(tau*t));
  }
  function sector(r,a,b,flat=false) {
    const big=b-a>.5 ? 1:0;
    const arc=(rad,t,s)=>flat?"L"+point(rad,t):
      "A"+fmt(rad)+" "+fmt(rad)+" 0 "+big+" "+s+" "+point(rad,t);
    return "M"+point(r.inner,a)+"L"+point(r.outer,a)+arc(r.outer,b,1)+
      "L"+point(r.inner,b)+arc(r.inner,a,0)+"Z";
  }
  function paths(r) {
    const start=r.phase/360;
    if (!r.voice) {
      let s="";
      for(let j=0;j<r.count;j++)s+=sector(r,start+j/r.count,start+(j+r.duty)/r.count);
      return '<path d="'+s+'"/>';
    }
    // Group by gray value to avoid one DOM element per audio sample.
    const a=r.voice.gray,n=a.length, groups=Array(256).fill("");
    for(let i=0;i<n;i++) {
      if (a[i]===255) continue;
      if(n===1) {
        groups[a[i]]=sector(r,0,.5)+sector(r,.5,1);
      } else groups[a[i]]+=sector(r,start-(i+1)/n,start-i/n,n>=1024);
    }
    return '<g shape-rendering="crispEdges">'+groups.map((s,i)=>
      s?'<path fill="#'+i.toString(16).padStart(2,"0").repeat(3)+'" d="'+s+'"/>':"").join("")+'</g>';
  }
  function discArt(d,guides=true) {
    const radius=d.size/2;
    const circle=r=>'<circle r="'+fmt(r)+'"/>';
    return '<g transform="translate('+fmt(radius)+' '+fmt(radius)+')"><g fill="white">'+
      circle(radius)+'</g><g fill="black">'+layout(d).map(paths).join("")+'</g>'+
      (guides?'<g fill="none" stroke="#555" stroke-width=".1">'+circle(radius-.05)+
        (d.bore?circle(d.bore/2):'<path d="M-1 0H1M0 -1V1"/>')+'</g>':"")+'</g>';
  }
  function svg(w,h,body) {
    return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="'+
      fmt(w)+'mm" height="'+fmt(h)+'mm" viewBox="0 0 '+fmt(w)+' '+fmt(h)+'">'+body+'</svg>';
  }
  function transform(item) {
    const {x,y,w,h,angle}=item;
    return 'translate('+fmt(x+w/2)+' '+fmt(y+h/2)+') rotate('+fmt(angle)+') translate('+fmt(-w/2)+' '+fmt(-h/2)+')';
  }
  function sheetArt(state) {
    return '<rect width="100%" height="100%" fill="#fff"/>'+state.items.map(item=>{
      const {asset,w,h}=item;
      const content=asset.body?'<g transform="scale('+w/asset.w+' '+h/asset.h+')">'+asset.body+'</g>':
        '<image width="'+fmt(w)+'" height="'+fmt(h)+'" preserveAspectRatio="none" xlink:href="'+asset.url+'"/>';
      return '<g transform="'+transform(item)+'">'+content+'</g>';
    }).join("");
  }

  function bounds(item) {
    const t=item.angle*tau/360,c=Math.abs(Math.cos(t)),s=Math.abs(Math.sin(t));
    const width=c*item.w+s*item.h,height=s*item.w+c*item.h;
    const x=item.x+(item.w-width)/2,y=item.y+(item.h-height)/2;
    return {x,y,right:x+width,bottom:y+height,width,height};
  }
  function printSize(w,h,dpi) {
    const width=Math.max(1,Math.round(w*dpi/25.4)),height=Math.max(1,Math.round(h*dpi/25.4));
    return {width,height,valid:width<=16384&&height<=16384&&width*height<=48e6};
  }
  // Centre equal-size tiles on each sheet. Five millimetres of duplicated
  // artwork between neighbours let a paper edge overlap the next sheet.
  function tiles(w,h) {
    const overlap=5;
    function plan(width,height) {
      const count=(n,space)=>Math.max(1,Math.ceil((n-overlap)/(space-overlap)));
      const nx=count(w,width-20),ny=count(h,height-30);
      return {width,height,nx,ny,overlap,
        tw:(w+(nx-1)*overlap)/nx,th:(h+(ny-1)*overlap)/ny};
    }
    const a=plan(210,297),b=plan(297,210);
    return a.nx*a.ny<=b.nx*b.ny?a:b;
  }
  const api={tau,mod,clamp,fmt,ring,disc,validate,layout,hit,level,revolution,fitVoice,capacity,
    scratchStep,spinRamp,freeSpin,circularReader,ringKeys,keyRing,
    paths,discArt,svg,transform,sheetArt,bounds,printSize,tiles};
  if(typeof module!=="undefined")module.exports=api;
  else root.PressCore=api;
})(globalThis);
