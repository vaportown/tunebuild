import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createProject,encodeMidi,history,parseProject,serializeProject,validateProject} from './index.mjs';
import {asRoll,rollTrack} from './roll.mjs';
import {editBar} from './arrangement.mjs';
import {importMidi} from './midi-import.mjs';
import {clock,changeTempo,editableBpm,editTiming,MAX_TICKS,microsFor} from './clock.mjs';
import {editPattern,pattern,stepGate,stepSelection} from '../pattern.mjs';

const meter=(tick,numerator,denominator)=>({tick,numerator,denominator});
const tempo=(tick,micros)=>({tick,micros});
const pulse=start=>({start,duration:1,pitch:42,velocity:74});
const base=()=>({...asRoll(createProject()),bars:3,tracks:[{...rollTrack('kit'),channel:9}]});

function format0(events,ppq=480) {
  const body=[...events,0,255,47,0];
  return Uint8Array.from([77,84,104,100,0,0,0,6,0,0,0,1,ppq>>8,ppq&255,
    77,84,114,107,0,0,0,body.length,...body]);
}

test('tempo and meter bytes survive an independent MIDI fixture, project, and conductor round trip',()=>{
  // Synthetic one-tick percussion impulses. Start in 3/4, change tempo
  // between attacks, then move to 7/8 with nondefault MIDI click settings.
  const data=format0([
    0,255,81,3,7,161,32,0,255,88,4,3,2,24,8,
    0,153,42,74,1,137,42,0,
    0x83,0x60,255,81,3,7,161,33, // tick 481, 500001 microseconds
    0x87,0x3f,255,88,4,7,3,36,9, // tick 1440
    0,255,81,3,15,66,64,0,153,42,74,1,137,42,0,
    0x8d,0x0f,255,6,1,65, // marker at tick 3120
  ]);
  const {project}=importMidi(data);
  assert.equal(project.bars,2);
  assert.equal(project.bpm,120);
  assert.deepEqual(project.tempos,[tempo(0,500000),tempo(481,500001),tempo(1440,1000000)]);
  assert.deepEqual(project.meters,[meter(0,3,4),{...meter(1440,7,8),clocks:36,thirtySeconds:9}]);
  assert.deepEqual(project.tracks[0].events,[pulse(0),pulse(1440)]);
  assert.equal(project.sections[0].tick,3120);
  const parsed=parseProject(serializeProject(project));
  const file=encodeMidi(parsed);
  assert.deepEqual(importMidi(file).project,project);
  assert.deepEqual(encodeMidi(importMidi(file).project),file);
  assert.deepEqual(clock(parsed).bars.map(b=>b.start),[0,1440]);
  assert.equal(clock(parsed).ticks,3120);
  assert.equal(clock(parsed).seconds,(481*500000+959*500001+1680*1000000)/480e6);
});

test('every MIDI tempo from 20 to 400 bpm survives display and re-entry',()=>{
  for (let micros=150000;micros<=3000000;micros++)
    assert.equal(microsFor(editableBpm(micros)),micros);
});

test('restoring a fractional start keeps a marker after 128 bars on the MIDI clock',()=>{
  // Replacing 475248 µs with the rounded 126 bpm would add 482.304 ms.
  const {project}=importMidi(format0([0,255,81,3,7,64,112,143,128,0,255,6,4,76,111,111,112]));
  const restored=changeTempo(changeTempo(project,126),126.25);
  const saved=parseProject(serializeProject(restored));
  assert.deepEqual(saved,project);
  const exported=importMidi(encodeMidi(saved)).project;
  assert.deepEqual(exported.tempos,[tempo(0,475248)]);
  assert.equal(exported.sections[0].tick,245760);
  assert.equal(clock(exported).secondsAt(245760),243.326976);
});

test('fractional start edits keep the later changes and the integer project header',()=>{
  const p=base();
  assert.equal(changeTempo(p,137).tempos,undefined);
  const first=changeTempo(p,126.25);
  assert.equal(first.bpm,126);
  assert.deepEqual(first.tempos,[tempo(0,475248)]);
  const later=editTiming(first,'tempos',-1,tempo(1920,500001));
  const edited=changeTempo(later,98.75);
  assert.deepEqual(edited.tempos,[tempo(0,607595),tempo(1920,500001)]);
  assert.deepEqual(parseProject(serializeProject(edited)),edited);
  for (const bpm of ['126.25',NaN,Infinity,19.99,400.01])
    assert.throws(()=>changeTempo(first,bpm),/tempo/);
});

test('MIDI defaults, fractional tempos, pickups, and duplicate events keep source ticks',()=>{
  const {project}=importMidi(format0([
    12,255,81,3,6,161,32,0,255,81,3,15,66,64,
    1,255,88,4,7,3,24,8,0,153,42,74,1,137,42,0,
    0x85,0x26,255,6,1,65,
  ],97));
  assert.deepEqual(project.tempos,[tempo(0,500000),tempo(12,1000000)]);
  assert.deepEqual(project.meters,[meter(0,4,4),meter(13,7,8)]);
  const map=clock(project);
  assert.deepEqual(map.bars.map(b=>b.end),[13,353,692]);
  assert.equal(map.barAt(12).index,0);
  assert.equal(map.barAt(13).index,1);
  assert.deepEqual(importMidi(encodeMidi(project)).project,project);
  const fractional=importMidi(format0([0,255,81,3,7,161,33,0,255,32,1,9]));
  assert.deepEqual(fractional.project.tempos,[tempo(0,500001)]);
  assert.deepEqual(importMidi(encodeMidi(fractional.project)).project,fractional.project);
});

test('bar splices preserve the active meter, tempo, pedal, text, and attacks together',()=>{
  const p=base();
  p.meters=[meter(0,3,4),meter(1440,7,8)];
  p.tempos=[tempo(0,500000),tempo(1550,666667),tempo(3250,1000000)];
  p.tracks[0].events=[pulse(1),pulse(1441),pulse(3121)];
  p.tracks[0].controls=[{tick:1451,controller:64,value:127}];
  p.lyrics=[{tick:3119,text:'A'},{tick:3120,text:'B'}];
  const copy=validateProject(editBar(p,1,'copy'));
  assert.deepEqual(clock(copy).bars.map(b=>b.end),[1440,3120,4800,6480]);
  assert.deepEqual(copy.tracks[0].events,[pulse(1),pulse(1441),pulse(3121),pulse(4801)]);
  assert.deepEqual(copy.lyrics.map(e=>e.tick),[3119,4799,4800]);
  assert.deepEqual(copy.tracks[0].controls.map(e=>e.tick),[1451,3131]);
  assert.deepEqual(copy.tempos,[tempo(0,500000),tempo(1550,666667),tempo(3120,500000),
    tempo(3230,666667),tempo(4930,1000000)]);
  assert.deepEqual(editBar(copy,2,'delete'),p);
  const cut=validateProject(editBar(p,1,'delete'));
  assert.deepEqual(cut.meters,p.meters);
  assert.deepEqual(cut.tempos,[tempo(0,500000),tempo(1440,666667),tempo(1570,1000000)]);
  const tail=validateProject(editBar(cut,0,'delete'));
  assert.deepEqual(tail.tempos,[tempo(0,666667),tempo(130,1000000)]);
  assert.equal(tail.bpm,90);
  assert.equal(clock(tail).ticks,1680);
  assert.deepEqual(clock(editBar(p,0,'insert')).bars.map(b=>b.end),[1440,2880,4560,6240]);
});

test('fractional and partial bars keep their integer widths through copy, insert, and delete',()=>{
  for (const ppq of [9,31,97,480]) for (const denominator of [4,8,16,32,64]) {
    const p={...base(),bars:7,ppq,meters:[meter(0,3,4),meter(19,7,denominator)]};
    const bars=clock(p).bars;
    p.tracks[0].events=bars.map(b=>pulse(b.end-1));
    for (let i=0;i<bars.length;i++) for (const action of ['copy','insert','delete']) {
      const expected=bars.map(b=>b.width);
      if (action==='delete') expected.splice(i,1);
      else expected.splice(i+1,0,bars[i].width);
      const edited=validateProject(editBar(p,i,action));
      assert.deepEqual(clock(edited).bars.map(b=>b.width),expected);
      assert.deepEqual(importMidi(encodeMidi(edited)).project.tracks[0].events,edited.tracks[0].events);
      assert.deepEqual(clock(importMidi(encodeMidi(edited)).project).bars.map(b=>b.width),expected);
    }
  }
});

test('tempo and signature edits keep notes on their original ticks and participate in undo',()=>{
  const p=base();
  p.tracks[0].events=[pulse(5759)];
  const stack=history(p);
  const triple=stack.push(editTiming(p,'meters',0,meter(0,3,4)));
  assert.equal(triple.bars,4);
  assert.deepEqual(triple.tracks,p.tracks);
  const slower=stack.push(editTiming(triple,'tempos',-1,tempo(1441,1000000)));
  assert.equal(clock(slower).tempoAt(1440).micros,500000);
  assert.equal(clock(slower).tempoAt(1441).micros,1000000);
  assert.equal(changeTempo(slower,100).tempos[0].micros,600000);
  assert.deepEqual(editTiming(slower,'tempos',1).tempos,[tempo(0,500000)]);
  assert.throws(()=>editTiming(slower,'tempos',-1,tempo(1441,600000)),/already/);
  assert.throws(()=>editTiming(slower,'meters',0),/first/);
  assert.deepEqual(stack.undo(),triple);
  assert.deepEqual(stack.undo(),p);
  assert.deepEqual(stack.redo(),triple);
});

test('Steps partitions each bar without moving attacks in a neighboring signature',()=>{
  const p=base();
  p.meters=[meter(0,3,4),meter(1440,7,8)];
  const bar=clock(p).bars[1];
  p.tracks[0].events=[pulse(1400),pulse(stepGate(bar,7).start),pulse(3120)];
  assert.equal(stepSelection(p,1,0,7).cursor,1440+7*105);
  assert.equal(pattern(p,1,0).tracks[0].indices[7],1);
  editPattern(p,p.tracks[0],1,true);
  assert.deepEqual(validateProject(p).tracks[0].events.map(n=>n.start),[1400,2175,3015,3120]);
});

test('malformed maps and oversize clocks fail before replacing a document',()=>{
  const p=base(),stack=history(p);
  for (const bad of [
    {tempos:[]},{tempos:[tempo(0,0)]},{tempos:[tempo(0,99999)]},{tempos:[tempo(0,3000001)]},
    {tempos:[tempo(1,500000)]},{tempos:[tempo(0,500000),tempo(0,500100)]},
    {tempos:[tempo(0,600000)]},{tempos:[{...tempo(0,500000),label:'X'}]},
    {tempos:[tempo(0,500000),tempo(5761,500000)]},{tempos:Array(8193).fill(tempo(0,500000))},
    {meters:null},{meters:[meter(0,0,4)]},{meters:[meter(0,4,3)]},{meters:[meter(0,1,128)]},
    {meters:[meter(0,3,4),meter(10.5,7,8)]},{meters:[{...meter(0,3,4),clocks:-1}]},
    {ppq:1,meters:[meter(0,1,8)]},{ppq:32767,bars:256,meters:[meter(0,5,4)]},
    {bars:256,bpm:20},{bars:256,meters:[meter(0,32,1)]},
  ]) {
    assert.throws(()=>stack.push({...p,...bad}));
    assert.deepEqual(stack.current,p);
  }
  assert.ok(clock({...p,ppq:32767,bars:256,bpm:60}).ticks<=MAX_TICKS);
});
