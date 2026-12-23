// The stock planner owns weak forms, IPA, stress, and timing.
// Load the supplemental pronunciations only for a spoken line.
import { speech } from './speech.mjs';

export async function planEnglish(text, options = {}) {
  if (options.dictionary != null) return speech(text, options);
  let dictionary;
  try {
    dictionary = (await import('./lexicon.mjs')).default;
  } catch {
    // An unavailable chunk must not disable the built-in voice.
  }
  return speech(text, { ...options, dictionary });
}

export async function englishSpeech(text, options) {
  return (await planEnglish(text, options)).line;
}
