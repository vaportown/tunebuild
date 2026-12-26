// SPDX-License-Identifier: MIT
// Extend the pinned 2.17.0 writer before it freezes its lookup tables.
// Abort the build if the installed engine changes an insertion point.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const recipes = JSON.stringify(fileURLToPath(new URL('../src/recipes.mjs', import.meta.url)));
const edits = {
  styles: [
    ['table({...original,...ensembleStyles})', 'table(tune.stylePalettes({...original,...ensembleStyles}))'],
  ],
  dna: [
    ['export const dna = table({', 'export const dna = table(tune.styleParts({'],
    ['...ensembleParts\n});', '...ensembleParts\n}));'],
  ],
  devices: [
    ['pool[Math.floor(r.fork(7)() * pool.length)]', 'tune.chooseGround(pool, p, r)'],
  ],
  compose: [
    ['const p = plan(options);', 'const p = plan(options);\n  tune.choosePlayers(p, instrument);'],
    ['const sections = formFor(p);', 'const sections = tune.assignPlayers(p, formFor(p), editLimits.seconds);'],
    ['const performance = performEnsemble(', 'const performance = !p.intent.timing.bars && !p.intent.timing.seconds && p.intent.timing.entry === undefined && performEnsemble('],
    ['const beats = p.meter ?', 'if (p.intent.timing.bars || p.intent.timing.seconds) return sections;\n  const beats = p.meter ?'],
    ["if (section.bars > chords.length) fields.set('bars'", "if (section.bars !== chords.length) fields.set('bars'"],
    ['const shuffle = !swing && rhythm.shuffle', 'const shuffle = intent.swing !== false && !swing && rhythm.shuffle'],
    ['options.meter ?? intent.meter ?? null', 'options.meter ?? intent.meter ?? rhythm.meter ?? null'],
    ['    arrange({section, fields,', '    tune.playPattern({p, section, fields, band, meter, energy, variation});\n    arrange({section, fields,'],
  ],
  prompt: [
    ["brushes: 'brushes',", "...tune.instruments, brushes: 'brushes',"],
    ['export const lexicon = Object.freeze({', 'export const lexicon = tune.addWords({'],
    ["const text = String(prompt).normalize('NFD')", "const source = String(prompt).replaceAll('ı', 'i').normalize('NFD')"],
    ['const styleWeight =', 'const {text, timing} = tune.readTiming(source);\n  const styleWeight ='],
    ['return {prompt: String(prompt), blend,', 'return {prompt: String(prompt), timing, blend,'],
    ['key, mode, meter, swing, half, length:', 'key, mode, meter: tune.requestedMeter(text) ?? meter, swing, half, length:'],
  ],
  'plan-schema': [
    ["['4/4', '3/4', '6/8', '2/4', '12/8']", 'tune.meters'],
  ],
  plan: [
    // A normalized plan uses null for no tempo. Number(null) would clamp it to 40.
    ['clampNumber(plan.tempo, 40, 200, 0)', 'clampNumber(plan.tempo ?? undefined, 40, 200, 0)'],
    ["const meterText = pickFrom(meters, plan.meter, '4/4')", 'const meterText = pickFrom(meters, plan.meter, tune.defaultMeter(styles, stylesOut))'],
    ["meter: pickFrom(meters, plan.meter, '4/4')", 'meter: meterText'],
  ],
};

export const composer = {
  name: 'tune-styles',
  setup(build) {
    build.onLoad({filter: /[\\/]vapor-music[\\/]compose[\\/](styles|dna|devices|prompt|compose|plan|plan-schema)\.mjs$/}, ({path}) => {
      const name = path.split(/[\\/]/).pop().split('.')[0];
      let source = readFileSync(path, 'utf8');
      for (const [before, after] of edits[name]) {
        if (source.split(before).length !== 2) throw Error('Review the 2.17.0 composer adapter for ' + name + ' at ' + before);
        source = source.replace(before, after);
      }
      return {contents: 'import * as tune from ' + recipes + ';\n' + source};
    });
  },
};
