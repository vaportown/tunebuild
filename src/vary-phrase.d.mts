// SPDX-License-Identifier: MIT
import type {PatternProject} from './patterns.mjs';

export interface PhraseVariation {
  part: string;
  /** One-based inclusive range of song bars. */
  from: number;
  to: number;
  keep?: readonly string[];
  /** A nonnegative integer. Defaults to 1. */
  seed?: number;
}
export function varyPhrase(project:PatternProject, request:PhraseVariation): PatternProject;
