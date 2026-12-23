Add music and a voice with the tune.build SDK. Use no audio files.

Load both in a plain page:
<script src="https://tune.build/sdk/v0/tunebuild.global.js"></script>
<script src="https://tune.build/sdk/v0/voice.global.js"></script>

Music, from a click or a key press:
const player = tunebuild.createPlayer({loop: true})
const {score} = tunebuild.compileSheet(sheet, {seed: 1})
await player.play(score)
await player.edit(otherScore)   // changes on the next downbeat, for danger or victory
player.pause()

A sheet is text:
Harbor Lights
lofi.7+jazz.3 82 Dm calm3 warm7
d:brushes b:ubass c:epiano l:sax
intro 4 3 cd
chorus 8 8 cdbl ~state
outro 4 2 c >fade

Line 1 is the title. Line 2 has styles, tempo, key, and moods.
Line 3 seats players: d drums, b bass, c chords, p pad, a arpeggio, l lead.
Each line after that is a section: role, bars, energy 0-9, who plays.
Styles include lofi jazz club techno dnb trap ambient cinematic chiptune
synthwave funk rock baroque chamber folk celtic latin highlife metal.
Instruments include piano epiano harp vibes nylon strings cello violin flute
sax trumpet choir saw square supersaw sub fingerbass kit brushes k808 k909.

Voice, from a click or a key press:
const context = new AudioContext()
const voices = await tunevoice.createVoices(context)
const phrase = await voices.prepare('Over here.')
const take = phrase.play({destination: context.destination})
take.phone() gives {open, round} from 0 to 1 for a mouth, or null in a pause.
Use a PannerNode as the destination to place a speaker in the scene.
