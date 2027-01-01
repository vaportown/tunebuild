import {createJobs} from './audio/jobs.mjs';
import {writeWav} from './audio/export.mjs';
import {barCount,STEPS} from './project/arrangement.mjs';
import {auditionSeconds} from './project/notes.mjs';

const rate=44100;
const frame=(step,bpm)=>Math.round(step*15*rate/bpm);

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
    for (let i=0;i<left.length;i++) {
      const j=Math.floor((i+offset)*peaks.length/total);
      peaks[j]=Math.max(peaks[j],Math.abs(left[i]),Math.abs(right[i]));
    }
  }
  return {draw,add,clear(){peaks.fill(0);draw();}};
}

// Buffer at most three bars. Schedule from integer frame offsets on one
// AudioContext clock. Animation and worker reply timing never set the beat.
export function transport({get,selection,head,status,report,save,filename,bridge}) {
  const jobs=createJobs(__AUDIO_WORKER__);
  const play=get('play'),loop=get('loop'),clock=get('clock'),wav=get('wav');
  const wave=waveform(get('meter'));
  let audio,active,raf,lit=-1;

  function highlight(step) {
    if (step===lit) return;
    lit=step;
    head(step);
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
    const {count,project,total}=run;
    const buffer=audio.createBuffer(2,left.length,rate);
    buffer.copyToChannel(left,0);
    buffer.copyToChannel(right,1);
    const i=run.next++,bar=i%count;
    const offset=frame(bar*STEPS,project.bpm);
    const node=audio.createBufferSource();
    node.buffer=buffer;
    node.loop=run.kind==='play' && count===1 && loop.ariaPressed==='true';
    node.connect(audio.destination);
    node.onended=()=>{
      if (run!==active) return;
      node.disconnect();
      run.nodes.delete(i);
      if (!run.nodes.size && run.next>=run.limit) stop();
      else pump(run);
    };
    run.nodes.set(i,node);
    wave.add(mix,offset,total);
    const when=run.start+(Math.floor(i/count)*total+offset)/rate;
    if (when<audio.currentTime) throw Error('Playback fell behind. Export WAV to hear the complete song.');
    node.start(when);
  }

  async function pump(run) {
    if (run.pumping || run!==active) return;
    run.pumping=true;
    try {
      while (run.nodes.size<3 && run.next<run.limit) {
        const i=run.next;
        const mix=i%run.count===0?await jobs.render(run.project):await jobs.next();
        if (run!==active) return;
        if (run.next!==i || i>=run.limit) continue;
        schedule(run,mix);
      }
    } catch (error) {fail(run,error);}
    finally {run.pumping=false;}
  }

  function tick(run) {
    if (run!==active) return;
    const elapsed=Math.max(0,Math.floor((audio.currentTime-run.start)*rate));
    const position=elapsed%run.total;
    let step=Math.floor(position*run.project.bpm/(15*rate));
    if (position>=frame(step+1,run.project.bpm)) step++;
    highlight(run.kind==='audition'?run.step:step);
    wave.draw(position/run.total);
    raf=requestAnimationFrame(()=>tick(run));
  }

  async function render(kind) {
    stop();
    const {project,lane,step}=selection();
    const audition=kind==='audition',count=audition?1:barCount(project);
    const total=audition?Math.round(auditionSeconds(project.tracks[lane],project.bpm)*rate):frame(count*STEPS,project.bpm);
    const run=active={kind,project,step,count,total,controller:new AbortController(),
      label:'Rendering…',nodes:new Map(),next:0,limit:count};
    try {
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
            progress(i){run.label='Exporting bar '+(i+1)+' of '+count;status();}});
        } finally {wav.disabled=false;}
        if (run===active) stop();
        return;
      }
      audio??=new AudioContext({sampleRate:rate});
      const [first]=await Promise.all([
        jobs.render(project,audition?{soloTrack:lane,soloStep:step}:{}),
        audio.resume(),
      ]);
      if (run!==active) return;
      const second=count>1?await jobs.next():null;
      if (run!==active) return;
      if (count>1 && loop.ariaPressed==='true') run.limit=Infinity;
      run.start=audio.currentTime+.08;
      schedule(run,first);
      if (second) schedule(run,second);
      run.label=audition?'Auditioning':'Playing';
      status();
      tick(run);
      pump(run);
    } catch (error) {fail(run,error);}
  }

  play.onclick=()=>active?stop():render('play');
  loop.onclick=()=>{
    const enabled=loop.ariaPressed!=='true';
    loop.ariaPressed=String(enabled);
    const run=active;
    if (run?.kind!=='play' || !run.nodes.size) return;
    if (run.count===1) {
      run.nodes.get(0).loop=enabled;
      return;
    }
    const cycle=Math.floor(Math.max(0,audio.currentTime-run.start)*rate/run.total);
    run.limit=enabled?Infinity:(cycle+1)*run.count;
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
    get label(){return active?.label??'';},
    select(){if (active?.kind==='audition') stop();},
    edit(){stop();wave.clear();},
  };
}
