// SPDX-License-Identifier: MIT
import {
  classId, connectEditor, createEngine, createTexel, decodePatch, encodePatch, encodeWav,
  fit, fitAsync, knobs, modes, presets, readPreset, readWav, render, validatePatch, vstPreset,
  compactPatch, comparison, exportWav, fitNoiseLayer, fitWithPreview, freezeVocoder, fitVocoder, type DetailedPatch,
  type EditorConnection, type Engine, type FitOptions, type Mode, type Patch, type Player,
  connectMaker, movementExample, prepareMovement, createMovementEngine, fitInstrument, prepareInstrument,
  performancePreset, readPerformancePreset, readPerformanceProgram, type PlayableFile, type MakerConnection,
} from 'tunebuild/texel';

export async function playFile(context: AudioContext, wav: Uint8Array) {
  const file: PlayableFile = readPerformancePreset(performancePreset(movementExample(2)));
  const maker: MakerConnection = connectMaker({context, onApply: sound => sound.name === file.name});
  await maker.open({program: file});
  maker.dispose();
  const {controls} = readPerformanceProgram(performancePreset(file, {color: .3, motion: .75}));
  const motion = createMovementEngine(prepareMovement(movementExample(4), context.sampleRate), context.sampleRate, controls);
  motion.move(.55, .32);
  motion.follow();
  const plan = prepareInstrument(fitInstrument([{key: 60, wav}], {method: 'hybrid', attackMs: 24}));
  const player = await createTexel(context, {plan});
  player.on(60, .7, 12, 0);
  player.off(60, 12);
  player.dispose();
}

export function convert(bytes: Uint8Array, mode: Mode = modes[0]): Uint8Array {
  const {channels, sampleRate} = readWav(bytes, {start: .1, seconds: .25});
  const options: FitOptions = {name: 'Short sound', mode, root: 63.5, seed: 2};
  const patch: Patch = validatePatch(fit(channels, sampleRate, options));
  const engine: Engine = createEngine(decodePatch(encodePatch(patch)), sampleRate);
  engine.on(62, .8, 123);
  engine.bend(2, 123);
  engine.pressure(.4, 123);
  const stereo: [Float32Array, Float32Array] = render(presets[0], {key: 64, seconds: .1, gate: .08, sampleRate});
  engine.process(...stereo);
  engine.off(62, 123);
  if (engine.active()) engine.reset();
  const level: number = patch[knobs[0]];
  const id: string = classId;
  void [id, level];
  // @ts-expect-error A fit takes PCM channels, not a WAV container.
  fit(bytes, sampleRate);
  // @ts-expect-error Use one of the three supported playback modes.
  fit(channels, sampleRate, {mode: 'sample'});
  return encodeWav(stereo, sampleRate);
}

export async function compare(channels: Float32Array[], sampleRate: number, signal: AbortSignal) {
  const pair = await fitWithPreview(channels, sampleRate, {quality: 'detailed', signal, keyTime: 1});
  const patch: DetailedPatch = pair.patch;
  const legacy: 1 = compactPatch(patch).version;
  const levels = freezeVocoder(channels, sampleRate, fitVocoder(channels, sampleRate, {focus: 'attack'}));
  const pcm: Float32Array[] = levels.applyStem(channels);
  const layer = fitNoiseLayer(channels, pcm, sampleRate, {low: 1200, high: 3600, window: .012});
  if (layer) {
    const fitted: DetailedPatch = layer.patch;
    const gain: number = layer.gain;
    void [fitted, gain];
  }
  // @ts-expect-error Check for a covered range first.
  layer.patch;
  const player = comparison({onChange: () => {}, onPosition: () => {}, onError: () => {}});
  const wav = await exportWav(patch, {signal, format: 'pcm24', sampleRate});
  return {listen: () => player.toggle(1, () => pair), stop: player.stop, legacy, pcm, wav};
}

export async function attach(context: AudioContext, element: HTMLElement, signal: AbortSignal, data: Float32Array) {
  const patch: Patch = await fitAsync([data], context.sampleRate, {signal, mode: 'texture', workerURL: '/worker.js'});
  const player: Player = await createTexel(context, {patch, note: {key: 60}, destination: context.destination,
    workletURL: new URL('./worklet.js', import.meta.url), onIdle: () => {}});
  const node: AudioWorkletNode = player.node;
  player.setPatch(readPreset(vstPreset(patch)));
  player.set(2, .25);
  player.on(48, .5, 1);
  player.off(48, 1);
  player.stop();
  player.dispose();
  // @ts-expect-error An initial note needs a key.
  await createTexel(context, {note: {velocity: .5}});
  const editor: EditorConnection = connectEditor(element, {context, destination: node.context.destination,
    onChange: ({patch, playing, factory}) => [patch.name, playing, factory], onError: error => error.message});
  editor.load(patch);
  await editor.play(Math.round(editor.patch.root));
  if (editor.playing >= 0) editor.stop();
  await editor.dispose();
}
