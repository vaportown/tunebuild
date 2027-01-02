import texel from 'studio-texel';
import {createProject,history,readProject,serializeProject,validateProject,encodeMidi} from './project/index.mjs';
import {applyFactory,applyPatch,readPatch,decodePatch,patchProject} from './project/texel.mjs';
import {connectInstrument,trackPreset} from './instrument.mjs';
import {changeTempo,clock,editableBpm} from './project/clock.mjs';
import {barCount,STEPS} from './project/arrangement.mjs';
import {pattern,writePattern,editPattern,stepSelection,stepGate} from './pattern.mjs';
import {pianoRoll} from './piano.mjs';
import {color} from './piano-draw.mjs';
import {importBase64,readMidi} from './project/midi-import.mjs';
import {asRoll} from './project/roll.mjs';
import {base64} from './audio/export.mjs';
import {arranger} from './arranger.mjs';
import {transport} from './transport.mjs';
import {attach} from './surface.mjs';
export {asset} from './surface.mjs';

const get=id=>document.getElementById(id);
const surface=get('surface'),bank=get('bank'),choice=get('instrument-choice');
const options={texel},revisions=history(asRoll(createProject(options)),options);
let project=revisions.current,lane=0,step=0,bar=0,ui,roll,player,reading,typing,arrangement;
let saved=serializeProject(project,options),gesture=false,download,builder;
const building=()=>!!document.querySelector('texel-maker')?.shadowRoot?.querySelector('dialog[open]');
const native=window.webkit?.messageHandlers;
const encode=()=>serializeProject(project,options);
const selection=()=>({project,lane,bar,step:bar*STEPS+step});
const selected=()=>project.tracks[lane];
function loadPanel() {
  if (!roll?.shown()) ui.load(pattern(project,bar,lane),lane%4,step);
}
function playback() {
  return {...selection(),...(roll.shown()?roll.state():stepSelection(project,bar,lane,step))};
}
const dirty=()=>encode()!==saved;
const startingBpm=()=>project.tempos?editableBpm(project.tempos[0].micros):project.bpm;

function report(error) {
  if (error?.name==='AbortError') return;
  get('error').hidden=!error;
  get('error').textContent=error?.message??(error?String(error):'');
}

function status() {
  const track=selected(),n=track.events.length;
  get('sound').textContent=[player?.label,'Track '+(lane+1),'Bar '+(bar+1),
    track.muted?'Muted':n+(n===1?' note':' notes')].filter(Boolean).join('  ·  ');
}

function refresh(flags) {
  const track=selected(),synth=track.instrument==='texel';
  surface.classList.toggle('texel',synth);
  get('voice').textContent='Track '+(lane+1);
  get('instrument').style.setProperty('--lane',color(lane));
  choice.value=track.instrument;
  get('patches').hidden=!synth;
  if (synth) {
    const custom=bank.querySelector('option[value="custom"]');
    const sound=track.bank??track.patch;
    if (sound) {
      const option=custom??new Option('','custom');
      option.textContent=sound.name;
      option.disabled=true;
      if (!custom) bank.add(option);
    } else custom?.remove();
    bank.value=sound?'custom':String(track.preset);
    get('preset').textContent=track.bank?'Save instrument':'Save patch';
  }
  if (typing!=='title') get('title').value=project.title;
  if (typing!=='bpm') get('bpm').value=startingBpm();
  get('undo').disabled=!revisions.canUndo;
  get('redo').disabled=!revisions.canRedo;
  get('play').disabled=false;
  if (!roll.shown()) get('audition').disabled=track.muted || !track.level ||
    stepSelection(project,bar,lane,step).eventIndex<0;
  const changed=dirty();
  get('copy-notice').hidden=!changed || download!==project;
  get('storage').textContent=changed?'Unsaved edits':'Local project';
  get('storage').classList.toggle('unsaved',changed);
  arrangement(clock(project));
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

function change(next,{open=false,field,group,at=bar,trackIndex=lane,imported=false,transfer=false}={}) {
  // Validate before changing history, audio, or the live document.
  const value=asRoll(validateProject(next,options));
  const json=serializeProject(value,options);
  // Preserve unfinished input such as "126." even when the numeric value
  // hasn't changed and the refresh below skips adding a history entry.
  typing=field;
  if (!open && json===encode()) {refresh();return;}
  reading?.abort();
  player.edit();
  report();
  download=undefined;
  if (open) {
    builder?.close();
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
  if (!field) loadPanel();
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
    change(next,{trackIndex:nextLane});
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
    try {change(key==='bpm'?changeTempo(project,value):{...project,[key]:value},{field:key,group});}
    catch (error) {if (final) report(error);}
    if (final) {
      typing=undefined;
      field.value=key==='bpm'?startingBpm():project.title;
    }
  }
  field.oninput=input;
  field.onchange=input;
  field.onfocus=()=>{group=Symbol();};
  field.onblur=()=>{group=typing=undefined;};
  field.onkeydown=event=>{if (event.key==='Enter') field.blur();};
}

function shortcut(event) {
  if (building()) return;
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

function applyMidi({project:next,notes,skippedText=0}) {
  change(next,{open:true,imported:true});
  get('import-midi').classList.remove('prompt');
  document.dispatchEvent(new Event('studio:midi'));
  const n=next.tracks.length;
  showMidi('Imported '+notes+(notes===1?' note':' notes')+' on '+n+(n===1?' track.':' tracks.')+
    (next.sections?.length||next.lyrics?.length?' Select a section or lyric above the ruler to edit it.':
      ' Timing, length, and velocity are editable in the piano roll.')+
    (skippedText?' Skipped '+skippedText+' unsupported text events.':''));
  return true;
}

function importSource() {
  const kind=new URLSearchParams(location.search).get('import');
  if (kind==='midi') {
    get('import-midi').classList.add('prompt');
    showMidi('Choose Import MIDI to edit a local .mid file up to 2 MiB. Studio follows tempo and meter changes on up to 64 tracks.');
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
        if (typeof value!=='string' || value.length>Math.ceil(2*1024*1024/3)*4)
          throw Error('Choose a Texel instrument up to 2 MiB.');
        const patch=decodePatch(Uint8Array.from(atob(value),c=>c.charCodeAt(0)),{...options,jsonOnly:true});
        change(patchProject(patch,options,event.data.trackControls),{transfer:true});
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
  if (building()) return false;
  if (![note,velocity,channel].every(Number.isInteger) || note<0 || note>127 ||
      velocity<1 || velocity>127 || channel<0 || channel>15) return false;
  if (roll.shown()) return roll.record(note,velocity);
  const map=clock(project);
  const pitch=note-selected().transpose;
  if (pitch<0||pitch>127) return false;
  const prior=step;
  try {
    const next=structuredClone(project);
    const gate=stepGate(map.bars[bar],step);
    next.tracks[lane].events.push({pitch,velocity,...gate});
    const cursor=map.stepAt(gate.start+gate.duration);
    step=cursor%STEPS;
    change(next,{at:Math.floor(cursor/STEPS)});
    return true;
  } catch (error) {step=prior;report(error);return false;}
}

const commands=new Map(Object.entries({
  undo:'undo',redo:'redo',play:'play',audition:'audition',previousBar:'previous-bar',nextBar:'next-bar',
  insertBar:'insert-bar',copyBar:'copy-bar',deleteBar:'delete-bar',exportMidi:'midi',exportWav:'wav',
}));

function command(name) {
  if (name==='stop') {player.stop();return true;}
  if (building()) return false;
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
      const absolute=clock(project).stepAt(tick);
      bar=Math.floor(absolute/STEPS);step=absolute%STEPS;
      loadPanel();
      refresh({following:true});
      player.seek(tick);
    },
  });
  arrangement=arranger({get,selection,navigate,report,replace(next,at) {
    try {change(next,{at});} catch (error) {report(error);}
  }});
  if (texel) {
    builder=connectInstrument({texel,get,selection:playback,change,stop:()=>{reading?.abort();player.stop();},report,save});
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
    else {t.instrument=choice.value;delete t.patch;delete t.bank;delete t.bankControls;delete t.hold;}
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
  get('preset').onclick=async()=>{
    const button=get('preset'),copy=project,target=lane;
    button.disabled=true;
    try {
      const bytes=await trackPreset(selected(),texel);
      if (copy!==project || lane!==target) throw Error('The track changed. Save the instrument again.');
      await save('vstpreset',bytes);
    } catch (error) {report(error);}
    finally {button.disabled=false;}
  };
  window.tuneStudio=Object.freeze({
    snapshot:()=>structuredClone(project),
    dirty,command,noteOn,
    recovered(){saved=null;refresh();return true;},
    importMidi(value){return applyMidi(importBase64(value,options));},
    newProject(){change(createProject(options),{open:true});return true;},
    load(value){change(value,{open:true});return true;},
    saved(value){saved=serializeProject(asRoll(validateProject(value,options)),options);refresh();return true;},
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
  return attach(bytes,imports,{surface,initial:pattern(project,0,0),ready,update});
}
