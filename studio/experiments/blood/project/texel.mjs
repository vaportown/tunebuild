import {validateTexelPatch,validateTrack} from './index.mjs';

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
    case 'TXL1': return validateTexelPatch(texel.decodePatch(bytes),{texel});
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
  if (!Number.isInteger(index) || index<0 || index>5)
    throw new RangeError('Choose a Texel factory patch.');
  const next=validateTrack(track,{texel});
  const patch=validateTexelPatch(texel?.presets?.[index],{texel});
  next.preset=index;
  delete next.patch;
  return select(next,patch);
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
