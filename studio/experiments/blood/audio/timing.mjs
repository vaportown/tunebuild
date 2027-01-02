import {MAX_BARS,MIN_BPM,MAX_BPM,clock,readTiming} from '../project/clock.mjs';
import {MAX_PPQ} from '../project/roll.mjs';

// Use absolute frame positions on both sides of the worker boundary. Sum
// integer tick × microsecond spans before rounding once at the requested tick.
export const rate=44100;
export function frameAt(project,tick,map) {
  if (!project.tempos) return Math.round(tick*60*rate/(project.ppq*project.bpm));
  const elapsed=(map??clock(project)).elapsed(tick);
  // 44,100 / 1,000,000 = 441 / 10,000. Split the multiplication to keep
  // even the longest allowed source clock inside safe integer precision.
  const divisor=project.ppq*10000,whole=Math.floor(elapsed/divisor);
  return whole*441+Math.round((elapsed%divisor)*441/divisor);
}

export function tickAt(project,frame,map=clock(project)) {
  const tick=map.tickAt(frame/rate),nearest=Math.round(tick);
  const bar=map.barAt(tick);
  if (frameAt(project,bar.start,map)===frame) return bar.start;
  if (bar.end<map.ticks && frameAt(project,bar.end,map)===frame) return bar.end;
  // A seek to a snapped tick should return to that tick after rounding a
  // half-frame. Preserve the continuous position between tick boundaries.
  if (frameAt(project,nearest,map)===frame) return nearest;
  return tick;
}

export function rollSpan(project,{startTick=0,endTick,soloTrack=-1,soloEvent=-1}={}) {
  if (!Number.isInteger(project.bars) || project.bars<1 || project.bars>MAX_BARS ||
      !Number.isInteger(project.ppq) || project.ppq<1 || project.ppq>MAX_PPQ ||
      !Number.isInteger(project.bpm) || project.bpm<MIN_BPM || project.bpm>MAX_BPM)
    throw RangeError('Check the tempo and length of this project.');
  readTiming(project);
  const map=clock(project),limit=map.ticks,at=t=>frameAt(project,t,map);
  if (!Number.isInteger(soloTrack) || soloTrack < -1 || soloTrack>=project.tracks.length ||
      !Number.isInteger(soloEvent) || soloEvent < -1)
    throw RangeError('Select a track and a note in the piano roll.');
  if (soloEvent>=0) {
    const event=project.tracks[soloTrack]?.events[soloEvent];
    if (!event) throw RangeError('Select a note to audition.');
    const from=at(event.start),gate=at(event.start+event.duration)-from;
    const bar=map.barAt(event.start),length=at(bar.end)-at(bar.start);
    const total=Math.min(4*rate,Math.max(Math.round(.4*rate),Math.min(length,gate+Math.round(.35*rate))));
    return {from,total,edges:[0,total],count:1};
  }
  endTick??=limit;
  if (!Number.isInteger(startTick) || !Number.isInteger(endTick) ||
      startTick<0 || endTick>limit || endTick<=startTick)
    throw RangeError('Choose a playback range inside the song.');
  const from=at(startTick),total=at(endTick)-from;
  if (total<1) throw RangeError('Choose a longer playback range.');
  const edges=[0];
  // Keep the worker and native bridge bounded even for very slow or wide
  // bars. Merge sub-50 ms pickups with the following scheduling block.
  function boundary(end) {
    const offset=at(end)-from;
    const blocks=Math.ceil((offset-edges.at(-1))/(4*rate));
    for (let i=blocks;i>1;i--) edges.push(edges.at(-1)+Math.floor((offset-edges.at(-1))/i));
    if (offset-edges.at(-1)>=rate/20 && total-offset>=rate/20) edges.push(offset);
  }
  if (project.meters || project.tempos) {
    for (const {end} of map.bars) if (end>startTick && end<endTick) boundary(end);
  } else {
    const bar=project.ppq*4;
    for (let t=startTick+bar;t<endTick;t+=bar) boundary(t);
  }
  boundary(endTick);
  edges.push(total);
  return {from,total,edges,count:edges.length-1};
}

// The first pass can be shorter than the repeating section, e.g. when
// starting halfway through the selected loop. A WAV always spans the song.
export function rollPlayback({project,cursor=0,lane,eventIndex,loopStart,loopEnd},kind,loop) {
  const span=options=>({...rollSpan(project,options),options});
  const map=clock(project),limit=map.ticks;
  const length=frameAt(project,limit,map);
  if (kind==='audition') {
    if (!Number.isInteger(eventIndex) || eventIndex<0) throw RangeError('Select a note to audition.');
    const first=span({soloTrack:lane,soloEvent:eventIndex});
    return {first,repeat:first,length};
  }
  if (kind==='wav') {
    const first=span({});
    return {first,repeat:first,length};
  }
  const range=loop && loopEnd>loopStart;
  const start=range?loopStart:0,endTick=range?loopEnd:limit;
  const startTick=cursor<start || cursor>=endTick?start:cursor;
  const first=span({startTick,endTick});
  const repeat=!loop || start===startTick?first:span({startTick:start,endTick});
  return {first,repeat,length};
}
