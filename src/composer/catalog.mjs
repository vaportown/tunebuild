// Copyright (c) 2026 XTE Industries LLC
// SPDX-License-Identifier: MIT
// Adapted from Vapor Music 2.17.0. See src/composer/index.mjs.

import {styles as palettes} from '#engine/compose/styles.mjs';
import {dna as parts} from '#engine/compose/dna.mjs';
import {table} from '#engine/track/table.mjs';
import {stylePalettes, styleParts} from '../recipes.mjs';

export const styles = table(stylePalettes(palettes));
export const styleNames = Object.freeze(Object.keys(styles));
export const dna = table(styleParts(parts));
