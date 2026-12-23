// SPDX-License-Identifier: MIT
/* global __INLINE__ */
// A page on another site cannot start a worker from our address. It can start
// one from its own blob that imports ours. The one-file build carries the
// source inside, so it needs no second request at all.
const inline = typeof __INLINE__ === 'undefined' ? null : __INLINE__;
const blob = (text) => URL.createObjectURL(new Blob([text], {type: 'text/javascript'}));

export function startWorker(name, base) {
  if (inline?.[name]) return new Worker(blob(inline[name]));
  const url = new URL(name + '.js', base);
  const same = url.origin === globalThis.location?.origin;
  return new Worker(same ? url : blob(`import ${JSON.stringify(url.href)};`), {type: 'module'});
}
export const moduleURL = (name, base) => inline?.[name] ? blob(inline[name]) : new URL(name + '.js', base).href;
