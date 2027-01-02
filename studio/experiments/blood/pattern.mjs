// The Blood pattern surface has four rows. A cell edits only the attack it
// represents, so opening the pattern never flattens chords or re-times notes.
import {clock} from './project/clock.mjs';
import {visibleBar,writeBar} from './project/arrangement.mjs';
import {rollTrack} from './project/roll.mjs';
import {kitPitch,soundingPitch} from './project/notes.mjs';

const pitchFor=(track,key)=>track.instrument==='kit'?kitPitch(key):key;
const midiFor=(track,pitch)=>soundingPitch({...track,notes:[pitch],transpose:0},0);

function row(track,{start,width}) {
  const notes=Array(16).fill(-1),indices=Array(16);
  track.events.forEach((event,i)=>{
    const offset=event.start-start;
    if (offset<0 || offset>=width) return;
    const step=Math.min(15,Math.floor(offset*16/width)),pitch=pitchFor(track,event.pitch);
    if (notes[step]!==-1 || pitch<36 || pitch>84) return;
    notes[step]=pitch;
    indices[step]=i;
  });
  return {...track,notes,indices};
}

export function pattern(project,bar,lane) {
  if (project.version!==3) return {page:0,tracks:visibleBar(project,bar).tracks};
  const page=Math.floor(lane/4)*4,measure=clock(project).bars[bar];
  const tracks=Array.from({length:4},(_,i)=>row(project.tracks[page+i]??rollTrack(),measure));
  return {page,tracks};
}

// Each of the sixteen cells represents an equal fraction of this bar.
// At low PPQ, some of the cells contain no representable source tick.
const firstTick=(measure,index)=>measure.start+Math.ceil(index*measure.width/16);
export function stepGate(measure,index) {
  const start=firstTick(measure,index),duration=firstTick(measure,index+1)-start;
  if (!duration) throw RangeError('This step has no MIDI tick. Select a different step or draw in Piano roll.');
  return {start,duration};
}

export function stepSelection(project,bar,lane,step) {
  const measure=clock(project).bars[bar];
  const cursor=Math.min(measure.end-1,firstTick(measure,step));
  const eventIndex=row(project.tracks[lane],measure).indices[step]??-1;
  return {cursor,eventIndex};
}

export function writePattern(project,bar,lane,changes,active) {
  if (project.version!==3) return writeBar(project,bar,changes);
  const {page,tracks}=pattern(project,bar,lane);
  const out=project.tracks.slice(),measure=clock(project).bars[bar];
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
        events.push({...stepGate(measure,j),pitch:midiFor(t,pitch),velocity:100});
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
  const map=clock(project),{start,end,width}=map.bars[bar],half=Math.ceil(width/2);
  const keep=track.events.filter(e=>e.start<(duplicate?start+half:start)||e.start>=end);
  if (duplicate && width<2) throw RangeError('This bar has no tick for a second half.');
  if (duplicate) for (const e of track.events) if (e.start>=start && e.start<start+half) {
    const copy=Math.min(e.start+half,end-1);
    keep.push({...e,start:copy,duration:Math.min(e.duration,map.ticks-copy)});
  }
  track.events=keep;
}
