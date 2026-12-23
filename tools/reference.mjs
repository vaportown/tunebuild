// SPDX-License-Identifier: MIT
// Write the word lists in docs/sheet.md from the parser's own tables.
import {readFileSync, writeFileSync} from 'node:fs';
import {vocabulary as v, seats} from '../src/sheet.mjs';

const file = new URL('../docs/sheet.md', import.meta.url), text = readFileSync(file, 'utf8');
const code = list => [...list].map(word => '`' + word + '`').join(' ');
const families = Map.groupBy(v.instruments, item => item.family);
const rows = [
  ['Seats', Object.entries(seats).map(([letter, role]) => '`' + letter + '` ' + role).join(', ')],
  ['Styles', code(v.words.style)], ['Keys', 'A tonic such as `C`, `F#`, or `Bb`, then `m` for minor or ' + code(Object.keys(v.modes).filter(key => key.startsWith('.')))],
  ['Meters', code(v.words.meter)], ['Feel', '`swing` `straight`'], ['Moods, with a digit from 1 to 9', code(Object.keys(v.moods))],
  ['Texture', code(v.words.texture)], ['Opening', code(v.words.opening)],
  ['Melody contour', code(v.words.contour)], ['Melody rhythm', code(v.words.rhythm)], ['Melody range', code(v.words.range)],
  ['Section roles', code(v.words.role)], ['Harmony', code(v.words.harmony)], ['Melody in a section, after `~`', code(v.words.lead)],
  ['Devices, after `+`', code(v.words.device)], ['Drum pattern, after `/`', code(v.words.drums)], ['Into the next section, after `>`', code(v.words.into)]
];
const block = '| Kind | Words |\n| --- | --- |\n' + rows.map(row => `| ${row.join(' | ')} |`).join('\n') +
  '\n\n## Instruments\n\n| Family | Names |\n| --- | --- |\n' + [...families].map(([family, items]) => `| ${family} | ${code(items.map(item => item.id))} |`).join('\n');
const next = text.replace(/(<!-- words:start -->\n)[\s\S]*(<!-- words:end -->)/, (_, a, b) => a + block + '\n' + b);
if (process.argv.includes('--check')) { if (next !== text) { console.error('docs/sheet.md is out of date. Run npm run reference.'); process.exitCode = 1; } }
else writeFileSync(file, next);
