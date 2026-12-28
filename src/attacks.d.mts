// SPDX-License-Identifier: MIT
/** A project retains the relationships that a local score override would split. */
export interface AttackLink {
  part: string;
  lane?: string;
  bar: number;
  source: number;
  except: number[];
}
export interface AttackAddress {
  /** One-based bar in playback order. */
  bar: number;
  part: string;
  lane?: string;
}
export interface AttackSelection extends AttackAddress {
  /** Restrict the linked-bar preview to this one-based written step. */
  step?: number;
  links?: readonly AttackLink[];
}
export type Articulation = 'normal'|'accent'|'ghost'|'roll'|'triplet'|'flam'|'short'|'glide';
export interface AttackCell {
  /** Steps start at one. A chord's voices start at zero. */
  step: number;
  voice: number;
  /** Written offset and span as fractions of a bar. */
  at: number;
  span: number;
  token: string;
  linked: number;
  rest: boolean;
  hold: boolean;
  velocity: number;
  explicit: boolean;
  offset: number;
  pitch: string;
  length: number;
  articulation: Articulation;
}
export interface AttackEdit extends AttackSelection {
  step: number;
  voice?: number;
  action?: 'set'|'insert'|'remove';
  /** The occurrence alone, its position in every pass, repeats in the section, or all linked uses. */
  scope?: 'hit'|'passes'|'section'|'linked';
  velocity?: number;
  /** Milliseconds earlier (negative) or later (positive). */
  offset?: number;
  pitch?: string;
  articulation?: Articulation;
  /** Written length in steps, including the first attack. */
  length?: number;
  keep?: readonly string[];
}
export interface PhraseEdit extends AttackAddress {
  from: AttackAddress & {score?: string};
  /** Number of bars. */
  length?: number;
  mode: 'timing'|'accents'|'feel'|'articulation'|'copy'|'link';
  links?: readonly AttackLink[];
  keep?: readonly string[];
}
export interface AttackResult {
  score: string;
  changed: number;
  bars: number[];
  masked: number[];
  detached: boolean;
  links: AttackLink[];
}
export function validateLinks(score:string, links:readonly AttackLink[]): AttackLink[];
/** Reuse the last validated score in a panel. Each call checks its own selection and links. */
export function createAttackReader(): typeof inspectAttacks;
export function inspectAttacks(score:string, request:AttackSelection): {
  cells: AttackCell[]; steps: number; pitched: boolean; linked: number[];
};
/** Select a written attack from a performed event with zero-based section and part indexes. */
export function attackAtEvent(score:string, event:{
  section:number; part:number; lane?:string; pitch:number; beat:number; t:number;
}): AttackAddress & {step:number; voice:number};
export function editAttack(score:string, request:AttackEdit): AttackResult;
export function transferPhrase(score:string, request:PhraseEdit): AttackResult;
