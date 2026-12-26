// SPDX-License-Identifier: MIT
export function machines(style) {
  style('gqom', 'Durban gqom', [118, 130], {
    drums: 'kimpact.drive24', bass: 'sub.gate64.drive22', pad: 'strings.reg50.lp1400.vol-5', lead: 'chop.gate52.rev24',
  }, {form: 'beat', kit: 'pulse', fill: 'toms', layers: 'lt ht', mode: 'min phr', human: 4, keys: 'D G F E', ext: 0,
    home: 'i,i,i,i i,i,bII,i i,bVII,i,i', away: 'i,bII,i,i', bass: 'lock', lead: 'riff', space: 'room',
    pattern: {lanes: {k: 'X.....8....9....', s: '.', lt: '....6....5....7.,....6....5...56.', ht: '...6....7...5...'},
      bass: ['1--...1-...1--..', '1--...1-...5--..']},
    aliases: ['gqom music', 'Durban gqom music'],
    about: 'Set three heavy kicks against a ring of toms. Leave a low string sound hanging over the breaks.'});

  style('dubtechno', 'Dub techno', [112, 128], {
    drums: 'k909.lp8300', bass: 'sub.reg35.duck16', comp: 'poly.gate55.hp170.lp2200.dly75.rev38', pad: 'drone.vol-7', lead: 'blip.dly37.vol-4',
  }, {form: 'edm', kit: 'techno', mode: 'min dor', keys: 'D E F G', human: 5, space: 'hall', echo: '8d.fb63.lo350.tone39.ping78.wow13',
    home: 'i9,i9,i9,i9 i7,i7,iv7,i7', away: 'iv9,iv9,i9,i9', ext: 2, bass: 'dub', comp: 'stabs', lead: 'sparse', fill: 'clap',
    pattern: {lanes: {k: '9...8...8...8...'}, comp: '..x.......o.....,......x.........,..........x.....,..............o.'},
    aliases: ['dub-techno', 'techno dub'],
    about: 'Leave space between filtered chord stabs for the echoes to cross four even kicks.'});

  style('breakcore', 'Breakcore', [174, 200], {
    drums: 'kit.drive35.crush9', bass: 'reese.hp35.drive25', comp: 'stab.hp190.crush12', lead: 'shard.gate56', pad: 'strings.hp270.rev25',
  }, {form: 'beat', kit: 'jungle', layers: 'rd cr', mode: 'min hm', keys: 'D C E F', human: 2, space: 'plate',
    home: 'i,iv,V,i i,bVI,bII,V', away: 'iv,iv,bVI,V', bass: 'reese', comp: 'stabs', lead: 'chop', fill: 'breaks',
    pattern: {lanes: {k: '8..7....6..7....,..68..7.....6..8,8....7..8..5....,8.....6.8..7....',
      s: '....X..3.6..8876,8...X...6.54r.8.,..57....X..67676,..6.8..3.X..8.4r', h: '6.4.63..6.5.4...,4..55.3...4.634.'}},
    aliases: ['break core', 'break-core'],
    about: 'Cut a drum phrase into reversals and fast retriggers while long string chords keep marking the bars.'});

  style('italodisco', 'Italo disco', [108, 126], {
    drums: 'k80s', bass: 'pluckbass.gate74', comp: 'poly.n3.cho18', arp: 'pulsepluck.pan25', lead: 'saw.cho29.rev20.dly15',
  }, {form: 'song', kit: 'disco', fill: 'clap', mode: 'min', keys: 'E A G D', human: 3, space: 'plate', echo: '8.fb23',
    home: 'i,bVI,bIII,bVII iv,bVII,i,i i,bVII,bVI,V', away: 'iv,bVI,bVII,V', ext: 1, bass: 'eighths', comp: 'offbeat', arp: 'updown', lead: 'hook',
    pattern: {lanes: {k: '8...7...8...7...', c: '....7.......7...'}, bass: ['1u11u11u11u1','1u11u11u15u1']},
    aliases: ['Italo-disco', 'Italian disco'],
    about: 'Alternate octaves in the bass over a drum machine while a high synth carries a long melody.'});
}
