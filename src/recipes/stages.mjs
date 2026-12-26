// SPDX-License-Identifier: MIT
export function stages(style) {
  const swing = {form: 'jazz', keys: 'F Bb C Eb', space: 'room', swing: [57, 62], human: 20, harmony: 'jazz', ext: 2, lead: 'line'};
  style('stride', 'Harlem stride piano', [132, 176], {
    bass: 'piano.reg36.gate68.strum11', comp: 'piano.n3.vo=shell.reg55.gate53', lead: 'piano.reg73.gate82',
  }, {...swing, bass: 'two', comp: 'offbeat', pattern: {bass: ['1+u3.5.', '1+u3.3.'], comp: 'V.x.x'},
    aliases: ['stride piano', 'Harlem stride', 'jazz stride piano'], about: 'Leap from low tenths to short chords on two and four under a swinging right hand.'});

  style('manouche', 'Jazz manouche', [152, 195], {
    bass: 'ubass.gate79', comp: 'steel.reg53.n4.strum13.gate49', lead: 'steel.pan18.pick16', counter: 'violin.pan-21',
  }, {...swing, keys: 'D G A E', mode: 'min', harmony: 'loop', home: 'im6,iv6,V7,im6 im6,bVII7,bIII,V7', away: 'iv6,im6,II7,V7',
    bass: 'two walk', comp: 'pulse', pattern: {comp: 'VD-X.D-X.'},
    aliases: ['manouche jazz', 'gypsy jazz'], about: 'Let a rhythm guitar carry the beat with two longer strokes and two sharp chords beneath the soloist.'});

  style('bigband', 'Big band swing', [122, 174], {
    drums: 'kit.vol-4', bass: 'ubass', comp: 'brass.n3.reg60.pan24.gate74.vol-4', comp2: 'piano.reg54.n3.vo=shell.vol-4', lead: 'altosax.pan-20', counter: 'trombone',
  }, {...swing, kit: 'skipbeat', fill: 'snare', layers: 'rd', bass: 'walk', comp: 'charleston', lead: 'riff', ext: 3,
    pattern: {comp: 'V.....X-.,.x.X-..x,.....X-.,.x.X----'},
    aliases: ['big band', 'big-band swing', 'big band jazz', 'swing orchestra'], about: 'Set a saxophone riff against syncopated brass chords over a walking rhythm section.'});

  style('zydeco', 'Louisiana zydeco', [106, 152], {
    drums: 'kit.rev10', bass: 'fingerbass.gate72', comp: 'clean.pan25.gate49', lead: 'accordion', counter: 'sax.pan-19',
  }, {kit: 'rock', fill: 'snare', layers: 'gu', keys: 'G A C F', mode: 'mix maj', home: 'I7,I7,IV7,I7 I7,I7,I7,V7', away: 'IV7,I7,V7,I7',
    bass: 'groove', comp: 'offbeat', lead: 'riff', pattern: {lanes: {gu: '5.4.836.5.4.8364', s: '....7.......8...'}, bass: ['1--5..u1-1--5..u1-', '1--5..u1-1--5..5.']},
    aliases: ['Creole zydeco', 'zydeco blues'], about: 'Mark the backbeat with a scrape and a snare while the accordion pulls against the bass.'});

  style('grunge', 'Grunge', [82, 119], {
    drums: 'kit.rev26', bass: 'pickbass.drive28', comp: 'crunch.pan-33.reg47.vo=power.n2.drive44', arp: 'clean.cho32.pan29', lead: 'crunch.reg58.port63',
  }, {form: 'song', kit: 'rock', mode: 'min', space: 'room', keys: 'D E A', ext: 0, home: 'i5,bIII5,bII5,i5 i5,bVI5,bV5,IV5', away: 'bIII5,IV5,bVI5,bII5',
    bass: 'groove', comp: 'ring', arp: 'broken', lead: 'long', pattern: {comp: 'VX--D..D-,X--D.D--'},
    aliases: ['Seattle grunge', 'grunge rock'], about: 'Push a crooked power chord riff into the gaps between quieter picked guitar notes.'});

  style('metalcore', 'Metalcore', [136, 178], {
    drums: 'kit.drive18', bass: 'pickbass.reg34.drive25.gate63', comp: 'heavy.pan-37.reg42.palm67.gate63', lead: 'crunch.pan24.drive31.reg61',
  }, {form: 'song', kit: 'half', fill: 'snare', layers: 'cr', mode: 'min', keys: 'C D B', human: 7, space: 'booth', ext: 0,
    home: 'i5,i5,bVI5,bVII5 i5,bIII5,bVI5,i5', away: 'bVI5,bIII5,bVII5,i5', bass: 'lock', comp: 'stabs', lead: 'hook',
    pattern: {lanes: {k: '9..76..8..7...8.', s: '........9.......'}, comp: 'R1..11..1..1...1.', bass: ['1..11..1..1...1.', '1..11..1..1...5.']},
    aliases: ['metal core', 'melodic metalcore'], about: 'Fit a high hook over uneven groups of muted guitar and kick strokes with a half-time snare.'});

  style('midwestemo', 'Midwest emo', [99, 138], {
    drums: 'kit.rev18', bass: 'fingerbass', comp: 'clean.pan-35.vo=open.n4.gate95', arp: 'clean.pan29.pick22.gate95.rev27', lead: 'clean.reg64.drive19',
  }, {form: 'song', kit: 'indie', mode: 'maj', keys: 'D G A F', ext: 2, home: 'IVmaj7,Iadd9,vi7,Vsus IVmaj7,iii7,ii7,Iadd9', away: 'vi7,Iadd9,IVmaj7,ii7',
    bass: 'roots', comp: 'ring', arp: 'pinky', lead: 'hook', pattern: {arp: 'K15u2-3u1u25,25u2-3u1u2-'},
    aliases: ['Midwestern emo', 'Midwest emo rock'], about: 'Keep a high guitar note ringing through changing chords as a picked verse gives way to a refrain.'});
}
