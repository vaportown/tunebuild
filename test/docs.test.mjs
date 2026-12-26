import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {test} from 'node:test';
import {compileSheet} from '../dist/sheet.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
test('every sheet in the docs reads without a problem', () => {
  const found = ['README.md', 'docs/sheet.md', 'docs/agent.md'].map(name => [name, read(name).match(/^(?:<tune-player>)?Harbor Lights\n(?:.+\n)+?outro[^<\n]*/m)?.[0].replace('<tune-player>', '')]);
  for (const [name, sheet] of found) { assert.ok(sheet, name); assert.deepEqual(compileSheet(sheet).problems, [], name); }
});
test('the devices, drums, and joins the guide names exist', () => {
  const {problems} = compileSheet('A\nlofi\nb:sub\nverse 8 5 b away ~climax +canon /half >rise');
  assert.deepEqual(problems, []);
});
test('the styles and instruments in the agent prompt exist', () => {
  const text = read('docs/agent.md').replace(/\n/g, ' '), list = key => new RegExp(key + ' include ([^.]+)\\.').exec(text)[1].split(/\s+/);
  for (const style of list('Styles')) assert.deepEqual(compileSheet(`A\n${style}\n-\nverse 4 5`).problems.filter(p => p.word === style), [], style);
  for (const id of list('Instruments')) assert.deepEqual(compileSheet(`A\nlofi\nl:${id}\nverse 4 5 l`).problems, [], id);
});
test('the word lists match the parser', () => { execFileSync(process.execPath, [new URL('../tools/reference.mjs', import.meta.url).pathname, '--check']); });
test('no file names a private path', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], {cwd: new URL('..', import.meta.url), encoding: 'utf8'}).trim().split('\n');
  assert.deepEqual(files.filter(name => /\/Users\//.test(read(name)) && name !== 'test/docs.test.mjs'), []);
});
