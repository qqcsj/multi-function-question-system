/* A continuous ribbon in 3D, projected onto a lightweight 2D canvas. */
(() => {
  const scenes = new Map();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0, last = 0, elapsed = 0;
  function draw(canvas, seconds) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = rect.width, h = rect.height;
    if (canvas.width !== Math.round(w*dpr) || canvas.height !== Math.round(h*dpr)) {
      canvas.width = Math.round(w*dpr); canvas.height = Math.round(h*dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,w,h);
    const small=Boolean(canvas.closest('.side-voice'));
    const cx=w*.5,cy=h*.49,radius=Math.min(w,h)*.46;
    const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
    const endFade=u=>smooth(0,.16,u)*smooth(0,.16,1-u);
    const palette=[[156,239,199],[112,207,169],[129,216,211]];
    const color=(position,shine=0)=>{
      const t=Math.max(0,Math.min(1,position))*2,i=Math.min(1,Math.floor(t)),f=t-i;
      return palette[i].map((c,k)=>Math.round((c*(1-f)+palette[i+1][k]*f)*(1-shine)+245*shine));
    };
    const rgba=(rgb,a)=>`rgba(${rgb.join(',')},${a})`;
    const level=.62+.38*Math.pow(.5+.5*Math.cos(seconds*.75),1.3);
    const scale=(small?w*.49:radius*1.11)*(.94+.06*level);
    const phase=seconds*1.45+.15*Math.sin(seconds*1.45);
    if(!small) {
      // Back shell and ground reflection. The glass foreground is drawn LAST.
      ctx.save();ctx.translate(cx,cy+radius*.98);ctx.scale(1,.14);
      const shadow=ctx.createRadialGradient(0,0,0,0,0,radius*.85);
      shadow.addColorStop(0,'rgba(67,111,109,.14)');shadow.addColorStop(1,'rgba(67,111,109,0)');
      ctx.fillStyle=shadow;ctx.fillRect(-radius,-radius,radius*2,radius*2);ctx.restore();
      const shell=ctx.createRadialGradient(cx-radius*.4,cy-radius*.48,0,cx,cy,radius);
      shell.addColorStop(0,'rgba(255,255,255,.55)');shell.addColorStop(.4,'rgba(241,252,248,.42)');
      shell.addColorStop(.74,'rgba(209,229,241,.38)');shell.addColorStop(.93,'rgba(181,218,214,.30)');shell.addColorStop(1,'rgba(225,243,239,.25)');
      ctx.beginPath();ctx.arc(cx,cy,radius,0,Math.PI*2);ctx.fillStyle=shell;ctx.fill();
      ctx.save();ctx.beginPath();ctx.arc(cx,cy,radius-.5,0,Math.PI*2);ctx.clip();
      const ambient=ctx.createRadialGradient(cx+radius*.42,cy-radius*.05,0,cx+radius*.3,cy,radius);
      ambient.addColorStop(0,'rgba(172,179,245,.13)');ambient.addColorStop(1,'rgba(172,179,245,0)');
      ctx.fillStyle=ambient;ctx.fillRect(cx-radius,cy-radius,2*radius,2*radius);
    }
    const strips=[],lines=64,steps=96;
    for(let j=0;j<=lines;j++) {
      const v=j/lines*2-1,points=[];let depth=0;
      for(let k=0;k<=steps;k++) {
        const u=k/steps,x=u*2-1;
        // Broad ends + progressive strand phase prevent all strands sharing one pinch point.
        const envelope=(.24+.76*Math.pow(Math.sin(Math.PI*u),.6))*(1-.13*x);
        const turn=phase+x*2.05+v*.58;
        const localY=.43*envelope*v*level,localZ=.17*envelope*(1-v*v)*level;
        const travel=x*3.1-phase*1.5+v*.48;
        const y=localY*Math.cos(turn)-localZ*Math.sin(turn)+.16*level*envelope*Math.sin(travel);
        const z=localY*Math.sin(turn)+localZ*Math.cos(turn)+.035*v;
        const yaw=.12*Math.sin(phase*.5),tilt=-.218+.035*Math.sin(seconds*.7);
        const rx=x*Math.cos(yaw)+z*Math.sin(yaw),rz=-x*Math.sin(yaw)+z*Math.cos(yaw),perspective=2.7/(2.7-rz);
        points.push([cx+(rx*Math.cos(tilt)-y*Math.sin(tilt))*scale*perspective,cy+(y*Math.cos(tilt)+rx*Math.sin(tilt))*scale*perspective,rz,turn]);depth+=rz;
      }
      strips.push({points,depth:depth/(steps+1),j});
    }
    const shape=new Path2D();
    strips[0].points.forEach(([x,y],i)=>i?shape.lineTo(x,y):shape.moveTo(x,y));
    [...strips[lines].points].reverse().forEach(([x,y])=>shape.lineTo(x,y));shape.closePath();
    const shadow=ctx.createLinearGradient(cx-scale,cy,cx+scale,cy);
    shadow.addColorStop(0,'rgba(33,137,119,0)');shadow.addColorStop(.35,'rgba(33,137,119,.10)');shadow.addColorStop(.7,'rgba(39,130,151,.12)');shadow.addColorStop(1,'rgba(39,130,151,0)');
    ctx.save();ctx.translate(0,small?5:12);ctx.filter=`blur(${small?5:12}px)`;ctx.fillStyle=shadow;ctx.fill(shape);ctx.restore();
    const surface=ctx.createLinearGradient(cx-scale,cy+scale*.2,cx+scale,cy-scale*.2);
    for(let n=0;n<=24;n++) {
      const u=n/24,turn=phase+(u*2-1)*2.05,light=.5+.5*Math.cos(turn-.5);
      surface.addColorStop(u,rgba(color(u,light*.14),endFade(u)*(.12+.12*(1-light))));
    }
    ctx.save();ctx.filter=`blur(${small?1:2}px)`;ctx.fillStyle=surface;ctx.fill(shape);ctx.restore();
    // High saturation soft underglow lets translucent strands blend into one silk surface.
    ctx.save();ctx.globalAlpha=.25;ctx.fillStyle=surface;ctx.filter=`blur(${small?4:9}px)`;ctx.fill(shape);ctx.restore();
    strips.sort((a,b)=>a.depth-b.depth);
    for(const strip of strips) {
      const front=Math.max(0,Math.min(1,(strip.depth+.4)/.8));
      const rim=Math.exp(-Math.min(strip.j,lines-strip.j)/2.3);
      const baseAlpha=.09+.48*rim;
      const inkAt=n=>{
        const u=n/steps,t=strip.points[n][3];
        const face=smooth(.24,.85,Math.abs(Math.cos(t)));
        const shine=Math.pow(Math.max(0,Math.cos(t-.45)),10)*.22;
        return rgba(color(u*.85+strip.j/lines*.15,shine),baseAlpha*(.65+.35*front)*face*endFade(u));
      };
      for(let k=0;k<steps;k+=4) {
        const u=(k+2)/steps,t=strip.points[k+2][3];
        if(endFade(u)*smooth(.24,.85,Math.abs(Math.cos(t)))<.015)continue;
        ctx.beginPath();for(let n=k;n<=k+4;n++){const [x,y]=strip.points[n];n===k?ctx.moveTo(x,y):ctx.lineTo(x,y);}
        const a=strip.points[k],b=strip.points[k+4],ink=ctx.createLinearGradient(a[0],a[1],b[0],b[1]);
        ink.addColorStop(0,inkAt(k));ink.addColorStop(1,inkAt(k+4));ctx.strokeStyle=ink;ctx.lineWidth=small?.55:.65+.12*rim;ctx.stroke();
      }
    }
    if(!small) {
      // Foreground glass: highlights cover parts of the ribbon to place it inside the sphere.
      for(const [x,y,size,alpha] of [[-.58,-.65,.80,.30],[.65,.63,.58,.26]]) {
        const shine=ctx.createRadialGradient(cx+x*radius,cy+y*radius,0,cx+x*radius,cy+y*radius,radius*size);
        shine.addColorStop(0,`rgba(255,255,255,${alpha})`);shine.addColorStop(1,'rgba(255,255,255,0)');ctx.fillStyle=shine;ctx.fillRect(cx-radius,cy-radius,radius*2,radius*2);
      }
      const rim=ctx.createRadialGradient(cx,cy,radius*.78,cx,cy,radius);
      rim.addColorStop(0,'rgba(240,255,252,0)');rim.addColorStop(.65,'rgba(240,255,252,.04)');rim.addColorStop(1,'rgba(245,255,251,.18)');
      ctx.beginPath();ctx.arc(cx,cy,radius,0,Math.PI*2);ctx.fillStyle=rim;ctx.fill();
      ctx.restore();
      ctx.save();ctx.filter='blur(3px)';ctx.lineWidth=1;ctx.strokeStyle='rgba(245,255,251,.22)';
      ctx.beginPath();ctx.arc(cx,cy,radius-1,Math.PI*1.06,Math.PI*1.58);ctx.stroke();
      ctx.beginPath();ctx.arc(cx,cy,radius-1,Math.PI*.06,Math.PI*.43);ctx.stroke();ctx.restore();
    }
  }
  function animate(now) {
    frame=0;
    if (document.hidden) {last=0;return;}
    if (last && now-last<32) {frame=requestAnimationFrame(animate);return;}
    const dt=last?Math.min(now-last,100):0;last=now;elapsed+=dt/1000;
    for(const [canvas,visible] of scenes) {
      if(!canvas.isConnected){scenes.delete(canvas);observer.unobserve(canvas);continue;}
      if(visible) draw(canvas,reduced.matches?2:elapsed);
    }
    if(!reduced.matches && [...scenes.values()].some(Boolean)) frame=requestAnimationFrame(animate);
  }
  function wake() {if(!frame && !document.hidden) frame=requestAnimationFrame(animate);}
  const observer=new IntersectionObserver(entries=>{
    for(const e of entries) scenes.set(e.target,e.isIntersecting);
    wake();
  });
  window.mountVoiceScenes=()=>{
    for(const canvas of document.querySelectorAll('canvas.spatial-wave')) {
      if(scenes.has(canvas))continue;
      scenes.set(canvas,true);observer.observe(canvas);draw(canvas,2);
    }
    wake();
  };
  reduced.addEventListener('change',wake);
  document.addEventListener('visibilitychange',wake);
  window.addEventListener('resize',wake);
  window.mountVoiceScenes();
})();
