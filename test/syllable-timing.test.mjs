// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {timeSyllables,mouthTimeline} from '../src/voice.mjs';
import {renderLine} from '../src/voice-render.mjs';
import {plan} from '../vendor/voxel/plan.mjs';

const source=[[53,.26,'mi'],[53,.12,'-'],[null,.22,''],[53,.32,'sɑ']];
const clock=line=>plan(line).notes.map(({pitch,start,end})=>({pitch,start,end}));
test('advance consonants and delay vowels without retiming a pitch, rest, or held vowel',()=>{
  const line=timeSyllables(source,[{index:1,earlyMs:35,delayMs:65}]);
  assert.equal(source[3][2],'sɑ');
  assert.deepEqual(clock(line),clock(source));
  const forSymbol=(value,symbol)=>mouthTimeline(value).phones.find(p=>p.symbol===symbol).start;
  for(const [symbol,ms] of [['s',-35],['ɑ',65],['i',0]])
    assert(Math.abs((forSymbol(line,symbol)-forSymbol(source,symbol))*1000-ms)<1e-6);
  assert.equal(mouthTimeline(line).seconds,mouthTimeline(source).seconds);
  assert.deepEqual(timeSyllables(line,[{index:1}]),source);
  const pcm=renderLine(source), changed=renderLine(JSON.parse(JSON.stringify(line)));
  assert.equal(changed.length,pcm.length);
  assert(changed.every(Number.isFinite));
  assert.notDeepEqual(changed,pcm);
});

test('reused note tuples can receive independent syllable edits',()=>{
  const row=Object.freeze([55,.4,'ma']),line=[row,[null,.3,''],row];
  const edited=timeSyllables(line,[{index:1,earlyMs:35,delayMs:20}]);
  assert.deepEqual(edited[0],row);
  assert.deepEqual(edited[2][2],{ipa:'ma',earlyMs:35,delayMs:20});
  const pair=timeSyllables(line,[{index:0,delayMs:12},{index:1,earlyMs:16}]);
  assert.deepEqual(pair[0][2],{ipa:'ma',earlyMs:0,delayMs:12});
  assert.deepEqual(pair[2][2],{ipa:'ma',earlyMs:16,delayMs:0});
  assert.equal(line[0][2],'ma');
});

test('aggressive offsets preserve a nucleus even when sung syllables touch',()=>{
  const line=timeSyllables([[57,.04,'sɑ'],[57,.04,'sti'],[57,.04,'ɑ']],
    [0,1,2].map(index=>({index,delayMs:90,earlyMs:90})));
  const {phones}=mouthTimeline(line);
  for(let i=0;i<phones.length;i++){
    assert(phones[i].end>phones[i].start);
    if(i)assert(phones[i].start>=phones[i-1].end-1e-8);
  }
  assert.equal(phones.filter(p=>p.vowel).length,3);
});

test('reject unavailable, duplicated, fractional, and excessive requests',()=>{
  for (const changes of [[{index:2}],[{index:1},{index:1}],[{index:0,delayMs:1.5}],
    [{index:0,earlyMs:91}],[{index:0,earlyMs:-1}],[{index:0,delayMs:NaN}]])
    assert.throws(()=>timeSyllables(source,changes));
  assert.throws(()=>mouthTimeline([[59,.5,{ipa:'-',earlyMs:0,delayMs:0}]]));
});
