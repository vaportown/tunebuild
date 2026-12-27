// SPDX-License-Identifier: MIT
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {compileSheet, interpret, compose} from '../dist/sheet.js';

// Captured at f584b2f before moving the composer out of the build plugin.
// Include the complete decisions and score so a changed seed or plan is visible.
const {requests, sheets} = JSON.parse(readFileSync(new URL('./parity.json', import.meta.url)));
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
test('seed 17 preserves prompt interpretation, plan, and score', () => {
  for (const [prompt, expected] of requests)
    assert.equal(digest([interpret(prompt), compose({prompt, seed: 17})]), expected, prompt);
});
test('seed 17 preserves sheet decisions and score', () => {
  for (const [sheet, expected] of sheets)
    assert.equal(digest(compileSheet(sheet, {seed: 17})), expected, sheet);
});
