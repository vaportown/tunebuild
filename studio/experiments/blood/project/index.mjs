import {midiFile} from './midi.mjs';
import {MAX_BARS,STEPS,withBars} from './arrangement.mjs';

// All four tracks can carry separate detailed Texel models.
export const MAX_PROJECT_BYTES=2*1024*1024;
export const TEXEL_COUNT=60;
const documentKeys=['version','title','bpm','tracks'];
const laneKeys=['instrument','notes','muted','level','transpose','preset','color','motion'];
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

function lane(input,texel,midi,bars) {
  const hasPatch=input!=null && Object.hasOwn(input,'patch');
  const hasHold=input!=null && Object.hasOwn(input,'hold');
  const keys=hasPatch?[...laneKeys,'patch']:laneKeys;
  record(input,hasHold?[...keys,'hold']:keys,'track');
  const {instrument,notes,muted}=input;
  check(instruments.includes(instrument),'instrument');
  check(typeof muted==='boolean','mute');
  check(Array.isArray(notes) && notes.length===bars*STEPS,'note grid');
  const track={instrument,notes:Array.from({length:notes.length},(_,i)=>{
    const pitch=notes[i];
    return pitch===-1?-1:integer(pitch,36,84,'note');
  }),muted,
    level:integer(input.level,0,100,'level'),
    transpose:integer(input.transpose,-12,12,'transpose'),
    preset:integer(input.preset,0,TEXEL_COUNT-1,'preset'),
    color:integer(input.color,0,100,'color'),
    motion:integer(input.motion,0,100,'motion')};
  check(!hasPatch || instrument==='texel','patch assignment');
  if (hasHold) {
    check(instrument==='texel' && typeof input.hold==='boolean','note hold');
    track.hold=input.hold;
  }
  // MIDI has no synth state. It can take notes out of a project without
  // reading the optional model, even on a host without the instrument.
  if (!midi && instrument==='texel') {
    if (!available(texel)) throw new Error('Open this project in a build with Texel.');
    if (hasPatch) track.patch=validateTexelPatch(input.patch,{texel});
    else if (texel.presets && track.preset>=texel.presets.length)
      throw new Error('Open this project in a build with the selected Texel preset.');
  }
  return track;
}

export function validateTrack(input,{texel=null}={}) {
  return lane(input,texel,false,integer(input?.notes?.length/STEPS,1,MAX_BARS,'note grid'));
}

function document(input,texel,midi) {
  record(input,input?.version===2?[...documentKeys,'bars']:documentKeys,'document');
  if (input.version!==1 && input.version!==2) throw new TypeError('Unsupported TuneBuild project version.');
  const bars=input.version===1?1:integer(input.bars,2,MAX_BARS,'bar count');
  const title=label(input.title,'title');
  const bpm=integer(input.bpm,60,180,'tempo');
  check(Array.isArray(input.tracks) && input.tracks.length===4,'track count');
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
  return document(input,texel,false);
}

export function encodeMidi(project) {
  return midiFile(document(project,null,true));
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

export function serializeProject(project,options) {
  const json=JSON.stringify(validateProject(project,options));
  checkSize(new TextEncoder().encode(json).length);
  return json;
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
