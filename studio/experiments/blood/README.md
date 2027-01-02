# Edit a Studio project

Open `build/Studio.html` to try a note edit. Studio supports up to 64 tracks and 256 bars.

1. Tap an empty row to draw a note. Drag the note to move it or its right edge to change the length. Choose **Audition** to hear that note. **Esc** cancels a drag.
2. Shift-click notes to select a chord. Drag to move them together, or use the arrow keys. Shift with up or down moves an octave. Shift with left or right changes length. **Duplicate** repeats the selection after its last release.
3. Drag the velocity marker below the roll. For a precise edit, enter pitch, start, length, or velocity in the fields below. Start and length use the project’s ticks per beat. Hold Alt while dragging to bypass snapping.
4. Change **Velocity** to volume, pan, expression, sustain, or pitch bend. Click to add a point, drag to change it, or Alt-click it to delete it.
5. Pick a track to bring its notes forward. **All tracks** shows the other parts behind it. Add a track with **+**. Level, transpose, mute, and instrument apply to the whole track.
6. Tap the ruler or the song overview to set the playhead, then press **Play**. Zoom into a passage and press **Loop view** to repeat it. **Fit** shows the whole timeline. **Copy bar** repeats a bar across all tracks.

Choose **Tracks** to see up to four instrument lanes with separate keyboards and a shared playhead. Drag across the lanes to scrub, or click a note to open it in the piano roll. Select a track in the sidebar to view its group. The arrow keys move by bar or track.

Select **Felt upright** for a softer attack. Change a note’s velocity and press **Audition** to compare. Save a Studio project to keep that sound on the track.

Use **Timing** to add a change at the cursor or enter a tick. At 120 bpm, a bar of 4/4 takes two seconds. Change the second bar to 60 bpm and it takes four seconds. Changing meter starts a new bar at the chosen tick.

Choose **Sections & lyrics** to label a section or place a lyric on the timeline. Set its tick, edit the text, and save the project or export MIDI. Section markers and timed lyrics survive both paths. Studio keeps up to 8,192 combined entries within the file size limit. Each entry can use up to 192 UTF-16 code units. Copying a bar includes its labels.

Choose **Steps** for a 16-step pattern. The grid shows the first supported attack in each cell, four adjacent tracks at a time. Switch back to **Piano roll** to edit the rest of a chord, see off-grid timing, or select another group of tracks. Switching views preserves the project. **Clear 16 steps** and **Copy first 8** affect every attack in the affected part of the current track, including notes outside the step display. Undo restores the edit.

Drop a MIDI file on the roll or choose **Import MIDI**. Studio opens format 0 or 1 files up to 2 MiB with tempo changes from 20 to 400 bpm and meter changes. The piano roll keeps overlapping notes, timing, lengths, velocities, and controllers. Save a project for exact note pairings when notes on the same key overlap. Keep the original for aftertouch. See [MIDI conversion](project/README.md#midi-conversion) for limits.

Select a track with notes and choose **Build instrument**. Try a movement preset, or map up to six WAV files by key and velocity. Compare a fitted sound, a sample, and a fitted sound with its recorded attack. The audio stays on your device.

Choose **Hear in track** for a level-matched comparison with the current sound. Studio plays the selected loop or starts at the bar in view, for up to 12 seconds. **Use on track** keeps the notes and replaces the sound. Undo restores the previous sound.

On a Texel track, **Load patch** opens a `.texel.json`, `.txl`, or `.vstpreset` file. **Save instrument** or **Save patch** exports a VST3 preset separately from MIDI. Instruments require Texel 0.4 or later. A [project](project/README.md) includes the editable sounds and has a 2 MiB limit.

## Rebuild the editor

Run `npm run build` from the Studio package root after changing the JavaScript. For changes to the Blood panel or its browser host, [rebuild the runtime](../../vendor/blood/README.md) first. The [Apple apps](../apple/README.md) embed the same `Studio.html`.
