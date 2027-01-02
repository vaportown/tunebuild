import {asRoll,rollTrack,MAX_TRACKS} from './project/roll.mjs';
import {removeLane} from './project/timeline.mjs';
import {barsThrough,clock} from './project/clock.mjs';
import {timingEditor} from './timing-editor.mjs';
import {timeline} from './timeline.mjs';
import {clamp,color,noteName,geometry,drawRoll,timbre} from './piano-draw.mjs';

export function pianoRoll({get,ui,commit,focus,seek,report}) {
  const canvas=get('piano'),mini=get('overview'),lanes=get('lanes');
  const mode=get('editor'),line=get('playline'),scroll=get('pan-time');
  let raw,p,map,lane=0,bar=0,first=0,span=0,top=70,selected=new Set(),cursor=0,loop;
  let grid,hit,drag,loopBar,follow=-1,view='roll',ghosts=true;
  const track=()=>p.tracks[lane];
  const end=()=>map.ticks;
  const current=()=>selected.values().next().value??-1;
  const control=()=>Number(get('expression').value);
  const division=()=>Number(get('resolution').value);
  const step=()=>Math.max(1,Math.round(p.ppq/(division()||4)));
  function snapTick(tick) {
    const at=clamp(Math.round(tick),0,end()),measure=map.barAt(at);
    // The first cell in a new measure always starts on its downbeat, even
    // if a prior pickup or a 7/8 bar ends between quarter-note grid lines.
    const snapped=measure.start+ui.snap(at-measure.start,p.ppq,division());
    return Math.abs(measure.end-at)<Math.abs(snapped-at)?measure.end:snapped;
  }
  const place=(t,snap=true)=>clamp(snap?snapTick(t):Math.round(t),0,end()-1);
  const tickAt=x=>first+(x-grid.left)*span/grid.width;
  const pitchAt=y=>clamp(grid.top-Math.floor((y-grid.ruler)/grid.row),0,127);
  const shown=()=>view!=='pattern';
  const editor={get,state:()=>({project:p,cursor,map,ticks:end()}),commit:value=>commit(value,lane),
    jump(tick) {
      cursor=clamp(tick,0,end()-1);
      first=clamp(cursor-Math.floor(span/4),0,end()-span);
      seek(cursor);paint();
    }};
  const timing=timingEditor(editor);
  const labels=timeline({...editor,timing});
  function position() {
    const t=follow<0?cursor:follow;
    timing.follow(t);
    labels.follow(t);
    line.hidden=!shown()||!grid||t<first||t>=first+span;
    if (!line.hidden) line.style.left=grid.x(t)+'px';
  }
  function paint(project=p) {
    if (!shown()||!project||!canvas.clientWidth) return;
    span=clamp(span,Math.max(1,p.ppq),end());
    first=clamp(first,0,end()-span);
    grid=geometry(canvas,top,first,span);
    labels.draw(project,grid);
    hit=drawRoll(canvas,mini,ui,{grid,project,map,lane,selected,ghosts,division:division(),control:control(),loop,stacked:view==='tracks'});
    scroll.max=end()-span;
    scroll.value=first;
    scroll.disabled=end()===span;
    get('zoom-in').disabled=span<=p.ppq;
    get('zoom-out').disabled=span===end();
    get('loop-window').setAttribute('aria-pressed',String(!!loop && loopBar===undefined));
    get('loop-bar').setAttribute('aria-pressed',String(loopBar!==undefined));
    position();
  }

  function center() {
    const note=track().events[current()]??track().events[0];
    const rows=grid?.rows??16;
    top=clamp((note?.pitch??(track().instrument==='kit'?40:60))+Math.floor(rows/2),rows-1,127);
    if (note&&(note.start<first||note.start>=first+span))
      first=clamp(note.start-Math.floor(span/4),0,end()-span);
  }

  function properties(project=p,preserve=false) {
    const t=project.tracks[lane],n=t.events[current()];
    const count=selected.size;
    get('note-name').textContent=count>1?count+' notes':n?noteName(n.pitch):'Note';
    get('ticks').textContent=p.ppq+' ticks / quarter';
    for (const key of ['pitch','start','duration','velocity']) {
      const input=get('roll-'+key);
      if (!preserve||document.activeElement!==input) input.value=n?.[key]??'';
      input.disabled=!n;
    }
    get('roll-start').max=end()-1;
    get('roll-duration').max=end()-(n?.start??0);
    get('delete-note').disabled=get('duplicate-note').disabled=!n;
    get('audition').disabled=!n||t.muted||!t.level;
    get('properties').style.setProperty('--lane',color(lane));
    for (const key of ['level','transpose','color','motion']) {
      const input=get('roll-'+key);
      if (!preserve||document.activeElement!==input) input.value=t[key];
    }
    get('tone-value').hidden=get('motion-value').hidden=t.instrument!=='texel';
    if (!preserve||document.activeElement!==get('track-name')) get('track-name').value=t.name??'';
    get('track-name').placeholder=timbre[t.instrument];
    get('add-track').disabled=p.tracks.length>=MAX_TRACKS;
    get('remove-track').disabled=p.tracks.length===1;
  }

  function mixer() {
    while (lanes.childElementCount>p.tracks.length) lanes.lastChild.remove();
    p.tracks.forEach((t,i)=>{
      let row=lanes.children[i];
      if (!row) {
        row=document.createElement('div');
        const choose=document.createElement('button'),label=document.createElement('span');
        choose.className='focus-track';
        choose.append(label,document.createElement('small'));
        choose.onclick=()=>pickLane(i);
        const mute=document.createElement('button');
        mute.textContent='M';
        mute.onclick=()=>{const next=copy();next.tracks[i].muted=!p.tracks[i].muted;save(next);};
        row.append(choose,mute);lanes.append(row);
      }
      row.style.setProperty('--color',color(i));
      row.className=i===lane?'track current':'track';
      const [choose,mute]=row.children;
      const title=t.name||timbre[t.instrument];
      choose.firstChild.textContent=title;
      choose.lastChild.textContent=String(i+1).padStart(2,'0')+' · '+t.events.length;
      choose.title=title+' · '+t.events.length+(t.events.length===1?' note':' notes');
      choose.setAttribute('aria-pressed',String(i===lane));
      mute.setAttribute('aria-label','Mute track '+(i+1));
      mute.setAttribute('aria-pressed',String(t.muted));
    });
    const row=lanes.children[lane];
    if (row) {
      const a=lanes.getBoundingClientRect(),b=row.getBoundingClientRect();
      if (b.left<a.left||b.right>a.right) lanes.scrollLeft+=b.left-a.left;
      if (b.top<a.top||b.bottom>a.bottom) lanes.scrollTop+=b.top-a.top;
    }
  }

  function refresh() {
    if (shown()) {mixer();properties();paint();}
  }
  function copy() {
    return {...p,tracks:p.tracks.map(t=>({...t,events:t.events.slice(),...(t.controls?{controls:t.controls.slice()}:{})}))};
  }
  function save(next,active=lane,ids=selected) {
    const before=selected;
    // Remember object identity through the same stable sort as validation.
    const events=next.tracks[active].events;
    const targets=new Set(Array.from(ids,i=>events[i]).filter(Boolean));
    events.sort((a,b)=>a.start-b.start);
    selected=new Set();
    events.forEach((e,i)=>{if (targets.has(e)) selected.add(i);});
    try {commit(next,active);}
    catch (err) {selected=before;refresh();report(err);}
  }
  function pickLane(i) {
    selected=new Set(p.tracks[i].events.length?[0]:[]);
    lane=i;
    center();
    focus(i,bar);
    refresh();
  }
  function followBar(b) {
    const t=map.bars[b].start;
    if (t<first||t>=first+span) first=t;
  }

  function load(project,index,measure,{reset=false,restore=false,following=false}={}) {
    const changed=raw!==project,oldLane=lane,oldBar=bar;
    raw=project;
    if (changed) {p=asRoll(project);map=clock(p);drag=null;}
    lane=index;bar=measure;
    if (reset||!span) {
      selected=new Set(track().events.length?[0]:[]);
      span=Math.min(end(),(canvas.clientWidth<480?4:16)*p.ppq);
      first=cursor=0;loop=loopBar=undefined;
      center();
    } else {
      if (restore||lane!==oldLane) {
        selected=new Set(track().events.length?[0]:[]);
        center();
      }
      if (restore||measure!==oldBar) {
        if (!following) cursor=map.bars[bar].start;
        followBar(bar);
      }
      if (loopBar!==undefined) {
        const measure=map.bars[loopBar];
        if (measure) loop=[measure.start,measure.end];
        else loop=loopBar=undefined;
      }
      if (loop&&loop[1]>end()) loop=undefined;
      cursor=clamp(cursor,0,end()-1);
      if ([...selected].some(i=>!track().events[i])) selected.clear();
    }
    if (!shown()) timing.follow(map.bars[bar].start);
    if (following&&shown()&&!changed&&oldLane===lane) {properties(p,true);paint();}
    else if (changed||oldLane!==lane||oldBar!==bar||reset||restore) refresh();
    else if (shown()) properties();
  }
  function switchMode(next) {
    abort();
    view=next;
    mode.classList.toggle('pattern',!shown());
    get('surface').inert=shown();
    get('viewport').hidden=!shown();
    mode.classList.toggle('stacked',next==='tracks');
    get('viewport').classList.toggle('stacked',next==='tracks');
    get('tracks-mode').setAttribute('aria-pressed',String(next==='tracks'));
    get('roll-mode').setAttribute('aria-pressed',String(next==='roll'));
    canvas.setAttribute('aria-label',next==='tracks'?'Tracks. Tap a note to edit it in the piano roll. Drag to scrub.':
      'Piano roll. Draw or select notes and drag their right edges to resize.');
    get('pattern-mode').setAttribute('aria-pressed',String(!shown()));
    get('tips').textContent=next==='tracks'?'Tap a note to edit. Drag to scrub. Use left or right to move by bar and up or down to change tracks.':shown()?'Tap to draw. Drag notes to move or resize. Shift-click to select several. Drag the ruler to seek.':
      'Tap a step to add or select a note. Use M to mute a track.';
    if (p) {focus(lane,bar);refresh();}
    window.dispatchEvent(new Event('resize'));
  }
  get('pattern-mode').onclick=()=>switchMode('pattern');
  get('tracks-mode').onclick=()=>switchMode('tracks');
  get('roll-mode').onclick=()=>switchMode('roll');
  get('add-track').onclick=()=>{
    const next=copy();next.tracks.push(rollTrack());
    save(next,next.tracks.length-1,new Set());
  };
  get('remove-track').onclick=()=>{
    if (p.tracks.length<2) return;
    const next=removeLane(copy(),lane);
    save(next,Math.min(lane,next.tracks.length-1),new Set());
  };
  get('track-name').onchange=event=>{
    const next=copy(),name=event.target.value.trim();
    if (name) next.tracks[lane].name=name;
    else delete next.tracks[lane].name;
    save(next);
  };
  for (const key of ['level','transpose','color','motion']) {
    get('roll-'+key).onchange=e=>{
      const next=copy();
      next.tracks[lane][key]=e.target.valueAsNumber;
      save(next);
    };
  }
  function zoom(size,where=.5) {
    const n=clamp(Math.round(size),p.ppq,end());
    first+=Math.round((span-n)*clamp(where,0,1));
    span=n;paint();
  }
  get('zoom-in').onclick=()=>zoom(span/2,(cursor-first)/span);
  get('zoom-out').onclick=()=>zoom(span*2,(cursor-first)/span);
  get('fit').onclick=()=>zoom(end());
  get('scroll-down').onclick=()=>{top=clamp(grid.top-6,grid.rows-1,127);paint();};
  get('scroll-up').onclick=()=>{top=clamp(grid.top+6,grid.rows-1,127);paint();};
  get('center-note').onclick=()=>{center();paint();};
  get('resolution').onchange=get('expression').onchange=()=>paint();
  get('ghosts').onclick=event=>{
    ghosts=!ghosts;
    event.currentTarget.setAttribute('aria-pressed',String(ghosts));paint();
  };
  scroll.oninput=()=>{first=Number(scroll.value);paint();};
  function repeat(oneBar) {
    if (loop && (oneBar?loopBar===bar:loopBar===undefined)) loop=loopBar=undefined;
    else {
      loopBar=oneBar?bar:undefined;
      const {start,end}=map.bars[bar];
      loop=oneBar?[start,end]:[first,first+span];
      cursor=loop[0];
      if (get('loop').getAttribute('aria-pressed')!=='true') get('loop').click();
    }
    seek(cursor);paint();
  }
  get('loop-window').onclick=()=>repeat(false);
  get('loop-bar').onclick=()=>repeat(true);
  function scrubOverview(event) {
    const bounds=mini.getBoundingClientRect();
    const tick=Math.round((event.clientX-bounds.left)*end()/bounds.width);
    first=clamp(tick-Math.floor(span/2),0,end()-span);
    cursor=clamp(tick,0,end()-1);
    paint();
  }
  mini.onpointerdown=e=>{mini.setPointerCapture(e.pointerId);scrubOverview(e);};
  mini.onpointermove=e=>{if (mini.hasPointerCapture(e.pointerId)) scrubOverview(e);};
  mini.onpointerup=()=>seek(cursor);
  canvas.addEventListener('wheel',event=>{
    if (!grid) return;
    if (event.ctrlKey||event.metaKey) zoom(event.deltaY>0?span*2:span/2,(event.offsetX-grid.left)/grid.width);
    else if (event.shiftKey||Math.abs(event.deltaX)>Math.abs(event.deltaY)) {
      first+=Math.round((event.deltaX||event.deltaY)*span/grid.width);paint();
    } else {
      if (view==='tracks') return;
      const value=clamp(grid.top+Math.sign(event.deltaY)*3,grid.rows-1,127);
      if (grid.top===value) return;
      top=value;paint();
    }
    event.preventDefault();
  },{passive:false});

  function transform(key,delta,next=copy()) {
    const events=next.tracks[lane].events;
    for (const i of selected) {
      const e={...events[i]};
      if (key==='start') e.start=clamp(e.start+delta,0,end()-e.duration);
      if (key==='duration') e.duration=clamp(e.duration+delta,1,end()-e.start);
      if (key==='velocity') e.velocity=clamp(e.velocity+delta,1,127);
      if (key==='pitch') e.pitch=clamp(e.pitch+delta,0,127);
      events[i]=e;
    }
    return next;
  }
  for (const key of ['pitch','start','duration','velocity']) {
    get('roll-'+key).onchange=event=>{
      const v=event.target.valueAsNumber,n=track().events[current()];
      if (!n||!Number.isInteger(v)) return properties();
      save(transform(key,v-n[key]));
      center();paint();
    };
  }
  function erase() {
    if (!selected.size) return;
    const next=copy(),t=next.tracks[lane];
    t.events=t.events.filter((_,i)=>!selected.has(i));
    save(next,lane,new Set());
  }
  function duplicate() {
    if (!selected.size) return;
    const next=copy(),events=next.tracks[lane].events,ids=new Set();
    let low=end(),high=0;
    for (const i of selected) {low=Math.min(low,events[i].start);high=Math.max(high,events[i].start+events[i].duration);}
    const move=high-low;
    if (high+move>end()) {
      try {next.bars=barsThrough(next,high+move);}
      catch (error) {report(error);return;}
    }
    for (const i of selected) {
      ids.add(events.length);
      events.push({...events[i],start:events[i].start+move});
    }
    save(next,lane,ids);
    center();paint();
  }
  get('duplicate-note').onclick=duplicate;
  get('delete-note').onclick=erase;
  const xy=event=>{
    const rect=canvas.getBoundingClientRect();
    return [Math.round(event.clientX-rect.left),Math.round(event.clientY-rect.top)];
  };
  function find(x,y) {
    for (let i=hit.marks.length-1;i>=0;i--) {
      const m=hit.marks[i],strip=y>=grid.base;
      if (strip&&control()>=0) return;
      const part=ui.pick(x-m.a,y-(strip?m.end:m.y),m.w,grid.row,+strip);
      if (part) return {...m,part};
    }
  }
  function pencil(x,y,at,remove=false) {
    const next=copy(),t=next.tracks[lane],controller=control();
    t.controls=(t.controls??[]).filter((_,i)=>i!==at);
    if (!remove) {
      const tick=place(tickAt(x)),max=controller===128?16383:127;
      const value=clamp(Math.round((grid.base+grid.strip-y)*max/(grid.strip-4)),0,max);
      t.controls=t.controls.filter(c=>c.tick!==tick||c.controller!==controller);
      t.controls.push({tick,controller,value});
    }
    return next;
  }

  canvas.onpointerdown=event=>{
    if (!grid||drag||event.button!==0) return;
    event.preventDefault();
    canvas.focus({preventScroll:true});
    const [x,y]=xy(event),tick=place(tickAt(x),!event.altKey),pitch=pitchAt(y);
    const d={x,y,prior:new Set(selected),id:event.pointerId,source:p};
    if (view==='tracks'&&y>=grid.ruler) {
      d.lane=clamp(hit.page+Math.floor((y-grid.ruler)/hit.band),hit.page,p.tracks.length-1);
      d.selected=hit.marks.findLast(m=>m.lane===d.lane&&x>=m.a&&x<m.a+m.w&&y>=m.y-2&&y<=m.y+m.h+2);
      d.part='seek';d.cursor=cursor;cursor=tick;
      drag=d;canvas.setPointerCapture(event.pointerId);position();
      return;
    }
    if (x<grid.left) {
      if (y<grid.ruler||y>=grid.base) return;
      const same=track().events.map((e,i)=>e.pitch===pitch?i:-1).filter(i=>i>=0);
      selected=new Set(same);
      properties();paint();return;
    }
    if (y<grid.ruler) {
      d.part='seek';d.cursor=cursor;cursor=tick;
    } else if (y>=grid.base&&control()>=0) {
      const pt=hit.points.find(q=>Math.abs(x-q.a)<8&&Math.abs(y-q.y)<8);
      d.part='control';d.control=pt?.id;
      if (event.altKey&&pt) return save(pencil(x,y,d.control,true));
      d.preview=pencil(x,y,d.control);
    } else {
      const found=find(x,y);
      if (found) {
        if (event.shiftKey&&selected.has(found.id)) {
          selected.delete(found.id);refresh();return;
        }
        if (event.shiftKey) selected.add(found.id);
        else if (!selected.has(found.id)) selected=new Set([found.id]);
        d.part=found.part;d.index=found.id;
        if (found.part===3) d.preview=transform('velocity',velocity(y)-track().events[found.id].velocity);
      } else if (y<grid.base) {
        const next=copy(),events=next.tracks[lane].events;
        d.part='draw';d.start=tick;
        d.index=events.length;selected=new Set([d.index]);
        events.push({start:tick,duration:Math.min(end()-tick,step()),pitch,velocity:100});
        d.preview=next;
      } else {selected.clear();refresh();return;}
    }
    drag=d;canvas.setPointerCapture(event.pointerId);
    properties(d.preview);paint(d.preview);
  };
  const velocity=y=>clamp(Math.round(127*(grid.base+grid.strip-y)/(grid.strip-4)),1,127);
  canvas.onpointermove=event=>{
    if (!grid) return;
    const [x,y]=xy(event),d=drag;
    if (!d) {
      if (view==='tracks') {canvas.style.cursor='pointer';return;}
      const cell=find(x,y);
      canvas.style.cursor=y<grid.ruler?'ew-resize':cell?.part===2?'ew-resize':cell?.part===3?'ns-resize':cell?'move':'crosshair';
      return;
    }
    if (d.id!==event.pointerId||d.source!==p) return;
    if (d.part==='seek') {
      if (Math.abs(x-d.x)>4||Math.abs(y-d.y)>4) d.moved=true;
      cursor=place(tickAt(x),!event.altKey);position();return;
    }
    if (Math.abs(x-d.x)<3&&Math.abs(y-d.y)<3&&!d.moved) return;
    d.moved=true;
    const diff=Math.round((x-d.x)*span/grid.width),original=track().events[d.index];
    const snapped=n=>event.altKey?n:snapTick(n);
    if (d.part==='control') d.preview=pencil(x,y,d.control);
    else if (d.part==='draw') {
      const n=d.preview.tracks[lane].events[d.index];
      n.duration=clamp(snapped(Math.round(tickAt(x)))-n.start,1,end()-n.start);
    } else if (d.part===3) d.preview=transform('velocity',velocity(y)-original.velocity);
    else if (d.part===2) {
      const finish=original.start+original.duration;
      d.preview=transform('duration',snapped(finish+diff)-finish);
    } else {
      const dx=Math.abs(x-d.x)<3?0:snapped(original.start+diff)-original.start;
      d.preview=transform('pitch',Math.round((d.y-y)/grid.row),transform('start',dx));
    }
    paint(d.preview);properties(d.preview);
  };
  canvas.onpointerup=event=>{
    if (drag?.id!==event.pointerId) return;
    const d=drag;drag=null;
    if (d.source!==p) return;
    if (d.part==='seek') {
      if (d.lane!==undefined&&!d.moved) {
        lane=d.lane;
        const id=d.selected?.id;
        selected=new Set(id===undefined?[]:[id]);
        if (id!==undefined) cursor=track().events[id].start;
        else if (d.x<grid.left) cursor=d.cursor;
        focus(lane,bar);
        if (id!==undefined) {center();switchMode('roll');}
        else refresh();
      }
      seek(cursor);
    }
    else if (d.preview) save(d.preview);
    else refresh();
  };
  function abort() {
    if (!drag) return;
    selected=drag.prior;
    if (drag.part==='seek') cursor=drag.cursor;
    drag=null;refresh();
  }
  canvas.onpointercancel=canvas.onlostpointercapture=abort;
  window.addEventListener('blur',abort);
  canvas.onkeydown=event=>{
    const key=event.key,cmd=event.metaKey||event.ctrlKey;
    if (key==='Escape') {if (drag) abort();else {selected.clear();refresh();}}
    else if (drag) return;
    else if (view==='tracks') {
      if (key==='ArrowLeft'||key==='ArrowRight'||key==='Home') {
        const index=map.barAt(cursor).index+(key==='ArrowLeft'?-1:1);
        cursor=key==='Home'?0:map.bars[clamp(index,0,p.bars-1)].start;
        first=cursor;seek(cursor);paint();
      } else if (key==='ArrowUp'||key==='ArrowDown') {
        const i=clamp(lane+(key==='ArrowUp'?-1:1),0,p.tracks.length-1);
        focus(i,bar);
      } else if (key==='Enter') switchMode('roll');
      else return;
    }
    else if (cmd&&key.toLowerCase()==='a') {selected=new Set(track().events.keys());refresh();}
    else if (cmd&&key.toLowerCase()==='d') duplicate();
    else if (key==='Delete'||key==='Backspace') erase();
    else if (key==='Home') {first=cursor=0;seek(cursor);paint();}
    else if (key==='m'||key==='M') lanes.children[lane].lastChild.click();
    else if (key==='ArrowUp'||key==='ArrowDown') {
      save(transform('pitch',(key==='ArrowUp'?1:-1)*(event.shiftKey?12:1)));center();paint();
    } else if (key==='ArrowLeft'||key==='ArrowRight') {
      const delta=(key==='ArrowLeft'?-1:1)*(event.altKey?1:step());
      if (selected.size) {save(transform(event.shiftKey?'duration':'start',delta));center();paint();}
      else {cursor=place(cursor+delta,false);seek(cursor);paint();}
    } else return;
    event.preventDefault();
  };
  new ResizeObserver(()=>paint()).observe(canvas);
  return {load,shown,switchMode,
    state:()=>({project:p,lane,eventIndex:current(),cursor,loopStart:loop?.[0],loopEnd:loop?.[1]}),
    playhead(tick) {
      follow=tick;
      if (tick>=0&&shown()&&!drag&&(tick<first||tick>=first+span)) {
        first=Math.floor(tick/span)*span;paint();
      } else position();
    },
    record(key,velocity) {
      const pitch=key-track().transpose;
      if (pitch<0||pitch>127) return false;
      const next=copy(),events=next.tracks[lane].events;
      const at=cursor;
      events.push({start:at,duration:Math.min(end()-at,step()),pitch,velocity});
      save(next,lane,new Set([events.length-1]));
      cursor=Math.min(end()-1,at+step());
      focus(lane,map.barAt(cursor).index);
      center();paint();
      return true;
    },
  };
}
