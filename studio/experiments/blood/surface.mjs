// The ABI in bridge.blood is an array of i32, independent of the layout of State.
// Copy to or from a fresh view after each Wasm call that could grow memory.
const words=92, instruments=['epiano','bass','kit','texel'];

export async function asset(path) {
  if (path!=='surface.wasm') return new Response(null,{status:404});
  return new Response(Uint8Array.from(atob(__PANEL__),c=>c.charCodeAt(0)));
}

export async function attach(bytes,imports,{surface,initial,ready,update}) {
  const {instance,module}=await WebAssembly.instantiate(bytes,imports);
  const e=instance.exports;
  // A chunk is read synchronously before the next call can grow memory.
  const capacity=1024,rects=e.blood_alloc(capacity*16,16)>>>0;
  if (!rects) throw Error('Cannot allocate piano roll.');
  function layout(events,from,to,geometry,visit) {
    const {first,span,width,top,rows,row,strip}=geometry;
    for (let offset=from;offset<to;offset+=capacity) {
      const n=Math.min(capacity,to-offset),input=new Int32Array(e.memory.buffer,rects,n*4);
      for (let i=0;i<n;i++) {
        const note=events[offset+i],j=i*4;
        input[j]=note.start;input[j+1]=note.duration;input[j+2]=note.pitch;input[j+3]=note.velocity;
      }
      if (!e.roll_layout(first,span,width,top,rows,row,strip,rects,n*4))
        throw Error('The piano roll rejected the visible range.');
      const output=new Int32Array(e.memory.buffer,rects,n*4);
      for (let j=0;j<output.length;j+=4) if (output[j+2])
        visit(offset+j/4,output[j],output[j+1],output[j+2],output[j+3]);
    }
  }
  let id,ptr,revision=0,drag=false,opened=false,invalidate=false;

  function frame() {
    // ui.web is reading its frame planes during step_surface.
    if (invalidate) return;
    invalidate=true;
    queueMicrotask(()=>{
      invalidate=false;
      if (opened) surface.dispatchEvent(new Event('studio-frame'));
    });
  }

  function load(project,lane,step) {
    const a=new Int32Array(e.memory.buffer,ptr,words);
    a.set([lane,step,0,0]);
    project.tracks.forEach((t,i)=>a.set([t.instrument==='felt'?0:instruments.indexOf(t.instrument),+t.muted,
      t.level,t.transpose,t.color,t.motion,...t.notes],4+i*22));
    if (!e.studio_load(id,ptr,words)) throw Error('The grid rejected the project.');
    revision=0;
    drag=false;
    if (opened) frame();
  }

  function head(index) {
    if (opened && e.studio_head(id,index)) frame();
  }

  function open_surface(...args) {
    id=e.open_surface(...args);
    ptr=e.blood_alloc(words*4,16)>>>0;
    if (!id || !ptr) throw Error('Cannot open the editor.');
    load(initial,0,0);
    return id;
  }

  function step_surface(...args) {
    const ok=e.step_surface(...args);
    if (!ok) return ok;
    if (!opened) {
      opened=true;
      ready({load,head,layout,snap:e.roll_snap,pick:e.roll_pick});
    }
    if (!e.studio_read(id,ptr,words)) throw Error('Cannot read the grid.');
    const a=new Int32Array(e.memory.buffer,ptr,words);
    if (a[2]!==revision || (drag && !a[3])) {
      revision=a[2];
      drag=!!a[3];
      const tracks=Array.from({length:4},(_,i)=>{
        const b=4+i*22;
        return {muted:!!a[b+1],level:a[b+2],transpose:a[b+3],color:a[b+4],
          motion:a[b+5],notes:Array.from(a.subarray(b+6,b+22))};
      });
      update(a[0],a[1],tracks,drag);
    }
    return ok;
  }

  function close_surface(...args) {
    opened=false;
    e.blood_free?.(ptr,words*4,16);
    e.blood_free?.(rects,capacity*16,16);
    return e.close_surface(...args);
  }

  return {module,instance:{exports:{...e,open_surface,step_surface,close_surface}}};
}
