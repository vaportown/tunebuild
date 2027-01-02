// Only the render worker needs this instrument. The stand-alone HTML carries
// the same module, so opening a project never downloads a sound bank.
import binary from '../../../vendor/felt/runtime.mjs';

const limit=3*44100;
let core,ptr;
function open() {
  const bytes=Uint8Array.from(atob(binary),c=>c.charCodeAt(0));
  const code=new WebAssembly.Module(bytes);
  const e=new WebAssembly.Instance(code,{}).exports;
  e.__wasm_call_ctors?.();
  ptr=e.blood_alloc(2*limit*4,16);
  if (!ptr) throw Error('Cannot allocate the felt upright.');
  core=e;
}

export function feltNote(key,velocity,gate) {
  if (!Number.isInteger(key) || key<0 || key>127 ||
      !Number.isInteger(velocity) || velocity<1 || velocity>127 ||
      !Number.isInteger(gate) || gate<1 || gate>limit-44100)
    throw RangeError('Check the felt upright key, velocity, and gate.');
  if (!core) open();
  // Use the nearest octave on the 88-key instrument outside its keybed.
  let source=key;
  while (source<21) source+=12;
  while (source>108) source-=12;
  const length=gate+44100;
  if (core.studio_felt(source,velocity,gate,ptr,length,ptr+4*limit,length)!==0)
    throw Error('Check the felt upright note and gate.');
  const channel=at=>{
    // Detach the cache entry from both the next render and Wasm memory growth.
    const data=new Float32Array(core.memory.buffer,at,length).slice();
    for (let i=0;i<256;i++) data[length-1-i]*=i/256;
    return data;
  };
  return {L:channel(ptr),R:channel(ptr+4*limit),key:source};
}
