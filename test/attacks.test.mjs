// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {performanceFor} from 'vapor-music/check';
import {compose} from 'vapor-music/compose';
import {attackAtEvent, createAttackReader, editAttack, inspectAttacks, transferPhrase, validateLinks} from '../src/attacks.mjs';

const original = 'v19.Second-Pass/tempo=120/key=Dm/human=0/auto=off/drums:k909/bass:sub/keys:epiano/A=chords:Dm9,Gm7;drums:~house;bass:~pump;keys:~stabs/form=A.A';
const clap = {part:'drums',lane:'c',bar:4,step:13,offset:24,velocity:48};
const events = score => performanceFor(score).events;
const notes = score => events(score).filter(e => !e.lane);

test('picking a chord note respects the written voice and occurrence, including relative fingers', () => {
  const score = 'v19/human=0/auto=off/p:epiano/A=chords:C;p:G4+E4+C4./form=A.A';
  const chosen = events(score).find(e => e.pitch === 60 && e.section === 1);
  const address = attackAtEvent(score,{...chosen});
  assert.deepEqual(address,{part:'p',bar:2,step:1,voice:2});
  const edited = editAttack(score,{...address,pitch:'D4'});
  assert.deepEqual(notes(edited.score).map(e => e.pitch),[60,64,67,62,64,67]);
  const finger = events(original).find(e => e.pitch === 58 && e.part === 2 && e.beat === 12);
  assert.deepEqual(attackAtEvent(original,finger),{part:'keys',bar:4,step:1,voice:1});
  const unison = score.replace('G4+E4+C4','C4+C4');
  assert.throws(() => attackAtEvent(unison,events(unison)[0]),/Several notes/);
  assert.throws(() => attackAtEvent(score,{...chosen,t:chosen.t+.001}),RangeError);
});

test('picking a delayed kit stroke, roll, or flam follows its written beat', () => {
  const delayed = editAttack(original,clap);
  const hit = events(delayed.score).find(e => e.offset === 24);
  assert.deepEqual(attackAtEvent(delayed.score,hit),{part:'drums',bar:4,lane:'c',step:13,voice:0});
  const score = 'v19/human=8/d:kit/A=bars:1;d.s:.rft';
  assert.deepEqual(events(score).map(e => attackAtEvent(score,e).step),[2,2,3,3,4,4,4]);
});

test('fills and generated drum builds have no selectable address, even atop a written snare', () => {
  const score = 'v19/human=0/auto=off/d:kit/A=bars:1;d.s:xxxxxxxx;d.k:xxxx;into:build';
  const snare = events(score).find(e => e.lane === 's' && e.beat === 0);
  assert.throws(() => attackAtEvent(score,snare),/fill or transition/);
  const read = createAttackReader(), address = {part:'d',lane:'k',bar:1};
  const before = read(score,address);
  const kick = events(score).find(e => e.lane === 'k' && e.beat === 0);
  assert.deepEqual(attackAtEvent(score,kick),{part:'d',lane:'k',bar:1,step:1,voice:0});
  assert.deepEqual(read(score,address),before);
  const fill = score.replace('build','fill');
  const hit = events(fill).find(e => e.lane !== 'k' && e.beat > 2);
  assert.throws(() => attackAtEvent(fill,hit),/fill or transition/);
  assert.throws(() => attackAtEvent(fill,events(fill).at(-1)),/fill or transition/);
});

test('written beats, individual passes, and linked patterns select different attacks', () => {
  const {cells,steps,linked} = inspectAttacks(original,clap);
  assert.equal(steps,16);
  assert.deepEqual(cells.filter(c => !c.rest).map(c => [c.step,c.at,c.velocity]), [[5,.25,94],[13,.75,94]]);
  assert.deepEqual(linked,[1,2,3,4]);
  const before = events(original);
  for (const [scope,bars] of [['hit',[4]],['passes',[2,4]],['section',[3,4]],['linked',[1,2,3,4]]]) {
    const result = editAttack(original,{...clap,scope});
    assert.equal(result.changed,bars.length);
    assert.deepEqual(result.bars,bars);
    assert.deepEqual(result.masked,[]);
    const next = events(result.score);
    assert.deepEqual(next.filter(e => !e.offset),before.filter(e => e.lane !== 'c' || !bars.includes((e.beat+1)/4)));
    assert.equal(next.filter(e => e.offset === 24 && e.velocity === 48).length,bars.length);
    assert.equal(next.findLast(e => e.lane === 'c').t,7.524);
  }
});

test('an earlier manual edit remains local and untouched positions stay linked on reopen', () => {
  const take = editAttack(original,clap);
  const links = validateLinks(take.score, JSON.parse(JSON.stringify(take.links)));
  const shared = {...clap,scope:'linked',links,bar:1,offset:0,velocity:99};
  const next = editAttack(take.score,shared);
  assert.deepEqual(next.bars,[1,2,3]);
  assert.equal(events(next.score).findLast(e => e.lane === 'c').velocity,48);
  const all = editAttack(next.score,{...shared,step:5,links:next.links});
  assert.deepEqual(all.bars,[1,2,3,4]);
  assert.deepEqual(inspectAttacks(all.score,{...clap,links:all.links}).linked,[4]);
  assert.throws(() => validateLinks(take.score,[{part:'drums',lane:'c',bar:4,source:1,except:[]}]),/disagree/);
});

test('a fill masks two of the 56 linked positions in the generated techno arrangement', () => {
  const score = compose({style:'techno',seed:1}).text;
  const target = {...clap,bar:80};
  assert.equal(editAttack(score,target).changed,1);
  assert.equal(editAttack(score,{...target,scope:'section'}).changed,24);
  const all = editAttack(score,{...target,scope:'linked'});
  assert.equal(all.changed,54);
  assert.deepEqual(all.masked,[16,48]);
  assert.throws(() => editAttack(score,{...target,bar:48}),/fill/);
});

test('insertion restores later human timing and refuses to move other claps in the selected bar', () => {
  const text = original.replace('human=0','human=12');
  const request = {part:'drums',lane:'clap',bar:1,action:'insert'};
  const next = editAttack(text,{...request,step:16});
  assert.equal(next.changed,1);
  assert.match(next.score,/drums\.timing:c\.2\.2/);
  assert.deepEqual(events(next.score).filter(e => !(e.lane === 'c' && e.beat === 3.75)),events(text));
  assert.throws(() => editAttack(text,{...request,step:1}),/another note in bar 1/);
  assert.throws(() => editAttack(text,{...request,step:9}),/another note in bar 1/);
});

test('a triplet, duplet, or flam changes the attack group and preserves the neighboring subdivisions', () => {
  const source = 'v19/human=0/d:k909/A=bars:2;d.h:x-x-_xxx_xx_x---';
  const request = {part:'d',lane:'h',bar:2,step:6};
  const shape = s => inspectAttacks(s,request).cells.map(c => [c.at,c.span]);
  const before = shape(source);
  assert.equal(before.length,13);
  assert.ok(Math.abs(before[5][0]-1/3) < 1e-10);
  for (const [articulation,n] of [['roll',2],['triplet',3],['flam',2]]) {
    const result = editAttack(source,{...request,articulation});
    assert.deepEqual(shape(result.score),before);
    assert.equal(events(result.score).length-events(source).length,n-1);
    assert.equal(result.changed,n);
  }
});

test('changing one chord finger leaves its neighbors intact, including the held notes', () => {
  const song = 'v19/human=0/p:epiano/A=chords:C,F;p:C4+E4+G4---.A4..';
  const finger = {part:'p',bar:1,step:1,voice:1};
  const grid = inspectAttacks(song,finger);
  assert.deepEqual(grid.cells.slice(0,3).map(c => [c.voice,c.pitch,c.length]),[[0,'C4',4],[1,'E4',4],[2,'G4',4]]);
  assert.ok(grid.cells[3].hold);
  const result = editAttack(song,{...finger,pitch:'Fs4',offset:-10,velocity:69});
  assert.equal(result.changed,1);
  assert.deepEqual(notes(result.score).filter(e => e.pitch !== 66),notes(song).filter(e => e.beat || e.pitch !== 64));
  assert.throws(() => editAttack(song,{...finger,length:2}),/chord shares/);
  assert.throws(() => editAttack(song,{...finger,step:3,voice:0,action:'insert',pitch:'C5'}),/held note/);
});

test('note entry, deletion, and duration follow the written grid even through a saved repeat', () => {
  const song = 'v19/human=0/p:epiano/A=chords:C,F;p:C4...D4...';
  const address = {part:'p',bar:2,step:1};
  const result = editAttack(song,{...address,length:3});
  assert.ok(Math.abs(notes(result.score)[2].d - 3*notes(song)[2].d) < 1e-9);
  assert.equal(inspectAttacks(result.score,address).cells[0].length,3);
  const added = editAttack(result.score,{...address,links:result.links,step:7,action:'insert',pitch:'Db4',length:2});
  assert.equal(notes(added.score).length,5);
  const removed = editAttack(added.score,{...address,links:added.links,step:7,action:'remove'});
  assert.deepEqual(notes(removed.score),notes(result.score));
});

test('a transfer can copy touch, timing, or both without moving pitches or rewriting the source take', () => {
  const score = 'v19/human=0/p:piano/d:kit/A=chords:C;p:C4.E4.;d.s:v111l12x---v045e08x---';
  const req = {part:'p',bar:1,from:{part:'d',lane:'s',bar:1}};
  for (const mode of ['accents','timing','feel']) {
    const next = transferPhrase(score,{...req,mode});
    assert.deepEqual(notes(next.score).map(e => e.pitch),[60,64]);
    assert.deepEqual(notes(next.score).map(e => e.velocity),mode === 'timing' ? [undefined,undefined] : [111,45]);
    assert.deepEqual(notes(next.score).map(e => e.offset),mode === 'accents' ? [undefined,undefined] : [12,-8]);
    assert.deepEqual(events(next.score).filter(e => e.lane),events(score).filter(e => e.lane));
  }
  const different = transferPhrase(score,{...req,mode:'copy',from:{part:'p',bar:1,score:score.replace('C4.E4.','F4.G4.')}});
  assert.deepEqual(notes(different.score).map(e => e.pitch),[65,67]);
  assert.throws(() => transferPhrase(score,{...req,mode:'feel',from:{...req.from,score:score.replace('v045e08x','-')}}),/same number/);
});

test('a saved link changes the next edit. A copy with the same music stays independent', () => {
  const text = 'v19/human=0/d:kit/A=bars:2;d.h:x.x.,xx..';
  const req = {part:'d',lane:'h',bar:2,from:{part:'d',lane:'h',bar:1}};
  const linked = transferPhrase(text,{...req,mode:'link'});
  const copy = transferPhrase(text,{...req,mode:'copy'});
  assert.equal(linked.score,copy.score);
  const edit = {part:'d',lane:'h',bar:1,step:3,scope:'linked',velocity:35};
  assert.deepEqual(editAttack(linked.score,{...edit,links:linked.links}).bars,[1,2]);
  assert.deepEqual(editAttack(copy.score,{...edit,links:copy.links}).bars,[1]);
});

test('a timing transfer detaches only the changed steps of linked and repeated bars', () => {
  const text = 'v19/human=0/d:kit/A=bars:4;d.h:x.x.,xx..,xx..,l12x.x.';
  const addr = {part:'d',lane:'h'};
  const first = transferPhrase(text,{...addr,bar:2,mode:'link',from:{...addr,bar:1}});
  const chain = transferPhrase(first.score,{...addr,bar:3,mode:'link',from:{...addr,bar:2},links:first.links});
  const timed = transferPhrase(chain.score,{...addr,bar:2,mode:'timing',from:{...addr,bar:4},links:chain.links});
  assert.equal(timed.changed,1);
  const edit = {...addr,bar:1,step:3,scope:'linked',velocity:57};
  assert.deepEqual(editAttack(timed.score,{...edit,links:timed.links}).bars,[1,2,3]);
  assert.deepEqual(inspectAttacks(timed.score,{...addr,bar:2,step:1,links:timed.links}).linked,[2]);
  const repeated = text.replace('x.x.,xx..,xx..,l12x.x.','x.x.');
  const pass = transferPhrase(repeated,{...addr,bar:2,mode:'timing',from:{...addr,bar:4,score:text}});
  assert.deepEqual(editAttack(pass.score,{...edit,links:pass.links}).bars,[1,2,3,4]);
});

test('whole phrases use the effective frame from the clip, scene, part, and instrument', () => {
  const score = 'v19/human=0/keys:epiano/bass:sub/A=chords:Am7;keys:x.x.;bass:1.5.';
  const dst = {part:'bass',bar:1};
  assert.throws(() => transferPhrase(score,{...dst,mode:'copy',from:{part:'keys',bar:1}}),/pitch frame/);
  const copy = transferPhrase(score,{...dst,mode:'copy',from:{...dst,score:score.replace('1.5.','R1.3.')}});
  assert.equal(copy.changed,1);
  const sections = 'v19/human=0/bass:sub/A=chords:C;bass:1.5./B=A;bass.frame:K';
  assert.throws(() => transferPhrase(sections,{...dst,bar:2,mode:'link',from:dst}),/pitch frame/);
  assert.throws(() => validateLinks(sections,[{...dst,bar:2,source:1,except:[]}]),/disagree/);
});

test('clearing an offset after a downstroke keeps both attacks', () => {
  const score = 'v19/human=0/keys:epiano/d:kit/A=chords:Am7;keys:Dl023;d.h:xx';
  const next = transferPhrase(score,{part:'keys',bar:1,mode:'timing',from:{part:'d',lane:'h',bar:1}});
  assert.equal(next.changed,1);
  assert.deepEqual(notes(next.score).map(e => [e.beat,e.pitch]),notes(score).map(e => [e.beat,e.pitch]));
  assert.equal(notes(next.score).at(-1).offset,undefined);
});

test('refuse invalid inputs and edits that violate protected layers', () => {
  for (const patch of [{bar:0},{bar:5},{step:17},{voice:1},{velocity:128},{offset:100},{offset:-100},{action:'clear'},{scope:'some'},{lane:'other'},{keep:['groove']}]) {
    assert.throws(() => editAttack(original,{...clap,...patch}),RangeError);
  }
  for (const pitch of ['A4+G4','3,2','A4;drums:.','C4/A=bars:2','<x>']) {
    assert.throws(() => editAttack(original,{part:'bass',bar:1,step:2,pitch}),RangeError);
  }
  assert.throws(() => transferPhrase(original,{part:'bass',bar:1,from:{part:'bass',bar:2},mode:'link',keep:['harmony']}),/Unlock/);
  assert.throws(() => validateLinks(original,[{part:'drums',lane:'c',bar:2,source:2,except:[]}]),/distinct/);
});

test('a voiced shorthand chord exposes relative fingers and preserves the other 151 notes', () => {
  const address = {part:'keys',bar:4,step:1,voice:1};
  const read = createAttackReader();
  read(original,clap);
  const selected = read(original,address).cells.filter(c => c.step === 1);
  assert.deepEqual(read(original,address),inspectAttacks(original,address));
  assert.deepEqual(selected.map(c => c.pitch),['1','2','3','4']);
  const result = editAttack(original,{...address,velocity:72});
  assert.equal(result.changed,1);
  assert.equal(events(result.score).find(e => e.velocity === 72).pitch,58);
  const outside = s => events(s).filter(e => !(e.part === 2 && e.beat === 12 && e.pitch === 58));
  assert.equal(outside(original).length,151);
  assert.deepEqual(outside(result.score),outside(original));
});

test('a pattern rotation, simultaneous local exception, and linked edit survive a portable project', async () => {
  const {applyAttack,createProject,setPattern,serializeProject,openProject,directEdit} = await import('../src/edits.mjs');
  const take = applyAttack(createProject(original),clap).project;
  const rhythm = setPattern(take,{part:'drums',lane:'cl',id:'p1',from:1,to:4,hits:3,steps:7});
  const rest = directEdit(rhythm,'keep the last eighth of bar 4 silent on the clave').project;
  const rotated = directEdit(rest,'rotate the clave one step later').project;
  const saved = openProject(serializeProject(rotated));
  assert.deepEqual(saved.links,take.links);
  const shared = applyAttack(saved,{...clap,bar:1,velocity:85,scope:'linked'});
  assert.deepEqual(shared.bars,[1,2,3]);
  const reset = directEdit(shared.project,'rotate it one step earlier').project;
  assert.equal(events(reset.score).length,165);
  assert.deepEqual(events(reset.score).filter(e => e.lane === 'cl'),events(rest.score).filter(e => e.lane === 'cl'));
  const c = events(reset.score).filter(e => e.lane === 'c' && e.offset === 24);
  assert.deepEqual(c.map(e => e.velocity),[85,85,85,48]);
  assert.deepEqual(notes(reset.score),notes(original));
  assert.throws(() => openProject({...saved,links:[{part:'drums',lane:'c',bar:4,source:1,except:[]}]}),/disagree/);
});
