// SPDX-License-Identifier: MIT
export * from './attacks.mjs';
export * from './patterns.mjs';
export * from './scenes.mjs';
export * from './vary-phrase.mjs';
export * from './project-file.mjs';
import type {Direction} from './edit-plan.mjs';
import type {AttackEdit, AttackResult, PhraseEdit} from './attacks.mjs';
import type {PatternProject, SavedPattern} from './patterns.mjs';

export interface EditContext {
  keep?: string[];
  part?: string;
  ruleId?: string;
  from?: number;
  to?: number;
}
export type Preview = Omit<AttackResult, 'score'|'links'> & {project:PatternProject};
export function applyAttack(project:PatternProject, request:AttackEdit): Preview;
export function applyPhrase(project:PatternProject, request:PhraseEdit): Preview;
export type DirectionResult =
  ({kind:'note', request:AttackEdit} & Preview) | {kind:'rhythm', project:PatternProject, rule:SavedPattern} |
  {kind:'variation',project:PatternProject,part:string,from:number,to:number};
export function applyDirection(input:PatternProject | string, direction:Direction, options?:EditContext): DirectionResult;
export function directEdit(input:PatternProject | string, request:string, options?:EditContext): DirectionResult | null;
