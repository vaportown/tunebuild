// SPDX-License-Identifier: MIT
// The adapter is MIT. The voice it imports is FSL-1.1-MIT. See LICENSE.md.
import {planEnglish as english} from '../vendor/voxel/live-english.mjs';
import {renderer} from './voice-prepare.mjs';
import {speech} from '../vendor/voxel/speech.mjs';
import {parseScore} from '../vendor/voxel/score.mjs';
import {plan, vowel} from '../vendor/voxel/plan.mjs';
import {presets} from '../vendor/voxel/singer.mjs';
import {retime} from '../vendor/voxel/retime.mjs';
import {moduleURL} from './locate.mjs';
import {modelFor} from './voice-models.mjs';

export {presets};
export const voiceRate = 24000;
const lead = .2;
const engines = new WeakMap();

/** Plan English text. Returns {line, guesses}, where guesses lists words read from spelling alone. */
export function planSpeech(text, {seconds, weights, ...options} = {}) {
  const result = speech(text, options);
  return seconds || weights ? {...result, line: retime(result.line, seconds, {weights})} : result;
}
/** Resolve English pronunciations before retiming the score. */
export async function planEnglish(text, {seconds, weights, ...options} = {}) {
  const result = await english(text, options);
  return seconds || weights ? {...result, line: retime(result.line, seconds, {weights})} : result;
}
/** Plan a sung line, such as `@76 F4:1.5 si G4:.5 - F4 lent D4:3 night`. */
export const planSong = (score, options) => ({line: parseScore(score, options), guesses: []});

/** Adjust individual sung syllables. Indices skip rests and held vowels. */
export function timeSyllables(line, edits) {
  const score = plan(line, lead);
  if (score.notes[0].speech) throw Error('Choose a sung line to edit consonants.');
  if (!Array.isArray(edits) || edits.length > line.length) throw Error('Check the syllable edits.');
  // Two notes may share an input tuple and still need different offsets.
  const next = line.map(row => structuredClone(row));
  const rows = next.filter(([key,,text]) => key !== null && text !== '-');
  const seen = new Set();
  for (const {index, earlyMs = 0, delayMs = 0} of edits) {
    if (!Number.isInteger(index) || index < 0 || index >= rows.length || seen.has(index) ||
        ![earlyMs, delayMs].every(x => Number.isInteger(x) && x >= 0 && x <= 90))
      throw Error('Choose a syllable once and use whole milliseconds from 0 to 90.');
    seen.add(index);
    const row = rows[index];
    const ipa = typeof row[2] === 'string' ? row[2] : row[2].ipa;
    row[2] = earlyMs || delayMs ? {ipa, earlyMs, delayMs} : ipa;
  }
  return next;
}

// Lips close for these, and round for those. Everything else follows the
// first two resonances, which are the jaw and the tongue.
const closed = new Set(['p', 'b', 'm']), rounded = new Set(['w', 'u', 'ʊ', 'o', 'ɔ']);

/**
 * The sounds of a line with their times in seconds, and a mouth for each one.
 * `open` and `round` run from 0 to 1.
 */
export function mouthTimeline(line) {
  const score = plan(line, lead);
  return {
    seconds: score.seconds,
    phones: score.phones.map(phone => {
      const isVowel = phone.symbol in vowel, first = phone.formants?.[0] ?? 400;
      return {
        symbol: phone.symbol, start: phone.start, end: phone.end, vowel: isVowel,
        open: closed.has(phone.symbol) ? 0 : isVowel ? Math.max(.2, Math.min(1, (first - 200) / 600)) : .18,
        round: rounded.has(phone.symbol) ? 1 : 0
      };
    })
  };
}

export const models = Object.freeze(Object.keys(modelFor));

/**
 * Prepare a context for voices. Any sample rate works. Call it once per context.
 *   const voices = await createVoices(context);
 *   const take = (await voices.prepare('Over here.')).play({destination: panner});
 */
export function createVoices(context) {
  if (!engines.has(context)) engines.set(context, {attempt: 0});
  const engine = engines.get(context);
  if (!engine.ready) {
    engine.ready = loadWorklet(context, engine.attempt);
    engine.ready.catch(() => { engine.ready = null; engine.attempt++; });
  }
  return engine.ready;
}

async function loadWorklet(context, attempt) {
  const url = moduleURL('voice-worklet', import.meta.url);
  const inline = url.startsWith('blob:');
  // A context can remember a failed module. A fragment changes its identity
  // without changing the request. The one-file build already has a fresh URL.
  try {
    await context.audioWorklet.addModule(inline || !attempt ? url : `${url}#retry-${attempt}`);
  } finally {
    if (inline) URL.revokeObjectURL(url);
  }
  return build(context);
}

function build(context) {
  const render = renderer();
  function start({line, guesses}, {destination = context.destination, voice = {}, model, compare, blend = 0, when} = {}, pcm) {
    const spoken = line.some(row => row.length === 4);
    const names = [model ?? (spoken ? 'speech' : 'physical'), ...(compare ? [compare] : [])];
    for (const name of names) {
      if (!Object.hasOwn(modelFor, name)) throw Error(`Choose a model: ${models.join(', ')}.`);
      if (name === (spoken ? 'singing' : 'source') || (!spoken && name === 'contacts')) throw Error(`The ${name} model does not ${spoken ? 'speak' : 'sing'}.`);
    }
    const begin = Math.max(when ?? 0, context.currentTime + .02);
    const timeline = mouthTimeline(line);
    const node = new AudioWorkletNode(context, 'tune-voice', {
      numberOfInputs: 0, outputChannelCount: [1],
      processorOptions: {line, voice, pcm, models: names.map(name => modelFor[name]), blend, when: begin}
    });
    node.connect(destination);
    let settle, timer, stopping = false, over = false;
    const outcome = new Promise(resolve => { settle = resolve; });
    const ended = outcome.then(() => {});
    // A requested stop owns the fade, including a late worklet error.
    function finish(error) {
      if (over) return;
      over = true;
      clearTimeout(timer);
      node.port.onmessage = node.onprocessorerror = null;
      node.disconnect();
      settle(stopping ? {status: 'stopped'} : error ? {status: 'failed', error} : {status: 'completed'});
    }
    node.port.onmessage = ({data}) => { if (data === 'ended') finish(); };
    node.onprocessorerror = () => finish(new Error('The voice processor stopped. Try playing again.'));
    let index = 0;
    return {
      node, ended, outcome, guesses, startsAt: begin, seconds: timeline.seconds, phones: timeline.phones,
      get playing() { return !over; },
      /** Seconds into the line, on the context's clock. */
      get time() { return Math.max(0, Math.min(timeline.seconds, context.currentTime - begin)); },
      /** The sound being made at this moment, or null in a pause. Read it once per frame to move a mouth. */
      phone() {
        const t = context.currentTime - begin - (context.outputLatency || 0), {phones} = timeline;
        if (over || t < 0) return null;
        if (index && phones[index]?.start > t) index = 0;
        while (index < phones.length && phones[index].end <= t) index++;
        return phones[index]?.start <= t ? phones[index] : null;
      },
      /** Change breath, effort, scale (formants), roughness, vibrato, and the rest while it plays. */
      set(changes) { node.port.postMessage({voice: changes}); },
      /** Crossfade from the first model (0) to the compared one (1). */
      blend(value) { node.port.postMessage({blend: Math.max(0, Math.min(1, value))}); },
      stop() {
        if (!over && !stopping) {
          stopping = true;
          timer = setTimeout(finish, 60);
          node.port.postMessage({stop: true});
        }
        return ended;
      }
    };
  }
  return {
    context,
    /** Use a worker for speech or singing. Schedule the result once every part is ready. */
    async prepare(input, {voice = {}, speech, signal} = {}) {
      signal?.throwIfAborted();
      const score = typeof input === 'string' ? await planEnglish(input, speech) : structuredClone(input);
      const {line} = score;
      const model = line.some(row => row.length === 4) ? 'speech' : 'singing';
      const settings = {...voice};
      const pcm = await render({line, voice: settings}, signal);
      return {
        ...mouthTimeline(line), guesses: score.guesses,
        play: ({compare, destination, when, blend} = {}) =>
          start(score, {model, voice: settings, when, destination, compare, blend}, pcm)
      };
    },
    speak: (text, {speech: options, ...rest} = {}) => start(planSpeech(text, options), rest),
    sing: (score, {song: options, ...rest} = {}) => start(planSong(score, options), rest),
    play: (line, options) => start({line, guesses: []}, options),
    /** Several singers from one downbeat. Give each part its own destination to place it in a room. */
    choir(parts) {
      const when = context.currentTime + .08;
      return parts.map(({score, ...options}) => start(planSong(score), {...options, when}));
    }
  };
}
