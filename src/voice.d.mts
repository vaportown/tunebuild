// SPDX-License-Identifier: MIT
/** Voxel's own planned line. Pass it back to `play` or `renderLine`. */
export type Line = readonly (readonly unknown[])[];
export type Model = 'physical' | 'speech' | 'contacts' | 'source' | 'singing';

export interface Voice {
  /** 0 to 1. */ breath?: number;
  /** 0 to 1. */ effort?: number;
  /** 0 to 1. */ roughness?: number;
  /** Formants, from 0.8 (a longer throat) to 1.16 (a shorter one). */ scale?: number;
  /** Depth in cents, from 0 to 80. */ vibrato?: number;
  /** Vibrato speed in Hz, from 3 to 8. */ pace?: number;
  /** Seconds to reach the next note, from 0.005 to 0.2. */ glide?: number;
  /** 0 to 1. */ articulation?: number;
  /** 0 to 1. */ detail?: number;
  /** 0 to 1. */ resonance?: number;
}
/** One sound. `open` and `round` run from 0 to 1 for a mouth. Times are in seconds. */
export interface Phone {symbol: string; start: number; end: number; vowel: boolean; open: number; round: number}
export interface Planned {line: Line; guesses: string[]}
export interface PlayOptions {
  /** Where the voice goes, such as a PannerNode. Default: the context's destination. */
  destination?: AudioNode;
  voice?: Voice;
  /** Default: `speech` for text and `physical` for song. */
  model?: Model;
  /** A second model to keep in step, for `blend`. */
  compare?: Model;
  /** 0 is `model` and 1 is `compare`. */
  blend?: number;
  /** Start time on the context's clock. */
  when?: number;
}
export interface SpeechOptions {seconds?: number; weights?: Record<string, number>; [option: string]: unknown}
export type TakeOutcome =
  | {status: 'completed'}
  | {status: 'stopped'}
  | {status: 'failed'; error: Error};
export interface Take {
  readonly node: AudioWorkletNode;
  /** Resolves after teardown, including stops and processor failures. */
  readonly ended: Promise<void>;
  /** Resolves once with the reason playback ended. */
  readonly outcome: Promise<TakeOutcome>;
  readonly playing: boolean;
  /** Words read from spelling alone. */
  readonly guesses: string[];
  readonly startsAt: number;
  readonly seconds: number;
  readonly time: number;
  readonly phones: Phone[];
  /** The sound at this moment, or null in a pause. */
  phone(): Phone | null;
  set(changes: Voice): void;
  blend(value: number): void;
  stop(): Promise<void>;
}
export interface Prepared extends Pick<Take, 'phones' | 'seconds' | 'guesses'> {
  play(options?: Pick<PlayOptions, 'destination' | 'compare' | 'blend' | 'when'>): Take;
}
export interface Voices {
  readonly context: BaseAudioContext;
  /** Prepare English or a planned score in a worker before scheduling playback. */
  prepare(input: string | Planned, options?: {voice?: Voice; speech?: SpeechOptions; signal?: AbortSignal}): Promise<Prepared>;
  speak(text: string, options?: PlayOptions & {speech?: SpeechOptions}): Take;
  sing(score: string, options?: PlayOptions & {song?: object}): Take;
  play(line: Line, options?: PlayOptions): Take;
  /** Start several singers together. */
  choir(parts: (Omit<PlayOptions, 'when'> & {score: string})[]): Take[];
}
/** Prepare a context for voices. Any sample rate works. */
export function createVoices(context: BaseAudioContext): Promise<Voices>;
export function planEnglish(text: string, options?: SpeechOptions): Promise<Planned>;
export function planSpeech(text: string, options?: SpeechOptions): Planned;
export function planSong(score: string, options?: object): Planned;
/** Zero-based sung syllable index, skipping rests and holds. Both offsets are whole milliseconds from 0 to 90. */
export interface SyllableTiming {index: number; earlyMs?: number; delayMs?: number}
export function timeSyllables(line: Line, edits: readonly SyllableTiming[]): Line;
export function mouthTimeline(line: Line): {seconds: number; phones: Phone[]};
export const presets: Readonly<Record<'lyric' | 'hush' | 'bright' | 'low', Readonly<Voice>>>;
export const models: readonly Model[];
export const voiceRate: 24000;
