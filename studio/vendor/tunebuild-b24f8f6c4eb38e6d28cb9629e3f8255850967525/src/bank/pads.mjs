// SPDX-License-Identifier: MIT
import {bell, fall, grid, mix, rise, sin} from './recipe.mjs'

function glass({hz, tone, level, band}) {
  // The three ranks have different tunings, filter movement and stereo
  // positions. Their beat patterns don't restart at a control point.
  const times = grid(65)
  level(times,(t,s) => (.081 + .009*sin(.17*s))*rise(s,.42))
  for (const side of [-1,0,1]) {
    for (let k = 1; k <= 14; ++k) {
      const id = k + side*.35
      tone(times,(t,s) => {
        const cutoff = 5 + 3.7*sin(.093*s + .17*side)
        const color = .28 + .52*bell(k-cutoff,2.4) + .45*fall(k,3)
        const gain = color*(1+.31*sin(id*.108*s + k*.4))/k**.79
        const pitch = k*hz*(1+.0023*side+.0008*sin(.25*s+.21*id))
        return [pitch, gain, side*.63+.15*sin(.19*s+.39*k)]
      })
    }
  }
  band(3700,9700,times,(t,s) => [.012+.009*sin(.2*s),.3*sin(.07*s),.16])
}

function vowels({hz, tone, band, level}) {
  // Moving resonances shape the same harmonics into changing vowels.
  const times = grid(96)
  level(times,(t,s) => (.095+.012*sin(.11*s+.7))*rise(s,.19))
  for (const side of [-1,1]) {
    for (let n = 1; n <= 23; ++n) {
      const f = hz*n
      tone(times,(t,s) => {
        const mouth = .5 + .46*sin(.119*s + .014*side)
        const back = .5 + .47*sin(.076*s-.2)
        const formant = .92*bell(f-mix(260,810,mouth),118) +
          .48*bell(f-mix(970,2130,back),144) + .22*bell(f-2760,174)
        const breath = .78 + .22*sin(.27*s + n*.16+side*.33)
        const pitch = f*(1+.0028*side+.0019*sin(1.37*s+.24*side)-.021*fall(s,.12))
        return [pitch,breath*(formant+.18/n),side*.52,.02*sin(.31*s+.07*n)]
      })
    }
  }
  band(760,1880,times,(t,s) => [.024+.05*fall(s,.1),-.35,.4])
  band(3400,8000,times,(t,s) => [.026+.01*sin(.31*s),.1,.2])
}

function rosin({hz, tone, band, level, random}) {
  const times = grid(114)
  level(times,(t,s) => (.089+.013*sin(.22*s))*rise(s,.25))
  for (const side of [-1,1]) {
    for (let n = 1; n <= 24; ++n) {
      const id = random(), body = 1 + .6*bell(n*hz-570,170) + 2.5*bell(n*hz-2780,510)
      tone(times,(t,s) => {
        const vibrato = .0034*sin((4.25+.17*side)*s+.22*side)
        const bow = .63 + .28*sin(.23*s+side*.19) + .08*sin(3.7*s+id)
        const bridge = Math.abs(sin(.049*n + .04))
        const weight = body*bridge*(n>5 ? bow : 1)*(.8+.18*sin(.59*s+id))
        return [hz*n*(1+.002*side+vibrato),weight/n**.94,side*.65]
      })
    }
  }
  for (const [lo,hi] of [[970,1700],[2300,4300],[6200,12900]]) {
    band(lo,hi,times,(t,s) => [.009+.032*fall(s,.21)+.005*sin(2.28*s),0,.15])
  }
}

function ice({hz, tone, band, level, random}) {
  const times = grid(99)
  level(times,(t,s) => (.093+.013*sin(.158*s))*rise(s,.15))
  for (const ratio of [1,2,3.005,4,4.97,6.01,8.03,9.03,10.08,12.12,15.06,16.22,18.02,20.14]) {
    const rate = .03+random()*.15, bias = random()
    for (const side of [-1,1]) {
      tone(times,(t,s) => {
        const flash = (.5+.5*sin(rate*s+bias+.06*side))**6
        const detune = (.23+.18*sin(.13*s+bias)) * Math.sqrt(ratio)
        const floor = ratio < 4 ? .45/ratio : .015
        return [hz*ratio+side*detune,floor+flash/ratio**.48,side*.54+.38*sin(.1*s+bias)]
      })
    }
  }
  band(7400,16200,times,(t,s) => [.01+.009*sin(.38*s),0,0])
}

function brass({hz, tone, band, level}) {
  const times = grid(84,1.25)
  level(times,(t,s) => (.073+.014*sin(.285*s))*rise(s,.092))
  for (const side of [-1,0,1]) {
    for (let n = 1; n <= 16; ++n) {
      tone(times,(t,s) => {
        const opening = rise(s,.45+.12*side)*(.73+.26*sin(.25*s+.11*side))
        const pitch = hz*n*(1+.0031*side-.04*fall(s,.075+.03*side)+.0011*sin(2.6*s+.07*n))
        const center = 2+6*opening
        const gain = (1+2.1*bell(n-center,1.6))*fall(n,3+6*opening)*n**(-1.2+.85*opening)
        return [pitch,gain,side*.52]
      })
    }
  }
  band(450,1450,times,(t,s) => [.038+.25*fall(s,.05),0,.29])
  band(1700,5200,times,(t,s) => [.044+.019*sin(.25*s),.26,.22])
}

function orbit({hz, tone, level}) {
  const times = grid(82)
  level(times,(t,s) => (.103+.013*sin(.145*s))*rise(s,.41))
  for (let n = 0; n < 6; ++n) {
    for (const ratio of [1,1.5,2.01]) for (const sign of [-1,1]) {
      tone(times,(t,s) => {
        const center = 1.85+1.31*sin(.064*s+.1*sign)
        const lift = bell(n-center,1.04)
        const pitch = hz*2**(n-1) * ratio * (1+.0017*sign+.001*sin(.16*s+n*.27))
        return [pitch,(.016+lift/ratio)*(.7+.23*sin(.26*s+.2*n)),.84*sin(.051*s+.22*n+sign*.1)]
      })
    }
  }
}

export const pads = [
  ['Cloud glass','note',57,15,45213,{release:.79,chorus:.23,width:.57,space:.34,size:.77,damping:.41},glass],
  ['Vowel tide','note',50,14,89255,{release:.73,chorus:.29,space:.38,size:.64,damping:.38},vowels],
  ['Rosin swell','note',55,9,77541,{release:.7,neural:.047,chorus:.26,space:.29,size:.6},rosin],
  ['Ice flowers','note',60,18,59571,{release:.83,echo:.25,delay:.77,feedback:.58,space:.51,size:.81,damping:.28},ice],
  ['Slow brass','note',50,8.5,15359,{release:.63,cutoff:.85,drive:.11,chorus:.13,space:.22,size:.52},brass],
  ['Orbitals','note',48,22,6553,{release:.85,autopan:.17,rate:.21,chorus:.25,space:.54,size:.86},orbit],
]
