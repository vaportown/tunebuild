Use the tunebuild SDK to play music from a song sheet. Load the music script in the page.

```html
<script src="https://tune.build/sdk/v0/tunebuild.global.js"></script>
```

Start with this example sheet or write one for the requested music.

```text
Harbor Lights
lofi.7+jazz.3 82 Dm calm3 warm7 arch syncopated
d:brushes b:ubass c:epiano l:sax
intro 4 3 cd
verse 8 5 cdb verse
chorus 8 8 cdbl ~state
break 4 3 c away
chorus 8 9 cdbl ~climax
outro 4 2 c >fade
```

Line 1 names the song. Line 2 sets the styles, tempo, key, and feel.
Line 3 assigns d to drums, b to bass, c to chords, p to pad, a to arpeggio, and l to lead.
Each later line gives the section, bars, energy from 0 to 9, and players.
Styles include lofi jazz club techno dnb trap ambient cinematic chiptune
synthwave funk rock baroque chamber folk celtic latin highlife metal.
Instruments include piano epiano harp vibes nylon strings cello violin flute
sax trumpet choir saw square supersaw sub fingerbass kit brushes k808 k909.

Set `sheet` to the text above. Create a play button and two links for the file and editor. Compile once and report any skipped words.
Play the score from a click or key press. Use the same score for MIDI and the editor link.

```js
const {score, problems} = tunebuild.compileSheet(sheet, {seed: 1})
if (problems.length) console.warn(problems)
const player = tunebuild.createPlayer()
playButton.onclick = () => player.play(score)
const midi = tunebuild.trackMidi(tunebuild.perform(tunebuild.parseTrack(score)))
saveLink.href = URL.createObjectURL(new Blob([midi], {type: 'audio/midi'}))
saveLink.download = 'song.mid'
editLink.href = 'https://tune.build/make#' + encodeURI(score)
```

The editor exports the Ableton Live project. In a game, use `tunebuild.createPlayer({loop: true})` and `await player.edit(otherScore)` to change the music on the next downbeat.

For speech, load the voice script and start the audio context from a user gesture.

```html
<script src="https://tune.build/sdk/v0/voice.global.js"></script>
```

```js
const context = new AudioContext()
const voices = await tunevoice.createVoices(context)
const phrase = await voices.prepare('Over here.')
const take = phrase.play({destination: context.destination})
```

Use `take.phone()` for a mouth shape. It returns `open` and `round` from 0 to 1 or `null` in a pause. Use a PannerNode as the destination to place a speaker in the scene.
