// SPDX-License-Identifier: MIT
import {anchors, bell, clamp, contact, fall, grid, impacts, knots, mix, rise, sin} from './recipe.mjs'

function diesel({duration,level,tone,series,band,burst}) {
  // The starter catches on the fourth turn. Each gear change reduces
  // the driving frequency before the exhaust begins to open again.
  const events = [[.02,.42],[.22,.61],[.389,.71],[.54,1],[.64,.52],[3.174,.46],[5.038,.38]]
  const start = impacts(duration,events.map(([s,x])=>[s,x,-.12]))
  const times = knots(grid(96),start.times)
  const load = s => clamp((s-.52)/.2)*(1-.8*bell(s-3.15,.07)-.69*bell(s-5.02,.082))
  const turn = s => 22+11*rise(s,.28)+9*bell(s-.7,.11)+60*clamp((s-1.29)/1.85)
    -36*clamp((s-3.143)/.135)+41*clamp((s-3.28)/1.7)-46*clamp((s-5.01)/.15)
    -33*clamp((s-5.46)/2)
  const wobble = s => 1+.013*sin(s*9.64)+.008*sin(s*17.1)+.006*sin(s*41)
  const coast = s => clamp((duration-s)/1.46)
  level(knots(grid(433),times),(t,s) => coast(s)*(.087*start.amount(s,.064,.006)+
    .067*load(s)*(.62+turn(s)/177)+.021*contact(s,.03,.068,.67)))
  series(times,46,(t,s) => turn(s)*wobble(s), (n,t,s) => {
    const hz = n*turn(s)
    const pipe = .63+bell(hz-95,30)+.93*bell(hz-382,117)+.5*bell(hz-746,80)
    const bank = n%2 ? .56 : 1
    const push = .38+load(s)+.22*start.amount(s,.082)
    return [pipe*bank*push/n**.8,.08*sin(n*.13)]
  },n => .04*n+.18*sin(.257*n),grid(710))
  for (const [hz,gain] of [[321,1],[652,.62],[966,.24],[2376,.073]]) {
    tone(grid(211),(t,s) => [hz*(.6+.47*rise(s,.31)+.065*sin(5*s)),.53*gain*fall(s,.87)*clamp((.64-s)/.11),.19])
  }
  tone(grid(116),(t,s) => [600+turn(s)*15,.046*rise(s,2.36),.39])
  for (const [lo,hi,g] of [[47,146,.79],[178,548,.46],[571,1430,.41],[1160,2760,.28],
    [3210,4780,.19],[4880,10270,.12]]) {
    band(lo,hi,times,(t,s) => [g*(.69+.44*load(s)+1.31*start.amount(s,.046)),.17*sin(.62*s),.51])
  }
  burst(grid(1420),(t,s) => .83+.37*start.amount(s,.005)+.15*sin(25.7*s)+.14*sin(32.41*s))
}

function turbine({tone,level,random,band}) {
  // Approximate the direct and reflected paths from a moving rotor.
  // The same distance determines the pitch bend, pan, and fall in gain.
  const times = grid(224)
  const distance = s => Math.hypot(19,(s-4.61)*83)
  const side = s => (s-4.61)*83/distance(s)
  const close = s => 19/distance(s)
  level(times,(t,s) => .124*close(s)**.69*rise(s,.41)*clamp((1-t)*3.2))
  for (const [hz,strength] of [[52,.23],[181,.27],[313,.18],[817,.34],[1642,.21],[2472,.082],[5748,.052]]) {
    for (const reflection of [false,true]) {
      const phase = random()
      tone(times,(t,s) => {
        const at = s-(reflection ? .084 : 0)
        const port = side(at)
        const pitch = hz*(1+.005*sin(3.4*s+phase))/(1+83/343*port)
        const gain = (reflection ? .28 : 1)*strength*(.79+.21*sin(5.37*at+phase))
        return [pitch,gain,(reflection ? -.51 : .83)*port]
      })
    }
  }
  const cuts = [32,71,166,300,531,860,1381,2260,3600,5190,8300,12500,17420]
  for (let i = 0; i+1 < cuts.length; ++i) {
    const phase = random(), speed = 2+random()*6
    band(cuts[i],cuts[i+1],times,(t,s) => {
      const forward = .5-.5*side(s), high = i/(cuts.length-2)
      const air = (.87+.13*sin(s*speed+phase))*(.31+.69*close(s)**high)
      const body = .28+.76*bell(i-2-forward*4,2.5)
      return [air*body*(1-.69*high),side(s)*.69,.14+.62*fall(i,3)]
    })
  }
}

function projector({duration,level,tone,band,burst,random}) {
  // The claw pulls the film down, then springs back against the stop.
  const frames = [], clicks = []
  for (let s = .024; s < duration-.25;) {
    const speed = (.26+.74*rise(s,.18))*clamp((duration-s)/.84)
    const force = .65+.32*random()
    frames.push(s)
    clicks.push([s,force],[s+.012,.48*force])
    s += (1+.014*sin(.61*s)+.01*random())/(18*speed)
  }
  const times = knots(anchors(duration,frames,[0,.00091,.003,.009,.012,.013,.019,.027,.039]))
  const knock = (s,decay) => clicks.reduce((p,[x,g])=>p+g*contact(s,x,.00091,decay),0)
  const power = s => rise(s,.061)*clamp((duration-s)/.59)
  level(times,(t,s) => .045*power(s)+.098*knock(s,.006))
  burst(times,(t,s) => .73+.61*knock(s,.002))
  for (const [f,g] of [[90,.42],[180,.48],[360,.33],[721,.18],[1272,.069]]) {
    tone(grid(92),(t,s) => [f*(.33+.67*rise(s,.17))*(.31+.69*clamp((duration-s)/.78))*
      (1+.013*sin(.61*s)),.58*g*power(s),-.27])
  }
  for (const [f,g,d] of [[221,.32,.02],[762,.31,.017],[1183,.47,.014],[2913,.22,.011],[4570,.19,.008]]) {
    tone(times,(t,s) => [f,g*knock(s,d),.16])
  }
  for (const [lo,hi,g] of [[78,261,.41],[370,584,.29],[641,1580,.63],[1870,4310,.54],
    [4100,6810,.44],[7380,12460,.26]]) {
    band(lo,hi,times,(t,s) => [g*(.46*power(s)+knock(s,.004)),.12,.54])
  }
}

function lift({duration,level,tone,band,random}) {
  const stops = impacts(duration,[[1.37,.52,-.11],[1.46,.36,.17],[2.89,.99,-.39],[2.938,.86,.4],
    [3.052,.39,-.33],[3.113,.16,.34]])
  const times = knots(stops.times,grid(171),anchors(duration,[.014],[0,.003,.009,.03,.06]))
  const gong = (s,d) => contact(s,.014,.003,d)
  const slide = s => clamp((s-1.415)/.33)*clamp((2.931-s)/.19)
  level(times,(t,s) => .095*gong(s,.76)+.052*slide(s)+.124*stops.amount(s,.038,.003))
  for (const [f,g,d] of [[521,.83,1.3],[525,.39,1.21],[1363,.46,.92],[2414,.29,.39],
    [2864,.24,.3],[5127,.16,.14],[6954,.081,.07]]) {
    tone(times,(t,s) => [f,g*gong(s,d),-.23])
  }
  for (const [f,g] of [[72,.69],[138,.56],[203,.34],[440,.23],[816,.16],[1450,.094]]) {
    tone(times,(t,s) => {
      const [gain,pan] = stops.weight(s,.078)
      return [f,g*gain,pan]
    })
  }
  for (const side of [-1,1]) {
    for (const [f,g] of [[196,.31],[397,.24],[784,.16],[2098,.044]]) {
      tone(times,(t,s) => [f*(.28+.72*slide(s)+.004*side+.008*sin(4.39*s)),g*slide(s),
        side*.53*clamp((s-1.41)/1.51)])
    }
    for (const [lo,hi,g] of [[83,220,.63],[280,547,.54],[631,1024,.29],[1270,3510,.26],[4280,7890,.17]]) {
      const phase = random()
      band(lo,hi,times,(t,s) => {
        const rush = slide(s)*(.84+.15*sin(14.1*s+phase))
        const gain = rush+stops.amount(s,.043)+.51*gong(s,.015)
        return [g*gain,side*.63*clamp((s-1.41)/1.51),.44]
      })
    }
  }
}

function relays({duration,tone,band,burst,level,random}) {
  // Several racks switch in short, uneven runs. A bank of fans spins
  // up under load behind the close contacts and the mains hum.
  const taps = []
  for (const at of [.45,2.127,4.79,5.235,6.8,10.36,11.1,13.9,16.45,18.72,19.34,21.12]) {
    const side = 1.63*random()-.815
    const count = 1+Math.floor(6*random())
    for (let i = 0; i < count; ++i) {
      const x = at+i*.117+.06*random()
      taps.push([x,.28+.7*random(),side],[x+.019+.027*random(),.11+.4*random(),side])
    }
  }
  const clicks = impacts(duration,taps)
  const times = knots(grid(43),anchors(duration,taps.map(e=>e[0]),[0,.001,.004,.012,.028,.064,.12,.23]))
  const speed = s => .19+.57*contact(s,4.89,1.8,3.9)+.8*contact(s,13.97,1.31,5.2)
  level(times,(t,s) => .034+.026*speed(s)+.073*clicks.amount(s,.016))
  burst(times,(t,s) => .83+.71*clicks.amount(s,.003))
  for (const [hz,g] of [[60,.24],[120,.18],[180,.091],[360,.054],[6340,.013]]) {
    tone(grid(65),(t,s) => [hz,g*(.83+.17*sin(.19*s)),.23])
  }
  for (const side of [-1,1]) {
    for (const [f,g] of [[94,.23],[193,.18],[518,.12],[1034,.038]]) {
      tone(grid(141),(t,s) => [f*(.83+.019*side+.43*speed(s)+.006*sin(1.31*s)),g,.54*side])
    }
  }
  for (const [f,g] of [[168,1.18],[359,.96],[861,.61],[2191,.8],[4232,.37],[6765,.21]]) {
    tone(times,(t,s) => {
      const [gain,pan] = clicks.weight(s,.021)
      return [f,g*gain,pan]
    })
  }
  for (const [lo,hi,g] of [[42,126,.46],[174,388,.48],[461,941,.42],[1190,2100,.33],
    [2184,3980,.24],[5210,7910,.18],[8100,16230,.097]]) {
    const drift = random()
    band(lo,hi,times,(t,s) => {
      const [gain,pan] = clicks.weight(s,.012)
      const floor = .83+speed(s)+.16*sin(.61*s+drift)
      return [g*floor+gain*(lo>1600?.93:.56),mix(.19*sin(.32*s+drift),pan,clamp(gain*2)),.18+.42*clamp(gain)]
    })
  }
}

function phone({duration,level,tone,band,burst}) {
  const at = [.002,.545,2.31,2.848]
  const hammers = []
  for (const start of at) {
    const stroke = Array.from({length:14},(_,i)=>[start+.028*i,.74+.26*rise(i,4),i%2 ? .31 : -.31])
    hammers.push(...stroke)
  }
  const calls = impacts(duration,hammers)
  level(calls.times,(t,s) => .046*calls.amount(s,.025)+.014*calls.amount(s,.086))
  burst(calls.times,(t,s) => .62+1.14*calls.amount(s,.0013))
  for (const side of [-1,1]) {
    const hits = impacts(duration,hammers.filter(h=>h[2]*side>0))
    for (const [f,g,d] of [[816,.64,.17],[1311,.28,.11],[1844,.81,.161],[2641,.55,.144],[3798,.37,.08],
      [4613,.29,.11],[6338,.21,.07],[9485,.13,.063],[13088,.067,.024]]) {
      tone(hits.times,(t,s) => [f*(1+.042*side),g*hits.amount(s,d),.28*side])
    }
  }
  for (const [lo,hi,g] of [[154,492,.42],[841,2911,.69],[4390,9880,.73]]) {
    band(lo,hi,calls.times,(t,s) => [g*calls.amount(s,.009),calls.weight(s,.014)[1],.49])
  }
}

export const machines = [
  ['Diesel start','hit',48,7.82,87361,{drive:.22,space:.14,size:.39},diesel],
  ['Turbine pass','hit',60,10.3,49214,{space:.24,size:.73},turbine],
  ['Film projector','hit',60,5.41,61107,{space:.17,size:.32},projector],
  ['Lift doors','hit',60,3.87,15787,{space:.25,size:.49,damping:.51},lift],
  ['Relay room','note',60,23,48272,{release:.54,space:.28,size:.62},relays],
  ['Phone bell','hit',60,3.89,61761,{space:.18,size:.34,damping:.47},phone],
]
