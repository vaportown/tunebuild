import {createJobs} from './audio/jobs.mjs';
import {writeWav} from './audio/export.mjs';
import {barCount,STEPS} from './project/arrangement.mjs';
import {auditionSeconds} from './project/notes.mjs';
import {clock as songClock} from './project/clock.mjs';
import {rate,rollPlayback,tickAt} from './audio/timing.mjs';

const frame=(step,bpm)=>Math.round(step*15*rate/bpm);

function playback(selection,kind,loop) {
  const {project,lane,step}=selection;
  if (project.version===3) return rollPlayback(selection,kind,loop);
  const audition=kind==='audition',count=audition?1:barCount(project);
  const total=audition?Math.round(auditionSeconds(project.tracks[lane],project.bpm)*rate):frame(count*STEPS,project.bpm);
  const edges=Array.from({length:count+1},(_,i)=>i===count?total:frame(i*STEPS,project.bpm));
  const first={from:0,count,total,edges,options:audition?{soloTrack:lane,soloStep:step}:{}};
  return {first,repeat:first,length:total};
}

function blockAt({first,repeat},index) {
  if (index<first.count) return {span:first,block:index,base:0};
  const i=index-first.count;
  return {span:repeat,block:i%repeat.count,base:first.total+Math.floor(i/repeat.count)*repeat.total};
}

function positionAt({first,repeat},elapsed) {
  return elapsed<first.total?first.from+elapsed:repeat.from+(elapsed-first.total)%repeat.total;
}

function waveform(canvas) {
  const {width,height}=canvas,ctx=canvas.getContext('2d');
  const peaks=new Float32Array(Math.floor(width/5));
  function draw(position=-1) {
    ctx.clearRect(0,0,width,height);
    for (let i=0;i<peaks.length;i++) {
      ctx.fillStyle=i/peaks.length<=position?'#5cdbb8':'#6f788a';
      const h=Math.max(2,peaks[i]*height);
      ctx.fillRect(i*5,(height-h)/2,3,h);
    }
  }
  function add({left,right},offset,total) {
    for (let i=0;i<left.length && i+offset<total;i++) {
      const j=Math.floor((i+offset)*peaks.length/total);
      peaks[j]=Math.max(peaks[j],Math.abs(left[i]),Math.abs(right[i]));
    }
  }
  return {draw,add,clear(){peaks.fill(0);draw();}};
}

// Buffer at most three bars. Schedule from integer frame offsets on one
// AudioContext clock. Animation and worker reply timing never set the beat.
export function transport({get,selection,head,playhead,status,report,save,filename,bridge}) {
  const jobs=createJobs(__AUDIO_WORKER__);
  const play=get('play'),loop=get('loop'),clock=get('clock'),wav=get('wav');
  const wave=waveform(get('meter'));
  let audio,active,raf,lit=-1;

  function highlight(step) {
    if (step===lit) return;
    lit=step;
    head?.(step);
    const inBar=step%STEPS;
    clock.textContent=step<0?'1.01':(1+Math.floor(inBar/4))+'.0'+(inBar%4);
  }
  function detach(node) {
    node.onended=null;
    node.stop();
    node.disconnect();
  }
  function stop() {
    const prior=active;
    active=undefined;
    prior?.controller.abort();
    jobs.cancel();
    cancelAnimationFrame(raf);
    if (prior) for (const node of prior.nodes.values()) detach(node);
    play.classList.remove('playing');
    play.textContent='▶ Play';
    highlight(-1);
    if (prior && prior.kind!=='wav') playhead?.(-1);
    wave.draw();
    status();
  }
  function fail(run,error) {
    if (run!==active) return;
    stop();
    report(error);
  }

  function schedule(run,mix) {
    const {left,right}=mix;
    const i=run.next++,{span,block,base}=blockAt(run,i);
    const offset=span.edges[block];
    if (left.length!==span.edges[block+1]-offset) throw Error('The instrument returned a different bar length.');
    const buffer=audio.createBuffer(2,left.length,rate);
    // The renderer fades the end of a range. Match it on a repeated
    // partial span so a held voice doesn't jump from zero at each wrap.
    if (run.looping && block===0 && span===run.repeat && span.from>0) {
      const fade=Math.min(Math.round(.003*rate),left.length>>3);
      for (let j=0;j<fade;j++) {left[j]*=j/fade;right[j]*=j/fade;}
    }
    buffer.copyToChannel(left,0);
    buffer.copyToChannel(right,1);
    const node=audio.createBufferSource();
    node.buffer=buffer;
    node.loop=run.kind==='play' && span===run.repeat && span.count===1 && loop.ariaPressed==='true';
    node.connect(audio.destination);
    node.onended=()=>{
      if (run!==active) return;
      node.disconnect();
      run.nodes.delete(i);
      if (!run.nodes.size && run.next>=run.limit) stop();
      else pump(run);
    };
    wave.add(mix,span.from+offset,run.length);
    const when=run.start+(base+offset)/rate;
    try {
      if (when<audio.currentTime) throw Error('Playback fell behind. Export WAV to hear the complete song.');
      node.start(when);
      run.nodes.set(i,node);
    } catch (error) {
      node.onended=null;
      node.disconnect();
      throw error;
    }
  }

  function read(run,index) {
    const {span,block}=blockAt(run,index);
    return block?jobs.next():jobs.render(run.project,span.options);
  }

  async function pump(run) {
    if (run.pumping || run!==active) return;
    run.pumping=true;
    try {
      while (run.nodes.size<3 && run.next<run.limit) {
        const i=run.next;
        const mix=await read(run,i);
        if (run!==active) return;
        if (run.next!==i || i>=run.limit) continue;
        schedule(run,mix);
      }
    } catch (error) {fail(run,error);}
    finally {run.pumping=false;}
  }

  function position(run) {
    const elapsed=Math.max(0,Math.floor((audio.currentTime-run.start)*rate));
    if (run.project.version===3) {
      if (run.kind==='audition') return run.first.from;
      if (!run.looping && elapsed>=run.first.total) return run.length-1;
    }
    return positionAt(run,elapsed);
  }
  function audibleTick(run,pos) {
    // At high PPQ several ticks can share one sample. The original seek
    // and repeat positions carry more information than a frame inversion.
    const repeat=run.looping && audio.currentTime>=run.start+run.first.total/rate;
    const span=repeat?run.repeat:run.first;
    if (pos===span.from) {
      const {startTick,soloTrack,soloEvent}=span.options;
      if (startTick!==undefined) return startTick;
      if (soloEvent!==undefined) return run.project.tracks[soloTrack].events[soloEvent].start;
    }
    return tickAt(run.project,pos,run.map);
  }
  function tick(run) {
    if (run!==active) return;
    const pos=position(run);
    if (run.map) {
      const tick=audibleTick(run,pos);
      highlight(run.map.stepAt(tick));
      const bar=run.map.barAt(tick);
      const sub=Math.min(bar.meter.numerator*4-1,Math.floor((tick-bar.start)*4/bar.beat));
      const label=(1+Math.floor(sub/4))+'.0'+(sub%4+1);
      if (clock.textContent!==label) clock.textContent=label;
      playhead?.(tick);
    } else {
      let step=Math.floor(pos*run.project.bpm/(15*rate));
      if (pos>=frame(step+1,run.project.bpm)) step++;
      highlight(run.kind==='audition'?run.step:step);
      if (run.kind==='play') playhead?.(pos*480*run.project.bpm/(60*rate));
    }
    wave.draw(pos/run.length);
    raf=requestAnimationFrame(()=>tick(run));
  }

  async function render(kind,overrides) {
    const selected={...selection(kind),...overrides};
    stop();
    const {project,step}=selected;
    const audition=kind==='audition',looping=kind==='play' && loop.ariaPressed==='true';
    let run;
    try {
      const {first,repeat,length}=playback(selected,kind,looping);
      const {count,total}=first;
      const limit=!looping?count:repeat.count>1?Infinity:count+(repeat===first?0:1);
      const map=project.version===3?songClock(project):null;
      run=active={kind,project,map,step,first,repeat,length,looping,controller:new AbortController(),
        label:'Rendering…',nodes:new Map(),next:0,limit};
      report();
      play.classList.add('playing');
      play.textContent='■ Stop';
      wave.clear();
      status();
      if (kind==='wav') {
        wav.disabled=true;
        try {
          await writeWav({frames:total,count,read:i=>i?jobs.next():jobs.render(project),
            signal:run.controller.signal,save,bridge,name:filename('wav'),
            progress(i){run.label='Exporting '+(project.bars===count?'bar ':'part ')+(i+1)+' of '+count;status();}});
        } finally {wav.disabled=false;}
        if (run===active) stop();
        return;
      }
      audio??=new AudioContext({sampleRate:rate});
      const [initial]=await Promise.all([
        read(run,0),
        audio.resume(),
      ]);
      if (run!==active) return;
      const second=run.limit>1?await read(run,1):null;
      if (run!==active) return;
      if (project.version!==3 && count>1) run.limit=loop.ariaPressed==='true'?Infinity:count;
      run.start=audio.currentTime+.08;
      schedule(run,initial);
      if (second) schedule(run,second);
      run.label=audition?'Auditioning':'Playing';
      status();
      tick(run);
      pump(run);
    } catch (error) {
      if (run) fail(run,error);
      else report(error);
    }
  }

  play.onclick=()=>active?stop():render('play');
  loop.onclick=()=>{
    const enabled=loop.ariaPressed!=='true';
    loop.ariaPressed=String(enabled);
    const run=active;
    if (run?.kind!=='play') return;
    if (run.project.version===3) {
      const cursor=run.start===undefined?selection().cursor:
        Math.min(run.map.ticks-1,Math.round(audibleTick(run,position(run))));
      return render('play',{cursor});
    }
    if (!run.nodes.size) return;
    if (run.first.count===1) {
      run.nodes.get(0).loop=enabled;
      return;
    }
    const cycle=Math.floor(Math.max(0,audio.currentTime-run.start)*rate/run.first.total);
    run.limit=enabled?Infinity:(cycle+1)*run.first.count;
    for (const [i,node] of run.nodes) if (i>=run.limit) {
      detach(node);
      run.nodes.delete(i);
    }
    run.next=Math.min(run.next,run.limit);
    pump(run);
  };
  get('audition').onclick=()=>render('audition');
  wav.onclick=()=>render('wav');
  document.addEventListener('visibilitychange',()=>{if (document.hidden) stop();});
  window.addEventListener('pagehide',event=>{
    stop();
    if (!event.persisted) {jobs.close();audio?.close();}
  });
  return {
    stop,
    get playing(){return active?.kind==='play';},
    play(cursor=selection().cursor){return render('play',{cursor});},
    seek(cursor){
      if (active?.kind==='play') return render('play',{cursor});
      if (active?.kind==='audition') stop();
    },
    audition(lane,eventIndex){return render('audition',{lane,eventIndex});},
    get label(){return active?.label??'';},
    select(){if (active?.kind==='audition') stop();},
    edit(){stop();wave.clear();},
  };
}
