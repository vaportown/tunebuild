// SPDX-License-Identifier: MIT
import type {PatternProject} from './patterns.mjs';

export type ProjectLock = 'melody' | 'harmony' | 'groove' | 'instruments';
interface RestoredSnapshot {
  project: PatternProject;
  recovered?: false;
}
interface RecoveredSnapshot {
  score: string;
  recovered: true;
}
interface Metadata {
  keep: ProjectLock[];
  from: string | null;
}
export interface ProjectFile extends RestoredSnapshot, Metadata {}
export interface RecoveredProjectFile extends RecoveredSnapshot, Metadata {}

type Snapshot = {score: string; project: unknown};
export function restoreSnapshot(snapshot: Snapshot, options?: {recover?: false}): RestoredSnapshot;
export function restoreSnapshot(snapshot: Snapshot, options: {recover?: boolean}): RestoredSnapshot | RecoveredSnapshot;

export function encodeProjectFile(project: PatternProject, options?: {
  keep?: readonly string[];
  from?: string | null;
}): string;
export function decodeProjectFile(content: string, options?: {recover?: false}): ProjectFile;
export function decodeProjectFile(content: string, options: {recover?: boolean}): ProjectFile | RecoveredProjectFile;
