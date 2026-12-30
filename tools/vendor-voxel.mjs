// SPDX-License-Identifier: MIT
// Update the English runtime, including the supplemental dictionary and its notice.
//   node tools/vendor-voxel.mjs path/to/runtime
import {cpSync, existsSync, readFileSync, rmSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const source = process.argv[2] && resolve(process.argv[2]);
const target = fileURLToPath(new URL('../vendor/voxel/', import.meta.url));
if (!source || source + '/' === target) throw Error('Pass a separate directory with the English runtime.');
const files = [
  'REVISION', 'LICENSE', 'cmudict-LICENSE', 'live-english.mjs', 'lexicon.mjs',
  'studio-singing.mjs', 'harmonics.mjs', 'releases.mjs', 'speech-release.mjs', 'cpu/ensemble.mjs',
  'finish.mjs', 'speech.mjs', 'voice.mjs', 'cpu-speech.mjs', 'singing.mjs', 'listen.html', 'listen.mjs',
];
for (const name of files) if (!existsSync(join(source, name))) throw Error('Missing ' + name);
const commit = readFileSync(join(source, 'REVISION'), 'utf8').trim();
if (!/^[0-9a-f]{40}$/.test(commit)) throw Error('Expected an upstream Voxel revision.');
rmSync(target, {recursive: true, force: true});
cpSync(source, target, {recursive: true, filter: file => file === source || /\.(mjs|html)$|\/(?:REVISION|cpu|LICENSE|cmudict-LICENSE)$/.test(file)});
console.log('Copied the English runtime based on Voxel ' + commit.slice(0, 12));
