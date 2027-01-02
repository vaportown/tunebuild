import texel from 'studio-texel';
import {renderBlocks} from './mix.mjs';

let song;
self.onmessage=({data})=>{
  const {id,project,soloStep,soloTrack,soloEvent,startTick,endTick}=data;
  try {
    if (data.preset) {
      const preset=texel.performancePreset(data.preset,data.controls);
      self.postMessage({preset},[preset.buffer]);
      return;
    }
    if (!data.next) song=renderBlocks(project,{texel,soloStep,soloTrack,soloEvent,startTick,endTick});
    const mix=song?.next().value;
    if (!mix) throw Error('The song has ended.');
    if (data.last) song=undefined;
    self.postMessage({id,mix},[mix.left.buffer,mix.right.buffer]);
  } catch (error) {
    song=undefined;
    const message=error instanceof Error?error.message.slice(0,160):'';
    self.postMessage({id,error:message||'Could not render this selection.'});
  }
};
