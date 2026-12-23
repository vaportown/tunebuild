// Resolves through package.json, the way an app that installed the package does.
import {compileSheet, createPlayer, parseTrack, type LivePlayer} from 'tunebuild';
import {createVoices, planSpeech, presets, type Take} from 'tunebuild/voice';
import {renderLine} from 'tunebuild/voice/render';
import {render, encodeWav} from 'tunebuild/render';

export async function use(context: AudioContext): Promise<[LivePlayer, Take]> {
  const {score, problems} = compileSheet('A\nlofi 80 C\nb:sub\nverse 4 5 b', {seed: 2});
  const player = createPlayer({loop: true});
  if (!problems.length) await player.edit(score, {bar: 5});
  const tempo: number = parseTrack(score).tempo;
  const phrase = await (await createVoices(context)).prepare('Hi.', {voice: {...presets.low, breath: tempo / 200}});
  const take = phrase.play({when: context.currentTime + .1});
  const open: number = take.phone()?.open ?? 0;
  const samples: Float32Array = renderLine(planSpeech('Hi.').line);
  // @ts-expect-error a model that does not exist
  take.set({breath: open + samples.length, volume: 1});
  void [render, encodeWav];
  return [player, take];
}
