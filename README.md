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

## Work on this repository

```sh
npm ci
npm run build
npm test
npm run typecheck
npm run test:browser # needs Chromium and WebKit from Playwright 1.65.1
```

The browser test compares the voice in a page with the same line rendered offline, at 24, 44.1, and 48 kHz.

Scores and synthesis come from [Vapor Music](https://github.com/vaportown/vapor-music) 2.17.0. The English runtime in `vendor/voxel` combines [Voxel](https://github.com/vaportown/voxel) with extra pronunciations from CMUdict. `REVISION` identifies the upstream source.

## License

The music half is MIT. The voice half contains Voxel under FSL-1.1-MIT, which permits any purpose except a competing commercial product and becomes MIT after two years. [Read which files use which license](LICENSE.md), and keep the VocalSet credit when you ship the voice.
