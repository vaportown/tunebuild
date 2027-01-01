// SPDX-License-Identifier: MIT
import {bell, fall, grid, knots, rise, sin} from './recipe.mjs'

// Three strings couple through a common bridge. A strong shared mode
// decays first. Small splits between the remaining modes make the
// sustain beat, with different timing for each overtone.
function felt({hz, tone, band, level, burst, random}) {
  const times = grid(82,2.35)
  level(times,(t,s) => .025*rise(s,.0011)*fall(s,.017)+rise(Math.max(0,s-.003),.0059)*
    (.066*fall(s,.46)+.092*fall(s,2.6)))
  const harmonics = [.86,.8,.48,.27,.17,.102,.069,.021,.097,.065,.094,.056,.037,.047]
  for (const [i,weight] of harmonics.entries()) {
    const n = i+1, phase = random()
    const pitch = hz*n*Math.sqrt((1+.000245*n*n)/1.000245)
    const split = .19*n**.74*(.81+.34*random())
    const resonance = .041+6.41/n**1.32
    for (const side of [-1,0,1]) {
      const offset = side < 0 ? -1.18*split : side*split
      const strike = .003+.00089*random()
      const pan = side*(.14+.31*random())+.081*sin(.31*n)
      const angle = phase+side*(.053+.104*random())
      tone(times,(t,s) => {
        const gain = weight*rise(Math.max(0,s-strike),.0027)
        const mode = side ? .26*fall(s,resonance) : .84*fall(s,.71*resonance)
        const f = (pitch+offset)*(1+.00087*fall(s,.087))
        return [f,gain*mode,pan,.022*sin(.195*n+side*.18)]
      },angle)
    }
  }
  for (const [f,g,d] of [[91,.29,.023],[185,.18,.041],[309,.14,.025],[554,.073,.013],[1084,.092,.11],[2619,.037,.17]]) {
    tone(times,(t,s) => [f,g*fall(s,d),.3*sin(f*.019)])
  }
  for (const [lo,hi,gain,life] of [[48,137,.69,.022],[161,362,.58,.017],[472,871,.41,.025],
    [920,1960,.26,.022],[2070,3410,.17,.015],[3600,6190,.12,.011],[6500,13100,.096,.006]]) {
    band(lo,hi,times,(t,s) => [gain*fall(s,life),-.12,.41])
  }
  burst(times,(t,s) => .54+.42*fall(s,.003)+.34*bell(s-.03,.006))
}

function tine({hz,tone,band,level}) {
  const times = grid(68,2.1)
  level(times,(t,s) => rise(s,.00071)*(.039*fall(s,.32)+.091*fall(s,3.2)))
  // A vibrating tine passes close to the pickup at the start of the
  // strike. As the excursion shrinks the edge resolves to a sine.
  for (let n = 1; n <= 15; ++n) {
    const k = n-1
    tone(times,(t,s) => {
      const excursion = .7*fall(s,.29)+.26*fall(s,2.8)
      const weight = n === 1 ? 1 : excursion**(k*.77)*(.7+.22*sin(.22*n))/n**.61
      return [hz*n*(1+.006*fall(s,.021)),weight,.087*sin(n*.19)]
    },n*.246+.035*sin(.57*n))
  }
  for (const ratio of [6.079,11.84,16.48,19.6,22.38]) {
    tone(times,(t,s) => [hz*ratio,1.36*fall(s,1.95/ratio)/ratio,.34*sin(.13*ratio)])
  }
  band(1580,9200,times,(t,s) => [.23*fall(s,.006),.2,.72])
}

function cedar({hz,tone,band,level,burst}) {
  const times = grid(114,2.3)
  level(times,(t,s) => rise(s,.0009)*(.072*fall(s,.39)+.089*fall(s,2.12)))
  for (let n = 1; n <= 34; ++n) {
    // The plucking point leaves a comb of nulls in the string spectrum.
    const displacement = sin(.093*n)
    const guitar = 1 + .58*bell(n*hz-402,113) + 1.15*bell(n*hz-1730,392)
    tone(times,(t,s) => {
      const f = n*hz*(1+.000011*(n*n-1)+.007*fall(s,.064))
      return [f,guitar*Math.abs(displacement)*fall(s,3.7/n**1.18)/n**1.09,.18*sin(n*.151)]
    },displacement >= 0 ? 0 : .5)
  }
  for (const [f,k] of [[96,.24],[205,.17],[497,.09],[1050,.05],[1630,.04]]) {
    tone(times,(t,s) => [f,k*fall(s,.08),-.4])
  }
  band(240,820,times,(t,s) => [.123*fall(s,.023),.1,.57])
  band(2000,8750,times,(t,s) => [.282*fall(s,.009),-.25,.53])
  burst(times,(t,s) => .35+bell(s-.001,.002)+.44*bell(s-.021,.003))
}

function flute({hz,tone,band,level}) {
  const times = knots(grid(136),grid(54,2.33).map(t=>.12*t))
  level(times,(t,s) => (.094+.008*sin(4.61*s+.12)*rise(s,.6)+.006*sin(.9*s))*rise(s,.023))
  for (let n = 1; n <= 11; ++n) {
    const weight = [1,.29,.18,.055,.04,.02,.031,.017,.009,.004,.002][n-1]
    tone(times,(t,s) => {
      const pitch = hz*n*(1-.042*fall(s,.048)+.0014*sin(1.1*s)+.0039*sin(4.61*s)*rise(s,.59))
      const whistle = n === 2 ? .63*bell(s-.039,.019) : 0
      return [pitch,weight*rise(s,.024+n*.002)*(1+.17*sin(1.37*s+n*.19))+whistle,.12*sin(.23*n)]
    })
  }
  for (const [lo,hi,g] of [[348,550,.033],[700,1290,.046],[2010,3720,.045],[4380,9200,.044],[10900,15900,.02]]) {
    band(lo,hi,times,(t,s) => [g*(1+.24*sin(2.61*s)+5*fall(s,.044)),.16,.29])
  }
}

function mallet({hz,tone,band,level,random}) {
  const times = grid(69,2.45)
  level(times,(t,s) => rise(s,.0015)*(.086*fall(s,.21)+.093*fall(s,2.17)))
  for (const [ratio,gain,life] of [[1,1,5],[3.993,.62,.68],[9.941,.4,.27],[16.18,.24,.15],
    [18.301,.12,.107],[26.075,.061,.072],[33.01,.04,.052],[37.27,.02,.043]]) {
    const phase = random()
    for (const side of [-1,1]) {
      tone(times,(t,s) => [hz*ratio+side*.38,gain*fall(s,life),side*.65],phase)
    }
  }
  band(120,570,times,(t,s) => [.59*fall(s,.018),-.32,.53])
  band(2000,12600,times,(t,s) => [.79*fall(s,.006),-.21,.17])
}

function organ({hz,tone,band,level}) {
  // Doppler motion and intensity follow different rotors above and
  // below the crossover. Accelerate them at different rates.
  const times = knots(grid(236),grid(26,1.8).map(t=>t*.02))
  level(times,(t,s) => (.083+.005*sin(.28*s))*rise(s,.006))
  for (const [ratio,weight] of [[.5,.47],[1.5,.58],[1,1],[2,.68],[3,.46],[4,.26],[5,.15],[6,.12],[8,.23]]) {
    for (const n of [1,3,5]) {
      const high = hz*ratio*n >= 830
      tone(times,(t,s) => {
        const spin = high ? 4.36 : 3.24, speed = high ? .43 : .75
        const phase = .73*s + spin*(s - speed*rise(s,speed))
        const f = hz*ratio*n*(1+(high?.009:.004)*sin(phase))
        const drum = 1+(high?.25:.12)*sin(phase-.25)
        const strike = ratio === 3 ? 1+.65*fall(s,.096) : 1
        return [f,weight*drum*strike/n**2.74,(high?.53:.21)*sin(phase+.13)]
      },.25*n)
    }
  }
  band(1230,8900,times,(t,s) => [.018+.68*fall(s,.004),0,.41])
}

export const keys = [
  ['Felt piano','note',57,6.4,88822,{release:.4,space:.27,size:.36,damping:.64},felt],
  ['Hammer tines','note',60,7,67443,{release:.41,drive:.063,autopan:.17,rate:.63,chorus:.27,space:.19},tine],
  ['Cedar harp','note',55,5,98158,{release:.63,echo:.11,delay:.58,space:.24,size:.45},cedar],
  ['Breath flute','note',69,5.3,33693,{release:.49,glide:.125,space:.31,size:.56},flute],
  ['Chime bars','note',65,5.63,12986,{release:.7,chorus:.12,space:.34,size:.68,damping:.39},mallet],
  ['Pale organ','note',60,6.6,19939,{release:.34,drive:.108,space:.24,size:.36},organ],
]
