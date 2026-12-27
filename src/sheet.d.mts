// SPDX-License-Identifier: MIT
import type {instruments} from '../dist/engine/track/index.mjs';

export {compileSheet, compileSheetDetailed, compose, composeFromPlan, formatSheet, generate, interpret, parseSheet, planSchema,
  seats, sheetLimit, styleNames, styles} from './index.mjs';
export type {LiveCue, LiveOptions, LivePlayer, LiveSnapshot, Performance, PlayedNote, PlayedPart,
  Section, SheetChange, SheetPlan, SheetProblem, Track} from './index.mjs';

/** The parser's accepted words, mood axes, key suffixes, and instruments. */
export const vocabulary: {
  readonly words: Readonly<Record<'style' | 'mode' | 'meter' | 'texture' | 'opening' | 'contour' | 'rhythm'
    | 'range' | 'role' | 'harmony' | 'lead' | 'device' | 'drums' | 'into', ReadonlySet<string>>>;
  readonly moods: Readonly<Record<string, readonly [string, -1 | 1]>>;
  readonly modes: Readonly<Record<string, string>>;
  readonly instruments: typeof instruments;
};
