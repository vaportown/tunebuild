// The pinned package's audio entry also initializes the instrument catalog.
// Import just its stereo encoder so the window leaves synthesis in the worker.
import {encodeWav as stereoWav} from '../../../node_modules/vapor-music/audio/wav.mjs';
export {wavEncoder} from '../../../node_modules/vapor-music/audio/wav.mjs';

export function encodeWav({left,right,rate}) {
  if (rate!==44100 || !(left instanceof Float32Array) || !(right instanceof Float32Array) ||
      !left.length || left.length!==right.length || !left.every(Number.isFinite) || !right.every(Number.isFinite))
    throw RangeError('Choose two finite stereo channels at 44.1 kHz.');
  return stereoWav(left,right,rate);
}
