// SPDX-License-Identifier: MIT
export type Mode = 'hit' | 'note' | 'texture'
export type Quality = 'compact' | 'detailed'
export type FitStage = 'analysis' | 'training' | 'comparison'
export type WavFormat = 'pcm16' | 'pcm24' | 'float32'
export type Stereo = [Float32Array, Float32Array]

export const modes: readonly Mode[]
export const knobs: readonly ['level', 'tune', 'color', 'motion', 'time', 'width', 'noise']
export const parameters: readonly [...typeof knobs, 'mode',
  'attack', 'decay', 'sustain', 'release', 'cutoff', 'resonance', 'drive',
  'rate', 'vibrato', 'tremolo', 'autopan', 'sweep', 'glide', 'neural',
  'chorus', 'delay', 'feedback', 'echo', 'size', 'damping', 'space',
  'sensitivity', 'touch', 'keyTime', 'keyPan', 'loop', 'taper', 'drift']
export type Parameter = typeof parameters[number]
export type Controls = Record<Exclude<Parameter,'mode'>,number>
export const classId: string

interface Sound {
  name: string
  root: number
  duration: number
  seed: number
  mode: Mode
}
export interface Model {
  frequency: readonly number[]
  phase: readonly number[]
  weights: readonly number[]
  envelope: readonly number[]
  correlation: number
}
export interface CompactPatch extends Sound, Pick<Controls, typeof knobs[number]> {
  version: 1
  model: Model
}
export interface ExtendedPatch extends Sound, Controls {
  version: 2
  model: Model
  detail: string | null
}
export interface DetailedPatch extends ExtendedPatch {
  detail: string
}
export type Patch = CompactPatch | ExtendedPatch
export const presets: readonly Readonly<Patch>[]
export const catalog: readonly Readonly<{name: string, group: string, mode: Mode}>[]

export interface FitOptions extends Partial<Omit<Sound, 'duration'>> {
  quality?: Quality
  /** Link duration and noise bands to the played key during a detailed fit. */
  keyTime?: number
  onProgress?: (stage: FitStage) => void
}
export interface WorkerOptions {
  signal?: AbortSignal
  workerURL?: string | URL
}
export function fit(channels: readonly Float32Array[], sampleRate: number,
  options: FitOptions & {quality: 'detailed'}): DetailedPatch
export function fit(channels: readonly Float32Array[], sampleRate: number,
  options?: FitOptions & {quality?: 'compact'}): CompactPatch
export function fit(channels: readonly Float32Array[], sampleRate: number, options?: FitOptions): Patch
export interface VocoderOptions {
  tone?: number
  dynamics?: number
  stereo?: number
  /** Separate dB limits on tone and level. Stereo redistribution is independent. Zero bypasses all three. */
  range?: number
}
export interface NoiseOptions {
  name?: string
  seed?: number
  low?: number
  high?: number
  bands?: number
  guard?: number
  window?: number
}
export type Stereo64 = [Float64Array, Float64Array]
export type VocoderInput = readonly Float32Array[] | readonly Float64Array[]
export function extractNoise(channels: VocoderInput, sampleRate: number,
  options?: NoiseOptions): {patch: DetailedPatch, gain: number}
/** Compare aligned, level-matched signals. A fully covered range returns null. */
export function fitNoiseLayer(reference: VocoderInput, mix: VocoderInput, sampleRate: number,
  options?: NoiseOptions): {patch: DetailedPatch, gain: number} | null
export function fitVocoder(channels: VocoderInput, sampleRate: number,
  options?: Partial<Pick<Sound,'name'|'seed'>> & {focus?: 'full'|'bass'|'mid'|'treble'|'attack'}): DetailedPatch
type VocoderOutput<T> = T extends readonly Float64Array[] ? Stereo64 : Stereo
export function vocode<T extends VocoderInput>(channels: T, sampleRate: number, patch: Patch,
  options?: VocoderOptions): VocoderOutput<T>
export function freezeVocoder<T extends VocoderInput>(channels: T, sampleRate: number, patch: Patch,
  options?: VocoderOptions): {
    output: VocoderOutput<T>
    /** Follow silence in the new print, including mutes. */
    apply<U extends VocoderInput>(channels: U): VocoderOutput<U>
    /** Share the original mix's silence gate so processed parts add back to output. */
    applyStem<U extends VocoderInput>(channels: U): VocoderOutput<U>
  }
export function fitAsync(channels: readonly Float32Array[], sampleRate: number,
  options: FitOptions & WorkerOptions & {quality: 'detailed'}): Promise<DetailedPatch>
export function fitAsync(channels: readonly Float32Array[], sampleRate: number,
  options?: FitOptions & WorkerOptions & {quality?: 'compact'}): Promise<CompactPatch>
export function fitAsync(channels: readonly Float32Array[], sampleRate: number,
  options?: FitOptions & WorkerOptions): Promise<Patch>
export interface StrikeOptions {
  /** Soft mallet at 0, captured attack at 0.5, hard stick at 1. */
  hardness?: number
  /** Added damping of the ringing body, from 0 to 1. */
  damping?: number
}
export function canEditStrike(patch: Patch): boolean
export function editStrike(patch: Patch, options?: StrikeOptions): DetailedPatch
export function strikePreview<P extends Patch>(preview: FitPreview<P>, patch: Patch): FitPreview<P> & {edited: Stereo}
export interface FitPreview<P extends Patch = Patch> {
  patch: P
  sampleRate: number
  original: Stereo
  fitted: Stereo
}
export function fitWithPreview(channels: readonly Float32Array[], sampleRate: number,
  options: FitOptions & WorkerOptions & {quality: 'detailed'}): Promise<FitPreview<DetailedPatch>>
export function fitWithPreview(channels: readonly Float32Array[], sampleRate: number,
  options?: FitOptions & WorkerOptions & {quality?: 'compact'}): Promise<FitPreview<CompactPatch>>
export function fitWithPreview(channels: readonly Float32Array[], sampleRate: number,
  options?: FitOptions & WorkerOptions): Promise<FitPreview>

// Time runs from 0 to 1. Phases and right-channel offsets are in cycles.
export type TonePoint = [time: number, hz: number, left: number, right?: number,
  phase?: number | null, offset?: number]
export type HarmonicPoint = [time: number, left: number, right?: number, phase?: number, offset?: number]
export type NoisePoint = [time: number, left: number, right?: number, correlation?: number]
export type GainPoint = [time: number, left: number, right?: number]
export type TransientPoint = [time: number, gain: number]
export type Curve<T> = readonly Readonly<T>[]
export interface Design extends Partial<Sound> {
  controls?: Partial<Controls>
  envelope?: Curve<GainPoint>
  tones?: readonly (Curve<TonePoint> | {harmonic: number, carrier?: number, points: Curve<HarmonicPoint>})[]
  noise?: readonly {low: number, high: number, points: Curve<NoisePoint>}[]
  transients?: Curve<TransientPoint>
}
export interface EditableDesign extends Sound {
  controls: Controls
  envelope: Required<GainPoint>[]
  tones: ([number,number,number,number,number,number][] |
    {harmonic: number, carrier: number, points: Required<HarmonicPoint>[]})[]
  noise: {low: number, high: number, points: Required<NoisePoint>[]}[]
  transients: TransientPoint[]
}
export function design(input: Design): DetailedPatch
export function readDesign(patch: Patch): EditableDesign
export function extendPatch(patch: Patch, controls?: Partial<Controls & {mode: Mode}>): ExtendedPatch
export function compactPatch(patch: Patch): CompactPatch
export function validatePatch(patch: unknown): Patch
export function encodePatch(patch: Patch): Uint8Array
export function decodePatch(bytes: Uint8Array): Patch
export function vstPreset(patch: Patch): Uint8Array
export function readPreset(bytes: Uint8Array): Patch

export interface NoteOptions {
  sampleRate?: number
  key?: number
  velocity?: number
  gate?: number
}
export interface RenderOptions extends NoteOptions {
  seconds?: number
}
export interface Instrument {
  on(key: number, velocity?: number, id?: number): void
  off(key: number, id?: number): void
  set(index: number, value: number): void
  setPatch(patch: Patch): void
  bend(semitones: number, id?: number): void
  pressure(value: number, id?: number): void
  wheel(value: number): void
  pedal(down: boolean): void
}
export interface Engine extends Instrument {
  process(left: Float32Array, right: Float32Array): void
  reset(): void
  active(): boolean
}
export function createEngine(patch: Patch, sampleRate?: number): Engine
export function render(patch: Patch, options?: RenderOptions): Stereo
/** Include release and effects. The default gate follows Time and Key speed for the selected note. */
export function bounce(patch: Patch, options?: NoteOptions): Stereo

export interface Player extends Instrument {
  node: AudioWorkletNode
  stop(): void
  dispose(): void
}
export interface PlayerOptions {
  patch?: Patch
  note?: {key: number, velocity?: number, id?: number}
  destination?: AudioNode
  workletURL?: string | URL
  onIdle?: () => void
}
export function createTexel(context: BaseAudioContext, options?: PlayerOptions): Promise<Player>
export function readWav(bytes: Uint8Array, options?: {start?: number, seconds?: number, quality?: Quality}):
  {channels: Float32Array[], sampleRate: number, duration: number}
export function encodeWav(channels: readonly Float32Array[], sampleRate?: number,
  options?: {format?: WavFormat}): Uint8Array
export function exportWav(patch: Patch,
  options?: NoteOptions & WorkerOptions & {format?: WavFormat}): Promise<Uint8Array>

export interface EditorConnection {
  readonly patch: Patch
  readonly playing: number
  play(key?: number): Promise<void>
  stop(): void
  load(patch: Patch): void
  dispose(): Promise<void>
}
export interface EditorOptions extends Pick<PlayerOptions, 'destination' | 'workletURL'> {
  context?: AudioContext
  onChange?: (state: {patch: Patch, playing: number, factory: number}) => void
  onError?: (error: Error) => void
}
export function connectEditor(editor: HTMLElement, options?: EditorOptions): EditorConnection
