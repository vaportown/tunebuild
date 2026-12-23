// SPDX-License-Identifier: MIT
// The adapter is MIT. The voice it imports is FSL-1.1-MIT. See LICENSE.md.
import {renderSpeech} from '../vendor/voxel/cpu-speech.mjs';
import {renderSinging} from '../vendor/voxel/singing.mjs';
import {renderVoice} from '../vendor/voxel/voice.mjs';
import {modelFor} from './voice-models.mjs';

/** Render a planned line to mono samples at 24 kHz, in Node.js or a browser. */
export function renderLine(line, {voice = {}, model} = {}) {
  if (model === undefined) return (line.some(row => row.length === 4) ? renderSpeech : renderSinging)(line, voice);
  if (!Object.hasOwn(modelFor, model)) throw Error('Choose a model: ' + Object.keys(modelFor).join(', ') + '.');
  return renderVoice(line, voice, modelFor[model]);
}
