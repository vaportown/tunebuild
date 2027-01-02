import {effectiveBankControls,effectivePatch} from '../project/texel.mjs';
import {rate} from './timing.mjs';

// Validation makes a fresh copy of the model on each job. Reuse prepared
// audio across jobs, keeping envelopes, voices, and expression per track.
const recent=new WeakMap();

function prepared(texel,file) {
  let plans=recent.get(texel);
  if (!plans) recent.set(texel,plans=new Map());
  const key=JSON.stringify(file);
  let plan=plans.get(key);
  if (plan) plans.delete(key);
  else plan=file.format==='TXM1'?texel.prepareMovement(file,rate):texel.prepareInstrument(file);
  plans.set(key,plan);
  if (plans.size>2) plans.delete(plans.keys().next().value);
  return plan;
}

export function trackSound(track,texel) {
  if (!texel?.createEngine) throw Error('Load the Texel engine to play this track.');
  if (track.bank) {
    const file=track.bank,controls=effectiveBankControls(track);
    const create=file.format==='TXM1'?texel.createMovementEngine:texel.createInstrumentEngine;
    // Kit voices ignore key-up. At the lowest playback rate a 1.25 s
    // source can take sixteen times as long to reach its last frame.
    const hit=file.kind==='kit'?rate*1.25*16:0;
    return {create:()=>create(prepared(texel,file),rate,controls),hit,tail:rate*2};
  }
  const patch=effectivePatch(track,{texel});
  // Texture voices ignore key pitch. Shift the patch's +/-24 st tune knob.
  if (patch.mode==='texture') patch.tune=Math.min(1,Math.max(0,patch.tune+track.transpose/48));
  const tail=Math.ceil(rate*(2+.24*2**(12*(patch.release??.5)-6)));
  const hit=patch.mode==='hit'?Math.ceil(rate*4*patch.duration):0;
  return {create:()=>texel.createEngine(patch,rate),hit,tail};
}
