// SPDX-License-Identifier: MIT
export function ensembles(style) {
  style('mbalax', 'Senegalese mbalax', [113, 149], {
    drums: 'skins', bass: 'fingerbass', comp: 'muted.pan-22', arp: 'marimba.pan25', lead: 'sax',
  }, {kit: 'afro', mode: 'mix maj', keys: 'G D A C', human: 18, bass: 'afro', comp: 'palm', arp: 'ripple', lead: 'line',
    home: 'I,bVII,IV,I I,IV,ii,V', pattern: {lanes: {lt: '7.....8...6.....', mt: '..6..7...5...76.', ht: '...6...7...6...7'}},
    aliases: ['mbalakh', 'mballax'], about: 'Catch the accents of a sabar drum part with guitar and marimba.'});

  style('mbira', 'Zimbabwean mbira', [120, 178], {
    drums: 'perc.hp380.vol-6', bass: 'kalimba.reg48', arp: 'kalimba.pan-26', lead: 'kalimba.pan26', counter: 'hum.vol-5',
  }, {meter: [12,8], space: 'room', kit: 'pulse', fill: 'none', layers: 'sh', mode: 'maj mix', keys: 'G A D C',
    harmony: 'loop', ext: 0, home: 'I,iii,vi,V I,V,vi,IV', bass: 'pedal', arp: 'broken', lead: 'riff',
    pattern: {lanes: {sh: '734634734634'}, bass: ['1...5...3...', '1.5.3...u1...']},
    aliases: ['mbira dzavadzimu', 'mbira dza vadzimu', 'Shona mbira'], about: 'Interlock two sets of ringing keys over a twelve-pulse rattle.'});

  style('kuduro', 'Angolan kuduro', [130, 146], {
    drums: 'k909.drive23', bass: 'fmbass.gate65.duck38', comp: 'stab.hp190', lead: 'sync.port48', counter: 'chop',
  }, {form: 'beat', kit: 'four', mode: 'min dor', keys: 'F G E A', home: 'i,iv,i,bVII i,i,bVI,bVII', human: 4, echo: '8.fb23',
    bass: 'lock', comp: 'stabs', lead: 'riff', fill: 'clap', pattern: {lanes: {k: 'X...8...9...8...,X...8...9...8.7.', s: '...7..9....7..8.', c: '..5...6...5...6.', ht: '.....6.7.5...7.6'}},
    aliases: ['kuduru', 'cu duro'], about: 'Cut a half-time call across a fast kick, syncopated snare, and offbeat claps.'});

  // The same five semitone offsets [0, 2, 3, 7, 8] also serve this approximation of minor tizita.
  style('ethiojazz', 'Ethio-jazz', [78, 113], {
    drums: 'brushes', bass: 'ubass', comp: 'epiano.pan-19', lead: 'sax', counter: 'vibes.pan25',
  }, {kit: 'son', fill: 'conga', layers: 'sh cgh', mode: 'hira', keys: 'F C Bb D', human: 21, harmony: 'loop', ext: 3,
    home: 'im9,bVImaj7,iv9,im9 im9,im9,bVImaj7,iv9', away: 'iv9,bVII13,bIIImaj7,im9', bass: 'tumbao', comp: 'montuno', lead: 'line',
    pattern: {bass: ['1--.5--u1---.5--.', '1--.5--3--5.u1--.']},
    aliases: ['Ethio jazz', 'Ethiopian jazz'], about: 'Answer a five-note saxophone line with vibraphone over moving jazz chords.'});

  style('dabke', 'Levantine dabke', [94, 133], {
    drums: 'skins', bass: 'oud.reg48', arp: 'oud', lead: 'clarinet.double25', counter: 'flute',
  }, {form: 'tune', kit: 'pulse', fill: 'toms', meter: [4,4], mode: 'min phr', keys: 'D G A', space: 'courtyard',
    harmony: 'modal', ext: 0, bass: 'pedal', arp: 'pedal', lead: 'riff', pattern: {lanes: {lt: '9...6...,9...8...,6...9...', ht: '..76.5.6,..75..76,..76.5.6'}},
    aliases: ['dabkeh', 'dabka', 'debke'], about: 'Mark a six-count step with low drum strokes under repeated reed notes.'});

  style('longa', 'Arabic longa', [105, 157], {
    drums: 'perc.vol-4', bass: 'oud.reg49', arp: 'harp', lead: 'violin', counter: 'flute',
  }, {form: 'tune', kit: 'pulse', fill: 'none', layers: 'tb', meter: [2,4], mode: 'hm min', keys: 'G D A',
    space: 'chamber', harmony: 'modal', ext: 0, bass: 'two', arp: 'broken', lead: 'line',
    pattern: {lanes: {lt: '8.......', ht: '....7...,...6..7.'}}, aliases: ['longah', 'longa arabe'],
    about: 'Run a quick string line in two and bring back a short refrain.'});

  style('chaharmezrab', 'Persian chahārmezrāb', [118, 172], {
    drums: 'skins.vol-5', bass: 'oud.reg48', arp: 'mandolin.pan-12', lead: 'mandolin.reg68',
  }, {form: 'tune', kit: 'pulse', fill: 'none', layers: 'lt ht', meter: [6,8], mode: 'maj min', keys: 'C G D', human: 12,
    space: 'room', harmony: 'modal', ext: 0, bass: 'pedal', arp: 'pedal', lead: 'line',
    pattern: {lanes: {lt: '8..5..', ht: '..6..7'}, bass: ['..1..1', '..1..5']},
    aliases: ['chahar mezrab', 'chahar-mezrab', 'chaharmeẓrāb', 'chaharmezrap'],
    about: 'Return to a six-stroke plucked figure between runs in different registers.'});
}
