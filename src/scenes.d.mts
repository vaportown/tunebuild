// SPDX-License-Identifier: MIT
import type {PatternProject} from './patterns.mjs';

export type MixParameter = 'vol'|'pan'|'rev'|'dly';
export interface SectionMix extends Record<MixParameter, [number, number]> {
  /** Zero-based occurrence in playback order, including repeated sections. */
  section: number;
  name: string;
  /** One-based inclusive bars. */
  from: number;
  to: number;
  /** Cue positions in seconds. */
  start: number;
  end: number;
  active: boolean;
}
export interface AutomationEdit {
  part: string;
  section: number;
  parameter: MixParameter;
  /** Volume in dB, pan from −100 to 100, or send from 0 to 100. */
  start: number;
  /** A missing end holds the initial value throughout this occurrence. */
  end?: number;
  keep?: readonly string[];
}
export function sectionMix(score: string, part: string): SectionMix[];
export function automateSection(project: PatternProject, request: AutomationEdit): PatternProject;
