// Run the same pointer, sound, and file checks on each generated HTML file.
// The browser stays offline and no speaker output reaches the audio device.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium,webkit} from 'playwright-core';
import {launchPlayback,meterInstrument} from '../../tests/playback-browser.mjs';
import {createProject,encodeMidi} from './project/index.mjs';
import {importMidi} from './project/midi-import.mjs';

function capturePlayback() {
  window.renders=[];
  const proto=AudioBufferSourceNode.prototype;
  const {start,stop}=proto;
  const sources=new WeakMap();
  proto.start=function(...args) {
    this.disconnect();
    const b=this.buffer;
    if (b.sampleRate!==44100 || b.numberOfChannels!==2) throw Error('Invalid stereo buffer.');
    const channels=[0,1].map(i=>b.getChannelData(i).slice());
    const render={channels,loop:this.loop,stopped:false,when:args[0]};
    sources.set(this,render);
    window.renders.push(render);
    return start.apply(this,args);
  };
  proto.stop=function(...args) {
    const render=sources.get(this);
    if (render) render.stopped=true;
    return stop.apply(this,args);
  };

  // Delay one completed render until an edit has invalidated it. Deliver the
  // actual worker message after the edit, independent of browser timing.
  window.Worker=class extends Worker {
    constructor(...args) {
      super(...args);
      this.addEventListener('message',event=>{
        if (!window.holdNext) return;
        window.holdNext=false;
        event.stopImmediatePropagation();
        window.releaseReply=()=>this.dispatchEvent(new MessageEvent('message',{data:event.data}));
      });
    }
  };
}

async function checkLayout(page) {
  const overflow=await page.evaluate(()=>{
    const surface=document.getElementById('surface').getBoundingClientRect();
    const controls=[...document.querySelectorAll('#access button')];
    const outside=controls.filter(button=>{
      const r=button.getBoundingClientRect();
      return r.left<surface.left-1 || r.right>surface.right+1 ||
        r.top<surface.top-1 || r.bottom>surface.bottom+1;
    });
    const opaque=controls.filter(b=>!['transparent','rgba(0, 0, 0, 0)'].includes(getComputedStyle(b).backgroundColor));
    return {width:document.documentElement.scrollWidth-innerWidth,
      outside:outside.map(b=>b.ariaLabel),opaque:opaque.map(b=>b.ariaLabel)};
  });
  assert.deepEqual(overflow,{width:0,outside:[],opaque:[]});
}

async function download(page,id) {
  const [file]=await Promise.all([page.waitForEvent('download'),page.click(id)]);
  try { return await readFile(await file.path()); }
  finally { await file.delete(); }
}

async function confirmReplacement(page,action,discard) {
  const dialog=page.waitForEvent('dialog').then(async d=>{
    assert.equal(d.type(),'confirm');
    assert.match(d.message(),/unsaved edits/);
    if (discard) await d.accept();
    else await d.dismiss();
  });
  await Promise.all([dialog,action()]);
}

async function checkMidiDrop(page,snapshot,midi) {
  // Compare a dropped file with the same bytes imported through the picker.
  const picked=await snapshot();
  await page.click('#copy-bar');
  const edited=await snapshot();
  assert.equal(edited.bars,3);
  async function drop(kind='one') {
    const prevented=await page.evaluate(({bytes,kind})=>{
      const dataTransfer=new DataTransfer();
      if (kind==='text') dataTransfer.setData('text/plain','Studio');
      else {
        const data=new Uint8Array(kind==='truncated'?bytes.slice(0,5):bytes);
        for (let i=0;i<(kind==='multiple'?2:1);i++)
          dataTransfer.items.add(new File([data],'Part'+i+'.mid',{type:'audio/midi'}));
      }
      const target=document.getElementById(kind==='text'?'title':'surface');
      return ['dragover','drop'].map(name=>!target.dispatchEvent(
        new DragEvent(name,{dataTransfer,bubbles:true,cancelable:true})));
    },{bytes:[...midi],kind});
    assert.deepEqual(prevented,kind==='text'?[false,false]:[true,true]);
  }
  await drop('text');
  await drop('multiple');
  assert.match(await page.textContent('#error'),/one MIDI file/);
  await drop('truncated');
  await page.waitForFunction(()=>/Standard MIDI File/.test(document.getElementById('error').textContent));
  assert.deepEqual(await snapshot(),edited);
  await confirmReplacement(page,()=>drop(),false);
  assert.deepEqual(await snapshot(),edited);
  assert.ok(await page.isEnabled('#undo'));
  await confirmReplacement(page,()=>drop(),true);
  await page.waitForFunction(()=>tuneStudio.snapshot().bars===2);
  assert.deepEqual(await snapshot(),picked);
  assert.equal(await page.textContent('#error'),'');
  assert.ok(await page.isDisabled('#undo'));
  assert.ok(await page.evaluate(()=>tuneStudio.dirty()));
}

async function arrangement(page,snapshot,click) {
  const one=await snapshot();
  await page.click('#insert-bar');
  const two=await snapshot();
  assert.equal(two.bars,2);
  assert.equal(two.version,3);
  assert.equal(await page.inputValue('#bar'),'1');
  assert.ok(two.tracks.every(t=>t.events.every(n=>n.start<two.ppq*4)));
  await page.click('#previous-bar');
  await page.click('#copy-bar');
  const three=await snapshot();
  assert.equal(three.bars,3);
  assert.deepEqual(three.tracks[3].events[1],{...one.tracks[3].events[0],start:one.ppq*4});
  await page.click('#undo');
  assert.deepEqual(await snapshot(),two);
  await page.click('#redo');
  assert.deepEqual(await snapshot(),three);
  await page.click('#next-bar');
  await click('Track 4 step 1');
  assert.deepEqual((await snapshot()).tracks[3].events[2],{...one.tracks[3].events[0],start:one.ppq*8});
  await page.click('#clear');
  assert.deepEqual(await snapshot(),three);
  await page.selectOption('#bar','1');
  await page.click('#delete-bar');
  assert.deepEqual(await snapshot(),two);
  await page.getByRole('button',{name:'Go to bar 1',exact:true}).click();
  await page.fill('#bpm','137');
  await page.locator('#bpm').blur();
  const project=await snapshot();
  await checkLayout(page);

  // The first two bars and loop pickup have different sample offsets. A
  // second start at a rounded nominal length would drift with each repeat.
  const n=await page.evaluate(()=>renders.length);
  await page.click('#play');
  await page.waitForFunction(n=>renders.length>=n+3 || document.getElementById('error').textContent,n);
  assert.equal(await page.textContent('#error'),'');
  const scheduled=await page.evaluate(n=>renders.slice(n,n+3).map(r=>({
    frames:r.channels[0].length,offset:Math.round((r.when-renders[n].when)*44100),
  })),n);
  assert.deepEqual(scheduled,[{frames:77255,offset:0},{frames:77256,offset:77255},{frames:77255,offset:154511}]);
  await page.click('#loop');
  assert.ok(await page.evaluate(n=>renders[n+2].stopped,n));
  await page.waitForFunction(()=>document.getElementById('bar').value==='1');
  await page.click('#play');
  assert.ok(await page.evaluate(n=>renders[n+1].stopped,n));
  const saved=await download(page,'#save');
  assert.deepEqual(JSON.parse(saved),project);
  await page.click('#confirm-copy');
  const midi=await download(page,'#midi');
  assert.deepEqual(midi,Buffer.from(encodeMidi(project)));
  const wav=await download(page,'#wav');
  assert.equal(wav.length,44+154511*4);
  assert.equal(wav.readUInt32LE(40),154511*4);

  await page.click('#new');
  await page.setInputFiles('#project-file',{name:'Long.tune.json',mimeType:'application/json',buffer:saved});
  await page.waitForFunction(()=>tuneStudio.snapshot().bars===2);
  assert.deepEqual(await snapshot(),project);
  await page.setInputFiles('#midi-file',{name:'Control.mid',mimeType:'audio/midi',buffer:midi});
  await page.waitForFunction(()=>tuneStudio.dirty() || document.getElementById('error').textContent);
  assert.equal(await page.textContent('#error'),'');
  assert.equal((await snapshot()).bars,2);
  assert.match(await page.textContent('#midi-detail'),/Imported 1 note/);
  assert.equal(await page.textContent('#storage'),'Unsaved edits');
  await checkMidiDrop(page,snapshot,midi);
  assert.ok(await page.evaluate(()=>tuneStudio.command('nextBar')));
  assert.ok(await page.evaluate(()=>tuneStudio.noteOn(60,100,0)));
  const entered=p=>p.tracks[0].events.some(n=>n.start===p.ppq*4&&n.pitch===60&&n.velocity===100);
  assert.ok(entered(await snapshot()));
  assert.ok(await page.evaluate(()=>tuneStudio.command('undo')));
  assert.ok(!entered(await snapshot()));
  assert.ok(await page.evaluate(p=>tuneStudio.load(p) && !tuneStudio.dirty(),project));
  assert.ok(await page.evaluate(()=>tuneStudio.recovered() && tuneStudio.dirty()));
  await page.click('#pattern-mode');
  await checkLayout(page);
}

async function checkTimeline(page,snapshot,initial) {
  // An old file opens as an editable tick timeline. Changing views or
  // migrating the document alone must not mark it as a user edit.
  assert.ok(await page.evaluate(p=>tuneStudio.load(p)&&!tuneStudio.dirty(),createProject()));
  assert.deepEqual((await snapshot()).tracks[0].events,[{start:0,duration:120,pitch:60,velocity:100}]);
  await page.click('#edit-labels');
  await page.fill('#label-text','<b>unsafe</b>');
  await page.click('#label-apply');
  assert.ok(await page.isVisible('#label-error'));
  assert.equal((await snapshot()).sections,undefined);
  await page.fill('#label-text','Verse A');
  await page.click('#label-apply');
  assert.equal(await page.textContent('#sections button'),'Verse A');
  await page.click('#tracks-mode');
  await page.click('#edit-labels');
  await page.selectOption('#label-kind','lyrics');
  await page.selectOption('#label-track','0');
  await page.fill('#label-tick','189');
  await page.fill('#label-text','試作 & test');
  await page.click('#label-apply');
  assert.equal(await page.textContent('#lyrics button'),'試作 & test');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.click('#lyrics button');
  await page.fill('#label-tick','191');
  await page.click('#label-apply');
  const edited=await snapshot();
  assert.deepEqual(edited.lyrics,[{tick:191,text:'試作 & test',track:0}]);
  await page.click('#roll-mode');
  await page.click('#sections button');
  await page.click('#label-delete');
  assert.ok(await page.isHidden('#sections'));
  await page.click('#undo');
  assert.deepEqual(await snapshot(),edited);
  const {project}=importMidi(await download(page,'#midi'));
  assert.deepEqual(project.sections,edited.sections);
  assert.deepEqual(project.lyrics,edited.lyrics);
  const saved=await download(page,'#save');
  assert.deepEqual(JSON.parse(saved),edited);
  await page.click('#confirm-copy');
  await page.click('#new');
  assert.ok(await page.isHidden('#timed-text'));
  await page.setInputFiles('#project-file',{name:'Words.tune.json',mimeType:'application/json',buffer:saved});
  await page.locator('#lyrics button').waitFor({state:'visible'});
  assert.deepEqual(await snapshot(),edited);
  assert.ok(await page.evaluate(p=>tuneStudio.load(p),initial));
}

async function checkFractionalStart(page,snapshot,initial) {
  const input={...initial,bars:5,bpm:126,tempos:[{tick:0,micros:475248}]};
  const midi=Buffer.from(encodeMidi(input));
  await page.setInputFiles('#midi-file',{name:'Tempo.mid',mimeType:'audio/midi',buffer:midi});
  await page.waitForFunction(()=>tuneStudio.dirty() || document.getElementById('error').textContent);
  assert.equal(await page.textContent('#error'),'');
  const start=page.locator('#bpm');
  assert.equal(await start.inputValue(),'126.25');
  await page.click('#edit-timing');
  assert.equal(await page.inputValue('#timing-bpm'),'126.25');
  await page.click('#timing-apply');
  await start.fill('24.493015');
  await start.blur();
  assert.equal(await start.inputValue(),'24.493015');
  assert.ok(await start.evaluate(field=>field.checkValidity()));
  assert.equal((await snapshot()).tempos[0].micros,2449678);
  await checkLayout(page);
  await page.click('#undo');
  assert.equal(await start.inputValue(),'126.25');
  await start.fill('126');
  await start.blur();
  // A trailing decimal point has the same numeric value as the current
  // tempo. Repainting the input here would erase it before the next key.
  await start.focus();
  await start.selectText();
  await start.pressSequentially('126.25');
  await start.press('Enter');
  assert.equal(await start.inputValue(),'126.25');
  assert.deepEqual((await snapshot()).tempos,input.tempos);
  const saved=await download(page,'#save');
  await page.click('#confirm-copy');
  await page.click('#new');
  await page.setInputFiles('#project-file',{name:'Tempo.tune.json',mimeType:'application/json',buffer:saved});
  await page.waitForFunction(()=>tuneStudio.snapshot().bars===5);
  assert.equal(await start.inputValue(),'126.25');
  assert.deepEqual((await snapshot()).tempos,input.tempos);
  assert.equal((await download(page,'#midi')).readUIntBE(26,3),475248);
  // Using 126.25 bpm in place of the MIDI clock loses one frame in five bars.
  assert.equal((await download(page,'#wav')).length,44+419169*4);
  assert.ok(await page.evaluate(p=>tuneStudio.load(p),initial));
}

async function checkTiming(page,snapshot,initial) {
  // Two isolated percussion clicks repeat one quarter note apart. Only
  // the tempo changes. The audio and WAV must double the spacing in bar 2.
  const track={...initial.tracks[2],channel:9,level:100,
    events:[0,480,1920,2400].map(start=>({start,pitch:42,duration:1,velocity:100}))};
  const input={...initial,bars:2,tracks:[track],tempos:[{tick:0,micros:500000},{tick:1920,micros:1000000}]};
  const midi=Buffer.from(encodeMidi(input));
  await page.setInputFiles('#midi-file',{name:'Clock.mid',mimeType:'audio/midi',buffer:midi});
  await page.locator('#tempos button').first().waitFor();
  const original=await snapshot();
  assert.deepEqual(original.tempos,input.tempos);
  assert.equal(await page.textContent('#duration'),'0:06');
  assert.deepEqual(await download(page,'#midi'),midi);
  const wav=await download(page,'#wav');
  assert.equal(wav.length,44+6*44100*4);
  function peak(seconds) {
    const start=44+Math.round(seconds*44100)*4;
    let amplitude=0;
    for (let i=start;i<start+4096;i+=4) amplitude=Math.max(amplitude,Math.abs(wav.readInt16LE(i)));
    return amplitude;
  }
  for (const at of [0,.5,2,3]) assert.ok(peak(at)>25,'Missing impulse at '+at+' s');
  assert.ok(peak(2.5)<4,'Tempo did not change for the second impulse pair');
  await page.click('#edit-timing');
  await page.selectOption('#timing-kind','meters');
  await page.fill('#timing-numerator','3');
  await page.click('#timing-apply');
  await page.click('#tracks-mode');
  await page.locator('#piano').press('ArrowRight');
  assert.equal(await page.inputValue('#bar'),'1');
  await page.click('#edit-timing');
  await page.selectOption('#timing-kind','meters');
  await page.click('#timing-add');
  assert.equal(await page.inputValue('#timing-tick'),'1440');
  await page.fill('#timing-numerator','7');
  await page.selectOption('#timing-denominator','8');
  assert.ok(await page.evaluate(()=>{
    const dialog=document.querySelector('#timing-editor');
    return dialog.scrollWidth<=dialog.clientWidth && document.documentElement.scrollWidth<=innerWidth;
  }));
  await page.click('#timing-apply');
  await page.click('#fit');
  assert.deepEqual(await page.locator('#meters button').allTextContents(),['3/4','7/8']);
  await page.locator('#tempos button').last().click();
  await page.fill('#timing-tick','0');
  await page.click('#timing-apply');
  assert.ok(await page.isVisible('#timing-error'));
  await page.fill('#timing-tick','1440');
  await page.click('#timing-apply');
  assert.equal(await page.textContent('#duration'),'0:05');
  const edited=await snapshot();
  assert.deepEqual(edited.tracks,original.tracks);
  assert.deepEqual(edited.meters,[{tick:0,numerator:3,denominator:4},{tick:1440,numerator:7,denominator:8}]);
  assert.equal(edited.tempos[1].tick,1440);
  assert.deepEqual(importMidi(await download(page,'#midi')).project,edited);
  assert.deepEqual(JSON.parse(await download(page,'#save')),edited);
  await page.click('#confirm-copy');
  await page.click('#loop-bar');
  const count=await page.evaluate(()=>renders.length);
  await page.click('#play');
  await page.waitForFunction(n=>renders.length>n||document.getElementById('error').textContent,count);
  assert.equal(await page.textContent('#error'),'');
  assert.deepEqual(await page.evaluate(n=>[renders[n].loop,renders[n].channels[0].length],count),[true,154350]);
  await page.click('#play');
  await page.click('#loop-bar');
  await page.click('#roll-mode');
  await page.click('#edit-timing');
  await page.click('#timing-delete');
  assert.equal((await snapshot()).tempos.length,1);
  await page.click('#undo');
  assert.deepEqual(await snapshot(),edited);
  // The Apple document host opens the same bytes via its in-memory bridge.
  const handoff=Buffer.from(encodeMidi(edited)).toString('base64');
  assert.ok(await page.evaluate(value=>tuneStudio.importMidi(value),handoff));
  assert.deepEqual(await snapshot(),edited);
  assert.ok(await page.evaluate(()=>tuneStudio.command('nextBar') && tuneStudio.noteOn(42,74,9)));
  assert.ok((await snapshot()).tracks[0].events.some(e=>e.start===1440 && e.velocity===74));
  assert.ok(await page.evaluate(()=>tuneStudio.command('undo')));
  assert.deepEqual(await snapshot(),edited);
  assert.ok(await page.evaluate(p=>tuneStudio.load(p),initial));
}

async function checkRoll(page,snapshot,initial) {
  const canvas=page.locator('#piano');
  assert.ok(await canvas.isVisible());
  assert.equal(await page.getAttribute('#roll-mode','aria-pressed'),'true');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.locator('#lanes .focus-track').nth(1).click();
  assert.equal(await page.inputValue('#instrument-choice'),'bass');
  assert.equal(await page.locator('#lanes .current span').textContent(),'Bass');
  await page.locator('#lanes .focus-track').first().click();
  assert.deepEqual(await snapshot(),initial);
  await canvas.scrollIntoViewIfNeeded();
  const r=await canvas.boundingBox();
  const small=r.width<440,left=small?43:61,row=small?17:18;
  const x=part=>r.x+left+(r.width-left)*part, y=r.y+38+row*4.5;
  const drag=async(a,b,c,d)=>{
    await page.mouse.move(a,b);await page.mouse.down();
    await page.mouse.move(c,d,{steps:4});await page.mouse.up();
  };
  // Draw a half-beat note, drag it, resize it and change its velocity.
  await drag(x(.25),y,x(.375),y);
  const drawn=await snapshot();
  assert.equal(drawn.version,3);
  const note=drawn.tracks[0].events[1];
  assert.equal(note.start,480);
  assert.equal(note.duration,240);
  await drag(x(.28),y,x(.53),y-row);
  const moved=(await snapshot()).tracks[0].events[1];
  assert.deepEqual(moved,{...note,start:960,pitch:note.pitch+1});
  await drag(x(.625)-4,y-row,x(.75)-4,y-row);
  assert.equal((await snapshot()).tracks[0].events[1].duration,480);
  await page.mouse.click(x(.5)+1,r.y+r.height-21);
  const velocity=(await snapshot()).tracks[0].events[1].velocity;
  assert.ok(velocity>0 && velocity<50);
  const before=await snapshot();
  await page.mouse.move(x(.56),y-row);await page.mouse.down();
  await page.mouse.move(x(.65),y);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.deepEqual(await snapshot(),before);
  await page.mouse.click(x(.5),y+row);
  await page.keyboard.down('Shift');
  await page.mouse.click(x(.56),y-row);
  await page.keyboard.up('Shift');
  await page.keyboard.press('ArrowUp');
  const together=await snapshot();
  assert.equal(together.tracks[0].events[1].pitch,note.pitch+2);
  assert.equal(together.tracks[0].events[2].pitch,note.pitch);
  await page.selectOption('#expression','10');
  await canvas.scrollIntoViewIfNeeded();
  const b=await canvas.boundingBox();
  await page.mouse.click(x(.25),b.y+b.height-38);
  const project=await snapshot();
  assert.equal(project.tracks[0].controls[0].controller,10);
  assert.equal(project.tracks[0].controls[0].tick,480);
  await page.click('#undo');
  assert.deepEqual(await snapshot(),together);
  await page.click('#redo');
  assert.deepEqual(await snapshot(),project);
  await page.click('#pattern-mode');
  await checkLayout(page);
  await page.click('#roll-mode');
  assert.deepEqual(await snapshot(),project);
  await page.click('#tracks-mode');
  await canvas.scrollIntoViewIfNeeded();
  const lanes=await canvas.boundingBox(),band=(lanes.height-38)/4;
  await page.mouse.click(lanes.x+15,lanes.y+38+1.5*band);
  assert.equal(await page.inputValue('#instrument-choice'),'bass');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.inputValue('#instrument-choice'),'epiano');
  await page.keyboard.press('Enter');
  assert.equal(await page.getAttribute('#roll-mode','aria-pressed'),'true');
  assert.deepEqual(await snapshot(),project);
  await page.click('#add-track');
  assert.equal((await snapshot()).tracks.length,5);
  assert.ok(await page.evaluate(()=>tuneStudio.noteOn(109,41,2)));
  const event=(await snapshot()).tracks[4].events[0];
  assert.deepEqual([event.pitch,event.velocity],[109,41]);
  await page.click('#undo');await page.click('#undo');
  assert.deepEqual(await snapshot(),project);
  await page.click('#zoom-in');
  await page.click('#loop-window');
  const count=await page.evaluate(()=>renders.length);
  await page.click('#play');
  await page.waitForFunction(n=>renders.length>n||document.getElementById('error').textContent,count);
  assert.equal(await page.textContent('#error'),'');
  assert.equal(await page.evaluate(i=>renders[i].channels[0].length,count),44100);
  await page.click('#play');
  await page.click('#loop-window');
  await page.click('#fit');
  assert.deepEqual(await download(page,'#midi'),Buffer.from(encodeMidi(project)));
  assert.equal((await download(page,'#wav')).length,44+88200*4);
  const saved=await download(page,'#save');
  assert.deepEqual(JSON.parse(saved),project);
  await page.click('#confirm-copy');
  await page.click('#new');
  await page.setInputFiles('#project-file',{name:'Edit.tune.json',mimeType:'application/json',buffer:saved});
  await page.waitForFunction(()=>tuneStudio.snapshot().tracks[0].controls?.length===1);
  assert.deepEqual(await snapshot(),project);
  assert.ok(await page.evaluate(p=>tuneStudio.load(p),initial));
  await page.selectOption('#expression','-1');
  await page.click('#pattern-mode');
}

async function checkInstrument(page,snapshot,initial) {
  const maker=page.locator('texel-maker');
  const field=id=>maker.locator('#'+id);
  const done=async()=>{
    await maker.locator('dialog').waitFor();
    await field('cancel').waitFor({state:'hidden',timeout:60000});
    assert.equal(await field('notice').getAttribute('data-error'),null,await field('notice').textContent());
  };
  await page.click('#build-instrument');
  await done();
  await field('mode').selectOption('phase');
  await done();
  await field('play').click();
  await page.waitForFunction(()=>window.testPlayback());
  await field('stop').click();
  // Cancel before the worker can answer and compare again in the same dialog.
  await maker.evaluate(el=>{
    const s=el.shadowRoot;
    s.getElementById('mix').click();
    s.getElementById('cancel').click();
  });
  assert.match(await field('notice').textContent(),/Canceled/);
  assert.deepEqual(await snapshot(),initial);
  await field('mix').click();
  await done();
  assert.equal(await field('players').locator('button').count(),2);
  await field('apply').click();
  await maker.locator('dialog').waitFor({state:'hidden'});
  const edited=await snapshot();
  assert.equal(edited.tracks[0].bank.mode,'phase');
  assert.deepEqual(edited.tracks[0].events,initial.tracks[0].events);
  const preset=await download(page,'#preset');
  assert.equal(preset.toString('ascii',48,52),'TXP1');
  assert.deepEqual(JSON.parse(await download(page,'#save')),edited);
  await page.click('#undo');
  assert.deepEqual(await snapshot(),initial);
  // Reopen a track with more precision than the two sliders can display.
  const exact=structuredClone(edited);
  const bankControls={color:Math.fround(.1217),motion:Math.fround(.9278)};
  Object.assign(exact.tracks[0],{color:12,motion:93,bankControls});
  assert.equal(await page.evaluate(p=>tuneStudio.load(p),exact),true);
  const bytes=await download(page,'#preset');
  assert.notDeepEqual(bytes,preset);
  await page.click('#build-instrument');
  await done();
  assert.match(await field('mixer').textContent(),/Color 12\.17%/);
  await field('apply').click();
  await maker.locator('dialog').waitFor({state:'hidden'});
  assert.deepEqual(await snapshot(),exact);
  assert.deepEqual(await download(page,'#preset'),bytes);
  const moved=structuredClone(exact);
  moved.tracks[0].motion=34;
  assert.equal(await page.evaluate(p=>tuneStudio.load(p),moved),true);
  // Interrupt opening the new target before the worker can reply. The old
  // draft must not become a replacement for the newly selected track.
  assert.ok(await maker.evaluate(el=>{
    document.getElementById('build-instrument').click();
    const cancel=el.shadowRoot.getElementById('cancel');
    if (cancel.hidden) return false;
    cancel.click();
    return true;
  }));
  await maker.locator('dialog').waitFor({state:'hidden',timeout:2000});
  assert.deepEqual(await snapshot(),moved);
  await page.click('#build-instrument');
  await done();
  assert.match(await field('mixer').textContent(),/Motion 34%/);
  await field('apply').click();
  await maker.locator('dialog').waitFor({state:'hidden'});
  assert.deepEqual((await snapshot()).tracks[0].bankControls,bankControls);
  assert.equal(await page.evaluate(()=>tuneStudio.dirty()),false);
  assert.ok(await page.isDisabled('#undo'));
  await page.locator('#roll-motion').fill('93');
  await page.locator('#roll-motion').press('Tab');
  assert.deepEqual(await download(page,'#preset'),bytes);
  assert.equal(await page.evaluate(p=>tuneStudio.load(p),initial),true);
  await page.setInputFiles('#patch-file',{name:'Recall.vstpreset',mimeType:'application/octet-stream',buffer:bytes});
  await page.waitForFunction(()=>tuneStudio.snapshot().tracks[0].bankControls?.motion===Math.fround(.9278));
  assert.deepEqual(JSON.parse(await download(page,'#save')),exact);
  assert.equal(await page.evaluate(p=>tuneStudio.load(p),initial),true);
}

async function studio(page,url,width) {
  const errors=[];
  page.setDefaultTimeout(10000);
  page.on('pageerror',err=>errors.push(err.message));
  page.on('request',request=>{
    if (!/^(file|blob|data):/.test(request.url())) errors.push('Network request '+request.url());
  });
  await page.addInitScript(meterInstrument);
  await page.addInitScript(capturePlayback);
  await page.goto(url);
  await page.waitForFunction(()=>window.tuneStudio && document.querySelector('#access button') ||
    document.querySelector('#error').textContent);
  assert.equal(await page.textContent('#error'),'');
  const snapshot=()=>page.evaluate(()=>tuneStudio.snapshot());
  const initial=await snapshot();
  const texel=initial.tracks[3].instrument==='texel';
  assert.equal(initial.version,3);
  assert.equal(initial.tracks[0].events[0].pitch,60);
  assert.equal(await page.locator('#instrument-choice option[value=texel]').count(),Number(texel));
  assert.equal(await page.isVisible('#build-instrument'),texel);
  if (texel) await checkInstrument(page,snapshot,initial);
  await checkTimeline(page,snapshot,initial);
  await checkFractionalStart(page,snapshot,initial);
  await checkTiming(page,snapshot,initial);
  await checkRoll(page,snapshot,initial);
  await checkLayout(page);

  // The pinned Blood host positions transparent buttons over its canvas.
  // Move a pointer to the actual control for both button and slider tests.
  async function box(name) {
    const button=page.locator('#access').getByRole('button',{name,exact:true});
    await button.scrollIntoViewIfNeeded();
    const b=await button.boundingBox();
    assert.ok(b && b.width>0 && b.x>=0 && b.x+b.width<=width+1,name);
    return b;
  }
  async function click(name) {
    const b=await box(name);
    await page.mouse.click(b.x+b.width/2,b.y+b.height/2);
  }
  async function play(id) {
    const n=await page.evaluate(()=>{tuneStudio.stop();return renders.length;});
    await page.click(id);
    await page.waitForFunction(n=>renders.length>n || document.querySelector('#error').textContent,n);
    assert.equal(await page.textContent('#error'),'');
    const frames=id==='#play'?88200:Math.round(.125*44100)+Math.round(.35*44100);
    assert.ok(await page.evaluate(({n,frames})=>renders[n].channels.every(ch=>
      ch.length===frames && ch.every(Number.isFinite) && ch.some(x=>Math.abs(x)>.001)),{n,frames}));
    return n;
  }

  // Steps draws Felt with its Keys controls. Switching views must retain
  // the instrument choice and play the upright through the audio worker.
  const keys=await play('#play');
  await page.click('#play');
  await page.click('#roll-mode');
  await page.selectOption('#instrument-choice','felt');
  for (const mode of ['#pattern-mode','#roll-mode']) {
    await page.click(mode);
    assert.equal(await page.inputValue('#instrument-choice'),'felt');
    assert.equal((await snapshot()).tracks[0].instrument,'felt');
  }
  const felt=await play('#play');
  assert.ok(await page.evaluate(([a,b])=>renders[b].channels[0].some((x,i)=>
    Math.abs(x-renders[a].channels[0][i])>.001),[keys,felt]));
  await page.click('#play');
  await page.click('#undo');
  assert.deepEqual(await snapshot(),initial);
  await page.click('#pattern-mode');

  // Clear just the first note of a chord. The panel must expose the next
  // attack before another control writes its current grid back to the host.
  const chord=await page.evaluate(()=>{
    const p=tuneStudio.snapshot();
    const tracks=p.tracks.map(({notes,...track})=>({...track,events:[]}));
    tracks[0].events=[60,64,67].map(pitch=>({pitch,start:0,duration:120,velocity:90}));
    const chord={...p,version:3,ppq:480,bars:1,tracks};
    tuneStudio.load(chord);
    return chord;
  });
  await click('Clear');
  assert.deepEqual((await snapshot()).tracks[0].events,chord.tracks[0].events.slice(1));
  await click('Mute track 2');
  assert.deepEqual((await snapshot()).tracks[0].events,chord.tracks[0].events.slice(1));
  assert.ok(await page.evaluate(p=>tuneStudio.load(p),initial));
  const steps=await download(page,'#wav');
  await page.click('#roll-mode');
  assert.deepEqual(await download(page,'#wav'),steps);
  await page.click('#pattern-mode');
  await page.fill('#title','Test');
  await page.locator('input#title').pressSequentially(' project');
  assert.equal((await snapshot()).title,'Test project');
  await page.locator('input#title').blur();
  await page.click('#undo');
  assert.deepEqual(await snapshot(),initial);
  assert.ok(await page.isDisabled('#undo'));
  const before=await play('#audition');
  await click('+1');
  assert.equal((await snapshot()).tracks[0].events[0].pitch,61);
  const raised=await play('#audition');
  await page.click('#undo');
  assert.deepEqual(await snapshot(),initial);
  const restored=await play('#audition');
  assert.deepEqual(await page.evaluate(([a,b,c])=>{
    const same=(i,j)=>renders[i].channels.map((ch,k)=>ch.every((x,s)=>x===renders[j].channels[k][s]));
    return [same(a,b),same(a,c)];
  },[before,raised,restored]),[[false,false],[true,true]]);

  const pitch=await box('Pitch');
  const y=pitch.y+pitch.height/2;
  await page.mouse.move(pitch.x+pitch.width/2,y);
  await page.mouse.down();
  await page.mouse.move(pitch.x+pitch.width-2,y,{steps:6});
  await page.mouse.up();
  assert.equal((await snapshot()).tracks[0].transpose,12);
  await page.click('#undo');
  assert.deepEqual(await snapshot(),initial);

  if (width===320) await click('9–16 ›');
  await click('Track 2 step 16');
  assert.deepEqual((await snapshot()).tracks[1].events,[{start:1800,duration:120,pitch:36,velocity:100}]);
  await click('Clear');
  assert.deepEqual(await snapshot(),initial);
  if (width===320) await click('‹ 1–8');
  await click('Track 1 step 1');
  const count=await page.evaluate(()=>{tuneStudio.stop();window.holdNext=true;return renders.length;});
  await page.click('#audition');
  await page.waitForFunction(()=>window.releaseReply);
  assert.equal(await page.evaluate(()=>renders.length),count);
  await click('+1');
  await page.evaluate(()=>releaseReply());
  assert.equal(await page.evaluate(()=>renders.length),count);
  await page.click('#undo');
  assert.deepEqual(await snapshot(),initial);

  // Selection alone can change while an audition is rendering.
  await page.evaluate(()=>{window.releaseReply=null;window.holdNext=true;});
  await page.click('#audition');
  await page.waitForFunction(()=>window.releaseReply);
  await click('Select track 2 Sub bass');
  await page.evaluate(()=>releaseReply());
  assert.equal(await page.evaluate(()=>renders.length),count);
  assert.ok(await page.isDisabled('#audition'));
  await click('Select track 1 Keys');

  await click('Mute track 1');
  await click('Select track 4 '+(texel?'Texel':'Keys'));
  assert.equal(await page.inputValue('#instrument-choice'),texel?'texel':'epiano');
  if (texel) {
    await page.selectOption('#instrument-choice','kit');
    assert.ok(await page.isHidden('#patches'));
    await page.selectOption('#instrument-choice','texel');
    assert.equal(await page.locator('#bank option').count(),60);
    await page.selectOption('#bank','59');
    assert.equal((await snapshot()).tracks[3].preset,59);
    const extended=await download(page,'#preset');
    assert.equal(extended.toString('ascii',48,52),'TXL2');
    await page.selectOption('#instrument-choice','kit');
    assert.equal((await snapshot()).tracks[3].hold,undefined);
    await page.selectOption('#instrument-choice','texel');
    await page.selectOption('#bank','1');
    assert.equal((await snapshot()).tracks[3].preset,1);
    const preset=await download(page,'#preset');
    assert.equal(preset.toString('ascii',0,4),'VST3');
    await page.selectOption('#bank','0');
    await page.setInputFiles('#patch-file',{name:'Control.vstpreset',mimeType:'application/octet-stream',buffer:preset});
    await page.waitForFunction(()=>document.getElementById('bank').value==='custom');
    const track=(await snapshot()).tracks[3];
    assert.equal(track.instrument,'texel');
    assert.ok(track.patch.name.length);
    assert.deepEqual(await download(page,'#preset'),preset);
  } else {
    const unavailable=await snapshot();
    unavailable.tracks[3].instrument='texel';
    await assert.rejects(page.evaluate(p=>tuneStudio.load(p),unavailable),/Texel/);
    await page.selectOption('#instrument-choice','bass');
    assert.ok(await page.isHidden('#patches'));
  }
  await click('Track 4 step 1');
  const project=await snapshot();
  assert.equal(project.tracks[0].muted,true);
  assert.equal(project.tracks[3].events[0].pitch,texel?60:36);
  await checkLayout(page);
  const bar=await play('#play');
  assert.equal(await page.evaluate(i=>renders[i].loop,bar),true);
  await click('Select track 1 Keys');
  assert.equal(await page.evaluate(i=>renders[i].stopped,bar),false);
  await click('Select track 4 '+(texel?'Texel':'Sub bass'));
  await page.waitForFunction(()=>document.querySelector('#clock').textContent!=='1.01');
  await page.click('#play');
  assert.equal(await page.evaluate(i=>renders[i].stopped,bar),true);

  const invalid=structuredClone(project);
  invalid.tracks[3].events[0].pitch=200;
  await assert.rejects(page.evaluate(p=>tuneStudio.load(p),invalid),/Invalid TuneBuild/);
  assert.deepEqual(await snapshot(),project);
  // A requested browser download can be blocked or cancelled. Neither
  // event is a successful write that would allow silent replacement.
  await page.evaluate(()=>{
    function block(event) {
      if (!event.target.closest('a[download]')) return;
      event.preventDefault();
      document.removeEventListener('click',block,true);
    }
    document.addEventListener('click',block,true);
  });
  await page.click('#save');
  assert.equal(await page.textContent('#storage'),'Unsaved edits');
  await confirmReplacement(page,()=>page.click('#new'),false);
  assert.deepEqual(await snapshot(),project);
  const saved=await download(page,'#save');
  assert.deepEqual(JSON.parse(saved),project);
  await page.click('#confirm-copy');
  assert.equal(await page.textContent('#storage'),'Local project');
  assert.deepEqual(await download(page,'#midi'),Buffer.from(encodeMidi(project)));
  const wav=await download(page,'#wav');
  assert.equal(wav.toString('ascii',0,4),'RIFF');
  assert.equal(wav.readUInt16LE(22),2);
  assert.equal(wav.readUInt32LE(24),44100);
  assert.equal(wav.readUInt16LE(34),16);
  assert.equal(wav.length,44+88200*4);
  const sample=await page.evaluate(i=>renders[i].channels.map(ch=>Array.from(ch.slice(0,4096))),bar);
  // The site's 16-bit encoder applies triangular dither before rounding.
  for (const [side,channel] of sample.entries()) for (let i=0;i<channel.length;i++)
    assert.ok(Math.abs(wav.readInt16LE(44+i*4+side*2)-channel[i]*32767)<2);

  await page.fill('#bpm','97');
  await page.locator('#bpm').blur();
  assert.equal((await snapshot()).bpm,97);
  const open=()=>page.setInputFiles('#project-file',{name:'Control.tune.json',mimeType:'application/json',buffer:saved});
  const newProject=()=>page.click('#new');
  const edited=await snapshot();
  for (const action of [newProject,open]) {
    await confirmReplacement(page,action,false);
    assert.deepEqual(await snapshot(),edited);
    assert.ok(await page.isEnabled('#undo'));
  }
  await confirmReplacement(page,open,true);
  await page.waitForFunction(()=>tuneStudio.snapshot().bpm===120);
  assert.deepEqual(await snapshot(),project);
  assert.ok(await page.isDisabled('#undo'));
  assert.equal(await page.textContent('#voice'),'Track 1');
  assert.equal(await page.textContent('#storage'),'Local project');
  await click('Mute track 1');
  await confirmReplacement(page,newProject,true);
  assert.deepEqual(await snapshot(),initial);
  assert.ok(await page.isDisabled('#undo'));
  assert.equal(await page.evaluate(p=>tuneStudio.load(p),project),true);
  assert.deepEqual(await snapshot(),project);
  await click('Select track 4 '+(texel?'Texel':'Sub bass'));
  await arrangement(page,snapshot,click);
  await click('Select track 4 '+(texel?'Texel':'Sub bass'));
  assert.equal(await page.textContent('#error'),'');
  await checkLayout(page);
  assert.deepEqual(errors,[]);
  return texel?'texel':'core';
}

const files=process.argv.slice(2).map(path=>pathToFileURL(resolve(path)));
if (!files.length) files.push(new URL('./panel.html',import.meta.url));
for (const engine of [chromium,webkit]) {
  const browser=await launchPlayback(engine);
  try {
    for (const width of [320,1100]) {
      const builds=new Set();
      for (const file of files) {
        const page=await browser.newPage({viewport:{width,height:900},offline:true,reducedMotion:'reduce'});
        try {
          const build=await studio(page,file.href,width);
          builds.add(build);
          if (process.env.SHOTS) await page.screenshot({
            path:join(process.env.SHOTS,[engine.name(),build,width].join('-')+'.png'),fullPage:true});
          console.log(engine.name(),width,build,'offline piano roll, automation, pattern, tempo, meter, Felt upright, arrangement, loop scheduling, undo, MIDI picker and drop, WAV, and file round trip passed');
        } catch (err) {
          console.error(engine.name(),width,file.pathname,await page.textContent('#sound'),await page.textContent('#error'));
          throw err;
        } finally {await page.close();}
      }
      if (files.length===2) assert.equal(builds.size,2,'Pass one Texel and one core build.');
    }
  } finally {await browser.close();}
}
