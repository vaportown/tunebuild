// Compile the complete take before isolating a voice. Rewriting the score
// to remove a part can change the chords, fills, or seeded timing.
import {performanceFor} from 'vapor-music/check';
import {createRenderer, noteCache} from 'vapor-music/audio';
import {lane as drumLane} from 'vapor-music/track';

const rate = 44100;
const cache = noteCache(24);
const frame = seconds => Math.round(seconds * rate);

export function selection({score, from = 1, to = from, part, lane, mode = 'mix', hit}) {
  const p = performanceFor(score);
  if (!['mix', 'solo', 'mute'].includes(mode)) throw Error('Choose mix, solo, or mute.');
  const starts = [];
  for (const section of p.sections) {
    for (let i = 0; i < section.bars; i++)
      starts.push(frame(section.start + (section.end - section.start) * i / section.bars));
  }
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > starts.length)
    throw Error('Choose a bar range within the song.');
  starts.push(frame(p.seconds));
  const bars = starts.slice(from - 1, to + 1);
  if (mode === 'mix' && !hit) return {performance: p, bars};
  const seat = p.parts.find(v => !v.hidden && v.id === part);
  if (!seat) throw Error('Choose a part in this song.');
  const voice = lane && drumLane(lane);
  if (lane && (!voice || seat.kind !== 'kit')) throw Error('Choose a drum voice in this kit.');
  const matches = e => e.part === seat.index && (!voice || e.lane === voice);
  if (hit) {
    // Several attacks can share one written beat. Keep their performed
    // spacing in a row audition, including a flam or a strummed chord.
    let events = p.events.filter(e => matches(e) && Number.isFinite(hit.beat)
      && Math.abs(e.beat - hit.beat) < 1e-7 && (hit.pitch == null || hit.pitch === e.pitch));
    if (hit.index != null) {
      if (!Number.isInteger(hit.index) || !events[hit.index]) throw Error('Select an attack in this row.');
      events = [events[hit.index]];
    }
    if (!events.length) throw Error('No note plays here. Choose another attack.');
    const first = Math.max(0, Math.min(...events.map(e => e.t)) - .005);
    const last = Math.max(...events.map(e => e.t + Math.max(.4, Math.min(2, e.d)) + .25));
    return {performance: {...p, events}, bars: [frame(first), frame(last)], solo: seat.index};
  }
  if (mode === 'mute') return {performance: {...p, events: p.events.filter(e => !matches(e))}, bars};
  return {performance: voice ? {...p, events: p.events.filter(matches)} : p, bars, solo: seat.index};
}

export function renderAudition(request) {
  const {performance, bars, solo} = selection(request);
  const first = bars[0], end = bars.at(-1), frames = end - first;
  const looping = !request.hit && request.loop !== false;
  // A short warm-up keeps ringing notes and room returns across bar lines.
  // Render only the chosen range and its history, even for a late bar.
  const from = Math.max(0, first - (request.hit ? 0 : 2 * rate));
  const renderer = createRenderer(performance, {
    rate, from: from / rate, cache, solo, tail: Math.max(0, end / rate - performance.seconds) + .01,
  });
  const lead = first > from && renderer.render(first - from);
  const [left, right] = renderer.render(frames);
  // Blend the tail into the pickup, never into a second copy of the attack.
  // AudioBufferSourceNode repeats exactly this integer number of samples.
  const fade = Math.min(Math.floor(frames / 2), frame(.006));
  for (const [channel, samples] of [left, right].entries()) {
    const before = looping && lead && lead[channel];
    for (let i = 0; i < fade; i++) {
      const at = frames - fade + i, w = .5 - .5 * Math.cos(Math.PI * i / (fade - 1));
      samples[at] = samples[at] * (1 - w) + (before ? before[before.length - fade + i] ?? 0 : 0) * w;
    }
  }
  return {bars, rate, left, right};
}
