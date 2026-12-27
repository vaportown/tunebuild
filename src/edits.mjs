// SPDX-License-Identifier: MIT
// Every entry point returns a candidate. Only the caller decides whether to keep it.
import {parseTrack, perform, lane} from 'vapor-music/track';
import {createProject, openProject, rebaseProject, setPattern} from './patterns.mjs';
import {inspectAttacks, editAttack, transferPhrase} from './attacks.mjs';

import {varyPhrase} from './vary-phrase.mjs';
export {inspectAttacks,attackAtEvent,editAttack,transferPhrase,validateLinks} from './attacks.mjs';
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

const number = s => ({one:1,two:2,three:3,four:4,five:5}[s] ?? Number(s));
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
function hit(project, target, props, options) {
  const m = /^(?:the )?(first|last|second|third|fourth) ([a-z -]+?) (?:in|of) bar (\d+)$/.exec(target);
  if (!m) return null;
  const addr = {part:kit(project, options.part).part, lane:voice(m[2]), bar:Number(m[3])};
  const hits = inspectAttacks(project.score, addr).cells.filter(c => !c.rest);
  const cell = hits.at({first:0, last:-1, second:1, third:2, fourth:3}[m[1]]);
  if (!cell) throw Error('That bar has no matching hit.');
  const request = {...addr, step:cell.step, voice:cell.voice, keep:options.keep, ...props};
  if (props.offset !== undefined) request.offset += cell.offset;
  return {kind:'note', request, ...applyAttack(project, request)};
}

function selected(project, name, id) {
  const key = name && name !== 'it' && name !== 'pattern' ? voice(name) : null;
  const rules = project.rules.filter(r => key ? r.lane === key : !id || r.id === id);
  if (rules.length !== 1) throw Error('Select one rhythm to change.');
  return rules[0];
}

/** Parse only complete requests. Unsupported combinations never apply a prefix. */
export function directEdit(input, request, options = {}) {
  if (typeof request !== 'string' || request.length > 600) return null;
  const text = request.toLowerCase().trim().replace(/[.!]+$/, '').replace(/^please /, '').replace(/\s+/g, ' ')
    .replace(/\bhi hats?\b/g,'hat').replace(/\bopen hats?\b/g,'open').replace(/\bclosed hats?\b/g,'hat');
  const project = typeof input === 'string' ? createProject(input) : openProject(input);
  let m = /^(delay|advance) (.+?) by (\d+) ?ms(?: and set (?:its )?velocity to (\d+))?$/.exec(text);
  if (m) return hit(project, m[2], {offset:(m[1] === 'delay' ? 1 : -1)*Number(m[3]), ...(m[4] && {velocity:Number(m[4])})}, options);
  m = /^set (.+?) (?:to velocity|velocity to) (\d+)$/.exec(text);
  if (m) return hit(project, m[1], {velocity:Number(m[2])}, options);
  m = /^(soften|remove|accent) (.+)$/.exec(text);
  if (m && / bar \d+$/.test(m[2])) {
    const change = hit(project, m[2], m[1] === 'remove' ? {action:'remove'} : {articulation:m[1] === 'accent' ? 'accent' : 'ghost'}, options);
    if (change) return change;
  }
  const pattern = rule => {
    const next = setPattern(project, rule, {keep:options.keep ?? []});
    return {kind:'rhythm', project:next, rule:next.rules.find(r => r.id === rule.id)};
  };
  m = /^rotate (?:the )?([a-z-]+) (?:by )?(\d+|one|two|three|four|five) steps?(?: (later|earlier|left|right))?$/.exec(text);
  if (m) {
    const r = selected(project, m[1], options.ruleId);
    const d = number(m[2]) * (['earlier','left'].includes(m[3]) ? -1 : 1);
    if (!Number.isSafeInteger(d) || d < -999 || d > 999) throw Error('Choose a rotation within 999 steps.');
    return pattern({...r, rotate:((r.rotate+d)%r.steps+r.steps)%r.steps});
  }
  m = /^(?:keep|make) the (last|first) eighth of bar (\d+) silent(?: on (?:the )?([a-z-]+))?$/.exec(text);
  if (m) {
    const r = selected(project, m[3], options.ruleId), bar = Number(m[2]);
    const s = perform(parseTrack(project.score)).sections.find(v => v.startBar < bar && bar <= v.startBar+v.bars);
    if (!s || bar < r.from || bar > r.to) throw Error('Choose a bar in this pattern.');
    if (r.mode === 'accent') throw Error('An accent pattern changes volume. Choose a hit or gate pattern to silence notes.');
    const eighths = s.beatsPerBar * 2;
    const width = r.clock === 'bar' ? r.steps : eighths;
    const count = width / eighths;
    if (!Number.isInteger(count) || count > width) throw Error('Choose a pattern that divides an eighth into whole steps.');
    const first = m[1] === 'first' ? 0 : width-count;
    const rest = Array.from({length:count}, (_,i) => ({bar,at:(first+i)/width,value:'rest'}));
    const keep = r.overrides.filter(x => x.bar !== bar || !rest.some(y => Math.abs(y.at-x.at) < 1e-9));
    return pattern({...r, overrides:[...keep,...rest]});
  }
  const range = / (?:in|from) bars? (\d+)(?:(?:-| to )(\d+))?$/.exec(text);
  const line = range ? text.slice(0,range.index) : text;
  m = /^(?:vary|change|rewrite|(?:give me )?a different) (?:the )?(bass(?: ?line)?|melody|lead)( under the same drums and melody)?$/.exec(line);
  if (m) {
    const bass = m[1].startsWith('bass');
    if (!bass && m[2]) return null;
    const p = perform(parseTrack(project.score));
    const choices = p.parts.filter(v => !v.hidden && v.kind === 'pitched' && (bass
      ? v.id === 'bass' || v.role === 'bass' && v.id !== 'lead'
      : v.id === 'lead' || v.role === 'melody' && v.id !== 'bass'));
    const target = choices.find(v => v.id === options.part) ?? (choices.length === 1 && choices[0]);
    if (!target) throw Error('Select one ' + (bass ? 'bass' : 'melody') + ' part for this variation.');
    const part = target.id, from = range ? Number(range[1]) : options.from ?? 1;
    const to = range ? Number(range[2] ?? range[1]) : options.to ?? p.sections.reduce((n,s) => n+s.bars,0);
    const next = varyPhrase(project,{part,from,to,keep:options.keep});
    return {kind:'variation',part,from,to,project:next};
  }
  const fit = / (?:fit (?:one|a) bar|per bar)$/.test(line);
  const body = line.replace(/ (?:fit (?:one|a) bar|per bar|across bars|in steady eighths)$/, '')
    .replace(/(\d+)-in-(\d+)/, '$1 in $2');
  m = /^(add|play|accent|give) (?:a |the )?(?:euclidean )?(?:([a-z-]+) (?:a )?)?(\d+) (?:hits? )?in (\d+)(?: steps?)?(?: (?:on )?([a-z-]+))?$/.exec(body);
  if (!m || !!m[2] === !!m[5]) return null;
  const {part,bars} = kit(project,options.part);
  const drum = voice(m[2] ?? m[5]), from = range ? Number(range[1]) : options.from ?? 1;
  const to = range ? Number(range[2] ?? range[1]) : options.to ?? bars;
  const ids = new Set(project.rules.map(r => r.id));
  let n = 1;
  while (ids.has('p'+n)) n++;
  const id = 'p'+n;
  return pattern({id,part,lane:drum,from,to,hits:Number(m[3]),steps:Number(m[4]),
    clock:fit ? 'bar':'eighths', mode:m[1] === 'accent' ? 'accent':'hits'});
}
export * from './scenes.mjs';
