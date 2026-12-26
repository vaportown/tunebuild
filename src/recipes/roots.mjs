// SPDX-License-Identifier: MIT
export function roots(style) {
  style('oldtime', 'Appalachian old-time', [97, 122], {
    bass: 'steel.reg47.gate72', comp: 'steel.reg56.n3.strum11.gate62', arp: 'banjo.pan24.reg62', lead: 'violin.pan-18.vib13',
  }, {form: 'tune', meter: [2,4], mode: 'mix maj', keys: 'D G A', space: 'room', ext: 0, bass: 'two', comp: 'folk', arp: 'pedal', lead: 'line',
    home: 'I,I,bVII,I I,IV,V,I', away: 'IV,I,bVII,I IV,I,V,I', aliases: ['old-time', 'old time', 'old-time string band', 'Appalachian old time'],
    pattern: {arp: 'K1-1+55,3-1+55,2-2+45,1-1+55'},
    about: 'Keep fiddle and banjo playing through the same two strains over a low guitar pulse.'});
  style('westernswing', 'Western swing', [126, 166], {
    drums: 'brushes', bass: 'ubass.gate82', comp: 'jazzgtr.vo=shell.n3.gate53', lead: 'violin.pan-23', counter: 'clean.pan26.port125',
  }, {form: 'jazz', kit: 'skipbeat', fill: 'brush', keys: 'G F Bb C', swing: [57,64], harmony: 'jazz', ext: 2, bass: 'walk', comp: 'pulse', lead: 'line',
    pattern: {comp: 'VDDDD'}, aliases: ['Texas swing', 'Western swing band'], about: 'Walk the bass under short guitar chords and swung fiddle turns with a sliding guitar reply.'});
  style('deltablues', 'Delta blues', [93, 124], {
    bass: 'steel.reg43.gate59.body67', comp: 'steel.reg55.vo=power.n2.gate47.vol-5', lead: 'steel.reg62.port129.pick16', counter: 'hum.reg53.vol-4',
  }, {meter: [12,8], mode: 'mix', keys: 'D E G A', human: 24, space: 'booth', ext: 0, comp: 'push', bass: 'pedal', lead: 'riff',
    home: 'I7,I7,I7,I7 I7,I7,IV7,I7', away: 'IV7,IV7,I7,I7 V7,IV7,I7,I7', aliases: ['Mississippi Delta blues', 'Delta slide blues'],
    pattern: {bass: ['1..1..1..1..','1..1..1..1.5']}, about: 'Mark four pulses with a low thumb note while the high strings slide between vocal phrases.'});
  style('blackmetal', 'Black metal', [164, 198], {
    drums: 'kit.rev22', bass: 'pickbass.drive22', comp: 'heavy.pan-61.hp113', arp: 'crunch.pan58.hp136', lead: 'heavy.rev42.reg65',
  }, {kit: 'rock', fill: 'snare', layers: 'rd', keys: 'E B D', mode: 'min phr', space: 'hall', human: 8, ext: 0,
    home: 'i,bVI,iv,i i,bII,bVII,i', away: 'iv,bVI,bIII,bVII', bass: 'eighths', comp: 'ring', arp: 'pedal', lead: 'long',
    pattern: {lanes: {k: '75657565', s: '.6.5.6.5.7.5.6.5', h: '.', rd: '64546454'}, comp: 'R1111111133335555,3333333322221111'},
    aliases: ['black-metal', 'atmospheric black metal'], about: 'Run high picked notes over alternating kick and snare while the bass changes harmony slowly.'});
  style('deathmetal', 'Death metal', [144, 182], {
    drums: 'kit.drive17', bass: 'pickbass.reg34.drive31', comp: 'heavy.reg45.n2.palm68.gate57', lead: 'crunch.reg56.drive36.gate73',
  }, {kit: 'rock', layers: 'rd', keys: 'C D Eb', mode: 'phr min', human: 6, space: 'booth', ext: 0,
    home: 'i5,bII5,bV5,i5 i5,bIII5,bII5,i5', away: 'IV5,bV5,bII5,i5', comp: 'stabs', bass: 'lock', lead: 'riff',
    pattern: {lanes: {k: '865.7.667...86..', s: '....8.......9...'}, comp: 'R111.1.111...11..,111.1.115...11..', bass: ['111.1.111...11..','111.1.115...11..']},
    aliases: ['death-metal', 'old school death metal'], about: 'Match a low muted riff to short bursts of double kick, then twist it through tritones and semitones.'});
  style('hardcore', 'Hardcore punk', [180, 200], {
    drums: 'kit.drive29', bass: 'pickbass.drive24', comp: 'crunch.vo=power.reg49.n2', lead: 'crunch.pan19.gate59.reg56',
  }, {kit: 'rock', fill: 'snare', layers: 'cr', keys: 'E A D', mode: 'min mix', space: 'room', human: 11, ext: 0,
    home: 'i5,bIII5,IV5,bII5 i5,bVII5,IV5,i5 I5,bVII5,IV5,I5', away: 'bVI5,bVII5,bII5,i5 bVII5,IV5,I5,I5', comp: 'drive', bass: 'eighths', lead: 'riff',
    pattern: {lanes: {k: '8...7..68...7...', s: '..8...7...8...8.'}, comp: 'VDDDDX-D.,DDDDX-D.,DDDDX-D.,X.D.X---'}, aliases: ['American hardcore punk', 'hardcore punk rock'],
    about: 'Drive a short repeated riff with four offbeat snares, then stretch it across a slower backbeat.'});
  style('postrock', 'Post-rock', [68, 104], {
    drums: 'kit.rev29', bass: 'fingerbass', comp: 'crunch.swell52.pan-40', arp: 'clean.dly28.pan27', lead: 'clean.rev48', pad: 'strings.vol-5',
  }, {form: 'process', kit: 'postrock', meter: [6,8], keys: 'D G F A', mode: 'maj min', space: 'hall', echo: '4d.fb38',
    home: 'I,iii,IV,IV vi,IV,I,V', away: 'vi,IV,ii,IV', comp: 'sustain', bass: 'roots', arp: 'three', lead: 'long',
    aliases: ['post rock', 'instrumental post-rock'], about: 'Build a slow crescendo around a picked guitar figure in two groups of three.'});
}
