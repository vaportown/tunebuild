// SPDX-License-Identifier: MIT
import {anchors, bell, clamp, contact, fall, grid, impacts, knots, mix, rise, sin} from './recipe.mjs'

function bolt({tone,band,level,burst,duration}) {
  const clicks = impacts(duration,[[.002,.52,-.45],[.034,.34,-.37],[.085,.16,-.36],[.224,.84,.31],
    [.239,.47,.28],[.265,.16,.33],[.355,.22,.24],[.379,1,.21],[.468,.4,.22],[.48,.18,.19]])
  const scrape = s => contact(s,.041,.039,.19)*clamp((.23-s)/.013)
  const times = knots(grid(99),clicks.times)
  level(times,(t,s) => .047*scrape(s)+.127*clicks.amount(s,.014)+.036*clicks.amount(s,.047))
  const modes = [[154,.81,.045],[374,.53,.029],[828,.44,.039],[1385,.39,.042],[2143,.21,.045],
    [3688,.34,.033],[5477,.17,.046],[8390,.19,.034],[11480,.093,.031]]
  for (const [f,g,d] of modes) {
    tone(times,(t,s) => {
      const [gain,pan] = clicks.weight(s,d)
      return [f,g*(gain+.07*scrape(s)),pan]
    })
  }
  for (const [lo,hi,weight] of [[94,285,.47],[320,870,.56],[615,728,.46],[973,1210,.53],
    [1640,3540,.63],[2870,3450,.39],[3850,8150,.48],[4950,5260,.41],[8690,16660,.24]]) {
    band(lo,hi,times,(t,s) => {
      const [gain,pan] = clicks.weight(s,.031)
      const rough = .56+.3*sin(43*s)+.14*sin(89*s)
      return [weight*(gain+scrape(s)*rough),mix(1.31*clamp(s/.23)-.48,pan,clamp(gain*3))*.4,.57]
    })
  }
  burst(times,(t,s) => .81+.77*clicks.amount(s,.002))
}

function pebbles({duration,random,tone,band,level,burst}) {
  const heels = [.018,.533,1.21]
  const stones = []
  for (let i = 0; i < heels.length; ++i) {
    const at = heels[i]
    for (let n = 0; n < 46; ++n) {
      const time = n === 0 ? 0 : .42*random()**1.86
      const force = .19+.75*random()
      stones.push([at+time,force,(i===1?.28:-.23)+.54*(random()-.5)])
    }
  }
  const grains = impacts(duration,stones), feet = impacts(duration,heels.map((s,i)=>[s,1,i===1?.23:-.24]))
  const times = knots(grid(236),feet.times)
  const grit = knots(times,anchors(duration,stones.map(p=>p[0]),[-.0007,.001,.004,.012]))
  const pressure = s => feet.amount(s,.097,.01)+.52*feet.amount(s-.147,.084,.026)
  level(grit,(t,s) => .108*pressure(s)+.021*grains.amount(s,.013))
  for (const [lo,hi,g] of [[39,118,1.26],[120,245,.92],[274,670,.51],[720,1530,.24]]) {
    band(lo,hi,times,(t,s) => [g*pressure(s),feet.weight(s,.23)[1],.67])
  }
  for (const [lo,hi,g] of [[950,2300,.51],[2610,4400,.37],[4100,6900,.29],[7160,14100,.21]]) {
    const decay = .003+.02*random()
    band(lo,hi,grit,(t,s) => {
      const [gain,pan] = grains.weight(s,decay)
      return [g*(.56*pressure(s)+gain),pan,.32]
    })
  }
  for (const [s,g,pan] of stones.filter(e=>e[1]>.72).slice(0,40)) {
    const hz = 470+random()**2*5300, d = .003+.013*random()
    tone(anchors(duration,[s],[-.001,0,.001,.005,.014,.031,.063,.11]),(t,x) => {
      return [hz,x<s+.097 ? .48*g*contact(x,s,.001,d) : 0,pan]
    })
  }
  burst(grit,(t,s) => .65+.29*clamp(grains.amount(s,.004)))
}

function pour({duration,tone,level,random,band}) {
  const stream = s => rise(s,.085)*clamp((2.49-s)/.23)
  const drops = Array.from({length:211},() => .01+random()*2.28).concat([2.391,2.543,2.861]).sort((a,b)=>a-b)
  const times = knots(grid(115),anchors(duration,drops,[-.001,.002,.016,.054]))
  const splashes = s => drops.reduce((sum,x)=>sum+contact(s,x,.002,.007),0)
  level(times,(t,s) => .048*stream(s)+.019*splashes(s)+.037*contact(s,2.39,.006,.137)+.043*contact(s,2.861,.003,.029))
  for (const [lo,hi,g] of [[130,487,.24],[384,731,.17],[624,1160,.25],[1340,2700,.26],[2810,4710,.29],
    [4890,9200,.27],[9320,15700,.11]]) {
    const seed = random()
    band(lo,hi,times,(t,s) => [g*(stream(s)+.56*splashes(s)+.48*contact(s,2.86,.003,.029)+.47*contact(s,2.389,.002,.11)),.43*sin(2.6*s+seed),.3])
  }
  // The shrinking air column raises the main resonance. The bowl's
  // modes fall a little as water adds moving mass to the glass.
  for (const [f,g] of [[227,.24],[514,.099],[1576,.08],[3141,.043],[6174,.018]]) {
    tone(grid(101),(t,s) => {
      const depth = clamp(s/2.49), part = f < 800 ? 1/(1-.55*depth) : 1-.16*depth
      return [f*part*(1+.004*sin(8.7*s)),g*(.39+.31*sin(4.1*s+f*.12)),.23*sin(.005*f)]
    })
  }
  // Air bubbles shrink on separation and chirp upward. Distribute them
  // so nearby droplets can overlap without interrupting one another.
  for (let i = 0; i < 12; ++i) {
    const events = drops.filter((_,j)=>j%12===i).map(at => {
      if (at === drops.at(-1)) return [at,831,.18,1.21]
      return [at,524+3410*random()**1.61,.67*random()-.33,.35+.49*random()]
    })
    const knots = anchors(duration,events.map(e=>e[0]),[-.002,0,.002,.005,.013,.025,.051,.074,.09])
    for (const n of [1,2.45]) {
      tone(knots,(t,s) => {
        const event = events.findLast(e=>e[0] <= s+.003)
        if (!event) return [550,0]
        const [at,f,pan,g] = event, u = s-at
        const gain = u<.081 ? contact(s,at,.0014,.006+2/f) : 0
        return [f*n*(1+(g>1?.62:.168)*rise(Math.max(0,u),.01)),gain*g/n**2,pan]
      })
    }
  }
}

function linen({duration,random,band,burst,level}) {
  const turns = [[.022,.73,-.34],[.233,.89,-.16],[.494,.58,.09],[.942,1,.46],[1.21,.54,.36]]
  const hands = impacts(duration,turns)
  const folds = [.086,.213,.264,.486,.595,.957,.991,1.113,1.314]
  const times = knots(grid(231),hands.times,anchors(duration,folds,[-.001,.002,.011,.027,.049]))
  const flap = s => folds.reduce((sum,at) => sum+contact(s,at,.005,.026),0)
  level(times,(t,s) => .103*hands.amount(s,.093,.081)+.063*flap(s))
  const limits = [95,225,358,506,827,1260,1630,2340,3520,4740,6150,9300,14870]
  for (let i = 0; i < limits.length-1; ++i) {
    const phase = random(), rate = 4+random()*12
    band(limits[i],limits[i+1],times,(t,s) => {
      const [g,pan] = hands.weight(s,.15,.057)
      const fiber = .18+bell(i-6-.98*sin(1.37*s),2.61)
      const pat = bell(i-2,1.03)*flap(s)
      return [pat+g*fiber*(.78+.21*sin(s*rate+phase)),pan+.14*sin(4.36*s+phase),.21+.39*fall(i,5)]
    })
  }
  burst(grid(701),(t,s) => .82+.16*sin(61*s+.82*sin(4*s))+.063*sin(157*s))
}

function floor({duration,tone,random,band,level,burst}) {
  // As the load shifts over the floorboard, the nail holds and slips
  // at irregular intervals. All the resonances share those instants.
  const slips = []
  for (const [start,n] of [[.03,7],[.231,26],[.53,13],[.995,9],[1.27,14]]) {
    let s = start
    for (let i = 0; i < n; ++i) {
      slips.push([s,.42+.58*random(),.23*sin(.54*s)])
      s += (.004+.009*random())*(1.87-1.2*sin(.43*i/n))
    }
  }
  const creak = impacts(duration,slips)
  const times = knots(grid(156),creak.times)
  level(times,(t,s) => .071*creak.amount(s,.007)+.009*creak.amount(s,.041))
  burst(times,(t,s) => .61+1.03*creak.amount(s,.0011))
  for (const [f,g,life] of [[82,.18,.038],[134,.18,.024],[212,.21,.036],[390,.26,.025],[579,.55,.012],
    [874,.64,.014],[1138,.43,.008],[1734,.24,.013],[2530,.096,.006]]) {
    const bias = random()
    tone(times,(t,s) => {
      const flex = .21*sin(.87*s-.23)+.052*sin(5.85*s+bias)+.023*sin(17.4*s+bias)
      const pitch = f*(1+(f<300?.17:1)*flex)
      return [pitch,g*creak.amount(s,life)*(.73+.23*sin(.85*s+bias)),.23*sin(.54*s)]
    })
  }
  for (const [lo,hi,gain] of [[86,134,.29],[180,465,.63],[482,557,.71],
    [721,760,.54],[980,1020,.39],[1170,1890,.57],[2310,4560,.58],[5120,9330,.18]]) {
    band(lo,hi,times,(t,s) => [gain*creak.amount(s,.012),.23*sin(.54*s),.53])
  }
}

function shutter({duration,tone,band,level,burst}) {
  const mirror = impacts(duration,[[.005,.32,-.22],[.02,.46,-.17],[.038,1,-.06],[.049,.47,.26],
    [.057,.23,.31],[.119,.25,.19],[.141,.96,.12],[.15,.68,-.05],[.174,.37,-.15],
    [.207,.13,-.16],[.271,.14,.21],[.314,.11,.11]])
  const times = knots(grid(121),mirror.times)
  const wind = s => bell(s-.222,.028)
  level(times,(t,s) => .118*mirror.amount(s,.016)+.011*wind(s))
  burst(times,(t,s) => .58+1.12*mirror.amount(s,.003))
  for (const [lo,hi,gain] of [[170,420,.67],[580,1630,.95],[1420,1630,.51],[2390,5800,.91],[6210,15700,.51]]) {
    band(lo,hi,times,(t,s) => {
      const [pressure,pan] = mirror.weight(s,.014)
      return [gain*(pressure+.43*wind(s)),pan,.65]
    })
  }
  for (const [f,g] of [[265,.47],[416,.36],[973,.69],[1183,.41],[2604,.24],[4302,.16],[7611,.21]]) {
    tone(times,(t,s) => [f,g*.61*mirror.amount(s,.011),.21*sin(s*.88)])
  }
  for (const ratio of [1,2.01,4.3]) {
    tone(times,(t,s) => [(1255+82*sin(2.93*s+.38))*ratio,.037*wind(s)/ratio,.16])
  }
}

export const foley = [
  ['Bolt latch','hit',60,.89,98346,{space:.12,size:.21},bolt],
  ['Pebble walk','hit',60,1.94,15469,{space:.14,size:.36},pebbles],
  ['Glass pour','hit',60,3.23,63821,{space:.14,size:.23,damping:.63},pour],
  ['Linen fold','hit',60,1.81,20447,{space:.067,size:.19},linen],
  ['Floorboard','hit',60,1.98,52944,{space:.17,size:.32,damping:.71},floor],
  ['Camera shutter','hit',60,.49,24874,{space:.11,size:.18},shutter],
]
