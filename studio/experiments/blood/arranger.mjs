import {barCount,editBar,MAX_BARS} from './project/arrangement.mjs';

import {color} from './piano-draw.mjs';

export function arranger({get,selection,navigate,replace}) {
  const picker=get('bar'),ribbon=get('ribbon');
  let selected,displayed;
  const move=delta=>navigate(selection().bar+delta);
  get('previous-bar').onclick=()=>move(-1);
  get('next-bar').onclick=()=>move(1);
  picker.onchange=()=>navigate(Number(picker.value));
  for (const action of ['insert','copy','delete']) {
    get(action+'-bar').onclick=()=>{
      const {project,bar}=selection();
      const next=editBar(project,bar,action);
      replace(next,action==='delete'?Math.min(bar,barCount(next)-1):bar+1);
    };
  }

  function build(count) {
    picker.replaceChildren();
    ribbon.replaceChildren();
    ribbon.hidden=count===1;
    for (let i=0;i<count;i++) {
      picker.add(new Option((i+1)+' / '+count,String(i)));
      const button=document.createElement('button'),canvas=document.createElement('canvas');
      button.textContent=String(i+1);
      button.setAttribute('aria-label','Go to bar '+(i+1));
      button.onclick=()=>navigate(i);
      canvas.width=64;
      canvas.height=16;
      button.append(canvas);
      ribbon.append(button);
    }
    selected=undefined;
  }

  function paint(project) {
    const bars=Array.from(ribbon.children,button=>button.lastChild.getContext('2d'));
    for (const ctx of bars) ctx.clearRect(0,0,64,16);
    const width=project.ppq*4,height=16/project.tracks.length;
    project.tracks.forEach((track,lane)=>{
      const fill=track.muted || !track.level?'#737887':color(lane);
      for (const event of track.events) {
        const ctx=bars[Math.floor(event.start/width)];
        ctx.fillStyle=fill;
        ctx.fillRect(Math.floor(event.start%width*64/width),Math.floor(lane*height),
          Math.max(1,event.duration*64/width-1),Math.max(1,height-1));
      }
    });
  }

  return function refresh() {
    const {project,bar}=selection(),count=barCount(project);
    if (picker.options.length!==count) build(count);
    const pattern=get('editor').classList.contains('pattern');
    ribbon.hidden=!pattern||count===1;
    if (!ribbon.hidden && displayed!==project) paint(project);
    displayed=ribbon.hidden?undefined:project;
    get('previous-bar').disabled=bar===0;
    get('next-bar').disabled=bar===count-1;
    get('delete-bar').disabled=count===1;
    get('insert-bar').disabled=get('copy-bar').disabled=count===MAX_BARS;
    const seconds=Math.round(count*240/project.bpm);
    get('duration').textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    if (bar!==selected) {
      picker.value=String(bar);
      ribbon.children[selected]?.removeAttribute('aria-current');
      const button=ribbon.children[bar];
      button.setAttribute('aria-current','true');
      selected=bar;
      if (ribbon.hidden) return;
      const bounds=ribbon.getBoundingClientRect(),rect=button.getBoundingClientRect();
      // Keep the active measure visible without scrolling the page on mobile.
      if (rect.left<bounds.left) ribbon.scrollLeft-=bounds.left-rect.left;
      if (rect.right>bounds.right) ribbon.scrollLeft+=rect.right-bounds.right;
    }
  };
}
