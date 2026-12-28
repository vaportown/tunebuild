// SPDX-License-Identifier: MIT
import {startWorker} from './locate.mjs';

// Serialize whole-line renders to bound scratch memory for a choir. Retain
// the compiled weights between lines, including repeated dialogue.
export function renderer() {
  let worker, pending, idle;
  const queue = new Set();
  function pump() {
    if (pending) return;
    clearTimeout(idle);
    if (!queue.size) {
      if (worker) idle = setTimeout(() => { worker.terminate(); worker = null; }, 30000);
      return;
    }
    const job = pending = queue.values().next().value;
    queue.delete(job);
    try {
      worker ??= startWorker('voice-worker', import.meta.url);
      worker.onmessage = ({data}) => finish(job, data.error ? {error: new Error(data.error)} : {pcm: data.pcm});
      worker.onmessageerror = worker.onerror = event => finish(job, {error: new Error(event.message || 'The voice worker failed.')});
      worker.postMessage(job.data);
    } catch (error) { finish(job, {error}); }
  }
  function finish(job, result) {
    const failed = Object.hasOwn(result, 'error'); // An abort reason can be zero or null.
    job.signal?.removeEventListener('abort', job.abort);
    if (job === pending) {
      if (worker) worker.onmessage = worker.onerror = worker.onmessageerror = null;
      if (failed) { worker?.terminate(); worker = null; }
      pending = null;
      // Let every abort listener remove its part before starting another.
      // A worker constructor can also fail synchronously for a whole queue.
      queueMicrotask(pump);
    } else if (!queue.delete(job)) return;
    if (failed) job.reject(result.error);
    else job.resolve(result.pcm);
  }
  return (data, signal) => new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const job = {data: structuredClone(data), signal, resolve, reject};
    job.abort = () => finish(job, {error: signal.reason});
    signal?.addEventListener('abort', job.abort, {once: true});
    queue.add(job);
    if (queue.size === 1) pump();
  });
}
