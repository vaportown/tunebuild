// SPDX-License-Identifier: MIT
// A song sheet is the shortest thing worth asking a language model for. It
// names the band and the form in about 150 tokens. The composer writes every
// note from it, and a different seed writes a different take for free.
//
//   Harbor Lights
//   lofi.7+jazz.3 82 Dm warm7 calm3
//   d:brushes b:ubass c:epiano l:sax
//   intro 4 3 cd
//   verse 8 5 cdb
//   chorus 8 8 cdbl ~state
//   outro 4 2 c >fade

import {composeFromPlan, normalizePlan, planSchema, styles} from './composer/index.mjs';
import {instruments, parseTrack, perform} from 'vapor-music/track';
import {defaultMeter} from './recipes.mjs';

export {compose, composeFromPlan, generate, interpret, styleNames, styles, planSchema} from './composer/index.mjs';

const p = planSchema.properties, s = p.sections.items.properties;
const words = {
  style: new Set(p.styles.items.properties.style.enum), mode: new Set(p.mode.enum), meter: new Set(p.meter.enum),
  texture: new Set(p.texture.enum), opening: new Set(p.opening.enum), contour: new Set(p.motif.properties.contour.enum),
  rhythm: new Set(p.motif.properties.rhythm.enum), range: new Set(p.motif.properties.range.enum),
  role: new Set(s.role.enum), harmony: new Set(s.harmony.enum), lead: new Set(s.lead.enum),
  device: new Set(s.devices.items.enum), drums: new Set(s.drums.enum), into: new Set(s.into.enum)
};
const instrumentIds = new Set(instruments.map(entry => entry.id));

/** One letter per player, so a section can list who plays as a short word. */
export const seats = Object.freeze({d: 'drums', x: 'perc', b: 'bass', c: 'comp', p: 'pad', a: 'arp', l: 'lead', n: 'counter', t: 'texture'});
const letters = Object.fromEntries(Object.entries(seats).map(([letter, role]) => [role, letter]));

// Each mood axis has a word for either end. `warm7` means warmth .7.
const moods = {
  energetic: ['energy', 1], calm: ['energy', -1], bright: ['valence', 1], dark: ['valence', -1], wide: ['space', 1], close: ['space', -1],
  busy: ['density', 1], sparse: ['density', -1], rich: ['complexity', 1], simple: ['complexity', -1], warm: ['warmth', 1], cold: ['warmth', -1],
  tense: ['tension', 1], easy: ['tension', -1]
};
const moodWord = (axis, sign) => Object.keys(moods).find(word => moods[word][0] === axis && moods[word][1] === sign);

const modeText = {major: '', minor: 'm', dorian: '.dor', phrygian: '.phr', lydian: '.lyd', mixolydian: '.mix',
  'harmonic-minor': '.hm', pentatonic: '.pent', blues: '.blues', pelog: '.pelog', hirajoshi: '.hira'};
const modeFor = Object.fromEntries(Object.entries(modeText).map(([mode, text]) => [text, mode]));
const keyPattern = /^([A-G][#b]?)(m|\.[a-z]+)?$/;
const tenths = text => Number(text) / 10;
const digit = value => String(Math.max(0, Math.min(9, Math.round(value * 10))));

export const sheetLimit = 4096;
/** Every word a sheet accepts, for docs, editors, and prompts. */
export const vocabulary = {words, moods, modes: modeFor, instruments};

/**
 * Read a sheet. A word it does not know is reported and skipped, so a sheet
 * with a mistake still makes music. Returns {plan, problems}.
 */
export function parseSheet(text) {
  return readSheet(text);
}

function readSheet(text, requests) {
  if (typeof text !== 'string') throw TypeError('Pass the sheet as text.');
  if (text.length > sheetLimit) throw RangeError(`Keep a sheet within ${sheetLimit} characters.`);
  const lines = [], sourceLines = [];
  for (const [index, row] of text.split(/\r?\n/).entries()) {
    const line = row.trim();
    if (!line || line.startsWith('//')) continue;
    lines.push(line);
    sourceLines.push(index + 1);
  }
  const problems = [];
  const plan = {title: lines[0] ?? '', styles: [], mood: {}, band: [], motif: {}, sections: []};
  const skip = (line, word) => problems.push({line, word, message: `Line ${line} has “${word}”, which a sheet does not use there.`});

  for (const word of (lines[1] ?? '').split(/\s+/).filter(Boolean)) {
    const key = keyPattern.exec(word), mood = /^([a-z]+)([1-9])$/.exec(word);
    if (/^\d{2,3}$/.test(word)) plan.tempo = Number(word);
    else if (key && (key[2] ?? '') in modeFor && p.tonic.enum.includes(key[1])) { plan.tonic = key[1]; plan.mode = modeFor[key[2] ?? '']; }
    else if (words.meter.has(word)) plan.meter = word;
    else if (word === 'swing' || word === 'straight') plan.swing = word === 'swing';
    else if (mood && Object.hasOwn(moods, mood[1])) { const [axis, sign] = moods[mood[1]]; plan.mood[axis] = sign * tenths(mood[2]); }
    else if (words.opening.has(word)) plan.opening = word;
    else if (words.contour.has(word)) plan.motif.contour = word;
    else if (words.rhythm.has(word)) plan.motif.rhythm = word;
    else if (words.range.has(word)) plan.motif.range = word;
    else if (word.split('+').every(item => words.style.has(item.replace(/\.[1-9]$/, '')))) {
      for (const item of word.split('+')) {
        const [, style, weight] = /^(.*?)(?:\.([1-9]))?$/.exec(item);
        plan.styles.push({style, weight: weight ? tenths(weight) : 1});
      }
    } else if (words.texture.has(word)) plan.texture = word;
    else skip(sourceLines[1], word);
  }
  for (const word of (lines[2] ?? '').split(/\s+/).filter(word => word && word !== '-')) {
    const [letter, id] = word.split(':');
    if (Object.hasOwn(seats, letter) && instrumentIds.has(id)) plan.band.push({role: seats[letter], instrument: id});
    else skip(sourceLines[2], word);
  }
  for (let i = 3; i < lines.length; i++) {
    const [role, ...rest] = lines[i].split(/\s+/);
    if (!words.role.has(role)) { skip(sourceLines[i], role); continue; }
    const section = {role, bars: 8, energy: .5, play: [], devices: []};
    let numbers = 0, count;
    for (const word of rest) {
      const mark = word[0], body = word.slice(1);
      if (/^\d+$/.test(word) && numbers < 2) {
        if (numbers++) section.energy = Number(word) >= 9 ? 1 : tenths(word);
        else {
          count = word;
          section.bars = Number(word);
        }
      }
      else if (mark === '~' && words.lead.has(body)) section.lead = body;
      else if (mark === '>' && words.into.has(body)) section.into = body;
      else if (mark === '+' && words.device.has(body)) section.devices.push(body);
      else if (mark === '/' && words.drums.has(body)) section.drums = body;
      else if (words.harmony.has(word)) section.harmony = word;
      // Models sometimes split the seats, as in “dx bcapln”, so a second group adds to the first.
      else if ([...word].every(letter => Object.hasOwn(seats, letter))) section.play = [...new Set([...section.play, ...[...word].map(letter => seats[letter])])];
      else skip(sourceLines[i], word);
    }
    if (requests) {
      // A complete row starts with the role and count, followed by the section details.
      const requested = count === undefined ? null : Number.isSafeInteger(section.bars) ? section.bars : count;
      const syntax = count === undefined ? null : count !== rest[0] ? 'misplaced-bars'
        : rest.length === 1 ? 'incomplete-section' : null;
      requests.push({line: sourceLines[i], requested, syntax});
    }
    plan.sections.push(section);
  }
  if (!plan.title) problems.push({line: 1, word: '', message: 'Put the title on the first line.'});
  if (!plan.styles.length) problems.push({line: sourceLines[1] ?? 2, word: '', message: 'Name a style on the second line.'});
  if (!plan.sections.length) problems.push({line: 4, word: '', message: 'Add a section, such as “verse 8 5 db”.'});
  return {plan: normalizePlan(plan), problems};
}

/** Write a plan as a sheet. `parseSheet(formatSheet(plan)).plan` gives the plan back, to one decimal. */
export function formatSheet(input) {
  const plan = normalizePlan(input);
  const head = [plan.styles.length === 1 ? plan.styles[0].style
    : plan.styles.map(item => item.style + '.' + Math.max(1, Number(digit(item.weight)))).join('+')];
  if (plan.tempo) head.push(plan.tempo);
  if (plan.tonic) head.push(plan.tonic + (modeText[plan.mode ?? 'major'] ?? ''));
  if (plan.meter !== defaultMeter(styles, plan.styles)) head.push(plan.meter);
  if (plan.swing !== null) head.push(plan.swing ? 'swing' : 'straight');
  for (const [axis, value] of Object.entries(plan.mood)) {
    const size = digit(Math.abs(value));
    if (size !== '0') head.push(moodWord(axis, Math.sign(value)) + size);
  }
  head.push(...[plan.texture, plan.opening, plan.motif?.contour, plan.motif?.rhythm, plan.motif?.range].filter(Boolean));
  const known = plan.band.filter(seat => letters[seat.role]);
  const sections = plan.sections.map(section => [
    section.role, section.bars, digit(section.energy),
    section.play.map(role => letters[role] ?? '').join(''), section.harmony, section.lead && '~' + section.lead,
    ...section.devices.map(name => '+' + name), section.drums && '/' + section.drums, section.into && '>' + section.into
  ].filter(item => item !== null && item !== undefined && item !== '').join(' '));
  return [plan.title || 'Untitled', head.join(' '), known.map(seat => letters[seat.role] + ':' + seat.instrument).join(' ') || '-', ...sections].join('\n');
}

/** Write the notes. The same sheet and seed always give the same score. */
export function compileSheet(text, {seed = 1} = {}) {
  return compile(text, seed);
}

function compile(text, seed, requests) {
  const {plan, problems} = readSheet(text, requests);
  if (!plan.sections.length) throw Error('Add a section, such as “verse 8 5 db”.');
  return {score: composeFromPlan(plan, {seed}).text, plan, problems};
}

const performedSections = ({score}) => perform(parseTrack(score)).sections;

/** A host that already checks playback can supply its measured sections in one pass. */
export function compileSheetDetailed(text, {seed = 1, measure = performedSections} = {}) {
  const requests = [];
  const result = compile(text, seed, requests);
  const sections = measure(result);
  const changes = [];
  // Sheet compilation keeps valid rows in order. The plan limit drops trailing rows.
  for (const [i, {line, requested, syntax}] of requests.entries()) {
    const applied = sections[i]?.bars ?? null;
    if (syntax) changes.push({line, field: 'syntax', reason: syntax});
    if (applied === null) changes.push({line, field: 'section', requested, applied});
    else if (requested !== applied) changes.push({line, field: 'bars', requested, applied});
  }
  for (const section of sections.slice(requests.length))
    changes.push({line: null, field: 'section', requested: null, applied: section.bars});
  return {...result, changes};
}
