// SPDX-License-Identifier: MIT
import {anchors, bell, clamp, contact, fall, grid, knots, rise, sin} from './recipe.mjs'

function plasma({tone,band,level}) {
  const times = grid(141,1.93)
  level(times,(t,s) => rise(s,.00063)*(.173*fall(s,.115)+.081*fall(s,.44)))
  for (const ratio of [1,1.002,2,3.01,4.33,6.17,7.78,9.15,12.63]) {
    tone(times,(t,s) => {
      const f = 61+1477*fall(s,.046)+107*fall(s,.21)
      const flare = 1+.027*sin(37*s)*rise(s,.11)
      return [ratio*f*flare,1/ratio**.89,.59*sin(.25*ratio+3.1*s)]
    })
  }
  band(96,740,times,(t,s) => [.42*rise(s,.14),-.32,.64])
  band(1720,13410,times,(t,s) => [.46*fall(s,.021),.17,.24])
}

function reverse({hz,duration,level,band,tone,random}) {
  const times = knots(grid(240),grid(96,2).map(t=>1-t*.27))
  const crest = .972*duration
  level(times,(t,s) => (.01+.097*t**2+.08*bell(s-crest,.18))*clamp((duration-s)/.091))
  for (let n = 0; n < 36; ++n) {
    const ratio = [1,1.5,2,3,4][n%5]*2**(Math.floor(n/5)-2)
    const bias = random(), direction = n%2 ? -1 : 1
    tone(times,(t,s) => {
      const spread = .44*(1-t)*direction*(.3+bias)
      const f = hz*ratio*(1+spread+.003*sin(s*.53+bias))
      const focus = .36+.64*bell(s-crest,1+2*bias)
      const gain = focus*(.53+.45*sin(.31*s+bias))*ratio**-.41
      return [f,gain,.88*direction*sin(.28*t+.041*n)]
    })
  }
  for (const [lo,hi] of [[113,386],[400,1210],[1540,3710],[4200,8230],[9170,16000]]) {
    band(lo,hi,times,(t,s) => [.069+.56*bell(s-crest,.6)+1.12*bell(s-crest,.08),.57*sin(.33*t+.13),.18])
  }
}

function airlock({tone,level,band,burst,duration}) {
  const locks = [.028,.082,.197,1.695,1.729,1.814,1.831,1.907,2.234]
  const times = knots(grid(211),anchors(duration,locks,[-.001,0,.002,.007,.016,.03,.09,.17]))
  const slam = (s,d) => locks.reduce((a,x)=>a+contact(s,x,.002,d),0)
  const steam = s => contact(s,.189,.078,.47)+.81*contact(s,1.83,.028,.31)
  const motor = s => contact(s,.42,.22,.87)*clamp((1.71-s)/.14)
  level(times,(t,s) => .092*slam(s,.038)+.089*steam(s)+.079*motor(s))
  for (const [f,g] of [[37,1],[71,.86],[161,.74],[486,.21],[721,.32],[928,.24],[3102,.12]]) {
    tone(times,(t,s) => [f,g*slam(s,.077),.23*sin(s*.31)])
  }
  for (const ratio of [1,2,2.971,6.24,8.05,11.39,12.07,14,19.19]) {
    tone(times,(t,s) => {
      const turn = 58+130*clamp((s-.42)/.31)*clamp((1.702-s)/.36)
      return [ratio*turn,.86*motor(s)/ratio**.68,.64*sin(.35*s+.027)]
    })
  }
  for (const [lo,hi] of [[29,89],[101,214],[241,439],[570,1570],[1680,3240],[3420,7360],[7920,15900]]) {
    band(lo,hi,times,(t,s) => {
      const energy = steam(s)*(lo>1400 ? .94 : .29)+slam(s,.016)*.68+motor(s)*(lo<270?.96:.11)
      return [energy,.48*sin(.24*s-.066),lo < 500 ? .69 : .18]
    })
  }
  burst(times,(t,s) => .87+.42*slam(s,.0028))
}

function lift({tone,level,band}) {
  const times = grid(267)
  level(times,(t,s) => (.023+.089*t**1.29)*clamp((1-t)*23))
  // Several staggered octave stacks rise through the same loudness
  // window. Each one fades before it reaches the treble limit.
  for (let n = -6; n <= 7; ++n) {
    for (const side of [-1,0,1]) {
      tone(times,(t,s) => {
        const octaves = n + 5.2*t + .0045*side
        const window = clamp((octaves+1.5)*1.82)*clamp((7.2-octaves)*1.74)
        const loudness = bell(octaves-2.6-t,1.73)*window
        const sweep = .72+.27*sin(.26*s+.25*side)
        const spin = .71*sin(.13*s+.27*t*t+.14*n+.19*side)
        return [Math.min(15400,Math.max(20,80*2**octaves)),loudness*sweep,spin]
      })
    }
  }
  band(5300,14100,times,(t,s) => [.061+.49*t**3,.48*sin(.421*s),.13])
}

function impact({tone,band,level,burst,duration,random}) {
  const times = knots(grid(183,1.67),anchors(duration,[.003,.122,.284,.357],[0,.002,.009,.025,.11]))
  const shock = (s,d) => .57*contact(s,.003,.002,d)+contact(s,.122,.006,1.5*d)+
    .41*contact(s,.284,.003,d)+.18*contact(s,.357,.002,d)
  level(times,(t,s) => .059*shock(s,.074)+.079*shock(s,.36)+.064*contact(s,.119,.157,2.6))
  for (const f of [31,48,72,133,175,238,312,471,623,982,1705,2837,4516]) {
    const weight = (36/f)**.47
    for (const side of [-1,1]) {
      const decay = .76+random()*1.4
      tone(times,(t,s) => {
        const bend = 1+.016*side+shock(s,.038)*.65+.34*fall(s,1.16)
        const gain = weight*(.78+.22*sin(s*.41+side*.21))*fall(s,decay)
        return [f*bend,gain,side*(f>108?.63:.13)]
      })
    }
  }
  for (const [lo,hi] of [[19,64],[64,108],[118,205],[211,360],[447,1380],[1390,3720],[4360,12610]]) {
    band(lo,hi,times,(t,s) => [(.24+shock(s,.061))*fall(s,lo>430?.67:2.04),.26*sin(.68*s+lo*.09),lo<100?.83:.17])
  }
  burst(times,(t,s) => .83+.37*shock(s,.007))
}

function radio({duration,tone,band,level,random}) {
  const times = grid(218)
  const pulses = []
  for (let i = .029; i < duration; i += .08+random()**1.99*.56) {
    pulses.push({at:i, span:.012+.091*random(), pitch:160+2300*random()**2, pan:1.7*random()-.85})
  }
  const field = knots(times,pulses.flatMap(e => anchors(duration,[e.at],[-.001,0,.002,.007,e.span,e.span+.002,e.span+.02])))
  const impulse = (s,e) => clamp((s-e.at)/.0018)*clamp((e.at+e.span+.002-s)/.002)
  const open = s => pulses.reduce((sum,x)=>sum+impulse(s,x),0)
  level(field,(t,s) => .023+.073*open(s)+.024*bell(t-.33,.089))
  for (let k = 1; k <= 9; ++k) {
    tone(field,(t,s) => {
      const e = pulses.findLast(e=>s>=e.at-.005) || pulses[0]
      const bend = 1+.026*sin(33*s)
      return [k*e.pitch*bend,impulse(s,e)/k**.97,e.pan]
    })
  }
  tone(times,(t,s) => [961+317*sin(.37*s)+61*sin(3.6*s),.064,.29*sin(.67*s)])
  for (const [lo,hi] of [[183,479],[607,1260],[1360,3300],[3570,6390],[7710,15510]]) {
    band(lo,hi,times,(t,s) => [.17+.11*sin(s*1.97+lo*.013),.46*sin(s*.41+hi*.051),.22])
  }
}

export const effects = [
  ['Plasma drop','hit',60,1.3,17331,{drive:.081,delay:.43,echo:.35,feedback:.55,space:.21},plasma],
  ['Reverse flare','hit',52,5.8,12373,{width:.58,chorus:.23,space:.23,damping:.39},reverse],
  ['Airlock','hit',60,3.8,18672,{space:.28,size:.45,damping:.58},airlock],
  ['Orbit lift','hit',60,9.1,64245,{chorus:.22,delay:.61,echo:.19,space:.37,size:.73},lift],
  ['Impact well','hit',60,9.6,85025,{space:.45,size:.83,damping:.59},impact],
  ['Radio sparks','texture',60,6.8,52133,{cutoff:.86,release:.66,delay:.5,echo:.34,feedback:.55,space:.19},radio],
]
