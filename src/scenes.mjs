// SPDX-License-Identifier: MIT
import {formatTrack} from 'vapor-music/track';
import {performanceFor} from 'vapor-music/check';
import {describeSound} from 'vapor-music/audio';
import {openProject, rebaseProject} from './patterns.mjs';

const bounds = {vol:[-60,18], pan:[-100,100], rev:[0,100], dly:[0,100]};
const requireMix = (condition, message) => { if (!condition) throw new RangeError(message); };
// The mixer interpolates even at the last point. Decimal values can differ
// by a few ulps from the numbers written in the score.
const sameRamp = (a,b) => a.every((n,i) => Math.abs(n - b[i]) < 1e-12);

function inspect(score, part) {
  const p = performanceFor(score), player = p.parts.find(v => v.id === part && !v.hidden);
  requireMix(player, 'Choose a part in the song.');
  const mix = describeSound(p)[player.index];
  const active = new Set(p.events.filter(e => e.part === player.index).map(e => e.section));
  const sections = p.sections.map(({index, name, startBar, bars, start, end}) => ({
    section:index, name, from:startBar + 1, to:startBar + bars, start, end, active:active.has(index),
    ...Object.fromEntries(Object.keys(bounds).map(key => [key, mix[index][key] ?? [0,0]])),
  }));
  return {p, player, sections};
}

// Use the mixer's values, including instrument defaults and any automation
// that spans the whole song. The same written scene may have several takes.
export function sectionMix(score, part) {
  return inspect(score, part).sections;
}

function occurrence(track, section) {
  const name = track.form[section];
  if (track.form.indexOf(name) === track.form.lastIndexOf(name) && !track.scenes.some(s => s.base === name))
    return track.scenes.find(s => s.name === name);
  let n = section + 1;
  while (track.scenes.some(s => s.name === 'Mix' + n)) n++;
  const scene = {name:'Mix' + n, base:name, fields:[]};
  track.scenes.push(scene);
  track.form[section] = scene.name;
  return scene;
}

/** Write a level or effect ramp over a single occurrence, leaving its notes alone. */
export function automateSection(project, {part, section, parameter, start, end = start, keep = []}) {
  const before = openProject(project);
  const {p, player, sections} = inspect(before.score, part);
  const layer = player.kind === 'kit' ? 'groove' : player.id === 'lead' || player.role === 'melody' ? 'melody' : 'harmony';
  requireMix(!keep.includes(layer), 'Unlock ' + layer + ' before changing this part.');
  requireMix(!keep.includes('instruments'), 'Unlock instruments before changing the mix.');
  requireMix(Number.isInteger(section) && sections[section], 'Choose a section in this song.');
  requireMix(sections[section].active, 'This part is silent in that section. Choose one where it plays.');
  requireMix(typeof parameter === 'string' && Object.hasOwn(bounds, parameter), 'Choose volume, pan, room, or echo.');
  const [min, max] = bounds[parameter];
  requireMix([start,end].every(n => Number.isFinite(n) && n >= min && n <= max),
    'Set both values between ' + min + ' and ' + max + '.');
  requireMix(!sameRamp(sections[section][parameter],[start,end]), 'Choose a different start or end value.');

  // On a drum kit, .rev plays a reverse cymbal. Its room send is .fx.rev.
  const sub = player.kind === 'kit' && parameter === 'rev' ? 'fx.rev' : parameter;
  const value = start === end ? String(start) : start + '~' + end;
  const scene = occurrence(p.track, section);
  const old = scene.fields.findLast(f => f.target === part && f.sub === sub);
  if (old) old.value = value;
  else scene.fields.push({target:part, sub, value});

  const next = rebaseProject(before, formatTrack(p.track));
  const result = inspect(next.score, part);
  requireMix(JSON.stringify(p.events) === JSON.stringify(result.p.events), 'The mix would change notes in this take.');
  for (const row of result.sections) {
    for (const key of Object.keys(bounds)) {
      const expected = row.section === section && key === parameter ? [start,end] : sections[row.section][key];
      requireMix(sameRamp(row[key],expected), 'The mix would affect another section.');
    }
  }
  return next;
}
