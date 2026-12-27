import {test} from 'node:test';
import assert from 'node:assert/strict';
import {perform, parseTrack} from 'vapor-music/track';
import {applyAttack, createProject, directEdit, openProject, serializeProject, setPattern} from '../src/edits.mjs';

const text = 'v19.Second-Pass/tempo=120/key=Dm/human=0/auto=off/drums:k909/bass:sub/keys:epiano/A=chords:Dm9,Gm7;drums:~house;bass:~pump;keys:~stabs/form=A.A';
const notes = p => perform(parseTrack(p.score)).events;

test('a precise local direction, two cycles, and a dormant rest survive the next edit', () => {
  const original = createProject(text);
  const result = directEdit(original, 'Delay the last clap in bar 4 by 24 ms and set velocity to 48');
  const changed = notes(result.project).filter(e => e.offset);
  assert.equal(changed.length, 1);
  assert.equal(changed[0].velocity, 48);
  assert.equal(changed[0].t, 7.524);
  const clave = directEdit(result.project, 'add a 3-in-7 clave').project;
  assert.equal(notes(clave).length, 166);
  const rest = directEdit(clave, 'keep the last eighth of bar 4 silent on the clave').project;
  const moved = directEdit(rest, 'rotate the clave one step later').project;
  const back = directEdit(openProject(serializeProject(moved)), 'rotate it one step earlier').project;
  assert.deepEqual(notes(rest), notes(back));
  assert.equal(notes(back).length, 165);
  assert.deepEqual(notes(back).filter(e => e.lane !== 'cl'), notes(result.project));
  const other = directEdit(back, 'Give me a different bass line under the same drums and melody', {keep:['groove','melody']});
  assert.equal(other.kind,'variation');
  assert.deepEqual(other.project.rules,back.rules);
  const backing = p => notes(p).filter(e => e.part !== 1);
  assert.deepEqual(backing(other.project),backing(back));
  assert.notDeepEqual(notes(other.project),notes(back));
  assert.throws(() => directEdit(back, 'vary the bass', {keep:['harmony']}));
  assert.equal(directEdit(back, 'vary the melody under the same drums and melody'),null);
  assert.equal(directEdit(back, 'change the bass and the drums'),null);
  assert.equal(text, original.score);
});

test('local requests are atomic and respect locks and ambiguous patterns', () => {
  const p = createProject(text);
  assert.equal(directEdit(p, 'delay the last clap in bar 4 by 24 ms and add a bridge'), null);
  assert.equal(directEdit(p, 'add a 3-in-7 clave then delete the bass'), null);
  assert.throws(() => directEdit(p, 'add a 5-in-13 shaker', {keep:['groove']}));
  assert.throws(() => directEdit(p, 'add a 10-in-7 clave'));
  assert.throws(() => directEdit(p, 'set the last clap in bar 4 to velocity 48', {keep:['groove']}));
  const one = directEdit(p, 'add a euclidean cowbell 3 in 7 fit one bar').project;
  assert.equal(notes(one).length, 164);
  const two = directEdit(one, 'add 5 hits in 13 steps on shaker').project;
  assert.throws(() => directEdit(two, 'rotate it 2 steps'));
  assert.equal(directEdit(two, 'rotate it 2 steps', {ruleId: two.rules[0].id}).project.rules.length, 2);
});

test('a relative move adds to the written offset, and accents preserve the pulse', () => {
  const shifted = directEdit(text,'delay the first clap in bar 1 by 12 ms').project;
  const again = directEdit(shifted,'delay the first clap in bar 1 by 24 ms').project;
  assert.equal(notes(again).find(e => e.offset).offset,36);
  const hats = 'v19.Hats/tempo=120/human=0/auto=off/drums:k909/A=bars:1;drums.h:xxxxxxxx';
  const accent = directEdit(hats,'accent 3 in 8 on hi hats');
  assert.equal(accent.rule.mode,'accent');
  assert.deepEqual(notes(accent.project).map(e => e.t),notes(createProject(hats)).map(e => e.t));
});

test('a silent eighth covers every subdivision and refuses accents or a partial slot', () => {
  const accent = directEdit(text,'accent 3 in 8 on hi hats').project;
  const first = 'keep the first eighth of bar 1 silent';
  const last = 'keep the last eighth of bar 1 silent';
  assert.throws(() => directEdit(accent,first),/accent/i);
  const seven = directEdit(text,'add a 3 in 7 clave fit one bar').project;
  assert.throws(() => directEdit(seven,first),/eighth/i);
  const sixteen = directEdit(text,'add a 16 in 16 clave fit one bar').project;
  const quiet = directEdit(directEdit(sixteen,last).project,first).project;
  assert.deepEqual(quiet.rules[0].overrides.map(pin => pin.at),[0,1/16,14/16,15/16]);
  const reopened = directEdit(openProject(serializeProject(quiet)),'rotate it one step').project;
  const beats = notes(reopened).filter(e => e.lane === 'cl').map(e => e.beat);
  assert.deepEqual(beats.filter(b => b < 4),Array.from({length:12},(_,i) => .5+i/4));
  assert.equal(beats.filter(b => b >= 4).length,48);
});

test('imported pattern IDs cannot cause a new rule to overwrite another drum voice', () => {
  const id = 'p9007199254740992';
  const input = setPattern(createProject(text),{id,part:'drums',lane:'cl',from:1,to:4,hits:3,steps:7});
  const next = directEdit(JSON.parse(serializeProject(input)),'add a 2-in-5 shaker').project;
  assert.equal(next.rules.length,2);
  assert.deepEqual(next.rules[0],input.rules[0]);
  assert.deepEqual(notes(next).filter(e => e.lane !== 'sh'),notes(input));
  const invalid = {...input,version:2};
  assert.throws(() => directEdit(invalid,'rotate it one step'),/version 1/);
  assert.throws(() => applyAttack(invalid,{part:'missing',bar:1,step:1}),/version 1/);
});
