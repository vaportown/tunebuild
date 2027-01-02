import {signature,tempoLabel} from './timing-editor.mjs';
import {MAX_TEXT,safeText} from './project/timeline.mjs';

// Both views share a time axis. Bound the number of visible labels by the
// chart width. The editor can browse every event, including simultaneous ones.
function groups(items,grid,carry) {
  const result=[],limit=grid.first+grid.span;
  const min=carry?64:44;
  for (const [index,item] of items.entries()) {
    if (item.tick<grid.first && (!carry || items[index+1]?.tick<=grid.first)) continue;
    if (item.tick>limit) break;
    const x=Math.max(0,Math.min(grid.width-min,grid.x(item.tick)-grid.left));
    const prior=result.at(-1);
    if (prior && x-prior.x<min) {
      prior.count++;
      continue;
    }
    result.push({index,x,count:1,tick:item.tick});
  }
  return result;
}

export function timeline({get,state,commit,jump,timing}) {
  const pane=get('timed-text'),dialog=get('label-editor'),form=get('label-form');
  const kind=get('label-kind'),track=get('label-track'),tick=get('label-tick'),text=get('label-text');
  const error=get('label-error'),count=get('label-number');
  let loaded,index,at,visible=[],last;
  function show(i) {
    const list=loaded[kind.value]??[];
    const entry=list[i];
    index=entry?i:-1;
    tick.value=entry?.tick??at;
    text.value=entry?.text??'';
    track.value=String(entry?.track??'');
    get('label-target').hidden=kind.value!=='lyrics';
    count.textContent=(entry?i+1:'New')+' / '+list.length;
    get('label-prev').disabled=!list.length || i===0;
    get('label-next').disabled=!list.length || i===list.length-1;
    get('label-delete').hidden=!entry;
    get('label-add').disabled=!entry;
    get('label-apply').textContent=entry?'Apply':'Add';
    error.hidden=true;
  }
  function open(type,i) {
    const {project,cursor,ticks}=state();
    loaded=project;at=cursor;
    kind.value=type;
    tick.max=ticks;
    track.replaceChildren(new Option('Whole song',''));
    loaded.tracks.forEach((t,n)=>track.add(new Option((n+1)+(t.name?' · '+t.name:''),String(n))));
    show(i);
    dialog.showModal();
    text.focus();
    text.select();
  }
  function apply(remove) {
    if (loaded!==state().project) {dialog.close();return;}
    const key=kind.value,items=(loaded[key]??[]).slice();
    try {
      if (remove) {
        if (index<0) return;
        items.splice(index,1);
      } else {
        if (!safeText(text.value))
          throw Error('Enter up to '+MAX_TEXT+' printable characters without markup or links.');
        const entry={tick:tick.valueAsNumber,text:text.value};
        if (key==='lyrics'&&track.value!=='') entry.track=Number(track.value);
        if (index<0) items.push(entry);
        else items[index]=entry;
      }
      const project={...loaded};
      if (items.length) project[key]=items;
      else delete project[key];
      commit(project);
      dialog.close();
    } catch (e) {error.textContent=e.message;error.hidden=false;}
  }
  get('edit-labels').onclick=()=>open('sections',-1);
  get('label-prev').onclick=()=>show(index<0?loaded[kind.value].length-1:index-1);
  get('label-next').onclick=()=>show(index+1);
  get('label-add').onclick=()=>{show(-1);text.focus();};
  get('label-jump').onclick=()=>{
    if (!tick.reportValidity()) return;
    dialog.close();jump(tick.valueAsNumber);
  };
  get('label-cancel').onclick=()=>dialog.close();
  get('label-delete').onclick=()=>apply(true);
  kind.onchange=()=>show(-1);
  form.onsubmit=e=>{e.preventDefault();apply(false);};
  form.onkeydown=e=>e.stopPropagation();
  dialog.onclose=()=>{loaded=null;text.value='';track.replaceChildren();};
  function draw(project,grid) {
    if (dialog.open && loaded!==state().project) dialog.close();
    const {sections,lyrics,tempos,meters}=project;
    const {first,span,width,left}=grid;
    if (last && last.tempos===tempos && last.meters===meters && last.sections===sections && last.lyrics===lyrics &&
      last.first===first && last.span===span && last.width===width && last.left===left) return;
    last={sections,lyrics,tempos,meters,first,span,width,left};
    pane.hidden=!sections?.length&&!lyrics?.length&&!(tempos?.length>1)&&!meters?.length;
    pane.style.setProperty('--label-width',left+'px');
    visible=[];
    for (const key of ['tempos','meters','sections','lyrics']) {
      const lane=get(key),target=lane.lastElementChild,entries=project[key];
      target.replaceChildren();
      lane.hidden=!entries?.length || (key==='tempos'&&entries.length===1);
      if (lane.hidden) continue;
      const marks=groups(entries,grid,key!=='lyrics');
      for (const [i,m] of marks.entries()) {
        const value=entries[m.index];
        const node=document.createElement('button');
        node.dir='auto';
        const label=key==='meters'?signature(value):key==='tempos'?tempoLabel(value):value.text;
        node.textContent=label+(m.count>1?' +'+(m.count-1):'');
        node.title=label+' · Tick '+value.tick+(value.track===undefined?'':' · Track '+(value.track+1));
        node.style.left=m.x+'px';
        node.style.width=Math.max(1,(marks[i+1]?.x??width)-m.x-2)+'px';
        node.onclick=()=>value.text===undefined?timing.open(key,m.index):open(key,m.index);
        target.append(node);
        visible.push({node,start:m.tick,end:marks[i+1]?.tick??Infinity});
      }
    }
  }
  function follow(position) {
    for (const m of visible) {
      const active=position>=m.start&&position<m.end;
      if (m.active!==active) {
        m.active=active;
        m.node.setAttribute('aria-current',String(active));
      }
    }
  }
  return {draw,follow};
}
