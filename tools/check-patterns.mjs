// SPDX-License-Identifier: MIT
// Run after npm run build. This offline sweep deliberately stays out of npm test.
import assert from 'node:assert/strict';
import {styleNames, compose, parseTrack, perform} from '../dist/tunebuild.js';
import {createProject, setPattern, openProject, serializeProject} from '../src/patterns.mjs';

// Optional seed argument for splitting the three runs across workers.
const seeds = process.argv.length > 2 ? [Number(process.argv[2])] : [1,17,89];
assert.ok(seeds.every(n => [1,17,89].includes(n)), 'Choose seed 1, 17, or 89.');
const modes = ['hits','accent','gate'];
const report = {styles:styleNames.length, seeds, songs:0, protectedFailures:0, results:{}, failures:[]};
for (const mode of modes) report.results[mode] = {noTarget:0, applied:0, unchanged:0, refused:0, reasons:{}};

function bar(p,e) {
  const s = p.sections[e.section];
  return s.startBar + 1 + Math.floor((e.beat - s.startBeat) / s.beatsPerBar + 1e-8);
}

// Use one deterministic selection per operation. Never search for a second
// range after rejection. Generate a drum voice or edit a pitched phrase.
function request(p,mode) {
  const kind = mode === 'hits' ? 'kit' : 'pitched';
  const first = p.events.find(e => !p.parts[e.part].hidden && p.parts[e.part].kind === kind);
  if (!first) return;
  const from = bar(p, first), last = p.sections.at(-1);
  const to = Math.min(from + 3, last.startBar + last.bars);
  const part = p.parts[first.part].id;
  return {part, from, to, id:'sample', mode, hits:3, steps:7,
    ...(kind === 'kit' ? {lane:'cl',clock:'eighths'} : {clock:'bar'})};
}

function verify(p, result, rule) {
  const q = perform(parseTrack(result.score));
  assert.deepEqual(q.warnings,[]);
  assert.equal(q.seconds,p.seconds);
  assert.equal(q.beats,p.beats);
  const outside = (perf,e) => perf.parts[e.part].id !== rule.part || e.lane !== rule.lane ||
    bar(perf,e) < rule.from || bar(perf,e) > rule.to;
  const untouched = perf => perf.events.filter(e => outside(perf,e));
  assert.deepEqual(untouched(q),untouched(p));
  assert.deepEqual(openProject(serializeProject(result)),result);
  if (rule.mode === 'accent') {
    const shape = perf => perf.events.map(({vel,velocity,...event}) => event);
    assert.deepEqual(shape(q),shape(p));
  }
  return JSON.stringify(p.events) !== JSON.stringify(q.events);
}

assert.equal(styleNames.length,150);
for (const seed of seeds) for (const style of styleNames) {
  const {plan,text} = compose({style,seed});
  assert.equal(plan.styles[0],style);
  const p = perform(parseTrack(text));
  report.songs++;
  let original;
  for (const mode of modes) {
    const counts = report.results[mode], rule = request(p,mode);
    if (!rule) { counts.noTarget++; continue; }
    let result;
    try {
      original ??= createProject(text);
      result = setPattern(original,rule);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      counts.refused++;
      const message = error.message.replace(/bar [0-9]+/g,'bar N');
      const reason = counts.reasons[message] ??= {count:0, example:{style,seed}};
      reason.count++;
      continue;
    }
    try {
      if (verify(p,result,rule)) counts.applied++;
      else counts.unchanged++;
    } catch (error) {
      report.protectedFailures++;
      report.failures.push({style,seed,mode,message:error.message.slice(0,240)});
    }
  }
  if (report.songs % 50 === 0) console.error('Completed',report.songs,'of',styleNames.length*seeds.length);
}
console.log(JSON.stringify(report,null,2));
assert.equal(report.protectedFailures,0);
for (const counts of Object.values(report.results)) {
  assert.equal(counts.applied + counts.unchanged + counts.noTarget + counts.refused, report.songs);
  assert.ok(counts.applied > 0);
}
