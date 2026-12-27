// SPDX-License-Identifier: MIT
import type {LiveOptions, LivePlayer} from '../dist/engine/audio/live.mjs';

export type {LiveCue, LiveOptions, LivePlayer, LiveSnapshot} from '../dist/engine/audio/live.mjs';
export type {Performance, PlayedNote, PlayedPart, Section, Track} from '../dist/engine/track/index.mjs';
export {parseTrack, formatTrack, perform, trackMidi, instruments, instrument} from '../dist/engine/track/index.mjs';
export {compose, composeFromPlan, generate, interpret, styleNames, styles, planSchema} from '../dist/engine/compose/index.mjs';

export interface SheetProblem {line: number; word: string; message: string}
/** The arrangement a sheet describes. See `planSchema` for every field. */
export interface SheetPlan {
  title: string;
  styles: {style: string; weight: number}[];
  tempo: number | null;
  band: {role: string; instrument: string}[];
  sections: {role: string; bars: number; energy: number; play: string[]; [field: string]: unknown}[];
  [field: string]: unknown;
}
/** Read a sheet. Words it does not know are listed in `problems` and skipped. */
export function parseSheet(text: string): {plan: SheetPlan; problems: SheetProblem[]};
export function formatSheet(plan: object): string;
/** Write the notes. The same sheet and seed always give the same score. */
export function compileSheet(text: string, options?: {seed?: number}): {score: string; plan: SheetPlan; problems: SheetProblem[]};
// null denotes an omitted count. Preserve digits beyond JavaScript's safe integer range.
type BarRequest = number | string | null;
export type SheetChange =
  | {line: number; field: 'bars'; requested: BarRequest; applied: number}
  | {line: number; field: 'section'; requested: BarRequest; applied: null}
  | {line: null; field: 'section'; requested: null; applied: number}
  | {line: number; field: 'syntax'; reason: 'misplaced-bars' | 'incomplete-section'};
/** Compare the performed sections to the source. Lines are one-based and include comments. */
export function compileSheetDetailed(text: string, options?: {
  seed?: number;
  /** Return the final sections in playback order, or throw to reject the result. */
  measure?: (result: ReturnType<typeof compileSheet>) => readonly {bars: number}[];
}): ReturnType<typeof compileSheet> & {changes: SheetChange[]};
/** One letter per player, as a section lists them. */
export const seats: Readonly<Record<string, string>>;
export const sheetLimit: number;
/** Play a score, and change it on a downbeat while it plays. Start it from a click or a key press. */
export function createPlayer(options?: LiveOptions): LivePlayer;
/** Define `<tune-player>`. It plays the sheet inside it, or its `score` attribute. */
export function defineTunePlayer(tag?: string): CustomElementConstructor;
