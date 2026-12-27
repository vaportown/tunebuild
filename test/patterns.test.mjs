// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {performanceFor} from 'vapor-music/check';
import {trackMidi} from 'vapor-music/track';
import {applyAttack, inspectAttacks} from '../src/edits.mjs';
import {
  euclidean, patternPreset, patternGrid, createProject, getPattern, setPattern, removePattern,
  openProject, serializeProject, rebaseProject
} from '../src/patterns.mjs';

const tune = 'v19.Second-Pass/tempo=120/key=Dm/human=0/auto=off/drums:k909/bass:sub/keys:epiano/A=chords:Dm9,Gm7;drums:~house;bass:~pump;keys:~stabs/form=A.A';
const cycle = {id:'clave', part:'drums', lane:'cl', from:1, to:4, hits:3, steps:7};
const rest = {bar:4, at:7/8, value:'rest'};
const notes = p => performanceFor(p.score).events;
const clave = p => notes(p).filter(e => e.lane === 'cl');
const backing = p => notes(p).filter(e => e.lane !== 'cl');
const update = (p, changes) => setPattern(p, {...getPattern(p, 'clave'), ...changes});

test('reusable presets keep rhythmic settings and omit song-specific data', () => {
  const preset = patternPreset({...cycle, rotate:-1, overrides:[rest]});
  assert.deepEqual(preset, {hits:3, steps:7, rotate:6, clock:'eighths', mode:'hits', every:1});
  const p = createProject('v19.Other/d:kit/A=bars:1;d.k:x');
  const q = setPattern(p, {...preset,id:'bell',part:'d',lane:'cb',from:1,to:1});
  assert.equal(getPattern(q,'bell').overrides.length,0);
  assert.equal(notes(q).filter(e => e.lane === 'cb').length,3);
  assert.throws(() => patternPreset({...preset,hits:8}), RangeError);
});

test('Euclidean rotations keep evenly spaced attacks and wrap in either direction', () => {
  assert.deepEqual(euclidean(3,7), [true,false,false,true,false,true,false]);
  for (let n = 1; n <= 64; n++) for (let k = 1; k <= n; k++) {
    const bits = euclidean(k,n);
    assert.equal(bits.filter(Boolean).length,k);
    const list = bits.flatMap((b,i) => b ? [i] : []);
    assert.ok(list.every((i,j) => Math.abs((list[j+1] ?? n) - i - n/k) < 1));
    assert.deepEqual(euclidean(k,n,-1), [...bits.slice(1), bits[0]]);
    assert.deepEqual(euclidean(k,n,n+1), [bits.at(-1), ...bits.slice(0,-1)]);
  }
});

test('two identical scores remember which clock to use on the next edit', () => {
  const original = createProject(tune);
  const saved = ['bar','eighths'].map(clock => serializeProject(setPattern(original,{...cycle,steps:8,clock})));
  assert.equal(openProject(saved[0]).score, openProject(saved[1]).score);
  assert.notEqual(saved[0],saved[1]);
  const [fit,run] = saved.map(text => update(openProject(text), {steps:7}));
  assert.equal(notes(original).length,152);
  assert.equal(clave(fit).length,12);
  assert.deepEqual(clave(run).map(e => e.t),[0,.75,1.25,1.75,2.5,3,3.5,4.25,4.75,5.25,6,6.5,7,7.75]);
  assert.deepEqual(backing(fit),notes(original));
  assert.deepEqual(backing(run),notes(original));
  assert.deepEqual(removePattern(run,'clave'),original);
});

test('dormant rest survives a replay, a tracker edit, all seven rotations, and MIDI export', () => {
  const original = createProject(tune);
  const run = setPattern(original,{...cycle,rotate:1});
  const pinned = update(run,{overrides:[rest]});
  assert.equal(pinned.score, run.score);
  assert.notEqual(serializeProject(pinned),serializeProject(run));
  const changed = pinned.score.replace('Cycle2=A;', 'Cycle2=A;drums.c:----x-------x---,----x-------v048l24x---;');
  const edited = rebaseProject(openProject(serializeProject(pinned)),changed);
  assert.equal(edited.score,changed);
  for (let rotate = 0; rotate < 7; rotate++) {
    const p = update(edited,{rotate});
    assert.deepEqual(backing(p), backing(edited));
    const clap = notes(p).findLast(e => e.lane === 'c');
    assert.equal(clap.t,7.524);
    assert.equal(clap.velocity,48);
    assert.equal(clave(p).some(e => e.t === 7.75), false);
    const q = openProject(serializeProject(p));
    assert.deepEqual(trackMidi(performanceFor(q.score)),trackMidi(performanceFor(p.score)));
  }
  assert.equal(notes(update(edited,{rotate:0})).length,165);
  assert.deepEqual(notes(removePattern(edited,'clave')),backing(edited));
  assert.throws(() => update(edited,{clock:'bar'}),/pin in bar 4/);
});

test('direct timing edits to generated hits become fixed pins', () => {
  const p = setPattern(createProject(tune),cycle);
  const score = p.score.replace('drums.cl:x..x.x.x', 'drums.cl:v040l24xx...x.x');
  const edited = rebaseProject(p,score);
  assert.deepEqual(edited.rules[0].overrides, [
    {bar:1, at:0, value:'hit', velocity:40, offset:24},
    {bar:1, at:1/8, value:'hit'}, {bar:1, at:3/8, value:'rest'}
  ]);
  const moved = update(openProject(serializeProject(edited)),{rotate:3});
  const hits = clave(moved);
  assert.equal(hits[0].velocity,40);
  assert.equal(hits[0].t,.024);
  assert.equal(hits[1].t,.25);
  assert.ok(!hits.some(e => e.t === .75));
  assert.throws(() => rebaseProject(p,p.score.replace('drums.cl:x..x.x.x','drums.cl:xxxxx')),/changes a pattern/);
});

test('changing links or tempo preserves the original repeat under a pattern', () => {
  const p = setPattern(createProject(tune),cycle);
  const links = [{part:'drums',lane:'c',bar:3,source:1,except:[]}];
  const linked = rebaseProject(p,p.score,links);
  assert.equal(linked.base,tune);
  const slower = rebaseProject(p,p.score.replace('tempo=120','tempo=110'));
  assert.equal(slower.score,p.score.replace('tempo=120','tempo=110'));
  const restored = removePattern(openProject(serializeProject(slower)), cycle.id);
  assert.equal(restored.score,tune.replace('tempo=120','tempo=110'));
});

test('removing a pattern after a local bass edit restores the original hat links', () => {
  for (const form of ['/form=A.A','']) {
    const base = createProject('v19/tempo=120/human=0/drums:kit/bass:sub/A=chords:C,F;drums.h:xxxxxxxx;bass:1.5.' + form);
    const hats = {part:'drums',lane:'h',bar:1};
    const p = setPattern(base,{...cycle,lane:'h',to:form ? 4 : 2});
    const edited = applyAttack(p,{part:'bass',bar:form ? 4 : 2,step:3,pitch:'u1'}).project;
    const restored = removePattern(openProject(serializeProject(edited)),cycle.id);
    assert.deepEqual(notes(restored).filter(e => e.lane !== 'h'),notes(edited).filter(e => e.lane !== 'h'));
    assert.deepEqual(inspectAttacks(restored.score,hats).linked,inspectAttacks(base.score,hats).linked);
    const touched = applyAttack(restored,{...hats,step:1,scope:'linked',velocity:53});
    assert.deepEqual(touched.bars, form ? [1,2,3,4] : [1,2]);
  }
});

test('a roll, a flam, and a ghost stay pinned after the cycle moves', () => {
  const p = setPattern(createProject(tune),cycle);
  const score = p.score.replace('drums.cl:x..x.x.x', 'drums.cl:v088t..f.o.x');
  const edited = openProject(serializeProject(rebaseProject(p,score)));
  const hits = clave(update(edited,{rotate:1})).filter(e => [0,1.5,2.5].includes(e.beat));
  assert.equal(hits.length,6);
  assert.equal(hits[0].velocity,88);
  assert.equal(hits.at(-1).vel,.36);
  assert.deepEqual(getPattern(edited,'clave').overrides.map(pin => pin.stroke), ['t','f','o']);
});

test('steady eighths carry phase across a meter change and anchor at the selection', () => {
  const song = 'v19/tempo=120/human=0/d:kit/A=bars:2;d.k:x.../B=A;bars.meter:6.8';
  const rule = {...cycle,part:'d',from:2};
  const grid = patternGrid(rule,song);
  assert.equal(grid.length,20);
  assert.equal(grid[0].bar,2);
  assert.equal(grid[8].bar,3);
  assert.equal(grid[8].step,1);
  assert.equal(grid[9].at,1/6);
  const p = setPattern(createProject(song),rule);
  assert.deepEqual(clave(p).map(e => e.t), grid.flatMap((x,i) => x.on ? [2+.25*i] : []));
  assert.throws(() => patternGrid(rule, song.replace('6.8','5.16')), /ends between eighth notes/);
  assert.equal(patternGrid({...rule,clock:'bar'},song.replace('6.8','5.16')).length,21);
});

test('independent cycles cover different lanes and disjoint bars, with an optional fourth-pass fill', () => {
  const original = createProject(tune);
  const one = setPattern(original,cycle);
  const two = setPattern(one,{...cycle, id:'bell', lane:'cb', steps:5, hits:2, every:4});
  assert.deepEqual(clave(two),clave(one));
  assert.deepEqual(notes(two).filter(e => e.lane === 'cb').map(e => e.t),[3.75,4.5]);
  const a = setPattern(original,{...cycle,to:1});
  const b = setPattern(a,{...cycle,id:'answer',from:2,to:2,rotate:1});
  assert.deepEqual(clave(b).map(e => e.t),[0,.75,1.25,1.75,2.25,3,3.5]);
  assert.deepEqual(clave(removePattern(b,'answer')),clave(a));
  assert.throws(() => setPattern(b,{...cycle,id:'overlap'}), /overlap/);
});

test('changing the attack count in one humanized bar leaves subsequent bars intact', () => {
  const p = createProject('v19/tempo=120/human=80/drums:k909/A=bars:4;drums.cl:x...;drums.cb:xx..;drums.k:x.../form=A.A');
  const a = setPattern(p,{...cycle,to:1});
  const b = setPattern(a,{...cycle,id:'bell',lane:'cb',to:1});
  const c = setPattern(b,{...cycle,id:'reply',from:3,to:3});
  for (const q of [a,b,c]) {
    const elsewhere = project => notes(project).filter(e => e.lane === 'k' || (e.beat >= 4 && (e.beat < 8 || e.beat >= 12)));
    assert.deepEqual(elsewhere(q),elsewhere(p));
    assert.deepEqual(openProject(serializeProject(q)),q);
  }
});

test('accents preserve attack times, triplet grouping, pitches, rolls and durations', () => {
  const p = createProject('v19/tempo=120/human=15/drums:k909/lead:flute/A=bars:1;chords:C;drums.h:xxxxxxxx;drums.r:l03rft._xxx;lead:C4+E4e05D4_F4G4A4');
  let q = p;
  for (const [id,part,lane] of [['hat','drums','h'],['rim','drums','r'],['lead','lead',undefined]]) {
    q = setPattern(q,{...cycle,id,part,lane,to:1,steps:8,mode:'accent'});
  }
  const shape = project => notes(project).map(({velocity,vel,...e}) => e);
  assert.deepEqual(shape(p),shape(q));
  assert.equal(notes(q).filter(e => e.lane === 'h' && e.velocity).length,3);
  const rebased = rebaseProject(q,q.score.replace('tempo=120','tempo=125'));
  assert.deepEqual(notes(rebased).map(e => e.vel),notes(q).map(e => e.vel));
});

test('a pitched gate keeps the source note order, chord members and written positions', () => {
  const p = createProject('v19/human=0/lead:flute/A=bars:1;chords:C;lead:C4+G4D4E4F4G4A4B4C5');
  const q = setPattern(p,{...cycle,part:'lead',lane:undefined,to:1,steps:8,mode:'gate'});
  assert.deepEqual(notes(q),notes(p).filter(e => [0,1.5,3].includes(e.beat)));
  assert.deepEqual(removePattern(q,'clave'),p);
  assert.throws(() => setPattern(p,{...cycle,part:'lead',lane:undefined,to:1}), /pitched part/);
});

test('links, locks, transition masking and invalid inputs leave the source alone', () => {
  const p = createProject(tune);
  const links = [{part:'drums',lane:'c',bar:3,source:1,except:[]}];
  const linked = rebaseProject(p,p.score,links);
  const q = setPattern(linked,cycle);
  assert.deepEqual(openProject(serializeProject(q)).links,links);
  assert.throws(() => setPattern(linked,{...cycle,lane:'c',to:1}), /linked bars/);
  assert.throws(() => setPattern(linked,cycle,{keep:['groove']}), /Unlock groove/);
  assert.throws(() => removePattern(q,'clave',{keep:['groove']}), /Unlock groove/);
  const fill = 'v19/tempo=120/drums:kit/A=bars:1;drums.k:x---;into:fill';
  assert.throws(() => setPattern(createProject(fill),{...cycle,to:1}), /transition/);
  for (const change of [{steps:0},{steps:65},{hits:8},{rotate:.3},{from:0},{to:5},{every:0},{mode:'other'},
    {part:'missing'},{lane:'alien'},{overrides:[rest,rest]},{overrides:[{...rest,at:1}]}]) {
    assert.throws(() => setPattern(linked,{...cycle,...change}), RangeError);
  }
  for (const change of [{score:tune},{rules:[]},{links:[{...links[0],bar:42}]},{version:2},{base:'bad'}]) {
    assert.throws(() => openProject({...q,...change}), RangeError);
  }
  const json = serializeProject(q);
  assert.throws(() => openProject(json.slice(0,-1)), SyntaxError);
  assert.throws(() => openProject(' '.repeat(524289)), RangeError);
  assert.equal(p.score,tune);
  assert.deepEqual(linked.links,links);
});

test('adding an adjacent independent cycle leaves a humanized cycle in place', () => {
  const p = createProject('v19/tempo=120/human=80/drums:k909/A=bars:2;drums.cl:x...;drums.k:x...');
  const a = setPattern(p, {...cycle,from:2,to:2});
  const b = setPattern(a, {...cycle,id:'opening',from:1,to:1});
  const ending = project => notes(project).filter(e => e.beat >= 4);
  assert.deepEqual(ending(b),ending(a));
  assert.deepEqual(ending(openProject(serializeProject(b))),ending(a));
});
