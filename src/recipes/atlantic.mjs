// SPDX-License-Identifier: MIT
export function atlantic(style) {
  style('mariachi', 'Mariachi son jalisciense', [130, 176], {
    bass: 'nylon.reg38.pick76.gate71', comp: 'nylon.reg66.n3.strum7.pan-21', lead: 'violin', counter: 'trumpet.pan19',
  }, {form: 'tune', meter: [6,8], keys: 'A D G C', space: 'courtyard', home: 'I,IV,V7,I I,I,V7,V7',
    away: 'IV,I,V7,I', bass: 'two', comp: 'strum', lead: 'line', aliases: ['son jalisciense', 'son de mariachi', 'mariachi son'],
    pattern: {comp: 'VD.D.D.,oDooDo', bass: ['..d1+1-d5+5-,.d1+1-d5+5--','..d5+5-d1+1-,.d5+5-d1+1--']},
    about: 'Shift three strum accents to two in the next bar and keep the octave bass off the first eighth of both.'});
  style('vallenato', 'Merengue vallenato', [119, 161], {
    drums: 'perc', bass: 'accordion.reg42.gate72', comp: 'accordion.reg55.n2.gate45.vol-5', lead: 'accordion.reg69', counter: 'voice',
  }, {form: 'song', meter: [6,8], kit: 'pulse', fill: 'none', layers: 'gu', keys: 'C F Bb G', home: 'I,V7,V7,I I,IV,V7,I',
    away: 'IV,IV,I,V7', bass: 'two', lead: 'line', aliases: ['vallenato merengue', 'merengue colombiano'],
    pattern: {lanes: {k: '.', h: '.', gu: '6354', cgl: '7..6..', cgh: '.45.46'}, comp: 'V..x..o', bass: ['1--5--','1-35-3']},
    about: 'Fit two scrapes against three caja strokes on each beat of the accordion phrase.'});
  style('norteno', 'Norteño polka', [100, 145], {
    bass: 'steel.reg41.pick70.gate67', comp: 'steel.reg59.n3.strum9.gate43', lead: 'accordion.reg69',
  }, {form: 'tune', meter: [2,4], keys: 'F Bb G D', home: 'I,V7,V7,I I,I,IV,V7', away: 'IV,I,V7,I',
    comp: 'offbeat', bass: 'two', lead: 'line', aliases: ['norteña', 'polca norteña', 'polka norteña', 'polca mexicana'],
    pattern: {bass: ['d1-..d5-..','d1-..d5.d3d1'], comp: 'V..D...U.'},
    about: 'Alternate a low string and a clipped chord in two while the accordion races through the gaps.'});
  style('guaguanco', 'Rumba guaguancó', [86, 115], {
    drums: 'perc', comp: 'hum.n2.reg57.vol-5', lead: 'voice', counter: 'choir',
  }, {form: 'song', kit: 'ticks', fill: 'none', layers: 'cl wb', mode: 'min dor', home: 'i,i,bVII,i i,iv,i,i', harmony: 'modal',
    lead: 'riff', space: 'courtyard', aliases: ['guaguancó cubano', 'Cuban guaguancó', 'guaguancó rumba'],
    pattern: {lanes: {h: '.', r: '.', cl: '7..6...7,..6.7...', wb: '5.45.45.5.45.4.5',
      cgl: '7..5..6.,7..5...6', cgh: '....6..5', bgh: '..5....6..7..5..,5.....6..56...7.'}},
    about: 'Let the third clave stroke fall after beat four and fit high drum replies around a repeated chorus.'});
  style('chachacha', 'Cha-cha-chá', [102, 132], {
    drums: 'perc', bass: 'ubass', comp: 'piano.gate55', lead: 'flute', counter: 'violin.pan-17',
  }, {form: 'tune', kit: 'pulse', fill: 'none', layers: 'gu cb', keys: 'F C Bb Eb', comp: 'montuno', bass: 'tumbao', lead: 'line',
    home: 'I,ii7,V7,I I,IV,V7,I', away: 'IV,iv,I,V7', aliases: ['cha cha chá', 'cha-cha', 'cha cha', 'chachá', 'Cuban cha-cha-chá'],
    pattern: {lanes: {k: '.', h: '.', cb: '5656', gu: '6.446.45', cgh: '..6...55'}, comp: 'x..x..xx', bass: ['1--5--1-','1--5--13']},
    about: 'Count the cowbell in quarters and catch three quick piano chords from beat four into the next downbeat.'});
  style('kompa', 'Haitian konpa', [87, 116], {
    drums: 'kit', bass: 'fingerbass', comp: 'muted.pan-25', arp: 'clean.pan25', lead: 'sax',
  }, {kit: 'pulse', fill: 'none', layers: 'cb rd', keys: 'F Bb D C', comp: 'palm', arp: 'ripple', lead: 'hook', bass: 'afro',
    home: 'I,IV,ii7,V7 I,vi,ii7,V7', aliases: ['konpa', 'Haitian kompa', 'compas direct', 'konpa dirèk', 'compas haïtien'],
    pattern: {lanes: {k: '7...7...', h: '.', cb: '65656565', lt: '...7...7', rd: '5..45.5.5..45.5.', cgl: '7..5..6.'},
      comp: '..x..x....x..x..', bass: ['1--5--3-','1--5--51']},
    about: 'Keep the bell ticking over offbeat floor tom strokes as one guitar picks around the other’s short chords.'});
  style('morna', 'Cape Verdean morna', [54, 78], {
    bass: 'nylon.reg44', comp: 'nylon.reg59.strum12', arp: 'steel.pan23.reg70', lead: 'voice', counter: 'violin.pan-19',
  }, {form: 'song', meter: [2,4], mode: 'min', keys: 'A D E G', space: 'chamber', bass: 'two', comp: 'ballad', arp: 'broken',
    home: 'i,I7,iv,V7 i,iv,V7,i', away: 'bIII,VI7,ii7,V7', lead: 'long', aliases: ['morna cabo-verdiana', 'morna de Cabo Verde'],
    pattern: {bass: ['1--5--3-','1---5-3-'], comp: 'V..x..o.x'},
    about: 'Walk the low guitar through a passing chord under a held vocal note and let the treble strings finish the line.'});
}
