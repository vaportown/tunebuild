import {MAX_BARS} from '../project/arrangement.mjs';
import {MAX_PPQ} from '../project/roll.mjs';

// Use absolute frame positions on both sides of the worker boundary. Two
// adjacent spans therefore join at the same sample even at fractional tempos.
export const rate=44100;
export const frameAt=(project,tick)=>Math.round(tick*60*rate/(project.ppq*project.bpm));

export function rollSpan(project,{startTick=0,endTick,soloTrack=-1,soloEvent=-1}={}) {
  const bar=project.ppq*4,limit=project.bars*bar;
  if (!Number.isInteger(project.bars) || project.bars<1 || project.bars>MAX_BARS ||
      !Number.isInteger(project.ppq) || project.ppq<1 || project.ppq>MAX_PPQ ||
      !Number.isInteger(project.bpm) || project.bpm<60 || project.bpm>180)
    throw RangeError('Check the tempo and length of this project.');
  if (!Number.isInteger(soloTrack) || soloTrack < -1 || soloTrack>=project.tracks.length ||
      !Number.isInteger(soloEvent) || soloEvent < -1)
    throw RangeError('Select a track and a note in the piano roll.');
  if (soloEvent>=0) {
    const event=project.tracks[soloTrack]?.events[soloEvent];
    if (!event) throw RangeError('Select a note to audition.');
    const from=frameAt(project,event.start),gate=frameAt(project,event.start+event.duration)-from;
    const total=Math.min(frameAt(project,bar),Math.max(Math.round(.4*rate),gate+Math.round(.35*rate)));
    return {from,total,edges:[0,total],count:1};
  }
  endTick??=limit;
  if (!Number.isInteger(startTick) || !Number.isInteger(endTick) ||
      startTick<0 || endTick>limit || endTick<=startTick)
    throw RangeError('Choose a playback range inside the song.');
  const from=frameAt(project,startTick),total=frameAt(project,endTick)-from;
  if (total<1) throw RangeError('Choose a longer playback range.');
  const edges=[0];
  for (let t=startTick+bar;t<endTick;t+=bar) {
    const offset=frameAt(project,t)-from;
    if (offset<total) edges.push(offset);
  }
  edges.push(total);
  return {from,total,edges,count:edges.length-1};
}

// The first pass can be shorter than the repeating section, e.g. when
// starting halfway through the selected loop. A WAV always spans the song.
export function rollPlayback({project,cursor=0,lane,eventIndex,loopStart,loopEnd},kind,loop) {
  const span=options=>({...rollSpan(project,options),options});
  const limit=project.ppq*4*project.bars;
  const length=frameAt(project,limit);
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
