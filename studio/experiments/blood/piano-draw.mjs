// Blood produces the visible note rectangles and hit regions. Reuse the
// browser host's text shaping and high DPI canvases for the dense timeline.
export const names=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
export const noteName=n=>names[n%12]+(Math.floor(n/12)-1);
export const timbre={epiano:'Keys',felt:'Felt upright',bass:'Bass',kit:'Drums',texel:'Texel'};
const palette=['#5cdbb8','#baa6ff','#fbb166','#fd819f','#7dc4ff','#ff9877','#e6da86','#e2a1ff'];
export const color=i=>palette[i%palette.length];
export const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x));
const black=n=>[1,3,6,8,10].includes(n%12);
const kit={36:'Kick',38:'Snare',39:'Clap',42:'Hi-hat',46:'Open hat',49:'Crash',51:'Ride'};
const patterns=[['',4,7],['m',3,7],['dim',3,6],['aug',4,8],['sus4',5,7],['sus2',2,7]];

// Label only unambiguous simultaneous triads. Never infer a chord from a
// melody crossing three different pitches in the course of a beat.
export function chord(pitches) {
  if (pitches.size!==3) return '';
  const matches=[];
  for (const root of pitches) for (const [suffix,a,b] of patterns)
    if (pitches.has((root+a)%12)&&pitches.has((root+b)%12)) matches.push(names[root]+suffix);
  return matches.length===1?matches[0]:'';
}

function pen(canvas) {
  const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(2,devicePixelRatio||1);
  const x=Math.round(w*dpr),y=Math.round(h*dpr);
  if (canvas.width!==x || canvas.height!==y) {canvas.width=x;canvas.height=y;}
  const ctx=canvas.getContext('2d');
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.textBaseline='middle';
  ctx.font='11px ui-monospace,monospace';
  return ctx;
}

export function geometry(canvas,top,first,span) {
  const small=canvas.clientWidth<440,left=small?43:61;
  const row=small?17:18,ruler=38;
  const width=clamp(canvas.clientWidth-left,1,8192);
  const rows=clamp(Math.floor((canvas.clientHeight-ruler-68)/row),1,128);
  const base=ruler+rows*row,strip=clamp(canvas.clientHeight-base-8,1,512);
  return {top:clamp(top,rows-1,127),rows,row,ruler,left,width,base,strip,first,span,
    x:tick=>left+Math.round((tick-first)*width/span)};
}

function gridLines(g,map,ppq,division) {
  const lines=[];
  for (const bar of map.bars) {
    if (bar.end<=g.first || bar.start>=g.first+g.span) continue;
    function mark(tick,type,number) {
      if (tick<g.first || tick>=bar.end || tick>=g.first+g.span) return;
      lines.push({x:g.x(tick),type,number});
    }
    const cell=ppq/(division||4),width=g.width/g.span;
    if (cell*width>=6) {
      for (let i=1;i*cell<bar.width;i++) {
        const tick=bar.start+Math.round(i*cell);
        if (tick>bar.start && (i*cell)%bar.beat) mark(tick,'cell');
      }
    }
    if (width*bar.beat>=9) {
      for (let n=1;n<bar.meter.numerator;n++) {
        const tick=bar.start+Math.round(n*bar.beat);
        if (tick>bar.start) mark(tick,'beat',width*bar.beat>52?n+1:undefined);
      }
    }
    mark(bar.start,'bar',bar.index+1);
  }
  return lines.sort((a,b)=>a.x-b.x);
}

function background(ctx,g,lines,drums,loop) {
  const {rows,row,ruler,left,width,top,base,first,span,x}=g;
  ctx.fillStyle='#12151b';ctx.fillRect(0,0,width+left,base+g.strip+8);
  for (let i=0;i<rows;i++) {
    const pitch=top-i,y=ruler+i*row,dark=black(pitch),root=pitch%12===0;
    ctx.fillStyle=root?'#252f3b':dark?'#181b23':'#1e222c';
    ctx.fillRect(left,y,width,row-1);
    ctx.fillStyle=dark?'#262c38':'#c7cdd7';
    ctx.fillRect(0,y,left-1,row-1);
    if (root||drums&&kit[pitch]||!dark&&width>440) {
      ctx.fillStyle=dark?'#f0f5fa':'#212836';
      ctx.fillText(drums&&kit[pitch]||noteName(pitch),5,y+row/2,left-9);
    }
  }
  ctx.fillStyle='#202630';ctx.fillRect(0,0,width+left,ruler-1);
  let last=-100;
  ctx.save();ctx.beginPath();ctx.rect(left,0,width,base);ctx.clip();
  for (const {x:a,type,number} of lines) {
    const bar=type==='bar';
    ctx.fillStyle=bar?'#657080':type==='beat'?'#39414f':'#2b303b';
    ctx.fillRect(a,type==='cell'?ruler:0,1,base);
    if (number && a+4>last+32) {
      ctx.fillStyle=bar?'#eef0f7':'#949eaf';
      ctx.fillText(bar?String(number):'· '+number,a+5,10);
      last=a;
    }
  }
  if (loop) {
    ctx.fillStyle='#e9b768';ctx.fillRect(x(loop[0]),0,x(loop[1])-x(loop[0]),3);
  }
  ctx.restore();
}

function overview(canvas,project,lane,g,ticks) {
  const ctx=pen(canvas),w=canvas.clientWidth,h=canvas.clientHeight;
  const scale=w/ticks,band=(h-8)/project.tracks.length;
  ctx.fillStyle='#12151b';ctx.fillRect(0,0,w,h);
  for (const [i,t] of project.tracks.entries()) {
    ctx.fillStyle=color(i);ctx.globalAlpha=t.muted ? .18 : i===lane ? 1 : .55;
    for (const e of t.events) {
      const y=4+band*(i+1-(e.pitch+8)/144);
      ctx.fillRect(Math.floor(e.start*scale),Math.floor(y),Math.max(1,e.duration*scale-.5),clamp(band/8,1,3));
    }
  }
  ctx.globalAlpha=1;
  const start=g.first*scale,size=g.span*scale;
  ctx.fillStyle='#d6ebff17';ctx.fillRect(start,0,size,h);
  ctx.strokeStyle='#91a5b8';ctx.strokeRect(start+.5,.5,Math.max(size-1,1),h-1);
}

// The track overview uses the same time scale as the editor. Fit pitch per
// instrument so a bass part and a high lead can both use the whole lane.
function stackTrack(ctx,ui,t,i,grid,band,marks,lane,lines) {
  const {left,width,ruler}=grid;
  const origin=ruler+(i%4)*band;
  let low=127,high=0;
  for (const n of t.events) {low=Math.min(low,n.pitch);high=Math.max(high,n.pitch);}
  const rows=clamp(high-low+5,14,128);
  const top=clamp(Math.ceil((low+high+rows-1)/2),rows-1,127);
  const unit=(band-25)/rows;
  ctx.fillStyle=i===lane?'#222b35':'#191d25';
  ctx.fillRect(0,origin,left+width,band-1);
  ctx.fillStyle=color(i);
  ctx.fillRect(0,origin,3,band-1);
  ctx.fillText(String(i+1).padStart(2,'0')+'  '+(t.name||timbre[t.instrument])+(t.muted?' · muted':''),8,origin+10,width+left-16);
  for (let n=0;n<rows;n++) {
    const pitch=top-n,y=origin+20+n*unit;
    ctx.fillStyle=black(pitch)?'#303845':'#aeb9c8';
    ctx.fillRect(6,y,black(pitch)?left*.52:left-10,Math.max(.7,unit-.4));
    if (pitch%12===0) {
      ctx.fillStyle='#3a4654';ctx.fillRect(left,y,width,1);
    }
  }
  for (const {x,type} of lines) {
    if (type==='cell') continue;
    ctx.fillStyle=type==='beat'?'#2a313c':'#465261';
    ctx.fillRect(x,origin+18,1,band-19);
  }
  ctx.fillStyle=color(i);
  ui.layout(t.events,0,t.events.length,{...grid,top,rows,row:1},(id,dx,dy,w)=>{
    const n=t.events[id],a=left+dx,y=origin+20+dy*unit,h=clamp(unit-.6,2,10);
    ctx.globalAlpha=t.muted ? .25 : .5+n.velocity/254;
    ctx.fillRect(a,y,w,h);
    marks.push({id,a,y,w,h,lane:i});
  });
  ctx.globalAlpha=1;
}

export function drawRoll(canvas,mini,ui,state) {
  const {project,lane,selected,grid,division,ghosts,control,loop,stacked}=state;
  const {left,width,row,ruler,base,strip,x}=grid;
  const track=project.tracks[lane],ctx=pen(canvas),marks=[],chords=new Map();
  const lines=gridLines(grid,state.map,project.ppq,division);
  background(ctx,grid,lines,track.instrument==='kit',loop);
  ctx.fillStyle='#9ba9bb';ctx.fillText('Bar',6,11);ctx.fillText('Chord',6,27);
  ctx.fillText(control<0?'Vel':'CC',6,base+16);
  ctx.fillStyle='#313947';ctx.fillRect(left,base+strip/2,width,1);
  ctx.fillRect(left,base+strip,width,1);
  ctx.save();ctx.beginPath();ctx.rect(left,0,width,canvas.clientHeight);ctx.clip();
  function layer(t,i,front) {
    if (t.instrument!=='kit'&&!t.muted) for (const e of t.events) {
      if (e.start<grid.first || e.start>=grid.first+grid.span) continue;
      const set=chords.get(e.start)??new Set();
      set.add((e.pitch+t.transpose+12)%12);
      chords.set(e.start,set);
    }
    if (stacked||(!front&&(!ghosts||t.muted))) return;
    ui.layout(t.events,0,t.events.length,grid,(id,dx,dy,w,v)=>{
      const n=t.events[id],a=left+dx,y=ruler+dy+1,active=front&&selected.has(id);
      const ink=color(i);
      ctx.globalAlpha=front?(active?1:.47+n.velocity/240):.24;
      ctx.fillStyle=ink;
      ctx.beginPath();ctx.roundRect(a,y,w,row-3,Math.min(w/2,3));ctx.fill();
      ctx.globalAlpha=1;
      if (!front) return;
      if (active) {
        ctx.strokeStyle='#ffffff';ctx.lineWidth=1.5;ctx.stroke();ctx.lineWidth=1;
        if (w>13) {ctx.fillStyle='#152331';ctx.fillRect(a+w-5,y+3,2,row-9);}
      }
      if (w>=33) {
        ctx.fillStyle='#0e1c24';ctx.fillText(t.instrument==='kit'&&kit[n.pitch]||noteName(n.pitch),a+4,y+(row-3)/2,w-12);
      }
      const end=base+strip-v;
      marks.push({id,a,y,w,end});
      if (control<0&&dx>=0) {
        ctx.fillStyle=active?'white':ink;
        ctx.fillRect(a,end,active?3:2,v);
        ctx.beginPath();ctx.arc(a+1,end,3,0,Math.PI*2);ctx.fill();
      }
    });
  }
  for (const [i,t] of project.tracks.entries()) if (i!==lane) layer(t,i,false);
  layer(track,lane,true);
  ctx.fillStyle='#e2cd95';
  let last=-100;
  for (const tick of [...chords.keys()].sort((a,b)=>a-b)) {
    const label=chord(chords.get(tick));
    if (label && x(tick)>last+37) {last=x(tick);ctx.fillText(label,last+4,27);}
  }
  const points=[];
  if (!stacked&&control>=0) {
    const max=control===128?16383:127;
    ctx.strokeStyle=color(lane);ctx.fillStyle=color(lane);
    let prev;
    for (const [id,c] of (track.controls??[]).entries()) {
      if (c.controller!==control) continue;
      const point={id,a:x(c.tick),y:base+strip-c.value*(strip-4)/max};
      if (prev) {
        ctx.beginPath();ctx.moveTo(prev.a,prev.y);ctx.lineTo(point.a,prev.y);
        ctx.lineTo(point.a,point.y);ctx.stroke();
      }
      if (point.a>=left && point.a<=left+width) {
        ctx.beginPath();ctx.arc(point.a,point.y,4,0,Math.PI*2);ctx.fill();
        points.push(point);
      }
      prev=point;
      if (prev.a>left+width) break;
    }
    if (prev&&prev.a<left+width) ctx.fillRect(prev.a,prev.y,left+width-prev.a,1);
  }
  ctx.restore();
  const page=Math.floor(lane/4)*4;
  const count=Math.min(4,project.tracks.length-page);
  const band=(canvas.clientHeight-ruler)/count;
  if (stacked) for (let i=page;i<page+count;i++)
    stackTrack(ctx,ui,project.tracks[i],i,grid,band,marks,lane,lines);
  overview(mini,project,lane,grid,state.map.ticks);
  return {marks,points,page,band};
}
