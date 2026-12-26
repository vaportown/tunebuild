// SPDX-License-Identifier: MIT
export function courts(style) {
  style('gagaku', 'Japanese gagaku', [46, 72], {
    drums: 'skins.vol-4', arp: 'koto.pan-22', pad: 'accordion.reg74.vo=cluster.n4.vol-6', lead: 'oboe.port109', counter: 'flute.pan18',
  }, {form: 'tune', kit: 'taiko', fill: 'none', layers: 'ht tk', mode: 'dor', keys: 'E B A', space: 'chamber', human: 23,
    harmony: 'modal', ext: 0, arp: 'pedal', lead: 'long', pattern: {
      lanes: {wb: '.', tk: '.,.,8...,.', ht: '....5...,4...4.56,7.......,....4...'},
      arp: 'K..5-1---,5---u1---',
    }, aliases: ['kangen', 'gagaku kangen', 'kangen gagaku'],
    about: 'Mark the middle of a four-bar cycle with a deep drum under sustained wind lines.'});

  style('fado', 'Lisbon fado', [62, 89], {
    bass: 'nylon.reg44', comp: 'nylon.reg57.gate62.pan-17.n3', arp: 'mandolin.reg72.pan24.double29', lead: 'voice.reg63.port97',
  }, {form: 'song', meter: [2,4], mode: 'hm', keys: 'D A G E', space: 'room', human: 22,
    home: 'i,i,V7,V7,i,V7,V7,i i,V7,V7,i', away: 'iv,i,V7,i', ext: 0, bass: 'two', comp: 'offbeat', arp: 'broken', lead: 'long',
    pattern: {bass: ['1-5-', '1-5.'], comp: 'V.x.o', arp: 'V.,....3231,.,...1321-'},
    aliases: ['fado de Lisboa', 'Lisbon style fado', 'Portuguese fado'],
    about: 'Keep time on a low guitar while a bright plucked reply waits until the end of the line.'});

  style('sanjo', 'Gayageum sanjo', [78, 148], {
    drums: 'skins.pan19.vol-4', bass: 'koto.reg46.body77', lead: 'koto.reg62.port115.pick32',
  }, {form: 'tune', meter: [12,8], kit: 'pulse', fill: 'none', layers: 'lt ht', mode: 'mpent', keys: 'A G D', space: 'room',
    harmony: 'modal', ext: 0, bass: 'pedal', lead: 'line', pattern: {
      lanes: {k: '.', s: '.', h: '.', lt: '7.....5.....,7.......6...', ht: '...5.....6..,..5..4...6.5'}, bass: ['1----.......','1----....5..'],
    }, aliases: ['gayagum sanjo', 'kayagum sanjo', 'Korean gayageum sanjo'],
    about: 'Divide a zither line into long and short attacks against the two sides of a drum.'});

  style('dangdut', 'Indonesian dangdut', [86, 118], {
    drums: 'skins', bass: 'fingerbass.gate71', comp: 'clean.pan-23.gate51', lead: 'voice.port83', counter: 'flute.pan21',
  }, {form: 'song', kit: 'pulse', fill: 'toms', layers: 'tb ht', mode: 'min hm', keys: 'A D E G', ext: 0, space: 'room',
    home: 'i,iv,bVII,i i,bVII,bVI,V', away: 'iv,bVII,bIII,V', bass: 'two', comp: 'offbeat', lead: 'hook',
    pattern: {lanes: {k: '6.......5.......', h: '.', lt: '...7.......7....', mt: '....8.......8...', ht: '5.4...6.5.4...6.,5.4...6.5.4..56.'}, bass: ['1--.5--.','1--.5-3.']},
    aliases: ['dang dut'], about: 'Set a flute answer over an electric band and the alternating tones of two hand drums.'});

  style('varnam', 'Carnatic varnam', [72, 106], {
    drums: 'skins.vol-5', bass: 'tanpura.reg47', lead: 'violin.port82', counter: 'bansuri.pan-16',
  }, {form: 'tune', kit: 'bodhran', fill: 'none', layers: 'lt ht', mode: 'pent', keys: 'D C G', space: 'chamber',
    harmony: 'modal', home: 'I5,I5,I5,I5', away: 'I5,I5,I5,I5', ext: 0, bass: 'pedal', lead: 'line', pattern: {
      lanes: {cgl: '.', lt: '8.......,6...6...', ht: '..5.4.5.,..5..465'}, bass: ['5-1-1-d1-', '5-1-1-d1-'],
    }, aliases: ['tana varnam', 'tāna varṇam', 'tanavarnam'],
    about: 'Fit a violin phrase to eight counts grouped in fours and pairs over a plucked drone.'});

  style('mazurka', 'Polish mazurka', [87, 135], {
    bass: 'upright.reg42.gate56', comp: 'upright.reg55.n3.gate58', lead: 'upright.reg71',
  }, {form: 'tune', meter: [3,4], mode: 'maj min', keys: 'F Bb A D', harmony: 'functional', ext: 0, space: 'room',
    bass: 'two', comp: 'waltz', lead: 'line', pattern: {bass: ['1..', '5..'], comp: 'V.Xo,.Xo,.oX,.oX'},
    aliases: ['mazurka dance', 'mazurek'], about: 'Pass the weight of a three-beat piano figure between beats two and three.'});

  style('polonaise', 'Polonaise', [78, 112], {
    bass: 'cello.reg46.gate72', comp: 'viola.reg58.n2.gate66', lead: 'violin', counter: 'horn',
  }, {form: 'tune', meter: [3,4], mode: 'maj min', keys: 'D G A F', harmony: 'functional', ext: 0, space: 'hall',
    bass: 'walk', comp: 'pulse', lead: 'line', pattern: {bass: ['a1-551-5-3-5-', 'a1-351-3-5-3-'], comp: 'Vx-oooo'},
    aliases: ['Polish polonaise', 'polonez'], about: 'Open a processional bar of three with a long step and two short ones in the bass.'});
}
