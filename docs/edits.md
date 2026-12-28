# Edit one hit and keep a rhythm editable

This example delays the last clap by 24 milliseconds and adds a three-in-seven clave. The last eighth of bar 4 stays silent even after a rotation, a save, and a rotation back. Run the example from a built SDK checkout with Node.js 24.

```js
import {parseTrack, perform, trackMidi} from 'tunebuild'
import {createProject, directEdit, encodeProjectFile, decodeProjectFile} from 'tunebuild/edits'

const score = 'v19.Second-Pass/tempo=120/key=Dm/human=0/auto=off/drums:k909/bass:sub/keys:epiano/A=chords:Dm9,Gm7;drums:~house;bass:~pump;keys:~stabs/form=A.A'
const original = createProject(score)
const edit = (project, text) => directEdit(project, text).project
const clap = edit(original, 'Delay the last clap in bar 4 by 24 ms and set velocity to 48')
const pulse = edit(clap, 'Add a 3-in-7 clave')
const pinned = edit(pulse, 'Keep the last eighth of bar 4 silent on the clave')
const later = edit(pinned, 'Rotate the clave one step later')

const file = encodeProjectFile(later, {keep:['melody']})
const saved = decodeProjectFile(file)
const earlier = directEdit(saved.project, 'Rotate it one step earlier', {keep:saved.keep})
const notes = perform(parseTrack(earlier.project.score))
const midi = trackMidi(notes)
console.log(notes.events.length, notes.events.filter(e => e.lane === 'cl').length)
```

Expect 165 played notes, including 13 clave hits. The edited clap starts at 7.524 seconds. Save `file` as UTF-8 text with a `.tunebuild` extension to continue in the browser. Use `midi` for the played notes. The score alone can play the same notes but cannot recover the clock, overrides, and links.

## Route a local edit

Use `tunebuild/edit-plan` to recognize a whole request before loading the editor. It has no engine dependency. Only a `null` result leaves the request unhandled. A locked part or a missing target produces an error when you apply a recognized direction. Show that error and keep the current project.

```js
import {parseDirection} from 'tunebuild/edit-plan'

async function preview(project, request, keep) {
  const direction = parseDirection(request)
  if (!direction) return null
  const {applyDirection} = await import('tunebuild/edits')
  return applyDirection(project, direction, {keep})
}
```

If your bundler already resolves `vapor-music` 2.17.0, import `tunebuild/edits/bundler` to share that copy. The standalone `tunebuild/edits` includes its own engine. Browser hosts can serve `edit-plan.js` and `edits.js` from `dist/`.

Use `partLayer(playedPart)` and `protectedChanges(before, after, keep)` from `tunebuild/edit-plan` to check a variation. Pass the two performances and the layers to preserve. The result lists the protected layers that changed. `groove` covers kits. `melody` covers the lead and other melody voices. `harmony` covers the chord chart and accompaniment, including bass. `instruments` protects the instrument choices separately.

## Choose an edit

| Operation | What the caller controls |
| --- | --- |
| `inspectAttacks(score, {part, lane, bar, links})` | Read written cells, rests, ties, chord members, and how many bars share a position. Omit the drum lane on a pitched part. |
| `createAttackReader()` | Create one reader per editor panel. Call `read(score, request)` like `inspectAttacks`. It reuses the last validated score and checks each selection and its links. |
| `attackAtEvent(score, event)` | Resolve a performed event to its written address. Choose a voice manually if several play in unison. |
| `applyAttack(project, request)` | Change velocity, offset in milliseconds, articulation, pitch, or length. Insert on a rest or remove a hit. Choose `hit`, `passes`, `section`, or `linked` scope. Inspect the changed and masked bars before accepting `.project`. |
| `applyPhrase(project, request)` | Take timing, accents, articulation, both timing and accents, or whole phrases from another bar or score. Use `link` for shared repeats in one project. |
| `setPattern(project, rule, {keep})` | Write drum hits, accent attacks, or gate notes. `clock: 'bar'` fits each cycle to a bar. `'eighths'` counts across bar lines from the first selected bar. A positive rotation moves hits later. `every: 4` selects each fourth cycle. |
| `patternGrid(rule, score)` | Draw the projected slots for the score’s meter. A pin uses the song bar and a fraction of that bar. A change that puts a pin between steps fails. |
| `varyPhrase(project, request)` | Change one eligible pitch per bar. A seed repeats the choice. Pinned exceptions and bars with active rules for this part stay in place. |
| `sectionMix(score, part)` and `automateSection(project, request)` | Read or ramp volume, pan, room send, or echo send during a section occurrence. |

Bars and steps start at one. Section occurrences and chord voices start at zero. A gate can change the humanized timing or touch inside the selected phrase. Preview the result before committing. See the [edit types](../src/edits.d.mts) for the request and return types.

## Keep the accepted take

Pass protected layers as `keep` on each request. Read the saved locks from the file again after reopening. `directEdit` returns `null` for an unsupported direction and throws on an invalid selection. Catch a refused edit and keep the prior project. Replace the accepted project only if the selection and project revision match the preview.

Store the whole project for Undo, even when an edit leaves the score unchanged. The two clocks play identical notes at three hits in eight steps in 4/4. At seven steps over four bars they play 12 or 14 hits before pins.

`decodeProjectFile` checks the stored rules against the score. With `{recover:true}`, an incompatible rule can return a playable snapshot marked `recovered`. Keep the source file and offer a separate save. A malformed wrapper or unplayable snapshot fails.

If your app stores the score alongside the project, call `restoreSnapshot({score, project}, {recover:true})` after loading both. You get `{project}` when the rules and links reproduce the saved score, or `{score, recovered:true}` when only the saved notes can play. Omit `recover` to reject incompatible editing data. Retry a failed download before attempting recovery.

Run `node tools/check-patterns.mjs` after building to compare drum, accent, and gate edits across 150 styles and three seeds. The report separates changed scores, unchanged performances, absent targets, and refused edits.
