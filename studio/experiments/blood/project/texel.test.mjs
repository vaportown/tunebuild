import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {createProject,history,parseProject,serializeProject} from './index.mjs';
import {applyFactory,applyPatch,effectivePatch,readPatch} from './texel.mjs';

const lane=()=>({...createProject().tracks[0],level:35,transpose:-7,muted:true});

test('a missing Texel engine rejects files, factory changes, and patch assignments',async()=>{
  await assert.rejects(readPatch(new Blob(['TXL1'])),/Texel/);
  assert.throws(()=>applyFactory(lane(),0),/Texel/);
  assert.throws(()=>applyPatch(lane(),{}),/Texel/);
  assert.throws(()=>effectivePatch(lane()),/Texel/);
});

test('file limits and interrupted reads fail before calling the decoder',async()=>{
  const texel={decodePatch:assert.fail,readPreset:assert.fail};
  for (const size of [NaN,-1,0,3,1024*1024+1]) {
    await assert.rejects(readPatch({size,arrayBuffer:assert.fail},{texel}),RangeError);
  }
  await assert.rejects(readPatch({size:10,arrayBuffer:()=>new ArrayBuffer(9)},{texel}),/Incomplete/);
  await assert.rejects(readPatch(new Blob(['RIFF']),{texel}),/Texel/);
  const controller=new AbortController();
  const opts={texel,signal:controller.signal};
  const pending=readPatch(new Blob(['TXL1']),opts);
  controller.abort();
  await assert.rejects(pending,{name:'AbortError'});
  await assert.rejects(readPatch({size:24,arrayBuffer:assert.fail},opts),{name:'AbortError'});
});

const texelModule='tunebuild/texel';
if (texelModule) {
  const texel=await import(texelModule==='tunebuild/texel'?texelModule:pathToFileURL(texelModule));
  const options={texel};
  const custom=()=>texel.validatePatch({...texel.presets[0],name:'Studio control',
    color:.183,motion:.747,level:.625,tune:.25});

  test('a Texel web download loads as a patch and rejects malformed data or a project',async()=>{
    const patch=custom();
    assert.deepEqual(await readPatch(new Blob([JSON.stringify(patch)]),options),patch);
    for (const text of ['{oops}',JSON.stringify(createProject()),JSON.stringify({...patch,model:null})])
      await assert.rejects(readPatch(new Blob([text]),options));
  });

  test('TXL1 and VST3 use the same validated public patch',async()=>{
    const patch=custom();
    for (const bytes of [texel.encodePatch(patch),texel.vstPreset(patch)]) {
      const read=await readPatch(new Blob([bytes]),options);
      assert.deepEqual(read,patch);
      assert.deepEqual(texel.encodePatch(read),texel.encodePatch(patch));
      await assert.rejects(readPatch(new Blob([bytes.slice(0,-1)]),options),/Texel/);
    }
    const component=texel.encodePatch(patch);
    component[100]^=1;
    await assert.rejects(readPatch(new Blob([component]),options),/Texel/);
    const foreign=texel.vstPreset(patch);
    foreign[8]=90;
    await assert.rejects(readPatch(new Blob([foreign]),options),/Texel/);
    const link=texel.encodePatch({...patch,name:'https://example.org'});
    await assert.rejects(readPatch(new Blob([link]),options),/patch name/);
  });

  test('an untouched TXL1 keeps fractional controls in the exported VST3 component',async()=>{
    const patch=custom();
    const txl=texel.encodePatch(patch);
    const sound=await readPatch(new Blob([txl]),options);
    const track=applyPatch(lane(),sound,options);
    const preset=texel.vstPreset(effectivePatch(track,options));
    assert.deepEqual(texel.encodePatch(texel.readPreset(preset)),txl);
    const color=effectivePatch({...track,color:39},options);
    assert.equal(color.color,Math.fround(.39));
    assert.equal(color.motion,patch.motion);
    const motion=effectivePatch({...track,motion:0},options);
    assert.equal(motion.color,patch.color);
    assert.equal(motion.motion,0);
  });

  test('a custom patch survives history and export while level and transpose stay in the lane',()=>{
    const initial=createProject(options);
    initial.tracks[0]=lane();
    const stack=history(initial,options);
    const patch=custom();
    const next=stack.current;
    next.tracks[0]=applyPatch(next.tracks[0],patch,options);
    const loaded=stack.push(next).tracks[0];
    assert.deepEqual(loaded,{...lane(),instrument:'texel',color:18,motion:75,patch});
    assert.notEqual(next.tracks[0].patch.model.weights,patch.model.weights);
    assert.equal(initial.tracks[0].instrument,'epiano');
    const saved=serializeProject(stack.current,options);
    assert.deepEqual(parseProject(saved,options).tracks[0],loaded);
    const edited=stack.current;
    edited.tracks[0].color=80;
    edited.tracks[0].motion=11;
    const laneAfter=stack.push(edited).tracks[0];
    const changed=effectivePatch(laneAfter,options);
    assert.deepEqual(changed,texel.validatePatch({...patch,color:.8,motion:.11}));
    assert.deepEqual(texel.readPreset(texel.vstPreset(changed)),changed);
    assert.deepEqual(laneAfter.patch,patch);
    assert.deepEqual(stack.undo().tracks[0],loaded);
    assert.deepEqual(stack.undo(),initial);
  });

  test('factory selection discards only the custom override and never mutates its input',()=>{
    const original=applyPatch(lane(),custom(),options);
    const before=structuredClone(original);
    for (const [index,patch] of texel.presets.entries()) {
      const selected=applyFactory(original,index,options);
      assert.deepEqual(selected,{...lane(),instrument:'texel',preset:index,
        color:Math.round(patch.color*100),motion:Math.round(patch.motion*100)});
      assert.notEqual(selected.notes,original.notes);
      assert.equal(Object.hasOwn(selected,'patch'),false);
      assert.deepEqual(effectivePatch(selected,options),texel.validatePatch(patch));
    }
    for (const index of [null,'2',-1,6,2.1]) assert.throws(()=>applyFactory(original,index,options));
    assert.throws(()=>effectivePatch({...original,color:101},options));
    assert.throws(()=>applyPatch(original,{...custom(),model:null},options));
    assert.deepEqual(original,before);
  });
}
