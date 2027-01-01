import {MAX_BARS} from './arrangement.mjs';
import {validateProject} from './index.mjs';
import {BEND,PROGRAM,MAX_TRACKS,MAX_EVENTS,MAX_PPQ,rollTrack,validTrackName} from './roll.mjs';
import {MAX_LABELS,readText,labelLimit} from './timeline.mjs';

export const MAX_MIDI_BYTES=2*1024*1024;
const instruments={'Electric piano':'epiano',Bass:'bass',Drums:'kit',Texel:'texel'};

function check(test,message='Choose a complete Standard MIDI File.') {
  if (!test) throw new TypeError(message);
}

function checkSize(size) {
  check(Number.isInteger(size) && size>0 && size<=MAX_MIDI_BYTES,'Choose a MIDI file up to 2 MiB.');
}

// One bounded reader per MTrk. Meta events and system-exclusive bytes are
// never executed or sent to a device. Only bounded, printable names,
// markers and lyrics can become part of the project.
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

function trackName(bytes) {
  if (!bytes.length || bytes.length>3*96) return;
  let text;
  try {text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch {return;}
  if (validTrackName(text)) return text;
}

// MIDI identifies a release by channel and pitch. Pair repeated attacks
// with releases in arrival order, without shifting a long queue on every off.
function pendingNotes() {
  const pending=new Map();
  return {
    start(key,event) {
      if (!pending.has(key)) pending.set(key,{head:0,items:[]});
      pending.get(key).items.push(event);
    },
    stop(key,time) {
      const list=pending.get(key);
      if (!list) return;
      const event=list.items[list.head++];
      event.duration=Math.max(1,time-event.start);
      if (list.head===list.items.length) pending.delete(key);
    },
  };
}

export function importMidi(bytes,options={}) {
  check(bytes instanceof Uint8Array);
  checkSize(bytes.byteLength);
  const file=reader(bytes),header=file.chunk('MThd');
  const format=header.short(),count=header.short(),ppq=header.short();
  check(header.done() && (format===0 && count===1 || format===1 && count>=1 && count<=128),
    'Choose a format 0 or 1 MIDI file with up to 128 tracks.');
  check(ppq>0 && ppq<=MAX_PPQ,'Choose a MIDI file timed in ticks per beat.');
  const tracks=[],sections=[],lyrics=[];
  let tempo,notes=0,lastTick=0,events=0,skippedText=0;
  function countEvent() {
    check(++events<=MAX_EVENTS,'Choose a MIDI file with up to 65,536 notes and controls.');
  }
  for (let i=0;i<count;i++) {
    const track=file.chunk('MTrk'),channels=new Map(),pending=pendingNotes();
    const lyricStart=lyrics.length;
    let time=0,running,name,prefix;
    function part(channel) {
      if (!channels.has(channel)) {
        check(tracks.length+channels.size<MAX_TRACKS,'Choose a MIDI file with up to 64 instrument tracks.');
        const lane=rollTrack();
        if (channel!==undefined) lane.channel=channel;
        channels.set(channel,lane);
      }
      return channels.get(channel);
    }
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
        } else if (kind===5 || kind===6) {
          const text=readText(value);
          if (text===undefined) {skippedText++;continue;}
          check(sections.length+lyrics.length<MAX_LABELS,labelLimit);
          (kind===5?lyrics:sections).push({tick:time,text});
        } else if (kind===3 && time===0 && name===undefined) name=trackName(value);
        else if (kind===32 && value.length===1 && value[0]<16) prefix=value[0];
        continue;
      }
      running=status;
      const op=status>>4,ch=status&15;
      const a=first<128?first:track.data();
      const b=op===12 || op===13?0:track.data();
      const key=ch*128+a;
      if (op===8 || (op===9 && !b)) pending.stop(key,time);
      else if (op===9) {
        countEvent();
        notes++;
        const event={start:time,duration:0,pitch:a,velocity:b};
        part(ch).events.push(event);
        pending.start(key,event);
      } else if (op===11 || op===12 || op===14) {
        const lane=part(ch);
        // Keep bank-select CCs before their program change.
        if (op===12 && time===0 && lane.program===undefined && !lane.controls?.length) lane.program=a;
        else {
          countEvent();
          const controller=op===11?a:op===12?PROGRAM:BEND;
          const value=op===11?b:op===12?a:a+128*b;
          (lane.controls??=[]).push({tick:time,controller,value});
        }
      }
    }
    // Format 1 normally starts with a conductor. Keep silent instrument
    // tracks and the trailing rest measured by the longest end marker.
    if (!channels.size && (i>0 || count===1)) part(prefix);
    // A lyric meta event has no channel. Attach it only when the source
    // track identifies a single instrument. Otherwise keep it on the song.
    if (channels.size===1)
      for (let j=lyricStart;j<lyrics.length;j++) lyrics[j].track=tracks.length;
    const match=/^(\d{1,2}) (Electric piano|Bass|Drums|Texel)$/.exec(name);
    const known=match && Number(match[1])===i?instruments[match[2]]:undefined;
    for (const lane of channels.values()) {
      if (name) lane.name=name;
      const initial=lane.program??lane.controls?.find(c=>c.tick===0&&c.controller===PROGRAM)?.value;
      const bass=initial>=32 && initial<40;
      lane.instrument=known??(lane.channel===9?'kit':bass?'bass':'epiano');
      if (lane.instrument==='texel' && !options.texel) lane.instrument='epiano';
      for (const event of lane.events) {
        // Close a missing release at the track boundary. A zero-tick
        // strike takes the shortest positive gate the format can store.
        if (!event.duration) event.duration=Math.max(1,time-event.start);
        lastTick=Math.max(lastTick,event.start+event.duration);
      }
      tracks.push(lane);
    }
  }
  check(file.done());
  const bpm=tempo?Math.round(60e6/tempo):120;
  check(bpm>=60 && bpm<=180,'Choose a MIDI file from 60 to 180 bpm.');
  const bars=Math.max(1,Math.ceil(lastTick/(4*ppq)));
  check(bars<=MAX_BARS,'Choose a MIDI file up to 256 bars.');
  try {
    const input={version:3,title:'MIDI import',bpm,bars,ppq,tracks};
    if (sections.length) input.sections=sections;
    if (lyrics.length) input.lyrics=lyrics;
    const project=validateProject(input,options);
    return {project,notes,omitted:0,shifted:0,...(skippedText?{skippedText}:{})};
  } catch (error) {
    if (error instanceof RangeError)
      throw RangeError('These MIDI events exceed the 2 MiB project limit. Choose a shorter section or fewer tracks.');
    throw error;
  }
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
