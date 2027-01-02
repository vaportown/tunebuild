// Resolve the browser shipped for this Playwright version. Keep the headless
// shell and its mute option, and merge macOS launch features into one switch.
import {realpathSync} from 'node:fs';
import {createRequire} from 'node:module';
import {chromium,webkit} from 'playwright-core';
const {registry,server}=createRequire(import.meta.url)('playwright-core/lib/coreBundle');

export async function launchPlayback(engine,{disableGPU=false,userGesture=false}={}){
  const chrome=engine===chromium;
  if(!chrome&&engine!==webkit)throw Error('Choose Chromium or WebKit.');
  const shell=chrome?'chromium-headless-shell':'webkit';
  const path=registry.registry.findExecutable(shell).executablePathOrDie();
  if(realpathSync(path)!==path||path.includes('Google Chrome.app/'))throw Error('Use the provisioned Playwright browser.');
  const options={headless:true};
  if(chrome){
    const runtime=server.createPlaywright({sdkLanguage:'javascript',isInternalPlaywright:true});
    const args=await runtime.chromium.defaultArgs({headless:true},false,'');
    const before=args.find(a=>a.startsWith('--disable-features='));
    if(!before||!args.includes('--mute-audio'))throw Error('Review the Playwright launch flags.');
    const features=new Set([...before.split('=')[1].split(','),'PaintHolding','MacAppCodeSignClone']);
    Object.assign(options,{chromiumSandbox:true,ignoreDefaultArgs:[before],args:['--disable-features='+[...features].join(',')]});
    if(userGesture)options.args.push('--autoplay-policy=user-gesture-required');
    if(disableGPU)options.args.push('--disable-gpu');
  }
  const browser=await engine.launch(options);
  console.log(path,browser.version());
  return browser;
}

// Read samples after the instrument and before a silent output gain.
export function meterInstrument() {
  const meters=[],connect=AudioNode.prototype.connect;
  window.testPlayback=()=>meters.some(m=>m());
  AudioNode.prototype.connect=function(to,...args) {
    if (to!==this.context.destination) return connect.call(this,to,...args);
    const meter=this.context.createAnalyser(),mute=this.context.createGain();
    mute.gain.value=0;
    connect.call(this,meter);connect.call(meter,mute);connect.call(mute,to);
    const data=new Float32Array(meter.fftSize);
    if (this instanceof AudioWorkletNode) meters.push(()=>{
      meter.getFloatTimeDomainData(data);
      return data.some(x=>Math.abs(x)>.0001);
    });
    return to;
  };
}
