# tunebuild

Write an instrumental, play it in the browser, and take the notes into Ableton Live. The tunebuild SDK turns a short song sheet into the score that drives both playback and multitrack MIDI.

[Play Harbor Lights](https://tune.build/sdk#music) · [Write from a prompt](https://tune.build/) · [Hear the styles](https://tune.build/#library)

## Play a score and download MIDI

Save this example as `harbor.html` and serve it over HTTPS or localhost. Press **Play**. Listen for the bass in bar 5 and the sax in bar 13.

```html
<tune-player>Harbor Lights
lofi.7+jazz.3 82 Dm calm3 warm7 arch syncopated
d:brushes b:ubass c:epiano l:sax
intro 4 3 cd
verse 8 5 cdb verse
chorus 8 8 cdbl ~state
break 4 3 c away
chorus 8 9 cdbl ~climax
outro 4 2 c >fade</tune-player>
<a id="save" download="Harbor Lights.mid">Download MIDI</a>
<a id="edit">Open in tunebuild</a>

<script type="module">
  import {defineTunePlayer, parseTrack, perform, trackMidi}
    from 'https://tune.build/sdk/v0/tunebuild.js'

  defineTunePlayer()
  const score = document.querySelector('tune-player').score
  const midi = trackMidi(perform(parseTrack(score)))
  const file = new Blob([midi], {type: 'audio/midi'})
  document.querySelector('#save').href = URL.createObjectURL(file)
  document.querySelector('#edit').href = 'https://tune.build/make#' + encodeURI(score)
</script>
```

**Download MIDI** gives you four instrument tracks plus a separate track for tempo and meter. Assign your own sounds in your DAW. To hear the sax enter later, remove `l` from the first `cdbl` and reload. The second chorus keeps the sax. See the [song sheet reference](docs/sheet.md) for the other parts and instruments.

## Edit the next repetition

Use [the editing module](docs/edits.md) to delay one clap, carry a seven-step rhythm across bar lines, and reopen a pinned rest. Every edit returns a candidate you can play before keeping. The player and MIDI writer accept its score.

## Open the same score in Ableton Live

Choose **Open in tunebuild** in the example, then **Ableton Live project** in the editor. Unzip the whole download and open the `.als` file in Live 12. Keep the Samples folder with the set. In the first chorus, move a sax note up an octave. Listen for the higher note over the same bass line.

[Try a four-bar edit](https://tune.build/docs#live) or [check Live compatibility and sample projects](https://tune.build/ai-music-for-ableton-live).

## Add music or speech to an app

The browser synthesizes music and speech in workers and AudioWorklets. [Host the SDK files](https://tune.build/sdk#worker) with your app or give your coding agent [the sheet and playback instructions](docs/agent.md).

## Change the music during play

```js
import {compileSheet, createPlayer} from 'https://tune.build/sdk/v0/tunebuild.js'

const player = createPlayer({loop: true})
const calm = compileSheet(calmSheet, {seed: 1}).score
const danger = compileSheet(dangerSheet, {seed: 1}).score

startButton.onclick = () => player.play(calm)
onShark(() => player.edit(danger)) // changes on the next downbeat
```

Keep the sheet, seed, and SDK version fixed to reproduce a take. Change the seed to get another take with the same players and form.

## Play a sound as an instrument

Save the [Texel example](https://tune.build/sdk#texel) and serve it over HTTPS or localhost. For an editor with a two-octave keyboard, mount `<texel-editor></texel-editor>` and connect it in a module.

```js
import 'https://tune.build/sdk/v0/texel-editor.js'
import {connectEditor, presets} from 'https://tune.build/sdk/v0/texel.js'

const editor = connectEditor(document.querySelector('texel-editor'))
editor.load(presets[4])
```

Hold a key to hear the Shoreline texture. Call `await editor.dispose()` when removing the editor. To play your own sound, [fit a patch](https://tune.build/texel), download the Texel JSON file, and pass the parsed object to `editor.load(patch)`.

Fit a WAV in Node.js with `tunebuild/texel`. Use a recording of a single sound. Detailed fitting accepts 40 ms to 30 seconds. Both `readWav` and `fit` default to Compact, which accepts up to eight seconds.

```js
import {readFileSync, writeFileSync} from 'node:fs'
import {fit, readWav, vstPreset} from 'tunebuild/texel'

const quality = 'detailed'
const {channels, sampleRate} = readWav(readFileSync('chime.wav'), {quality})
const patch = fit(channels, sampleRate, {name: 'Chime', mode: 'hit', quality})
writeFileSync('Chime.vstpreset', vstPreset(patch), {flag: 'wx'})
```

Detailed patches require a TXL2 player. Use `compactPatch(patch)` for a TXL1 player. Conversion drops the detailed layer and effects. See [Texel](https://github.com/vaportown/texel) for editing curves, matching a mix across stems, and building the VST3 plug-in.

For self-hosting, keep `texel.js` and `texel-worklet.js` together. Add `texel-editor.js` for the keyboard and waveform, and `texel-worker.js` for `connectMaker`, `fitAsync`, `fitWithPreview`, and `exportWav`. `fitWithPreview` returns the patch and a pair of level-matched stereo buffers. The music and voice players do not load Texel.

Mount the [instrument builder](https://github.com/vaportown/texel#build-a-playable-instrument) on a page with a `<button id="build">Build instrument</button>`. Start from a gesture, map multiple notes, or compare fitted and sampled attacks. The builder prepares instruments locally.

```js
import {connectMaker, movementExample} from 'tunebuild/texel'

const maker = connectMaker()
document.querySelector('#build').onclick = () => maker.open({program: movementExample(0)})
```

Call `maker.dispose()` when removing the page. Save the editable file as JSON or call `performancePreset(file)` for a full VST3 preset. Texel 0.4.0 or later plays the full instrument. Hybrid and sampled instruments include recorded audio. A full preset can also include rendered layers.

Pass the bytes of a full preset to `maker.open({program: bytes})` to restore Color and Motion. The builder passes those two values to `onApply(file, report, controls)` and `onMix(file, signal, controls)`. Use `performancePreset(file, controls)` to keep the settings or `createTexel(context, {plan, controls})` to play them. An instrument JSON file stores the model alone.

For a short impact, fit with `quality: 'detailed'`, select Hit, and check `canEditStrike(patch)`. Use `editStrike(patch, {hardness: 0})` for a soft mallet or `hardness: 1` for a hard stick. At `0.5` the original attack stays intact. Pass the fit and the edited patch to `strikePreview` to compare the source, fit, and edit at matched levels. Saving the patch keeps the sound. Reopening it starts a new comparison.

If your site sets a content security policy, allow `'wasm-unsafe-eval'` for scripts. A worker loaded across origins also needs `blob:` in `worker-src` and the SDK origin in `script-src`.

## Put a voice in the scene

```js
import {createVoices, planSong} from 'https://tune.build/sdk/v0/voice.js'

const voices = await createVoices(audioContext)
const phrase = await voices.prepare('Over here.', {voice: {breath: .5}})
const take = phrase.play({destination: pannerNode})
take.phone()              // {symbol, open, round} for a mouth, or null in a pause

const song = await voices.prepare(planSong('@76 F4:1.5 si G4:.5 - F4 lent D4:3 night'))
await take.ended
song.play({destination: pannerNode})
```

Import `timeSyllables` from the voice module to place consonants before the beat. Keep the note times and change the second sung syllable with `timeSyllables(line, [{index: 1, earlyMs: 35, delayMs: 20}])`. Pass the result as `voices.prepare({line: edited, guesses: []})`, where `edited` is the returned line. Indices start at zero and skip rests and holds. Both offsets take whole milliseconds from 0 to 90. Short notes leave less room for the change.

For songs, `voices.prepare` and `renderLine` use Voxel’s studio singer by default for up to 30 seconds, including lead time and rests. Longer songs use the standard singer. Both run on the CPU.

Call `play` again to reuse the audio. For a choir, give each part the same `when` in context seconds. Pass an `AbortSignal` as `signal` to cancel preparation. Calling `take.set` switches to the live model for the rest of the clip. Use `speak`, `sing`, or `choir` for live synthesis from the start.

[The spatial example](examples/spatial.js) places a speaker with a `PannerNode` and moves its mouth. The voice speaks English. It is an experiment, and [some words are hard to make out](https://github.com/vaportown/voxel#compare-with-kokoro).

## Save a voice as WAV with Node.js

Clone this repository and run `npm ci` and `npm run build` with Node.js 22 or later. Run this module from the checkout to write `line.wav`.

```js
import {writeFileSync} from 'node:fs'
import {planEnglish} from 'tunebuild/voice'
import {renderLine} from 'tunebuild/voice/render'
import {encodeWav} from 'tunebuild/render'

const samples = renderLine((await planEnglish('Over here.')).line)
writeFileSync('line.wav', encodeWav(samples, samples, 24000))
```

## Build the offline editor

[TuneBuild Studio](https://github.com/vaportown/tunebuild/tree/main/studio) includes a piano roll for up to 64 tracks, a step sequencer, Texel patches, and MIDI and WAV export. From a checkout of this repository, run

```sh
cd studio
npm ci --ignore-scripts
npm run build
```

Open `experiments/blood/build/Studio.html` locally. The Mac and iOS Simulator apps embed the same file. Studio has its own dependencies and stays outside the SDK npm package.

## Work on this repository

```sh
npm ci
npm run build
npm test
npm run typecheck
npm run test:browser # needs Chromium and WebKit from Playwright 1.65.1
```

The browser tests compare voice and Texel playback against offline output at 24, 44.1, and 48 kHz.

Scores and synthesis come from [Vapor Music](https://github.com/vaportown/vapor-music) 2.17.0. The English runtime in `vendor/voxel` combines [Voxel](https://github.com/vaportown/voxel) with extra pronunciations from CMUdict. `REVISION` identifies the upstream source. This package adds syllable timing to `vendor/voxel/plan.mjs`. The import script preserves that file when the upstream planner matches its base. Review changes to the planner and run `node --test test/syllable-timing.test.mjs` before updating the base.

The Texel runtime in `vendor/texel` comes from the commit in `vendor/texel/REVISION`. Run `node tools/vendor-texel.mjs ../texel --check` with a local [Texel checkout](https://github.com/vaportown/texel) to verify the imported files. To update them, pass the full upstream commit in place of `--check`.

## License

The music and Texel modules are MIT. The voice modules contain Voxel under FSL-1.1-MIT, which permits any purpose except a competing commercial product and becomes MIT after two years. [Read which files use which license](LICENSE.md), and keep the VocalSet credit when you ship the voice.
