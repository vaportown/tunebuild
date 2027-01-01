// One bar spans sixteen steps in a legacy grid or four beats in a piano roll.
export const MAX_BARS=256;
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
function rollEdit(index,action,width) {
  const from=index*width,to=from+width;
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

export function editBar(project,index,action) {
  const count=barCount(project);
  if (!Number.isInteger(index) || index<0 || index>=count || !['insert','copy','delete'].includes(action))
    throw RangeError('Select a bar in this song.');
  const remove=action==='delete';
  const next=withBars(project,count+(remove?-1:1));
  if (project.version===3) {
    const width=project.ppq*4,edit=rollEdit(index,action,width);
    next.tracks=project.tracks.map(track=>editRoll(track,edit,next.bars*width));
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
