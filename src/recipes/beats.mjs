// SPDX-License-Identifier: MIT
export function beats(style) {
  style('triphop', 'Trip hop', [68, 90], {
    drums: 'klofi.drive25.lp7300', bass: 'sub.drive17', comp: 'epiano.trem26', lead: 'mutetrumpet.dly34', counter: 'vibes.pan28',
  }, {form: 'beat', kit: 'breaks', mode: 'min dor', human: 23, shuffle: [53,58], keys: 'D F C G', echo: '8d.fb39', space: 'plate',
    home: 'i9,i9,bVImaj7,V7 i9,iv9,bVImaj7,V7', away: 'iv9,iv9,bVImaj7,V7', ext: 2, comp: 'push', bass: 'dub', lead: 'sparse',
    pattern: {lanes: {k: '8.....5..7....5.,8..4......7.....', s: '....9..3....8...,....8.....3.9..4'}, bass: ['1---..5..1--....','1-----....5--...']},
    aliases: ['trip-hop', 'Bristol trip hop'], about: 'Cut a slow break around a low bass figure and let the echoes finish a muted horn phrase.'});
  style('futurebass', 'Future bass', [134, 160], {
    drums: 'kimpact', bass: 'sub.duck38', comp: 'supersaw.n4.det25.hp160.trem62_8.duck51', arp: 'pulsepluck', lead: 'chop.rev18',
  }, {form: 'edm', kit: 'half', mode: 'maj', keys: 'F G Eb Bb', human: 4, space: 'hall', echo: '8d.fb29',
    home: 'IVmaj7,vi7,Iadd9,V IVmaj7,V,vi7,Iadd9', away: 'ii7,IVmaj7,vi7,V', ext: 2, comp: 'sustain', bass: 'roots', lead: 'chop', fill: 'clap',
    pattern: {lanes: {k: '8.....6.....7...,8.....7.......6.', s: '........9.......'}, comp: 'x--..x--..x---..,x-----..x--..x--'},
    aliases: ['future bass music'], about: 'Open a stack of detuned chords in short swells and fit a pitched vowel into the gaps above a half-time snare.'});
  style('funkcarioca', 'Funk carioca', [125, 138], {
    drums: 'k808.drive26', bass: 'sub.gate60', lead: 'chop.gate68', comp: 'sync.gate47.pan25.hp280.vol-4',
  }, {form: 'beat', mode: 'min dor', keys: 'G D E A', kit: 'pulse', layers: 'cgh lt', fill: 'clap', human: 5, space: 'room',
    home: 'i,i,i,bVII i,i,iv,i', away: 'iv,i,bVII,i', ext: 0, bass: 'lock', lead: 'riff',
    pattern: {lanes: {k: '9..7....8..7....', lt: '..6...7...6...7.', cgh: '.....7.6.....7.6', c: '....7.......7...'}, comp: 'R..5....1..5....1,..5....1...3..5.', bass: ['1..1....1..1....','1..5....1..u1....']},
    aliases: ['baile funk', 'Brazilian funk', 'tamborzão'], about: 'Interlock low drum hits with higher hand drum slaps and drop a short call into the openings.'});
  style('newjack', 'New jack swing', [96, 116], {
    drums: 'k80s', bass: 'fmbass.gate64', comp: 'dx.gate61.n4', lead: 'sax', counter: 'brass.gate45',
  }, {form: 'song', kit: 'funk', mode: 'dor maj', keys: 'Eb F Bb G', shuffle: [60,65], human: 6, space: 'studio',
    home: 'i9,IV13,i9,IV13 ii9,V13,Imaj9,VI7', away: 'iv9,bVII13,bIIImaj9,V7', ext: 2, bass: 'funk', comp: 'clav', lead: 'hook', fill: 'snare',
    pattern: {lanes: {k: '8..6..7.8..5....', s: '....8.......9...', h: '6353645363536453'}, bass: ['1..u1..5.1..3..5.','1..5..u1.1..5...7'], comp: '...x..x....x..x.'},
    aliases: ['swingbeat', 'new jack', 'newjackswing'], about: 'Swing the sixteenths of an electronic beat and answer short keyboard chords with an R&B melody.'});
}
