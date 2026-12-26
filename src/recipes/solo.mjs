// SPDX-License-Identifier: MIT
// A low left-hand note alternates with an upper voice drawn from the chord.
// Use one part so edits, export, and playback keep both hands together.
export function soloKeys({p, section, fields, band, meter, energy}) {
  if (p.planned || !p.intent.only || band.length !== 1) return;
  const [{id, inst}] = band;
  if (!/^(?:piano|upright|epiano|wurli)\b/.test(inst)) return;
  const ternary = meter.id === '3/4' || meter.id === '6/8';
  if (!ternary && !meter.common) return;
  const shapes = ternary ? [
    ['d1-2+3-4-', 'd134-2-', 'd1-2+4-3-', 'd1+3---2-'],
    ['d1-32+4-3', 'd1-3+4--2', 'd13-2+4-3', 'd1-2+3---'],
    ['d1-24-3', '1+4-.32-', 'd1-2-34', 'd1+3-2-1-'],
    ['d1+4-3-2-', 'd1-3-2+4-', 'd1-4-3-', 'd1-2+4-3-'],
  ] : [
    ['d1-2+4--32-', 'd1-3-2+4---', 'd1-2+3-4-2-', 'd1+3---24--'],
    ['d1-342+3-4-', 'd1-32-3+4--', 'd1-2+4-3-2-', 'd1-3+4---2-'],
    ['d1--23+4---', 'd1-43-2+3-.', 'd1-2+3---4-', '1+3--24--.'],
    ['d1+4-3-2-3-', 'd1-2+3--24-', 'd1-24-3-2', 'd1-2+3-----'],
  ];
  const turn = section.harmony === 'away' || section.lead === 'invert';
  const r = p.r.fork(733);
  const call = r.pick(shapes);
  const answer = r.pick(shapes.filter(shape => shape !== call));
  const cadence = ternary ? 'd1-2+3+4---' : 'd1-2+3+4-----';
  const phrase = turn ? [...answer, ...call] : [...call, ...answer];
  if (r() < .5) phrase[3] = ternary ? '1+3--42-' : '1+3--24-3-';
  if (energy < .5) for (let i = 1; i < phrase.length; i += 2) phrase[i] = ternary ? '1+3----.' : '1+3-----..';
  if (section.into === 'fade' || section.bars >= 8) phrase[Math.min(8, section.bars) - 1] = cadence;
  fields.set(id, 'V' + phrase.slice(0, section.bars).join(','));
}
