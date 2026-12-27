// SPDX-License-Identifier: MIT
import type {AttackLink} from './attacks.mjs';

export interface PatternOverride {
  /** One-based song bar and the fraction of that bar, starting at zero. */
  bar: number;
  at: number;
  value: 'hit' | 'rest';
  /** Only for a pinned drum hit. */
  velocity?: number;
  offset?: number;
  /** A drum stroke token, including rolls, flams, or relative accents. */
  stroke?: string;
}
export interface PatternRule {
  id: string;
  part: string;
  lane?: string;
  /** One-based inclusive bar range. A cycle starts on the first bar. */
  from: number;
  to: number;
  hits: number;
  steps: number;
  rotate?: number;
  clock?: 'eighths' | 'bar';
  mode?: 'hits' | 'accent' | 'gate';
  /** Apply only to every Nth cycle. */
  every?: number;
  overrides?: readonly PatternOverride[];
}
export type SavedPattern = Readonly<PatternRule & Required<Pick<PatternRule, 'rotate'|'clock'|'mode'|'every'|'overrides'>>>;
export type PatternPreset = Pick<SavedPattern, 'hits'|'steps'|'rotate'|'clock'|'mode'|'every'>;
export interface PatternProject {
  readonly version: 1;
  readonly base: string;
  readonly score: string;
  readonly rules: readonly SavedPattern[];
  readonly links: readonly AttackLink[];
}
export interface PatternSlot {
  bar: number;
  step: number;
  at: number;
  on: boolean;
  cycle: number;
  enabled: boolean;
  override: 'hit'|'rest'|null;
  velocity?: number;
  offset?: number;
  stroke?: string;
}
export function euclidean(hits: number, steps: number, rotate?: number): boolean[];
/** Reuse the rhythmic settings alone, without the song, target, or pins. */
export function patternPreset(rule: Pick<PatternRule, keyof PatternPreset>): PatternPreset;
/** Supply the score for a meter other than 4/4 or a change of meter. */
export function patternGrid(rule: PatternRule, score?: string): PatternSlot[];
export function createProject(score: string): PatternProject;
export function openProject(input: unknown): PatternProject;
export function serializeProject(project: PatternProject): string;
export function getPattern(project: PatternProject, id: string): SavedPattern | undefined;
export function setPattern(project: PatternProject, rule: PatternRule, options?: {keep?: readonly string[]}): PatternProject;
export function removePattern(project: PatternProject, id: string, options?: {keep?: readonly string[]}): PatternProject;
export function rebaseProject(project: PatternProject, score: string, links?: readonly AttackLink[]): PatternProject;
