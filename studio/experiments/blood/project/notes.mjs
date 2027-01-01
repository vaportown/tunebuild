// Shared by playback and MIDI. The kit repeats its twelve voices every octave.
const kit=[36,37,38,39,41,45,42,47,44,49,46,51];
export function kitPitch(midi) {
  const index=kit.indexOf(midi);
  return index<0?-1:60+index;
}

export function soundingPitch(track,step) {
  const note=track.notes[step];
  if (note===-1) return -1;
  const pitch=note+track.transpose;
  return track.instrument==='kit'?kit[pitch%12]:pitch;
}

// The first empty step ends a normal gate. Held notes span the rests
// up to the next attack, even when that attack falls in a later bar.
export function gateEnd(notes,step,hold) {
  let end=step+1;
  if (hold) while (end<notes.length && notes[end]===-1) end++;
  return end;
}

export const auditionSeconds=(track,bpm)=>track?.hold?240/bpm:.65;
