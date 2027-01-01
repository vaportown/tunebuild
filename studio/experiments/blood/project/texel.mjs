import {createProject,TEXEL_COUNT,validateTexelPatch,validateTrack} from './index.mjs';
import {STEPS,withBars} from './arrangement.mjs';

// Texel's public VST3 reader permits host metadata up to a 1 MiB file.
// A filename is a hint only. The decoder checks the state or preset header.
export async function readPatch(file,{texel=null,signal}={}) {
  signal?.throwIfAborted();
  if (!texel?.decodePatch || !texel?.readPreset)
    throw new Error('Open the patch in a build with Texel.');
  const size=file?.size;
  if (!Number.isInteger(size) || size<4 || size>1024*1024)
    throw new RangeError('Choose a Texel patch or preset up to 1 MiB.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();
  if (bytes.length!==size) throw new TypeError('Incomplete Texel file.');
  return decodePatch(bytes,{texel});
}

export function decodePatch(bytes,{texel}={}) {
  if (!texel || !(bytes instanceof Uint8Array) || bytes.length<4 || bytes.length>1024*1024)
    throw new TypeError('Choose a Texel patch or preset up to 1 MiB.');
  switch (String.fromCharCode(...bytes.subarray(0,4))) {
    case 'TXL1':
    case 'TXL2': return validateTexelPatch(texel.decodePatch(bytes),{texel});
    case 'VST3': return validateTexelPatch(texel.readPreset(bytes),{texel});
    default: {
      let parsed;
      try {parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
      catch {throw new TypeError('Choose a Texel JSON patch, component, or VST3 preset.');}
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

export function applyPatch(track,patch,{texel=null}={}) {
  const next=validateTrack(track,{texel});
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
  return select(next,patch);
}

// Match the playback clock, including key-dependent speed and its 4x limit.
export function passSeconds(patch,pitch) {
  const octave=patch.mode==='texture'?0:(pitch-patch.root)*(patch.keyTime??0)/12;
  return patch.duration*2**Math.max(-2,Math.min(2,4*patch.time-2-octave));
}

// Only the direct transfer opens a fresh pattern. Loading a patch onto
// an edited track leaves the notes, lengths, and arrangement untouched.
export function patchProject(input,options) {
  const project=createProject(options);
  const lane=applyPatch(project.tracks[0],input,options),patch=lane.patch;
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

export function effectivePatch(track,{texel=null}={}) {
  const lane=validateTrack(track,{texel});
  if (lane.instrument!=='texel') throw new TypeError('Select a Texel track to export a preset.');
  const patch=lane.patch??texel.presets?.[lane.preset];
  // The sliders show whole percentages. Keep the original float for each
  // untouched control, including when the slider returns to its initial value.
  const control=key=>Math.round(patch?.[key]*100)===lane[key]?patch[key]:lane[key]/100;
  return validateTexelPatch({...patch,color:control('color'),motion:control('motion')},{texel});
}
