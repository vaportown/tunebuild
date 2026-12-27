// SPDX-License-Identifier: MIT
import type {Performance, PlayedPart} from '../dist/engine/track/index.mjs';

type Range = {from?:number, to?:number};
type Hit = {offset?:number, velocity?:number, action?:'remove', articulation?:'accent'|'ghost'};
export type Direction =
  | {kind:'note', voice:string, bar:number, index:number, props:Hit}
  | {kind:'rotate', voice:string, steps:number}
  | {kind:'silence', voice?:string, bar:number, edge:'first'|'last'}
  | ({kind:'variation', target:'bass'|'melody'} & Range)
  | ({kind:'rhythm', voice:string, hits:number, steps:number, clock:'bar'|'eighths', mode:'accent'|'hits'} & Range);

/** A null result means the complete instruction is outside the local grammar. */
export function parseDirection(request:string): Direction | null;
export type Layer = 'melody' | 'harmony' | 'groove' | 'instruments';
export function partLayer(part:Pick<PlayedPart,'kind'|'id'|'role'>): Exclude<Layer,'instruments'>;
export function protectedChanges(before:Performance, after:Performance, keep:readonly Layer[]): Layer[];
