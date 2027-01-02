import {gateEnd,soundingPitch} from './notes.mjs';
import {clock,timingMaps} from './clock.mjs';
import {BEND,PROGRAM} from './roll.mjs';

const legacy=480, ticks=legacy/4;
const program={epiano:4,felt:0,bass:38};
const name={epiano:'Electric piano',felt:'Felt upright',bass:'Bass',kit:'Drums',texel:'Texel'};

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

function gridLane(track,index) {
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

function textEvent(kind,text) {
  const bytes=new TextEncoder().encode(text);
  return [0xff,kind,...delta(bytes.length),...bytes];
}

function rollLane(track,index,length,lyrics) {
  const {instrument,muted,level,transpose}=track;
  // Skip the General MIDI drum channel when assigning melodic defaults.
  const slot=index%15;
  const channel=track.channel??(instrument==='kit'?9:slot<9?slot:slot+1);
  const events=[],messages=[];
  const title=track.name??(track.channel===undefined?(index+1)+' '+name[instrument]:null);
  if (title) {
    const bytes=new TextEncoder().encode(title);
    events.push(0,0xff,3,...delta(bytes.length),...bytes);
  }
  const initial=track.program??(track.channel===undefined?program[instrument]:undefined);
  if (initial!==undefined) events.push(0,0xc0|channel,initial);
  if (!muted && level>0) {
    for (const {tick,controller,value} of track.controls??[]) {
      if (controller===PROGRAM) messages.push([tick,1,0xc0|channel,value]);
      else if (controller===BEND) messages.push([tick,1,0xe0|channel,value&127,value>>>7]);
      else messages.push([tick,1,0xb0|channel,controller,value]);
    }
    for (const {start,duration,pitch,velocity} of track.events) {
      const key=Math.min(127,Math.max(0,pitch+transpose));
      messages.push([start,2,0x90|channel,key,Math.max(1,Math.round(velocity*level/100))]);
      messages.push([start+duration,0,0x80|channel,key,0]);
    }
  }
  if (track.channel!==undefined && !messages.length && initial===undefined)
    events.push(0,0xff,0x20,1,channel);
  for (const line of lyrics??[]) messages.push([line.tick,1,...textEvent(5,line.text)]);
  // At the same tick, release old keys before new attacks. Stable sort
  // preserves the original order within chords and controller sequences.
  messages.sort((a,b)=>a[0]-b[0] || a[1]-b[1]);
  let at=0;
  for (const [tick,,...message] of messages) {
    events.push(...delta(tick-at),...message);
    at=tick;
  }
  return end(events,length-at);
}

// One conductor and one MTrk per instrument. Empty and muted tracks keep
// their order and final rest when the file opens in a DAW.
export function midiFile(project) {
  const {version,tracks,ppq=legacy,sections=[],lyrics=[]}=project;
  const length=version===3?clock(project).ticks:tracks[0].notes.length*ticks;
  const {tempos,meters}=timingMaps(project);
  const header=chunk('MThd',[0,1,0,1+tracks.length,ppq>>>8,ppq&255]);
  const events=[],conductorEvents=[];
  for (const {tick,micros} of tempos)
    conductorEvents.push([tick,0xff,0x51,3,micros>>>16,(micros>>>8)&255,micros&255]);
  for (const {tick,numerator,denominator,clocks=24,thirtySeconds=8} of meters)
    conductorEvents.push([tick,0xff,0x58,4,numerator,Math.log2(denominator),clocks,thirtySeconds]);
  for (const {tick,text} of sections) conductorEvents.push([tick,...textEvent(6,text)]);
  const byTrack=new Map();
  for (const line of lyrics) {
    if (line.track===undefined) conductorEvents.push([line.tick,...textEvent(5,line.text)]);
    else {
      if (!byTrack.has(line.track)) byTrack.set(line.track,[]);
      byTrack.get(line.track).push(line);
    }
  }
  let at=0;
  for (const [tick,...message] of conductorEvents.sort((a,b)=>a[0]-b[0])) {
    events.push(...delta(tick-at),...message);
    at=tick;
  }
  const conductor=end(events,length-at);
  const instruments=tracks.flatMap(version===3?(track,i)=>rollLane(track,i,length,byTrack.get(i)):gridLane);
  return Uint8Array.from([...header,...conductor,...instruments]);
}
