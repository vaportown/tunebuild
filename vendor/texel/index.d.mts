export type Mode = 'hit' | 'note' | 'texture'
export interface Patch {
  version: 1
  name: string
  root: number
  duration: number
  seed: number
  mode: Mode
  level: number
  tune: number
  color: number
  motion: number
  time: number
  width: number
  noise: number
  model: {
    frequency: readonly number[]
    phase: readonly number[]
    weights: readonly number[]
    envelope: readonly number[]
    correlation: number
  }
}
export type FitOptions = Partial<Pick<Patch, 'name' | 'root' | 'mode' | 'seed'>>
export interface RenderOptions {
  sampleRate?: number
  seconds?: number
  key?: number
  velocity?: number
  gate?: number
}
export interface Engine {
  on(key: number, velocity?: number, id?: number): void
  off(key: number, id?: number): void
  process(left: Float32Array, right: Float32Array): void
  set(index: number, value: number): void
  setPatch(patch: Patch): void
  reset(): void
  active(): boolean
}
export const modes: readonly Mode[]
export const knobs: readonly ['level', 'tune', 'color', 'motion', 'time', 'width', 'noise']
export const classId: string
export const presets: readonly Readonly<Patch>[]
export function fit(channels: readonly Float32Array[], sampleRate: number, options?: FitOptions): Patch
export function validatePatch(patch: unknown): Patch
export function encodePatch(patch: Patch): Uint8Array
export function decodePatch(bytes: Uint8Array): Patch
export function vstPreset(patch: Patch): Uint8Array
export function readPreset(bytes: Uint8Array): Patch
export function createEngine(patch: Patch, sampleRate?: number): Engine
export function render(patch: Patch, options?: RenderOptions): [Float32Array, Float32Array]

export interface Player extends Pick<Engine, 'on' | 'off' | 'setPatch' | 'set'> {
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
export function fitAsync(channels: readonly Float32Array[], sampleRate: number,
  options?: FitOptions & {signal?: AbortSignal, workerURL?: string | URL}): Promise<Patch>
export function readWav(bytes: Uint8Array, options?: {start?: number, seconds?: number}):
  {channels: Float32Array[], sampleRate: number, duration: number}
export function encodeWav(channels: readonly Float32Array[], sampleRate?: number): Uint8Array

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
