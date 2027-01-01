import texel from 'studio-texel';
import {createProject,history,readProject,serializeProject,validateProject,encodeMidi} from './project/index.mjs';
import {applyFactory,applyPatch,readPatch,decodePatch,effectivePatch,patchProject} from './project/texel.mjs';
import {barCount,STEPS} from './project/arrangement.mjs';
import {pattern,writePattern,editPattern,stepSelection,stepGate} from './pattern.mjs';
import {pianoRoll} from './piano.mjs';
import {color} from './piano-draw.mjs';
import {importBase64,readMidi} from './project/midi-import.mjs';
import {kitPitch} from './project/notes.mjs';
import {base64} from './audio/export.mjs';
import {arranger} from './arranger.mjs';
import {transport} from './transport.mjs';
import {attach} from './surface.mjs';
export {asset} from './surface.mjs';

const get=id=>document.getElementById(id);
const surface=get('surface'),bank=get('bank'),choice=get('instrument-choice');
const options={texel},revisions=history(createProject(options),options);
let project=revisions.current,lane=0,step=0,bar=0,ui,roll,player,reading,typing,arrangement;
let saved=serializeProject(project,options),gesture=false,download;
const native=window.webkit?.messageHandlers;
const encode=()=>serializeProject(project,options);
const selection=()=>({project,lane,bar,step:bar*STEPS+step});
const selected=()=>project.tracks[lane];
function loadPanel() {
  if (!roll?.shown()) ui.load(pattern(project,bar,lane),lane%4,step);
}
function playback(kind) {
  if (!roll.shown()) return project.version===3?
    {...selection(),...stepSelection(project,bar,lane,step)}:selection();
  const state=roll.state();
  if (project.version===3) return {...selection(),...state};
  // Opening a grid in another view must not change its mix or export.
  // Only a seek or a bounded loop needs the roll's tick-based scheduler.
  if (kind==='play'&&(state.cursor||state.loopEnd)) return {...selection(),...state};
  const event=state.project.tracks[lane].events[state.eventIndex];
  return {...selection(),step:event?event.start*4/state.project.ppq:0};
}
const dirty=()=>encode()!==saved;

function report(error) {
  if (error?.name==='AbortError') return;
  get('error').hidden=!error;
  get('error').textContent=error?.message??(error?String(error):'');
}

function status() {
  const track=selected();
  if (roll?.shown()||project.version===3) {
    const n=roll.state().project?.tracks[lane]?.events.length??0;
    get('sound').textContent=[player?.label,'Track '+(lane+1),'Bar '+(bar+1),track.muted?'Muted':n+(n===1?' note':' notes')].filter(Boolean).join('  ·  ');
    return;
  }
  const note=track.notes[selection().step];
  const detail=track.muted?'Muted':note<0?'Empty':track.instrument==='kit'?'Drums':'MIDI '+(note+track.transpose);
  get('sound').textContent=[player?.label,'Track '+(lane+1),'Bar '+(bar+1),'Step '+(step+1),detail].filter(Boolean).join('  ·  ');
}

function refresh(flags) {
  const track=selected(),synth=track.instrument==='texel';
  surface.classList.toggle('texel',synth);
  get('voice').textContent='Track '+(lane+1);
  get('instrument').style.setProperty('--lane',color(lane));
  choice.value=track.instrument;
  get('patches').hidden=!synth;
  if (synth) {
    get('hold').hidden=project.version===3;
    get('hold').setAttribute('aria-pressed',String(!!track.hold));
    const custom=bank.querySelector('option[value="custom"]');
    if (track.patch) {
      const option=custom??new Option('','custom');
      option.textContent=track.patch.name;
      option.disabled=true;
      if (!custom) bank.add(option);
    } else custom?.remove();
    bank.value=track.patch?'custom':String(track.preset);
  }
  if (typing!=='title') get('title').value=project.title;
  if (typing!=='bpm') get('bpm').value=project.bpm;
  get('undo').disabled=!revisions.canUndo;
  get('redo').disabled=!revisions.canRedo;
  get('play').disabled=false;
  if (!roll.shown()) get('audition').disabled=track.muted || !track.level ||
    (project.version===3?stepSelection(project,bar,lane,step).eventIndex<0:track.notes[selection().step]<0);
  const changed=dirty();
  get('copy-notice').hidden=!changed || download!==project;
  get('storage').textContent=changed?'Unsaved edits':'Local project';
  get('storage').classList.toggle('unsaved',changed);
  arrangement();
  roll.load(project,lane,bar,flags);
  status();
}

function navigate(index,follow=false) {
  if (bar===index || index<0 || index>=barCount(project)) return;
  if (!follow) player.stop();
  bar=index;
  if (!follow) step=0;
  loadPanel();
  refresh({following:follow});
}

function highlight(absoluteStep) {
  if (absoluteStep>=0 && !gesture) navigate(Math.floor(absoluteStep/STEPS),true);
  if (!roll.shown()) ui.head(absoluteStep<0?-1:absoluteStep%STEPS);
}

function change(next,{grid=false,open=false,field,group,at=bar,trackIndex=lane,imported=false,transfer=false}={}) {
  // Validate before changing history, audio, or the live document.
  const value=validateProject(next,options);
  const json=serializeProject(value,options);
  if (!open && json===encode()) {refresh();return;}
  reading?.abort();
  player.edit();
  report();
  download=undefined;
  typing=field;
  if (open) {
    project=revisions.reset(value);
    bar=lane=step=0;
    saved=imported?null:json;
    get('midi-info').hidden=true;
    if (imported) native?.studio?.postMessage('changed');
  } else {
    project=revisions.push(value,{group});
    bar=Math.min(at,barCount(project)-1);
    lane=Math.min(trackIndex,project.tracks.length-1);
    native?.studio?.postMessage('changed');
  }
  // A chord can expose another attack when its first note is cleared.
  // Refresh the projected cells before the next Blood control writes.
  if ((!grid||project.version===3) && !field) loadPanel();
  refresh({reset:open||transfer});
  if (imported) roll.switchMode('roll');
  if (!open && !transfer && field!=='title') document.dispatchEvent(new Event('studio:edited'));
}

function edit(fn) {
  const next=structuredClone(project);
  try {fn(next,next.tracks[lane]);change(next);}
  catch (error) {refresh();report(error);}
}

function replaceDocument(value) {
  if (dirty() && !window.confirm('Discard unsaved edits to this project?')) return;
  change(value,{open:true});
}

function undoOrRedo(direction) {
  download=undefined;
  typing=undefined;
  reading?.abort();
  player.edit();
  project=revisions[direction]();
  lane=Math.min(lane,project.tracks.length-1);
  bar=Math.min(bar,barCount(project)-1);
  loadPanel();
  native?.studio?.postMessage('changed');
  report();
  refresh({restore:true});
}

function update(row,column,tracks,drag) {
  if (roll.shown()) return;
  const nextLane=Math.floor(lane/4)*4+row;
  if (nextLane!==lane || column!==step) player.select();
  step=column;
  // Blood keeps the live slider value. Commit once, on release.
  if (drag) {
    if (!gesture) player.edit();
    gesture=true;
    return;
  }
  gesture=false;
  try {
    const next=writePattern(project,bar,lane,tracks,row);
    if (nextLane<project.tracks.length) lane=nextLane;
    change(next,{grid:true,trackIndex:nextLane});
  } catch (error) {loadPanel();report(error);}
}

function filename(extension) {
  const stem=project.title.replace(/[^\p{Letter}\p{Number} _-]/gu,'_').trim();
  return (Array.from(stem).slice(0,40).join('')||'Studio')+'.'+extension;
}

async function save(extension,bytes) {
  const name=filename(extension);
  if (native?.studioDownload) {
    if (bytes instanceof Blob) {
      if (bytes.size>16*1024*1024) throw Error('Update the app to save WAV files over 16 MiB.');
      bytes=new Uint8Array(await bytes.arrayBuffer());
    }
    return native.studioDownload.postMessage({name,base64:base64(bytes)});
  }
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
  link.download=name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  // A browser exposes no completion callback for an anchor download.
  // Only a native write or the user's confirmation clears the warning.
}

function importFile(button,input,read,apply) {
  const file=get(input);
  get(button).onclick=()=>file.click();
  const load=async item=>{
    if (!item) return;
    reading?.abort();
    reading=new AbortController();
    const {signal}=reading,target=lane;
    try {
      const value=await read(item,{texel,signal});
      signal.throwIfAborted();
      apply(value,target);
    } catch (error) {if (!signal.aborted) report(error);}
    finally {if (reading?.signal===signal) reading=undefined;}
  };
  file.onchange=()=>{
    const item=file.files[0];
    file.value='';
    void load(item);
  };
  return load;
}

function dropMidi(load) {
  // The picker and drop target share the bounded parser, confirmation step
  // and cancellation on edits. Text drags inside an input stay editable.
  function files(event) {return event.dataTransfer?.types.includes('Files');}
  document.addEventListener('dragover',event=>{
    if (!files(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect='copy';
  });
  document.addEventListener('drop',event=>{
    if (!files(event)) return;
    event.preventDefault();
    const items=event.dataTransfer.files;
    if (items.length!==1) return report(Error('Drop one MIDI file at a time.'));
    void load(items[0]);
  });
}

// A native Save can arrive while the text field has focus. Keep the last
// valid input in the document and treat the typing session as one edit.
function bindField(key) {
  const field=get(key);
  let group;
  function input(event) {
    const final=event.type==='change';
    const value=key==='title'?field.value.trim():field.valueAsNumber;
    try {change({...project,[key]:value},{field:key,group});}
    catch (error) {if (final) report(error);}
    if (final) {
      typing=undefined;
      field.value=project[key];
    }
  }
  field.oninput=input;
  field.onchange=input;
  field.onfocus=()=>{group=Symbol();};
  field.onblur=()=>{group=typing=undefined;};
  field.onkeydown=event=>{if (event.key==='Enter') field.blur();};
}

function shortcut(event) {
  if (event.isComposing || event.altKey || event.defaultPrevented) return;
  const key=event.key.toLowerCase();
  const command=event.metaKey || event.ctrlKey;
  if (command && key==='s' && !window.tuneNative) {
    event.preventDefault();
    document.activeElement?.blur();
    get('save').click();
  } else if (!event.target.closest('input,select,textarea')) {
    if (command && key==='z') {
      event.preventDefault();
      get(event.shiftKey?'redo':'undo').click();
    } else if (!command && key===' ' && !event.target.closest('button')) {
      event.preventDefault();
      if (!event.repeat) get('play').click();
    }
  }
}

function showMidi(text) {
  get('midi-detail').textContent=text;
  get('midi-info').hidden=false;
}

function applyMidi({project:next,notes}) {
  change(next,{open:true,imported:true});
  get('import-midi').classList.remove('prompt');
  document.dispatchEvent(new Event('studio:midi'));
  const n=next.tracks.length;
  showMidi('Imported '+notes+(notes===1?' note':' notes')+' on '+n+(n===1?' track.':' tracks.')+
    ' Timing, length, and velocity are editable in the piano roll.');
  return true;
}

function importSource() {
  const kind=new URLSearchParams(location.search).get('import');
  if (kind==='midi') {
    get('import-midi').classList.add('prompt');
    showMidi('Choose Import MIDI to edit a local .mid file up to 2 MiB. Studio uses one tempo, up to 64 tracks, and 4/4.');
  } else if (kind!=='texel' || !texel) return;
  if (window.parent===window || !['http:','https:'].includes(location.protocol)) return;
  const {origin}=location;
  const initial=project;
  function receive(event) {
    if (event.source!==window.parent || event.origin!==origin || event.data?.type!=='tunebuild:import-'+kind) return;
    window.removeEventListener('message',receive);
    let ok=false;
    try {
      if (project!==initial || dirty() || reading || typing)
        throw Error('Save the open project before importing another file.');
      const value=event.data.base64;
      if (kind==='midi') ok=applyMidi(importBase64(value,options));
      else {
        if (typeof value!=='string' || value.length>Math.ceil(1024*1024/3)*4)
          throw Error('Choose a Texel patch up to 1 MiB.');
        const patch=decodePatch(Uint8Array.from(atob(value),c=>c.charCodeAt(0)),options);
        change(patchProject(patch,options),{transfer:true});
        showMidi('Texel patch on track 1. Press Audition to hear it or Play to hear the pattern.');
        ok=true;
      }
    } catch (error) {report(error);}
    window.parent.postMessage({type:'tunebuild:imported',ok},origin);
  }
  window.addEventListener('message',receive);
  window.parent.postMessage({type:'tunebuild:ready'},origin);
}

function noteOn(note,velocity,channel) {
  if (![note,velocity,channel].every(Number.isInteger) || note<0 || note>127 ||
      velocity<1 || velocity>127 || channel<0 || channel>15) return false;
  if (roll.shown()) return roll.record(note,velocity);
  if (project.version===3) {
    const at=selection().step,ppq=project.ppq;
    const pitch=note-selected().transpose;
    if (pitch<0||pitch>127) return false;
    const prior=step;
    try {
      const next=structuredClone(project);
      const gate=stepGate(at,ppq);
      next.tracks[lane].events.push({pitch,velocity,...gate});
      const cursor=Math.min(Math.floor((gate.start+gate.duration)*4/ppq),project.bars*STEPS-1);
      step=cursor%STEPS;
      change(next,{at:Math.floor(cursor/STEPS)});
      return true;
    } catch (error) {step=prior;report(error);return false;}
  }
  const track=selected(),kit=track.instrument==='kit';
  const key=kit?kitPitch(note):note;
  const pitch=key-track.transpose;
  if (key===-1 || pitch<36 || pitch>84) return false;
  const index=selection().step;
  const next=structuredClone(project);
  next.tracks[lane].notes[index]=pitch;
  change(next,{grid:true});
  const cursor=Math.min(index+1,track.notes.length-1);
  bar=Math.floor(cursor/STEPS);
  step=cursor%STEPS;
  loadPanel();
  refresh();
  return true;
}

const commands=new Map(Object.entries({
  undo:'undo',redo:'redo',play:'play',audition:'audition',previousBar:'previous-bar',nextBar:'next-bar',
  insertBar:'insert-bar',copyBar:'copy-bar',deleteBar:'delete-bar',exportMidi:'midi',exportWav:'wav',
}));

function command(name) {
  if (name==='stop') {player.stop();return true;}
  const id=commands.get(name);
  if (!id || get(id).disabled) return false;
  document.activeElement?.blur();
  get(id).click();
  return true;
}

function ready(panel) {
  ui=panel;
  player=transport({get,selection:playback,head:highlight,playhead:tick=>roll.playhead(tick),status,report,save,filename,bridge:native?.studioAudio});
  roll=pianoRoll({get,ui,report,commit:(value,trackIndex)=>change(value,{trackIndex}),
    focus(index,measure) {
      player.select();
      lane=index;bar=measure;step=0;
      loadPanel();refresh();
    },
    seek(tick) {
      const ppq=roll.state().project.ppq;
      const absolute=Math.floor(tick*4/ppq);
      bar=Math.floor(absolute/STEPS);step=absolute%STEPS;
      refresh({following:true});
      player.seek(tick);
    },
  });
  arrangement=arranger({get,selection,navigate,replace:(next,at)=>change(next,{at})});
  if (texel) {
    choice.add(new Option('Texel','texel'));
    // Read the catalog without compiling every factory sound on launch.
    let group;
    (texel.catalog??texel.presets).forEach((p,i)=>{
      if (p.group && group?.label!==p.group) {
        group=document.createElement('optgroup');
        group.label=p.group;
        bank.append(group);
      }
      (group??bank).append(new Option(p.name,String(i)));
    });
  }
  choice.onchange=()=>edit((p,t)=>{
    delete t.channel;delete t.program;
    if (choice.value==='texel') p.tracks[lane]=applyFactory(t,t.preset,options);
    else {t.instrument=choice.value;delete t.patch;delete t.hold;}
  });
  get('hold').onclick=()=>edit((p,t)=>{
    if (t.hold) delete t.hold;
    else t.hold=true;
  });
  bank.onchange=()=>edit((p,t)=>{p.tracks[lane]=applyFactory(t,Number(bank.value),options);});
  bindField('title');
  bindField('bpm');
  document.addEventListener('keydown',shortcut);
  get('clear').onclick=()=>edit((p,t)=>editPattern(p,t,bar,false));
  get('duplicate').onclick=()=>edit((p,t)=>editPattern(p,t,bar,true));
  get('undo').onclick=()=>undoOrRedo('undo');
  get('redo').onclick=()=>undoOrRedo('redo');
  get('new').onclick=()=>replaceDocument(createProject(options));
  importFile('open','project-file',readProject,replaceDocument);
  get('dismiss-info').onclick=()=>{get('midi-info').hidden=true;};
  const loadMidi=importFile('import-midi','midi-file',readMidi,value=>{
    if (!dirty() || window.confirm('Discard unsaved edits to this project?')) applyMidi(value);
  });
  if (!window.tuneNative) dropMidi(loadMidi);
  importFile('import','patch-file',readPatch,(value,i)=>edit(p=>{
    p.tracks[i]=applyPatch(p.tracks[i],value,options);
  }));
  get('save').onclick=async()=>{
    try {
      const copy=project,json=encode();
      const written=await save('tune.json',new TextEncoder().encode(json));
      if (copy!==project) return;
      if (written===true) saved=json;
      else if (!native?.studioDownload) download=copy;
      refresh();
    } catch (error) {report(error);}
  };
  get('confirm-copy').onclick=()=>{
    if (download!==project) return;
    saved=encode();
    download=undefined;
    refresh();
  };
  get('midi').onclick=async()=>{try {await save('mid',encodeMidi(project));} catch (error) {report(error);}};
  get('preset').onclick=()=>save('vstpreset',texel.vstPreset(effectivePatch(selected(),options))).catch(report);
  window.tuneStudio=Object.freeze({
    snapshot:()=>structuredClone(project),
    dirty,command,noteOn,
    recovered(){saved=null;refresh();return true;},
    importMidi(value){return applyMidi(importBase64(value,options));},
    newProject(){change(createProject(options),{open:true});return true;},
    load(value){change(value,{open:true});return true;},
    saved(value){saved=serializeProject(value,options);refresh();return true;},
    stop:player.stop,
  });
  if (!window.tuneNative) window.addEventListener('beforeunload',event=>{
    if (encode()===saved) return;
    event.preventDefault();
    event.returnValue=true;
  });
  refresh();
  importSource();
}

export function mount(bytes,imports) {
  return attach(bytes,imports,{surface,initial:project,ready,update});
}
