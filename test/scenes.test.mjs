// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import test from 'node:test';
import {performanceFor} from 'vapor-music/check';
import {createRenderer} from 'vapor-music/audio';
import {automateSection, sectionMix} from '../src/scenes.mjs';
import {createProject, openProject, serializeProject, setPattern} from '../src/patterns.mjs';

const score = 'v19.Second-Pass/tempo=120/key=Dm/human=21/auto=off/drums:k909/bass:sub/keys:epiano/A=chords:Dm9,Gm7;drums:~house;bass:~pump;keys:~stabs/form=A.A';
const project = createProject(score);
const change = {section:1, part:'keys', parameter:'pan', start:-52, end:69};

test('section cues follow the timeline across repeats, meter changes, and tempo changes', () => {
  const song = 'v19/tempo=120/drums:k909/d:sub/A=bars:2;drums.c:...x/B=A;tempo:60;bars.meter:3.4;chords:C;d:C3/form=A.B.A';
  assert.deepEqual(sectionMix(song, 'd').map(s => [s.section,s.name,s.from,s.to,s.start,s.end,s.active]), [
    [0,'A',1,2,0,4,false], [1,'B',3,4,4,10,true], [2,'A',5,6,10,14,false],
  ]);
  assert.throws(() => automateSection(createProject(song), {...change,section:0,part:'d'}), /silent/);
});

test('the second pass has its own pan sweep and the same notes after reopening', () => {
  const next = automateSection(project, change);
  const opened = openProject(serializeProject(next));
  assert.equal(project.score, score);
  assert.deepEqual(sectionMix(opened.score,'keys').map(s => s.pan), [[0,0],[-52,69]]);
  assert.deepEqual(performanceFor(opened.score).events, performanceFor(score).events);
  const revised = automateSection(opened,{...change,start:14,end:14});
  assert.deepEqual(sectionMix(revised.score,'keys')[1].pan,[14,14]);
  assert.equal(revised.score.match(/keys\.pan:/g).length,1);
});

test('a decimal volume ramp round-trips despite interpolation at the endpoint', () => {
  const request = {...change, parameter:'vol', start:-2.1, end:0.1};
  const next = automateSection(project,request);
  const rows = sectionMix(next.score,'keys');
  assert.deepEqual(rows[0].vol,sectionMix(score,'keys')[0].vol);
  assert.equal(rows[1].vol[0],request.start);
  assert.ok(Math.abs(rows[1].vol[1]-request.end) < 1e-12);
  assert.throws(() => automateSection(next,request), /different/);
});

test('changing a base occurrence leaves the other sections and whole-take ramps alone', () => {
  const base = createProject('v19/tempo=120/keys:epiano.vol-10~0/A=chords:C;keys:x/B=A;keys.rev:30/C=A;keys.pan:24');
  const first = sectionMix(base.score, 'keys');
  assert.deepEqual(first[0].rev, [14,14]);
  assert.ok(first[1].vol[0] < -6 && first[1].vol[1] > -4);
  const next = automateSection(base, {...change, section:0,parameter:'vol', start:-24,end:-8});
  const mix = sectionMix(next.score,'keys');
  assert.deepEqual(mix[0].vol,[-24,-8]);
  assert.deepEqual(mix.slice(1),first.slice(1));
});

test('a room sweep preserves the reverse cymbals, the active cycle, and its dormant exception', () => {
  const base = createProject(score.replace('drums:~house','drums:~house;drums.rev:.,.4'));
  const prior = setPattern(base,{id:'clave',part:'drums',lane:'cl',clock:'eighths',hits:3,steps:7,rotate:1,
    from:1,to:4,overrides:[{bar:4,at:7/8,value:'rest'}]});
  const next = automateSection(prior,{...change,part:'drums',parameter:'rev',start:6,end:62});
  assert.match(next.score,/drums\.fx\.rev:6~62/);
  assert.deepEqual(next.rules,prior.rules);
  assert.deepEqual(performanceFor(next.score).events,performanceFor(prior.score).events);
  const reset = setPattern(openProject(serializeProject(next)),{...next.rules[0],rotate:0});
  assert.deepEqual(sectionMix(reset.score,'drums')[1].rev,[6,62]);
  assert.ok(!performanceFor(reset.score).events.some(e => e.lane === 'cl' && e.beat === 15.5));
});

test('locks, missing targets, unsafe amounts, and unchanged settings reject the whole request', () => {
  for (const keep of [['instruments'],['harmony']])
    assert.throws(() => automateSection(project,{...change,keep}), /Unlock/);
  assert.throws(() => automateSection(project,{...change,part:'drums',keep:['groove']}), /groove/);
  assert.throws(() => automateSection(project,{...change,part:'missing'}), /part/);
  assert.throws(() => automateSection(project,{...change,section:2}), /section/);
  for (const parameter of ['__proto__','constructor','pitch'])
    assert.throws(() => automateSection(project,{...change,parameter}), /Choose/);
  for (const start of [NaN,Infinity,-101,101,'1',null])
    assert.throws(() => automateSection(project,{...change,start}), /both values/);
  assert.throws(() => automateSection(project,{...change,start:0,end:0}), /different/);
  assert.equal(project.score,score);
});

test('the volume ramp reaches the renderer, with comparable opening and a quieter finish', () => {
  const plain = createProject('v19/tempo=120/human=0/auto=off/drums:k909.rev0.dly0/A=bars:1;drums.k:x.x.x.x.');
  const soft = automateSection(plain,{section:0,part:'drums',parameter:'vol',start:0,end:-30});
  const rate = 24000;
  function energy(song) {
    const [left] = createRenderer(performanceFor(song.score),{rate,tail:0}).render(rate*2);
    return [0,1.5].map(t => left.subarray(t*rate,(t+.1)*rate).reduce((sum,s) => sum + s*s,0));
  }
  const [a,b] = energy(plain), [c,d] = energy(soft);
  assert.ok(c > .5*a && c <= 1.2*a);
  assert.ok(b > 0 && d < .1*b);
});
