import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {createProject,encodeMidi,history,parseProject,serializeProject,validateProject} from './index.mjs';
import {asRoll} from './roll.mjs';
import {trackSound} from '../audio/texel.mjs';
import {applyFactory,applyPatch,decodePatch,effectiveBankControls,effectivePatch,patchProject,readPatch} from './texel.mjs';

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

  const take=key=>({key,sampleRate:24000,
    channels:[Float32Array.from({length:30000},(_,i)=>.22*Math.sin(i*key/640)*Math.exp(-i/16800))]});

  test('instruments keep the roll, mixer, and MIDI while replacing a patch or a factory choice',async()=>{
    const keys=texel.fitInstrument([53,57,59].map(take),{method:'sample',sustain:true});
    for (const file of [keys,texel.movementExample(4),texel.movementExample(8)]) {
      const data=new Blob([JSON.stringify(file)]);
      const bank=await readPatch(data,options);
      const fresh=patchProject(bank,options);
      const event=fresh.tracks[0].events[0];
      assert.equal(event.pitch,file===keys?57:file.root);
      assert.ok(event.duration>0 && event.duration<fresh.bars*fresh.ppq*4);
      const start=asRoll(createProject(options)),track=start.tracks[0];
      track.controls=[{tick:1,controller:1,value:112}];
      track.transpose=-5;
      start.tracks[0]=applyPatch(track,custom(),options);
      const stack=history(start,options);
      const edit=stack.current;
      edit.tracks[0]=applyPatch(edit.tracks[0],bank,options);
      const saved=stack.push(edit),lane=saved.tracks[0];
      assert.deepEqual(lane,{...track,instrument:'texel',bank:file});
      assert.deepEqual(encodeMidi(saved),encodeMidi(start));
      assert.deepEqual(parseProject(serializeProject(saved,options),options),saved);
      assert.deepEqual(stack.undo(),start);
      assert.deepEqual(stack.redo(),saved);
      assert.equal(Object.hasOwn(applyFactory(lane,2,options),'bank'),false);
      assert.equal(Object.hasOwn(applyPatch(lane,custom(),options),'bank'),false);
      for (const change of [{patch:custom()},{instrument:'bass'},{bank:{...file,format:'TXI9'}}]) {
        const bad=stack.current;
        Object.assign(bad.tracks[0],change);
        assert.throws(()=>stack.push(bad));
        assert.deepEqual(stack.current,saved);
      }
    }
  });

  test('a VST3 carries the editable program and two host controls, outside the JSON bridge',async()=>{
    const controls={color:.18,motion:.91};
    for (const file of [texel.fitInstrument([take(60)],{method:'sample'}),texel.movementExample(10)]) {
      const data=texel.performancePreset(file,controls);
      assert.throws(()=>decodePatch(data,{...options,jsonOnly:true}),/JSON/);
      const loaded=await readPatch(new Blob([data]),options);
      const project=patchProject(loaded,options),lane=project.tracks[0];
      assert.deepEqual(lane.bank,file);
      assert.deepEqual([lane.color,lane.motion],[18,91]);
      assert.deepEqual(parseProject(serializeProject(project,options),options),project);
      assert.throws(()=>decodePatch(data.slice(0,-1),options));
      assert.throws(()=>applyPatch(lane,{...file,controls},options));
    }
  });

  test('a transfer keeps both full-precision controls separately from the editable bank',async()=>{
    const controls={color:Math.fround(.1217),motion:Math.fround(.9278)};
    for (const bank of [texel.fitInstrument([take(60)],{method:'sample'}),texel.movementExample(4)]) {
      const fresh=patchProject(bank,options,controls);
      const lane=parseProject(serializeProject(fresh,options),options).tracks[0];
      assert.deepEqual([lane.color,lane.motion],[12,93]);
      assert.deepEqual(lane.bank,bank);
      assert.deepEqual(effectiveBankControls(lane),controls);
      const engine=bank.format==='TXM1'?'createMovementEngine':'createInstrumentEngine';
      const hear=()=>trackSound(lane,{...texel,[engine]:(plan,rate,pair)=>pair}).create();
      assert.deepEqual(hear(),controls);
      const reopened=await readPatch(new Blob([texel.performancePreset(bank,controls)]),options);
      assert.deepEqual(applyPatch(lane,reopened,options),lane);
      lane.motion=34;
      assert.deepEqual(effectiveBankControls(lane),{color:controls.color,motion:.34});
      assert.deepEqual(hear(),{color:controls.color,motion:.34});
      lane.motion=93;
      assert.deepEqual(effectiveBankControls(lane),controls);
      for (const other of [applyFactory(lane,0,options),applyPatch(lane,custom(),options),applyPatch(lane,bank,options)])
        assert(!Object.hasOwn(other,'bankControls'));
    }
  });

  test('using an unchanged instrument keeps the imported precision behind a moved slider',()=>{
    const controls={color:Math.fround(.1217),motion:Math.fround(.9278)};
    for (const bank of [texel.fitInstrument([take(60)],{method:'sample'}),texel.movementExample(4)]) {
      const original=texel.performancePreset(bank,controls);
      const project=patchProject(decodePatch(original,options),options);
      project.tracks[0].motion=34;
      const lane=parseProject(serializeProject(project,options),options).tracks[0];
      const heard=effectiveBankControls(lane);
      const same=applyPatch(lane,structuredClone(bank),options,heard);
      assert.deepEqual(same.bankControls,controls);
      assert.deepEqual(same,lane);
      same.motion=93;
      assert.deepEqual(texel.performancePreset(same.bank,effectiveBankControls(same)),original);
      // A different program or a new import must use its own exact values.
      const changed=applyPatch(lane,{...bank,name:'New instrument'},options,heard);
      changed.motion=93;
      assert.deepEqual(effectiveBankControls(changed),{color:controls.color,motion:.93});
      const other={...heard,color:.1223};
      assert.deepEqual(effectiveBankControls(applyPatch(lane,bank,options,other)),other);
    }
  });

  test('the track accepts only a finite pair of normalized instrument controls',()=>{
    const bank=texel.movementExample(4);
    const ok={color:0,motion:1};
    const project=patchProject(bank,options,ok);
    assert.deepEqual([project.tracks[0].color,project.tracks[0].motion],[0,100]);
    assert.throws(()=>patchProject(custom(),options,ok));
    for (const bad of [null,[],{color:.4},{color:-.01,motion:0},{...ok,motion:1.01},
      {...ok,motion:NaN},{...ok,color:'1'},{...ok,unexpected:true}]) {
      assert.throws(()=>patchProject(bank,options,bad));
      project.tracks[0].bankControls=bad;
      assert.throws(()=>validateProject(project,options));
    }
    const p=patchProject(custom(),options);
    p.tracks[0].bankControls=ok;
    assert.throws(()=>validateProject(p,options));
  });

  test('large instruments preflight file type, length, interruption, and the complete project budget',async()=>{
    const bank=texel.fitInstrument([52,54,56,57,59,60].map(take),{method:'sample'});
    const large=new Blob([JSON.stringify(bank)]);
    assert.ok(large.size>1024*1024 && large.size<2097152);
    assert.deepEqual(await readPatch(large,options),bank);
    const ctrl=new AbortController();
    const pending=readPatch(large,{...options,signal:ctrl.signal});
    ctrl.abort();
    await assert.rejects(pending,{name:'AbortError'});
    for (const [size,mark] of [[24*1024*1024,'VST3'],[2097153,'{   '],[1500000,'TXL1']])
      await assert.rejects(readPatch({size,slice:()=>new Blob([mark]),arrayBuffer:assert.fail},options),RangeError);
    const project=createProject(options);
    project.tracks=project.tracks.map(t=>applyPatch(t,bank,options));
    assert.throws(()=>validateProject(project,options),/2 MiB/);
  });

  test('v3 keeps a held Texel pass and MIDI event data through factory and patch changes',()=>{
    const project=asRoll(patchProject({...texel.presets[53],mode:'note',root:29,time:1,duration:30},options));
    const track=project.tracks[0],event=track.events[0];
    assert.equal(event.pitch+track.transpose,29);
    assert.equal(event.duration,project.bars*project.ppq*4);
    assert.equal(track.hold,true);
    track.controls=[{tick:0,controller:7,value:96}];
    const factory=applyFactory(track,3,options);
    const selected=applyPatch(factory,custom(),options);
    assert.deepEqual(effectivePatch(selected,options),custom());
    assert.deepEqual(selected.events,[event]);
    assert.deepEqual(selected.controls,track.controls);
    project.tracks[0]=selected;
    assert.deepEqual(parseProject(serializeProject(project,options),options),project);
  });

  test('a fresh pattern plays the patch at its nearest key and accommodates a stretched pass',()=>{
    const p=patchProject({...texel.presets[53],mode:'note',root:29.1,time:1,duration:30},options);
    assert.equal(p.bars,60);
    assert.ok(p.tracks.every(t=>t.notes.length===60*16));
    assert.equal(p.tracks[0].notes[0]+p.tracks[0].transpose,29);
    assert.equal(p.tracks[0].hold,true);
    assert.deepEqual(parseProject(serializeProject(p,options),options),p);
    const hit=patchProject({...texel.presets[0],root:119},options);
    assert.equal(hit.tracks[0].transpose,12);
    assert.ok(!hit.tracks[0].hold);
    assert.equal(hit.version,1);
  });

  test('moving a texture into the grid keeps its recorded tuning',()=>{
    for (const root of [0,24,36,60,84,96,127]) {
      const patch={...texel.presets[4],root};
      const track=patchProject(patch,options).tracks[0];
      assert.equal(track.transpose,0);
      assert.equal(track.hold,true);
      assert.equal(track.notes[0],Math.max(36,Math.min(84,root)));
      assert.deepEqual(effectivePatch(track,options),patch);
    }
  });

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

  test('a four-track project keeps all detailed layers, MIDI holds, and fractional controls',async()=>{
    const p=createProject(options);
    const sounds=[43,53,45,48].map(i=>texel.presets[i]);
    for (const [i,patch] of sounds.entries()) {
      const txl=texel.encodePatch(patch);
      assert.equal(String.fromCharCode(...txl.slice(0,4)),'TXL2');
      const read=await readPatch(new Blob([txl]),options);
      const track=applyPatch(p.tracks[i],read,options);
      p.tracks[i]={...track,hold:true};
      await assert.rejects(readPatch(new Blob([txl.slice(0,-1)]),options));
    }
    const json=serializeProject(p,options);
    assert.ok(json.length>512*1024);
    const stack=history(parseProject(json,options),options);
    const edit=stack.current;
    delete edit.tracks[0].hold;
    stack.push(edit);
    const original=stack.undo();
    for (const [i,track] of original.tracks.entries()) {
      assert.equal(track.hold,true);
      assert.deepEqual(texel.vstPreset(effectivePatch(track,options)),texel.vstPreset(sounds[i]));
    }
    assert.ok(!stack.redo().tracks[0].hold);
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
    for (const index of [null,'2',-1,60,2.1]) assert.throws(()=>applyFactory(original,index,options));
    assert.throws(()=>effectivePatch({...original,color:101},options));
    assert.throws(()=>applyPatch(original,{...custom(),model:null},options));
    assert.deepEqual(original,before);
  });
}
