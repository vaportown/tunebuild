// SPDX-License-Identifier: MIT
import {anchors, bell, contact, fall, grid, knots, rise, sin} from './recipe.mjs'

function kick({level,tone,band,burst}) {
  const times = grid(139,2.31)
  level(times,(t,s) => rise(s,.00035)*(.066*fall(s,.023)+.187*fall(s,.28)+.033*fall(s,.53)))
  const sweep = s => 50+189*fall(s,.0058)+54*fall(s,.026)+6*fall(s,.162)
  for (const [n,gain,life] of [[1,1,2],[2,.25,.147],[3,.19,.092],[4,.09,.06],[5,.051,.04]]) {
    tone(times,(t,s) => [n*sweep(s),gain*fall(s,life)],-.25)
  }
  for (const [f,gain,life] of [[153,.24,.027],[233,.14,.043],[430,.13,.022],[716,.11,.009],[2100,.22,.003]]) {
    tone(times,(t,s) => [f*(1+.19*fall(s,.011)),gain*fall(s,life),.07*sin(f*.1)])
  }
  band(180,850,times,(t,s) => [.24*fall(s,.027),0,.84])
  band(1180,4400,times,(t,s) => [.54*fall(s,.004),-.04,.9])
  band(4600,12700,times,(t,s) => [.26*fall(s,.0023),.01,.75])
  burst(times,(t,s) => .71+.46*fall(s,.0018))
}

function snare({level,band,burst,tone}) {
  const times = grid(131,2.27)
  level(times,(t,s) => rise(s,.0005)*(.05*fall(s,.025)+.13*fall(s,.122)+.033*fall(s,.169)))
  const shell = [[188,1,.138],[221,.66,.072],[336,.71,.051],[466,.34,.038],[599,.36,.044],
    [757,.28,.061],[997,.23,.027],[1327,.21,.021],[1916,.13,.029],[3163,.09,.018]]
  for (const [f,g,d] of shell) {
    tone(times,(t,s) => [f*(1+.123*fall(s,.013)),g*fall(s,d),.15*sin(.23*f)])
  }
  // The wires take a couple of milliseconds to move. Each rattles at
  // a different rate before the drum head settles.
  for (const [a,b,g] of [[188,420,.34],[430,1140,.29],[1290,1860,.49],[2100,3750,.59],
    [3980,6200,.47],[6710,9550,.45],[9920,16120,.32]]) {
    band(a,b,times,(t,s) => {
      const wire = rise(s,.0028)*fall(s,.224)*(.78+.18*sin(s*a*.038))
      const stick = .53*fall(s,.003)
      return [g*(wire+stick),.23*sin(.027*a),.55]
    })
  }
  burst(knots(times,grid(193).map(t=>.36*t)),(t,s) => .89+.23*sin(147*s+sin(91*s))*fall(s,.12))
}

function clap({level,band,burst,duration}) {
  const events = [[.001,.61,-.55],[.009,.34,.45],[.016,.78,.53],[.024,.44,-.14],
    [.03,.89,-.37],[.041,.41,.27],[.048,.92,.19]]
  const times = knots(anchors(duration,events.map(e=>e[0]),[-.0005,0,.0006,.002,.005,.009,.019,.04]),grid(78,1.94))
  function strikes(s,d) {
    let sum = 0, pan = 0
    for (const [at,g,side] of events) {
      const a = g*contact(s,at,.0006,d)
      sum += a
      pan += a*side
    }
    return [sum,pan/(sum+.003)]
  }
  level(times,(t,s) => .129*strikes(s,.0067)[0]+.084*contact(s,.045,.004,.104))
  for (const [lo,hi,g] of [[230,520,.41],[624,1130,.89],[990,1510,.58],[1640,3060,.67],
    [3070,4270,.38],[4830,8070,.41],[8800,14420,.23]]) {
    band(lo,hi,times,(t,s) => {
      const [hit,pan] = strikes(s,.015-.005*lo/8800)
      const room = .44*contact(s,.045,.004,.16)
      return [g*(room+hit),pan,.47]
    })
  }
  burst(times,(t,s) => .89+.12*strikes(s,.002)[0])
}

function hat({level,band,tone,random}) {
  const times = grid(62,2.12)
  level(times,(t,s) => rise(s,.00032)*(.088*fall(s,.006)+.101*fall(s,.044)+.024*fall(s,.071)))
  // Six pulse oscillators excite two slightly mismatched plates.
  for (const f of [352,443,526,637,813,944]) {
    for (const harmonic of [5,7,9,11,13,15]) {
      const k = harmonic*(1+.023*(random()-.5)), side = .6*random()-.3
      const g = .05+.28*random()
      tone(times,(t,s) => [f*k,g*fall(s,.065+.031*sin(k*.3)),side])
    }
  }
  for (const [lo,hi,g] of [[841,1760,.09],[2470,3890,.24],[4200,5900,.47],[6280,8490,.74],
    [8560,11100,.86],[11160,13900,.81],[14300,18500,.39]]) {
    band(lo,hi,times,(t,s) => [g*(.51+.49*fall(s,1340/hi)),.28*sin(lo*.061),.38])
  }
}

function ride({level,band,tone,random}) {
  const times = grid(116,2.23)
  level(times,(t,s) => rise(s,.00048)*(.058*fall(s,.025)+.074*fall(s,.6)+.056*fall(s,1.84)))
  for (let n = 0; n < 24; ++n) {
    const f = 391+(n+.76*random())**1.6*66
    const lifetime = .75+random()*1.24
    const weight = .046+.32*random()+.19*bell(f-1970,611)
    for (const side of [-1,1]) {
      const split = .24+random()*3.1
      tone(times,(t,s) => {
        const ripple = .92+.08*sin((1+.23*n)*s)
        const bloom = .041+.009*sin(n*.143)
        const energy = (.4+.6*rise(s,bloom))*fall(s,lifetime)*ripple
        return [f+side*split+.009*f*fall(s,.039),weight*energy,.49*side]
      })
    }
  }
  for (const [lo,hi,g] of [[172,504,.48],[550,1310,.43],[1510,2710,.63],[2830,4680,.86],
    [4870,6770,.74],[7170,9540,.71],[9930,13000,.59],[13400,18100,.37]]) {
    band(lo,hi,times,(t,s) => [g*(.71+.68*fall(s,.063))*fall(s,1.67),.34*sin(lo*.01),.29])
  }
}

function hand({level,tone,band,burst,random}) {
  const times = grid(94,2.16)
  level(times,(t,s) => rise(s,.0016)*(.061*fall(s,.034)+.108*fall(s,.18)+.063*fall(s,.43)))
  // The modes of a circular skin. The lowest modes bend under pressure
  // from the hand. The shorter finger contacts emphasize the rim.
  for (const r of [1,1.594,2.136,2.296,2.65,2.918,3.15,3.5,3.604,3.65,3.903,4.06,4.23,4.6,5.08,6.717,8.331,11.98]) {
    const tilt = 1+.013*(random()-.5), side = .47*random()-.235
    tone(times,(t,s) => {
      const pitch = 121*r*tilt*(1+.16*fall(s,.019)-.031*bell(s-.083,.037))
      return [pitch,(.76+.24*sin(.17*r))*fall(s,.76/r**1.35)/r**.66,side]
    })
  }
  for (const [lo,hi] of [[130,540],[840,2110],[2730,6540],[6900,12400]]) {
    band(lo,hi,times,(t,s) => [.5*fall(s,.017),.14,.62])
  }
  burst(times,(t,s) => .72+.37*bell(s-.008,.0017)+.42*bell(s-.015,.0012)+.6*bell(s-.024,.0021))
}

export const drums = [
  ['Deep kick','hit',36,1.76,53923,{drive:.084},kick],
  ['Maple snare','hit',38,1.07,51369,{drive:.062,space:.091,size:.19},snare],
  ['Clap stack','hit',39,.72,12536,{space:.11,size:.24},clap],
  ['Foil hat','hit',42,.36,57435,{space:.075,size:.19},hat],
  ['Dark ride','hit',51,6.8,24695,{space:.14,size:.34},ride],
  ['Frame drum','hit',45,1.86,84215,{space:.2,size:.41},hand],
]
