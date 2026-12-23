// SPDX-License-Identifier: MIT
import {renderLine} from './voice-render.mjs';

self.onmessage = ({data: {line, voice}}) => {
  try {
    const pcm = renderLine(line, {voice});
    self.postMessage({pcm}, [pcm.buffer]);
  } catch (error) {
    self.postMessage({error: error.message});
  }
};
