import {MAX_BARS,STEPS,withBars} from './arrangement.mjs';
import {createProject,validateProject} from './index.mjs';
import {kitPitch} from './notes.mjs';

export const MAX_MIDI_BYTES=2*1024*1024;
const instruments={'Electric piano':'epiano',Bass:'bass',Drums:'kit',Texel:'texel'};

function check(test,message='Choose a complete Standard MIDI File.') {
  if (!test) throw new TypeError(message);
}

function checkSize(size) {
  check(Number.isInteger(size) && size>0 && size<=MAX_MIDI_BYTES,'Choose a MIDI file up to 2 MiB.');
}

// One bounded reader per MTrk. Meta events and system-exclusive bytes are
// never executed or sent to a device. Track names are only matched against
// the four names emitted by Studio, never used as DOM content.
function reader(bytes) {
  let pos=0;
  function take(n) {
    check(pos+n<=bytes.length);
    pos+=n;
    return bytes.subarray(pos-n,pos);
  }
  function byte() {
    check(pos<bytes.length);
    return bytes[pos++];
  }
  function data() {
    const b=byte();
    check(b<128);
    return b;
  }
  function length() {
    let n=0;
    for (let i=0;i<4;i++) {
      const b=byte();
      n=n*128+(b&127);
      if (b<128) return n;
    }
    throw TypeError('Invalid MIDI event length.');
  }
  function chunk(name) {
    check(String.fromCharCode(...take(4))===name);
    return reader(take(byte()*16777216+byte()*65536+byte()*256+byte()));
  }
  return {take,byte,data,length,chunk,short:()=>byte()*256+byte(),done:()=>pos===bytes.length};
}

function parse(bytes) {
  const file=reader(bytes),header=file.chunk('MThd');
  const format=header.short(),count=header.short(),ppq=header.short();
  check(header.done() && (format===0 && count===1 || format===1 && count>=1 && count<=128),
    'Choose a format 0 or 1 MIDI file with up to 128 tracks.');
  check(ppq>0 && ppq<32768,'Choose a MIDI file timed in ticks per beat.');
  const groups=[],slots=new Map();
  let tempo,notes=0,lastTick=0,steps=0;
  for (let i=0;i<count;i++) {
    const track=file.chunk('MTrk'),channels=new Map(),programs=new Uint8Array(16);
    let time=0,running,slot;
    for (;;) {
      time+=track.length();
      check(time<=MAX_BARS*ppq*4,'Choose a MIDI file up to 256 bars.');
      const first=track.byte(),status=first>=128?first:running;
      check(status);
      if (status>=240) {
        running=undefined;
        if (status===240 || status===247) {track.take(track.length());continue;}
        check(status===255);
        const kind=track.data(),value=track.take(track.length());
        if (kind===47) {
          check(value.length===0 && track.done());
          lastTick=Math.max(lastTick,time);
          break;
        }
        if (kind===81) {
          check(value.length===3);
          const micros=value[0]*65536+value[1]*256+value[2];
          check(micros && (tempo===undefined?time===0:tempo===micros),'Choose a MIDI file with one constant tempo.');
          tempo=micros;
        } else if (kind===88) {
          check(value.length===4 && value[0]===4 && value[1]===2,'Choose a MIDI file in 4/4.');
        } else if (kind===3 && time===0 && value.length<32) {
          const match=/^([1-4]) (Electric piano|Bass|Drums|Texel)$/.exec(String.fromCharCode(...value));
          if (match && +match[1]===i) {
            slot=i-1;
            slots.set(slot,instruments[match[2]]);
          }
        }
        continue;
      }
      running=status;
      const op=status>>4,ch=status&15;
      const a=first<128?first:track.data();
      const b=op===12 || op===13?0:track.data();
      if (op===12) programs[ch]=a;
      if (op!==9 || !b) continue;
      check(++notes<=65536,'Choose a MIDI file with up to 65,536 note starts.');
      if (!channels.has(ch)) {
        const instrument=slots.get(slot)??(ch===9?'kit':programs[ch]>=32 && programs[ch]<40?'bass':'epiano');
        const group={slot,instrument,events:[]};
        channels.set(ch,group);
        groups.push(group);
      }
      const step=Math.round(time*4/ppq);
      steps=Math.max(steps,step+1);
      channels.get(ch).events.push({step,key:a,velocity:b});
    }
  }
  check(file.done());
  const bpm=tempo?Math.round(60e6/tempo):120;
  check(bpm>=60 && bpm<=180,'Choose a MIDI file from 60 to 180 bpm.');
  const bars=Math.max(1,Math.ceil(lastTick/(4*ppq)),Math.ceil(steps/STEPS));
  check(bars<=MAX_BARS,'Choose a MIDI file up to 256 bars.');
  return {groups,slots,bpm,bars,notes};
}

function place(lane,event) {
  const {step,key}=event;
  const pitch=lane.instrument==='kit'?kitPitch(key):key;
  if (pitch<0 || lane.notes[step]!==-1) return false;
  lane.notes[step]=pitch;
  lane.total+=event.velocity;
  lane.hits++;
  return true;
}

function fillTrack(track,lane) {
  const {instrument,notes,total,hits}=lane;
  track.instrument=instrument;
  track.notes=notes;
  if (!hits) return 0;
  track.level=Math.max(1,Math.round(total*100/(hits*127)));
  if (instrument==='kit') return 0;
  const keys=notes.filter(n=>n!==-1);
  // Preserve transposed pitches from our own exports, including 24 and 96.
  const shift=Math.max(-12,Math.min(12,Math.max(Math.max(...keys)-84,Math.min(0,Math.min(...keys)-36))));
  track.transpose=shift;
  let shifted=0;
  for (let i=0;i<notes.length;i++) {
    if (notes[i]===-1) continue;
    notes[i]-=shift;
    if (notes[i]<36 || notes[i]>84) shifted++;
    while (notes[i]<36) notes[i]+=12;
    while (notes[i]>84) notes[i]-=12;
  }
  return shifted;
}

export function importMidi(bytes,options={}) {
  check(bytes instanceof Uint8Array);
  checkSize(bytes.byteLength);
  const {groups,slots,bars,bpm,notes}=parse(bytes);
  const project=withBars(createProject(),bars);
  project.bpm=bpm;
  project.title='MIDI import';
  const lanes=Array(4).fill(null);
  function reserve(instrument,slot) {
    const index=slot!=null && !lanes[slot]?slot:lanes.indexOf(null);
    if (index<0) return null;
    return lanes[index]={instrument,notes:Array(bars*STEPS).fill(-1),total:0,hits:0};
  }
  // Keep Studio track numbers. For other files reserve the busiest parts
  // first, then split simultaneous attacks into available matching lanes.
  if (groups.length>4) groups.sort((a,b)=>b.events.length-a.events.length);
  for (const group of groups) group.lane=reserve(group.instrument,group.slot);
  let omitted=0,shifted=0;
  for (const {instrument,lane,events} of groups) {
    for (const event of events) {
      if (lane && place(lane,event)) continue;
      if (instrument==='kit' && kitPitch(event.key)<0) {omitted++;continue;}
      if (lanes.some(l=>l?.instrument===instrument && place(l,event))) continue;
      const spare=reserve(instrument);
      if (spare) place(spare,event);
      else omitted++;
    }
  }
  check(!notes || omitted<notes,'This MIDI file has no supported notes.');
  for (const [i,track] of project.tracks.entries()) {
    const lane=lanes[i]??reserve(slots.get(i)??track.instrument,i);
    shifted+=fillTrack(track,lane);
  }
  return {project:validateProject(project,options),notes:notes-omitted,omitted,shifted};
}

export async function readMidi(file,{signal,...options}={}) {
  signal?.throwIfAborted();
  checkSize(file.size);
  const bytes=new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();
  check(bytes.length===file.size);
  return importMidi(bytes,options);
}

export function importBase64(value,options) {
  check(typeof value==='string' && value.length<=Math.ceil(MAX_MIDI_BYTES/3)*4,'Choose a MIDI file up to 2 MiB.');
  const raw=atob(value);
  return importMidi(Uint8Array.from(raw,c=>c.charCodeAt(0)),options);
}
