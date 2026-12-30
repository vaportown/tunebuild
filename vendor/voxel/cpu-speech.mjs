import english, { englishEnsemble } from "./english-speech.mjs";
import { createSpeechRenderer } from "./speech-engine.mjs";

const render = createSpeechRenderer(english, englishEnsemble());

import { shapeLipReleases } from './speech-release.mjs';
import { finish } from './finish.mjs';
import { plan } from './plan.mjs';

export function renderSpeech(line, voice, preset = 'sm2') {
  const pcm = render(line, voice, preset);
  if (preset === 'sm2') {
    const score = plan(line, voice?.lead);
    finish(pcm, score);
    shapeLipReleases(pcm, score);
  }
  return pcm;
}
