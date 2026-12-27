// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {compileSheetDetailed as fromRoot} from 'tunebuild';
import {compileSheet, compileSheetDetailed} from 'tunebuild/sheet';
import {perform, parseTrack} from 'vapor-music/track';

const input = (...rows) => ['Example', 'lofi 80 C', 'b:sub', ...rows].join('\n');
const seed = 17;

test('a matching count preserves the permissive result and seed', () => {
  const sheet = input('verse 4 5 b');
  const {changes, ...original} = compileSheetDetailed(sheet, {seed});
  assert.deepEqual(changes, []);
  assert.deepEqual(original, compileSheet(sheet, {seed}));
  assert.deepEqual(fromRoot(sheet, {seed}), {...original, changes});
});

test('a correction points at the physical line across comments, blank lines, and skipped instructions', () => {
  const sheet = '// header\r\n\r\n' + input('verse 4 5 b', 'skip 4 5 b', '// comment', 'verse 33 5 b').replaceAll('\n', '\r\n');
  const {changes, problems} = compileSheetDetailed(sheet, {seed});
  assert.deepEqual(changes, [{line: 9, field: 'bars', requested: 33, applied: 32}]);
  assert.deepEqual(problems.map(p => p.line), [7]);
});

test('the report distinguishes omitted, misplaced, and incomplete counts', () => {
  const {changes} = compileSheetDetailed(input('verse b', 'verse b 4', 'verse 4'));
  assert.deepEqual(changes, [
    {line: 4, field: 'bars', requested: null, applied: 8},
    {line: 5, field: 'syntax', reason: 'misplaced-bars'},
    {line: 6, field: 'syntax', reason: 'incomplete-section'},
  ]);
});

test('a dropped row is distinct from a shortened section', () => {
  const {changes} = compileSheetDetailed(input(...Array(15).fill('verse 4 5 b')));
  assert.deepEqual(changes, [{line: 18, field: 'section', requested: 4, applied: null}]);
});

test('duration corrections use the section lengths in the final score', () => {
  const sheet = input(...Array(10).fill('verse 32 5 b'));
  const {score, changes} = compileSheetDetailed(sheet, {seed});
  const sections = perform(parseTrack(score)).sections;
  assert.equal(changes.length, 10);
  assert.deepEqual(changes, sections.map(({bars}, i) => ({line: 4 + i, field: 'bars', requested: 32, applied: bars})));
});

test('input limits and unknown words behave as in compileSheet', () => {
  assert.throws(() => compileSheetDetailed('x'.repeat(4097)), RangeError);
  assert.throws(() => compileSheetDetailed('Only a title'), /Add a section/);
  assert.throws(() => compileSheetDetailed(null), TypeError);
  const result = compileSheetDetailed(input('verse 1 5 b unknown'));
  assert.deepEqual(result.changes, [{line: 4, field: 'bars', requested: 1, applied: 2}]);
  assert.deepEqual(result.problems.map(p => [p.line, p.word]), [[4, 'unknown']]);
});

test('use the host playback check once and report what it measures', () => {
  let passes = 0;
  const {changes} = compileSheetDetailed(input('verse 4 5 b'), {measure: ({score, problems}) => {
    passes++;
    assert.deepEqual(problems, []);
    assert.ok(score.startsWith('v19.'));
    return [{bars: 3}];
  }});
  assert.equal(passes, 1);
  assert.deepEqual(changes, [{line: 4, field: 'bars', requested: 4, applied: 3}]);
  const stopped = new Error('stopped');
  assert.throws(() => compileSheetDetailed(input('verse 4 5 b'), {measure() { throw stopped; }}), e => e === stopped);
});

test('an unsafe count keeps the original digits', () => {
  const digits = '9'.repeat(400);
  const {changes} = compileSheetDetailed(input('verse ' + digits + ' 5 b'));
  assert.equal(changes[0].requested, digits);
});
