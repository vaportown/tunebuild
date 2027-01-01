import {lanes,theory} from 'vapor-music/track';
import {check} from 'vapor-music/check';
import {createRenderer,noteCache} from 'vapor-music/audio';
import {renderAudition} from '../../../src/audition-render.mjs';
import {validateProject} from '../project/index.mjs';
import {STEPS} from '../project/arrangement.mjs';
import {auditionSeconds,gateEnd,soundingPitch} from '../project/notes.mjs';
import {effectivePatch} from '../project/texel.mjs';
import {renderRoll} from './roll.mjs';
import {rate} from './timing.mjs';
export {encodeWav} from './wav.mjs';

const keys=Object.keys(lanes),cache=noteCache(24);

function clip(cells) {
  const bars=[];
  for (let i=0;i<cells.length;i+=STEPS) bars.push(cells.slice(i,i+STEPS).join(''));
  return bars.join(',');
}

function scoreFor(bpm,instrument,notes) {
  const header='v19/tempo='+bpm+'/human=0/auto=off/';
  const bars=notes.length/STEPS;
  if (instrument==='kit') {
    const rows=new Map();
    for (let i=0;i<notes.length;i++) {
      if (notes[i]===-1) continue;
      const lane=keys.find(key=>lanes[key].gm===notes[i]);
      if (!lane) throw Error('Choose a kit voice.');
      if (!rows.has(lane)) rows.set(lane,Array(notes.length).fill('.'));
      rows.get(lane)[i]='x';
    }
    const clips=Array.from(rows,([lane,hits])=>';drums.'+lane+':'+clip(hits));
    return header+'drums:k909/A=bars:'+bars+clips.join('');
  }
  const voice=instrument==='bass'?'sub':'epiano';
  const grid=clip(notes.map(n=>n===-1?'.':theory.noteName(n)));
  return header+'part:'+voice+'/A=chords:C;'+(bars>1?'bars:'+bars+';':'')+'part:'+grid;
}

function webTrack(bpm,instrument,notes,audition) {
  const score=scoreFor(bpm,instrument,notes);
  if (notes.length===STEPS) {
    const part=instrument==='kit'?'drums':'part';
    return ()=>renderAudition({score,part,hit:audition?{beat:0}:undefined});
  }
  // One performance and one DSP state per lane for the entire song.
  // Keep room returns, compressors, and ringing notes through bar lines.
  const {performance,warnings}=check(score);
  if (warnings.length) throw Error(warnings[0]);
  const renderer=createRenderer(performance,{rate,cache,tail:.01});
  return (from,bars)=>{
    const [left,right]=renderer.render(bars.at(-1));
    return {left,right};
  };
}

function texelTrack(texel,track,notes) {
  if (!texel?.createEngine) throw Error('Load the Texel engine to play this track.');
  const patch=effectivePatch(track,{texel});
  // Texture voices ignore key pitch. Shift the patch's +/-24 st tune knob.
  if (patch.mode==='texture') patch.tune=Math.min(1,Math.max(0,patch.tune+track.transpose/48));
  const engine=texel.createEngine(patch,rate);
  let held;
  return (start,boundaries)=>{
    const frames=boundaries.at(-1);
    const left=new Float32Array(frames),right=new Float32Array(frames);
    for (let i=0;i<STEPS && boundaries[i]<frames;i++) {
      const id=start+i,key=notes[id];
      if (key>=0) {
        engine.on(key,1,id);
        held={key,id,end:gateEnd(notes,id,track.hold)};
      }
      const from=boundaries[i],to=Math.min(boundaries[i+1],frames);
      engine.process(left.subarray(from,to),right.subarray(from,to));
      if (held?.end===id+1) {
        engine.off(held.key,held.id);
        held=undefined;
      }
    }
    return {left,right};
  };
}

function finish(left,right) {
  const fade=Math.round(.006*rate);
  for (let i=0;i<fade;i++) {
    const gain=i/(fade-1);
    left[left.length-1-i]*=gain;
    right[right.length-1-i]*=gain;
  }
}

// A pull-based renderer. Each call to next() produces one transferable
// stereo block. Only an explicit audition rebases the selected note to zero.
export function* renderBlocks(project,options={}) {
  const {texel=null,soloStep=-1,soloTrack=-1}=options;
  const validated=validateProject(project,{texel});
  if (validated.version===3) {
    yield* renderRoll(validated,options,cache);
    return;
  }
  const {bpm,tracks}=validated;
  const steps=tracks[0].notes.length;
  if (!Number.isInteger(soloStep) || soloStep < -1 || soloStep>=steps ||
      !Number.isInteger(soloTrack) || soloTrack < -1 || soloTrack>=tracks.length)
    throw RangeError('Select a step and track inside the editor.');
  const audition=soloStep!==-1;
  const size=audition?STEPS:steps;
  // Absolute rounding prevents accumulated drift at fractional frame rates.
  const frame=step=>Math.round(step*15*rate/bpm);
  const sources=[];
  for (const [t,track] of tracks.entries()) {
    if ((soloTrack!==-1 && soloTrack!==t) || track.muted || !track.level) continue;
    const notes=audition?Array(STEPS).fill(-1):track.notes.map((_,i)=>soundingPitch(track,i));
    if (audition) notes[0]=soundingPitch(track,soloStep);
    if (!notes.some(n=>n>=0)) continue;
    const synth=track.instrument==='texel';
    const read=synth?texelTrack(texel,track,notes):webTrack(bpm,track.instrument,notes,audition);
    sources.push({gain:track.level/100,read,synth});
  }
  for (let start=0;start<size;start+=STEPS) {
    const boundaries=Array.from({length:STEPS+1},(_,i)=>frame(start+i)-frame(start));
    if (audition) boundaries[STEPS]=Math.round(auditionSeconds(tracks[soloTrack],bpm)*rate);
    const frames=boundaries[STEPS],last=start+STEPS===size;
    const left=new Float32Array(frames),right=new Float32Array(frames);
    for (const {gain,read,synth} of sources) {
      const audio=read(start,boundaries);
      if (audio.left.length!==frames || audio.right.length!==frames)
        throw Error('The instrument returned a different bar length.');
      if (last && (synth || size>STEPS)) finish(audio.left,audio.right);
      for (let i=0;i<frames;i++) {
        left[i]+=audio.left[i]*gain;
        right[i]+=audio.right[i]*gain;
      }
    }
    // A linked soft knee keeps the stereo image without resetting gain at
    // a bar line or measuring a long song twice before starting playback.
    for (let i=0;i<frames;i++) {
      const peak=Math.max(Math.abs(left[i]),Math.abs(right[i]));
      if (!Number.isFinite(peak)) throw Error('Invalid instrument output.');
      if (peak>.95) {
        const gain=(.95+.05*Math.tanh((peak-.95)*20))/peak;
        left[i]*=gain;
        right[i]*=gain;
      }
    }
    yield {left,right,rate,bars:audition?[0,frames]:boundaries};
  }
}

// Convenience for one-bar controls and isolated auditions. A full song is
// consumed incrementally through renderBlocks by both playback and export.
export function renderMix(project,options={}) {
  if (project?.bars>1 && !(project.version===3?options.soloEvent>=0:options.soloStep>=0))
    throw RangeError('Use renderBlocks to stream a multi-bar song.');
  return renderBlocks(project,options).next().value;
}
