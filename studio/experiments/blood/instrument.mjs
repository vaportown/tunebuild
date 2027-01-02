import {applyPatch,effectiveBankControls,effectivePatch} from './project/texel.mjs';
import {validateProject} from './project/index.mjs';
import {clock} from './project/clock.mjs';
import {releaseTime} from './project/roll.mjs';
import {createJobs} from './audio/jobs.mjs';
import {rate,rollSpan} from './audio/timing.mjs';

function script(text) {
  return URL.createObjectURL(new Blob([text],{type:'text/javascript'}));
}

function moduleURL(text) {
  return location.protocol==='file:' || location.protocol==='about:'?
    'data:text/javascript;charset=utf-8,'+encodeURIComponent(text):script(text);
}

// Compare the selected loop, or begin at the bar in view. Keep both
// performances on the same clock, with the rest of the arrangement audible.
export function comparisonSpan({project,lane,bar,loopStart,loopEnd}) {
  const track=project.tracks[lane],time=clock(project);
  const loop=loopEnd>loopStart;
  const startTick=loop?loopStart:time.bars[bar].start;
  const cutoff=Math.floor(time.tickAt(time.secondsAt(startTick)+12));
  const endTick=Math.min(loop?loopEnd:time.ticks,cutoff);
  if (track.muted || !track.level) throw Error('Unmute the track and raise its level to hear this comparison.');
  const release=releaseTime(track,time.ticks);
  if (!track.events.some(e=>e.start<endTick && release(e.start+e.duration)>startTick))
    throw Error('Choose a loop or bar with notes on this track. The comparison plays up to 12 seconds.');
  return {startTick,endTick};
}

async function compare(current,edited,range,signal) {
  signal.throwIfAborted();
  const {total,count}=rollSpan(current,range);
  const jobs=createJobs(__AUDIO_WORKER__);
  const stop=()=>jobs.cancel();
  signal.addEventListener('abort',stop,{once:true});
  const render=async song=>{
    const left=new Float32Array(total),right=new Float32Array(total);
    let at=0;
    for (let i=0;i<count;i++) {
      signal.throwIfAborted();
      const part=await (i?jobs.next():jobs.render(song,range));
      left.set(part.left,at);
      right.set(part.right,at);
      at+=part.left.length;
    }
    return [left,right];
  };
  try {return {current:await render(current),edited:await render(edited),sampleRate:rate};}
  finally {signal.removeEventListener('abort',stop);jobs.close();}
}

export function connectInstrument({texel,get,selection,change,stop,report,save}) {
  if (!texel?.connectMaker) return;
  const button=get('build-instrument');
  button.hidden=false;
  button.title='Hear a new instrument in your loop or from this bar for up to 12 seconds.';
  let maker,source,workerURL,workletURL,notice,opening=0;
  function candidate(file,controls) {
    if (!source) throw Error('Reopen the builder on this track.');
    const {lane,project}=source;
    if (project!==selection().project || lane!==selection().lane)
      throw Error('The selection changed. Reopen the builder on this track.');
    const next=structuredClone(project);
    next.tracks[lane]=applyPatch(project.tracks[lane],file,{texel},controls);
    return validateProject(next,{texel});
  }
  function start() {
    workerURL=moduleURL(__TEXEL_WORKER__);
    workletURL=moduleURL(__TEXEL_WORKLET__);
    const connection=texel.connectMaker({
      workerURL,workletURL,applyLabel:'Use on track',
      onMix(file,signal,controls) {
        const next=candidate(file,controls);
        return compare(source.project,next,comparisonSpan(source),signal);
      },
      onApply(file,report,controls) {
        change(candidate(file,controls));
        return true;
      },
      onDownload(name,data) {
        return save(name.endsWith('.texel.json')?'texel.json':name.endsWith('.wav')?'wav':'vstpreset',data);
      },
    });
    const root=document.querySelector('texel-maker').shadowRoot;
    const dialog=root.querySelector('dialog');
    notice=root.getElementById('notice');
    // A modal inside an auto-sized frame can extend beyond the top of the
    // visible page. Tell the embedding page only whether the modal is open.
    new MutationObserver(()=>{
      document.dispatchEvent(new CustomEvent('studio:builder',{detail:dialog.open}));
    }).observe(dialog,{attributeFilter:['open']});
    return connection;
  }
  button.onclick=async()=>{
    const request=++opening;
    source=undefined;
    try {
      stop();
      const target=selection();
      maker??=start();
      const selected=target.project.tracks[target.lane];
      const patch=selected.instrument==='texel' && !selected.bank?effectivePatch(selected,{texel}):undefined;
      const controls=selected.bank?effectiveBankControls(selected):undefined;
      const opened=await maker.open({patch,program:selected.bank,controls});
      if (request!==opening) return;
      // Cancellation can restore the previous draft. Never offer that
      // draft as the selected track's instrument after an interrupted open.
      if (opened===false) {
        maker.close();
        if (notice.hasAttribute('data-error')) report(Error(notice.textContent));
        return;
      }
      source=target;
    } catch (error) {
      if (request!==opening) return;
      maker?.close();
      report(error);
    }
  };
  window.addEventListener('pagehide',event=>{
    if (!event.persisted && maker) {
      maker.dispose();
      for (const url of [workerURL,workletURL]) if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    }
  });
  return {close(){opening++;source=undefined;maker?.close();}};
}

// The full VST3 preset can require fitting all the keys. Keep this off
// the message thread and terminate the worker after the one result.
export function trackPreset(track,texel) {
  if (!track.bank) return texel.vstPreset(effectivePatch(track,{texel}));
  return new Promise((resolve,reject)=>{
    const url=script(__AUDIO_WORKER__);
    let worker;
    try {worker=new Worker(url);}
    catch (error) {URL.revokeObjectURL(url);throw error;}
    const timer=setTimeout(()=>finish(Error('The instrument took too long to prepare.')),60000);
    function finish(error,value) {
      clearTimeout(timer);
      worker.terminate();
      // WebKit asks for the URL after the Worker constructor returns.
      URL.revokeObjectURL(url);
      if (error) reject(error);
      else resolve(value);
    }
    worker.onmessage=({data})=>data?.preset instanceof Uint8Array?finish(null,data.preset):
      finish(Error(data?.error||'Could not build this instrument.'));
    worker.onerror=worker.onmessageerror=()=>finish(Error('Could not start the instrument worker.'));
    try {worker.postMessage({preset:track.bank,controls:effectiveBankControls(track)});}
    catch (error) {finish(error);}
  });
}
