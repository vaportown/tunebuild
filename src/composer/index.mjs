// Copyright (c) 2026 XTE Industries LLC
// SPDX-License-Identifier: MIT

// The tunebuild composer derives from the MIT-licensed compose/ sources in
// https://github.com/vaportown/vapor-music/tree/v2.17.0 (see LICENSE.md).
// Keep the stock tables, score language, and unmodified writers in the pinned
// dependency. Only this directory uses its internal modules via #engine.
import {styleNames} from './catalog.mjs';
import {compose} from './compose.mjs';
export {styleNames, compose};
export {styles} from './catalog.mjs';
export {interpret} from './prompt.mjs';
export {composeFromPlan} from './compose.mjs';
export {planSchema} from './plan-schema.mjs';
export {normalizePlan} from './plan.mjs';

export function generate({style = null, with: cross = null, seed = 1, key = null, tempo = null, title = null,
  prompt = '', intent = null, length = 1, drafts = 1, instrumental = false, opening, contrast, contour} = {}) {
  return compose({style: style ?? (prompt || intent ? null : styleNames[0]), with: cross, seed, key, tempo, title,
    prompt, intent, length, drafts, instrumental, opening, contrast, contour}).text;
}
