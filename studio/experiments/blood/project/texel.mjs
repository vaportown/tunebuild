import {createProject,TEXEL_COUNT,validateTexelPatch,validateTexelBank,validateBankControls,validateTrack} from './index.mjs';
import {STEPS,withBars} from './arrangement.mjs';
import {asRoll} from './roll.mjs';

const MiB=1024*1024;
const header=bytes=>String.fromCharCode(...bytes.subarray(0,4));
const presetControls=Symbol('preset controls');
const isBank=value=>value?.format==='TXI1'||value?.format==='TXM1';

// Preflight large containers before reading them. Only the validated,
// editable model and controls enter project history, never the compiled PCM.
export async function readPatch(file,{texel=null,signal}={}) {
  signal?.throwIfAborted();
  if (!texel?.decodePatch || !texel?.readPreset)
    throw new Error('Open the patch in a build with Texel.');
  const size=file?.size;
  if (!Number.isInteger(size) || size<4 || size>23*MiB || (size>MiB && !file.slice))
    throw new RangeError('Choose a Texel instrument up to 2 MiB or a VST3 preset up to 23 MiB.');
  if (size>MiB) {
    const mark=header(new Uint8Array(await file.slice(0,4).arrayBuffer()));
    signal?.throwIfAborted();
    if (mark!=='VST3' && (size>2*MiB || !/^\s*\{/.test(mark)))
      throw new RangeError('Choose a Texel instrument or VST3 preset.');
  }
  const bytes=new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();
  if (bytes.length!==size) throw new TypeError('Incomplete Texel file.');
  return decodePatch(bytes,{texel});
}

export function decodePatch(bytes,{texel,jsonOnly=false}={}) {
  if (!texel || !(bytes instanceof Uint8Array) || bytes.length<4 || bytes.length>23*MiB)
    throw new TypeError('Choose a Texel patch or instrument.');
  const mark=header(bytes);
  if (jsonOnly && ['TXL1','TXL2','VST3'].includes(mark)) throw Error('Send a Texel JSON file.');
  if (mark!=='VST3' && bytes.length>2*MiB) throw Error('Use a Texel file up to 2 MiB.');
  switch (mark) {
    case 'TXL1':
    case 'TXL2': return validateTexelPatch(texel.decodePatch(bytes),{texel});
    case 'VST3': {
      if (!texel.isPerformancePreset?.(bytes)) return validateTexelPatch(texel.readPreset(bytes),{texel});
      const {program,controls}=texel.readPerformanceProgram(bytes);
      const file=validateTexelBank(program,{texel});
      // Never mix host controls into the instrument's editable JSON.
      Object.defineProperty(file,presetControls,{value:controls});
      return file;
    }
    default: {
      let parsed;
      try {parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
      catch {throw new TypeError('Choose a Texel JSON patch, component, or VST3 preset.');}
      if (isBank(parsed)) return validateTexelBank(parsed,{texel});
      if (bytes.length>MiB) throw Error('Choose a Texel patch up to 1 MiB.');
      return validateTexelPatch(parsed,{texel});
    }
  }
}

function select(track,patch) {
  track.instrument='texel';
  track.color=Math.round(patch.color*100);
  track.motion=Math.round(patch.motion*100);
  return track;
}

export function applyPatch(track,patch,{texel=null}={},controls) {
  const next=validateTrack(track,{texel});
  if (isBank(patch)) {
    const bank=validateTexelBank(patch,{texel});
    const pair=validateBankControls(controls===undefined?patch[presetControls]??{color:.5,motion:.5}:controls);
    // An unchanged builder echoes the current sliders, which may differ
    // from the saved pair. Keep the original values for a later slider reset.
    if (controls!==undefined && next.bankControls) {
      const heard=effectiveBankControls(next);
      if (pair.color===heard.color && pair.motion===heard.motion &&
          JSON.stringify(bank)===JSON.stringify(next.bank)) return next;
    }
    delete next.patch;
    delete next.bankControls;
    next.bank=bank;
    select(next,pair);
    if (pair.color!==next.color/100 || pair.motion!==next.motion/100) next.bankControls=pair;
    return next;
  }
  if (controls!==undefined) throw new TypeError('Choose a Texel instrument for track controls.');
  delete next.bank;
  delete next.bankControls;
  next.patch=validateTexelPatch(patch,{texel});
  return select(next,next.patch);
}

export function applyFactory(track,index,{texel=null}={}) {
  if (!Number.isInteger(index) || index<0 || index>=TEXEL_COUNT || index>=texel?.presets?.length)
    throw new RangeError('Choose a Texel factory patch.');
  const next=validateTrack(track,{texel});
  const patch=validateTexelPatch(texel?.presets?.[index],{texel});
  next.preset=index;
  delete next.patch;
  delete next.bank;
  delete next.bankControls;
  return select(next,patch);
}

// Match the playback clock, including key-dependent speed and its 4x limit.
export function passSeconds(patch,pitch) {
  const octave=patch.mode==='texture'?0:(pitch-patch.root)*(patch.keyTime??0)/12;
  return patch.duration*2**Math.max(-2,Math.min(2,4*patch.time-2-octave));
}

// Only the direct transfer opens a fresh pattern. Loading a patch onto
// an edited track leaves the notes, lengths, and arrangement untouched.
export function patchProject(input,options,controls) {
  const project=createProject(options);
  const lane=applyPatch(project.tracks[0],input,options,controls),patch=lane.patch;
  if (lane.bank) {
    const file=lane.bank,moving=file.format==='TXM1';
    const keys=moving?[]:[...new Set(file.takes.filter(t=>t.technique===file.technique).map(t=>t.key))].sort((a,b)=>a-b);
    const pitch=moving?file.root:keys[Math.floor((keys.length-1)/2)];
    const gate=moving?file.points.at(-1)[0]:file.kind==='kit'?.25:file.sustain?3:1.25;
    const bars=Math.ceil((gate+(moving?1.6:1.25))*project.bpm/240);
    project.tracks[0]=lane;
    for (const track of project.tracks) track.notes.push(...Array((bars-1)*STEPS).fill(-1));
    const roll=asRoll(withBars(project,bars));
    roll.tracks[0].events=[{pitch,start:0,duration:Math.round(gate*roll.ppq*project.bpm/60),velocity:106}];
    return roll;
  }
  const target=Math.round(patch.root);
  lane.notes[0]=Math.max(36,Math.min(84,target));
  // Studio applies texture transpose to Tune. Moving its trigger onto
  // the grid must leave the pitch of the sound itself alone.
  if (patch.mode!=='texture') lane.transpose=Math.max(-12,Math.min(12,target-lane.notes[0]));
  if (patch.mode!=='hit') lane.hold=true;
  project.tracks[0]=lane;
  const duration=passSeconds(patch,lane.notes[0]+lane.transpose);
  const bars=Math.max(1,Math.ceil(duration*project.bpm/240));
  for (const track of project.tracks) track.notes.push(...Array((bars-1)*STEPS).fill(-1));
  return withBars(project,bars);
}

// Each slider keeps its original float until edited. Returning it to
// the initial whole percentage restores the imported precision.
function effectiveControls(track,source) {
  const value=key=>Math.round(source?.[key]*100)===track[key]?source[key]:track[key]/100;
  return {color:value('color'),motion:value('motion')};
}

export function effectiveBankControls(track) {
  return effectiveControls(track,track.bankControls);
}

export function effectivePatch(track,{texel=null}={}) {
  const lane=validateTrack(track,{texel});
  if (lane.instrument!=='texel') throw new TypeError('Select a Texel track to export a preset.');
  if (lane.bank) return lane.bank;
  const patch=lane.patch??texel.presets?.[lane.preset];
  return validateTexelPatch({...patch,...effectiveControls(lane,patch)},{texel});
}
