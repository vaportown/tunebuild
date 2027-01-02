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
  on(key: number, velocity?: number, id?: number, repeat?: number): void
  move(x: number, y: number): void
  follow(): void
  stop(): void
  dispose(): void
}
export interface PlayerOptions {
  patch?: Patch
  plan?: InstrumentPlan | MovementPlan
  controls?: PerformanceControls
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

/** A short isolated take. Keys and velocities are MIDI values. */
export type Take = {wav: Uint8Array} | {channels: readonly Float32Array[], sampleRate: number}
export type InstrumentSource = Take & {key: number, velocity?: number, technique?: string, priority?: number}
export interface TakeAnalysis {
  audio: Stereo
  pitch: number | null
  start: number
  seconds: number
}
export function readInstrumentTake(wav: Uint8Array): TakeAnalysis
export function fitAlternatives(source: Take & {key?: number}, options?: {name?: string, onProgress?: (text: string) => void}): {
  original: Stereo
  choices: {label: string, patch: Patch, audio: Stereo, bytes: number, error: number}[]
  sampleRate: number
  root: number
}
export type InstrumentKind = 'keys' | 'kit'
export type InstrumentMethod = 'fit' | 'hybrid' | 'sample'
export interface InstrumentOptions {
  name?: string
  kind?: InstrumentKind
  method?: InstrumentMethod
  quality?: Quality
  attackMs?: 0 | 12 | 24 | 48 | 96
  budgetBytes?: number
  blend?: boolean
  alternate?: boolean
  sustain?: boolean
  technique?: string
  onProgress?: (info: {index: number, pitch: number | null, start: number, level: number}) => void
}
export interface InstrumentFile extends Required<Omit<InstrumentOptions,'onProgress'|'quality'|'budgetBytes'>> {
  format: 'TXI1'
  takes: {key: number, velocity: number, technique: string, level: number, state: string, clip: number, gain: number}[]
  clips: string[]
}
export interface InstrumentNote {key: number, velocity: number, repeat?: number}
export interface InstrumentZone {key: number, velocity: number, low: number, high: number}
export interface InstrumentPlan {
  format: 'Texel plan 1'
  name: string
  kind: InstrumentKind
  method: InstrumentMethod
  blend: boolean
  sustain: boolean
  keys: number[]
  repeats: number
  zones: (InstrumentZone & {state: string, variant: number, audio: Stereo, level: number, corr: number,
    loop: {end: number, jump: number, fade: number}})[]
}
export interface InstrumentRack {
  name: string
  kind: InstrumentKind
  keys: number[]
  zones: (InstrumentZone & {state: Uint8Array, gain: number})[]
  trim: number
}
export function fitInstrument(sources: readonly InstrumentSource[], options?: InstrumentOptions): InstrumentFile
export function validateInstrument(input: unknown): InstrumentFile
export function readInstrument(bytes: Uint8Array): InstrumentFile
export function prepareInstrument(input: InstrumentFile, options?: {onProgress?: (key: number, variant: number) => void}): InstrumentPlan
export function instrumentNote(plan: InstrumentPlan, note: InstrumentNote, controls?: PerformanceControls): Stereo
export function renderInstrument(file: InstrumentFile | InstrumentPlan, options?: RenderOptions & PerformanceControls & {repeat?: number}): Stereo
export function instrumentPreset(plan: InstrumentPlan, note: InstrumentNote): Uint8Array
export function instrumentRack(plan: InstrumentPlan, options?: {repeat?: number, onProgress?: (count: number, total: number) => void}): InstrumentRack
export interface LayerEngine extends Omit<Engine,'set'|'setPatch'> {
  on(key: number, velocity?: number, id?: number, repeat?: number): void
}
export type PerformanceControls = Partial<Pick<Controls,'color'|'motion'>>
export function createInstrumentEngine(plan: InstrumentPlan, sampleRate?: number, controls?: PerformanceControls): LayerEngine

export type MovementMode = 'body' | 'phase' | 'grains'
export const movementCatalog: readonly Readonly<{name: string, mode: MovementMode}>[]
export function movementExample(index: number): MovementFile
export type GesturePoint = [seconds: number, x: number, y: number]
export type MovementControls = [a: number, b: number, mix: number, modulation: number]
export interface MovementFile {
  format: 'TXM1'
  name: string
  mode: MovementMode
  root: number
  seed: number
  controls: MovementControls
  points: GesturePoint[]
  sources: string[]
}
export interface MovementPlan extends Omit<MovementFile,'format'|'sources'> {
  format: 'Texel motion 1'
  sampleRate: number
  audio?: Stereo[][]
  exciteKey?: number
  state?: Uint8Array
}
export interface MovementEngine extends Omit<Engine,'setPatch'> {
  move(x: number, y: number): void
  follow(): void
}
export function movement(options?: Partial<Pick<MovementFile,'name'|'mode'|'seed'|'root'>> & {
  controls?: Readonly<MovementControls>
  points?: readonly Readonly<GesturePoint>[]
  sources?: readonly Patch[]
}): MovementFile
export function validateMovement(input: unknown): MovementFile
export function readMovement(bytes: Uint8Array): MovementFile
export function prepareMovement(input: MovementFile, sampleRate?: number): MovementPlan
export function createMovementEngine(plan: MovementPlan, sampleRate?: number, controls?: PerformanceControls): MovementEngine
export function renderMovement(input: MovementFile | MovementPlan, options?: RenderOptions & PerformanceControls): Stereo
export function movementPreset(input: MovementFile | MovementPlan, options?: RenderOptions & PerformanceControls): Uint8Array

export type PlayableFile = InstrumentFile | MovementFile
export interface MakerOptions extends Pick<PlayerOptions,'destination'|'workletURL'> {
  context?: AudioContext
  workerURL?: string | URL
  applyLabel?: string
  onApply?: (file: PlayableFile, report: (message: string, error?: boolean) => void, controls: Required<PerformanceControls>) => boolean | void
  onEdit?: (patch: Patch) => void
  onMix?: (file: PlayableFile, signal: AbortSignal, controls: Required<PerformanceControls>) => Promise<{current: Stereo, edited: Stereo, sampleRate: number}>
  onRack?: (rack: InstrumentRack) => Promise<ArrayBuffer | Uint8Array>
  onSet?: (program: PlayableFile, state: Uint8Array, note: {key: number, velocity: number, repeat: number}) => Promise<ArrayBuffer | Uint8Array>
  onDownload?: (name: string, bytes: Uint8Array) => void | Promise<void>
}
export interface MakerConnection {
  open(options?: {patch?: Patch, program?: PlayableFile | Uint8Array, controls?: PerformanceControls}): void | Promise<boolean | void>
  close(): void
  dispose(): void
}
export function connectMaker(options?: MakerOptions): MakerConnection
export interface PerformanceOptions extends PerformanceControls {onProgress?: (key: number, variant: number) => void}
export function performanceState(input: PlayableFile, options?: PerformanceOptions): Uint8Array
export function performancePreset(input: PlayableFile, options?: PerformanceOptions): Uint8Array
export function readPerformancePreset(bytes: Uint8Array): PlayableFile
/** Read the editable file plus Color and Motion, before host automation. */
export function readPerformanceProgram(bytes: Uint8Array): {program: PlayableFile, controls: Required<PerformanceControls>}
/** Checks the component signature. An invalid VST3 container throws. */
export function isPerformancePreset(bytes: Uint8Array): boolean
