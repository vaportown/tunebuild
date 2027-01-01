// SPDX-License-Identifier: MIT
import {bell, contact, fall, grid, knots, mix, rise, sin} from './recipe.mjs'

// Saws start at different points on the ramp. Keep the center in tune
// and let only the six outer oscillators spread as the filter opens.
function fan({hz,series,level,random}) {
  const times = grid(82,1.25)
  level(times,(t,s) => (.061+.013*fall(s,.31))*rise(s,.011))
  for (const spread of [-1,-.56,-.24,0,.28,.59,.97]) {
    const phase = random(), color = random(), rate = .12+.07*random()
    const pitch = (t,s) => hz*2**(spread*(.008+.006*rise(s,.42)+.001*sin(s*rate+phase)))
    series(times,25,pitch,(n,t,s) => {
      const sweep = .5+.5*sin(.17*s-.19+.04*spread)
      const corner = 6+16*sweep+7*fall(s,.14)
      const tilt = .75+.17*sin(rate*s+color)+.08*(1-Math.abs(spread))
      const edge = 1+.82*bell(n-corner,3)
      return [tilt*edge/(n**.92*(1+(n/corner)**6)),.76*spread]
    },n => n*phase-.25)
  }
}

// A wet accordion register. Thin reeds respond to the bellows sooner
// than the low reeds. Air leaks through the box as pressure changes.
function bellows({hz,series,level,band,random}) {
  const times = grid(105,1.32)
  const push = s => .76+.15*sin(.58*s+.37)+.09*sin(.91*s)
  level(times,(t,s) => .095*rise(s,.032)*push(s))
  for (const [cents,pan,ratio] of [[-8.2,-.54,1],[0,-.04,1],[11.6,.61,1],[3.2,.32,2]]) {
    const phase = random()
    series(times,27,(t,s) => hz*ratio*2**((cents-9*fall(s,.064)+1.8*push(s))/1200),
      (n,t,s) => {
        const f = hz*ratio*n
        const body = .66+1.65*bell(f-730,251)+.74*bell(f-2340,590)
        const duty = .12+.06*push(s)
        const slot = .11+Math.abs(sin(n*duty))
        const gain = body*slot*rise(s+.001,.041/(1+.15*n))*push(s)**(.14*n)
        return [gain/(ratio**1.5*n**1.02),pan]
      },n => phase*n-.06*n*n)
  }
  band(550,1240,times,(t,s) => [.006+.026*fall(s,.16),.13,.29])
  band(2450,7200,times,(t,s) => [.009+.013*(1-push(s)),-.27,.18])
}

// A bank of octave courses struck a few milliseconds apart. The same
// key excites all twelve strings. Tension falls after the pick releases.
function courses({hz,duration,series,level,band,random}) {
  const onset = Array.from({length:12},(_,j) => .0061*j+.0018*random())
  const ticks = onset.flatMap(s=>[s/duration,(s+.0016)/duration,(s+.013)/duration])
  const pick = s => onset.reduce((a,t)=>a+contact(s,t,.0016,.009),0)
  const times = knots(grid(98,1.84),ticks)
  level(times,(t,s) => (.108*rise(s,.012)+.026*pick(s))*fall(s,1.73)*(1-t*t))
  for (const [j,at] of onset.entries()) {
    const pitch = hz*(j%2 ? 2 : 1)*2**((random()-.5)*.011)
    const pan = (j%2 ? .22 : -.22)+.82*(j/11-.5)
    const pluck = .081+.136*random()
    const gridAt = knots(grid(64,1.6),[at/duration,(at+.0016)/duration,(at+.013)/duration])
    const released = s => Math.max(0,s-at)
    series(gridAt,14,(t,s) => pitch*(1+.011*fall(released(s),.046)), (n,t,s) => {
      const age = released(s)
      const node = .07+Math.abs(sin(.5*n*pluck))
      const body = .62+bell(pitch*n-380,111)+.51*bell(pitch*n-1020,250)
      const a = rise(age,.00086)*fall(age,4.2/(1+n**1.59*.29))*node*body
      return [a*(j%2 ? .62 : 1)/n**1.24,pan]
    }, n => n*.023+j*.19)
  }
  band(2300,7500,times,(t,s) => [.047*pick(s)+.019*fall(s,.092),.3,.15])
}

// Five tape transports. Low-rate wow differs between the loops. A short
// oxide dropout takes off the top before the vowel comes back into focus.
function tape({hz,series,level,band,random}) {
  const times = knots(grid(86),[.37,.387,.391,.399,.42,.45])
  const dropout = t => bell(t-.392,.012)
  const open = s => .5+.5*sin(.092*s-.19)
  level(times,(t,s) => .079*(1-.44*dropout(t))*rise(s,.3)*(.89+.11*sin(.32*s)))
  for (let i = -2; i <= 2; ++i) {
    const phase = random(), drift = random(), rate = 4.7+.63*random()
    const pitch = (t,s) => hz*(1+.0021*i+.0023*sin(s*.41+phase)+
      .0019*sin(rate*s+drift)*rise(s,.83)-.022*fall(s,.053)-.009*dropout(t))
    series(times,26,pitch,(n,t,s) => {
      const f = hz*n
      const mouth = open(s+.12*i)
      const vowel = bell(f-mix(361,714,mouth),90)+.57*bell(f-mix(886,1282,mouth),138)
        +.23*bell(f-2650,224)
      const breath = .68+.14*sin(.25*s+phase)+.18*sin(.13*s+drift)
      return [breath*(.47+vowel*4.7)*fall(n,21-15*dropout(t))/n**1.12,.32*i]
    },n => phase*n-.04*n-.25,grid(388))
  }
  band(670,1360,times,(t,s) => [.016+.07*fall(s,.18),-.2,.29])
  band(3650,11800,times,t => [.016+.021*dropout(t),.12,.14])
}

// Separate ranks feed different sides of the room. The first breath
// and pitch sag are shared, then each pipe drifts with its own pressure.
function pipes({hz,series,level,band,random}) {
  const times = grid(108,1.4)
  level(times,(t,s) => .096*rise(s,.051)*(.93+.07*sin(.36*s+.19)))
  for (const [ratio,pan,weight,rolloff] of [[.5,-.16,.53,1.58],[1,-.57,1,1.31],
    [1,.51,.79,1.02],[2,.22,.45,1.15],[4,-.26,.22,.97],[3,-.19,.29,1.39]]) {
    const rate = .15+.13*random(), phase = random()
    const air = s => rise(s+.006,.09/ratio)
    const pitch = (t,s) => hz*ratio*(1+.0016*pan+.00063*sin(s*rate+phase)-.017*(1-air(s)))
    series(times,19,pitch,(n,t,s) => {
      const stopped = ratio === .5 && !(n%2)
      const swell = .85+.13*sin(.11*s+phase)+.02*sin(2.41*s+phase)
      const gain = weight*air(s)*swell*(stopped ? .07 : 1)*fall(n*ratio,13)
      return [gain/n**rolloff,pan+.08*sin(n*.21)]
    },n => phase*n+.05*sin(.17*n))
  }
  band(700,1950,times,(t,s) => [.021+.45*fall(s,.038),-.31,.12])
  band(3100,7500,times,(t,s) => [.012+.14*fall(s,.051),.33,.22])
}

// On a bowed string the node under the bow suppresses a moving set
// of harmonics. The players change direction at staggered times.
function divisi({hz,series,level,band,random}) {
  const times = grid(104,1.05)
  level(times,(t,s) => .081*rise(s,.24)*(.87+.13*sin(.181*s+.01)))
  for (let i = -3; i <= 3; ++i) {
    const pan = .23*i, phase = random(), rate = 4.63+.92*random(), rate2 = .17+.16*random()
    const detune = (i+(random()-.5)*.61)*.0018
    const vibrato = s => sin(rate*s+phase+.09*sin(.54*s+pan))
    const pitch = (t,s) => hz*(1+detune+.0044*rise(s,.44)*vibrato(s)-.018*fall(s,.073))
    series(times,19,pitch,(n,t,s) => {
      const stroke = sin(rate2*s+phase)
      const force = .58+.42*Math.sqrt(Math.abs(stroke))
      const position = .102+.02*stroke+.04*sin(.078*s+pan)
      const bridge = .65+1.24*bell(n*hz-513,170)+2.51*bell(n*hz-2940,555)
      const bowed = force*bridge*(.16+Math.abs(sin(.5*n*position)))
      return [bowed/n**1.04,pan,.024*sin(.21*s+.04*n+phase)]
    },n => phase*n-.25,grid(381))
  }
  for (const [lo,hi,side] of [[860,1880,.43],[2300,4600,-.51],[5500,10900,.11]]) {
    band(lo,hi,times,(t,s) => [.018+.072*fall(s,.22)+.006*sin(.79*s+side),side,.21])
  }
}

export const ensembles = [
  ['Saw fan','note',55,7.6,18463,{release:.51,cutoff:.87,drive:.16,space:.21,size:.54},fan],
  ['Bellows','note',57,6.2,20972,{release:.45,space:.18,size:.37},bellows],
  ['Twelve strings','hit',52,4.51,18593,{space:.21,size:.41,damping:.39},courses],
  ['Tape choir','note',55,11.7,51781,{release:.77,cutoff:.81,drive:.08,space:.36,size:.73},tape],
  ['Crown pipes','note',60,14.4,13355,{release:.62,space:.56,size:.92,damping:.41},pipes],
  ['Divisi','note',60,10.8,65798,{release:.68,space:.28,size:.66,damping:.48},divisi],
]
