import {MAX_BARS,STEPS,barCount} from './arrangement.mjs';
import {gateEnd,soundingPitch} from './notes.mjs';

export const MAX_TRACKS=64;
export const MAX_PPQ=32767;
export const MAX_EVENTS=65536;
export const BEND=128,PROGRAM=129;

// Pedal intervals are half-open. Controller reset also lifts the pedal.
// Playback and the in-track comparison use the same audible note lengths.
export function releaseTime(track,ticks) {
  if (track.instrument==='kit' || track.bank?.kind==='kit') return tick=>tick;
  const sustain=[];
  let pedal;
  for (const {tick,controller,value} of track.controls??[]) {
    if (controller===64 && value>=64) pedal??=tick;
    if (pedal!==undefined && (controller===121 || (controller===64 && value<64))) {
      sustain.push([pedal,tick]);
      pedal=undefined;
    }
  }
  if (pedal!==undefined) sustain.push([pedal,ticks]);
  return tick=>{
    let lo=0,hi=sustain.length;
    while (lo<hi) {
      const mid=(lo+hi)>>1;
      if (sustain[mid][1]<=tick) lo=mid+1;
      else hi=mid;
    }
    return lo<sustain.length && sustain[lo][0]<=tick?sustain[lo][1]:tick;
  };
}

// Track names are untrusted MIDI metadata. Keep printable text, including
// international names, but no markup, bidi overrides or source URLs.
export function validTrackName(name) {
  return typeof name==='string' && name.length<=96 && name.trim().length>0 &&
    !/[<>&\p{C}\p{Zl}\p{Zp}]/u.test(name) &&
    !/(?:[a-z][a-z\d+.-]*:\/\/|\b(?:data|file|javascript):)/i.test(name);
}

export function rollTrack(instrument='epiano',bars=1) {
  if (!Number.isInteger(bars) || bars<1 || bars>MAX_BARS)
    throw RangeError('Choose between 1 and 256 bars.');
  return {instrument,events:[],muted:false,level:100,transpose:0,preset:0,color:50,motion:50};
}

// A legacy grid uses one pitch per step and a repeating octave of drum
// triggers. Resolve those triggers and held lengths once. The mixer and
// transpose controls stay live on the resulting track.
export function asRoll(project) {
  if (project.version===3) return project;
  const ppq=480,ticks=ppq*4/STEPS;
  const tracks=project.tracks.map(track=>{
    const {notes,...controls}=structuredClone(track);
    const events=[];
    for (let i=0;i<notes.length;i++) {
      const key=soundingPitch(track,i);
      if (key<0) continue;
      // The legacy kit maps the transposed key through its octave table.
      // Preserve the sounding GM key after the roll applies transpose.
      const pitch=key-track.transpose;
      const duration=(gateEnd(notes,i,track.hold)-i)*ticks;
      events.push({start:i*ticks,duration,pitch,velocity:100});
    }
    return {...controls,events};
  });
  return {...project,version:3,bars:barCount(project),ppq,tracks};
}
