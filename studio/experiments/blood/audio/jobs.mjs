import {rollSpan} from './timing.mjs';

// One editor owns one worker. Reuse its note cache between completed jobs.
// During a synchronous render only termination can preempt the engine.
export function createJobs(workerSourceText) {
  const source=URL.createObjectURL(new Blob([workerSourceText],{type:'text/javascript'}));
  let worker,pending,closed=false,serial=0,remaining=0;

  function terminate() {
    remaining=0;
    if (!worker) return;
    worker.onmessage=worker.onmessageerror=worker.onerror=null;
    worker.terminate();
    worker=undefined;
  }

  function finish(error,mix) {
    if (!pending) return;
    const job=pending;
    pending=undefined;
    clearTimeout(job.timer);
    if (error) {remaining=0;job.reject(error);}
    else job.resolve(mix);
  }

  function failed() {
    terminate();
    finish(Error('Could not start or run the audio worker.'));
  }

  function start() {
    // Chromium rejects blob module workers from file URLs. The offline
    // bundle contains the whole engine, so it can run as a classic script.
    const active=new Worker(source);
    active.onmessage=({data})=>{
      if (worker!==active || !pending || data?.id!==pending.id) return;
      if (typeof data.error==='string') return finish(Error(data.error.slice(0,160)));
      const mix=data.mix;
      if (mix?.rate!==44100 || !(mix.left instanceof Float32Array) || !(mix.right instanceof Float32Array) ||
          !mix.left.length || mix.left.length!==mix.right.length || !Array.isArray(mix.bars) ||
          mix.bars[0]!==0 || mix.bars.at(-1)!==mix.left.length) return failed();
      finish(null,mix);
    };
    active.onmessageerror=active.onerror=event=>{
      if (worker!==active) return;
      event.preventDefault();
      failed();
    };
    return active;
  }

  function cancel() {
    if (!pending && !remaining) return;
    terminate();
    finish(new DOMException('Render cancelled.','AbortError'));
  }

  function request(message) {
    if (closed) return Promise.reject(new DOMException('Editor closed.','AbortError'));
    return new Promise((resolve,reject)=>{
      const id=++serial;
      const timer=setTimeout(()=>{if (pending?.id===id) failed();},30000);
      pending={id,resolve,reject,timer};
      try {
        worker??=start();
        worker.postMessage({id,...message,last:remaining===0});
      } catch {failed();}
    });
  }

  function render(project,{soloTrack=-1,soloStep=-1,soloEvent=-1,startTick,endTick}={}) {
    cancel();
    const options={soloTrack,soloStep,soloEvent,startTick,endTick};
    if (project?.version===3) {
      try {remaining=rollSpan(project,options).count-1;}
      catch (error) {return Promise.reject(error);}
    } else remaining=soloStep<0?(project?.bars??1)-1:0;
    return request({project,...options});
  }

  function next() {
    if (pending || !remaining) return Promise.reject(Error('Start a song before requesting the next bar.'));
    remaining--;
    return request({next:true});
  }

  function close() {
    if (closed) return;
    closed=true;
    cancel();
    terminate();
    URL.revokeObjectURL(source);
  }

  return {render,next,cancel,close};
}
