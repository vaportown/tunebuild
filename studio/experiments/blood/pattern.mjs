// The Blood pattern surface has four rows. A cell edits only the attack it
// represents, so opening the pattern never flattens chords or re-times notes.
import {visibleBar,writeBar} from './project/arrangement.mjs';
import {rollTrack} from './project/roll.mjs';
import {kitPitch,soundingPitch} from './project/notes.mjs';

const pitchFor=(track,key)=>track.instrument==='kit'?kitPitch(key):key;
const midiFor=(track,pitch)=>soundingPitch({...track,notes:[pitch],transpose:0},0);

function row(track,bar,ppq) {
  const notes=Array(16).fill(-1),indices=Array(16);
  const first=bar*4*ppq;
  track.events.forEach((event,i)=>{
    const offset=event.start-first;
    if (offset<0 || offset>=ppq*4) return;
    const step=Math.min(15,Math.floor(offset*4/ppq)),pitch=pitchFor(track,event.pitch);
    if (notes[step]!==-1 || pitch<36 || pitch>84) return;
    notes[step]=pitch;
    indices[step]=i;
  });
  return {...track,notes,indices};
}

export function pattern(project,bar,lane) {
  if (project.version!==3) return {page:0,tracks:visibleBar(project,bar).tracks};
  const page=Math.floor(lane/4)*4;
  const tracks=Array.from({length:4},(_,i)=>row(project.tracks[page+i]??rollTrack(),bar,project.ppq));
  return {page,tracks};
}

// A cell contains the integer ticks in [step*ppq/4, (step+1)*ppq/4).
// Very low resolutions can leave a cell with no representable tick.
const firstTick=(index,ppq)=>Math.ceil(index*ppq/4);
export function stepGate(index,ppq) {
  const start=firstTick(index,ppq),duration=firstTick(index+1,ppq)-start;
  if (!duration) throw RangeError('This step has no MIDI tick. Select a different step or draw in Piano roll.');
  return {start,duration};
}

export function stepSelection(project,bar,lane,step) {
  const {ppq}=project;
  const cursor=Math.min(project.bars*ppq*4-1,firstTick(bar*16+step,ppq));
  const eventIndex=row(project.tracks[lane],bar,ppq).indices[step]??-1;
  return {cursor,eventIndex};
}

export function writePattern(project,bar,lane,changes,active) {
  if (project.version!==3) return writeBar(project,bar,changes);
  const {page,tracks}=pattern(project,bar,lane);
  const out=project.tracks.slice(),ppq=project.ppq;
  while (out.length<=page+active) out.push(rollTrack());
  changes.forEach(({notes,...controls},i)=>{
    const t=out[page+i];
    if (!t) return;
    const old=tracks[i],events=t.events.slice();
    notes.forEach((pitch,j)=>{
      if (old.notes[j]===pitch) return;
      const id=old.indices[j];
      if (pitch===-1) events[id]=null;
      else if (id!==undefined) events[id]={...events[id],pitch:midiFor(t,pitch)};
      else {
        events.push({...stepGate(bar*16+j,ppq),pitch:midiFor(t,pitch),velocity:100});
      }
    });
    out[page+i]={...t,...controls,events:events.filter(Boolean)};
  });
  return {...project,tracks:out};
}

export function editPattern(project,track,bar,duplicate) {
  if (project.version!==3) {
    const start=bar*16;
    if (duplicate) track.notes.copyWithin(start+8,start,start+8);
    else track.notes.fill(-1,start,start+16);
    return;
  }
  const start=bar*project.ppq*4,half=project.ppq*2,end=start+2*half;
  const keep=track.events.filter(e=>e.start<(duplicate?start+half:start)||e.start>=end);
  if (duplicate) for (const e of track.events) if (e.start>=start && e.start<start+half)
    keep.push({...e,start:e.start+half,duration:Math.min(e.duration,project.bars*4*project.ppq-e.start-half)});
  track.events=keep;
}
