import {gateEnd,soundingPitch} from './notes.mjs';

const ppq=480, ticks=ppq/4;
const program={epiano:4,bass:38};
const name={epiano:'Electric piano',bass:'Bass',kit:'Drums',texel:'Texel'};

function chunk(tag,bytes) {
  const length=bytes.length;
  return [...new TextEncoder().encode(tag),length>>>24,(length>>>16)&255,
    (length>>>8)&255,length&255,...bytes];
}

function delta(n) {
  const bytes=[n&127];
  while (n>>>=7) bytes.unshift(0x80|(n&127));
  return bytes;
}

function end(events,rest) {
  return chunk('MTrk',[...events,...delta(rest),0xff,0x2f,0]);
}

function lane(track,index) {
  const channel=track.instrument==='kit'?9:index;
  const title=new TextEncoder().encode((index+1)+' '+name[track.instrument]);
  const events=[0,0xff,3,title.length,...title];
  if (Object.hasOwn(program,track.instrument))
    events.push(0,0xc0|channel,program[track.instrument]);
  let at=0;
  const velocity=Math.round(track.level*127/100);
  if (!track.muted && velocity>0) {
    for (let i=0;i<track.notes.length;i++) {
      const key=soundingPitch(track,i);
      if (key===-1) continue;
      const end=gateEnd(track.notes,i,track.hold);
      events.push(...delta(i*ticks-at),0x90|channel,key,velocity,...delta((end-i)*ticks),0x80|channel,key,0);
      at=end*ticks;
    }
  }
  return end(events,track.notes.length*ticks-at);
}

// A format 1 conductor track plus four stable lane tracks. Even an empty or
// muted lane keeps its order and final rest when the file opens in a DAW.
export function midiFile({bpm,tracks}) {
  const micros=Math.round(60e6/bpm);
  const header=chunk('MThd',[0,1,0,1+tracks.length,ppq>>>8,ppq&255]);
  const conductor=end([0,0xff,0x51,3,micros>>>16,(micros>>>8)&255,micros&255,
    0,0xff,0x58,4,4,2,24,8],tracks[0].notes.length*ticks);
  return Uint8Array.from([...header,...conductor,...tracks.flatMap(lane)]);
}
