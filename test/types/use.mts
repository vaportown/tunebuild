// Resolves through package.json, the way an app that installed the package does.
import {compileSheet, createPlayer, parseTrack, perform, type LivePlayer} from 'tunebuild';
import {createVoices, planSpeech, presets, type Take, type TakeOutcome} from 'tunebuild/voice';
import {renderLine} from 'tunebuild/voice/render';
import {render, encodeWav} from 'tunebuild/render';

export async function use(context: AudioContext): Promise<[LivePlayer, Take]> {
  const {score, problems} = compileSheet('A\nlofi 80 C\nb:sub\nverse 4 5 b', {seed: 2});
  const player = createPlayer({loop: true});
  if (!problems.length) await player.edit(score, {bar: 5});
  const tempo: number = parseTrack(score).tempo;
  const phrase = await (await createVoices(context)).prepare('Hi.', {voice: {...presets.low, breath: tempo / 200}});
  const take = phrase.play({when: context.currentTime + .1});
  const ended: Promise<void> = take.ended;
  const outcome: TakeOutcome = await take.outcome;
  if (outcome.status === 'failed') throw outcome.error;
  await ended;
  const open: number = take.phone()?.open ?? 0;
  const samples: Float32Array = renderLine(planSpeech('Hi.').line);
  // @ts-expect-error a model that does not exist
  take.set({breath: open + samples.length, volume: 1});
  void [render, encodeWav];
  return [player, take];
}

import {directEdit, applyAttack, createProject, setPattern, patternGrid, createAttackReader, inspectAttacks, serializeProject, automateSection, encodeProjectFile, decodeProjectFile, restoreSnapshot} from 'tunebuild/edits';
export function loadSong(score: string, project: unknown): string {
  const saved = restoreSnapshot({score,project},{recover:true});
  if (saved.recovered) return saved.score;
  return restoreSnapshot({score,project:saved.project}).project.score;
}
export function edit(score:string): string {
  const project = createProject(score);
  const rule = {id:'clave',part:'drums',lane:'cl',from:1,to:4,hits:3,steps:7};
  const draft = setPattern(project, rule);
  const where = {part:'drums',lane:'c',bar:4};
  const read: typeof inspectAttacks = createAttackReader();
  const {cells} = read(draft.score, where);
  const preview = applyAttack(draft, {...where, step:cells[0].step, velocity:48});
  const next = directEdit(preview.project,'rotate the clave one step later');
  const mix = automateSection(next?.project ?? draft, {part:'drums',section:0,parameter:'pan',start:0,end:20});
  const reopened = decodeProjectFile(encodeProjectFile(mix));
  return patternGrid(rule, score).length ? serializeProject(reopened.project) : score;
}

// Check narrow entry points from a consuming project.
import {createPlayer as playerOnly, type SheetPlan} from 'tunebuild/player';
import {parseSheet, vocabulary, compileSheetDetailed, type SheetChange, type LiveOptions} from 'tunebuild/sheet';
// @ts-expect-error Only the root and player modules provide playback.
import {createPlayer as badPlayer} from 'tunebuild/sheet';
// @ts-expect-error The player bundle omits the sheet compiler.
import {compileSheet as badCompiler} from 'tunebuild/player';

const options: LiveOptions = {loop: true};
const player: LivePlayer = playerOnly(options);
const plan: SheetPlan = parseSheet('A\nlofi\n-\nverse 4 5').plan;
const known: boolean = vocabulary.words.role.has('verse');
const instrument: string = vocabulary.instruments[0].id;
void [player, plan, known, instrument, badPlayer, badCompiler];

const changes: SheetChange[] = compileSheetDetailed('A\nlofi\n-\nverse 33 5', {
  measure: ({score}) => perform(parseTrack(score)).sections
}).changes;
for (const change of changes) {
  if (change.field === 'bars') {
    const applied: number = change.applied;
    void applied;
  }
}

import {parseDirection, protectedChanges, partLayer, type Layer} from 'tunebuild/edit-plan';
import {applyDirection} from 'tunebuild/edits/bundler';
const direction = parseDirection('add 3 hits in 7 on clave');
if (direction) {
  const score = 'v19/tempo=120/human=0/d:kit/A=bars:2;d.c:..x./form=A.A';
  const next = applyDirection(score, direction);
  const before = perform(parseTrack(score));
  const layer: Layer = partLayer(before.parts[0]);
  const changed: Layer[] = protectedChanges(before, perform(parseTrack(next.project.score)), [layer]);
  void changed;
}
