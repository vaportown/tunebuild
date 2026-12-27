// SPDX-License-Identifier: MIT
// The adapter is MIT. The voice it imports is FSL-1.1-MIT. See LICENSE.md.
import {renderSpeech} from '../vendor/voxel/cpu-speech.mjs';
import {plan} from '../vendor/voxel/plan.mjs';
import {rate} from '../vendor/voxel/singer.mjs';
import {renderSinging} from '../vendor/voxel/singing.mjs';
import {renderStudioSinging} from '../vendor/voxel/studio-singing.mjs';
import {renderVoice} from '../vendor/voxel/voice.mjs';
import {modelFor} from './voice-models.mjs';

/** Render a planned line to mono samples at 24 kHz, in Node.js or a browser. */
export function renderLine(line, {voice = {}, model} = {}) {
  if (model === undefined) {
    if (line.some(row => row.length === 4)) return renderSpeech(line, voice);
    // Voxel bounds studio memory by the rounded frame count, including the lead and rests.
    const frames = Math.round(plan(line, voice?.lead).seconds * rate);
    return frames <= 30 * rate ? renderStudioSinging(line, voice) : renderSinging(line, voice);
  }
  if (!Object.hasOwn(modelFor, model)) throw Error('Choose a model: ' + Object.keys(modelFor).join(', ') + '.');
  return renderVoice(line, voice, modelFor[model]);
}
