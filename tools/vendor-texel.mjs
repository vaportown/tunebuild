// SPDX-License-Identifier: MIT
// Import committed source, even when the adjacent Texel worktree has edits.
//   node tools/vendor-texel.mjs ../texel <40-character commit>
//   node tools/vendor-texel.mjs ../texel --check
import {execFileSync} from 'node:child_process';
import {existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const [, , repo, arg] = process.argv;
const check = arg === '--check';
const dir = fileURLToPath(new URL('../vendor/texel/', import.meta.url));
const ref = check ? readFileSync(join(dir, 'REVISION'), 'utf8').trim() : arg;
if (!repo || !/^[a-f0-9]{40}$/.test(ref)) throw Error('Pass a Texel checkout and a full commit or --check.');
const git = (...args) => execFileSync('git', ['--no-replace-objects', '-C', resolve(repo), ...args]);
if (git('rev-parse', '--verify', ref + '^{commit}').toString().trim() !== ref) throw Error('Choose a commit.');
// Preserve relative imports between the web components, synthesizer, and bank.
const files = ['LICENSE', 'index.mjs', 'index.d.mts', 'web/editor.js', 'web/preview.mjs', 'web/wave.js',
  ...['air', 'alternatives', 'analysis', 'attack-budget', 'audition', 'choir', 'compare', 'design', 'detail', 'duet', 'dynamics',
    'editor', 'engine', 'expression', 'fft', 'filterbank', 'fit', 'harmonics', 'layers',
    'grains', 'instrument-engine', 'instrument-file', 'instrument-plan', 'instrument-signal',
    'live', 'maker', 'maker-face', 'maker-play', 'maker-trial', 'maker-view', 'maker-worker',
    'movement', 'movement-bank', 'movement-engine', 'patch', 'performance', 'plot', 'presets',
    'project', 'residual', 'resonance', 'root', 'spectrum',
    'strike', 'strikes', 'texture', 'tracks', 'train', 'unison', 'vocoder', 'wasm', 'wav'].map(s => 'src/' + s + '.mjs'),
  ...['drums', 'effects', 'ensembles', 'foley', 'index', 'keys', 'leads', 'machines',
    'pads', 'recipe', 'scenes'].map(s => 'src/bank/' + s + '.mjs'),
  'src/texel-worker.js', 'src/texel-worklet.js'];
const directories = new Set(files.map(dirname));
const snapshot = new Map(files.map(name => [name, git('show', ref + ':' + name)]));
snapshot.set('REVISION', Buffer.from(ref + '\n'));
if (existsSync(dir)) {
  if (lstatSync(dir).isSymbolicLink()) throw Error('Expected a local vendor directory.');
  for (const name of readdirSync(dir, {recursive: true})) {
    const info = lstatSync(join(dir, name));
    if (info.isSymbolicLink() || !(info.isDirectory() ? directories.has(name) : info.isFile() && snapshot.has(name))) {
      throw Error('Review unexpected Texel vendor entry ' + name);
    }
  }
}
for (const [name, bytes] of snapshot) {
  const dest = join(dir, name);
  if (!check) {
    mkdirSync(dirname(dest), {recursive: true});
    writeFileSync(dest, bytes);
  }
  if (!bytes.equals(readFileSync(dest))) throw Error('Unexpected difference in ' + name);
}
console.log('Verified', files.length, 'Texel files at', ref);
