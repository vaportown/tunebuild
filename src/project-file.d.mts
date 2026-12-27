// SPDX-License-Identifier: MIT
import type {PatternProject} from './patterns.mjs';

export type ProjectLock = 'melody' | 'harmony' | 'groove' | 'instruments';
export interface ProjectFile {
  project: PatternProject;
  keep: ProjectLock[];
  from: string | null;
  recovered?: false;
}
export interface RecoveredProjectFile {
  score: string;
  keep: ProjectLock[];
  from: string | null;
  recovered: true;
}

export function encodeProjectFile(project: PatternProject, options?: {
  keep?: readonly string[];
  from?: string | null;
}): string;
export function decodeProjectFile(content: string, options?: {recover?: false}): ProjectFile;
export function decodeProjectFile(content: string, options: {recover?: boolean}): ProjectFile | RecoveredProjectFile;
