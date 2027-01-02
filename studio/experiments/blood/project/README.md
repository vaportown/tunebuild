# Save and reopen a Studio project

Run `npm test` from the source root to check all three project versions and MIDI conversion.

## Project versions

Studio creates and saves version 3 projects. Opening a four-track grid converts each attack to a timed note, including held keys. Several notes can start on the same tick, even on the same track. The project library can also read and serialize versions 1 and 2 directly.

| Version | Length | Tracks | Notes |
| --- | --- | --- | --- |
| 1 | One bar, omit `bars` | Four | `notes` with 16 steps |
| 2 | `bars` from 2 through 256 | Four | `notes` with `bars * 16` steps |
| 3 | `bars` from 1 through 256 | One to 64 | `events` in ticks at the project’s `ppq` resolution |

Each document is UTF-8 JSON up to 2 MiB. It includes `version`, a nonblank `title` up to 96 UTF-16 code units, integer starting `bpm`, and ordered `tracks`. Version 3 accepts 20 to 400 bpm. Versions 1 and 2 accept 60 to 180 bpm in 4/4. The reader rejects unsupported versions, extra fields, and notes outside the song. Audio samples and undo history stay outside the file.

### Piano roll

`ppq` gives the number of ticks per quarter note, from 1 through 32,767. In 4/4 at 480 ticks per quarter, the second bar starts at tick 1,920. This note starts seven ticks later and lasts half a beat.

```json
{"start":1927,"duration":240,"pitch":60,"velocity":84}
```

Each track has an `events` array, which can be empty. Use integer `start` values from zero and `duration` values of at least one tick. A note must end by the last bar line. Use MIDI `pitch` from 0 to 127, including drum keys, and `velocity` from 1 to 127. Studio orders notes by start time and keeps the order of simultaneous notes.

An optional `controls` array stores messages as `{tick,controller,value}`. Ticks run from zero through the end of the song. Use integers for all three fields.

| Controller | Meaning | Value |
| --- | --- | --- |
| 0 to 127 | MIDI control change, including volume (7), pan (10), expression (11), and sustain (64) | 0 to 127 |
| 128 | Pitch bend | 0 to 16,383 with center at 8,192 |
| 129 | Program change | 0 to 127 |

Optional track fields include `channel` from 0 to 15, initial `program` from 0 to 127, and a printable `name` up to 96 UTF-16 code units. The importer skips invalid names, including markup and URLs. Use `rollTrack(instrument,bars)` from [roll.mjs](roll.mjs) to add an empty track.

[Bar edits](arrangement.mjs) move notes by start time and controllers, sections, and lyrics by tick. Copying a bar duplicates attacks inside it. A held note from the preceding bar continues without a second attack. Shortening the song clips any note that would extend past the new end.

### Tempo and meter

Use **Start** to set the opening tempo without changing later tempos. **Start** and **Timing** show enough decimal places to preserve the MIDI value. For example, 126.25 bpm represents 475,248 microseconds per quarter note. If an earlier version saved only a rounded tempo, import the original MIDI file again to recover its timing.

Open **Timing** to edit the tempo or meter. Choose **New** to add a change at the cursor or type a specific tick. A meter change starts a bar, shortening the previous bar if necessary. Notes, controllers, and words keep their original ticks. Studio extends the bar count if the last event needs more space.

Version 3 accepts optional `tempos` and `meters` arrays. Each map starts at tick 0 and contains up to 8,192 entries with strictly increasing integer ticks. This fragment sets 3/4 at 120 bpm, then 7/8 at 60 bpm.

```json
{
  "ppq": 480,
  "bars": 2,
  "bpm": 120,
  "tempos": [{"tick":0,"micros":500000},{"tick":1440,"micros":1000000}],
  "meters": [{"tick":0,"numerator":3,"denominator":4},{"tick":1440,"numerator":7,"denominator":8}]
}
```

`micros` counts microseconds per quarter note, from 150,000 to 3,000,000. Set `bpm` to the nearest whole starting tempo. Without a tempo map, playback uses `bpm` throughout. Without a meter map, Studio uses 4/4. The numerator runs from 1 through 32. Choose a power of two from 1 through 64 for the denominator. Each bar needs at least one source tick.

Use [clock(project)](clock.mjs) to find the final tick, bar lines, and elapsed seconds. At odd resolutions, Studio rounds each bar line up from the start of the meter change. For example, 7/8 at 97 ticks per quarter alternates between 340 and 339 ticks per bar. **Steps** divides the current bar into 16 cells. Use the roll to place a note if a cell falls between source ticks.

### Timed text

Version 3 accepts optional `sections` and `lyrics` arrays at the project root. A section uses `{"tick":0,"text":"Intro"}`. A lyric can also specify a zero-based instrument track, as in `{"tick":480,"text":"test","track":0}`. Without `track`, the lyric belongs to the song. Removing a track moves its lyrics to the song.

Ticks run from zero through the final bar line, inclusive. The arrays can contain up to 8,192 entries combined, within the project size limit. Each entry takes up to 192 UTF-16 code units of nonblank, printable text. Studio rejects angle brackets, control characters, and source URLs. Use **Sections & lyrics** to edit these entries in either timeline view.

### Step grid

Versions 1 and 2 use MIDI keys 36 through 84, with `-1` for a rest. Each position spans a sixteenth note. Adding a second bar creates version 2. Deleting down to one bar restores version 1.

Call `asRoll(project)` to convert a grid to version 3 at 480 ticks per beat. It maps drums to their sounding keys, expands held notes, and sets velocity to 100. It keeps the mixer settings and returns a version 3 input unchanged.

### Track settings

| Field | Accepted values |
| --- | --- |
| `instrument` | `epiano`, `felt` (version 3), `bass`, `kit`, or `texel` |
| `muted` | Boolean |
| `level`, `color`, `motion` | Integers from 0 to 100 |
| `transpose` | Integer from -12 to 12 semitones |
| `preset` | Factory index from 0 to 59 |
| `hold` | Optional boolean on Texel tracks. In a grid it holds a key until the next attack or song end. In a piano roll each event supplies its duration. |
| `patch` | Optional Texel patch that overrides the factory sound |
| `bank` | Optional Texel 0.4 instrument (TXI1 key map or kit, TXM1 movement). Choose either `bank` or `patch` on a Texel track. |
| `bankControls` | Optional with `bank`. Preserves imported Color and Motion as `{color, motion}` with two numbers from 0 to 1. |

Pass the public module as `{texel}` to open, edit, or save a project containing a Texel track. A build without Texel rejects that project before changing the open document.

### File operations and undo

Call `readProject(file,{texel,signal})` for a file or `parseProject(text,{texel})` for stored JSON. Abort a pending read before opening another file. Call `history.reset(candidate)` on the history instance after a successful read. Validation failures preserve undo and redo. Each `push` saves a distinct snapshot and keeps up to 32 undo steps. Use `serializeProject(history.current,{texel})` to save.

## MIDI conversion

[Import MIDI](midi-import.mjs) with `readMidi(file,{texel,signal})` or `importMidi(bytes,{texel})`. The result contains an unsaved version 3 `project` and the number of note starts in `notes`. The compatibility counters `shifted` and `omitted` are both zero. Studio rejects files over these limits before replacing your work.

| Input | Limit |
| --- | --- |
| Standard MIDI File | Format 0 or 1, up to 2 MiB and 128 source tracks |
| Timing | 1 to 32,767 ticks per quarter note, 20 to 400 bpm, and up to 8,192 entries per timing map |
| Length | Up to 256 bars, 33,554,432 ticks, and 17 minutes 4 seconds |
| Instrument tracks | Up to 64 after separating channels within each source track |
| Project | Up to 65,536 notes and controls combined, subject to the 2 MiB JSON limit |

Studio uses the source tick resolution, preserves trailing rests, and rounds the song end up to a whole bar. Imported tracks start at level 100. Drum channel 10 uses the kit, and General MIDI bass programs select bass. Other programs use electric piano unless Studio recognizes its own track label. Program numbers and controller messages carry through MIDI export even if Studio uses a different sound for playback.

Tempo (`FF 51`) and time signature (`FF 58`) changes enter the conductor track on export. Studio keeps the original microsecond values and optional metronome bytes (`clocks` and `thirtySeconds`). When several changes of the same kind share a tick, the last one in file order applies. The MIDI defaults before the first change are 120 bpm and 4/4.

MIDI marker events (`FF 06`) map to sections. Lyric events (`FF 05`) follow their instrument when the source track identifies a single lane. Other lyrics belong to the song. Studio reports skipped text when an event exceeds the text limit, contains unsupported characters, or fails UTF-8 decoding. The conductor carries sections and song lyrics on export.

A note-off or zero-velocity note-on releases the earliest active note with that key on the same track and channel. Overlapping copies of one key can share ambiguous releases. Studio closes unfinished notes at the track end and gives zero-length strikes one tick. Save the project to keep exact note pairings. Keep the source MIDI for aftertouch, release velocities, system-exclusive messages, and unsupported text.

`encodeMidi(project)` writes format 1 with one conductor and one instrument track per Studio track. Version 3 uses the project’s `ppq`. Grids use 480 ticks per beat. A muted track or zero level produces no notes. Level scales each piano-roll velocity and sets grid velocity. Transposition stops at MIDI keys 0 and 127. MIDI carries no Texel patch data, so load the patch separately in your DAW.

## Playback and export

Studio sums the ticks in each tempo segment times the segment’s microseconds per quarter. It converts the total to audio frames and rounds once per event. A project without tempo changes uses `round(tick * 60 * 44100 / (ppq * bpm))` when it has no tempo map. WAV export renders stereo 16-bit PCM in blocks up to four seconds long. At 60 bpm in 4/4, 256 bars produce 45,158,400 frames and a 180,633,644-byte file. The native bridge writes chunks up to 256 KiB. The browser stores the encoded file in a Blob for download.

## Texel presets

Use `readPatch(file,{texel,signal})` from `texel.mjs` to open a Texel patch (`.texel.json` or `.txl`, up to 1 MiB), instrument (`.texel.json`, up to 2 MiB), or Texel `.vstpreset` (up to 23 MiB). A TXP1 preset carries a compiled player. Studio saves only its editable instrument and controls. The entire project must fit in 2 MiB.

Call `applyPatch(track,sound,{texel})` to import the sound or `applyFactory(track,index,{texel})` to replace it with a factory patch. Both return a new Texel track with Color and Motion in whole percentages. Level, transpose, and mute stay in the project.

For a track with a `bank`, export the VST3 preset with `texel.performancePreset(track.bank,effectiveBankControls(track))`. For other Texel tracks, call `texel.vstPreset(effectivePatch(track,{texel}))`. Both paths preserve each imported value while its slider shows the original whole percentage.
