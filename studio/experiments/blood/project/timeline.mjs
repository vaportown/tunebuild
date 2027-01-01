// Timed text uses the same absolute ticks as notes. Sections belong to
// the arrangement. A lyric can belong to one instrument or to the song.
export const MAX_LABELS=8192;
export const MAX_TEXT=192;

export function safeText(text) {
  return typeof text==='string' && text.length<=MAX_TEXT && text.trim().length>0 &&
    !/[<>\p{C}\p{Zl}\p{Zp}]/u.test(text) &&
    !/(?:[a-z][a-z\d+.-]*:\/\/|\b(?:data|file|javascript):)/i.test(text);
}

export function readText(bytes) {
  if (!bytes.length || bytes.length>3*MAX_TEXT) return;
  let text;
  try {text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch {return;}
  if (safeText(text)) return text;
}

export const labelLimit='Use up to 8,192 sections and lyrics combined.';
export function readTimeline(source,lastTick,trackCount) {
  const out={};
  let count=0;
  for (const key of ['sections','lyrics']) {
    if (!Object.hasOwn(source,key)) continue;
    const items=source[key];
    if (!Array.isArray(items)) throw TypeError('Invalid list of '+key+'.');
    count+=items.length;
    if (count>MAX_LABELS) throw RangeError(labelLimit);
    out[key]=Array.from({length:items.length},(_,index)=>{
      const entry=items[index];
      const hasTrack=key==='lyrics' && entry!=null && Object.hasOwn(entry,'track');
      if (!entry || typeof entry!=='object' || Array.isArray(entry) ||
          Object.keys(entry).length!==(hasTrack?3:2) ||
          !Object.hasOwn(entry,'tick') || !Object.hasOwn(entry,'text') ||
          !Number.isInteger(entry.tick) || entry.tick<0 || entry.tick>lastTick ||
          !safeText(entry.text) || (hasTrack &&
          (!Number.isInteger(entry.track)||entry.track<0||entry.track>=trackCount)))
        throw TypeError('Invalid '+key+' entry. Use a tick in the song and up to 192 printable characters without markup or links.');
      const label={tick:entry.tick,text:entry.text};
      if (hasTrack) label.track=entry.track;
      return label;
    }).sort((a,b)=>a.tick-b.tick || (a.track??-1)-(b.track??-1));
  }
  return out;
}

// Removing a lane keeps its words on the song. Other lyrics follow their
// original instruments as the track numbers change.
export function removeLane(project,index) {
  const tracks=project.tracks.slice();
  tracks.splice(index,1);
  const out={...project,tracks};
  if (project.lyrics) out.lyrics=project.lyrics.map(({tick,text,track})=>
    track===undefined || track===index?{tick,text}:{tick,text,track:track>index?track-1:track});
  return out;
}
