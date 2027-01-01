import {wavEncoder} from './wav.mjs';

export function base64(bytes) {
  let raw='';
  for (let i=0;i<bytes.length;i+=16384) raw+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(raw);
}

// A single dither sequence and a single RIFF header cover all chunks. Blob
// parts let the browser own the encoded data as each float block is freed.
// The native bridge acknowledges each write before asking for another bar.
export async function writeWav({frames,count,read,signal,save,bridge,name,progress}) {
  const encode=wavEncoder(frames,44100),parts=[];
  let written=0,opened=false;
  async function post(message) {
    if (await bridge.postMessage(message)!==true) throw Error('Could not finish the WAV file.');
  }
  try {
    signal.throwIfAborted();
    if (bridge) {
      await post({op:'begin',name,size:44+4*frames});
      opened=true;
    }
    for (let i=0;i<count;i++) {
      signal.throwIfAborted();
      progress(i);
      const mix=await read(i);
      signal.throwIfAborted();
      const bytes=encode(mix.left,mix.right);
      written+=bytes.length;
      if (bridge) {
        const size=256*1024;
        for (let j=0;j<bytes.length;j+=size) {
          signal.throwIfAborted();
          await post({op:'append',base64:base64(bytes.subarray(j,j+size))});
        }
      } else parts.push(new Blob([bytes]));
    }
    signal.throwIfAborted();
    if (written!==44+frames*4) throw Error('The song length changed during export.');
    if (bridge) {
      await post({op:'end'});
      opened=false;
    } else await save('wav',new Blob(parts,{type:'audio/wav'}));
  } finally {
    if (opened) await bridge.postMessage({op:'abort'});
  }
}
