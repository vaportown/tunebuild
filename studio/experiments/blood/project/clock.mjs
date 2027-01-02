// Ticks remain on the source MIDI clock. A meter change starts a bar, even
// inside a pickup. Only the audio boundary rounds elapsed time to samples.
export const MAX_BARS=256,MAX_TICKS=33554432,MAX_CHANGES=8192;
export const MIN_BPM=20,MAX_BPM=400;
const defaultMeter=Object.freeze({tick:0,numerator:4,denominator:4});
const valid=(n,low,high)=>Number.isInteger(n)&&n>=low&&n<=high;
export const microsFor=bpm=>Math.round(60e6/bpm);
export const bpmFor=micros=>Math.round(60e6/micros);

// The project header uses whole bpm. Editors need the shortest decimal
// that writes back the same MIDI tempo, e.g. 126.25 for 475248 µs.
export function editableBpm(micros) {
  const bpm=60e6/micros;
  for (let scale=1;scale<1e6;scale*=10) {
    const value=Math.round(bpm*scale)/scale;
    if (microsFor(value)===micros) return value;
  }
  // Even at 20 bpm, adjacent MIDI tempos differ by over 0.000006 bpm.
  return Math.round(bpm*1e6)/1e6;
}

function readChanges(items,tempo,ppq) {
  if (!Array.isArray(items)||!items.length||items.length>MAX_CHANGES)
    throw TypeError('Use one to 8,192 entries in a timing map.');
  let previous=-1;
  return Array.from(items,value=>{
    if (!value || typeof value!=='object' || Array.isArray(value) ||
        !Object.hasOwn(value,'tick') || !valid(value.tick,previous+1,MAX_TICKS) ||
        (previous<0&&value.tick!==0))
      throw TypeError('Start the timing map at tick 0 and put each change on a later tick.');
    const {tick}=value;
    previous=tick;
    if (tempo) {
      const {micros}=value;
      if (Object.keys(value).length!==2 || !Object.hasOwn(value,'micros') ||
          !valid(micros,microsFor(MAX_BPM),microsFor(MIN_BPM)))
        throw TypeError('Use tempos from 20 to 400 bpm.');
      return {tick,micros};
    }
    const {numerator,denominator}=value;
    const meter={tick,numerator,denominator};
    for (const key of ['clocks','thirtySeconds']) if (Object.hasOwn(value,key)) {
      if (!valid(value[key],0,255)) throw TypeError('Invalid MIDI metronome settings.');
      meter[key]=value[key];
    }
    if (Object.keys(value).length!==Object.keys(meter).length ||
        !Object.hasOwn(value,'numerator') || !Object.hasOwn(value,'denominator') ||
        !valid(numerator,1,32) || ![1,2,4,8,16,32,64].includes(denominator))
      throw TypeError('Use 1 to 32 beats per bar and a power of two from 1 to 64 below the line.');
    if (4*ppq*numerator<denominator) throw TypeError('This meter needs more MIDI ticks per quarter note.');
    return meter;
  });
}

export function readTiming(input) {
  const maps={};
  if (Object.hasOwn(input,'tempos')) {
    maps.tempos=readChanges(input.tempos,true,input.ppq);
    if (bpmFor(maps.tempos[0].micros)!==input.bpm)
      throw TypeError('Match the starting bpm to the first tempo.');
  }
  if (Object.hasOwn(input,'meters')) maps.meters=readChanges(input.meters,false,input.ppq);
  return maps;
}

function measures({ppq,meters=[defaultMeter]},count,lastTick=0) {
  const bars=[];
  let tick=0,index=0,ordinal=0;
  while (bars.length<count || tick<lastTick) {
    if (bars.length>=MAX_BARS) throw TypeError('Choose a MIDI file up to 256 bars.');
    if (meters[index+1]?.tick===tick) {index++;ordinal=0;}
    const meter=meters[index],beat=ppq*4/meter.denominator;
    // Take the first tick at or after each boundary. A 7/8 bar at an odd
    // PPQ alternates between two widths without losing a tick every two bars.
    const next=meter.tick+Math.ceil(++ordinal*beat*meter.numerator);
    const end=Math.min(next,meters[index+1]?.tick??Infinity);
    if (!(end>tick)) throw TypeError('Check the meter and tick resolution.');
    if (end>MAX_TICKS) throw TypeError('Choose a song up to 33,554,432 ticks.');
    bars.push({index:bars.length,start:tick,end,width:end-tick,beat,meter});
    tick=end;
  }
  return bars;
}

export function barsThrough(project,lastTick) {
  return measures(project,1,lastTick).length;
}

// Return the last boundary at or before a position. The number of tempo
// events can dwarf the bar count, including on a single sustained note.
function find(items,key,position) {
  let lo=0,hi=items.length;
  while (lo+1<hi) {
    const mid=(lo+hi)>>1;
    if (items[mid][key]<=position) lo=mid;
    else hi=mid;
  }
  return items[lo];
}

export function clock(project) {
  const {bpm,ppq,tempos,meters}=project;
  const bars=measures(project,project.bars),ticks=bars.at(-1).end;
  if (tempos?.at(-1).tick>ticks || meters?.at(-1).tick>ticks)
    throw TypeError('Choose a timing change inside the song.');
  // Tick × microsecond totals are exact integers throughout the supported
  // range. For a constant project bpm, keep the original rational tempo.
  const points=[];
  let sum=0;
  for (const {tick,micros} of tempos??[{tick:0,micros:60e6/bpm}]) {
    const prior=points.at(-1);
    if (prior) sum+=(tick-prior.tick)*prior.micros;
    points.push({tick,micros,sum,seconds:sum/(ppq*1e6)});
  }
  const tempoAt=tick=>find(points,'tick',tick);
  const elapsed=tick=>{
    const p=tempoAt(tick);
    return p.sum+(tick-p.tick)*p.micros;
  };
  const secondsAt=tick=>tempos?elapsed(tick)/(ppq*1e6):tick*60/(ppq*bpm);
  const seconds=secondsAt(ticks);
  if (seconds>1024) throw RangeError('Keep the song within 17 minutes and 4 seconds for WAV export.');
  const barAt=tick=>find(bars,'start',tick);
  function stepAt(tick) {
    const bar=barAt(tick);
    return bar.index*16+Math.min(15,Math.floor((tick-bar.start)*16/bar.width));
  }
  function tickAt(seconds) {
    const point=find(points,'seconds',seconds);
    return point.tick+(seconds-point.seconds)*ppq*1e6/point.micros;
  }
  return {bars,ticks,seconds,barAt,stepAt,elapsed,tempoAt,tickAt,secondsAt};
}

// SMF track order breaks ties between conflicting values on one tick. Strip
// a redundant default map so plain projects keep their original JSON shape.
function sorted(items,initial) {
  const changes=new Map([[0,initial]]);
  for (const item of items) changes.set(item.tick,item);
  return [...changes.values()].sort((a,b)=>a.tick-b.tick);
}
export function midiTiming(ppq,tempos,meters) {
  const input={ppq,tempos:sorted(tempos,{tick:0,micros:500000}),meters:sorted(meters,defaultMeter)};
  input.bpm=bpmFor(input.tempos[0].micros);
  const maps=readTiming(input);
  if (maps.tempos.length===1 && maps.tempos[0].micros===60e6/input.bpm) delete maps.tempos;
  const [meter]=maps.meters;
  if (maps.meters.length===1 && meter.numerator===4 && meter.denominator===4 &&
      meter.clocks===undefined && meter.thirtySeconds===undefined) delete maps.meters;
  return {ppq,bpm:input.bpm,...maps};
}

export function timingMaps(project) {
  return {
    tempos:project.tempos??[{tick:0,micros:microsFor(project.bpm)}],
    meters:project.meters??[defaultMeter],
  };
}

export function changeTempo(project,bpm) {
  if (!Number.isFinite(bpm) || bpm<MIN_BPM || bpm>MAX_BPM)
    throw TypeError('Use a starting tempo from 20 to 400 bpm.');
  if (!project.tempos && Number.isInteger(bpm)) return {...project,bpm};
  return editTiming(project,'tempos',0,{tick:0,micros:microsFor(bpm)});
}

// A signature edit redraws the ruler. Keep every event on its original
// tick, extending the bar count as needed to retain the last event.
export function editTiming(project,key,index,entry) {
  const items=timingMaps(project)[key].slice();
  if (index>=0) {
    if (!items[index] || (index===0 && entry?.tick!==0)) throw Error('Keep the first change at tick 0.');
    items.splice(index,1);
  }
  if (entry) {
    if (items.some(item=>item.tick===entry.tick)) throw Error('Edit the change already on this tick.');
    items.push(entry);
  }
  items.sort((a,b)=>a.tick-b.tick);
  const next={...project,[key]:items};
  if (key==='tempos') next.bpm=bpmFor(items[0].micros);
  const timing=readTiming(next);
  if (key==='meters') {
    let last=Math.max(timing.meters.at(-1).tick,timing.tempos?.at(-1).tick??0);
    for (const track of project.tracks) {
      for (const e of track.events) last=Math.max(last,e.start+e.duration);
      for (const c of track.controls??[]) last=Math.max(last,c.tick);
    }
    for (const list of [project.sections,project.lyrics])
      for (const e of list??[]) last=Math.max(last,e.tick);
    next.bars=Math.max(project.bars,barsThrough(next,last));
  }
  return next;
}
