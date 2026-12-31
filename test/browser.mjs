// Load the built SDK from another origin and measure the sound it makes.
//   node test/browser.mjs [chromium|webkit]
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync, existsSync, realpathSync} from 'node:fs';
import {createRequire} from 'node:module';
import * as playwright from 'playwright-core';
import {checkTexel} from './texel-browser.mjs';

const kind = process.argv[2] ?? 'chromium', dist = new URL('../dist/', import.meta.url);
assert.ok(kind === 'chromium' || kind === 'webkit', 'Choose Chromium or WebKit.');
const {registry, server} = createRequire(import.meta.url)('playwright-core/lib/coreBundle');
const shell = kind === 'chromium' ? 'chromium-headless-shell' : 'webkit';
const executable = registry.registry.findExecutable(shell).executablePathOrDie();
assert.equal(realpathSync(executable), executable, 'Use the provisioned browser without symlinks.');
assert.ok(!executable.includes('Google Chrome.app/'), 'Use the provisioned Playwright browser.');
const options = {headless: true};
if (kind === 'chromium') {
  // Keep Playwright's headless mute setting and merge its feature list into one switch.
  const runtime = server.createPlaywright({sdkLanguage: 'javascript', isInternalPlaywright: true});
  const defaults = await runtime.chromium.defaultArgs(options, false, '');
  const switches = defaults.filter(a => a.startsWith('--disable-features='));
  assert.equal(switches.length, 1);
  assert.ok(defaults.includes('--mute-audio'));
  const features = new Set([...switches[0].split('=')[1].split(','), 'PaintHolding', 'MacAppCodeSignClone']);
  Object.assign(options, {chromiumSandbox: true, ignoreDefaultArgs: switches, args: ['--disable-features=' + [...features].join(',')]});
}
const listen = handler => new Promise(resolve => { const s = createServer(handler).listen(0, '127.0.0.1', () => resolve([s, 'http://127.0.0.1:' + s.address().port])); });
const files = new Set();
const [cdn, sdk] = await listen((req, res) => {
  const file = new URL('.' + req.url, dist);
  if (!existsSync(file) || req.url === '/') return res.writeHead(404).end();
  files.add(file.pathname.split('/').at(-1));
  res.writeHead(200, {'content-type': 'text/javascript', 'access-control-allow-origin': '*'}).end(readFileSync(file));
});
const [site, page0] = await listen((req, res) => res.writeHead(200, {'content-type': 'text/html'}).end('<!doctype html><button id=go>go</button>'));
let browser, context;
try {
  browser = await playwright[kind].launch(options);
  console.log(kind, executable, browser.version());
  context = await browser.newContext();
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(page0);
  await checkTexel(page, sdk, kind);
  for (const file of ['texel.js', 'texel-editor.js', 'texel-worker.js', 'texel-worklet.js']) assert.ok(files.has(file), file);
  assert.deepEqual(errors, []);
  for (const [rate, mode] of [[24000, 'speech'], [44100, 'speech'], [48000, 'speech'], [48000, 'song'], [24000, 'live']]) {
    const result = await page.evaluate(async ({sdk, rate, mode}) => {
      const {createVoices, planEnglish, planSong} = await import(sdk + '/voice.js'), {renderLine} = await import(sdk + '/voice-render.js');
      const score = mode === 'song' ? planSong('@120 C4 light D4 home') : await planEnglish('Splash the sparkling water.');
      if (score.guesses.length) throw Error('Missing extended pronunciations.');
      const dry = renderLine(score.line, mode === 'live' ? {model: 'speech'} : {});
      const context = new OfflineAudioContext(1, Math.ceil(rate * (dry.length / 24000 + .3)), rate);
      const voices = await createVoices(context);
      const take = mode === 'live' ? voices.play(score.line, {model: 'speech'}) : (await voices.prepare(score)).play({compare: 'physical'});
      const wet = (await context.startRendering()).getChannelData(0);
      // Read the output back at the times of the reference samples.
      const at = t => { const x = t * rate, i = Math.floor(x); return wet[i] + ((wet[i + 1] ?? 0) - wet[i]) * (x - i); };
      let best = {match: -1};
      for (let lag = -140; lag <= 140; lag++) {
        let ab = 0, aa = 0, bb = 0;
        for (let i = 2400; i < dry.length - 2400; i += 5) { const a = dry[i], b = at(take.startsAt + (i + lag) / 24000); ab += a * b; aa += a * a; bb += b * b; }
        const match = ab / Math.sqrt(aa * bb);
        if (match > best.match) best = {match, lag, level: Math.sqrt(bb / aa)};
      }
      return best;
    }, {sdk, rate, mode});
    console.log(`${kind} ${mode} ${rate} Hz: match ${result.match.toFixed(4)}, level ${result.level.toFixed(3)}, late by ${(result.lag / 24).toFixed(2)} ms`);
    assert.ok(result.match > .97 && Math.abs(result.level - 1) < .05 && Math.abs(result.lag) <= 1);
  }
  // Both one-file builds, with a press, the way a chat answer would use them.
  // This page names no character set, like many that a chat model writes.
  await page.addScriptTag({url: sdk + '/tunebuild.global.js'});
  await page.addScriptTag({url: sdk + '/voice.global.js'});
  assert.deepEqual(errors, []);
  await page.evaluate(() => { document.getElementById('go').onclick = async () => {
    let context, player;
    try {
      // Mute live output in both engines. The offline measurements above keep full gain.
      context = new AudioContext();
      const destination = context.createGain();
      destination.gain.value = 0;
      destination.connect(context.destination);
      const sheet = 'Test\nchiptune 140 C\nd:chipkit b:sub l:square\nverse 4 6 dbl\nchorus 4 9 dbl';
      player = tunebuild.createPlayer({loop: true, destination});
      const {score} = tunebuild.compileSheet(sheet, {seed: 2});
      await player.play(score);
      const {text} = tunebuild.compose({prompt: 'solo piano, no drums, 80 bpm', seed: 1});
      const cue = await player.edit(text);
      const voices = await tunevoice.createVoices(context);
      const controller = new AbortController();
      const cancelled = voices.prepare('Cancel this.', {signal: controller.signal});
      controller.abort();
      if ((await cancelled.catch(e => e.name)) !== 'AbortError') throw Error('Preparation was not cancelled.');
      const take = (await voices.prepare('Ready.')).play({destination});
      await new Promise(r => setTimeout(r, 450));
      const phone = take.phone();
      const ipa = text => JSON.stringify(tunevoice.planSpeech(text).line);
      await take.ended;
      if ((await take.outcome).status !== 'completed') throw Error('The voice did not finish.');
      window.result = {revision: cue.revision, playing: player.playing, phone: phone?.symbol, ended: !take.playing, ipa: ipa('/ˈtʃɜ˞tʃ/')};
    } catch (error) { window.result = {error: error.message}; }
    finally { player?.dispose(); await context?.close(); }
  }; });
  await page.click('#go');
  await page.waitForFunction(() => window.result, null, {timeout: 45000});
  const result = await page.evaluate(() => window.result);
  const {planSpeech} = await import('../src/voice.mjs');
  assert.equal(result.ipa, JSON.stringify(planSpeech('/ˈtʃɜ˞tʃ/').line), 'IPA survives a page with no character set');
  console.log(kind, JSON.stringify(result).slice(0, 200));
  assert.ok(result.playing && result.ended && result.phone && result.revision === 2, JSON.stringify(result));
  assert.deepEqual(errors, []);
} finally {
  try { await context?.close(); }
  finally {
    try { await browser?.close(); }
    finally { cdn.close(); site.close(); }
  }
}
