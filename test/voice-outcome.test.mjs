// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {createVoices} from '../src/voice.mjs';

async function start(t) {
  class Node {
    disconnects = 0;
    messages = [];
    port = {postMessage: message => this.messages.push(message)};
    connect() {}
    disconnect() { this.disconnects++; }
  }
  globalThis.AudioWorkletNode = Node;
  t.after(() => { delete globalThis.AudioWorkletNode; });
  const voices = await createVoices({currentTime: 0, audioWorklet: {addModule: async () => {}}});
  const take = voices.speak('Hello.');
  // A queued event can arrive after teardown.
  const {port: {onmessage}, onprocessorerror} = take.node;
  const end = () => onmessage({data: 'ended'});
  const fail = () => onprocessorerror({type: 'processorerror'});
  return {take, end, fail};
}

test('a natural end and a processor failure have distinct outcomes and the same teardown', async t => {
  const first = await start(t);
  first.end();
  first.fail();
  assert.deepEqual(await first.take.outcome, {status: 'completed'});
  assert.equal(await first.take.ended, undefined);
  assert.equal(first.take.playing, false);
  assert.equal(first.take.node.disconnects, 1);
  const second = await start(t);
  second.fail();
  second.end();
  const result = await second.take.outcome;
  assert.equal(result.status, 'failed');
  assert.ok(result.error instanceof Error);
  assert.equal(await second.take.ended, undefined);
  assert.equal(second.take.playing, false);
  assert.equal(second.take.stop(), second.take.ended);
  assert.equal(second.take.node.disconnects, 1);
  assert.deepEqual(second.take.node.messages, []);
});

test('stop wins over a late error and posts one stop for the whole fade', async t => {
  const {take, end, fail} = await start(t);
  assert.equal(take.stop(), take.ended);
  assert.equal(take.stop(), take.ended);
  fail();
  end();
  assert.deepEqual(await take.outcome, {status: 'stopped'});
  assert.equal(await take.ended, undefined);
  assert.deepEqual(take.node.messages, [{stop: true}]);
  assert.equal(take.node.disconnects, 1);
});

test('a stopped processor that never replies releases the node', async t => {
  const {take} = await start(t);
  await take.stop();
  assert.deepEqual(await take.outcome, {status: 'stopped'});
  assert.equal(take.node.disconnects, 1);
});
