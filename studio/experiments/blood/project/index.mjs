import {midiFile} from './midi.mjs';
import {MAX_BARS,STEPS,withBars} from './arrangement.mjs';
import {BEND,PROGRAM,MAX_TRACKS,MAX_EVENTS,MAX_PPQ,validTrackName} from './roll.mjs';
import {MAX_TICKS,MIN_BPM,MAX_BPM,clock,readTiming} from './clock.mjs';
import {readTimeline} from './timeline.mjs';

// Every saved document and history snapshot has the same UTF-8 limit.
export const MAX_PROJECT_BYTES=2*1024*1024;
export const TEXEL_COUNT=60;
const documentKeys=['version','title','bpm','tracks'];
const mixerKeys=['instrument','muted','level','transpose','preset','color','motion'];
const laneKeys=[...mixerKeys,'notes'],rollKeys=[...mixerKeys,'events'];
const identityKeys=['name','channel','program','controls'];
const noteKeys=['start','duration','pitch','velocity'],controlKeys=['tick','controller','value'];
const instruments=['epiano','bass','kit','texel'];
const available=texel=>typeof texel?.validatePatch==='function';

function check(ok,field) {
  if (!ok) throw new TypeError('Invalid TuneBuild '+field+'.');
}

// Require the exact JSON shape. Never spread input objects into a saved file.
function record(input,keys,field) {
  check(input!==null && typeof input==='object' && !Array.isArray(input) &&
    Object.keys(input).length===keys.length && keys.every(k=>Object.hasOwn(input,k)),field);
}

function integer(value,min,max,field) {
  check(Number.isInteger(value) && value>=min && value<=max,field);
  return value;
}

function label(value,field) {
  check(typeof value==='string' && value.length<=96 && value.trim().length>0 &&
    !/[\u0000-\u001f\u007f-\u009f\ud800-\udfff]/u.test(value) &&
    !/(?:[a-z][a-z\d+.-]*:\/\/|\b(?:data|file|javascript):)/i.test(value),field);
  return value;
}

export function validateTexelPatch(input,{texel=null}={}) {
  if (!available(texel)) throw new Error('Open this project in a build with Texel.');
  const patch=texel.validatePatch(input);
  label(patch.name,'patch name');
  return patch;
}

export function validateTexelBank(input,{texel=null}={}) {
  const read=input?.format==='TXM1'?texel?.validateMovement:
    input?.format==='TXI1'?texel?.validateInstrument:null;
  if (!read) throw Error('Choose a playable instrument in a build with Texel 0.4.');
  const file=read(input);
  label(file.name,'instrument name');
  return file;
}

export function validateBankControls(input) {
  record(input,['color','motion'],'instrument controls');
  const {color,motion}=input;
  check([color,motion].every(n=>Number.isFinite(n) && n>=0 && n<=1),'instrument controls');
  return {color,motion};
}

function readRoll(input,track,roll) {
  const {events,controls}=input;
  const hasControls=Object.hasOwn(input,'controls');
  check(Array.isArray(events) && (!hasControls || Array.isArray(controls)),'event list');
  roll.remaining-=events.length+(hasControls?controls.length:0);
  check(roll.remaining>=0,'event count');
  if (Object.hasOwn(input,'name')) {
    check(validTrackName(input.name),'track name');
    track.name=input.name;
  }
  if (Object.hasOwn(input,'channel')) track.channel=integer(input.channel,0,15,'MIDI channel');
  if (Object.hasOwn(input,'program')) track.program=integer(input.program,0,127,'MIDI program');
  // Sort by time only. Chord order and simultaneous control messages are
  // stable, even when an editor appends a note before an earlier one.
  track.events=Array.from({length:events.length},(_,i)=>{
    const event=events[i];
    record(event,noteKeys,'note event');
    const start=integer(event.start,0,roll.ticks-1,'note start');
    return {start,duration:integer(event.duration,1,roll.ticks-start,'note duration'),
      pitch:integer(event.pitch,0,127,'pitch'),velocity:integer(event.velocity,1,127,'velocity')};
  }).sort((a,b)=>a.start-b.start);
  if (hasControls) track.controls=Array.from({length:controls.length},(_,i)=>{
    const change=controls[i];
    record(change,controlKeys,'MIDI control');
    const controller=integer(change.controller,0,PROGRAM,'MIDI controller');
    return {tick:integer(change.tick,0,roll.ticks,'control time'),controller,
      value:integer(change.value,0,controller===BEND?16383:127,'control value')};
  }).sort((a,b)=>a.tick-b.tick);
}

function lane(input,texel,midi,bars,roll) {
  const hasPatch=input!=null && Object.hasOwn(input,'patch');
  const hasBank=input!=null && Object.hasOwn(input,'bank');
  const hasBankControls=hasBank && Object.hasOwn(input,'bankControls');
  const hasHold=input!=null && Object.hasOwn(input,'hold');
  const keys=roll?[...rollKeys,...identityKeys.filter(k=>input!=null && Object.hasOwn(input,k))]:[...laneKeys];
  if (hasPatch) keys.push('patch');
  if (hasBank) keys.push('bank');
  if (hasBankControls) keys.push('bankControls');
  if (hasHold) keys.push('hold');
  record(input,keys,'track');
  const {instrument,notes,muted}=input;
  check(instruments.includes(instrument) || (roll && instrument==='felt'),'instrument');
  check(typeof muted==='boolean','mute');
  const track={instrument};
  if (roll) readRoll(input,track,roll);
  else {
    check(Array.isArray(notes) && notes.length===bars*STEPS,'note grid');
    track.notes=Array.from({length:notes.length},(_,i)=>{
      const pitch=notes[i];
      return pitch===-1?-1:integer(pitch,36,84,'note');
    });
  }
  Object.assign(track,{muted,
    level:integer(input.level,0,100,'level'),
    transpose:integer(input.transpose,-12,12,'transpose'),
    preset:integer(input.preset,0,TEXEL_COUNT-1,'preset'),
    color:integer(input.color,0,100,'color'),
    motion:integer(input.motion,0,100,'motion')});
  check(!hasPatch || instrument==='texel','patch assignment');
  check(!hasBank || (instrument==='texel' && !hasPatch),'instrument assignment');
  if (hasBankControls) {
    const controls=validateBankControls(input.bankControls);
    if (!midi) track.bankControls=controls;
  }
  if (hasHold) {
    check(instrument==='texel' && typeof input.hold==='boolean','note hold');
    track.hold=input.hold;
  }
  // MIDI has no synth state. It can take notes out of a project without
  // reading the optional model, even on a host without the instrument.
  if (!midi && instrument==='texel') {
    if (!available(texel)) throw new Error('Open this project in a build with Texel.');
    if (hasPatch) track.patch=validateTexelPatch(input.patch,{texel});
    else if (hasBank) track.bank=validateTexelBank(input.bank,{texel});
    else if (texel.presets && track.preset>=texel.presets.length)
      throw new Error('Open this project in a build with the selected Texel preset.');
  }
  return track;
}

export function validateTrack(input,{texel=null}={}) {
  // Preset operations have a single track. Check the exact song boundary
  // when it is applied to a document with known length and PPQ.
  if (input!=null && Object.hasOwn(input,'events'))
    return lane(input,texel,false,null,{ticks:MAX_TICKS,remaining:MAX_EVENTS});
  return lane(input,texel,false,integer(input?.notes?.length/STEPS,1,MAX_BARS,'note grid'));
}

function document(input,texel,midi) {
  const version=input?.version;
  if (![1,2,3].includes(version)) throw new TypeError('Unsupported TuneBuild project version.');
  const extra=version===3?['bars','ppq',...['sections','lyrics','tempos','meters'].filter(k=>Object.hasOwn(input,k))]:
    version===2?['bars']:[];
  record(input,[...documentKeys,...extra],'document');
  const bars=version===1?1:integer(input.bars,version===3?1:2,MAX_BARS,'bar count');
  const title=label(input.title,'title');
  const bpm=integer(input.bpm,version===3?MIN_BPM:60,version===3?MAX_BPM:180,'tempo');
  check(Array.isArray(input.tracks),'track count');
  if (version===3) {
    const ppq=integer(input.ppq,1,MAX_PPQ,'ticks per beat');
    const count=integer(input.tracks.length,1,MAX_TRACKS,'track count');
    const maps=readTiming(input);
    const roll={ticks:clock({bars,bpm,ppq,...maps}).ticks,remaining:MAX_EVENTS};
    const tracks=Array.from({length:count},(_,i)=>lane(input.tracks[i],texel,midi,bars,roll));
    const timeline=readTimeline(input,roll.ticks,count);
    return {version,title,bpm,bars,ppq,tracks,...timeline,...maps};
  }
  check(input.tracks.length===4,'track count');
  const tracks=Array.from({length:4},(_,i)=>lane(input.tracks[i],texel,midi,bars));
  return withBars({version:1,title,bpm,tracks},bars);
}

export function createProject({texel=null}={}) {
  const tracks=['epiano','bass','kit',available(texel)?'texel':'epiano'].map(instrument=>({
    instrument,notes:Array(16).fill(-1),muted:false,level:80,transpose:0,preset:0,color:50,motion:50,
  }));
  tracks[0].notes[0]=60;
  return {version:1,title:'Untitled',bpm:120,tracks};
}

export function validateProject(input,{texel=null}={}) {
  const value=document(input,texel,false);
  if (value.version===3 || value.tracks.some(t=>t.bank)) checkedJSON(value);
  return value;
}

export function encodeMidi(project) {
  const value=document(project,null,true);
  if (value.version===3) checkedJSON(value);
  return midiFile(value);
}

function checkSize(n) {
  if (!Number.isInteger(n) || n<=0 || n>MAX_PROJECT_BYTES)
    throw new RangeError('Choose a nonempty TuneBuild project up to 2 MiB.');
}

export function parseProject(input,options) {
  if (typeof input==='string') {
    checkSize(input.length);
    checkSize(new TextEncoder().encode(input).length);
  } else {
    check(input instanceof Uint8Array,'file input');
    checkSize(input.byteLength);
    input=new TextDecoder('utf-8',{fatal:true}).decode(input);
  }
  let project;
  try {project=JSON.parse(input);}
  catch {throw new TypeError('Choose a valid TuneBuild JSON file.');}
  return validateProject(project,options);
}

export async function readProject(file,{texel=null,signal}={}) {
  signal?.throwIfAborted();
  checkSize(file.size);
  const bytes=new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();
  check(bytes.length===file.size,'file size');
  return parseProject(bytes,{texel});
}

function checkedJSON(project) {
  const json=JSON.stringify(project);
  checkSize(new TextEncoder().encode(json).length);
  return json;
}

export function serializeProject(project,{texel=null}={}) {
  return checkedJSON(document(project,texel,false));
}

// Canonical strings isolate every revision from its caller. Validate and
// serialize before moving the cursor so a failed import keeps both stacks.
export function history(initial,{texel=null}={}) {
  const encode=next=>serializeProject(next,{texel});
  const entries=[encode(initial)];
  let cursor=0,lastGroup;
  const current=()=>JSON.parse(entries[cursor]);
  return {
    get current(){return current();},
    get canUndo(){return cursor>0;},
    get canRedo(){return cursor<entries.length-1;},
    push(next,{group}={}) {
      const json=encode(next);
      if (json!==entries[cursor]) {
        if (group && group===lastGroup) cursor--;
        lastGroup=undefined;
        entries.length=cursor+1;
        if (json!==entries[cursor]) {
          entries.push(json);
          if (entries.length>33) entries.shift();
          cursor=entries.length-1;
          lastGroup=group;
        }
      }
      return current();
    },
    undo(){lastGroup=undefined;if (cursor>0) cursor--;return current();},
    redo(){lastGroup=undefined;if (cursor+1<entries.length) cursor++;return current();},
    reset(next) {
      const json=encode(next);
      entries.length=1;
      entries[0]=json;
      lastGroup=undefined;
      cursor=0;
      return current();
    },
  };
}
