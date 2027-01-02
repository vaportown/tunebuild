import {editTiming,microsFor,timingMaps} from './project/clock.mjs';

export const signature=m=>m.numerator+'/'+m.denominator;
const bpm=(micros,precision=2)=>Number((60e6/micros).toFixed(precision));
export const tempoLabel=item=>bpm(item.micros)+' bpm';

export function timingEditor({get,state,commit,jump}) {
  const dialog=get('timing-editor'),form=get('timing-form'),kind=get('timing-kind');
  const tick=get('timing-tick'),speed=get('timing-bpm'),top=get('timing-numerator'),bottom=get('timing-denominator');
  const button=get('edit-timing'),error=get('timing-error');
  let loaded,at,map,changes,index,previous;
  function show(i) {
    const tempo=kind.value==='tempos';
    const items=changes[kind.value],entry=items[i];
    index=entry?i:-1;
    const t=entry?.tick??at;
    const item=entry??items.findLast(change=>change.tick<=t);
    tick.value=t;
    tick.readOnly=index===0;
    get('timing-speed').hidden=speed.disabled=!tempo;
    get('timing-meter').hidden=top.disabled=bottom.disabled=tempo;
    if (tempo) speed.value=bpm(item.micros,6);
    else {
      top.value=item.numerator;
      bottom.value=item.denominator;
    }
    get('timing-number').textContent=(entry?i+1:'New')+' / '+items.length;
    get('timing-prev').disabled=i===0;
    get('timing-next').disabled=i<0 || i===items.length-1;
    get('timing-delete').hidden=index<=0;
    get('timing-add').disabled=!entry;
    get('timing-cursor').disabled=index===0;
    get('timing-apply').textContent=entry?'Apply':'Add';
    error.hidden=true;
    location();
  }
  function location() {
    const n=tick.valueAsNumber;
    const bar=map.barAt(n);
    get('timing-position').textContent=tick.validity.valid?
      'Bar '+(bar.index+1)+' · '+n+' ticks from start · '+map.secondsAt(n).toFixed(2)+' s':'';
  }
  function active() {
    show(changes[kind.value].findLastIndex(item=>item.tick<=at));
  }
  function open(type,i) {
    const current=state();
    loaded=current.project;
    at=current.cursor;
    map=current.map;
    changes=timingMaps(loaded);
    kind.value=type;
    tick.max=map.ticks;
    if (i===undefined) active();
    else show(i);
    dialog.showModal();
  }
  function apply(remove) {
    if (loaded!==state().project) {dialog.close();return;}
    try {
      const key=kind.value;
      const value=remove?undefined:key==='tempos'?
        {tick:tick.valueAsNumber,micros:microsFor(speed.valueAsNumber)}:
        {...changes.meters[index],tick:tick.valueAsNumber,numerator:top.valueAsNumber,denominator:Number(bottom.value)};
      const next=editTiming(loaded,key,index,value);
      commit(next);
      dialog.close();
      jump(remove?at:value.tick);
    } catch (e) {error.textContent=e.message;error.hidden=false;}
  }
  button.onclick=()=>open('tempos');
  kind.onchange=active;
  tick.oninput=location;
  get('timing-cursor').onclick=()=>{tick.value=at;location();};
  get('timing-add').onclick=()=>{show(-1);tick.focus();tick.select();};
  get('timing-prev').onclick=()=>show(index<0?changes[kind.value].length-1:index-1);
  get('timing-next').onclick=()=>show(index+1);
  get('timing-jump').onclick=()=>{
    if (!tick.reportValidity()) return;
    dialog.close();
    jump(tick.valueAsNumber);
  };
  get('timing-delete').onclick=()=>apply(true);
  get('timing-cancel').onclick=()=>dialog.close();
  form.onsubmit=event=>{event.preventDefault();apply(false);};
  form.onkeydown=event=>event.stopPropagation();
  dialog.onclose=()=>{if (!dialog.open) loaded=map=changes=undefined;};
  function follow(position) {
    const {project,map}=state();
    if (dialog.open && loaded!==project) dialog.close();
    const meter=signature(map.barAt(position).meter);
    const text='Timing · '+meter+(project.tempos?' · '+tempoLabel(map.tempoAt(position)):'');
    if (previous===text) return;
    previous=text;
    button.textContent=text;
    get('signature').textContent=meter;
  }
  return {open,follow};
}
