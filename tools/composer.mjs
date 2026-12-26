// SPDX-License-Identifier: MIT
// Extend the pinned 2.17.0 writer where it freezes its lookup tables.
// Keeping the additions in the SDK leaves the score grammar, player, and
// installed dependency intact. Abort on an unexpected engine revision.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const recipes = JSON.stringify(fileURLToPath(new URL('../src/recipes.mjs', import.meta.url)));
const additions = {
  'plan-schema': ["'2/4', '12/8']", "'2/4', '12/8', '7/8', '9/8', '10/8', '11/8']"],
  styles: ['table({...original,...ensembleStyles})', 'table(stylePalettes({...original,...ensembleStyles}))'],
  dna: ['export const dna = table({', 'export const dna = table(styleParts({'],
  compose: ['    arrange({section, fields,', '    playPattern({p, section, fields, band, meter, energy, variation});\n    arrange({section, fields,'],
  prompt: ['export const lexicon = Object.freeze({', 'export const lexicon = addWords({'],
};
export const composer = {
  name: 'tune-styles',
  setup(build) {
    build.onLoad({filter: /[\\/]vapor-music[\\/]compose[\\/](styles|dna|prompt|compose|plan-schema)\.mjs$/}, ({path}) => {
      const name = path.split(/[\\/]/).pop().split('.')[0];
      let source = readFileSync(path, 'utf8');
      function replace(before, after) {
        if (source.split(before).length !== 2) throw Error('Review the 2.17.0 composer adapter for ' + name);
        source = source.replace(before, after);
      }
      replace(...additions[name]);
      if (name === 'dna') replace('...ensembleParts\n});', '...ensembleParts\n}));');
      if (name === 'compose') replace('options.meter ?? intent.meter ?? null', 'options.meter ?? intent.meter ?? rhythm.meter ?? null');
      if (name === 'prompt') replace("String(prompt).normalize('NFD')", "String(prompt).replaceAll('ı', 'i').normalize('NFD')");
      return {contents: 'import {stylePalettes, styleParts, addWords, playPattern} from ' + recipes + ';\n' + source};
    });
  },
};
