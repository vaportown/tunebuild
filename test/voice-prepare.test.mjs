// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {createVoices, planSpeech} from '../src/voice.mjs';
import {renderer} from '../src/voice-prepare.mjs';

function workers(t) {
  const state = {starts: 0, stops: 0, sent: []};
  t.mock.timers.enable({apis: ['setTimeout']});
  globalThis.location = {origin: 'null'}; // Same origin as the test's file URL.
  globalThis.Worker = class {
    constructor() {
      state.starts++;
      if (state.refusal) throw state.refusal;
      state.worker = this;
    }
    postMessage(data) { state.sent.push(data); }
    terminate() { state.stops++; }
  };
  t.after(() => { delete globalThis.Worker; delete globalThis.location; });
  return state;
}

test('stopping four parts with one signal never starts a cancelled worker', async t => {
  const state = workers(t);
  const voices = await createVoices({audioWorklet: {addModule: async () => {}}});
  const score = planSpeech('Hello.');
  const controller = new AbortController();
  const parts = Array.from({length: 4}, () => voices.prepare(score, {signal: controller.signal}));
  state.refusal = new Error('No more workers.');
  controller.abort();
  for (const part of await Promise.allSettled(parts)) {
    assert.equal(part.status, 'rejected');
    assert.equal(part.reason, controller.signal.reason);
  }
  assert.equal(state.starts, 1);
  assert.equal(state.stops, 1);
  assert.equal(state.sent.length, 1);
});

test('a burst of individual stops leaves the next part and its worker usable', async t => {
  const state = workers(t), render = renderer();
  const stops = Array.from({length: 23}, () => new AbortController());
  const jobs = stops.map(({signal}, i) => render(i, signal));
  const next = render(23);
  for (const [index, stop] of stops.entries()) stop.abort(index);
  const cancelled = await Promise.allSettled(jobs);
  assert.ok(cancelled.every((r, i) => r.status === 'rejected' && r.reason === stops[i].signal.reason));
  assert.deepEqual(state.sent, [0, 23]);
  assert.equal(state.starts, 2);
  state.worker.onmessage({data: {pcm: 23}});
  assert.equal(await next, 23);
  t.mock.timers.tick(30000);
  assert.equal(state.stops, 2);
});

test('successful parts share one worker in order, including after an idle pause', async t => {
  const state = workers(t), render = renderer();
  const jobs = [render(1), render(2), render(3)];
  for (const id of [1, 2, 3]) {
    assert.equal(state.sent.length, id);
    state.worker.onmessage({data: {pcm: id}});
    await jobs[id - 1];
  }
  t.mock.timers.tick(29000);
  const last = render(4);
  t.mock.timers.tick(2000);
  assert.equal(state.stops, 0);
  state.worker.onmessage({data: {pcm: 4}});
  assert.deepEqual(await Promise.all([...jobs, last]), [1, 2, 3, 4]);
  assert.deepEqual(state.sent, [1, 2, 3, 4]);
  assert.equal(state.starts, 1);
  t.mock.timers.tick(30000);
  assert.equal(state.stops, 1);
});

test('synchronous worker refusals settle a long queue and a later retry succeeds', async t => {
  const state = workers(t), render = renderer();
  const jobs = Promise.allSettled(Array.from({length: 8192}, (_, i) => render(i)));
  state.refusal = new Error('No more workers.');
  state.worker.onerror({message: 'Interrupted.'});
  const [first, ...rest] = await jobs;
  assert.match(first.reason.message, /Interrupted/);
  assert.ok(rest.every(r => r.status === 'rejected' && r.reason === state.refusal));
  state.refusal = null;
  const retry = render('retry');
  state.worker.onmessage({data: {pcm: 42}});
  assert.equal(await retry, 42);
  assert.deepEqual(state.sent, [0, 'retry']);
  t.mock.timers.tick(30000);
  assert.equal(state.stops, 2);
});
