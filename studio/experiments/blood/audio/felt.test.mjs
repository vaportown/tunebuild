import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import binary from '../../../vendor/felt/runtime.mjs';
import {rollTrack,BEND} from '../project/roll.mjs';
import {serializeProject,parseProject} from '../project/index.mjs';
import {midiFile} from '../project/midi.mjs';
import {importMidi} from '../project/midi-import.mjs';
import {renderMix,renderBlocks} from './mix.mjs';
import {feltNote} from './felt.mjs';

const event=(pitch=60,velocity=84)=>({start:0,duration:288,pitch,velocity});
const project=(note=event())=>({version:3,title:'Key test',ppq:480,bpm:120,bars:1,
  tracks:[{...rollTrack('felt'),events:[note]}]});
const rms=L=>Math.sqrt(L.reduce((sum,x)=>sum+x*x,0)/L.length);

test('the isolated felt model is self-contained and resets its state between notes',()=>{
  const bytes=Buffer.from(binary,'base64');
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)),[]);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),'c84b1c14bfb47c99d873f7060d698d670be7c759a74bdd48759deeb6cd6f0302');
  const quiet=feltNote(60,44,24000), snapshot=quiet.L.slice();
  const strong=feltNote(60,106,24000);
  assert(rms(strong.L)>rms(quiet.L));
  assert(rms(quiet.L.subarray(24000,26500))>1e-5);
  assert.deepEqual(quiet.L,snapshot);
  assert.deepEqual(feltNote(60,44,24000),quiet);
  for (const args of [[60,100,0],[60,100,88201],[60,100,1.5],[60,128,10],[60,0,10],
    [-1,80,10],[128,80,10],[NaN,80,10]]) assert.throws(()=>feltNote(...args),/gate/);
});

test('selecting the upright survives saving, MIDI, and pitches outside an 88-key range',()=>{
  const p=project(),copy=parseProject(serializeProject(p));
  const imported=importMidi(midiFile(copy)).project;
  assert.equal(imported.tracks[0].instrument,'felt');
  assert.equal(imported.tracks[0].program,0);
  const baseline=renderMix(p).left;
  assert.deepEqual(renderMix(copy).left,baseline);
  assert.deepEqual(renderMix(imported).left,baseline);
  for(const pitch of [0,21,108,127]){
    const pcm=renderMix(project(event(pitch))).left;
    assert(pcm.every(Number.isFinite));
    assert(rms(pcm)>.00001);
  }
  copy.tracks[0].instrument='epiano';
  assert.notDeepEqual(renderMix(copy).left,baseline);
});

test('pedal, bends, and held upright notes sound the same after a seek',()=>{
  const p=project();p.bars=3;
  p.tracks[0].controls=[{tick:0,controller:64,value:127},{tick:0,controller:BEND,value:9800},
    {tick:2010,controller:BEND,value:8192},{tick:3190,controller:64,value:0}];
  const all=[...renderBlocks(p)];
  const seek=[...renderBlocks(p,{startTick:1920})];
  assert(rms(all[1].left)>1e-4);
  assert.deepEqual(seek[0].left,all[1].left);
  assert.deepEqual(seek[0].right,all[1].right);
});
