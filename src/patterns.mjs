// SPDX-License-Identifier: MIT
import {expandIdiom, formatTrack, instrument, lane, parseTrack, readClip, resolveScene} from 'vapor-music/track';
import {partLayer} from './edit-plan.mjs';
import {performanceFor} from 'vapor-music/check';
import {validateLinks} from './attacks.mjs';

const maxFile = 524288;
function requireThat(ok, message) {
  if (!ok) throw new RangeError(message);
}
const integer = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Put a hit at step zero. Positive rotation moves every hit to the right.
export function euclidean(hits, steps, rotate = 0) {
  requireThat(integer(steps,1,64) && integer(hits,1,steps), 'Choose 1 to 64 steps and at least one hit, up to the step count.');
  requireThat(Number.isSafeInteger(rotate), 'Rotate by a whole number of steps.');
  return Array.from({length: steps}, (_, i) => ((i + steps - rotate % steps) * hits) % steps < hits);
}

// A reusable preset never carries the original song, part, bar range, or pins.
export function patternPreset(rule) {
  const {hits, steps, rotate = 0, clock = 'eighths', mode = 'hits', every = 1} = rule ?? {};
  euclidean(hits, steps, rotate);
  requireThat(clock === 'eighths' || clock === 'bar', 'Choose steady eighths or fit one bar.');
  requireThat(['hits', 'accent', 'gate'].includes(mode), 'Choose hits, accents, or a gate.');
  requireThat(integer(every,1,128), 'Choose a cycle interval from 1 to 128.');
  return {hits, steps, rotate: ((rotate % steps) + steps) % steps, clock, mode, every};
}

function normalize(rule) {
  const {id, part, from, to, overrides = []} = rule ?? {};
  requireThat(typeof id === 'string' && id.length > 0 && id.length <= 128, 'Give the pattern an ID.');
  requireThat(typeof part === 'string' && /^[a-z][a-zA-Z0-9]*$/.test(part), 'Choose a part.');
  requireThat(integer(from,1,4800) && integer(to,from,4800), 'Choose a range of whole bars from the song.');
  const preset = patternPreset(rule);
  const sub = rule.lane == null || rule.lane === '' ? undefined : lane(rule.lane);
  if (rule.lane != null && rule.lane !== '') requireThat(typeof rule.lane === 'string' && sub, 'Choose a drum voice.');
  requireThat(Array.isArray(overrides) && overrides.length <= 2048, 'Keep up to 2,048 overrides per pattern.');
  const pins = Array.from(overrides, override => {
    const {bar, at, value, velocity, offset, stroke} = override ?? {};
    requireThat(integer(bar,from,to) && Number.isFinite(at) && at >= 0 && at < 1, 'A pinned step falls outside the selected bars.');
    requireThat(value === 'hit' || value === 'rest', 'Pin a hit or a rest.');
    const pin = {bar, at, value};
    if (velocity !== undefined || offset !== undefined || stroke !== undefined) {
      requireThat(preset.mode === 'hits' && value === 'hit', 'Apply timing and velocity to a pinned drum hit.');
      if (stroke !== undefined) {
        requireThat(typeof stroke === 'string' && /^[xXortf1-9]$/.test(stroke), 'Choose a drum stroke.');
        requireThat(velocity === undefined || 'xrtf'.includes(stroke), 'Choose a relative stroke or an exact velocity.');
        pin.stroke = stroke;
      }
      if (velocity !== undefined) {
        requireThat(integer(velocity,1,127), 'Choose a velocity from 1 to 127.');
        pin.velocity = velocity;
      }
      if (offset !== undefined) {
        requireThat(integer(offset,-99,99), 'Shift by up to 99 milliseconds.');
        pin.offset = offset;
      }
    }
    return pin;
  });
  return {id, part, ...(sub && {lane: sub}), from, to, ...preset,
    overrides: pins.sort((a,b) => a.bar - b.bar || a.at - b.at)};
}

// The phase belongs to the song. It never depends on what played before a seek.
function* rows(rule, p) {
  const pattern = euclidean(rule.hits, rule.steps, rule.rotate);
  let phase = 0, pin = 0, s = 0;
  for (let bar = rule.from; bar <= rule.to; bar++) {
    while (p && p.sections[s] && bar > p.sections[s].startBar + p.sections[s].bars) s++;
    const section = p?.sections[s];
    requireThat(!p || section, 'Choose bars inside the song.');
    const width = rule.clock === 'bar' ? rule.steps : (section?.beatsPerBar ?? 4) * 2;
    requireThat(Number.isInteger(width), 'This meter ends between eighth notes. Choose Fit one bar.');
    requireThat(phase + width <= 65536, 'Choose a shorter pattern.');
    const slots = Array.from({length:width}, (_, i) => {
      const cycle = 1 + Math.floor(phase / rule.steps);
      const enabled = cycle % rule.every === 0;
      const on = pattern[phase++ % rule.steps] && enabled;
      return {bar, step: i + 1, at: i / width, on, cycle, enabled, override:null};
    });
    while (rule.overrides[pin]?.bar === bar) {
      const {at, value, velocity, offset, stroke} = rule.overrides[pin++];
      const slot = slots[Math.round(at * width)];
      requireThat(slot && Math.abs(slot.at - at) < 1e-9, 'A pin in bar ' + bar + ' falls between these steps. Move or clear it first.');
      requireThat(!slot.override, 'Pin each step once.');
      Object.assign(slot, {override:value, on:value === 'hit', enabled:true});
      if (velocity !== undefined) slot.velocity = velocity;
      if (offset !== undefined) slot.offset = offset;
      if (stroke !== undefined) slot.stroke = stroke;
    }
    yield {section, slots, bar, mode:rule.mode, rule};
  }
}

export function patternGrid(rule, score) {
  const p = score === undefined ? null : performanceFor(score);
  return [...rows(normalize(rule), p)].flatMap(row => row.slots);
}

function player(p, rule, keep = []) {
  const part = p.parts.find(v => v.id === rule.part && !v.hidden && v.kind !== 'field');
  requireThat(part, 'Choose an instrument that plays in this song.');
  const kit = part.kind === 'kit';
  requireThat(kit === Boolean(rule.lane), kit ? 'Choose a drum voice.' : 'Choose a pitched part without a drum voice.');
  requireThat(kit || rule.mode !== 'hits', 'Use accents or a gate on a pitched part.');
  const layer = partLayer(part);
  requireThat(!keep.includes(layer), 'Unlock ' + layer + ' before changing this pattern.');
  return part;
}

function groupKey(section, part, sub) {
  return [section, part, sub].join('.');
}

// Disjoint ranges of the same lane share a clip in the emitted score.
function columns(p, rules) {
  const groups = new Map();
  let size = 0;
  for (const rule of rules) {
    const part = player(p, rule);
    for (const row of rows(rule, p)) {
      const {section, slots, bar} = row;
      size += slots.length;
      requireThat(size <= 65536, 'Choose fewer pattern steps across the song.');
      const key = groupKey(section.index, part.index, rule.lane);
      if (!groups.has(key)) groups.set(key, {section, part, sub:rule.lane, bars:new Map()});
      const group = groups.get(key);
      requireThat(!group.bars.has(bar), 'Two patterns overlap on the same voice in bar ' + bar + '.');
      group.bars.set(bar, row);
    }
  }
  return groups;
}

function material(p, section, part, sub) {
  const fields = resolveScene(p.track, section.name);
  let text = fields.get(part.id)?.value ?? '';
  if (text.startsWith('~')) text = expandIdiom(text.slice(1), sub ? 'kit' : instrument(part.inst).frame ?? 'V');
  if (sub) {
    text = typeof text === 'string' ? (sub === 'k' ? text : '') : text[sub];
    for (const f of fields.values()) {
      if (f.target === part.id && f.sub && lane(f.sub) === sub) text = f.value;
    }
  }
  text ||= '.';
  const frame = !sub && /^[KRV]/.test(text) ? text[0] : '';
  const bars = [];
  for (const token of text.slice(frame.length).split(',')) {
    const run = /^(.*)\*([1-9]\d?)$/.exec(token);
    if (run) bars.push(...Array(+run[2]).fill(run[1]));
    else bars.push(token);
    if (bars.length >= section.bars) break;
  }
  return {frame, bars:Array.from({length:section.bars}, (_, i) => bars[i % bars.length])};
}

function accent(step, drum) {
  const raised = (value, fallback) => 'v' + Math.min(127, value == null ? fallback : value + 24).toString().padStart(3, '0');
  if (drum) {
    const strength = raised(step.velocity, Math.min(127, Math.round(127 * step.level) + 24));
    const end = step.roll || step.flam ? step.written.at(-1) : 'x';
    return strength + step.written.slice(0,-1).replace(/v\d{3}/, '') + end;
  }
  return step.notes.map(note => raised(note.velocity, 120) +
    note.written.replace(/v\d{3}|[ag]/g, '').replace(/[Xo]$/, 'x')).join('+');
}

function hit({on, velocity, offset, stroke = 'x'}) {
  if (!on) return '.';
  const touch = velocity ? 'v' + String(velocity).padStart(3, '0') : '';
  const nudge = offset ? (offset > 0 ? 'l' : 'e') + String(Math.abs(offset)).padStart(2, '0') : '';
  return touch + nudge + stroke;
}

// Accent and gate operate on the written attacks within each slot. Keep the
// original group sizes, pitch frame, chord fingers, holds, and timing marks.
function rewrite(bar, drum, {slots, mode}) {
  if (mode === 'hits') return slots.map(hit).join('');
  const groups = bar.split('_');
  return groups.map((group, g) => {
    if (!group) return group;
    const steps = readClip(group, drum ? 'drum' : 'pitched', undefined, true).bars[0];
    return steps.map((step, i) => {
      if (step.rest) return drum ? step.written : '.';
      if (step.hold) return '-';
      const slot = slots[Math.floor((g * steps.length + i) * slots.length / (groups.length * steps.length))];
      if (mode === 'accent' && slot.on) return accent(step, drum);
      if (mode === 'gate' && slot.enabled && !slot.on) return '.';
      return drum ? step.written : step.notes.map(n => n.written).join('+');
    }).join('');
  }).join('_');
}

function occurrence(track, section) {
  const name = track.form[section.index];
  if (track.form.indexOf(name) === track.form.lastIndexOf(name) && !track.scenes.some(s => s.base === name))
    return track.scenes.find(s => s.name === name);
  let n = section.index + 1;
  while (track.scenes.some(s => s.name === 'Cycle' + n)) n++;
  const scene = {name:'Cycle' + n, base:name, fields:[]};
  track.scenes.push(scene);
  track.form[section.index] = scene.name;
  return scene;
}

const matches = (part, sub) => f =>
  f.target === part && (sub && sub !== 'timing' ? lane(f.sub) === sub : f.sub === sub);

function write(scene, part, sub, value) {
  const field = scene.fields.findLast(matches(part,sub));
  if (field) field.value = value;
  else scene.fields.push({target:part, sub, value});
}

// One random stream supplies touch and timing for each part or drum lane.
// After replacing a run of bars, resume the original draw at its right edge.
function markTiming(group, before, after) {
  const {section:s, part, sub, bars, scene} = group;
  const human = s.params[part.id]?.human?.[0] ?? part.params.get('human')?.[0] ?? before.track.human;
  if (Number(human) === 0) return false;
  const prior = s.params[part.id]?.timing ?? [];
  const label = sub ? sub + '.' : '';
  const marks = prior.filter(mark => mark.startsWith(label)).map(mark => mark.slice(label.length).split('.').map(Number));
  const count = (p, left, right) => p.events.filter(e => e.section === s.index && e.part === part.index &&
    e.lane === sub && e.beat >= left - 1e-8 && e.beat < right - 1e-8).length;
  let changed = false;
  for (let j = 1; j < s.bars; j++) {
    // Adjacent rules have separate timing. Altering the first one cannot
    // consume extra draws from the next, even with no empty bar between.
    const row = bars.get(s.startBar + j);
    if (!row || row.rule === bars.get(s.startBar + j + 1)?.rule || marks.some(([bar]) => bar === j + 1)) continue;
    const [origin, draws] = marks.findLast(([bar]) => bar <= j) ?? [1,0];
    const left = s.startBeat + (origin - 1) * s.beatsPerBar;
    const right = s.startBeat + j * s.beatsPerBar;
    const old = count(before,left,right);
    if (old === count(after,left,right) || !count(after,right,s.startBeat + s.bars*s.beatsPerBar)) continue;
    marks.push([j + 1, draws + old]);
    marks.sort((a,b) => a[0] - b[0]);
    changed = true;
  }
  if (changed) {
    const current = scene.fields.findLast(f => f.target === part.id && f.sub === 'timing')?.value;
    const other = (current && current !== '.' ? current.split('_') : prior).filter(mark => !mark.startsWith(label));
    write(scene, part.id, 'timing', [...other, ...marks.map(m => label + m.join('.'))].join('_'));
  }
  return changed;
}

function eventRow(groups, p, e) {
  const group = groups.get(groupKey(e.section,e.part,e.lane));
  if (!group) return;
  const s = p.sections[e.section];
  return group.bars.get(1 + s.startBar + Math.floor((e.beat - s.startBeat) / s.beatsPerBar + 1e-8));
}

function equalEvents(a, b) {
  return a.length === b.length && a.every((e, i) => {
    const other = b[i], fields = Object.keys(e);
    return fields.length === Object.keys(other).length && fields.every(k => e[k] === other[k]);
  });
}

// Compare played events, including duplicates. A fill may erase a written
// hit, and removing one note may change a voicing in another part.
function verify(before, after, groups) {
  const collect = (p, side) => {
    const outside = [];
    for (const e of p.events) {
      const row = eventRow(groups,p,e);
      if (row) row[side].push(e);
      else outside.push(e);
    }
    return outside;
  };
  for (const {bars} of groups.values()) for (const row of bars.values()) {
    row.original = [];
    row.played = [];
  }
  requireThat(before.seconds === after.seconds && before.beats === after.beats &&
    equalEvents(collect(before,'original'),collect(after,'played')),
    'This pattern changes notes outside the selected bars. Try a different range.');
  for (const {bars,section:s} of groups.values()) for (const row of bars.values()) {
    const {bar, mode, original, played, slots} = row;
    if (mode === 'hits') {
      const heard = played.map(e => e.beat).sort((a,b) => a-b);
      const hits = slots.filter(slot => slot.on).flatMap(slot =>
        Array(slot.stroke === 't' ? 3 : ['r','f'].includes(slot.stroke) ? 2 : 1).fill(slot));
      requireThat(heard.length === hits.length && hits.every(({at}, i) =>
        Math.abs(heard[i] - s.startBeat - (bar - 1 - s.startBar + at) * s.beatsPerBar) < 1e-7),
        'A transition changes the pattern in bar ' + bar + '. Choose a different range.');
    } else if (mode === 'accent') {
      const shape = ({velocity,vel,...e}) => e;
      requireThat(same(original.map(shape), played.map(shape)), 'The accents moved a note in bar ' + bar + '.');
    } else {
      const shape = ({beat,pitch,lane,d,word,glideFrom}) => JSON.stringify([beat,pitch,lane,d,word,glideFrom]);
      const pool = new Map();
      for (const e of original) pool.set(shape(e), (pool.get(shape(e)) ?? 0) + 1);
      for (const e of played) {
        const key = shape(e);
        requireThat(pool.get(key), 'This gate changes a surviving note in bar ' + bar + '.');
        pool.set(key, pool.get(key) - 1);
      }
    }
  }
}

function render(base, rules) {
  const p = performanceFor(base);
  if (!rules.length) return base;
  const groups = columns(p, rules), track = parseTrack(base);
  for (const group of groups.values()) {
    const {section,part,sub,bars} = group;
    const clip = material(p,section,part,sub);
    for (const [bar,row] of bars) {
      const i = bar - 1 - section.startBar;
      clip.bars[i] = rewrite(clip.bars[i], Boolean(sub), row);
    }
    group.scene = occurrence(track,section);
    write(group.scene, part.id, sub ?? null, clip.frame + clip.bars.join(','));
  }
  let score = formatTrack(track), after = performanceFor(score);
  let changed = false;
  for (const group of groups.values()) if (markTiming(group,p,after)) changed = true;
  if (changed) {
    score = formatTrack(track);
    after = performanceFor(score);
  }
  verify(p, after, groups);
  return score;
}

const verified = new WeakSet();

function build(base, entries, links = []) {
  requireThat(Array.isArray(entries) && entries.length <= 64, 'Use up to 64 independent patterns.');
  const rules = entries.map(normalize);
  requireThat(new Set(rules.map(r => r.id)).size === rules.length, 'Each pattern needs a distinct ID.');
  const score = render(base, rules);
  const project = {version:1, base, score, rules, links:validateLinks(score, links)};
  requireThat(JSON.stringify(project).length <= maxFile, 'Keep the editable project under 512 KiB.');
  // Cache only immutable, verified values. Import still checks actual playback.
  for (const r of rules) {
    r.overrides.forEach(Object.freeze);
    Object.freeze(r.overrides);
    Object.freeze(r);
  }
  for (const link of project.links) {
    Object.freeze(link.except);
    Object.freeze(link);
  }
  Object.freeze(project.rules);
  Object.freeze(project.links);
  verified.add(project);
  return Object.freeze(project);
}

export function createProject(score) {
  return build(score, []);
}

export function openProject(input) {
  if (verified.has(input)) return input;
  if (typeof input === 'string') {
    requireThat(input.length <= maxFile, 'Choose a project under 512 KiB.');
    input = JSON.parse(input);
  }
  requireThat(input?.version === 1, 'Choose a version 1 tunebuild project.');
  // Defaults are for authoring. Missing saved fields can change a later
  // rotation or linked edit without changing the accepted performance.
  requireThat(Array.isArray(input.links) && Array.isArray(input.rules) && input.rules.length <= 64 &&
    input.rules.every(r => r && ['mode','clock','rotate','every','overrides'].every(key => r[key] !== undefined)),
    'This project is missing links or rhythm settings.');
  const project = build(input.base, input.rules, input.links);
  requireThat(project.score === input.score, 'The saved rules disagree with the score. Open the score separately to keep its notes.');
  return project;
}

export function serializeProject(project) {
  return JSON.stringify(openProject(project));
}

export function getPattern(project, id) {
  return openProject(project).rules.find(r => r.id === id);
}

export function setPattern(project, rule, {keep = []} = {}) {
  const {base, rules, links} = openProject(project);
  const next = normalize(rule);
  const prior = rules.find(r => r.id === next.id);
  if (keep.length) {
    const p = performanceFor(base);
    if (prior) player(p, prior, keep);
    player(p, next, keep);
  }
  return build(base, prior ? rules.map(r => r === prior ? next : r) : [...rules, next], links);
}

export function removePattern(project, id, {keep = []} = {}) {
  const {base, rules, links} = openProject(project);
  const prior = rules.find(r => r.id === id);
  requireThat(prior, 'Choose a pattern from this project.');
  if (keep.length) player(performanceFor(base), prior, keep);
  return build(base, rules.filter(r => r !== prior), links);
}

// Editing a generated drum stroke in the tracker pins it at that song
// position. A change of grid needs an explicit choice from the user.
function absorbEdits(row, text) {
  const {rule, slots, bar} = row;
  const steps = readClip(text, 'drum', undefined, true).bars[0];
  const reason = 'The edit changes a pattern in bar ' + bar + '. Edit its steps or make a copy of the notes.';
  requireThat(row.mode === 'hits' && steps.length === slots.length, reason);
  steps.forEach((step,i) => {
    const slot = slots[i];
    requireThat(step.at === slot.at, reason);
    if (step.written === hit(slot) || (step.rest && !slot.on)) return;
    const pin = {bar, at:step.at, value:step.rest ? 'rest' : 'hit'};
    if (!step.rest) {
      if (!step.written.endsWith('x')) pin.stroke = step.written.at(-1);
      if (step.velocity !== undefined) pin.velocity = step.velocity;
      if (step.offset !== undefined) pin.offset = step.offset;
    }
    rule.overrides = rule.overrides.filter(o => o.bar !== bar || Math.abs(o.at - step.at) > 1e-9);
    rule.overrides.push(pin);
  });
}

// Keep only the changes belonging to the next edit. Subtract each rule's
// output before compiling again, so repeated saves cannot accumulate accents.
export function rebaseProject(project, score, links) {
  const prior = openProject(project);
  links ??= prior.links;
  if (score === prior.score) return links === prior.links ? prior : build(prior.base, prior.rules, links);
  if (!prior.rules.length) return build(score, [], links);
  const base = performanceFor(prior.base), before = performanceFor(prior.score), after = performanceFor(score);
  const track = parseTrack(score);
  const rules = prior.rules.map(normalize);
  const layout = p => p.sections.map(s => [s.bars,...s.meter]);
  requireThat(same(layout(before),layout(after)), 'Keep the bar lengths and meter while patterns are active.');
  // A tempo, title or mix edit leaves the scenes intact. Keep their source
  // links instead of baking a generated occurrence into the arrangement.
  if (same(before.track.form,track.form) && same(before.track.scenes,track.scenes)) {
    track.scenes = base.track.scenes;
    track.form = base.track.form;
  } else for (const {section, part, sub, bars} of columns(before,rules).values()) {
    const index = section.index, current = after.sections[index], source = base.sections[index];
    const nextPart = player(after, bars.values().next().value.rule);
    const old = material(before,section,part,sub), next = material(after,current,nextPart,sub);
    const original = material(base,source,part,sub);
    requireThat(original.frame === next.frame, 'Keep the pitch frame of a part with an active pattern.');
    for (const [bar,row] of bars) {
      const i = bar - 1 - section.startBar;
      if (next.bars[i] !== old.bars[i]) absorbEdits(row, next.bars[i]);
      next.bars[i] = original.bars[i];
    }
    const scene = occurrence(track,current);
    // A generated clip expands repeated bars. If no other bar on this
    // voice changed, restore its exact field or the inherited source.
    // Writing out every bar would sever the source's linked repeats.
    const direct = scene.name === source.name;
    if (scene.name === section.name && (direct || scene.base === source.name) && same(next,original)) {
      const match = matches(part.id,sub ?? null);
      const saved = direct && base.track.scenes.find(s => s.name === source.name).fields.findLast(match);
      if (saved) write(scene,part.id,sub ?? null,saved.value);
      else scene.fields = scene.fields.filter(f => !match(f));
    } else write(scene, part.id, sub ?? null, next.frame + next.bars.join(','));
    // Discard only the automatic timing markers added by the projection.
    const start = source.params[part.id]?.timing ?? [];
    const extra = (section.params[part.id]?.timing ?? []).filter(m => !start.includes(m));
    if (extra.length) {
      const kept = (current.params[part.id]?.timing ?? []).filter(m => !extra.includes(m));
      write(scene, part.id, 'timing', kept.join('_') || '.');
    }
  }
  const result = build(formatTrack(track), rules, links);
  requireThat(equalEvents(performanceFor(result.score).events, after.events),
    'The edited score no longer matches the patterns. Open it as a new score.');
  return result;
}
