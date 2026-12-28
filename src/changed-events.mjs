// SPDX-License-Identifier: MIT
const id = e => JSON.stringify([e.part,e.section,e.lane,e.beat,e.pitch,e.t,e.d,e.vel,e.ring,e.short,e.glideFrom,e.word]);

// Compare the same fields as id without allocating keys for unchanged events.
function same(a,b) {
  return a.part === b.part && a.section === b.section && a.lane === b.lane && a.beat === b.beat &&
    a.pitch === b.pitch && a.t === b.t && a.d === b.d && a.vel === b.vel && a.ring === b.ring &&
    a.short === b.short && a.glideFrom === b.glideFrom && a.word === b.word;
}

// Performances are sorted by time. Never split a timestamp at either
// boundary. Matching duplicate keys pops the last occurrence first, and
// the remaining occurrence's written voice matters to the edit check.
export function* changedEvents(before,after) {
  let start = 0, left = before.length, right = after.length;
  while (start < left && start < right && same(before[start],after[start])) start++;
  while (start && (before[start-1].t === before[start]?.t || after[start-1].t === after[start]?.t)) start--;
  while (left > start && right > start && same(before[left-1],after[right-1])) {
    left--;
    right--;
  }
  while (left < before.length && (before[left-1]?.t === before[left].t || after[right-1]?.t === after[right].t)) {
    left++;
    right++;
  }
  const byKey = new Map();
  for (let i = start; i < left; i++) {
    const e = before[i], key = id(e);
    if (!byKey.has(key)) byKey.set(key,[]);
    byKey.get(key).push(e);
  }
  for (let i = start; i < right; i++) {
    const e = after[i];
    if (!byKey.get(id(e))?.pop()) yield [1,e];
  }
  for (const events of byKey.values()) for (const e of events) yield [0,e];
}
