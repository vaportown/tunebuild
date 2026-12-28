// SPDX-License-Identifier: MIT
import {expandIdiom, formatTrack, instrument, lane as laneId, readClip, resolveScene} from 'vapor-music/track';
import {changedEvents} from './changed-events.mjs';
import {partLayer} from './edit-plan.mjs';
import {performanceFor} from 'vapor-music/check';

const requireEdit = (ok, message) => { if (!ok) throw new RangeError(message); };
const integer = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
const ascending = (a,b) => a-b;
const ordered = numbers => [...numbers].sort(ascending);
const near = (a,b) => Math.abs(a-b) < 1e-7;

const position = (part,beat) => part + '/' + Math.round(beat * 1e8);
function open(score) {
  const order = new WeakMap(), hands = new Map();
  const p = performanceFor(score, (e,i,end,voicing) => {
    order.set(e,i);
    if (!i && voicing?.hand) hands.set(position(e.part,e.beat),voicing.hand.length);
  });
  return {...p, order, hands, cache:new Map(),groups:new Map()};
}

function select(p, {bar,part,lane}, keep = []) {
  const section = p.sections.find(s => s.startBar < bar && s.startBar + s.bars >= bar);
  requireEdit(Number.isInteger(bar) && section, 'Choose a bar in the song.');
  const seat = p.parts.find(s => s.id === part && !s.hidden);
  requireEdit(seat && ['kit','pitched'].includes(seat.kind), 'Choose a drum kit or a pitched part.');
  const pitched = seat.kind === 'pitched';
  requireEdit(pitched ? !lane : typeof lane === 'string' && !!laneId(lane), 'Choose one drum voice for a kit and no drum voice for pitched notes.');
  const layer = partLayer(seat);
  requireEdit(Array.isArray(keep) && !keep.includes(layer), 'Unlock ' + layer + ' to change this part.');
  return {bar,part,lane:pitched ? undefined : laneId(lane),seat,section,pitched};
}

function splitClip(text) {
  const bars = [];
  for (const item of text.split(',')) {
    const repeat = /^(.*)\*([1-9]\d?)$/.exec(item);
    if (repeat) for (let i = 0; i < +repeat[2]; i++) bars.push(repeat[1]);
    else bars.push(item);
    requireEdit(bars.length <= 256, 'Use a clip up to 256 bars.');
  }
  return bars;
}

// Resolve a kit's implied lane through the whole clip, unless an explicit
// lane wins. The field object, not its value, identifies a linked use.
function material(p, a, section) {
  const id = [section.index,a.part,a.lane].join('/');
  if (p.cache.has(id)) return p.cache.get(id);
  const fields = resolveScene(p.track,section.name);
  let source = fields.get(a.part);
  if (!a.pitched) for (const f of fields.values()) {
    if (f.target === a.part && f.sub && laneId(f.sub) === a.lane) source = f;
  }
  let value = source?.value ?? '';
  if (value.startsWith('~')) {
    const expanded = expandIdiom(value.slice(1), a.pitched ? instrument(a.seat.inst).frame ?? 'V' : 'kit');
    value = a.pitched ? expanded : expanded[a.lane] ?? '';
  } else if (!a.pitched && !source?.sub && a.lane !== 'k') value = '';
  const frame = a.pitched && /^[KRV]/.test(value) ? value[0] : '';
  const rows = splitClip(value.slice(frame.length) || '.');
  const scene = p.track.scenes.find(s => source ? s.fields.includes(source) : s.name === section.name);
  const result = {source:source ?? scene,scene,frame,rows};
  p.cache.set(id,result);
  return result;
}

function row(p,a) {
  const m = material(p,a,a.section);
  const index = (a.bar - 1 - a.section.startBar) % m.rows.length;
  const text = m.rows[index];
  return {...m,index,text};
}

function effectiveFrame(p,a) {
  if (!a.pitched) return '';
  return (material(p,a,a.section).frame || a.section.params[a.part]?.frame?.[0] ||
    a.seat.params.get('frame')?.[0] || instrument(a.seat.inst).frame).toUpperCase();
}

function decode(text, pitched) {
  const groups = text.split('_');
  const steps = [];
  for (const [group,body] of groups.entries()) {
    const list = readClip(body || '.', pitched ? 'pitched':'drum', message => { throw new RangeError(message); }, true).bars[0];
    for (const item of list) steps.push({...item,group,at:(group + item.at) / groups.length,span:item.span / groups.length});
  }
  return steps;
}

function encode(steps) {
  return steps.map((item,i) => (i && steps[i-1].group !== item.group ? '_' : '') +
    (item.notes ? item.notes.map(n => n.written).join('+') : item.written ?? (item.hold ? '-' : '.'))).join('');
}

function compareRows(p, a, source, except, decoded) {
  const b = select(p,{...a,bar:source});
  requireEdit(a.section.meter.join('/') === b.section.meter.join('/'), 'Link bars in the same meter.');
  function steps({text}) {
    const prior = decoded.get(text);
    if (prior) return prior;
    const value = decode(text,a.pitched);
    // A single source can link to hundreds of distinct rows. Keep steps only on reuse.
    decoded.set(text,decoded.has(text) ? value : null);
    return value;
  }
  const x = steps(row(p,a)), y = steps(row(p,b));
  const skip = new Set(except);
  requireEdit(skip.size === except.length && except.every(i => integer(i,1,x.length)), 'Choose valid exception steps.');
  const same = x === y || x.length === y.length && x.every((s,i) =>
    near(s.at,y[i].at) && near(s.span,y[i].span) && (skip.has(i+1) ||
      (s.rest && y[i].rest) || encode([s]) === encode([y[i]])));
  requireEdit(effectiveFrame(p,a) === effectiveFrame(p,b) && same,
    'These linked bars disagree. Make a separate copy or restore the shared pattern.');
}

function checked(p,links) {
  requireEdit(Array.isArray(links) && links.length <= 512, 'Use up to 512 linked bars.');
  if (!links.length) return [];
  // Only validation reads these steps. Edits and chord expansion mutate their own copies.
  const drums = new Map(), notes = new Map(), keys = new Set();
  // Visit holes too. A missing entry otherwise becomes null in a saved project.
  return Array.from(links, link => {
    requireEdit(link && Array.isArray(link.except) && link.except.length <= 256 && link.bar !== link.source,
      'A link needs two distinct bars and a list of exceptions.');
    const a = select(p,link), {part,lane,bar} = a, {source} = link;
    const key = [part,lane,Math.min(bar,source),Math.max(bar,source)].join('/');
    requireEdit(!keys.has(key), 'This link already exists.');
    keys.add(key);
    const except = [...link.except];
    compareRows(p,a,source,except,a.pitched ? notes : drums);
    return {part,...(lane && {lane}),bar,source,except:except.sort(ascending)};
  });
}

/** Validate the links against the score that will actually play. */
export function validateLinks(score,links) {
  return Array.isArray(links) && !links.length ? [] : checked(open(score),links);
}

// In a local occurrence an entire clip must be written, including its
// unedited steps. Keep these positions linked in the editable project.
const sameVoice = (a,b) => a.part === b.part && a.lane === b.lane;
function grouping(p,a) {
  const key = [a.part,a.lane].join('/');
  if (p.groups.has(key)) return p.groups.get(key);
  const byField = new Map(), byBar = new Map();
  for (const section of p.sections) {
    const {source,rows} = material(p,a,section);
    if (!byField.has(source)) byField.set(source,[]);
    const slots = byField.get(source);
    for (let i = 0; i < section.bars; i++) {
      const bar = section.startBar + 1 + i;
      const group = slots[i % rows.length] ??= [];
      group.push(bar);
      byBar.set(bar,group);
    }
  }
  p.groups.set(key,byBar);
  return byBar;
}

function reach(p,a,scope,links,step) {
  const native = grouping(p,a).get(a.bar);
  if (scope === 'hit') return [a.bar];
  if (scope === 'passes') return p.sections.filter(s => s.name === a.section.name)
    .map(s => s.startBar + a.bar - a.section.startBar);
  if (scope === 'section') return native.filter(bar => bar > a.section.startBar && bar <= a.section.startBar + a.section.bars);
  requireEdit(scope === 'linked', 'Choose this hit, its passes, this section, or linked uses.');
  return linkedBars(p,a,links)(step);
}

// All bars in a native group already share every step. Index links between
// groups once per request. Parallel links can have different exceptions.
function linkedBars(p,a,links) {
  const groups = grouping(p,a);
  const native = groups.get(a.bar);
  if (!links.length) return () => native;
  const edges = new Map(), exceptions = new Set();
  function add(from,to,except) {
    if (!edges.has(from)) edges.set(from,[]);
    edges.get(from).push({to,except});
  }
  links.forEach(link => {
    if (!sameVoice(a,link)) return;
    const left = groups.get(link.bar), right = groups.get(link.source);
    if (left === right) return;
    add(left,right,link.except);
    add(right,left,link.except);
    for (const step of link.except) exceptions.add(step);
  });
  function visit(step) {
    const found = new Set([native]);
    for (const group of found) {
      for (const {to,except} of edges.get(group) ?? []) {
        if (!found.has(to) && !except.includes(step)) found.add(to);
      }
    }
    return ordered([...found].flat());
  }
  let shared;
  return step => exceptions.has(step) ? visit(step) : (shared ??= visit());
}

const drums = {x:'normal',X:'accent',o:'ghost',r:'roll',t:'triplet',f:'flam'};
const strokes = new Map(Object.entries(drums).map(([key,value]) => [value,key]));

function pitchOf(note) {
  return (note.next ? 'n':'') + 'u'.repeat(Math.max(0,note.octave)) + 'd'.repeat(Math.max(0,-note.octave)) +
    's'.repeat(Math.max(0,note.alter)) + 'b'.repeat(Math.max(0,-note.alter)) +
    (note.all ? (note.strum ? note.strum < 0 ? 'U':'D' : 'x') : note.name ? note.name+note.register : note.degree);
}

function notesOf(step) {
  return step.notes ?? (step.hold || step.rest ? [] : [step]);
}

// In a voiced clip a shorthand chord can be written as individual fingers.
// Preserve its harmonic meaning through chord changes by keeping the
// fingers relative. Upstrokes and tied chords retain their group gesture.
function fingers(p,a,step) {
  const n = step.notes?.[0];
  if (step.notes?.length !== 1 || !n.all || n.strum || n.next) return;
  const s = a.section;
  if (effectiveFrame(p,a) !== 'V') return;
  const beat = s.startBeat+(a.bar-1-s.startBar+step.at)*s.beatsPerBar;
  const count = p.hands.get(position(a.seat.index,beat));
  if (!integer(count,2,8)) return;
  step.notes = Array.from({length:count},(_,i) => {
    const finger = {...n,all:false,degree:i+1};
    return {...finger,written:touch(finger,{},true)};
  });
}

function noteLength(steps,i) {
  let n = 1;
  while (steps[i+n]?.hold) n++;
  return n;
}

/** One reader per panel. Only the last validated score can be reused.
 * Never share a track with edits or the transition probe in attackAtEvent. */
export function createAttackReader() {
  let last;
  return (score,request) => {
    if (!last || score !== last.score) {
      const {track,parts,sections,hands} = open(score);
      last = {score,track,parts,sections,hands};
    }
    return inspect({...last,cache:new Map(),groups:new Map()},request);
  };
}

/** Enumerate the actual subdivisions, preserving tuplets, chords and ties. */
export function inspectAttacks(score,request) {
  return inspect(open(score),request);
}

function inspect(p,request) {
  const a = select(p,request);
  const links = checked(p,request.links ?? []);
  const steps = decode(row(p,a).text,a.pitched);
  const linked = linkedBars(p,a,links);
  const cells = [];
  for (const [i,s] of steps.entries()) {
    const common = {step:i+1,at:s.at,span:s.span,hold:!!s.hold,rest:!!(s.rest || s.hold),linked:linked(i+1).length};
    if (common.rest) {
      cells.push({...common,voice:0,token:s.hold ? '-' : '.',velocity:0,explicit:false,offset:0,pitch:'',length:1,articulation:'normal'});
      continue;
    }
    fingers(p,a,s);
    for (const [voice,n] of notesOf(s).entries()) {
      const articulation = a.pitched ? n.short ? 'short' : n.glide ? 'glide' : n.accent ? 'accent' : n.ghost ? 'ghost' : 'normal'
        : drums[n.written.at(-1)] ?? 'normal';
      const level = a.pitched ? n.accent ? .93 : n.ghost ? .4 : .7 : n.level + (s.at === 0 ? .04 : 0);
      cells.push({...common,voice,token:n.written,articulation,pitch:a.pitched ? pitchOf(n) : '',offset:n.offset ?? 0,
        velocity:n.velocity ?? Math.round(127 * Math.min(1,level)),explicit:n.velocity != null,length:noteLength(steps,i)});
    }
  }
  return {cells,steps:steps.length,pitched:a.pitched,linked:linked(request.step)};
}

function touch(n,edit,pitched) {
  const {velocity,offset,articulation:art,pitch} = edit;
  requireEdit(velocity === undefined || integer(velocity,1,127), 'Choose a velocity from 1 to 127.');
  requireEdit(offset === undefined || integer(offset,-99,99), 'Choose a timing change from −99 to 99 ms.');
  const v = value => value === undefined ? '' : 'v' + String(value).padStart(3,'0');
  const delta = offset ?? n.offset;
  const time = delta ? (delta < 0 ? 'e':'l') + String(Math.abs(delta)).padStart(2,'0') : '';
  const relative = art === 'accent' || art === 'ghost';
  requireEdit(!relative || velocity === undefined, 'Choose a relative accent or an exact velocity.');
  if (!pitched) {
    requireEdit(pitch === undefined && (art === undefined || strokes.has(art)), 'Choose a drum stroke.');
    let stroke = strokes.get(art) ?? n.written.at(-1);
    if (velocity !== undefined && !'xrtf'.includes(stroke)) stroke = 'x';
    return v(relative ? undefined : velocity ?? n.velocity) + time + stroke;
  }
  requireEdit(art === undefined || ['normal','accent','ghost','short','glide'].includes(art), 'Choose a pitched articulation.');
  if (pitch !== undefined) {
    requireEdit(typeof pitch === 'string' && /^[nudbs]{0,16}(?:[1-9xDU]|[A-G][sb]?-?\d)$/.test(pitch),
      'Choose a note such as C4 or a degree such as 3.');
  }
  const vel = relative ? undefined : velocity ?? n.velocity;
  const accent = vel !== undefined ? '' : art === 'accent' ? 'a' : art === 'ghost' ? 'g' :
    art === undefined ? (n.accent ? 'a':'') + (n.ghost ? 'g':'') : '';
  const shape = art === undefined ? (n.glide ? 'p':'') + (n.short ? 'q':'') : art === 'glide' ? 'p' : art === 'short' ? 'q' : '';
  return v(vel) + accent + time + shape + (pitch ?? pitchOf(n));
}

function revise(p,a,text,edit) {
  const {action = 'set',step,voice = 0,length} = edit;
  const steps = decode(text,a.pitched), s = steps[step-1];
  requireEdit(integer(step,1,steps.length) && Number.isInteger(voice), 'Choose a step in this bar.');
  requireEdit(!s.hold, 'Choose the attack that starts this held note.');
  requireEdit(['set','insert','remove'].includes(action), 'Choose a note edit.');
  const priorLength = noteLength(steps,step-1);
  fingers(p,a,s);
  const insert = action === 'insert', remove = action === 'remove';
  const n = notesOf(s)[voice];
  requireEdit(insert ? s.rest && voice === 0 : !!n, insert ? 'Choose a rest for the new hit.' : 'Select a written attack.');
  const group = a.pitched && (s.notes?.some(note => note.all) || s.notes?.length > 1);
  if (remove) {
    requireEdit(length === undefined, 'Remove the note or change its length.');
    if (a.pitched && s.notes.length > 1) s.notes.splice(voice,1);
    else {
      const count = noteLength(steps,step-1);
      for (let i = step-1; i < step-1+count; i++) steps[i] = {group:steps[i].group,rest:true,written:'.'};
    }
  } else {
    if (insert && a.pitched) requireEdit(edit.pitch !== undefined, 'Choose a pitch for the new note.');
    const token = touch(insert ? {written:'x'} : n,edit,a.pitched);
    if (a.pitched) {
      if (insert) s.notes = [{written:token}];
      else n.written = token;
    } else s.written = token;
    if (length !== undefined) {
      requireEdit(a.pitched && integer(length,1,steps.length-step+1), 'Set a note length within this bar.');
      const old = noteLength(steps,step-1);
      requireEdit(old === length || !group, 'A chord shares its length. Choose a single note.');
      for (let i=1; i<Math.max(old,length); i++) {
        const item = steps[step-1+i];
        requireEdit(item.hold || item.rest, 'The next note would be overwritten.');
        steps[step-1+i] = {group:item.group,hold:i < length,rest:i >= length};
      }
    }
  }
  const extent = length !== undefined || remove ? Math.max(priorLength,length ?? 1) : 1;
  const except = Array.from({length:extent},(_,i) => step+i);
  return {text:encode(steps),at:s.at,except,voice:group && !s.notes.some(note => note.all) ? voice : null};
}

function update(scene,a,value) {
  const field = scene.fields.findLast(f => f.target === a.part && (a.pitched ? f.sub === null : laneId(f.sub) === a.lane));
  if (field) field.value = value;
  else scene.fields.push({target:a.part,sub:a.lane ?? null,value});
}

// Make a new occurrence only when writing the original scene could move
// another part of the form. Each local change is stored as one lane.
function localScene(track,s) {
  if (track.form.indexOf(s.name) === track.form.lastIndexOf(s.name) && !track.scenes.some(v => v.base === s.name))
    return track.scenes.find(v => v.name === s.name);
  let id = s.index + 1;
  while (track.scenes.some(v => v.name === 'Take' + id)) id++;
  const scene = {name:'Take' + id,base:s.name,fields:[]};
  track.scenes.push(scene);
  track.form[s.index] = scene.name;
  return scene;
}

function writeRows(p,a,changes,scope) {
  const {track} = p;
  const touched = new Map();
  const bySource = new Map();
  const targets = [...changes.keys()].map(bar => select(p,{...a,bar}));
  // Resolve all bases before making any edits. Shared writes edit the
  // source exactly once, even if each of its inheritors plays a new key.
  for (const place of targets) {
    const {section,bar} = place;
    const m = row(p,place);
    if (scope === 'linked') {
      if (!bySource.has(m.source)) bySource.set(m.source,{...m,rows:[...m.rows]});
      bySource.get(m.source).rows[m.index] = changes.get(bar).text;
    } else {
      if (!touched.has(section)) touched.set(section,{frame:m.frame,
        rows:Array.from({length:section.bars},(_,i) => m.rows[i%m.rows.length])});
      touched.get(section).rows[bar-section.startBar-1] = changes.get(bar).text;
    }
  }
  for (const m of bySource.values()) update(m.scene,a,m.frame+m.rows.join(','));
  if (scope === 'passes' && !track.scenes.some(s => s.base === a.section.name)) {
    const m = touched.get(a.section);
    update(track.scenes.find(s => s.name === a.section.name),a,m.frame+m.rows.join(','));
  } else for (const [section,m] of touched) update(localScene(track,section),a,m.frame+m.rows.join(','));
  return formatTrack(track);
}

function barAt(p,e) {
  const s = p.sections[e.section];
  return s.startBar + 1 + Math.floor((e.beat - s.startBeat) / s.beatsPerBar + 1e-7);
}

/** Map a roll event back to the written hit, even when strum or
 * humanization changed its playing order. */
export function attackAtEvent(score,event) {
  const missing = 'Select a written note in this score.';
  const masked = 'A fill or transition plays this hit. Select a written note.';
  requireEdit(event && Number.isFinite(event.beat) && Number.isFinite(event.t),missing);
  const p = open(score);
  const matches = e => e.part === event.part && e.section === event.section && e.lane === event.lane &&
    e.pitch === event.pitch && near(e.beat,event.beat) && near(e.t,event.t);
  const hits = p.events.filter(matches);
  requireEdit(hits.length,missing);
  requireEdit(hits.length === 1,'Several notes play here. Choose a voice in the step editor.');
  const e = hits[0], seat = p.parts[e.part], s = p.sections[e.section];
  const bar = barAt(p,e);
  requireEdit(!seat.hidden && bar <= s.startBar + s.bars,masked);
  const address = {part:seat.id,...(e.lane && {lane:e.lane}),bar};
  const a = select(p,address), {text} = row(p,a), steps = decode(text,a.pitched);
  const start = s.startBeat + (bar-s.startBar-1)*s.beatsPerBar;
  const index = steps.findIndex(v => near(start + v.at*s.beatsPerBar,e.beat));
  const step = steps[index];
  requireEdit(step && !step.hold && !step.rest,step?.hold ? 'Select the start of this held note.' : s.into ? masked : missing);
  let voice = 0;
  if (a.pitched) {
    fingers(p,a,step);
    // A strum has a single written gesture. A split chord uses written
    // finger order, even when the pitches are in descending order.
    if (step.notes.some(n => n.all)) requireEdit(step.notes.length === 1,missing);
    else voice = p.order.get(e);
    requireEdit(integer(voice,0,step.notes.length-1),missing);
  } else if (s.into) {
    // A generated snare may land exactly on a written snare that the
    // build masks. Mark the written stroke in a disposable performance
    // and require the selected hit to carry that mark.
    const marker = e.velocity === 95 ? 96 : 95;
    const change = revise(p,a,text,{step:index+1,velocity:marker});
    const probe = writeRows(p,a,new Map([[bar,change]]),'hit');
    requireEdit(performanceFor(probe).events.some(v => matches(v) && v.velocity === marker),masked);
  }
  return {...address,step:index+1,voice};
}

// Count a repeated attack twice. Comparing only the notes that were
// written would count fills that suppress a stroke and miss moved voices.
function difference(p,q,a,changes) {
  requireEdit(p.seconds === q.seconds && p.beats === q.beats && p.sections.length === q.sections.length &&
    p.sections.every((s,i) => s.bars === q.sections[i].bars), 'This edit changes the length of a section.');
  const counts = new Map();
  function changed(perf,e,side) {
    const bar = barAt(perf,e);
    const edit = changes.get(bar);
    if (e.part !== a.seat.index || e.lane !== a.lane || !edit) return bar;
    if (edit.at !== undefined) {
      const s = perf.sections[e.section];
      if (!near(e.beat,s.startBeat + (bar-s.startBar-1+edit.at)*s.beatsPerBar) ||
          (edit.voice !== null && perf.order.get(e) !== edit.voice)) return bar;
    }
    if (!counts.has(bar)) counts.set(bar,[0,0]);
    counts.get(bar)[side]++;
  }
  for (const [side,e] of changedEvents(p.events,q.events)) {
    const outside = changed(side ? q : p,e,side);
    if (outside) return {outside};
  }
  const bars = ordered(counts.keys());
  const masked = ordered([...changes.keys()].filter(b => !counts.has(b)));
  return {bars,masked,changed:bars.reduce((n,b) => n + Math.max(...counts.get(b)),0)};
}

// The random timing stream is per occurrence and voice. Restore its
// previous attack count at the next bar when an insertion or roll moved
// protected attacks. The comparison runs again, including inside this bar.
function resume(p,q,a,changes) {
  const deltas = new Map();
  for (const [perf,sign] of [[p,-1],[q,1]]) for (const e of perf.events) {
    if (e.part !== a.seat.index || e.lane !== a.lane) continue;
    const bar = barAt(perf,e);
    if (changes.has(bar)) deltas.set(bar,(deltas.get(bar) ?? 0)+sign);
  }
  let changed = false;
  for (const bar of ordered(deltas.keys())) {
    if (!deltas.get(bar)) continue;
    const {section:s} = select(p,{...a,bar});
    const next = bar - s.startBar + 1;
    if (next > s.bars) continue;
    const scene = q.track.scenes.find(v => v.name === q.sections[s.index].name);
    const timings = resolveScene(q.track,scene.name).get(a.part+'.timing');
    const marks = !timings || timings.value === '.' ? [] : timings.value.split('_');
    const prefix = a.lane ? a.lane+'.':'';
    const points = marks.filter(t => !prefix || t.startsWith(prefix))
      .map(t => t.slice(prefix.length).split('.').map(Number));
    if (points.some(([b]) => b === next)) continue;
    const [start,consumed] = points.findLast(([b]) => b < next) ?? [1,0];
    const count = p.events.filter(e => e.section === s.index && e.part === a.seat.index && e.lane === a.lane &&
      barAt(p,e) >= s.startBar+start && barAt(p,e) <= bar).length;
    const insert = marks.findIndex(t => (!prefix || t.startsWith(prefix)) && Number(t.slice(prefix.length).split('.')[0]) > next);
    marks.splice(insert < 0 ? marks.length : insert,0,prefix + next + '.' + (consumed+count));
    const own = scene.fields.findLast(f => f.target === a.part && f.sub === 'timing');
    if (own) own.value = marks.join('_');
    else scene.fields.push({target:a.part,sub:'timing',value:marks.join('_')});
    changed = true;
  }
  return changed ? formatTrack(q.track) : null;
}

// Capture only links broken by writing independent rows. Never infer
// shared intent by comparing the content of two unrelated bars.
function retained(p,q,a,changes,links,scope,edit) {
  const before = grouping(p,a), after = grouping(q,a);
  const replaced = ['copy','link'].includes(edit.mode);
  const local = scope !== 'linked';
  // A variation may revise different steps on the two ends of a link.
  const pinned = (bar,source) => {
    const left = changes.get(bar), right = changes.get(source);
    return left?.text === right?.text ? [] :
      ordered(new Set([...(left?.except ?? []),...(right?.except ?? [])]));
  };
  const pending = links.filter(link => !sameVoice(a,link) ||
    !(replaced && (changes.has(link.bar) || changes.has(link.source))));
  if (local) for (const link of pending) {
    if (!sameVoice(a,link)) continue;
    link.except = ordered(new Set([...link.except,...pinned(link.bar,link.source)]));
  }
  let detached = false;
  for (const group of new Set(before.values())) {
    const parts = new Set(group.map(bar => after.get(bar)));
    if (parts.size === 1) continue;
    detached = true;
    const roots = [...parts].map(set => set[0]).filter(bar => !replaced || !changes.has(bar));
    const source = roots.find(bar => !changes.has(bar)) ?? roots[0];
    for (const bar of roots) if (bar !== source) {
      const except = pinned(bar,source);
      pending.push({part:a.part,...(a.lane && {lane:a.lane}),bar,source,except});
    }
  }
  if (edit.mode === 'link') for (const bar of changes.keys()) pending.push({
    part:a.part,...(a.lane && {lane:a.lane}),bar,source:edit.from.bar + bar - a.bar,except:[]
  });
  return {links:checked(q,pending),detached:detached || replaced};
}

function finish(p,a,changes,links,scope,edit) {
  // grouping() must see the source graph before any field changes.
  for (const section of p.sections) material(p,a,section);
  let score = writeRows(p,a,changes,scope);
  let q = open(score), diff = difference(p,q,a,changes);
  if (diff.outside && scope === 'hit') {
    const corrected = resume(p,q,a,changes);
    if (corrected) {
      score = corrected;
      q = open(score);
      diff = difference(p,q,a,changes);
    }
  }
  requireEdit(!diff.outside, 'This edit moves another note in bar ' + diff.outside + '. Try a different step or shorten the phrase.');
  if (!diff.changed && edit.mode !== 'link') {
    const fill = a.section.into && a.bar === a.section.startBar + a.section.bars;
    throw new RangeError(fill ? 'A fill or transition covers this hit. Select the fill or another bar.' : 'This edit would not change any played notes.');
  }
  return {score,...diff,...retained(p,q,a,changes,links,scope,edit)};
}

export function editAttack(score,request) {
  const p = open(score), a = select(p,request,request.keep);
  const links = checked(p,request.links ?? []);
  const scope = request.scope ?? 'hit';
  const changes = new Map();
  for (const bar of reach(p,a,scope,links,request.step)) {
    const place = select(p,{...a,bar});
    changes.set(bar,revise(p,place,row(p,place).text,request));
  }
  return finish(p,a,changes,links,scope,request);
}

// Internal batch operation for phrase variations. One pitch per bar lets
// the normal performed comparison check every other voice in one pass.
export function editLine(score,{part,from,to,keep,links},choose) {
  const p = open(score), a = select(p,{part,bar:from},keep);
  requireEdit(integer(to,from,p.sections.at(-1).startBar + p.sections.at(-1).bars),
    'Choose a range within the song.');
  links = checked(p,links);
  const line = p.events.filter(e => e.part === a.seat.index).sort((u,v) => u.beat-v.beat);
  const audible = new Map();
  for (const [i,e] of line.entries()) {
    const next = line[i+1];
    if (next?.section === e.section && next.glideFrom != null) continue;
    audible.set(position(e.part,e.beat),e.pitch);
  }
  const changes = new Map();
  for (let bar=from; bar<=to; bar++) {
    const place = select(p,{part,bar}), {section:s} = place;
    const {text} = row(p,place);
    const pinned = new Set(links.filter(l => l.part === part && (l.bar === bar || l.source === bar)).flatMap(l => l.except));
    const candidates = [];
    for (const [i,step] of decode(text,true).entries()) {
      if (pinned.has(i+1) || step.notes?.length !== 1 || step.notes[0].all) continue;
      const beat = s.startBeat + (bar-s.startBar-1+step.at)*s.beatsPerBar;
      const pitch = audible.get(position(a.seat.index,beat));
      if (pitch !== undefined) candidates.push({step:i+1,beat,pitch,note:step.notes[0]});
    }
    const target = choose({bar,seat:a.seat,section:s,frame:effectiveFrame(p,place),candidates});
    if (target) changes.set(bar,revise(p,place,text,target));
  }
  requireEdit(changes.size, 'Select bars with individual notes outside pinned steps and active patterns.');
  return finish(p,a,changes,links,'hit',{});
}

// Copy the written gesture in attack order. A timing transfer never
// resamples the receiver onto the source grid or changes its pitches.
function transferTouch(source,target,mode) {
  const read = obj => {
    const steps = decode(obj.text,obj.pitched);
    return {steps,hits:steps.flatMap(notesOf)};
  };
  const left = read(source), right = read(target);
  requireEdit(left.hits.length === right.hits.length && left.hits.length,
    'Choose bars with the same number of written attacks.');
  const before = right.steps.map(step => encode([step]));
  for (const [i,n] of right.hits.entries()) {
    const ref = left.hits[i], edit = {};
    if (mode === 'timing' || mode === 'feel') edit.offset = ref.offset ?? 0;
    if (mode === 'accents' || mode === 'feel') {
      const level = source.pitched ? ref.accent ? .93 : ref.ghost ? .4 : .7 : ref.level;
      edit.velocity = ref.velocity ?? Math.min(127, Math.round(level * 127));
    }
    if (mode === 'articulation') {
      requireEdit(source.pitched === target.pitched, 'Copy strokes between drums or articulations between pitched parts.');
      edit.articulation = source.pitched ? ref.short ? 'short' : ref.glide ? 'glide' : ref.accent ? 'accent' : ref.ghost ? 'ghost' : 'normal'
        : drums[ref.written.at(-1)] ?? 'normal';
    }
    n.written = touch(n,edit,target.pitched);
  }
  // Removing the marker in Dl023 would turn a downstroke and a third
  // into the single note D3. Keep an explicit zero at this boundary.
  if (target.pitched) for (const [i,s] of right.steps.entries()) {
    const note = s.notes?.[0];
    if (!note || !/^[bs]?[1-9]/.test(note.written)) continue;
    const prior = right.steps[i-(right.steps[i-1]?.hold ? 2 : 1)];
    if (prior?.group === s.group && prior.notes?.at(-1).written.endsWith('D')) note.written = 'l00'+note.written;
  }
  const text = encode(right.steps), decoded = decode(text,target.pitched);
  requireEdit(decoded.length === right.steps.length && decoded.every((step,i) => encode([step]) === encode([right.steps[i]])),
    'This transfer would combine notes. Choose another phrase.');
  return {text,except:decoded.flatMap((step,i) => encode([step]) === before[i] ? [] : [i+1])};
}

export function transferPhrase(score,request) {
  const {mode,from,length = 1} = request;
  requireEdit(['copy','link','timing','accents','feel','articulation'].includes(mode), 'Choose which properties to transfer.');
  requireEdit(from && integer(length,1,256), 'Choose a source and 1 to 256 bars.');
  const p = open(score), a = select(p,request,request.keep);
  const links = checked(p,request.links ?? []);
  const other = from.score == null || from.score === score ? p : open(from.score);
  const b = select(other,from);
  if (mode === 'link') requireEdit(other === p && sameVoice(a,b) && Math.abs(a.bar-b.bar) >= length,
    'Link separate ranges in the same voice of this song.');
  const changes = new Map();
  for (let i=0; i<length; i++) {
    const src = select(other,{...b,bar:b.bar+i});
    const dst = select(p,{...a,bar:a.bar+i});
    const left = row(other,src), right = row(p,dst);
    requireEdit(src.section.meter.join('/') === dst.section.meter.join('/'), 'Choose bars in the same meter.');
    if (mode === 'copy' || mode === 'link') {
      requireEdit(effectiveFrame(other,src) === effectiveFrame(p,dst), 'Copy between two drum voices or pitched parts in the same pitch frame.');
      changes.set(dst.bar,{text:left.text});
    } else changes.set(dst.bar,transferTouch({...left,pitched:src.pitched},{...right,pitched:dst.pitched},mode));
  }
  return finish(p,a,changes,links,'hit',request);
}
