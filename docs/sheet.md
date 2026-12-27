# Song sheets

A sheet names the players and the form of a song in about 100 tokens. The composer writes the notes from it. Use another seed to hear another performance of the same arrangement.

```text
Harbor Lights
lofi.7+jazz.3 82 Dm calm3 warm7 arch syncopated
d:brushes b:ubass c:epiano l:sax
intro 4 3 cd
verse 8 5 cdb verse
chorus 8 8 cdbl ~state
break 4 3 c away
chorus 8 9 cdbl ~climax
outro 4 2 c >fade
```

| Line | Holds | Example |
| --- | --- | --- |
| 1 | Title | `Harbor Lights` |
| 2 | Up to three weighted styles, tempo, key, meter, moods, and melody shape | `lofi.7+jazz.3 82 Dm calm3` |
| 3 | A player for each seat, as `letter:instrument`, or `-` to let the style choose | `d:brushes b:ubass` |
| 4 and later | One section each: role, bars, energy from 0 to 9, and who plays | `chorus 8 8 cdbl ~state` |

After who plays, a section can name its harmony (`away`), its melody (`~climax`), a device (`+canon`), its drum pattern (`/half`), and the way into the next section (`>rise`). A line that starts with `//` is a comment. A sheet holds up to 4,096 characters.

`parseSheet` skips a word it does not know and lists it in `problems`, so a sheet with a mistake can play. `compileSheet` needs at least one section.

## Check section lengths before accepting a draft

Use `compileSheetDetailed` when the number of bars matters. It compares each row with the sections that play. An overlong verse can produce a playable score with fewer bars than requested.

```js
import {compileSheetDetailed} from 'tunebuild/sheet';

const sheet = 'Example\nlofi 80 C\nb:sub\nverse 33 5 b';
const {changes} = compileSheetDetailed(sheet, {seed: 17});
console.log(changes);
// [{line: 4, field: 'bars', requested: 33, applied: 32}]
```

Change 33 to 4 and `changes` is empty. The result also includes `score`, `plan`, and `problems` from `compileSheet`. Lines start at 1 and count blank lines and comments.

- `bars` compares the requested and played counts. An omitted count is `null`. Counts outside the safe integer range retain their digits as text.
- `section` records a dropped row with `applied: null` or an extra section with `line: null`.
- `syntax` identifies a misplaced count or a row ending immediately after the count.

If your app already checks playback, pass `measure({score, plan, problems})` in the options. Return the measured sections in playback order, each with a `bars` count. Throw to stop compilation. This replaces the compiler’s playback pass.

## Words

<!-- words:start -->
| Kind | Words |
| --- | --- |
| Seats | `d` drums, `x` perc, `b` bass, `c` comp, `p` pad, `a` arp, `l` lead, `n` counter, `t` texture |
| Styles | `club` `ambient` `citypop` `lofi` `synthwave` `techno` `dnb` `trap` `jazz` `bossa` `shoegaze` `folk` `chamber` `baroque` `classical` `romantic` `impressionist` `renaissance` `process` `minimal` `dub` `disco` `cinematic` `chiptune` `gamelan` `latin` `afro` `funk` `rock` `hiphop` `reggae` `celtic` `hyperpop` `industrial` `bluegrass` `mande` `yaman` `sizhu` `samai` `kopanitsa` `klezmer` `tango` `huayno` `flamenco` `gospel` `blues` `secondline` `metal` `garage` `footwork` `highlife` `amapiano` `acidhouse` `trance` `dubstep` `jungle` `electro` `hardstyle` `breakbeat` `psytrance` `synthpop` `grime` `drill` `gfunk` `jersey` `bebop` `modaljazz` `fusion` `neosoul` `memphis` `surf` `punk` `mathrock` `postpunk` `doom` `rockabilly` `honkytonk` `poppunk` `merengue` `bachata` `cumbia` `reggaeton` `samba` `choro` `ska` `dancehall` `calypso` `soca` `soukous` `afrobeats` `bhangra` `chamber-ambient` `ragtime` `fugue` `passacaglia` `jig` `danmono` `gnawa` `karsilama` `bolero` `baiao` `frevo` `maracatu` `bomba` `plena` `joropo` `sonjarocho` `mbalax` `mbira` `kuduro` `ethiojazz` `dabke` `longa` `chaharmezrab` `oldtime` `westernswing` `deltablues` `blackmetal` `deathmetal` `hardcore` `postrock` `triphop` `futurebass` `funkcarioca` `newjack` `gqom` `dubtechno` `breakcore` `italodisco` `mariachi` `vallenato` `norteno` `guaguanco` `chachacha` `kompa` `morna` `gagaku` `fado` `sanjo` `dangdut` `varnam` `mazurka` `polonaise` `stride` `manouche` `bigband` `zydeco` `grunge` `metalcore` `midwestemo` |
| Keys | A tonic such as `C`, `F#`, or `Bb`, then `m` for minor or `.dor` `.phr` `.lyd` `.mix` `.hm` `.pent` `.blues` `.pelog` `.hira` |
| Meters | `4/4` `3/4` `6/8` `2/4` `12/8` `7/8` `9/8` `10/8` `11/8` |
| Feel | `swing` `straight` |
| Moods, with a digit from 1 to 9 | `energetic` `calm` `bright` `dark` `wide` `close` `busy` `sparse` `rich` `simple` `warm` `cold` `tense` `easy` |
| Texture | `groove` `melody-accompaniment` `contrapuntal` `chorale` `ostinato` `drone` `wash` |
| Opening | `layered` `together` |
| Melody contour | `arch` `rise` `fall` `wave` `static` `zigzag` |
| Melody rhythm | `long` `even` `dotted` `syncopated` `running` `lilting` |
| Melody range | `narrow` `medium` `wide` |
| Section roles | `intro` `verse` `pre` `chorus` `drop` `build` `break` `bridge` `solo` `outro` `theme` `variation` `exposition` `episode` `development` `recapitulation` `trio` `interlude` `coda` |
| Harmony | `home` `verse` `away` `pre` `turnaround` `pedal` `relative` `dominant` `subdominant` `up-step` `chromatic` `modal-drift` |
| Melody in a section, after `~` | `state` `answer` `vary` `invert` `fragment` `climax` `stretch` `solo` `rest` |
| Devices, after `+` | `imitation` `canon` `fugue-exposition` `stretto` `inversion` `augmentation` `diminution` `contrary-motion` `countersubject` `ground-bass` `pedal-point` `chorale` `suspensions` `walking-bass` `alberti` `hocket` `call-response` `unison` `octave-doubling` `ostinato` `drone` `stop-time` `riser` `drop` `swell` `solo-break` |
| Drum pattern, after `/` | `full` `half` `sparse` `none` |
| Into the next section, after `>` | `none` `fill` `rise` `fade` `crash` `build` `ritardando` `brake` `cut` `chop` `chop6` `chop8` |

## Instruments

| Family | Names |
| --- | --- |
| keys | `piano` `upright` `epiano` `wurli` `dx` `clav` `harpsi` `organ` `church` `accordion` `bandoneon` `celesta` `toypiano` |
| mallets | `vibes` `marimba` `xylo` `glock` `kalimba` `musicbox` `bells` `steelpan` `bowls` `gong` `gamelan` `tabla` `balafon` |
| plucked | `nylon` `steel` `clean` `jazzgtr` `muted` `crunch` `shoegaze` `harp` `koto` `sitar` `banjo` `pizz` `mandolin` `oud` `kora` `charango` `pipa` `tanpura` `heavy` |
| bass | `ubass` `fingerbass` `pickbass` `fretless` `slap` `sub` `fuse` `b808` `logdrum` `reese` `acid` `moog` `fmbass` `pluckbass` `contour` |
| bowed | `violin` `erhu` `viola` `cello` `contrabass` `strings` `trem` |
| brass | `trumpet` `mutetrumpet` `trombone` `horn` `tuba` `brass` |
| winds | `flute` `clarinet` `oboe` `coranglais` `dizi` `bansuri` `quena` `bassoon` `barisax` `sax` `altosax` `panflute` `shakuhachi` `ocarina` `whistle` `harmonica` |
| voice | `choir` `oohs` `voice` `emma` `chop` `hum` `vocoder` |
| lead | `shard` `filament` `saw` `square` `pulse` `sine` `tri` `supersaw` `sync` `fmlead` `chip` `glide` |
| pad | `prism` `warm` `stringpad` `glass` `choirpad` `sweep` `airpad` `shimmer` `poly` `drone` |
| pluck | `pluck` `sinepluck` `pulsepluck` `bell` `glasspluck` `stab` `celestial` `blip` |
| drums | `kit` `brushes` `kimpact` `k808` `k909` `k80s` `chipkit` `klofi` `perc` `skins` |
| field | `surf` `rain` `wind` `brook` `birds` `insects` `fire` `vinyl` `hiss` |
<!-- words:end -->
