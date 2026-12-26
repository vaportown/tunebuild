// SPDX-License-Identifier: MIT
import {soloKeys} from './recipes/solo.mjs';
import {keepEntry} from './constraints.mjs';
export {choosePlayers, assignPlayers, instruments, readTiming} from './constraints.mjs';
import {americas} from './recipes/americas.mjs';
import {ensembles} from './recipes/ensembles.mjs';
import {roots} from './recipes/roots.mjs';
import {beats} from './recipes/beats.mjs';
import {machines} from './recipes/machines.mjs';
import {atlantic} from './recipes/atlantic.mjs';
import {courts} from './recipes/courts.mjs';
import {stages} from './recipes/stages.mjs';

// Rhythm supplies the meter, drums, and bass. Colour supplies the chord
// vocabulary and upper voices. Each can come from either side of a blend.
// Give the player literal lanes for any strokes outside the v19 vocabulary.
export const palettes = Object.create(null);
export const parts = Object.create(null);
const phrases = new Map();
const patterns = new Map();

// The composer sorts by descending weight with stable ties.
export function defaultMeter(styles, blend) {
  const primary = blend.reduce((a, b) => a.weight >= b.weight ? a : b);
  return styles[primary.style].meter?.join('/') ?? '4/4';
}

export const meters = ['4/4', '3/4', '6/8', '2/4', '12/8', '7/8', '9/8', '10/8', '11/8'];

export function requestedMeter(text) {
  const meter = text.match(/\b\d{1,2}\/\d\b/g)?.find(word => meters.includes(word));
  return meter?.split('/').map(Number);
}

// Pick one complete ground for the eight-bar variations. Keep section-level
// variation in pieces using the device for a single passage.
export function chooseGround(pool, plan, sectionRandom) {
  const repeated = plan.rhythmName === 'passacaglia';
  const choices = repeated ? pool.filter(([, g]) => 8 % g.bass.length === 0) : pool;
  const random = repeated ? plan.r : sectionRandom;
  return choices[Math.floor(random.fork(7)() * choices.length)];
}

function style(id, name, tempo, band, {
  form = 'band', mode = 'maj', keys = 'C F G D', meter, space = 'studio', echo, swing, shuffle, human = 15,
  harmony = 'loop', ext = 1, home = 'I,vi,IV,V', away = 'IV,ii,vi,V', kit, fill = 'toms', layers = 'sh tb',
  bass = 'roots', comp = 'push', arp = 'broken', lead = 'hook', forms, aliases = [], pattern, about,
}) {
  if (Object.hasOwn(palettes, id)) throw Error('Duplicate style ' + id);
  const seats = Object.entries(band).map(([id, choices]) => ({id, inst: choices.split(' ')}));
  const roles = Object.fromEntries(seats.map(({id}) => [id, id]));
  palettes[id] = {
    name, about, tempo, modes: mode.split(' '), tonics: keys.split(' '), meter, space, echo, swing, shuffle, human,
    seats, chords: home.split(' '), bridge: away.split(' '), aliases,
  };
  parts[id] = {
    form, forms, period: forms ? {bass: .4, voice: .5} : undefined, roles,
    drums: kit ? {idioms: kit.split(' '), ghost: .1, open: .14, push: .18, rolls: 0, fill, layers: layers.split(' '), loose: human / 20} : null,
    bass: bass.split(' '), comp: comp.split(' '), arp: arp.split(' '), pad: 'hold',
    lead: {kind: lead, colourful: ext * .28, glide: .03, form: 'period'},
    harmony: {kind: harmony, ext},
  };
  if (pattern) patterns.set(id, pattern);
  for (const keyword of [id, name, ...aliases]) {
    const word = keyword.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('ı', 'i');
    if (phrases.has(word) && phrases.get(word) !== id) throw Error('Two styles share ' + word);
    phrases.set(word, id);
  }
}

// A familiar name can span several recipes. Match the full phrase
// before its individual words can select a different rhythm.
for (const [name, id] of Object.entries({
  'phase music': 'process', 'pulse minimalism': 'minimal', 'lo-fi boom bap': 'hiphop',
  'lofi boom bap': 'hiphop', 'orchestral film score': 'cinematic',
  'samba-enredo': 'samba', 'samba enredo': 'samba',
  'd&b': 'dnb', 'drum n bass': 'dnb', 'drum bass': 'dnb', 'manding': 'mande',
})) phrases.set(name, id);

// Give the newly separated forms and breakbeats room of their own.
// A named meter or form in the request can override a recipe default.
export function stylePalettes(original) {
  return {...original, baroque: {...original.baroque, meter: [6, 8]}, ...palettes};
}

export function styleParts(original) {
  const result = {...original, ...parts};
  for (const id of ['dnb', 'trap', 'bossa']) {
    const base = original[id];
    result[id] = {...base, drums: {...base.drums, idioms: [id]}};
  }
  for (const id of ['latin', 'reggae', 'rock']) {
    const base = original[id];
    result[id] = {...base, feels: base.feels.filter(feel => !Object.hasOwn(parts, feel.name))};
  }
  result.baroque = {...original.baroque, forms: ['binary']};
  return result;
}

export function addWords(words) {
  for (const [word, id] of phrases) {
    // Keep a phrase's mood. Its old approximation can carry another
    // style's meter, player, or feel, so leave those decisions to the recipe.
    words[word] = {s: {[id]: 1.4}, m: words[word]?.m ?? {}};
  }
  words['baroque gigue'] = {s: {baroque: 1.4}, f: 'binary', meter: [6, 8], m: {}};
  return Object.freeze(words);
}

// Preserve the caller's instrumentation, silence, device writing, and
// alternate meters. The variation changes the answer, never the first bar.
export function playPattern({p, section, fields, band, meter, energy, variation}) {
  if (section.drumEntry) keepEntry(p, band, fields);
  if (p.intent.only && band.length === 1) return soloKeys({p, section, fields, band, meter, energy});
  if (energy < .42 || section.drums === 'sparse' || section.drums === 'half' || p.half) return;
  // A blend can borrow one upper voice back from its rhythm section.
  // Follow the individual player, including that player's original meter.
  for (const {id, role, from} of band) {
    const style = from ?? (role === 'drums' || role === 'bass' ? p.rhythmName : p.colourName);
    const rhythm = patterns.get(style);
    const clip = fields.get(id);
    if (!rhythm || !clip || clip === '.') continue;
    if (meter.id !== (palettes[style].meter?.join('/') ?? '4/4')) continue;
    if (role === 'drums' && rhythm.lanes && section.drums !== 'none') {
      // Otherwise an open hit from the stock groove can double a closed one.
      if (rhythm.lanes.h && !rhythm.lanes.o) fields.set(id + '.o', '.');
      for (const [lane, text] of Object.entries(rhythm.lanes)) fields.set(id + '.' + lane, text);
    }
    if (section.pedal || section.devices?.length) continue;
    if ((role === 'comp' || role === 'arp') && rhythm[role]) fields.set(id, rhythm[role]);
    if (role === 'bass' && rhythm.bass) {
      const [call, reply] = rhythm.bass;
      fields.set(id, 'R' + (variation % 2 ? call + ',' + reply : call));
    }
  }
}

const club = {form: 'edm', mode: 'min dor', keys: 'F G E A', space: 'hall', echo: '8d.fb31', human: 3,
  home: 'i,bVI,bIII,bVII i,iv,bVI,V', away: 'iv,bVI,bVII,i', bass: 'pump', comp: 'offbeat', fill: 'clap'};
style('acidhouse', 'Acid house', [120, 132], {
  drums: 'k909', bass: 'acid.res74.env68.port73.duck25', comp: 'organ.hp230', arp: 'blip.dly27', lead: 'fmlead.vol-3',
}, {...club, kit: 'house', harmony: 'modal', lead: 'riff', shuffle: [52,56], arp: 'three',
  pattern: {bass: ['a1.1-pu1.5.1..3.p1..','1.1-pu1.5.1.3p5..5.']}, aliases: ['Chicago acid', '303 house'],
  about: 'Slide between accented bass notes against four steady kicks.'});
style('trance', 'Uplifting trance', [132, 144], {
  drums: 'k909', bass: 'pluckbass.duck37', pad: 'airpad.duck55', arp: 'pulsepluck.dly31', lead: 'supersaw.det22.rev35',
}, {...club, kit: 'house four', arp: 'updown climb', lead: 'long', pattern: {bass: ['..1-..1-..1-..1-','..1-..5-..1-..u1-']},
  aliases: ['anthem trance', 'euphoric trance'],
  about: 'Raise a long saw melody above a bass that answers every kick.'});
style('dubstep', 'UK dubstep', [136, 144], {
  drums: 'kimpact', bass: 'sub.port94', comp: 'stab.dly43', pad: 'prism.lp2000', lead: 'reese.reg54.warp44',
}, {...club, kit: 'half', bass: 'reese', comp: 'stabs', lead: 'sparse', space: 'plate', harmony: 'modal',
  pattern: {lanes: {k: '8.....7.........,8..6.......7....', s: '........X.......'}}, aliases: ['deep dubstep', '140 dubstep'],
  about: 'Leave a half-time snare exposed between sub swells.'});
style('jungle', 'Jungle', [156, 174], {
  drums: 'kit.drive26', bass: 'sub.port55', comp: 'organ.dly31', pad: 'glass.vol-5', lead: 'shard.gate46',
}, {...club, kit: 'jungle', bass: 'dub reese', comp: 'stabs', fill: 'breaks', lead: 'chop', ext: 2,
  pattern: {lanes: {s: '....8..4.6..8..3,..4.8..5..7..7.5', k: '8.....7...7.....,8..7......6.8...'}}, aliases: ['chopped jungle', 'jungle breaks'],
  about: 'Cut the snare into shifting sixteenths over a sustained low line.'});
style('electro', 'Electro funk', [114, 131], {
  drums: 'k808', bass: 'fmbass.gate63', comp: 'clav', arp: 'pulsepluck', lead: 'sync.port31',
}, {...club, kit: 'breaks', bass: 'funk', comp: 'scratch', lead: 'riff', arp: 'pedal', space: 'room', aliases: ['electro-funk', 'electro boogie', '808 electro'],
  pattern: {lanes: {k: 'X..6..7...7..5..', s: '....8.......8...'}}, about: 'Fit clipped synth bass into the holes of a broken machine beat.'});
style('hardstyle', 'Hardstyle', [146, 158], {
  drums: 'kimpact.drive51', bass: 'fuse.drive47.duck20', lead: 'supersaw.det35', pad: 'prism', arp: 'sync.vol-5',
}, {...club, kit: 'four', ext: 0, bass: 'gallop', lead: 'long', pattern: {lanes: {k: 'X...X...X...X...', c: '....8.......8...'}, bass: ['1--.1--.1--.1--.','1--.1--.1--.5--.']},
  aliases: ['euphoric hardstyle', 'melodic hardstyle'],
  about: 'Double the kick with a pitched tail under a wide lead.'});
style('breakbeat', 'Big beat', [112, 136], {
  drums: 'kit.drive38', bass: 'moog.drive21', lead: 'brass.gate57', comp: 'crunch', arp: 'acid.port33',
}, {...club, kit: 'breaks bap', space: 'studio', fill: 'breaks', lead: 'riff', bass: 'funk lock', comp: 'hits',
  pattern: {lanes: {k: 'X.....8..68.....,X..7......78...6', s: '....X..3.3..X..3'}}, aliases: ['big beat breaks', 'big beat breakbeat'],
  about: 'Repeat a heavy two-bar break against short brass cuts.'});
style('psytrance', 'Psytrance', [138, 150], {
  drums: 'k909', bass: 'pluckbass.gate57', arp: 'acid.pan-18', pad: 'sweep.vol-6', lead: 'filament.dly37',
}, {...club, kit: 'techno', harmony: 'modal', ext: 0, mode: 'phr min', lead: 'riff', arp: 'five seven', aliases: ['psychedelic trance', 'full-on psytrance', 'full on psy'],
  pattern: {bass: ['.111.111.111.111','.111.111.111.1u15']}, about: 'Keep three short bass attacks between each pair of kicks.'});
style('synthpop', 'Synth-pop', [100, 127], {
  drums: 'k80s', bass: 'moog.gate75', comp: 'poly.cho25', arp: 'pulsepluck.pan26', pad: 'stringpad', lead: 'glide',
}, {form: 'song', kit: 'synthpop pop', mode: 'maj min', home: 'I,iii,IV,V vi,IV,I,V', harmony: 'functional', arp: 'pinky', bass: 'octave synth', human: 6,
  aliases: ['synth pop', 'electropop', 'synthesizer pop'], about: 'Set a short keyboard refrain against an octave bass and a backbeat.'});
const beat = {...club, form: 'beat', space: 'studio', fill: 'trap', bass: 'slide', lead: 'sparse', harmony: 'modal'};
style('grime', 'Grime', [136, 144], {
  drums: 'k808', bass: 'sub', comp: 'stab', arp: 'pizz', lead: 'square.gate55',
}, {...beat, kit: 'half', comp: 'hits', ext: 0, lead: 'riff', pattern: {lanes: {k: 'X..7......8.....,X......7.....7..', s: '....8.......8...,........X.......'}},
  aliases: ['UK grime', 'eight-bar grime'],
  about: 'Move a square-wave figure between an uneven kick and a shifting snare.'});
style('drill', 'UK drill', [136, 150], {
  drums: 'k808', bass: 'b808.port134', comp: 'piano.lp3100', pad: 'trem', lead: 'flute.rev25',
}, {...beat, kit: 'drill', mode: 'min hm', pattern: {bass: ['1--pu1----.p5---..','1-----p5--..p1----']}, aliases: ['British drill', 'London drill'],
  about: 'Bend sustained bass notes across a displaced snare.'});
style('gfunk', 'G-funk', [86, 102], {
  drums: 'klofi', bass: 'moog.port36', comp: 'wurli', arp: 'muted.pan22', lead: 'glide.reg76.port95',
}, {...beat, kit: 'boombap', mode: 'dor', harmony: 'loop', home: 'i7,IV9,i7,IV9', bass: 'funk', comp: 'clav', fill: 'snare', lead: 'long', ext: 2, shuffle: [55,59], aliases: ['g funk', 'West Coast hip-hop', 'gangsta funk'],
  about: 'Glide a high, thin tune above a loping bass and swung hats.'});
style('jersey', 'Jersey club', [130, 146], {
  drums: 'k808', bass: 'sub.duck37', comp: 'stab', arp: 'sinepluck', lead: 'chop.gate45',
}, {...beat, kit: 'breaks', bass: 'lock', lead: 'chop', fill: 'clap', pattern: {lanes: {k: 'X...8...8..8..8.', c: '....8.......8...'}}, aliases: ['Newark club', 'Jersey bounce'],
  about: 'Follow two even kicks with three short pushes and a chopped answer.'});

const jazz = {form: 'jazz', mode: 'maj', keys: 'Bb F Eb C', harmony: 'jazz', ext: 3, kit: 'skipbeat', fill: 'brush',
  space: 'room', human: 21, lead: 'line', bass: 'walk', comp: 'charleston', swing: [57, 62]};
style('bebop', 'Bebop', [166, 198], {
  drums: 'kit.vol-5', bass: 'ubass', comp: 'piano.vo=rootless.n3', lead: 'altosax', counter: 'trumpet.vol-3',
}, {...jazz, aliases: ['bop'], about: 'Trade fast horn lines across moving chords and a walking bass.'});
style('modaljazz', 'Modal jazz', [78, 118], {
  drums: 'brushes', bass: 'ubass', comp: 'piano.vo=open.n3', lead: 'mutetrumpet', counter: 'sax',
}, {...jazz, harmony: 'modal', mode: 'dor mix', lead: 'long', bass: 'pedal two', home: 'i7,i7,i7,IV7', away: 'iv7,iv7,i7,i7',
  aliases: ['modal improvisation'],
  about: 'Let a long horn line turn against slowly changing modal harmony.'});
style('fusion', 'Jazz fusion', [108, 142], {
  drums: 'kit', bass: 'fretless', comp: 'epiano', lead: 'jazzgtr.drive28', counter: 'sax',
}, {...jazz, kit: 'funk strut', fill: 'toms', swing: null, bass: 'funk groove', comp: 'stabs', mode: 'dor maj', aliases: ['jazz rock', 'electric fusion'],
  about: 'Carry the solo over electric keys and a syncopated fretless bass.'});
style('neosoul', 'Neo-soul', [68, 92], {
  drums: 'klofi.lag17', bass: 'fingerbass.lp1150', comp: 'epiano.vo=rootless.n4.lag21', arp: 'muted', lead: 'wurli', counter: 'sax',
}, {kit: 'lofi', fill: 'snare', mode: 'dor maj', harmony: 'jazz', ext: 3, bass: 'funk', comp: 'push', human: 26, shuffle: [54,61], aliases: ['neo soul', 'nu soul', 'neo soul R&B'],
  about: 'Hold electric piano ninths behind a loose snare and a moving bass.'});
style('memphis', 'Memphis soul', [88, 116], {
  drums: 'kit', bass: 'fingerbass', comp: 'organ', comp2: 'muted', lead: 'trumpet', counter: 'barisax',
}, {kit: 'strut', mode: 'mix maj', home: 'I7,IV7,I7,V7 I,IV,I,IV', bass: 'groove', comp: 'offbeat hits', lead: 'riff', space: 'room',
  aliases: ['Stax soul', 'Memphis R&B'],
  about: 'Answer short brass phrases with clipped guitars and organ offbeats.'});

const rock = {kit: 'rock', bass: 'eighths', comp: 'drive', mode: 'maj min', home: 'I,IV,vi,V i,bVII,bVI,bVII', ext: 0, keys: 'E A G D', human: 12};
style('surf', 'Surf rock', [138, 174], {
  drums: 'kit', bass: 'pickbass', comp: 'clean.pan-25', arp: 'muted', lead: 'clean.reg66.rev62.gate68', counter: 'sax',
}, {...rock, kit: 'motorik', bass: 'gallop', comp: 'ring', lead: 'line', mode: 'min hm', space: 'plate', aliases: ['surf instrumental', 'instrumental surf', 'surf guitar'],
  about: 'Set a picked guitar melody and its reverb tail over a driving kit.'});
style('punk', 'Punk rock', [164, 198], {
  drums: 'kit.drive27', bass: 'pickbass.drive19', comp: 'crunch.n2', lead: 'crunch.reg64',
}, {...rock, kit: 'rock indie', lead: 'riff', home: 'I,IV,V,IV I,bVII,IV,I', fill: 'snare', space: 'room',
  pattern: {lanes: {k: '8...6...8...6...', s: '..7...8...7...8.'}}, aliases: ['77 punk'],
  about: 'Run short downstrokes over a double-time backbeat.'});
style('mathrock', 'Math rock', [112, 154], {
  drums: 'kit', bass: 'pickbass', comp: 'clean.gate58', arp: 'muted.pan-28', lead: 'clean.pan26', counter: 'vibes',
}, {...rock, kit: 'breaks', meter: [7,8], mode: 'lyd maj', ext: 2, bass: 'lock', comp: 'stabs', arp: 'five', lead: 'line',
  aliases: ['math guitar'],
  about: 'Offset clean guitar figures against a seven-eighth bar.'});
style('postpunk', 'Post-punk', [120, 149], {
  drums: 'kit', bass: 'pickbass.cho21', comp: 'clean.cho33.rev25', arp: 'muted.dly23', lead: 'poly.lp3400',
}, {...rock, kit: 'motorik', harmony: 'modal', mode: 'min dor', lead: 'sparse', comp: 'offbeat', aliases: ['post punk', 'post punk rock'],
  pattern: {bass: ['1.1.5.1.u1.5.1.5.','1.1.5.1.u1.7.5.3.']}, about: 'Give the repeating melody to the bass and let the guitar cut across it.'});
style('doom', 'Doom metal', [56, 82], {
  drums: 'kit', bass: 'pickbass.drive42', comp: 'heavy.n2.reg45', lead: 'heavy.reg59.rev17', pad: 'organ.vol-6',
}, {...rock, kit: 'half', comp: 'ring', bass: 'pedal roots', mode: 'phr min', home: 'i,bII,i,bVII i,bVI,iv,i', lead: 'long', space: 'hall',
  aliases: ['traditional doom'],
  about: 'Leave long distorted fifths ringing between widely spaced snare hits.'});
style('rockabilly', 'Rockabilly', [140, 180], {
  drums: 'kit.vol-3', bass: 'ubass.gate59', comp: 'steel', lead: 'clean.dly31', counter: 'piano',
}, {...rock, kit: 'shuffle', mode: 'maj mix', echo: '16.fb18', swing: [58,63], comp: 'strum', bass: 'two walk', home: 'I,I,IV,I V,IV,I,V', lead: 'riff',
  aliases: ['country boogie rock'],
  about: 'Bounce a short guitar echo off alternating upright bass notes.'});
style('honkytonk', 'Honky-tonk country', [100, 139], {
  drums: 'brushes', bass: 'ubass', comp: 'steel', arp: 'upright.wow12', lead: 'violin', counter: 'clean.port42',
}, {...rock, kit: 'shuffle', mode: 'maj', bass: 'two', comp: 'offbeat', arp: 'alberti', harmony: 'functional', swing: [55,60], aliases: ['honky tonk', 'honky-tonk', 'country shuffle', 'honkytonk country music'],
  about: 'Pair a fiddle pickup with an offbeat strum and a two-beat bass.'});
style('poppunk', 'Pop punk', [148, 186], {
  drums: 'kit', bass: 'pickbass', comp: 'crunch.pan-32', arp: 'muted.pan38', lead: 'clean.drive22', counter: 'crunch.vol-5',
}, {...rock, form: 'song', kit: 'anthem', mode: 'maj', home: 'I,V,vi,IV vi,IV,I,V', arp: 'updown', aliases: ['pop-punk', 'melodic pop punk'],
  about: 'Open a muted guitar pulse into ringing chords under a repeated chorus tune.'});

const dance = {form: 'band', kit: 'son', fill: 'conga', layers: 'sh cb gu', keys: 'F G C A', human: 18, bass: 'tumbao', comp: 'montuno'};
style('merengue', 'Merengue típico', [136, 174], {
  drums: 'perc', bass: 'fingerbass', comp: 'piano', lead: 'accordion', counter: 'sax',
}, {...dance, kit: 'merengue', bass: 'two', lead: 'line', home: 'I,V7,I,V7 I,IV,V,I', aliases: ['perico ripiao', 'merengue cibaeño'],
  about: 'Fit accordion turns between a scraping pulse and answering drum strokes.'});
style('bachata', 'Dominican bachata', [115, 139], {
  drums: 'perc', bass: 'fingerbass', comp: 'nylon.pan-26', arp: 'muted', lead: 'steel.pan22',
}, {...dance, kit: 'son', mode: 'min maj', comp: 'offbeat', lead: 'line', home: 'i,iv,V7,i I,V,vi,IV', arp: 'pinky',
  pattern: {lanes: {bgh: '6.4.7.4.6.4.7.55', gu: '7465746574657465'}, bass: ['1---5---1---5.5.','1---5---1---u1...']}, aliases: ['bachata dominicana', 'bachata tradicional'],
  about: 'Lift beat four under two interlocking guitars.'});
style('cumbia', 'Colombian gaita cumbia', [83, 105], {
  drums: 'perc', bass: 'ubass', comp: 'muted', lead: 'flute', counter: 'flute.reg60.pan-22',
}, {...dance, kit: 'cumbia', mode: 'min maj', bass: 'cumbia', comp: 'offbeat', home: 'i,V7,V7,i I,V7,I,V7', aliases: ['cumbia colombiana', 'cumbia de gaitas'],
  pattern: {lanes: {cgh: '.6.6.6.6', sh: '36564656'}}, about: 'Let the second flute echo the ends of phrases over offbeat hand drums.'});
style('reggaeton', 'Reggaetón', [86, 106], {
  drums: 'k808', bass: 'sub', comp: 'stab', arp: 'nylon', lead: 'pluck.dly24',
}, {...dance, form: 'beat', kit: 'dembow', mode: 'min', home: 'i,bVI,bIII,bVII i,iv,bVII,bIII', comp: 'push', bass: 'lock', fill: 'clap', human: 6,
  aliases: ['reguetón', 'perreo'],
  about: 'Keep the dembow kick and snare close under a short plucked hook.'});
style('samba', 'Samba-enredo', [96, 122], {
  drums: 'perc', bass: 'ubass', comp: 'nylon', arp: 'mandolin', lead: 'flute', counter: 'trombone',
}, {...dance, kit: 'samba', meter: [2,4], layers: 'sh tb tr', comp: 'bossa', harmony: 'functional', ext: 2, bass: 'bossa', lead: 'line',
  pattern: {lanes: {k: '5...X...', sh: '63547354'}}, aliases: ['samba de enredo', 'samba school', 'escola de samba'],
  about: 'Stress the second low drum beat under running shaker strokes.'});
style('choro', 'Choro', [90, 122], {
  drums: 'perc.vol-5', bass: 'nylon.reg44', comp: 'steel', arp: 'mandolin', lead: 'flute', counter: 'clarinet',
}, {...dance, form: 'tune', kit: 'samba', meter: [2,4], comp: 'offbeat', bass: 'walk', arp: 'broken', lead: 'line', harmony: 'functional', ext: 2, space: 'room',
  aliases: ['chorinho', 'choro carioca'],
  about: 'Run the flute above a low guitar line that walks into each cadence.'});
style('ska', 'Jamaican ska', [124, 157], {
  drums: 'kit', bass: 'ubass', comp: 'clean.gate49', comp2: 'organ', lead: 'trombone', counter: 'trumpet',
}, {...dance, kit: 'ska', fill: 'snare', bass: 'walk', comp: 'skank', lead: 'riff', home: 'I,vi,ii,V I,IV,I,V', aliases: ['first wave ska', 'ska jamaicano'],
  about: 'Pair a walking bass with short upstrokes and brass replies.'});
style('dancehall', 'Digital dancehall', [85, 106], {
  drums: 'k808', bass: 'sub', comp: 'organ.gate56', arp: 'sinepluck', lead: 'dx',
}, {...dance, form: 'beat', kit: 'dembow', bass: 'dub', mode: 'min dor', harmony: 'modal', comp: 'bubble', lead: 'sparse',
  pattern: {lanes: {k: 'X.....7.X.....7.', s: '......8.....8...', r: '...5.......6....'}}, aliases: ['digital ragga', 'ragga dancehall'],
  about: 'Let a digital bass answer an uneven kick and dry rim.'});
style('calypso', 'Steelband calypso', [92, 119], {
  drums: 'perc', bass: 'ubass', comp: 'steel', lead: 'steelpan', counter: 'clarinet',
}, {...dance, kit: 'son', comp: 'offbeat', bass: 'two', mode: 'maj mix', harmony: 'functional', pattern: {bass: ['1--5--u1---5--5--','1--3--5---u1--5--']},
  aliases: ['steel pan calypso', 'kaiso'],
  about: 'Set a steelpan question and reply above a bouncing bass pickup.'});
style('soca', 'Power soca', [138, 166], {
  drums: 'k909', bass: 'moog', comp: 'muted', arp: 'steelpan', lead: 'brass',
}, {...dance, kit: 'four', comp: 'stabs', bass: 'lock', lead: 'riff', pattern: {lanes: {s: '...7..8....7..8.', sh: '6375737563757375'}},
  aliases: ['soca power', 'Carnival soca'],
  about: 'Drive four kicks beneath pushed snare strokes and clipped brass.'});
style('soukous', 'Soukous', [117, 146], {
  drums: 'kit', bass: 'fingerbass', comp: 'muted.pan-28', arp: 'clean.pan30', lead: 'clean.reg71', counter: 'brass.vol-6',
}, {...dance, kit: 'afro', mode: 'maj', home: 'I,IV,I,V I,V,IV,V', bass: 'afro', comp: 'palm', arp: 'ripple', lead: 'line',
  aliases: ['soukous congolais', 'sebene', 'soukouss'],
  about: 'Interlock a high lead guitar with a second, shorter offbeat figure.'});
style('afrobeats', 'Afrobeats', [92, 115], {
  drums: 'k808', bass: 'moog', comp: 'epiano', arp: 'clean.pan28', lead: 'sinepluck.dly26',
}, {...dance, kit: 'afro', mode: 'maj min', home: 'IV,V,vi,vi i,bVII,bVI,bVII', bass: 'lock', comp: 'push', arp: 'three', human: 9, aliases: ['afro beats', 'Nigerian Afropop', 'Naija pop'],
  pattern: {lanes: {k: 'X.....7...8.....', r: '...7....6..7..5.', sh: '6453645364536453'}}, about: 'Place a short pluck over staggered kick and rim accents.'});
style('bhangra', 'Bhangra', [90, 119], {
  drums: 'skins', bass: 'fingerbass', comp: 'accordion', arp: 'banjo', lead: 'bansuri', counter: 'violin',
}, {...dance, kit: 'pulse', mode: 'mix dor', harmony: 'modal', bass: 'pedal', comp: 'pulse', arp: 'pedal', lead: 'riff', fill: 'toms',
  pattern: {lanes: {lt: 'X.....8.X.....8.', ht: '..7.6..7..7.6..7'}}, aliases: ['Punjabi bhangra', 'British bhangra'],
  about: 'Alternate low and high drum strokes under a repeated high string note.'});

style('chamber-ambient', 'Chamber ambient', [55, 76], {
  pad: 'airpad.wide140', arp: 'harp.grain25', counter: 'bells.vol-4', texture: 'wind.vol-5', lead: 'cello.rev39',
}, {form: 'ambient', mode: 'lyd maj', keys: 'F C Eb', human: 28, harmony: 'modal', ext: 3, space: 'shimmer', echo: '4d.fb51', arp: 'ripple broken', lead: 'sparse',
  about: 'Trade small harp and bell figures through gaps in a sustained chord.'});
style('ragtime', 'Piano ragtime', [85, 116], {
  bass: 'upright.reg41.gate62', comp: 'upright.reg55.gate55.n3', lead: 'upright.reg72',
}, {form: 'tune', meter: [2,4], keys: 'F Bb Eb C', mode: 'maj', harmony: 'functional', bass: 'two', comp: 'offbeat', lead: 'riff', space: 'room',
  pattern: {bass: ['1...5...','1...3...']}, aliases: ['rag piano', 'classic rag'],
  about: 'Syncopate the top line while the left hand alternates bass and chord.'});
const counterpoint = {form: 'period', mode: 'min maj', keys: 'D C F G', harmony: 'baroque', ext: 0, bass: 'walk', comp: 'pulse', lead: 'line', human: 10};
style('fugue', 'Three-voice fugue', [84, 118], {
  lead: 'harpsi.reg71', voice2: 'harpsi.reg59', bass: 'harpsi.reg45',
}, {...counterpoint, forms: ['fugue'], space: 'chamber', aliases: ['three voice fugue', 'three part fugue', 'fugal counterpoint'], about: 'Enter with a single subject, answer at the fifth, and overlap the returns.'});
style('passacaglia', 'Passacaglia', [61, 85], {
  lead: 'violin', voice2: 'viola', bass: 'cello', comp: 'harpsi',
}, {...counterpoint, forms: ['passacaglia'], meter: [3,4], space: 'hall', mode: 'min', aliases: ['ground bass variations'],
  about: 'Keep a bass ground in triple time as the upper lines divide the beat.'});
style('jig', 'Irish double jig', [126, 169], {
  drums: 'skins.vol-6', bass: 'cello', comp: 'steel', arp: 'harp', lead: 'violin', counter: 'whistle',
}, {form: 'tune', meter: [6,8], keys: 'D A G', mode: 'mix dor maj', home: 'I,bVII,IV,I I,IV,V,I', kit: 'bodhran', fill: 'bodhran', bass: 'two', comp: 'folk', arp: 'three', lead: 'line', aliases: ['irish jig', 'double jig', 'port dúbailte'],
  about: 'Pair two three-note groups under a fiddle strain and its high reply.'});
style('danmono', 'Koto danmono', [90, 128], {
  arp: 'koto.pan-15', lead: 'koto.reg68', bass: 'koto.reg48', counter: 'koto.reg61.pan18',
}, {form: 'classical', mode: 'hira', keys: 'D G A', harmony: 'modal', ext: 0, bass: 'pedal', arp: 'pinky', lead: 'line', space: 'room',
  about: 'Vary a koto phrase across sections by adding attacks and changing register.'});
style('gnawa', 'Gnawa groove', [82, 118], {
  drums: 'perc', bass: 'ubass.gate57', comp: 'oud', lead: 'hum', counter: 'oohs',
}, {kit: 'pulse', meter: [6,8], mode: 'pent', harmony: 'modal', comp: 'pulse', lead: 'riff', bass: 'pedal', fill: 'none', aliases: ['gnaoua'],
  pattern: {lanes: {lt: '7..5..', tb: '6.46.4'}, bass: ['1.5u1.1','1.5u15.']}, about: 'Set a low plucked cycle against a bright metal pulse and group responses.'});
style('karsilama', 'Karşılama', [106, 142], {
  drums: 'skins', bass: 'pizz', comp: 'oud', lead: 'clarinet', counter: 'violin',
}, {form: 'tune', meter: [9,8], mode: 'hm phr', keys: 'D E A', kit: 'pulse', fill: 'none', harmony: 'modal', bass: 'two', comp: 'pulse', lead: 'line',
  pattern: {lanes: {k: '8...7....', s: '..6...7..', h: '5.5.5.6.3'}, bass: ['1.5.1.5..','1.5.1.5.3']}, aliases: ['karşilama', 'karshilama', 'karşılama dance', 'karsilamas'], about: 'Lengthen the fourth group in a nine-beat cycle under a reed line.'});
style('bolero', 'Bolero trío', [68, 94], {
  drums: 'perc.vol-5', bass: 'ubass', comp: 'nylon.pan-24', arp: 'nylon.pan22', lead: 'nylon.reg69', counter: 'mutetrumpet',
}, {...dance, form: 'song', kit: 'bossa', mode: 'maj min', harmony: 'functional', ext: 2, comp: 'ballad', bass: 'two', lead: 'long', space: 'room',
  pattern: {lanes: {bgh: '6.3.6.3.6.3.6..5', sh: '6354635463546354'}, bass: ['1-----5-1-----5-','1-----3-5-----5-']}, aliases: ['cuban bolero', 'bolero romántico', 'trío romántico'],
  about: 'Leave room in a sustained melody for an upper guitar to answer.'});

americas(style);
ensembles(style);
roots(style);
beats(style);
machines(style);
atlantic(style);
courts(style);
stages(style);
