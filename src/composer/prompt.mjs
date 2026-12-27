// Copyright (c) 2026 XTE Industries LLC
// SPDX-License-Identifier: MIT
// Adapted from Vapor Music 2.17.0. See src/composer/index.mjs.

import {addWords, instruments, readTiming, requestedMeter} from '../recipes.mjs';
import {styleNames, styles} from './catalog.mjs';
import {instrument} from '#engine/track/catalog.mjs';
import {contours, openings} from './plan-schema.mjs';
import {axes, lexicon as stockWords, instrumentWords as stockInstruments} from '#engine/compose/prompt.mjs';

const lexicon = addWords({...stockWords});
const instrumentWords = Object.freeze({...stockInstruments, ...instruments});
const own = (table, key) => Object.hasOwn(table, key);

// Roles that a listener can ask to leave out: "no drums", "without bass", "piano only".
const roleWords = Object.freeze({drums: 'drums', drum: 'drums', beat: 'drums', beats: 'drums', percussion: 'drums', bass: 'bass', melody: 'lead', lead: 'lead', vocals: 'vox', vocal: 'vox', voice: 'vox', pads: 'pad', pad: 'pad', chords: 'keys', piano: 'keys', keys: 'keys', strings: 'pad'});

const numberWords = {one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10};
const negations = new Set(['no', 'without', 'minus', 'not', "don't", 'dont', 'never', 'zero', 'less']);
const keyPattern = /\b(?:in\s+)?([a-g])\s*(#|sharp|s|b|flat)?\s*(major|minor|maj|min|m|dorian|lydian|mixolydian|phrygian)?\b(?=\s*(?:major|minor|key|$|,|\.|dorian|lydian|mixolydian|phrygian))/i;

const intensity = {very: 1.5, really: 1.4, super: 1.5, extremely: 1.7, so: 1.3, slightly: .5, little: .5, bit: .5, somewhat: .6, kinda: .6, more: 1.2, quite: 1.2};

/** Turn words into the intent the composer acts on. Pure and instant. */
export function interpret(prompt = '') {
  const source = String(prompt).replaceAll('ı', 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[‘’ʿʼ']/g, "'").replace(/[^a-z0-9#&'\s.,/+-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const {text, timing} = readTiming(source);
  const styleWeight = Object.fromEntries(styleNames.map(name => [name, 0]));
  const mood = Object.fromEntries(axes.map(axis => [axis, 0]));
  const heard = [], include = [], exclude = new Set(), title = [];
  let tempo = null, tempoLean = 0, mode = null, meter = null, swing = null, half = false, length = 1, form = null, key = null, only = false, feel = null;
  const expression = {};
  let tonicOnly = false;
  if (!text) return finish();

  // Exact numbers first: "92 bpm", "at 140".
  const bpm = /(\d{2,3})\s*(?:bpm|beats)/.exec(text) ?? /\bat\s+(\d{2,3})\b/.exec(text);
  if (bpm) { tempo = Math.max(40, Math.min(200, Number(bpm[1]))); heard.push(bpm[0].trim() + ' → ' + tempo + ' bpm'); }
  const minutes = /\b(\d{1,3}(?:\.\d{1,2})?|one|two|three|four|five|six) ?(?:min|minute)/.exec(text);
  const n = minutes ? (Number.isFinite(Number(minutes[1])) ? Number(minutes[1]) : numberWords[minutes[1]]) : NaN;
  if (Number.isFinite(n) && n > 0) { length = Math.max(.4, Math.min(2.4, n / 3)); heard.push(minutes[0] + ' → about ' + n + ' minutes'); }
  if (/\b3\/4\b|\bthree four\b/.test(text)) meter = [3, 4];
  if (/\b6\/8\b/.test(text)) meter = [6, 8];
  // Keep a final "in A", but skip the article in "in a quiet room".
  const named = keyPattern.exec(text.replace(/\bin a\b(?!\s*(?:major|minor|dorian|lydian|mixolydian|phrygian|flat|sharp|b\b|#|$|[,.]))/g, '    '));
  if (named && /\bin\s|major|minor|key|dorian|lydian|mixolydian|phrygian/.test(named[0] + text.slice(named.index + named[0].length, named.index + named[0].length + 9))) {
    const letter = named[1].toUpperCase(), acc = named[2] ? (/^(#|sharp|s)$/.test(named[2]) ? 's' : 'b') : '';
    const tail = (named[3] || /^\s*(major|minor|dorian|lydian|mixolydian|phrygian)/.exec(text.slice(named.index + named[0].length))?.[1] || '').toLowerCase();
    const scale = /^(minor|min|m)$/.test(tail) ? 'min' : tail.startsWith('dor') ? 'dor' : tail.startsWith('lyd') ? 'lyd' : tail.startsWith('mix') ? 'mix' : tail.startsWith('phr') ? 'phr' : 'maj';
    tonicOnly = !tail;
    key = letter + acc + (scale === 'maj' ? '' : scale === 'min' ? 'm' : '.' + scale);
    heard.push('key ' + key);
  }

  // Words and two-word phrases. A negation applies to the next few words; an intensifier to the next one.
  const tokens = text.replace(/\blo fi\b/g, 'lo-fi').split(/[\s,./+]+/).filter(Boolean);
  let negate = 0, boost = 1;
  for (let i = 0; i < tokens.length; i++) {
    const one = tokens[i], two = i + 1 < tokens.length ? one + ' ' + tokens[i + 1] : null, three = i + 2 < tokens.length ? two + ' ' + tokens[i + 2] : null;
    if (negations.has(one)) { negate = 3; continue; }
    if (own(intensity, one)) { boost = intensity[one]; continue; }
    if (one === 'only' || one === 'solo') continue;
    if (one === 'instrumental' && !negate) {
      exclude.add('vox'); heard.push('instrumental'); boost = 1; continue;
    }
    let phrase = null, entry = null;
    for (const candidate of [three, two, one]) {
      if (!candidate) continue;
      if (own(lexicon, candidate) || own(instrumentWords, candidate) || (negate && own(roleWords, candidate))) { phrase = candidate; break; }
    }
    if (!phrase) { negate = Math.max(0, negate - 1); continue; }
    const before = tokens[i - 1];
    i += phrase.split(' ').length - 1;
    if (negate) {
      const role = roleWords[phrase] ?? (instrumentWords[phrase] ? 'inst:' + instrumentWords[phrase] : null);
      if (role) { exclude.add(role); heard.push('no ' + phrase); }
      else if ((entry = lexicon[phrase])) { for (const [axis, v] of Object.entries(entry.m)) mood[axis] -= v * .7; heard.push('not ' + phrase); }
      negate = 0; boost = 1; continue;
    }
    if (instrumentWords[phrase] && !(lexicon[phrase] && !instrument(instrumentWords[phrase]))) {
      const id = instrumentWords[phrase];
      if (!include.includes(id)) { include.push(id); heard.push(phrase + ' → ' + (instrument(id)?.name ?? id)); }
      // Check the neighbours of the complete instrument name, as in "solo sine lead".
      if (before === 'solo' || before === 'only' || tokens[i + 1] === 'only') {
        only = true;
        if (include.length === 1) exclude.add('others');
      }
      if (!lexicon[phrase]) { boost = 1; continue; }
    }
    entry = text === 'romantic' ? lexicon['romantic era'] : lexicon[phrase];
    if (!entry) continue;
    const parts = [];
    for (const [name, v] of Object.entries(entry.s)) styleWeight[name] += v * boost;
    for (const [axis, v] of Object.entries(entry.m)) mood[axis] += v * boost;
    if (entry.i) for (const id of entry.i) if (!include.includes(id) && instrument(id)) include.push(id);
    if (entry.t !== undefined) tempoLean += entry.t * boost;
    if (entry.k) mode = entry.k;
    if (entry.meter) meter = entry.meter;
    if (entry.feel) feel = entry.feel;
    if (entry.opening) expression.opening = entry.opening;
    if (entry.contour) expression.contour = entry.contour;
    if (entry.contrast !== undefined) expression.contrast = entry.contrast;
    if (entry.swing !== undefined) swing = entry.swing;
    if (entry.half) half = true;
    if (entry.length) length *= entry.length;
    if (entry.f) form = entry.f;
    if (entry.title) title.push(...entry.title);
    const top = Object.entries(entry.s).sort((a, b) => b[1] - a[1])[0];
    if (top) parts.push(top[0]);
    const moods = Object.entries(entry.m).filter(([, v]) => Math.abs(v) >= .4).map(([axis, v]) => (v > 0 ? '+' : '−') + axis);
    parts.push(...moods.slice(0, 2));
    heard.push(phrase + (parts.length ? ' → ' + parts.join(' ') : ''));
    boost = 1;
  }
  return finish();

  function finish() {
    for (const axis of axes) mood[axis] = Math.max(-1, Math.min(1, mood[axis]));
    const total = Object.values(styleWeight).reduce((a, b) => a + b, 0);
    let blend = total > 0 ? Object.entries(styleWeight).filter(([, v]) => v > 0).map(([style, v]) => ({style, weight: v / total})).sort((a, b) => b.weight - a.weight) : [];
    if (!blend.length && (include.length || tempo || axes.some(axis => mood[axis]))) blend = affinity(mood, include, tempo);
    if (tonicOnly && blend.length === 1) {
      const modes = styles[blend[0].style].modes;
      const scale = mode ?? (modes.length === 1 ? modes[0] : null);
      if (scale && scale !== 'maj') {
        const label = heard.indexOf('key ' + key);
        key += scale === 'min' ? 'm' : '.' + scale;
        heard[label] = 'key ' + key;
      }
    }
    return {prompt: String(prompt), timing, blend, mood, tempo, tempoLean: Math.max(-1, Math.min(1, tempoLean)), key, mode, meter: requestedMeter(text) ?? meter, swing, half, length: Math.max(.35, Math.min(2.4, length)),
      form, include, exclude: [...exclude], title, heard, only, feel, ...expression};
  }
}

// Where each style sits on the mood axes, for prompts that describe a feeling but name no genre:
// energy, valence, tension, space, density, complexity, warmth.
const profiles = {
  club: [.6, .4, 0, .1, .4, 0, .1], ambient: [-.9, .2, -.3, .9, -.7, .1, .3], citypop: [.3, .6, -.2, 0, .3, .6, .6],
  lofi: [-.5, -.35, -.3, 0, -.2, .4, .8], synthwave: [.4, .1, .2, .4, .3, 0, .1], techno: [.8, -.3, .5, .2, .3, -.3, -.5],
  dnb: [.9, 0, .4, .3, .7, .2, -.2], trap: [.5, -.4, .6, .1, .2, -.2, -.3], jazz: [.1, .2, .1, -.2, .3, .9, .7],
  hyperpop: [.85, .2, .2, .1, .7, .45, -.45], industrial: [.9, -.5, .65, -.2, .45, .15, -.6],
  bossa: [-.2, .4, -.3, -.2, .1, .7, .8], shoegaze: [.2, -.3, .2, .8, .6, 0, .2], folk: [-.3, .2, -.3, -.3, -.2, -.2, .8],
  chamber: [-.3, -.4, .2, .3, 0, .7, .5], baroque: [0, -.1, .2, .2, .3, .8, .3], classical: [.1, .5, -.3, .1, 0, .3, .4], romantic: [-.2, -.4, .3, .4, -.1, .5, .7],
  impressionist: [-.6, .2, 0, .7, -.4, .6, .4], renaissance: [-.5, 0, -.4, .7, -.2, .3, .5], process: [.2, .1, .1, .3, .3, .3, 0], minimal: [0, 0, 0, .2, -.1, .3, -.1], dub: [-.1, .1, -.1, .7, -.3, -.2, .3],
  disco: [.7, .8, -.1, 0, .6, .2, .5], cinematic: [.3, -.2, .7, .8, .4, .4, .2], chiptune: [.6, .6, .1, -.6, .5, .1, -.3],
  gamelan: [-.1, .1, 0, .4, .2, .5, .2], latin: [.6, .6, 0, -.2, .6, .5, .6], afro: [.5, .15, 0, 0, .6, .4, .5],
  highlife: [.45, .6, .1, 0, .5, .5, .5], amapiano: [.1, .1, .2, .25, .3, .6, .5], funk: [.6, .5, .1, -.4, .6, .5, .5],
  rock: [.6, 0, .3, .2, .5, 0, .3], hiphop: [.1, -.3, .2, -.2, .1, .3, .6], reggae: [-.1, .5, -.3, .3, -.1, 0, .6], celtic: [.2, .3, -.2, 0, .2, 0, .8]
};

/** Styles that suit a mood, an instrument list and a tempo, for prompts with no genre words. */
function affinity(mood, include, tempo) {
  const scored = Object.entries(profiles).filter(([name]) => styles[name]).map(([name, profile]) => {
    let score = profile.reduce((a, v, i) => a + v * mood[axes[i]], 0);
    const seats = styles[name].seats.flatMap(seat => [seat.inst].flat().map(inst => inst.split('.')[0]));
    for (const id of include) if (seats.includes(id)) score += .5;
    if (tempo) { const [lo, hi] = styles[name].tempo; score += tempo >= lo - 6 && tempo <= hi + 6 ? .5 : -.5; }
    return [name, score];
  }).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const floor = scored.at(-1)[1] - .15;
  const total = scored.reduce((a, [, v]) => a + v - floor, 0);
  return scored.map(([style, v]) => ({style, weight: (v - floor) / total}));
}

/** Fold a language model's answer (or any partial intent) over the vocabulary's own reading. */
export function mergeIntent(base, extra) {
  if (!extra || typeof extra !== 'object') return base;
  const out = {...base, mood: {...base.mood}, heard: [...base.heard]};
  if (Array.isArray(extra.blend)) {
    const known = extra.blend.filter(item => styleNames.includes(item?.style) && item.weight > 0);
    const sum = known.reduce((a, item) => a + item.weight, 0);
    if (sum > 0) out.blend = known.map(item => ({style: item.style, weight: item.weight / sum})).sort((a, b) => b.weight - a.weight);
  }
  if (extra.mood) for (const axis of axes) if (Number.isFinite(extra.mood[axis])) out.mood[axis] = Math.max(-1, Math.min(1, (out.mood[axis] + 2 * extra.mood[axis]) / 3));
  for (const field of ['swing', 'half', 'only', 'form', 'mode', 'meter', 'feel']) if (extra[field] !== undefined && base[field] == null) out[field] = extra[field];
  if (Number.isFinite(extra.length)) out.length = Math.max(.35, Math.min(2.4, extra.length));
  if (!base.opening && openings.includes(extra.opening)) out.opening = extra.opening;
  if (!base.contour && contours.includes(extra.contour)) out.contour = extra.contour;
  if (base.contrast == null && Number.isFinite(extra.contrast)) out.contrast = Math.max(0, Math.min(1, extra.contrast));
  if (Number.isFinite(extra.tempo) && !base.tempo) out.tempo = Math.max(40, Math.min(200, Math.round(extra.tempo)));
  if (typeof extra.key === 'string' && !base.key && /^[A-G][bs]?(m|\.(dor|lyd|mix|phr))?$/.test(extra.key)) out.key = extra.key;
  if (Array.isArray(extra.include)) for (const word of extra.include) {
    if (typeof word !== 'string') continue;
    const id = own(instrumentWords, word.toLowerCase()) ? instrumentWords[word.toLowerCase()] : word;
    if (typeof id === 'string' && instrument(id) && !out.include.includes(id)) { out.include = [...out.include, id]; out.heard.push('model: ' + word); }
  }
  if (Array.isArray(extra.exclude)) out.exclude = [...new Set([...out.exclude, ...extra.exclude.filter(role => typeof role === 'string')])];
  if (Array.isArray(extra.title)) out.title = [...extra.title.filter(word => typeof word === 'string' && /^[A-Za-z]{2,12}$/.test(word)), ...out.title].slice(0, 3);
  if (typeof extra.about === 'string') out.heard.push('model: ' + extra.about.slice(0, 120));
  return out;
}
