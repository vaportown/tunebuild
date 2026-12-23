# tunebuild

Add music and voices to a web game or an app without audio files. Write a song as a short sheet, and the synthesizer plays it. Type a line, and a character says it from its place in the scene.

```html
<script type="module">
  import {defineTunePlayer} from 'https://tune.build/sdk/v0/tunebuild.js'
  defineTunePlayer()
</script>

<tune-player>Harbor Lights
lofi.7+jazz.3 82 Dm calm3 warm7
d:brushes b:ubass c:epiano l:sax
intro 4 3 cd
verse 8 5 cdb
chorus 8 8 cdbl ~state
outro 4 2 c >fade</tune-player>
```

Synthesis runs in the browser in a worker and an AudioWorklet. The files need no account, key, or server.

## Ask your agent

Paste [this prompt](docs/agent.md) into a chat with your request, such as "a fishing game where the music gets tense near sharks". It explains the sheet, the player, and the voice.

## Change the music during play

```js
import {compileSheet, createPlayer} from 'https://tune.build/sdk/v0/tunebuild.js'

const player = createPlayer({loop: true})
const calm = compileSheet(calmSheet, {seed: 1}).score
const danger = compileSheet(dangerSheet, {seed: 1}).score

startButton.onclick = () => player.play(calm)
onShark(() => player.edit(danger)) // changes on the next downbeat
```

The same sheet and seed give the same notes. [Read the sheet reference](docs/sheet.md) for every style, instrument, and section word.

## Put a voice in the scene

```js
import {createVoices} from 'https://tune.build/sdk/v0/voice.js'

const voices = await createVoices(audioContext)
const take = voices.speak('Over here.', {destination: pannerNode, voice: {breath: .5}})
take.set({roughness: .4}) // while it talks
take.phone()              // {symbol, open, round} for a mouth, or null in a pause

voices.sing('@76 F4:1.5 si G4:.5 - F4 lent D4:3 night', {destination: pannerNode})
```

[The spatial example](examples/spatial.js) places a speaker with a `PannerNode` and moves its mouth. The voice speaks English. It is an experiment, and [some words are hard to make out](https://github.com/vaportown/voxel#compare-with-kokoro).

## Write a file from Node.js

Clone this repository, run `npm ci` and `npm run build`, and then:

```js
import {writeFileSync} from 'node:fs'
import {planSpeech} from 'tunebuild/voice'
import {renderLine} from 'tunebuild/voice/render'
import {encodeWav} from 'tunebuild/render'

const samples = renderLine(planSpeech('Over here.').line)
writeFileSync('line.wav', encodeWav(samples, samples, 24000))
```

## Work on this repository

```sh
npm ci
npm run build
npm test
npm run typecheck
npm run test:browser # needs Chromium and WebKit from Playwright 1.65.1
```

The browser test compares the voice in a page with the same line rendered offline, at 24, 44.1, and 48 kHz.

Scores and synthesis come from [Vapor Music](https://github.com/vaportown/vapor-music) 2.17.0. The voice is [Voxel](https://github.com/vaportown/voxel), copied without changes into `vendor/voxel` by `node tools/vendor-voxel.mjs`.

## License

The music half is MIT. The voice half contains Voxel under FSL-1.1-MIT, which permits any purpose except a competing commercial product and becomes MIT after two years. [Read which files use which license](LICENSE.md), and keep the VocalSet credit when you ship the voice.
