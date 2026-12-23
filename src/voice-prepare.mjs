// SPDX-License-Identifier: MIT
import {startWorker} from './locate.mjs';

// Serialize whole-line renders to bound scratch memory for a choir. Retain
// the compiled weights between lines, including repeated dialogue.
export function renderer() {
  let worker, pending, idle;
  const queue = [];
  function pump() {
    if (pending || !queue.length) return;
    clearTimeout(idle);
    const job = pending = queue.shift();
    try {
      worker ??= startWorker('voice-worker', import.meta.url);
      worker.onmessage = ({data}) => finish(job, data.error ? new Error(data.error) : null, data.pcm);
      worker.onmessageerror = worker.onerror = event => finish(job, new Error(event.message || 'The voice worker failed.'));
      worker.postMessage(job.data);
    } catch (error) { finish(job, error); }
  }
  function finish(job, error, pcm) {
    job.signal?.removeEventListener('abort', job.abort);
    if (job === pending) {
      if (worker) worker.onmessage = worker.onerror = worker.onmessageerror = null;
      if (error) { worker?.terminate(); worker = null; }
      pending = null;
    } else {
      const i = queue.indexOf(job);
      if (i < 0) return;
      queue.splice(i, 1);
    }
    if (error) job.reject(error);
    else job.resolve(pcm);
    pump();
    if (worker && !pending) idle = setTimeout(() => { worker.terminate(); worker = null; }, 30000);
  }
  return (data, signal) => new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const job = {data: structuredClone(data), signal, resolve, reject};
    job.abort = () => finish(job, signal.reason || new DOMException('Cancelled', 'AbortError'));
    signal?.addEventListener('abort', job.abort, {once: true});
    queue.push(job);
    pump();
  });
}
