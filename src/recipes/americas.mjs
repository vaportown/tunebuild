// SPDX-License-Identifier: MIT
export function americas(style) {
  style('baiao', 'Forró baião', [82, 112], {
    drums: 'perc', bass: 'accordion.reg45.gate72', comp: 'accordion.reg57.n2.gate53', lead: 'accordion.reg70',
  }, {meter: [2,4], kit: 'heartbeat', layers: 'tr r', fill: 'none', mode: 'mix maj', harmony: 'modal', lead: 'line', comp: 'offbeat',
    home: 'I,bVII,IV,I I,IV,V7,I', keys: 'D G C A', aliases: ['forró', 'pé de serra', 'baião'],
    pattern: {lanes: {k: '8..7....', r: '....6.45', tr: '33633373'}, bass: ['1--5--..','1--u1--5.']},
    about: 'Catch the low drum one sixteenth before beat two while the triangle runs in sixteenths under an accordion turn.'});
  style('frevo', 'Frevo de rua', [132, 165], {
    drums: 'kit', bass: 'tuba.reg43.gate68', comp: 'brass.n2.gate47', lead: 'altosax', counter: 'trumpet.pan-19',
  }, {form: 'tune', meter: [2,4], kit: 'pulse', fill: 'snare', layers: 'cr s', bass: 'two', comp: 'stabs', lead: 'line',
    harmony: 'functional', keys: 'Bb F Eb C', human: 10, aliases: ['frevo instrumental', 'street frevo'],
    pattern: {lanes: {k: '5...8...', s: '7.356.56,63537.5r'}, bass: ['1-..5-..','1.3.5.n1.']},
    about: 'Break a fast brass call into streams of alto notes above a rolling two-beat march.'});
  style('maracatu', 'Maracatu nação', [82, 110], {
    drums: 'skins', comp: 'choir.reg57.n2.vol-4', lead: 'hum', counter: 'oohs.pan22',
  }, {kit: 'heartbeat', comp: 'sustain', fill: 'snare', layers: 'cb sh', harmony: 'modal', mode: 'min dor', lead: 'riff', human: 18,
    home: 'i,i,bVII,i i,bVII,i,i', aliases: ['maracatu de baque virado', 'baque virado', 'maracatu nação pernambucano'],
    pattern: {lanes: {k: '....8..7....8..7', mt: '...6..5....6.56.', cb: '6..5..7.5..6..5.', s: '5353645354356453'}},
    about: 'Hold the iron bell steady while the higher drum doubles back across the low strokes and sung replies.'});
  style('bomba', 'Bomba sicá', [84, 122], {
    drums: 'perc', comp: 'hum.reg58.n2.vol-5', lead: 'voice', counter: 'oohs.reg59',
  }, {kit: 'ticks', comp: 'sustain', fill: 'none', layers: 'sh cl', mode: 'min maj', lead: 'hook', harmony: 'modal', human: 18, space: 'courtyard',
    aliases: ['sicá', 'bomba puertorriqueña', 'Puerto Rican bomba'],
    pattern: {lanes: {h: '.', r: '5.65.6.5', sh: '63646364', lt: '7...7...', cgl: '...6...6', cgh: '...7..56,6.55.7..'}},
    about: 'Set short high drum gestures over a repeating low barrel drum figure, stick clicks, and a single shaker.'});
  style('plena', 'Plena', [90, 128], {
    drums: 'perc', bass: 'nylon.reg45', comp: 'steel.reg67.gate58', lead: 'voice', counter: 'accordion',
  }, {form: 'song', meter: [2,4], kit: 'pulse', fill: 'none', layers: 'gu', keys: 'C F G Bb', comp: 'strum', bass: 'two',
    home: 'I,V7,V7,I I,IV,V7,I', aliases: ['plena puertorriqueña', 'Puerto Rican plena'],
    pattern: {lanes: {k: '.', h: '.', cgl: '7...6.5.', bgl: '..6...6.', bgh: '...5.7..,..56.5.7', gu: '6.456.45'}},
    about: 'Layer three frame drum parts from a low pulse up to quick high fills between verses.'});
  style('joropo', 'Joropo llanero', [135, 194], {
    drums: 'perc', bass: 'harp.reg42', comp: 'nylon.strum9.gate51', lead: 'harp.reg71', counter: 'harp.reg59.pan23',
  }, {form: 'tune', meter: [3,4], kit: 'ticks', fill: 'none', layers: 'sh', keys: 'D G A E', mode: 'maj min', comp: 'pulse',
    lead: 'line', home: 'I,IV,V7,I i,iv,V7,i', aliases: ['joropo venezolano', 'joropo colombiano', 'música llanera'],
    pattern: {lanes: {h: '.', r: '..5..5', sh: '437437'}, comp: 'VDooDoo', bass: ['1---5-','1--.u1.']},
    about: 'Count three beats in the low harp and two groups of three eighths in the strumming hand.'});
  style('sonjarocho', 'Son jarocho', [112, 167], {
    drums: 'perc', bass: 'nylon.reg46', comp: 'steel.gate59.strum8', lead: 'nylon.pick75.reg68', counter: 'voice',
  }, {form: 'song', meter: [6,8], kit: 'ticks', fill: 'none', layers: 'wb', keys: 'C G D A', mode: 'maj mix', comp: 'strum', lead: 'line',
    home: 'I,V7,V7,I I,IV,V7,I', aliases: ['jarocho', 'son de Veracruz'],
    pattern: {lanes: {h: '.', wb: '6.5.7.,6..7.5', r: '.4.4.4,.45.4.'}, bass: ['1--5--','1.5.u1.']},
    about: 'Weave plucked guitar answers around the verse while the dancer’s heels cross the strummed rhythm.'});
}
