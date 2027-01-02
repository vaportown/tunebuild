import {MAX_BARS,bpmFor,clock} from './clock.mjs';

export {MAX_BARS};
export const STEPS=16;
export const barCount=project=>project.bars??1;

export function withBars(project,bars) {
  if (!Number.isInteger(bars) || bars<1 || bars>MAX_BARS)
    throw RangeError('Choose between 1 and 256 bars.');
  if (project.version===3) return {...project,bars};
  const next={...project,version:bars===1?1:2};
  if (bars===1) delete next.bars;
  else next.bars=bars;
  return next;
}

// Edit by the bar containing the attack. A sustained note can cross the
// selection without retriggering. Clip only at a shortened song boundary.
function rollEdit({start:from,end:to,width},action) {
  function edit(items,key) {
    const before=[],copies=[],after=[];
    const shift=action==='delete'?-width:width;
    for (const item of items) {
      const at=item[key];
      if (at>=to) after.push({...item,[key]:at+shift});
      else if (at<from || action!=='delete') {
        before.push({...item});
        if (at>=from && action==='copy') copies.push({...item,[key]:at+width});
      }
    }
    return before.concat(copies,after);
  }
  return edit;
}

function editRoll(track,edit,end) {
  const events=edit(track.events,'start');
  for (const event of events) event.duration=Math.min(event.duration,end-event.start);
  const next={...track,events};
  if (track.controls) next.controls=edit(track.controls,'tick');
  return next;
}

// Preserve bar widths in source ticks, even when a change cut a bar short
// or a fractional meter alternates widths. Repeat the signature only when
// a new anchor is needed to express a boundary in standard MIDI.
function editMeters(project,bars,index,remove) {
  const rows=bars.slice();
  if (remove) rows.splice(index,1);
  else rows.splice(index+1,0,{...bars[index],extra:true});
  const changes=[];
  let anchor=0,ordinal=0,tick=0,cut=false;
  for (const bar of rows) {
    const {meter,beat,width}=bar;
    const length=beat*meter.numerator;
    if (!tick || cut || (!bar.extra && meter.tick===bar.start) ||
        changes.at(-1).source!==meter || anchor+Math.ceil((ordinal+1)*length)<tick+width) {
      changes.push({source:meter,tick});
      ordinal=0;
      anchor=tick;
    }
    tick+=width;
    cut=tick<anchor+Math.ceil(++ordinal*length);
  }
  const terminal=project.meters.at(-1);
  if (cut || terminal.tick===bars.at(-1).end)
    changes.push({source:terminal.tick===bars.at(-1).end?terminal:rows.at(-1).meter,tick});
  return changes.map(({source,tick})=>({...source,tick}));
}

function editTempos(project,next,map,bar,action,edit) {
  const items=edit(project.tempos,'tick');
  // Restore the effective tempo at a splice when it was established
  // earlier than the copied bar or inside the removed bar.
  const remove=action==='delete',tick=remove?bar.start:bar.end;
  if (action!=='insert' && (!remove || bar.end<map.ticks)) {
    const micros=map.tempoAt(remove?bar.end:bar.start).micros;
    const previous=items.findLast(c=>c.tick<=tick);
    if (previous?.micros!==micros) {
      items.push({tick,micros});
      items.sort((a,b)=>a.tick-b.tick);
    }
  }
  next.tempos=items;
  next.bpm=bpmFor(items[0].micros);
}

export function editBar(project,index,action) {
  const count=barCount(project);
  if (!Number.isInteger(index) || index<0 || index>=count || !['insert','copy','delete'].includes(action))
    throw RangeError('Select a bar in this song.');
  const remove=action==='delete';
  const next=withBars(project,count+(remove?-1:1));
  if (project.version===3) {
    const map=clock(project),bar=map.bars[index],edit=rollEdit(bar,action);
    if (project.meters) next.meters=editMeters(project,map.bars,index,remove);
    if (project.tempos) editTempos(project,next,map,bar,action,edit);
    const end=clock(next).ticks;
    next.tracks=project.tracks.map(track=>editRoll(track,edit,end));
    for (const key of ['sections','lyrics']) if (project[key]) next[key]=edit(project[key],'tick');
    return next;
  }
  const start=index*STEPS;
  next.tracks=project.tracks.map(track=>{
    const notes=track.notes.slice();
    if (remove) notes.splice(start,STEPS);
    else {
      const bar=action==='copy'?notes.slice(start,start+STEPS):Array(STEPS).fill(-1);
      notes.splice(start+STEPS,0,...bar);
    }
    return {...track,notes};
  });
  return next;
}

// The Blood step panel reads and writes only v1 and v2 grids.
export function visibleBar(project,index) {
  const tracks=project.tracks.map(t=>({...t,notes:t.notes.slice(index*STEPS,(index+1)*STEPS)}));
  return withBars({...project,tracks},1);
}

export function writeBar(project,index,tracks) {
  return {...project,tracks:tracks.map((t,i)=>{
    const track=project.tracks[i],notes=track.notes.slice();
    notes.splice(index*STEPS,STEPS,...t.notes);
    return {...track,...t,notes};
  })};
}
