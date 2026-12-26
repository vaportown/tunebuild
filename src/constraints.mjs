// SPDX-License-Identifier: MIT
// Multiword instruments must match before "drums" can claim the seat.
export const instruments = {
  'brush kit': 'brushes', 'brushed kit': 'brushes', 'brushed drums': 'brushes',
  'brush drums': 'brushes', 'brushed drum kit': 'brushes', 'drums with brushes': 'brushes',
  'felt piano': 'upright', 'tenor saxophone': 'sax', 'alto saxophone': 'altosax',
  'tenor saxophones': 'sax', 'alto saxophones': 'altosax', 'brush kits': 'brushes',
  saxophones: 'sax', saxes: 'sax',
};

const quantities = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const units = quantities.slice(1, 10).join('|');
const number = '(?:\\d+(?:\\.\\d+)?|' + quantities.join('|') + '|(?:' + tens.join('|') + ')(?:[ -](?:' + units + '))?)';
function amount(word) {
  if (/\d/.test(word)) return Number(word);
  const [first, last = 'zero'] = word.split(/[ -]/);
  return tens.includes(first) ? (tens.indexOf(first) + 2) * 10 + quantities.indexOf(last) : quantities.indexOf(first);
}
const lengthWord = new RegExp('\\b(' + number + ')[ -]?(bars?|measures?|seconds?|secs?|minutes?|mins?)\\b', 'g');
const silence = new RegExp('\\b(?:no|without) (?:drums?|percussion) (?:' + [
  'until bar (' + number + ')',
  '(?:for (?:(?:the )?first )?|(?:in )?(?:the )?first )(' + number + ') bars?',
  '(?:until|before) (?:the )?(?:first )?(chorus|drop|bridge|verse|hook|break|end|outro)',
].join('|') + ')\\b', 'g');

// Consume time windows first. Otherwise the general parser treats the word
// “bar” as a jazz club and “no drums until …” as a permanent exclusion.
export function readTiming(source) {
  const timing = {};
  function set(key, value) {
    if (timing[key] !== undefined && timing[key] !== value) {
      throw new RangeError('Choose one duration, one tempo, and one drum entrance.');
    }
    timing[key] = value;
  }
  const text = source.replace(silence, (match, at, first, section) => {
    const wait = section ?? (first ? amount(first) : amount(at) - 1);
    if (!section && (!Number.isInteger(wait) || wait < 0)) throw new RangeError('Enter a whole bar number starting at 1.');
    set('entry', wait);
    return ' ';
  }).replace(lengthWord, (match, quantity, unit) => {
    const n = amount(quantity);
    if (unit.startsWith('bar') || unit.startsWith('measure')) {
      if (!Number.isSafeInteger(n) || n < 1) throw new RangeError('Use a positive whole number of bars.');
      set('bars', n);
    } else {
      if (!(n > 0)) throw new RangeError('Use a duration longer than zero seconds.');
      set(unit.startsWith('m') ? 'minutes' : 'seconds', n);
    }
    return ' ';
  });
  if (/\b(?:no|without) (?:drums?|percussion) (?:until|before)\b/.test(text)) {
    throw new RangeError('Choose the first chorus, a named section, or a bar number for the drum entrance.');
  }
  if (timing.minutes) timing.seconds = timing.minutes * 60 + (timing.seconds ?? 0);
  for (const [, named, implied] of text.matchAll(/\b(\d+(?:\.\d+)?)\s*bpm\b|\bat (\d{2,3}(?:\.\d+)?)\b/g)) {
    const tempo = named ?? implied;
    const bpm = Number(tempo);
    if (!Number.isInteger(bpm) || bpm < 40 || bpm > 200) throw new RangeError('Choose a whole tempo from 40 to 200 bpm.');
    set('tempo', bpm);
  }
  return {text, timing};
}

const totalBars = sections => sections.reduce((sum, section) => sum + section.bars, 0);
const theme = sections => sections.find(s => s.type === 'chorus' && s.lead === 'state')
  ?? sections.find(s => s.type === 'chorus') ?? sections.reduce((a, b) => a.energy >= b.energy ? a : b);

// Keep the theme in a short cue. Add the opening and cadence as soon as
// each fits. Snap the larger forms to whole phrases before placing the tail.
function fit(sections, count) {
  const body = theme(sections);
  if (count <= 8) sections = [body];
  else if (count < sections.length * 4) sections = [...new Set([sections[0], body, sections.at(-1)])];
  const original = totalBars(sections);
  const unit = count >= sections.length * 4 ? 4 : 2;
  let end = 0, used = 0;
  for (const [i, section] of sections.entries()) {
    const remaining = sections.length - i - 1;
    end += section.bars;
    const next = Math.round(count * end / original / unit) * unit;
    const stop = remaining ? Math.min(count - remaining * unit, Math.max(used + unit, next)) : count;
    section.bars = stop - used;
    used = stop;
  }
  return sections;
}

function fitTime(p, sections, limit) {
  const {seconds, bars} = p.intent.timing;
  const [beats, unit] = p.meter ?? [4, 4];
  const period = beats * 4 / unit * 60 / p.tempo;
  const maximum = Math.floor(limit / period + 1e-9);
  if (seconds > limit || bars > maximum) {
    throw new RangeError('Keep the music within four minutes. Try 30 seconds or up to ' + maximum + ' bars at ' + p.tempo + ' bpm.');
  }
  const count = bars ?? (seconds ? Math.min(maximum, Math.round(seconds / period)) : null);
  if (count === 0) throw new RangeError('That duration is shorter than a bar. Try ' + Math.ceil(period) + ' seconds or raise the tempo.');
  if (seconds && bars && Math.abs(bars * period - seconds) > .05) {
    throw new RangeError(bars + ' bars at ' + p.tempo + ' bpm take ' + (bars * period).toFixed(1) + ' seconds. Choose bars or seconds.');
  }
  if (!count && totalBars(sections) < maximum) return sections;
  const size = count ?? maximum;
  const result = totalBars(sections) === size ? sections : fit(sections, size);
  if (p.formHint === 'loop') result.at(-1).into = 'none';
  return result;
}

// The player sums section lengths. At exactly four minutes that sum can
// round to 240.00000000000003. Moving a bar between distant phrases can
// resolve a rounding error that persists across every adjacent pair.
function fitEndpoint(p, sections, limit, entrance) {
  const [beats, unit] = p.meter ?? [4, 4];
  const quarters = beats * 4 / unit;
  const end = () => sections.reduce((sum, s) => sum + s.bars * quarters * 60 / p.tempo, 0);
  if (end() <= limit) return;
  for (const n of [1, 2, 4]) {
    for (const [i, from] of sections.entries()) {
      if (from.bars <= n) continue;
      for (const [j, to] of sections.entries()) {
        // Keep both sides of a requested drum entrance the same length.
        if (i === j || (i < entrance) !== (j < entrance)) continue;
        from.bars -= n;
        to.bars += n;
        if (end() <= limit) return;
        from.bars += n;
        to.bars -= n;
      }
    }
  }
  const tail = sections.at(-1);
  if (!p.intent.timing.bars && tail.bars > 1) {
    tail.bars--;
    if (end() <= limit) return;
  }
  throw new RangeError('The last bar crosses four minutes. Try one fewer bar or a faster tempo.');
}

function drumEntry(sections, entry) {
  if (typeof entry === 'number') {
    let waited = 0;
    for (const [i, s] of sections.entries()) {
      if (waited === entry) return i;
      if (waited + s.bars > entry) {
        const before = entry - waited;
        sections.splice(i, 0, {...s, name: 'BeforeDrums', roles: new Set(s.roles), bars: before});
        s.bars -= before;
        return i + 1;
      }
      waited += s.bars;
    }
    throw new RangeError('Drums enter after the last bar. Pick an earlier entry or add more bars.');
  }
  const role = ['drop', 'hook'].includes(entry) ? 'chorus' : entry;
  if (entry === 'end') return sections.length > 1 ? sections.length - 1 : drumEntry(sections, sections[0].bars - 1);
  const target = sections.find(s => s.name.toLowerCase() === entry) ?? sections.find(s => s.type === role);
  if (!target) throw new RangeError('This form has no ' + entry + '. Try “no drums until bar 5”.');
  target.name = entry[0].toUpperCase() + entry.slice(1);
  if (target === sections[0]) return drumEntry(sections, Math.floor(target.bars / 2));
  return sections.indexOf(target);
}

export function choosePlayers(p, instrument) {
  if (p.planned) return;
  const {intent, band} = p;
  const {entry} = intent.timing;
  if (intent.only) {
    const named = band.filter(s => s.named);
    if (!named.length) throw new RangeError('The solo instrument is also excluded. Allow ' + intent.include.join(' or ') + ' or choose another soloist.');
    band.splice(0, band.length, ...named);
  }
  if (intent.exclude.includes('drums') && intent.include.some(id => instrument(id)?.kind === 'kit')) {
    throw new RangeError('The request includes a kit and excludes drums. Remove one of those instructions.');
  }
  if (p.formHint === 'loop' && !intent.timing.bars && !intent.timing.seconds) intent.timing.bars = 8;
  if (entry !== undefined) {
    if (intent.exclude.includes('drums') || intent.only && !band.some(s => s.role === 'drums')) {
      throw new RangeError('Drums cannot enter while they are excluded. Remove the drum entrance or allow drums.');
    }
    if (entry !== 0 && band.every(s => instrument(s.inst.split('.')[0])?.kind === 'kit')) {
      throw new RangeError('Add another instrument before the drums enter or start them on bar 1.');
    }
    if (!band.some(s => s.role === 'drums')) {
      let id = 'drums';
      while (band.some(s => s.id === id)) id += '2';
      band.push({id, role: 'drums', inst: 'kit', named: true});
    }
  }
  if (p.rhythmName === 'jazz' && /\btrio\b/i.test(intent.prompt)) {
    const required = s => s.named || (entry !== undefined && s.role === 'drums');
    if (band.filter(required).length > 3) throw new RangeError('Choose up to three instruments for a trio.');
    const priority = ['bass', 'comp', 'drums', 'lead'];
    const rank = s => required(s) ? -1 : priority.includes(s.role) ? priority.indexOf(s.role) : priority.length;
    const keep = [...band].sort((a, b) => rank(a) - rank(b)).slice(0, 3);
    p.band = band.filter(s => keep.includes(s));
  }
}

export function assignPlayers(p, sections, limit) {
  if (p.planned) return sections;
  const {band, intent} = p;
  const original = totalBars(sections);
  sections = fitTime(p, sections, limit);
  let at;
  if (intent.timing.entry !== undefined) {
    at = drumEntry(sections, intent.timing.entry);
    for (const s of sections.slice(0, at)) {
      s.roles.delete('drums');
      s.roles.delete('perc');
      s.drums = 'none';
      s.into = 'none';
    }
    sections[at].drumEntry = true;
    sections[at].roles.add('drums');
    sections[at].drums = undefined;
    intent.heard.push('Drums enter at bar ' + (1 + totalBars(sections.slice(0, at))));
  }
  fitEndpoint(p, sections, limit, at);
  const size = totalBars(sections);
  if (intent.timing.bars || intent.timing.seconds || original !== size) {
    const [beats, unit] = p.meter ?? [4, 4];
    const seconds = size * beats * 4 / unit * 60 / p.tempo;
    intent.heard.push(size + (size === 1 ? ' bar' : ' bars') + ' · ' + seconds.toFixed(1) + ' seconds');
  }
  // The general writer calls only the first chair of a section. Promote a
  // requested player from an ensemble's numbered chairs for the theme.
  for (const player of band.filter(s => s.named)) {
    if (/^counter\d$/.test(player.role)) {
      const first = band.find(s => s.role === 'counter' && !s.named);
      if (first) first.role = player.role;
      player.role = 'counter';
    }
    if (!sections.some(s => s.roles.has(player.role) && (player.role !== 'lead' || s.lead))) {
      const body = theme(sections);
      body.roles.add(player.role);
      if (player.role === 'lead') body.lead ??= 'state';
    }
  }
  // A period form can ask for only a lead, bass, and arpeggio. A solo
  // pianist sits in the chord seat and would rest through the entire piece.
  const only = band.length === 1 && intent.only;
  for (const section of sections) {
    if (only) {
      section.devices = [];
      section.roles.add(band[0].role);
      if (band[0].role === 'lead') section.lead ??= 'fragment';
      if (band[0].role === 'drums') section.drums = undefined;
    }
    // Builds and pickups can add a hidden kit even in a drumless score.
    if ((intent.exclude.includes('drums') || intent.only) && section.into !== 'fade') section.into = 'none';
  }
  return sections;
}

// A humanized attack may lead its beat by up to 11 ms at maximum
// looseness. Keep the entrance on the allowed side of the bar line.
export function keepEntry(p, band, fields) {
  for (const {id, role, inst} of band) {
    if (!/^(drums|perc)\d?$/.test(role) || !fields.has(id) || fields.get(id) === '.') continue;
    const human = Number(/\.human(\d+)/.exec(inst)?.[1] ?? p.human ?? 12);
    const delay = Math.ceil(11 * human / 100);
    if (Number(/\.lag(-?\d+)/.exec(inst)?.[1] ?? 0) < delay) fields.set(id + '.lag', String(delay));
  }
}
