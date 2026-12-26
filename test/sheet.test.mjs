import test from 'node:test';
import assert from 'node:assert/strict';
import {check} from 'vapor-music/check';
import {styleNames, composeFromPlan, parseSheet, formatSheet, compileSheet} from '../dist/sheet.js';

const harbor = `Harbor Lights
lofi.7+jazz.3 82 Dm calm3 warm7 arch syncopated
d:brushes b:ubass c:epiano l:sax
intro 4 3 cd
verse 8 5 cdb verse
chorus 8 8 cdbl ~state
break 4 3 c away
chorus 8 9 cdbl ~climax
outro 4 2 c >fade`;

test('a sheet becomes a score that checks without warnings', () => {
  const {score, problems} = compileSheet(harbor, {seed: 3});
  assert.deepEqual(problems, []);
  assert.match(score, /^v19\.Harbor-Lights\/tempo=82\/key=Dm\//);
  assert.deepEqual(check(score).warnings, []);
});
test('formatting and reading give the same sheet back', () => {
  assert.equal(formatSheet(parseSheet(harbor).plan), harbor);
});
test('one seed repeats and another differs', () => {
  assert.equal(compileSheet(harbor, {seed: 5}).score, compileSheet(harbor, {seed: 5}).score);
  assert.notEqual(compileSheet(harbor, {seed: 5}).score, compileSheet(harbor, {seed: 6}).score);
});
test('an unknown word is named and the rest still plays', () => {
  const {problems, score} = compileSheet(harbor.replace('l:sax', 'l:kazoo').replace('away', 'sideways'));
  assert.deepEqual(problems.map(p => [p.line, p.word]), [[3, 'l:kazoo'], [7, 'sideways']]);
  assert.deepEqual(check(score).warnings, []);
});
test('players split into two groups all play', () => {
  const {plan, problems} = compileSheet(harbor.replace('chorus 8 8 cdbl', 'chorus 8 8 cd bl'));
  assert.deepEqual(problems, []);
  assert.deepEqual(plan, compileSheet(harbor).plan);
});
test('hostile and empty input is bounded', () => {
  assert.throws(() => parseSheet('x'.repeat(5000)), RangeError);
  assert.throws(() => parseSheet(null), TypeError);
  assert.throws(() => compileSheet('Title only'), /Add a section/);
  assert.equal(parseSheet('T\n__proto__ constructor 9999\ntoString:x\nconstructor 4').problems.length >= 4, true);
});
test('every style survives a round trip and compiles', () => {
  for (const style of styleNames) {
    const sheet = `Test\n${style} 100 Am\n//\nverse 4 6\nchorus 4 8 >fade`;
    const {plan, score} = compileSheet(sheet, {seed: 2});
    assert.equal(plan.styles[0].style, style);
    assert.deepEqual(check(score).warnings, [], style);
    assert.deepEqual(parseSheet(formatSheet(plan)).plan.styles, plan.styles);
  }
});

test('a sheet with no players named keeps its first section', () => {
  const {plan, problems} = parseSheet('A\nlofi\n-\nverse 4 5\nchorus 8 8'), again = parseSheet(formatSheet(plan));
  assert.deepEqual(problems, []);
  assert.deepEqual(again.problems, []);
  assert.deepEqual(again.plan.sections.map(s => s.role), ['verse', 'chorus']);
});

test('the style chooses the tempo when a sheet leaves it out', () => {
  const tempo = style => Number(/tempo=([\d.]+)/.exec(compileSheet(`A\n${style}\n-\nverse 4 5`).score)[1]);
  assert.ok(tempo('lofi') > 60 && tempo('techno') > 110, `${tempo('lofi')} ${tempo('techno')}`);
});

test('follow the rhythm style in a blend and preserve an explicit change to four', () => {
  for (const [style, meter] of [['jig', '6/8'], ['mathrock', '7/8'], ['karsilama', '9/8'], ['samai', '10/8'], ['kopanitsa', '11/8'], ['ragtime', '2/4']]) {
    const sheet = time => `Count\n${style}.7+jazz.3${time}\n-\nverse 8 6`;
    for (const [text, expected] of [[sheet(''), meter], [sheet(' 4/4'), '4/4']]) {
      const {plan, problems, score} = compileSheet(text);
      assert.deepEqual(problems, []);
      assert.equal(plan.meter, expected);
      assert.equal(check(score).track.meter.join('/'), expected);
      assert.equal(parseSheet(formatSheet(plan)).plan.meter, expected);
    }
  }
});

test('the strongest weight sets the meter, with ties going to the first entry', () => {
  for (const [styles, meter] of [['jazz.3+jig.7', '6/8'], ['jig.7+jazz.3', '6/8'], ['jazz.5+jig.5', '4/4']]) {
    const {plan, score} = compileSheet(`Turn\n${styles}\n-\nverse 4 6 dbcl`);
    assert.equal(plan.meter, meter, styles);
    assert.equal(check(score).track.meter.join('/'), meter, styles);
  }
});

test('an omitted tempo stays unset when the plan is formatted or played again', () => {
  const sheet = 'Turn\njig\n-\nverse 4 6 dbcl';
  const {plan, score} = compileSheet(sheet, {seed: 17});
  assert.equal(plan.tempo, null);
  assert.equal(formatSheet(plan), sheet);
  assert.equal(composeFromPlan(plan, {seed: 17}).text, score);
});
