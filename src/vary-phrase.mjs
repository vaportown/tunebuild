// SPDX-License-Identifier: MIT
import {theory} from 'vapor-music/track';
import {editLine} from './attacks.mjs';
import {openProject,rebaseProject} from './patterns.mjs';

// Keep relative notes relative so the new figure follows later key and
// chord changes. Switch between chord tones in the bass. Move a melodic
// line one step in its own scale, wrapping across octaves at the tonic.
function neighboringPitch({note,pitch,beat},section,frame,bass,up) {
  if (note.name) {
    const {key} = section;
    const chord = bass && section.chords.find(c => c.startBeat <= beat && beat < c.endBeat);
    const tones = chord && theory.parseChord(chord.symbol,key).tones;
    const scale = chord ? Object.values(tones).map(n => (n + chord.root) % 12)
      : key.steps.map(n => (n + key.tonic) % 12);
    for (let i=1; i<=12; i++) {
      const n = pitch + (up ? i : -i);
      if (n >= 0 && n <= 127 && scale.includes(n % 12)) return theory.noteName(n);
    }
    return;
  }
  let {degree,octave} = note;
  if (bass && frame === 'R') {
    if (degree === 1) degree = up ? 5 : 3;
    else if (degree >= 5) {
      degree = up ? 1 : 3;
      if (up) octave++;
    } else degree = up ? 5 : 1;
  } else if (frame === 'V') {
    // A voiced degree indexes the hand, whose size can change by chord.
    degree += degree === 1 || (up && degree < 9) ? 1 : -1;
  } else {
    const size = frame === 'K' ? section.key.steps.length : 7;
    degree += up ? 1 : -1;
    if (degree < 1) { degree += size; octave--; }
    if (degree > size) { degree -= size; octave++; }
    if (degree > 9) return;
  }
  return (note.next ? 'n' : '') + (octave < 0 ? 'd' : 'u').repeat(Math.abs(octave)) + degree;
}

/** Vary the pitch of one eligible attack per bar, preserving rhythm and touch. */
export function varyPhrase(project,{part,from,to,keep=[],seed=1}) {
  const current = openProject(project);
  if (!Number.isSafeInteger(seed) || seed < 0) throw new RangeError('Choose a nonnegative integer seed.');
  if (!Array.isArray(keep) || keep.includes(part)) throw new RangeError('Unlock this part to vary its notes.');
  const rules = current.rules.filter(r => r.part === part);
  const result = editLine(current.score,{part,from,to,keep,links:current.links},({bar,section,frame,seat,candidates}) => {
    if (!candidates.length || rules.some(r => r.from <= bar && bar <= r.to)) return;
    const bass = seat.id === 'bass' || (seat.role === 'bass' && seat.id !== 'lead');
    // Preserve the opening attack when there is a choice. Use the song
    // position, so a smaller selection regenerates the same phrase.
    const first = candidates.length > 1 ? 1 : 0;
    const index = first + (seed % (candidates.length-first) + bar) % (candidates.length-first);
    const hit = candidates[index];
    const up = (seed % 2 + bar) % 2 === 0;
    const pitch = neighboringPitch(hit,section,frame,bass,up);
    if (pitch) return {step:hit.step,pitch};
  });
  return rebaseProject(current,result.score,result.links);
}
