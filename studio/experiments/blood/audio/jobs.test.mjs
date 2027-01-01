import assert from 'node:assert/strict';
import test from 'node:test';
import {createJobs} from './jobs.mjs';

function fixture(t) {
  const original=globalThis.Worker;
  const workers=[];
  globalThis.Worker=class {
    constructor(url,options) {
      this.url=url;
      this.options=options;
      workers.push(this);
    }
    postMessage(msg) {this.request=structuredClone(msg);}
    reply(body) {this.onmessage({data:{id:this.request.id,...body}});}
    terminate() {this.stopped=true;}
  };
  const revoke=t.mock.method(URL,'revokeObjectURL');
  const jobs=createJobs('/* fixture */');
  t.after(()=>{
    jobs.close();
    if (original===undefined) delete globalThis.Worker;
    else globalThis.Worker=original;
  });
  return {jobs,workers,revoke};
}

const mix={left:Float32Array.of(0),right:Float32Array.of(0),rate:44100,bars:[0,1]};
const aborted={name:'AbortError'};

test('a song requests one bar at a time and cancellation releases an idle renderer',async t=>{
  const {jobs,workers}=fixture(t);
  const first=jobs.render({bars:2});
  const worker=workers[0];
  assert.equal(worker.request.last,false);
  await assert.rejects(jobs.next(),/Start a song/);
  worker.reply({mix});
  assert.equal(await first,mix);
  const second=jobs.next();
  assert.equal(worker.request.next,true);
  assert.equal(worker.request.last,true);
  assert.equal(worker.request.project,undefined);
  worker.reply({mix});
  assert.equal(await second,mix);
  await assert.rejects(jobs.next(),/Start a song/);
  const restart=jobs.render({bars:256});
  worker.reply({mix});
  await restart;
  jobs.cancel();
  assert.equal(worker.stopped,true);
  await assert.rejects(jobs.next(),/Start a song/);
});

test('a newer request preempts synthesis and ignores stale replies, including after worker reuse',async t=>{
  const {jobs,workers}=fixture(t);
  const superseded=assert.rejects(jobs.render({}),aborted);
  const late=workers[0].onmessage;
  const result=jobs.render({},{soloTrack:2,soloStep:3});
  assert.equal(workers[0].stopped,true);
  await superseded;
  const live=workers[1];
  assert.equal(live.options?.type??'classic','classic');
  assert.equal(live.request.soloTrack,2);
  assert.equal(live.request.soloStep,3);
  const id=live.request.id;
  late({data:{id,error:'stale worker'}});
  live.reply({mix});
  assert.equal(await result,mix);
  const next=jobs.render({});
  assert.equal(workers.length,2);
  live.reply({id,error:'stale result'});
  live.reply({mix});
  assert.equal(await next,mix);
});

test('cancel allows another render and close disposes the shared blob once',async t=>{
  const {jobs,workers,revoke}=fixture(t);
  const cancelled=jobs.render({});
  jobs.cancel();
  assert.equal(workers[0].stopped,true);
  await assert.rejects(cancelled,aborted);
  const last=jobs.render({});
  const url=workers[1].url;
  assert.equal(url,workers[0].url);
  jobs.close();
  jobs.close();
  assert.equal(workers[1].stopped,true);
  assert.equal(revoke.mock.callCount(),1);
  assert.deepEqual(revoke.mock.calls[0].arguments,[url]);
  await assert.rejects(last,aborted);
  await assert.rejects(jobs.render({}),aborted);
  assert.equal(workers.length,2);
});

test('render errors are bounded and worker faults reset the engine',async t=>{
  const {jobs,workers}=fixture(t);
  const invalid=jobs.render({});
  workers[0].reply({error:'x'.repeat(300)});
  await assert.rejects(invalid,{message:'x'.repeat(160)});
  const malformed=jobs.render({});
  workers[0].reply({mix:{...mix,right:new Float32Array(2)}});
  await assert.rejects(malformed,/audio worker/);
  assert.equal(workers[0].stopped,true);
  const crashed=jobs.render({});
  const error=new Event('error',{cancelable:true});
  workers[1].onerror(error);
  assert.ok(error.defaultPrevented);
  await assert.rejects(crashed,/audio worker/);
  await assert.rejects(jobs.render({bad:()=>{}}),/audio worker/);
  assert.ok(workers.every(worker=>worker.stopped));
  const recovered=jobs.render({});
  workers.at(-1).reply({mix});
  assert.equal(await recovered,mix);
});

test('a stalled worker cannot hold the editor open forever',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {jobs,workers}=fixture(t);
  const stalled=jobs.render({});
  t.mock.timers.tick(30000);
  await assert.rejects(stalled,/audio worker/);
  assert.equal(workers[0].stopped,true);
});
