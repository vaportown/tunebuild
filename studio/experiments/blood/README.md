# Edit a Studio project

Open `build/Studio.html`, select a step, and press **Audition**. Choose **Copy bar** to duplicate all four tracks after that bar. **Insert bar** adds an empty bar. Use the overview or **Bar** menu to move through the song.

**Play** starts at bar one. Level, pitch, mute, and instrument apply to the whole track. **Clear 16 steps** and **Copy first 8** apply to the selected track in this bar. The editor keeps 32 undo steps. See [files and MIDI](project/README.md).

Choose **Import MIDI** or drop one MIDI file onto the browser editor. Both paths accept format 0 or 1 files up to 2 MiB. If you have unsaved edits, Studio asks before replacing them. Studio places one note per step on four tracks. The import report lists omitted notes and octave changes. Use a single 4/4 tempo between 60 and 180 bpm.

On a Texel track, open **Load patch** and select a `.texel.json`, `.txl`, or `.vstpreset` file up to 1 MiB. Choose **Hold to next note** to sustain a pad or a texture over the empty steps, including across bars. Audition plays one bar when Hold is on. The Studio project keeps your patch with the arrangement. **Save patch** exports a VST3 preset separately from MIDI.

## Rebuild the editor

Run `npm run build` from the Studio package root after changing the JavaScript. For changes to the Blood panel or its browser host, [rebuild the runtime](../../vendor/blood/README.md) first. The [Apple apps](../apple/README.md) embed the same `Studio.html`.
