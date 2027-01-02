// SPDX-License-Identifier: MIT
import {bell, fall, grid, knots, rise, sin} from './recipe.mjs'

function sub({hz, series, band, level}) {
  const times = grid(74,2.14)
  level(times,(t,s) => rise(s,.0025)*(.089+.043*fall(s,.15)))
  const pitch = (t,s) => hz*(1+1.87*fall(s,.009)+.115*fall(s,.063))
  series(times,12,pitch,(n,t,s) => {
    const edge = n%2 ? 1 : .66
    const weight = n === 1 ? 1 : (.27+.84*fall(s,.28))*edge/n**1.32
    return [weight,n > 3 ? .2*sin(n*.3) : 0]
  },()=>-.25)
  band(780,2200,times,(t,s) => [.061*fall(s,.025),.11,.8])
}

// Keep the fundamental in the center. Two detuned stacks and a moving
// notch give the higher harmonics their own beat and stereo image.
function granite({hz,tone,level}) {
  const times = grid(112)
  level(times,(t,s) => rise(s,.007)*(.077+.007*sin(.51*s)))
  tone(times,() => [hz,.96],.25)
  for (let n = 2; n <= 24; ++n) {
    for (const side of [-1,1]) {
      tone(times,(t,s) => {
        const pitch = hz*n*(1 + side*(.0058+.0012*sin(.48*s)))
        const node = 6.5 + 4.7*sin(.387*s+side*.092)
        const edge = 1-.93*bell(n-node,2.11)
        return [pitch,edge*(1+.31*sin(.71*s+.044*n))/n**.89,side*.48]
      },side*.094-.25)
    }
  }
}

function diode({hz,series,level}) {
  const times = grid(102,2.13)
  level(times,(t,s) => rise(s,.0017)*(.062+.03*fall(s,.25)))
  series(times,44,()=>hz,(n,t,s) => {
    const center = 2.3 + 34*fall(s,.093) + 2.5*fall(s,.63) + .7*sin(.84*s)
    const r = n/center
    const pole = 1 / Math.hypot(1-r*r,.19*r)
    const gain = n === 1 ? 1 : pole/n**.84
    return [gain,.17*sin(n*.136)]
  },()=>.25)
}

function pulse({hz,tone,level}) {
  const times = grid(186)
  level(times,(t,s) => rise(s,.005)*(.091+.009*sin(.215*s)))
  // The derivative of duty cycle is a frequency shift. Integrating it
  // in the second stack moves one edge of a rectangular wave.
  for (let n = 1; n <= 24; ++n) {
    tone(times,() => [hz*n,1/n,-.15],-.25)
    tone(times,(t,s) => {
      const slope = 2*Math.PI*(.165*.52*sin(.52*s+.25)+.054*1.27*sin(1.27*s+.25))
      return [(hz+slope)*n,1/n,.15]
    },.25+n*.31)
  }
}

function sync({hz,series,level}) {
  const times = knots(grid(138),grid(54,1.47).map(t=>t*.12))
  level(times,(t,s) => rise(s,.006)*(.068+.018*fall(s,.35)))
  // A narrow band of reinforcement follows the swept slave oscillator,
  // leaving all sounding frequencies locked to the player's key.
  series(times,38,()=>hz,(n,t,s) => {
    const sync = 2.7 + 10.2*fall(s,.225) + 1.28*sin(.65*s)
    const peaks = bell(n-sync,.88)+.64*bell(n-2*sync,1.26)+.23*bell(n-3*sync,1.6)
    return [.51/n+.76*peaks/n**.23,.21*sin(.077*n)]
  },n=>.11*n+.25)
}

function ribbon({hz,tone,level,band}) {
  const times = grid(135,1.45)
  level(times,(t,s) => rise(s,.011)*(.089+.026*fall(s,.14)))
  for (let n = 1; n <= 20; ++n) {
    for (const side of [-1,1]) {
      const edge = side < 0 || n%2 ? 1 : .071
      tone(times,(t,s) => {
        const pitch = hz*n*(1+.0034*side-.015*fall(s,.065))
        const vibrato = .0012*sin(5.13*s+.1*side)*rise(s,.4)
        const weight = (1+1.1*bell(n-4.5,1.12)*fall(s,.14))*edge/n**1.11
        return [pitch*(1+vibrato),weight,side*.38]
      },-.25)
    }
  }
  band(2500,11100,times,(t,s) => [.014+.053*fall(s,.033),-.05,.2])
}

export const leads = [
  ['Low current','note',33,4.8,53902,{drive:.17,glide:.23,release:.32},sub],
  ['Granite bass','note',36,7,34073,{drive:.19,cutoff:.64,resonance:.52,sweep:.51,rate:.42,release:.41},granite],
  ['Diode bass','note',40,3.1,11604,{drive:.19,glide:.16,cutoff:.77,release:.28,echo:.095,delay:.42},diode],
  ['Narrow pulse','note',57,7.8,39371,{cutoff:.84,resonance:.36,chorus:.22,glide:.16,echo:.14,release:.4},pulse],
  ['Violet sync','note',60,5.2,70397,{drive:.12,chorus:.21,echo:.22,delay:.56,space:.15,glide:.21},sync],
  ['Ribbon lead','note',64,6,33318,{cutoff:.81,glide:.295,vibrato:.18,rate:.77,delay:.62,echo:.29,space:.26},ribbon],
]
