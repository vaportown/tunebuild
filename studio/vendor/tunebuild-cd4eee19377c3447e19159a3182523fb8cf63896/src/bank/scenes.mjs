// SPDX-License-Identifier: MIT
import {anchors, bell, clamp, contact, fall, grid, knots, rise, sin} from './recipe.mjs'

function headland({random, band, level}) {
  const times = grid(316)
  const breakers = [[.32,.8,-.42],[4.7,1,.6],[8,.53,.05],[10.24,.86,-.61],[16,1,.36],
    [19,.49,.73],[23.8,.96,-.34],[27.13,.58,.15]]
  function foam(s,lag,spread) {
    let x = 0
    for (const [at,gain] of breakers) {
      x += gain*contact(s,at+lag,spread*.45,spread*1.15)
    }
    return x
  }
  level(times,(t,s) => .036+.008*sin(.117*s)+.068*foam(s,0,1.78))
  const edges = [31,71,138,214,350,502,764,1090,1680,2470,3260,5250,7810,11870,17700]
  for (let i = 0; i < edges.length-1; ++i) {
    const bias = random(), lo = edges[i], low = i<4
    band(lo,edges[i+1],times,(t,s) => {
      const swell = .76*bell(i-2.5,1.76)*(.79+foam(s,-1.1,1.86))
      const spray = .26*foam(s,.65-.053*i,.75+.17*(13-i))
      const surf = .32*bell(i-7,3.8)*foam(s,-.18,1.34)
      let pan = .2*sin(.31*s+bias)
      for (const [at,g,side] of breakers) pan += .49*side*g*bell(s-at-.35,1.75)
      return [(swell+spray+surf+.08)*(.85+.15*sin((.28+.071*i)*s+bias)),pan,low?.57:.12]
    })
  }
}

function embers({duration, random, tone, level, band, burst}) {
  const sparks = Array.from({length:99},()=>({
    at:duration*random(),gain:.12+.81*random()**2,sign:1.8*random()-.9,size:.002+.015*random(),
  }))
  const starts = sparks.map(e=>e.at)
  const times = knots(grid(224),anchors(duration,starts,[0,.001,.004,.013,.029,.066]))
  const snaps = (s) => {
    let total = 0, left = 0
    for (const e of sparks) {
      if (s < e.at || s-e.at > .13) continue
      const energy = e.gain*contact(s,e.at,.001,e.size)
      total += energy
      left += energy*e.sign
    }
    return [total,left/(total+.015)]
  }
  level(times,(t,s) => .047+.008*sin(.36*s)+.009*sin(.93*s)+.088*snaps(s)[0])
  burst(times,(t,s) => .93+.51*snaps(s)[0])
  for (const [lo,hi,gain] of [[41,96,1],[120,238,.86],[245,432,.48],[490,860,.28],[920,1470,.21]]) {
    const rate = .53+.78*random()
    band(lo,hi,grid(220),(t,s) => [gain*(.7+.3*sin(s*rate)),.27*sin(.57*s+rate),.54])
  }
  for (const [lo,hi] of [[980,1830],[1870,3670],[3540,6280],[6170,11200],[10700,16380]]) {
    const bias = random()
    band(lo,hi,times,(t,s) => {
      const [pop,pan] = snaps(s)
      return [.11+.03*sin(2.19*s+bias)+5.4*pop*(.62+.32*sin(.63*s+bias)),pan,.43]
    })
  }
  // A pocket of hot gas can whistle just before the crack.
  for (const e of sparks.filter(e=>e.gain>.68).slice(0,19)) {
    const hz = 400+random()*2130
    tone(anchors(duration,[e.at],[-.181,-.091,-.016,.001,.003,.027,.04]),(t,s) => {
      const air = s < e.at ? .38*bell(s-e.at,.05) : 1.1*fall(s-e.at,.004)
      return [hz*(1+.65*clamp((s-e.at+.2)*5)),s >= e.at+.035 || s <= e.at-.15 ? 0 : air,e.sign]
    })
  }
}

function lake({duration,tone,band,level,random}) {
  const times = grid(248)
  const shifts = [.94,3.23,3.65,7.14,11.82,17.9,18.13,18.96,22.45,25.22,28.1]
  const breaks = shifts.map((at,i)=>({at,gain:.34+.61*(.5+.5*sin(.364*i+.18)),duration:.31+1.22*random()}))
  const cracks = knots(times,anchors(duration,shifts,[-.002,0,.001,.003,.011,.031,.07,.14,.33,.64,1.27]))
  const thump = (s,d) => breaks.reduce((a,e) => a+e.gain*contact(s,e.at,.001,d*e.duration),0)
  const sing = s => .94*bell(s-3.16,.53)+.74*bell(s-9.4,1.42)+.93*bell(s-15.6,.93)+
    1.04*bell(s-21.87,.83)+.62*bell(s-25,2.17)
  level(cracks,(t,s) => .032+.007*sin(.38*s)+.06*sing(s)+.051*thump(s,.14)+.074*thump(s,.004))
  // Low wind and narrow resonances in the ice carry between contacts.
  band(26,72,times,(t,s) => [.47+.21*sin(.31*s),.27*sin(s*.17),.71])
  band(87,163,times,(t,s) => [.14+.073*sin(.21*s),.11,.28])
  for (const f of [219,243,267,281,316,344,371,451]) {
    const bias = random()
    band(f,f+15,times,(t,s) => [.21+.13*sin(.51*s+f*.083),.53*sin(.37*s+bias),.33])
  }
  for (let j = 0; j < 18; ++j) {
    const center = 254+111*random(), bias = random(), pan = (random()-.5)*1.4
    const arrival = .75*(random()-.5)
    tone(times,(t,s) => {
      const shift = 1+.03*sin(.34*s+bias)+.019*sin(.16*s)
      const pressure = (.021+.58*sing(s+arrival))*(.58+.41*sin(.22*s+bias))
      return [center*shift,pressure,pan,.027*sin(.84*s+bias)]
    })
  }
  band(151,389,cracks,(t,s) => [.064+.82*thump(s,.124),.42,.39])
  band(487,1380,cracks,(t,s) => [.037+.59*thump(s,.041),-.12,.15])
  band(2410,12110,cracks,(t,s) => [.024+.84*thump(s,.0033),.22,.33])
  // Short dispersive pulses. Give each reflection a different path.
  for (const at of shifts) {
    const pan = random()*1.64-.82
    for (const n of [1,2]) {
      const from = 1080+3230*random(), to = 88+282*random(), tail = .033+.14*random()
      const front = at+.027*(n-1), delay = .006+.013*random()
      const span = grid(53,2.3).map(x => (front+1.18*x)/duration)
      tone([...span,(front-.001)/duration],(t,s) => {
        const x = s-front, phase = Math.max(x,0)
        const gain = x>1.17 ? 0 : contact(s,front,.001,tail)
        const f = to + from/(1+phase/delay)**2
        return [f,gain*.34/n,pan*(1-.91*rise(phase,.19))]
      })
    }
  }
}

function dusk({duration,tone,band,level,random}) {
  const times = grid(221)
  level(times,(t,s) => .057+.009*sin(.223*s)+.007*sin(.089*s))
  band(85,214,times,(t,s) => [.59+.15*sin(.19*s),.23*sin(.16*s),.62])
  band(248,680,times,(t,s) => [.26+.14*sin(.35*s),.44*sin(.15*s),.21])
  band(1840,6900,times,(t,s) => [.12+.043*sin(.38*s),-.21,.13])
  // Each location has its own carrier and chirp spacing. One curve
  // spends all of its points on the individual wing strokes.
  for (let i = 0; i < 9; ++i) {
    const pan = .21*(i-4), hz = 3240+random()*2170
    const starts = []
    for (let s = random(); s < duration; s += 1.25+1.83*random()) {
      const n = 3 + Math.floor(4*random()), period = .032+random()*.046
      for (let j = 0; j < n; ++j) starts.push(s+j*period)
    }
    const strokes = anchors(duration,starts,[-.002,0,.004,.012,.018,.027,.029])
    for (const ratio of [1,2.034]) {
      tone(strokes,(t,s) => {
        const at = starts.find(x=>x<=s && s-x<=.027)
        const time = at == null ? 0 : (s-at)/.027
        const gain = (.36+.16*sin(.61*s+i*.3))*sin(time*.5)**1.3/ratio**2.6
        return [hz*ratio*(1+.028*time),gain,pan]
      })
    }
  }
  for (let j = 0; j < 8; ++j) {
    const center = 5620+26*j+random()*356
    const step = .15+.31*random(), side = .85*(2*random()-1)
    band(Math.round(center),Math.round(center)+53,times,(t,s) => [.047+.042*sin(step*s),side,.18])
  }
}

function transit({duration,random,band,level,tone,burst}) {
  const times = grid(312)
  const axles = []
  for (let s = 6.1; s < 18.5; s += 1.31) axles.push(s,s+.183,s+.76,s+.943)
  const taps = knots(times,anchors(duration,axles,[-.001,.002,.007,.021,.065,.138]))
  const rails = s => axles.reduce((v,x)=>v+contact(s,x,.005,.04),0)
  const near = s => 1/Math.hypot(1,(s-12.35)/3.2)
  const side = s => .77*Math.tanh((s-12.35)*.5)
  level(taps,(t,s) => .031+.082*near(s)+.024*rails(s))
  burst(taps,(t,s) => .87+.33*rails(s))
  for (const [lo,hi,gain] of [[31,78,1],[87,149,.88],[170,404,.61],[513,910,.53],[1003,2910,.28],
    [3210,7310,.23],[8110,15400,.095]]) {
    const phase = random()
    band(lo,hi,taps,(t,s) => {
      const bed = (lo < 230 ? .78 : .17)*(.8+.24*sin(.53*s+phase))
      const clack = rails(s)*(lo>140 ? 1.95 : .67)
      return [gain*(bed+clack+near(s)),side(s)*.81,lo>230?.21:.72]
    })
  }
  for (const f of [50.5,100.9,151.6,310,521,913,1560,2332,3697,5118]) {
    const phase = random()
    tone(times,(t,s) => {
      const position = s-11.6
      const ratio = 1/(1+.081*position/Math.hypot(2.2,position))
      const brake = .14+.71*bell(position-4.1,1.2)
      const gain = f>800 ? brake*.23 : .58*(50/f)**.42
      return [ratio*f*(1+.0016*sin(2.73*s+phase)),gain*(.87+.12*sin(s*.54+phase)),side(s)]
    })
  }
}

function wind({level,random,tone,band}) {
  const times = grid(240)
  const gusts = [[1.44,1.21],[4.2,.64],[5.63,.73],[11.8,2.32],[16.61,.97],[19.08,1.2],[22.24,.82]]
  const wind = s => gusts.reduce((sum,[at,w]) => sum + .82*bell(s-at,w),0)
  level(times,(t,s) => .042+.053*wind(s)+.008*sin(.16*s))
  for (const [lo,hi,gain] of [[38,104,.84],[114,229,.92],[214,413,.57],[450,990,.61],[1320,3370,.39],
    [4170,8330,.16],[8360,15420,.07]]) {
    const phase = random(), speed = .24+.54*random()
    band(lo,hi,times,(t,s) => {
      const weight = .45+wind(s+.25*phase)*(.21+.41*sin(speed*s+phase))
      return [gain*weight,.55*sin(.17*s+.43*phase),lo < 125 ? .74 : .15]
    })
  }
  for (const f of [118,231,343,481,729,1141,1836]) {
    const phase = random(), bias = random()-.5
    for (const n of [-1,1]) {
      tone(times,(t,s) => {
        const air = wind(s+.71*bias)
        const lift = 1+.023*sin(.45*s+phase)+.013*sin(2.34*s+n*.23)+.009*n
        return [f*(.84+.27*air)*lift,.23*(128/f)**.38*(.083+air**1.8),bias+.35*n]
      })
    }
  }
}

export const scenes = [
  ['Headland','texture',60,30,48633,{release:.84,width:.57,space:.17,size:.65},headland],
  ['Stove embers','texture',60,21,11828,{release:.72,space:.12,size:.26},embers],
  ['Frozen lake','texture',60,30,12043,{release:.88,echo:.083,delay:.67,space:.49,size:.78},lake],
  ['Cicada dusk','texture',60,26,16564,{release:.78,space:.24,size:.43,damping:.67},dusk],
  ['Night transit','texture',60,25,64729,{release:.74,space:.2,size:.49},transit],
  ['Wind tunnel','texture',60,24,77524,{release:.83,space:.41,size:.69,damping:.48},wind],
]
