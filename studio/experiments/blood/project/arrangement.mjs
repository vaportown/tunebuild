// The Blood ABI represents the visible bar. The song keeps one linear grid
// per track so insertions cannot separate a lane from its instrument.
export const MAX_BARS=256;
export const STEPS=16;
export const barCount=project=>project.bars??1;

export function withBars(project,bars) {
  if (!Number.isInteger(bars) || bars<1 || bars>MAX_BARS)
    throw RangeError('Choose between 1 and 256 bars.');
  const next={...project,version:bars===1?1:2};
  if (bars===1) delete next.bars;
  else next.bars=bars;
  return next;
}

export function editBar(project,index,action) {
  const count=barCount(project);
  if (!Number.isInteger(index) || index<0 || index>=count || !['insert','copy','delete'].includes(action))
    throw RangeError('Select a bar in this song.');
  const remove=action==='delete';
  const next=withBars(project,count+(remove?-1:1));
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
