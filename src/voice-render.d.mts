// SPDX-License-Identifier: MIT
import type {Line, Model, Voice} from './voice.mjs';
/** Render a planned line to mono samples at 24 kHz, in Node.js or a browser. */
export function renderLine(line: Line, options?: {voice?: Voice; model?: Model}): Float32Array;
