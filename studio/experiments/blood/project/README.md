# Save and reopen a Studio project

Run `npm test` from the source root to check both project versions and MIDI conversion.

## Project versions

A UTF-8 document up to 2 MiB holds a version, a nonblank `title` up to 96 UTF-16 code units, an integer `bpm` from 60 to 180, and four ordered `tracks`. The reader rejects unknown fields and unsupported versions. The file contains no audio samples, remote asset references, credentials, or undo history.

| Version | Song length | Notes per track |
| --- | --- | --- |
| 1 | One bar. Omit `bars`. | 16 |
| 2 | An integer `bars` from 2 through 256 | `bars * 16` |

Adding the second bar upgrades the document to version 2. Deleting down to one bar restores the version 1 shape. A step in bar `b` starts at index `(b - 1) * 16` for one-based bar numbers.

| Track field | Accepted values |
| --- | --- |
| `instrument` | `epiano`, `bass`, `kit`, or `texel` |
| `notes` | One flat array of sixteenth-note positions in 4/4. Each holds a MIDI key from 36 to 84 or `-1` for a rest |
| `muted` | Boolean |
| `level`, `color`, `motion` | Integers from 0 to 100 |
| `transpose` | Integer from -12 to 12 semitones |
| `preset` | Factory index from 0 to 59 |
| `hold` | Optional boolean on Texel tracks. When true, a key stays down until the next note or the end of the song. The default is one step. |
| `patch` | Optional on Texel tracks. A validated Texel patch overrides the factory sound |

Pass the public module as `{texel}` to open, edit, or save a document with any Texel track. A host without Texel rejects that project before changing the open document. Install the same public engine to recover the sound.

Call `readProject(file,{texel,signal})` for a file or `parseProject(text,{texel})` for stored JSON. Call `history.reset(candidate)` on the history instance only after a successful read. Abort an older read if another file opens first. Validation failures preserve both undo and redo. Each `push` commits a distinct snapshot and retains up to 32 undo steps. Use `serializeProject(history.current,{texel})` to save.

## MIDI conversion

`encodeMidi(project)` writes a format 1 MIDI file at 480 ticks per beat. A tempo track precedes four instrument tracks. All five tracks end at the final bar line, including trailing rests. Mute and zero level leave a track silent. Transpose, held Texel notes, and the kit map match playback. Level determines velocity. Texel notes export without patch data, so load the patch separately in your DAW.

`readMidi(file,{texel,signal})` and `importMidi(bytes,{texel})` in [midi-import.mjs](midi-import.mjs) return `{project,notes,shifted,omitted}`. The import accepts Standard MIDI Files in format 0 or 1 up to 2 MiB, 128 MIDI tracks, 65,536 note starts, and 256 bars. Use ticks per quarter note, 4/4, and one tempo that rounds to 60 through 180 bpm.

Studio quantizes note starts to the nearest sixteenth, plays each for a step, and averages velocities per track. The importer recognizes Studio track names, General MIDI bass programs, and drums on channel 10. Other pitched programs play through electric piano. Program changes within a track, controllers, and pedal data do not carry over.

For dense files, the editor gives the busiest parts priority and spreads simultaneous attacks into available tracks. The import report counts supported notes, pitches moved by octaves, and omissions when a part or drum has no matching space. Keep the source MIDI to preserve the original performance. Import creates an unsaved Studio project.

## Playback and export

Each track uses one continuous renderer. Studio computes each step boundary as `round(step * 15 * 44100 / bpm)` samples from the song start. WAV export consumes a bar at a time and stores stereo 16-bit PCM. At 60 bpm, 256 bars produce 45,158,400 frames and a 180,633,644-byte file. The native bridge writes chunks up to 256 KiB. The browser retains the encoded file in a Blob for download.

## Texel presets

Use `readPatch(file,{texel,signal})` from `texel.mjs` to open a Texel web download (`.texel.json`), a TXL1 or TXL2 component (`.txl`), or Texel `.vstpreset` up to 1 MiB. Call `applyPatch(track,patch,{texel})` to import the sound or `applyFactory(track,index,{texel})` to replace it with a factory preset. Both return a new Texel track with color and motion rounded to whole percentages. Export the current sound with `texel.vstPreset(effectivePatch(track,{texel}))`. Track level, transpose, and mute stay in the project.
