// SPDX-License-Identifier: MIT
// Every entry point returns a candidate. Only the caller decides whether to keep it.
import {parseTrack, perform, lane} from 'vapor-music/track';
import {createProject, openProject, rebaseProject, setPattern} from './patterns.mjs';
import {inspectAttacks, editAttack, transferPhrase} from './attacks.mjs';

import {parseDirection} from './edit-plan.mjs';
import {varyPhrase} from './vary-phrase.mjs';
export {createAttackReader,inspectAttacks,attackAtEvent,editAttack,transferPhrase,validateLinks} from './attacks.mjs';
export {varyPhrase} from './vary-phrase.mjs';
export * from './patterns.mjs';
export * from './project-file.mjs';

function apply(input, request, change) {
  const project = openProject(input);
  const result = change(project.score, {...request, links:project.links});
  return {project:rebaseProject(project, result.score, result.links), changed:result.changed,
    bars:result.bars, masked:result.masked ?? [], detached:result.detached ?? false};
}
export const applyAttack = (project, request) => apply(project, request, editAttack);
export const applyPhrase = (project, request) => apply(project, request, transferPhrase);

function voice(word) {
  const key = word.replace(/^(?:the |a )/, '').replace(/s$/, '').replace(/^hi[ -]?hat$/, 'hat')
    .replace('open hat', 'open').replace('closed hat', 'hat');
  const id = lane(key);
  if (!id) throw Error('Choose a drum voice such as clap, kick, or hi-hat.');
  return id;
}
function kit(project, part) {
  const p = perform(parseTrack(project.score));
  const kits = p.parts.filter(v => !v.hidden && v.kind === 'kit');
  const chosen = kits.find(v => v.id === part) ?? (kits.length === 1 && kits[0]);
  if (!chosen) throw Error('Select one drum kit for this edit.');
  return {part:chosen.id, bars:p.sections.reduce((n,s) => n+s.bars,0)};
}
function hit(project, {voice:name, bar, index, props}, options) {
  const addr = {part:kit(project, options.part).part, lane:voice(name), bar};
  const hits = inspectAttacks(project.score, addr).cells.filter(c => !c.rest);
  const cell = hits.at(index);
  if (!cell) throw Error('That bar has no matching hit.');
  const request = {...addr, step:cell.step, voice:cell.voice, keep:options.keep};
  for (const key of ['action','articulation','velocity']) if (props[key] !== undefined) request[key] = props[key];
  if (props.offset !== undefined) request.offset = props.offset + cell.offset;
  return {kind:'note', request, ...applyAttack(project, request)};
}

function selected(project, name, id) {
  const key = name && name !== 'it' && name !== 'pattern' ? voice(name) : null;
  const rules = project.rules.filter(r => key ? r.lane === key : !id || r.id === id);
  if (rules.length !== 1) throw Error('Select one rhythm to change.');
  return rules[0];
}

export function directEdit(input, request, options = {}) {
  const direction = parseDirection(request);
  return direction && applyDirection(input, direction, options);
}

/** Resolve a parsed direction against the current selection and locks. */
export function applyDirection(input, direction, options = {}) {
  const project = typeof input === 'string' ? createProject(input) : openProject(input);
  if (direction.kind === 'note') return hit(project, direction, options);
  const pattern = rule => {
    const next = setPattern(project, rule, {keep:options.keep ?? []});
    return {kind:'rhythm', project:next, rule:next.rules.find(r => r.id === rule.id)};
  };
  if (direction.kind === 'rotate') {
    const r = selected(project, direction.voice, options.ruleId);
    const d = direction.steps;
    if (!Number.isSafeInteger(d) || d < -999 || d > 999) throw Error('Choose a rotation within 999 steps.');
    return pattern({...r, rotate:((r.rotate+d)%r.steps+r.steps)%r.steps});
  }
  if (direction.kind === 'silence') {
    const r = selected(project, direction.voice, options.ruleId), bar = direction.bar;
    const s = perform(parseTrack(project.score)).sections.find(v => v.startBar < bar && bar <= v.startBar+v.bars);
    if (!s || bar < r.from || bar > r.to) throw Error('Choose a bar in this pattern.');
    if (r.mode === 'accent') throw Error('An accent pattern changes volume. Choose a hit or gate pattern to silence notes.');
    const eighths = s.beatsPerBar * 2;
    const width = r.clock === 'bar' ? r.steps : eighths;
    const count = width / eighths;
    if (!Number.isInteger(count) || count > width) throw Error('Choose a pattern that divides an eighth into whole steps.');
    const first = direction.edge === 'first' ? 0 : width-count;
    const rest = Array.from({length:count}, (_,i) => ({bar,at:(first+i)/width,value:'rest'}));
    const keep = r.overrides.filter(x => x.bar !== bar || !rest.some(y => Math.abs(y.at-x.at) < 1e-9));
    return pattern({...r, overrides:[...keep,...rest]});
  }
  const from = direction.from ?? options.from ?? 1;
  const end = direction.to ?? options.to;
  if (direction.kind === 'variation') {
    const bass = direction.target === 'bass';
    const p = perform(parseTrack(project.score));
    const choices = p.parts.filter(v => !v.hidden && v.kind === 'pitched' && (bass
      ? v.id === 'bass' || v.role === 'bass' && v.id !== 'lead'
      : v.id === 'lead' || v.role === 'melody' && v.id !== 'bass'));
    const target = choices.find(v => v.id === options.part) ?? (choices.length === 1 && choices[0]);
    if (!target) throw Error('Select one ' + (bass ? 'bass' : 'melody') + ' part for this variation.');
    const part = target.id, to = end ?? p.sections.reduce((n,s) => n+s.bars,0);
    const next = varyPhrase(project,{part,from,to,keep:options.keep});
    return {kind:'variation',part,from,to,project:next};
  }
  if (direction.kind !== 'rhythm') throw Error('Choose a local edit.');
  const {part,bars} = kit(project,options.part);
  const {voice:name,hits,steps,clock,mode} = direction;
  const ids = new Set(project.rules.map(r => r.id));
  let n = 1;
  while (ids.has('p'+n)) n++;
  const id = 'p'+n;
  return pattern({id,part,lane:voice(name),from,to:end ?? bars,hits,steps,clock,mode});
}
export * from './scenes.mjs';
