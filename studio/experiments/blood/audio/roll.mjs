// MIDI time stays in integer ticks until a note reaches the audio renderer.
// The worker keeps the event lists and a bounded PCM cache between bars.
import {feltNote} from './felt.mjs';
import {patches,renderNote} from 'vapor-music/audio';
import {clock} from '../project/clock.mjs';
import {BEND} from '../project/roll.mjs';
import {effectivePatch} from '../project/texel.mjs';
import {frameAt,rate,rollSpan} from './timing.mjs';

// GM percussion 35..81. Related drums share the closest sound in k909.
const kit=('k k r s c s lt h lt p mt o mt ht cr ht rd cr rb tb cr cb cr c rd '+
  'bgh bgl cgh cgh cgl ht mt wb wb sh sh tr tr gu gu cl wb wb cgh cgl tr tr').split(' ');
const maxGate=2*rate;
const bend=value=>(value-8192)/4096;

// Integrate the pitch ratio once per control change. A seek can then
// recover a note's phase without replaying every sample since its attack.
function bends(frame,controls) {
  const points=[{at:0,phase:0,ratio:1,shift:0}];
  for (const {tick,controller,value} of controls) {
    if (controller!==BEND && controller!==121) continue;
    const prior=points.at(-1),at=frame(tick);
    const phase=prior.phase+(at-prior.at)*prior.ratio;
    const shift=controller===BEND?bend(value):0;
    if (prior.at===at) points.pop();
    points.push({at,phase,ratio:2**(shift/12),shift});
  }
  return points;
}

function performance(frame,ticks,track,soloEvent) {
  const controls=track.controls??[];
  const curve=bends(frame,track.instrument==='kit'||track.instrument==='texel'?[]:controls);
  // A pedal held at key-up defers the release until the next pedal lift.
  const sustain=[];
  let pedal;
  for (const {tick,controller,value} of controls) {
    if (controller===64 && value>=64) pedal??=tick;
    if (pedal!==undefined && (controller===121 || (controller===64 && value<64))) {
      sustain.push([pedal,tick]);
      pedal=undefined;
    }
  }
  if (pedal!==undefined) sustain.push([pedal,ticks]);
  function release(tick) {
    let lo=0,hi=sustain.length;
    while (lo<hi) {
      const mid=(lo+hi)>>1;
      if (sustain[mid][1]<=tick) lo=mid+1;
      else hi=mid;
    }
    return lo<sustain.length && sustain[lo][0]<=tick?sustain[lo][1]:tick;
  }
  let change=0;
  const notes=[];
  for (const [id,event] of track.events.entries()) {
    if (soloEvent>=0 && id!==soloEvent) continue;
    const at=frame(event.start);
    while (curve[change+1]?.at<=at) change++;
    const point=curve[change];
    const phase=point.phase+(at-point.at)*point.ratio;
    const keyUp=event.start+event.duration;
    const end=frame(track.instrument==='kit'?keyUp:release(keyUp));
    const key=Math.min(127,Math.max(0,event.pitch+track.transpose));
    notes.push({id,key,at,end:Math.max(at+1,end),velocity:event.velocity,shift:point.shift,phase,change});
  }
  return {notes,curve,changes:controls.map(c=>({...c,at:frame(c.tick)}))};
}

function sound(cache,instrument,note) {
  const {key,velocity,shift}=note;
  const drum=instrument==='kit',lane=drum?(kit[key-35]??'wb'):undefined;
  const gate=drum?rate/2:Math.min(maxGate,note.end-note.at);
  const id=['roll',instrument,key,velocity,gate,shift].join('|');
  let pcm=cache.get(id);
  if (!pcm) {
    let hz=440*2**((key+shift-69)/12);
    if (instrument==='felt') {
      pcm=feltNote(key,velocity,gate);
      hz=440*2**((pcm.key-69)/12);
    } else {
      const patch=drum?patches.k909:instrument==='bass'?patches.sub:patches.epiano;
      const data=renderNote(patch,{pitch:key,hz,vel:velocity/127,dur:gate/rate,lane,seed:1009+31*key},rate);
      const [L,R]=Array.isArray(data)?data:[data];
      pcm={L,R};
    }
    pcm.cycle=rate/hz;
    pcm.period=Math.round(Math.max(1,Math.round(.25*hz))*rate/hz);
    cache.set(id,pcm);
  }
  return pcm;
}

// Long notes loop an integer number of oscillator cycles in the sustain
// section. Crossfade each wrap and return to the original release at key-up.
// A 256-bar hold therefore needs the same PCM storage as a two-second note.
function sustainSample(data,i,gate,period) {
  const extra=gate-maxGate;
  const start=rate;
  const fade=Math.round(.012*rate);
  if (i<start+period) return data[i];
  if (i>=gate) return data[i-extra];
  const at=(i-start)%period;
  let sample=data[start+at];
  if (at<fade) sample+=(data[start+period+at]-sample)*(1-at/fade);
  if (i>gate-fade) sample+=(data[i-extra]-sample)*(1-(gate-i)/fade);
  return sample;
}

// Crossfade between adjacent cycles at the desired phase. Limiting the
// displacement to one cycle keeps the original envelope and key-up time.
function shifted(data,j,offset,cycle,length,long,gate,period) {
  function sample(position) {
    const i=Math.floor(position),f=position-i;
    const a=long?sustainSample(data,i,gate,period):data[i];
    const b=long?sustainSample(data,i+1,gate,period):data[i+1];
    return a+(b-a)*f;
  }
  const ahead=j+offset,behind=ahead-cycle;
  if (ahead>=length-1) return behind>=0?sample(behind):0;
  if (behind<0) return sample(ahead);
  const a=sample(ahead);
  return a+(sample(behind)-a)*(offset/cycle);
}

function webVoice(track,notes,curve,cache) {
  let next=0,active=[];
  return (from,to,left,right)=>{
    while (next<notes.length && notes[next].at<to) {
      const note=notes[next++];
      if (note.end+4*rate>from) active.push(note);
    }
    if (!active.length) return false;
    const carry=[];
    for (const note of active) {
      const {L,R,period,cycle,key:source}=sound(cache,track.instrument,note);
      const gate=note.end-note.at,long=track.instrument!=='kit' && gate>maxGate;
      const length=L.length+(long?gate-maxGate:0);
      const first=Math.max(from,note.at),end=Math.min(to,note.at+length);
      // Both pianos already model strike strength in their envelopes.
      // The sub and kit patches use velocity mainly to change timbre.
      const amplitude=track.instrument==='epiano'||track.instrument==='felt'?1:note.velocity/127;
      // The upright plays an integer key. Include any initial pitch bend
      // and octave displacement in the same phase calculation used on seek.
      const base=source===undefined?curve[note.change].ratio:2**((source-note.key)/12);
      let change=note.change;
      for (let i=first;i<end;i++) {
        const j=i-note.at;
        while (curve[change+1]?.at<=i) change++;
        if (change!==note.change || base!==curve[note.change].ratio) {
          const point=curve[change];
          const phase=point.phase+(i-point.at)*point.ratio;
          const delta=(phase-note.phase)/base-j;
          const offset=delta-Math.floor(delta/cycle)*cycle;
          const l=shifted(L,j,offset,cycle,length,long,gate,period);
          const r=R?shifted(R,j,offset,cycle,length,long,gate,period):l;
          left[i-from]+=l*amplitude;
          right[i-from]+=r*amplitude;
          continue;
        }
        const l=long?sustainSample(L,j,gate,period):L[j];
        const r=R?(long?sustainSample(R,j,gate,period):R[j]):l;
        left[i-from]+=l*amplitude;
        right[i-from]+=r*amplitude;
      }
      if (note.at+length>to) carry.push(note);
    }
    active=carry;
    return true;
  };
}

function texelVoice(track,notes,changes,texel,from) {
  if (!texel?.createEngine) throw Error('Load the Texel engine to play this track.');
  const patch=effectivePatch(track,{texel});
  if (patch.mode==='texture') patch.tune=Math.min(1,Math.max(0,patch.tune+track.transpose/48));
  const timeline=[];
  // Texel can stretch a hit by 4x and release a key for up to 15.36 s.
  // Key-up alone doesn't stop a hit. Preserve each reachable attack time.
  const tail=Math.ceil(rate*(2+.24*2**(12*(patch.release??.5)-6)));
  const hit=patch.mode==='hit'?Math.ceil(rate*4*patch.duration):0;
  for (const note of notes) {
    if (Math.max(note.end,note.at+hit)+tail<=from) continue;
    timeline.push({at:note.at,order:2,note},{at:note.end,order:0,note});
  }
  const firstAttack=timeline[0]?.at??Infinity;
  for (const change of changes) {
    if ([1,BEND,121].includes(change.controller)) timeline.push({...change,order:1});
  }
  // Release before a new attack at the same sample. The note id keeps
  // overlapping copies of the same key independent.
  timeline.sort((a,b)=>a.at-b.at || a.order-b.order);
  let engine,next=0;
  function process(start,end,left,right) {
    let at=start;
    while (next<timeline.length && timeline[next].at<=end) {
      const event=timeline[next++],stop=Math.max(at,event.at);
      if (stop>at) engine.process(left.subarray(at-start,stop-start),right.subarray(at-start,stop-start));
      at=stop;
      const {note,controller,value}=event;
      if (event.order===0) engine.off(note.key,note.id);
      else if (event.order===2) engine.on(note.key,note.velocity/127,note.id);
      else if (controller===1) engine.wheel?.(value/127);
      else if (controller===BEND) engine.bend?.(bend(value));
      else {engine.bend?.(0);engine.wheel?.(0);}
    }
    if (at<end) engine.process(left.subarray(at-start),right.subarray(at-start));
  }
  return (start,end,left,right)=>{
    if (!engine) {
      if (next===timeline.length || firstAttack>=end) return false;
      engine=texel.createEngine(patch,rate);
      // Advance the original envelopes and oscillator phase in fixed-size
      // chunks. A sustained voice can start hundreds of bars before a seek.
      if (firstAttack<start) {
        const size=Math.min(16384,start-firstAttack);
        const L=new Float32Array(size),R=new Float32Array(size);
        for (let at=firstAttack;at<start;at+=size) {
          const to=Math.min(start,at+size);
          process(at,to,L.subarray(0,to-at),R.subarray(0,to-at));
        }
      }
    }
    process(start,end,left,right);
    if (next===timeline.length && engine.active?.()===false) engine=undefined;
    return true;
  };
}

function voice(frame,ticks,track,options,cache,from) {
  const {notes,curve,changes}=performance(frame,ticks,track,options.soloEvent??-1);
  const synth=track.instrument==='texel';
  const read=synth?texelVoice(track,notes,changes,options.texel,from):webVoice(track,notes,curve,cache);
  const gain=track.level/100*(synth ? .55 : .24);
  let next=0,volume=1,expression=1,pan=64;
  return (start,end,L,R,left,right)=>{
    L.fill(0);
    R.fill(0);
    if (!read(start,end,L,R)) return;
    let at=start;
    while (at<end) {
      while (next<changes.length && changes[next].at<=at) {
        const {controller,value}=changes[next++];
        if (controller===7) volume=value/127;
        if (controller===10) pan=value;
        if (controller===11) expression=value/127;
        if (controller===121) {expression=1;pan=64;}
      }
      const stop=Math.min(end,changes[next]?.at??end);
      const level=gain*volume*expression;
      const l=level*Math.min(1,(127-pan)/63),r=level*Math.min(1,pan/64);
      for (let i=at-start;i<stop-start;i++) {
        left[i]+=L[i]*l;
        right[i]+=R[i]*r;
      }
      at=stop;
    }
  };
}

export function* renderRoll(project,options,cache) {
  const span=rollSpan(project,options),map=clock(project);
  const frame=tick=>frameAt(project,tick,map);
  const voices=[];
  for (const [index,track] of project.tracks.entries()) {
    if ((options.soloTrack>=0 && index!==options.soloTrack) || track.muted || !track.level || !track.events.length) continue;
    voices.push(voice(frame,map.ticks,track,options,cache,span.from));
  }
  for (let block=0;block<span.count;block++) {
    const start=span.from+span.edges[block],end=span.from+span.edges[block+1];
    const frames=end-start,left=new Float32Array(frames),right=new Float32Array(frames);
    const L=new Float32Array(frames),R=new Float32Array(frames);
    for (const mix of voices) mix(start,end,L,R,left,right);
    const fade=block===span.count-1?Math.min(Math.round(.006*rate),frames>>3):0;
    for (let i=0;i<frames;i++) {
      const peak=Math.max(Math.abs(left[i]),Math.abs(right[i]));
      if (!Number.isFinite(peak)) throw Error('Invalid instrument output.');
      const gain=peak>.95?(.95+.05*Math.tanh((peak-.95)*20))/peak:1;
      const tail=i>=frames-fade?(frames-1-i)/fade:1;
      left[i]*=gain*tail;
      right[i]*=gain*tail;
    }
    yield {left,right,rate,bars:[0,frames]};
  }
}
