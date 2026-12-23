// SPDX-License-Identifier: MIT
// Copy the Voxel runtime from a commit of a local clone, byte for byte.
//   node tools/vendor-voxel.mjs ../voxel [commit]
import {execFileSync} from 'node:child_process';
import {mkdirSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {posix} from 'node:path';

const [clone, wanted = 'origin/main'] = process.argv.slice(2);
if (!clone) throw Error('Pass the path of a Voxel clone.');
const git = (...args) => execFileSync('git', ['-C', clone, ...args], {encoding: 'utf8', maxBuffer: 1 << 26});
const commit = git('rev-parse', '--verify', wanted + '^{commit}').trim();
const out = new URL('../vendor/voxel/', import.meta.url);

// Start from the modules the adapter and the listening test import, and follow their imports.
const queue = ['speech.mjs', 'score.mjs', 'plan.mjs', 'singer.mjs', 'voice.mjs', 'retime.mjs', 'listen.mjs'];
const files = new Map();
while (queue.length) {
  const name = queue.pop();
  if (files.has(name)) continue;
  const text = git('show', commit + ':' + name);
  files.set(name, text);
  for (const [, spec] of text.matchAll(/(?:from|import)\s*["'](\.[^"']+)["']/g))
    queue.push(posix.normalize(posix.join(posix.dirname(name), spec)));
}
for (const name of ['LICENSE', 'listen.html']) files.set(name, git('show', commit + ':' + name));
mkdirSync(out, {recursive: true});
for (const old of readdirSync(out)) rmSync(new URL(old, out));
for (const [name, text] of files) writeFileSync(new URL(name, out), text);
writeFileSync(new URL('REVISION', out), commit + '\n');
console.log(`${files.size} files from vaportown/voxel ${commit.slice(0, 12)}`);
