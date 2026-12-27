// SPDX-License-Identifier: MIT
// No engine imports. A page can decide whether to load the editor before
// opening a project. Resolve voices, selections, and locks when applying it.
const number = s => ({one:1,two:2,three:3,four:4,five:5}[s] ?? Number(s));
function hit(target, props) {
  const m = /^(?:the )?(first|last|second|third|fourth) ([a-z -]+?) (?:in|of) bar (\d+)$/.exec(target);
  if (!m) return null;
  return {kind:'note', voice:m[2], bar:Number(m[3]),
    index:{first:0, last:-1, second:1, third:2, fourth:3}[m[1]], props};
}

/** Parse only complete requests. Unsupported combinations never apply a prefix. */
export function parseDirection(request) {
  if (typeof request !== 'string' || request.length > 600) return null;
  const text = request.toLowerCase().trim().replace(/[.!]+$/, '').replace(/^please /, '').replace(/\s+/g, ' ')
    .replace(/\bhi hats?\b/g,'hat').replace(/\bopen hats?\b/g,'open').replace(/\bclosed hats?\b/g,'hat');
  let m = /^(delay|advance) (.+?) by (\d+) ?ms(?: and set (?:its )?velocity to (\d+))?$/.exec(text);
  if (m) return hit(m[2], {offset:(m[1] === 'delay' ? 1 : -1)*Number(m[3]), ...(m[4] && {velocity:Number(m[4])})});
  m = /^set (.+?) (?:to velocity|velocity to) (\d+)$/.exec(text);
  if (m) return hit(m[1], {velocity:Number(m[2])});
  m = /^(soften|remove|accent) (.+)$/.exec(text);
  if (m && / bar \d+$/.test(m[2])) {
    const change = hit(m[2], m[1] === 'remove' ? {action:'remove'} : {articulation:m[1] === 'accent' ? 'accent' : 'ghost'});
    if (change) return change;
  }
  m = /^rotate (?:the )?([a-z-]+) (?:by )?(\d+|one|two|three|four|five) steps?(?: (later|earlier|left|right))?$/.exec(text);
  if (m) {
    const steps = number(m[2]) * (['earlier','left'].includes(m[3]) ? -1 : 1);
    return {kind:'rotate', voice:m[1], steps};
  }
  m = /^(?:keep|make) the (last|first) eighth of bar (\d+) silent(?: on (?:the )?([a-z-]+))?$/.exec(text);
  if (m) return {kind:'silence', voice:m[3], bar:Number(m[2]), edge:m[1]};
  const range = / (?:in|from) bars? (\d+)(?:(?:-| to )(\d+))?$/.exec(text);
  const bars = range ? {from:Number(range[1]), to:Number(range[2] ?? range[1])} : {};
  const line = range ? text.slice(0,range.index) : text;
  m = /^(?:vary|change|rewrite|(?:give me )?a different) (?:the )?(bass(?: ?line)?|melody|lead)( under the same drums and melody)?$/.exec(line);
  if (m) {
    const bass = m[1].startsWith('bass');
    if (!bass && m[2]) return null;
    return {kind:'variation', target:bass ? 'bass' : 'melody', ...bars};
  }
  const fit = / (?:fit (?:one|a) bar|per bar)$/.test(line);
  const body = line.replace(/ (?:fit (?:one|a) bar|per bar|across bars|in steady eighths)$/, '')
    .replace(/(\d+)-in-(\d+)/, '$1 in $2');
  m = /^(add|play|accent|give) (?:a |the )?(?:euclidean )?(?:([a-z-]+) (?:a )?)?(\d+) (?:hits? )?in (\d+)(?: steps?)?(?: (?:on )?([a-z-]+))?$/.exec(body);
  if (!m || !!m[2] === !!m[5]) return null;
  return {kind:'rhythm', voice:m[2] ?? m[5], hits:Number(m[3]), steps:Number(m[4]),
    clock:fit ? 'bar':'eighths', mode:m[1] === 'accent' ? 'accent':'hits', ...bars};
}

/** The same layer protects a part in a variation, a bar edit and the tracker. */
export function partLayer(part) {
  if (part.kind === 'kit') return 'groove';
  return part.id === 'lead' || part.role === 'melody' ? 'melody' : 'harmony';
}

function snapshot(performance) {
  const result = {instruments:[], melody:[], groove:[], harmony:[]};
  const {parts, events, sections} = performance;
  result.harmony.push(sections.map(s => s.chords.map(c => [c.startBeat,c.endBeat,c.symbol])));
  for (const p of parts) result.instruments.push([p.id,p.inst]);
  for (const e of events) {
    const part = parts[e.part];
    result[partLayer(part)].push([part.id,e.section,e.beat,e.pitch,e.lane,e.t,e.d,e.vel]);
  }
  return result;
}

/** Which of the requested layers changed in the performed result? */
export function protectedChanges(before, after, keep) {
  const a = snapshot(before), b = snapshot(after);
  return keep.filter(key => JSON.stringify(a[key]) !== JSON.stringify(b[key]));
}
