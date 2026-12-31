// SPDX-License-Identifier: MIT
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {cpSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';

const root = new URL('../', import.meta.url).pathname, out = root + 'dist/';
rmSync(out, {recursive: true, force: true});
mkdirSync(out);
const engine = fileURLToPath(new URL('.', import.meta.resolve('vapor-music/package.json')));
const shared = {alias: {'#engine': engine}, bundle: true, minify: true, target: ['es2022', 'safari16.4'], charset: 'utf8', legalComments: 'none', logLevel: 'warning', absWorkingDir: root};
const mit = '/*! tunebuild, MIT. https://tune.build/sdk */';
const fsl = '/*! tunebuild voice. Adapter MIT. Contains Voxel ' + readFileSync(root + 'vendor/voxel/REVISION', 'utf8').slice(0, 12) + ', FSL-1.1-MIT. https://tune.build/sdk */';
const cmu = readFileSync(root + 'vendor/voxel/cmudict-LICENSE', 'utf8');
const planner = fsl + '\n/*!\n' + cmu + '*/';
const texelLicense = readFileSync(root + 'vendor/texel/LICENSE', 'utf8');
const texel = '/*! Texel, MIT. https://github.com/vaportown/texel */\n/*!\n' + texelLicense + '*/';
const modules = [['texel', 'texel', texel], ['texel-editor', 'texel-editor', texel], ['texel-worklet', 'texel-worklet', texel], ['texel-worker', 'texel-worker', texel], ['edit-plan', 'edit-plan', mit], ['edits', 'edits', mit], ['index', 'tunebuild', mit], ['sheet', 'sheet', mit], ['player', 'player', mit], ['render', 'render', mit], ['music-worker', 'music-worker', mit], ['voice', 'voice', planner], ['voice-render', 'voice-render', fsl], ['voice-worklet', 'voice-worklet', fsl], ['voice-worker', 'voice-worker', fsl]];
await Promise.all(modules.map(([from, to, banner]) =>
  build({...shared, entryPoints: [`src/${from}.mjs`], outfile: out + to + '.js', format: 'esm', banner: {js: banner}})));

// One file per half for a page with nowhere to host modules: a chat answer, a
// jam entry, a CodePen. The worker travels inside as text.
const worker = async name => (await build({...shared, entryPoints: [`src/${name}.mjs`], format: 'iife', write: false})).outputFiles[0].text;
const [music, voice, render] = await Promise.all([worker('music-worker'), worker('voice-worklet'), worker('voice-worker')]);
const single = (entry, globalName, inline, banner, file) => build({...shared, entryPoints: [entry], format: 'iife', globalName, outfile: out + file,
  charset: 'ascii', // these load as classic scripts, which take the page's character set
  define: {__INLINE__: JSON.stringify(inline)}, banner: {js: banner}, logOverride: {'empty-import-meta': 'silent'}});
await Promise.all([
  single('src/index.mjs', 'tunebuild', {'music-worker': music}, mit, 'tunebuild.global.js'),
  single('src/voice.mjs', 'tunevoice', {'voice-worklet': voice, 'voice-worker': render}, planner, 'voice.global.js')
]);
// esbuild escapes strings but leaves regular expressions alone, and Voxel's hold IPA.
for (const file of ['tunebuild.global.js', 'voice.global.js']) {
  const text = readFileSync(out + file, 'utf8').replace(/[^\x00-\x7f]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  writeFileSync(out + file, text);
}
// The engine is bundled, so its declarations travel with it.
for (const part of ['track', 'compose', 'audio', 'index.d.mts', 'check.d.mts'])
  cpSync(root + 'node_modules/vapor-music/' + part, out + 'engine/' + part, {recursive: true, filter: path => !/\.[a-z]+$/.test(path) || path.endsWith('.d.mts')});
writeFileSync(out + 'LICENSE.md', [
  readFileSync(root + 'LICENSE.md', 'utf8').replace('[FSL-1.1-MIT](vendor/voxel/LICENSE)', 'FSL-1.1-MIT').replace('[MIT](vendor/texel/LICENSE)', 'MIT'),
  '# Texel', texelLicense,
  readFileSync(root + 'vendor/voxel/LICENSE', 'utf8'), '# CMUdict', cmu
].join('\n'));
const sizes = Object.fromEntries([...modules.map(item => item[1]), 'tunebuild.global', 'voice.global'].map(name => {
  const file = out + name + '.js';
  return [name + '.js', {bytes: statSync(file).size, gzip: gzipSync(readFileSync(file), {level: 9}).length}];
}));
writeFileSync(out + 'sizes.json', JSON.stringify(sizes, null, 2) + '\n');
for (const [name, size] of Object.entries(sizes)) console.log(name.padEnd(22), (size.bytes / 1024).toFixed(0).padStart(5) + ' KiB', (size.gzip / 1024).toFixed(0).padStart(5) + ' KiB gzip');
