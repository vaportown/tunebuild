# Save and reopen a Studio project

Run `npm test` from the source root to check all three project versions and MIDI conversion.

## Project versions

Studio creates and saves version 3 projects. Opening a four-track grid converts each attack to a timed note, including held keys. Several notes can start on the same tick, even on the same track. The project library can also read and serialize versions 1 and 2 directly.

| Version | Length in 4/4 | Tracks | Notes |
| --- | --- | --- | --- |
| 1 | One bar, omit `bars` | Four | `notes` with 16 steps |
| 2 | `bars` from 2 through 256 | Four | `notes` with `bars * 16` steps |
| 3 | `bars` from 1 through 256 | One to 64 | `events` in ticks at the project’s `ppq` resolution |

Each document is UTF-8 JSON up to 2 MiB. It includes `version`, a nonblank `title` up to 96 UTF-16 code units, integer `bpm` from 60 to 180, and ordered `tracks`. The reader rejects unsupported versions, extra fields, and notes outside the song. Audio samples and undo history stay outside the file.

### Piano roll

A tick measures a fraction of a beat. `ppq` gives the number of ticks per quarter note, from 1 through 32,767. At 480 ticks per beat, the second bar starts at tick 1,920. This note starts seven ticks later and lasts half a beat.

```json
{"start":1927,"duration":240,"pitch":60,"velocity":84}
```

Each track has an `events` array, which can be empty. Use integer `start` values from zero and `duration` values of at least one tick. A note must end by `bars * 4 * ppq`. Use MIDI `pitch` from 0 to 127, including drum keys, and `velocity` from 1 to 127. Studio orders notes by start time and keeps the order of simultaneous notes.

An optional `controls` array stores messages as `{tick,controller,value}`. Ticks run from zero through the end of the song. Use integers for all three fields.

| Controller | Meaning | Value |
| --- | --- | --- |
| 0 to 127 | MIDI control change, including volume (7), pan (10), expression (11), and sustain (64) | 0 to 127 |
| 128 | Pitch bend | 0 to 16,383 with center at 8,192 |
| 129 | Program change | 0 to 127 |

Optional track fields include `channel` from 0 to 15, initial `program` from 0 to 127, and a printable `name` up to 96 UTF-16 code units. The importer skips invalid names, including markup and URLs. Use `rollTrack(instrument,bars)` from [roll.mjs](roll.mjs) to add an empty track.

[Bar edits](arrangement.mjs) move notes by start time and controllers, sections, and lyrics by tick. Copying a bar duplicates attacks inside it. A held note from the preceding bar continues without a second attack. Shortening the song clips any note that would extend past the new end.

### Timed text

Version 3 accepts optional `sections` and `lyrics` arrays at the project root. A section uses `{"tick":0,"text":"Intro"}`. A lyric can also specify a zero-based instrument track, as in `{"tick":480,"text":"test","track":0}`. Without `track`, the lyric belongs to the song. Removing a track moves its lyrics to the song.

Ticks run from zero through `bars * 4 * ppq`, inclusive. The arrays can contain up to 8,192 entries combined, within the project size limit. Each entry takes up to 192 UTF-16 code units of nonblank, printable text. Studio rejects angle brackets, control characters, and source URLs. Use **Sections & lyrics** to edit these entries in either timeline view.

### Step grid

Versions 1 and 2 use MIDI keys 36 through 84, with `-1` for a rest. Each position spans a sixteenth note. Adding a second bar creates version 2. Deleting down to one bar restores version 1.

Call `asRoll(project)` to convert a grid to version 3 at 480 ticks per beat. It maps drums to their sounding keys, expands held notes, and sets velocity to 100. It keeps the mixer settings and returns a version 3 input unchanged.

### Track settings

| Field | Accepted values |
| --- | --- |
| `instrument` | `epiano`, `bass`, `kit`, or `texel` |
| `muted` | Boolean |
| `level`, `color`, `motion` | Integers from 0 to 100 |
| `transpose` | Integer from -12 to 12 semitones |
| `preset` | Factory index from 0 to 59 |
| `hold` | Optional boolean on Texel tracks. In a grid it holds a key until the next attack or song end. In a piano roll each event supplies its duration. |
| `patch` | Optional Texel patch that overrides the factory sound |

Pass the public module as `{texel}` to open, edit, or save a project containing a Texel track. A build without Texel rejects that project before changing the open document.

### File operations and undo

Call `readProject(file,{texel,signal})` for a file or `parseProject(text,{texel})` for stored JSON. Abort a pending read before opening another file. Call `history.reset(candidate)` on the history instance after a successful read. Validation failures preserve undo and redo. Each `push` saves a distinct snapshot and keeps up to 32 undo steps. Use `serializeProject(history.current,{texel})` to save.

## MIDI conversion

[Import MIDI](midi-import.mjs) with `readMidi(file,{texel,signal})` or `importMidi(bytes,{texel})`. The result contains an unsaved version 3 `project` and the number of note starts in `notes`. The compatibility counters `shifted` and `omitted` are both zero. Studio rejects files over these limits before replacing your work.

| Input | Limit |
| --- | --- |
| Standard MIDI File | Format 0 or 1, up to 2 MiB and 128 source tracks |
| Timing | Ticks per beat, 4/4, one tempo rounding to 60 through 180 bpm, up to 256 bars |
| Instrument tracks | Up to 64 after separating channels within each source track |
| Project | Up to 65,536 notes and controls combined, subject to the 2 MiB JSON limit |

Studio uses the source tick resolution, preserves trailing rests, and rounds the song end up to a whole bar. Imported tracks start at level 100. Drum channel 10 uses the kit, and General MIDI bass programs select bass. Other programs use electric piano unless Studio recognizes its own track label. Program numbers and controller messages carry through MIDI export even if Studio uses a different sound for playback.

MIDI marker events (`FF 06`) map to sections. Lyric events (`FF 05`) follow their instrument when the source track identifies a single lane. Other lyrics belong to the song. Studio reports skipped text when an event exceeds the text limit, contains unsupported characters, or fails UTF-8 decoding. The conductor carries sections and song lyrics on export.

A note-off or zero-velocity note-on releases the earliest active note with that key on the same track and channel. Overlapping copies of one key can share ambiguous releases. Studio closes unfinished notes at the track end and gives zero-length strikes one tick. Save the project to keep exact note pairings. Keep the source MIDI for aftertouch, release velocities, system-exclusive messages, and unsupported text.

`encodeMidi(project)` writes format 1 with one conductor and one instrument track per Studio track. Version 3 uses the project’s `ppq`. Grids use 480 ticks per beat. A muted track or zero level produces no notes. Level scales each piano-roll velocity and sets grid velocity. Transposition stops at MIDI keys 0 and 127. MIDI carries no Texel patch data, so load the patch separately in your DAW.

## Playback and export

Studio converts a piano-roll tick to a sample position with `round(tick * 60 * 44100 / (ppq * bpm))`. Each grid step uses `round(step * 15 * 44100 / bpm)`. WAV export renders stereo 16-bit PCM one bar at a time. At 60 bpm, 256 bars produce 45,158,400 frames and a 180,633,644-byte file. The native bridge writes chunks up to 256 KiB. The browser stores the encoded file in a Blob for download.

## Texel presets

Use `readPatch(file,{texel,signal})` from `texel.mjs` to open a Texel web download (`.texel.json`), a TXL1 or TXL2 component (`.txl`), or Texel `.vstpreset` up to 1 MiB. Call `applyPatch(track,patch,{texel})` to import the sound or `applyFactory(track,index,{texel})` to replace it with a factory preset. Both return a new Texel track with color and motion rounded to whole percentages. Export the current sound with `texel.vstPreset(effectivePatch(track,{texel}))`. Track level, transpose, and mute stay in the project.
