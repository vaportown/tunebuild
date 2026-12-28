// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createProject, directEdit, encodeProjectFile, decodeProjectFile, restoreSnapshot, openProject, serializeProject,
  validateLinks, createAttackReader, rebaseProject, setPattern, patternGrid
} from '../src/edits.mjs';

const score = 'v19/tempo=120/human=0/d:kit/A=bars:2;d.c:..x./form=A.A';
const format = 'tunebuild/project-1';
const keep = ['melody','instruments'];
const from = 'studio/second-pass/first-take';
const base = createProject(score);
const file = {format,project:base,keep,from};
const decode = (f,recover=false) => decodeProjectFile(JSON.stringify(f),{recover});

test('reject missing link steps before a save can turn them into nulls', () => {
  const link = {part:'d',lane:'c',bar:2,source:1,except:Object.freeze([3,1])};
  const project = rebaseProject(base,score,[link]);
  const saved = encodeProjectFile(project,{keep,from});
  const read = createAttackReader();
  const inspect = links => read(score,{part:'d',lane:'c',bar:2,links});
  const before = inspect(project.links);
  assert.deepEqual(project.links[0].except,[1,3]);
  assert.deepEqual(link.except,[3,1]);
  for (const except of [[1,,3], Array(1), [1,null,3], [1,1], [0], [5]]) {
    const links = [{...link,except}];
    assert.throws(() => validateLinks(score,links),RangeError);
    assert.throws(() => inspect(links),RangeError);
    assert.throws(() => rebaseProject(project,score,links),RangeError);
    assert.throws(() => encodeProjectFile({...project,links}),RangeError);
    assert.throws(() => serializeProject({...project,links}),RangeError);
  }
  assert.deepEqual(inspect(project.links),before);
  assert.deepEqual(decodeProjectFile(saved),{project,keep,from});
  assert.equal(encodeProjectFile(project,{keep,from}),saved);
});

test('a hole in the link list fails the same check as an explicit missing link', () => {
  for (const links of [Array(1), [undefined], [null]]) {
    assert.throws(() => validateLinks(score,links),RangeError);
    assert.throws(() => openProject({...base,links}),RangeError);
  }
});

test('a missing override cannot replace a saved pattern or discard its pins on reopen', () => {
  const rest = {bar:4,at:7/8,value:'rest'};
  const rule = {id:'clave',part:'d',lane:'cl',from:1,to:4,hits:3,steps:7,overrides:[rest]};
  const project = setPattern(base,rule);
  const saved = encodeProjectFile(project,{keep,from});
  for (const overrides of [Array(1), [,rest], [rest,,], [null], [undefined]]) {
    const candidate = {...project.rules[0],overrides};
    assert.throws(() => setPattern(project,candidate),RangeError);
    assert.throws(() => patternGrid(candidate,score),RangeError);
    assert.throws(() => encodeProjectFile({...project,rules:[candidate]}),RangeError);
  }
  assert.deepEqual(project.rules[0].overrides,[rest]);
  assert.deepEqual(openProject(serializeProject(project)),project);
  assert.deepEqual(decodeProjectFile(saved),{project,keep,from});
  assert.equal(encodeProjectFile(project,{keep,from}),saved);
});

test('a shelf snapshot restores only rules that reproduce its separately saved score', () => {
  const changed = directEdit(base,'delay the last clap in bar 4 by 24 ms').project;
  const project = directEdit(changed,'add a 3-in-7 clave').project;
  const row = JSON.parse(JSON.stringify({score:project.score,project}));
  assert.ok(project.links.length && project.rules.length);
  assert.deepEqual(restoreSnapshot(row),{project});
  for (const rejected of [base,{...project,version:99}]) {
    const stale = {...row,project:rejected};
    assert.throws(() => restoreSnapshot(stale), RangeError);
    assert.deepEqual(restoreSnapshot(stale,{recover:true}),{score:row.score,recovered:true});
    assert.equal(stale.project,rejected);
  }
  for (const bad of ['broken',score.replace('..x.','....')]) {
    assert.throws(() => restoreSnapshot({...row,score:bad},{recover:true}), RangeError);
  }
});

test('the client format round-trips an edited take, locks, a local exception, and a dormant rest', () => {
  const changed = directEdit(base,'delay the last clap in bar 4 by 24 ms').project;
  const beat = directEdit(changed,'add a 3-in-7 clave').project;
  const rotated = directEdit(beat,'rotate it one step later').project;
  const project = directEdit(rotated,'keep the last eighth of bar 4 silent').project;
  assert.equal(project.score,rotated.score);
  assert.ok(project.links.length);
  const content = encodeProjectFile(project,{keep,from});
  assert.equal(content,JSON.stringify({format,project,keep,from}));
  // The score alone cannot establish whether a dormant rest or a link
  // was present. Never silently treat missing file fields as defaults.
  for (const key of ['links','rotate','every','mode','clock','overrides']) {
    const broken = JSON.parse(content);
    delete (key === 'links' ? broken.project : broken.project.rules[0])[key];
    assert.throws(() => decode(broken), RangeError, key);
    assert.deepEqual(decode(broken,true),{score:project.score,keep,from,recovered:true});
  }
  const loaded = decodeProjectFile(content);
  assert.deepEqual(loaded,{project,keep,from});
  assert.equal(encodeProjectFile(loaded.project,loaded),content);
  const moved = directEdit(loaded.project,'rotate it one step earlier').project;
  assert.notEqual(moved.score,beat.score);
  assert.deepEqual(moved.links,changed.links);
  assert.deepEqual(moved.rules[0].overrides,[{bar:4,at:7/8,value:'rest'}]);
  assert.deepEqual(decodeProjectFile(encodeProjectFile(base)),{project:base,keep:[],from:null});
});

test('an intact file with stale editing data can recover the playable score only on request', () => {
  for (const change of [{version:2},{base:score.replace('120','110')},{rules:[null]},
    {links:[{part:'d',lane:'c',bar:2,source:42,except:[]}]}]) {
    const broken = {...file,project:{...base,...change}};
    assert.throws(() => decode(broken));
    assert.throws(() => decode(broken,'yes'));
    assert.deepEqual(decode(broken,true),{score,keep,from,recovered:true});
  }
  assert.throws(() => encodeProjectFile({...base,score:score.replace('120','110')}));
});

test('recovery never accepts a malformed envelope, corrupt JSON, or an unplayable snapshot', () => {
  for (const f of [null, [], base, {...file,format:'tunebuild/project-2'}, {...file,project:null},
    {...file,project:JSON.stringify(base)}, {...file,project:{}}, {...file,other:true},
    {...file,from:undefined}, {...file,keep:undefined}]) assert.throws(() => decode(f,true),RangeError);
  for (const content of [file,'{','',123,undefined]) assert.throws(() => decodeProjectFile(content,{recover:true}),RangeError);
  for (const bad of ['broken',score.replace('..x.','....'),score.replace('120','500'),score+'x'.repeat(65536)]) {
    assert.throws(() => decode({...file,project:{...base,score:bad}},true),RangeError);
  }
});

test('metadata and UTF-8 byte limits apply before editing or recovery', () => {
  for (const meta of [{keep:null},{keep:'groove'},{keep:['groove','groove']},{keep:['other']},
    {keep:['melody','groove','harmony','instruments','other']},{from:42},{from:'../bad/source'},
    {from:'studio/item'},{from:'abc/def/'+'a'.repeat(49)}]) {
    assert.throws(() => encodeProjectFile(base,meta),RangeError);
    assert.throws(() => decode({...file,...meta},true),RangeError);
  }
  const content = JSON.stringify({...file,from:'あ'.repeat(700000)});
  assert.ok(content.length < 2_000_000);
  assert.throws(() => decodeProjectFile(content,{recover:true}),/2 MB/);
  assert.throws(() => decodeProjectFile(' '.repeat(2_000_001)),/2 MB/);
});
