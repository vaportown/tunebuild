// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createVoices} from '../src/voice.mjs';

test('a context retries interrupted worklet URLs without repeating a load for concurrent callers', async () => {
  const urls = [], failed = new Set(), interruption = new Error('Interrupted');
  const context = {audioWorklet: {async addModule(url) {
    urls.push(url);
    // A worklet can remember the failure for the lifetime of the context.
    if (urls.length <= 3) failed.add(url);
    if (failed.has(url)) throw interruption;
  }}};
  const original = new URL('../src/voice-worklet.js', import.meta.url).href;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const pending = createVoices(context);
    assert.equal(createVoices(context), pending);
    await assert.rejects(pending, error => error === interruption);
    assert.equal(urls.length, attempt);
  }
  const otherURLs = [];
  const other = {audioWorklet: {async addModule(url) { otherURLs.push(url); }}};
  const ready = createVoices(context);
  assert.equal(createVoices(context), ready);
  assert.equal((await ready).context, context);
  assert.equal(createVoices(context), ready);
  assert.equal(urls[0], original);
  assert.equal(urls.length, 4);
  assert.equal(new Set(urls).size, 4);
  assert.ok(urls.every(url => url.split('#')[0] === original));
  assert.equal((await createVoices(other)).context, other);
  assert.deepEqual(otherURLs, [original]);
});

test('the one-file voice releases each inline worklet URL only after its load settles', async () => {
  const live = new Set(), released = [];
  const script = readFileSync(new URL('../dist/voice.global.js', import.meta.url), 'utf8');
  const sdk = runInNewContext(script + '\ntunevoice', {Blob, URL: {
    createObjectURL(blob) {
      assert.equal(blob.type, 'text/javascript');
      const url = 'blob:voice-' + (released.length + 1);
      live.add(url);
      return url;
    },
    revokeObjectURL(url) { released.push(url); live.delete(url); }
  }});
  let load, calls = 0;
  const context = {audioWorklet: {addModule(url) {
    calls++;
    assert.ok(live.has(url));
    if (calls === 1) throw new Error('Refused');
    load = Promise.withResolvers();
    return load.promise;
  }}};
  await assert.rejects(sdk.createVoices(context), /Refused/);
  assert.equal(live.size, 0);
  for (const succeeds of [false, true]) {
    const pending = sdk.createVoices(context);
    assert.equal(sdk.createVoices(context), pending);
    assert.equal(live.size, 1);
    if (succeeds) {
      load.resolve();
      assert.equal((await pending).context, context);
      assert.equal(sdk.createVoices(context), pending);
    } else {
      load.reject(new Error('Interrupted'));
      await assert.rejects(pending, /Interrupted/);
    }
    assert.equal(live.size, 0);
  }
  assert.equal(calls, 3);
  assert.deepEqual(released, ['blob:voice-1', 'blob:voice-2', 'blob:voice-3']);
});
