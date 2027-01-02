// Build offline documents with their licenses embedded. Each module used by
// the worker and the editor must resolve inside this package.
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {readRuntime} from './runtime.mjs';
import {offlineDocument} from './offline.mjs';

const dir=new URL('./',import.meta.url);
const vendor=new URL('../../vendor/blood/',dir);
const root=new URL('../../',dir);
const pkg=JSON.parse(await readFile(new URL('package.json',root),'utf8'));
const manifest=JSON.parse(await readFile(new URL('source-manifest.json',root),'utf8'));
const license=pkg.license==='MIT'?'TuneBuild Studio\n\n'+await readFile(new URL('LICENSE',root),'utf8')+'\n':'';
const notices=license+await readFile(new URL('NOTICES.txt',vendor),'utf8');
const credit='<template id="licenses">'+notices.replaceAll('&','&amp;').replaceAll('<','&lt;')+'</template>';
const {wasm,host}=await readRuntime();
const template=await readFile(new URL('studio.html',dir),'utf8');
if (template.split('<!-- studio -->').length!==2) throw Error('Check the script and license insertion point in studio.html.');
await mkdir(new URL('build/',dir),{recursive:true});

async function buildEditor(texel,name) {
  const instrument={
    name:'studio-instrument',
    setup(b) {
      b.onResolve({filter:/^studio-texel$/},()=>({path:'texel',namespace:'studio'}));
      b.onLoad({filter:/.*/,namespace:'studio'},()=>({
        contents:texel?"import * as texel from 'tunebuild/texel'; export default texel":'export default null',
        resolveDir:fileURLToPath(dir),
      }));
    },
  };
  const sdk=pkg.devDependencies.tunebuild.slice(5)+'/';
  async function bundle(entry,options={}) {
    const result=await build({absWorkingDir:fileURLToPath(root),entryPoints:[entry],platform:'browser',
      write:false,bundle:true,minify:true,format:'iife',metafile:true,plugins:[instrument],...options});
    const modules=Object.keys(Object.values(result.metafile.outputs)[0].inputs);
    for (const path of modules) {
      if (path==='studio:texel' || path==='src/audition-render.mjs') continue;
      if (/^experiments\/blood\/(?:(?:project|audio)\/)?[\w-]+\.mjs$/.test(path)) continue;
      if (path==='vendor/felt/runtime.mjs' && Object.hasOwn(manifest.sha256,path)) continue;
      if (texel && path.startsWith(sdk) && /\.(?:mjs|js)$/.test(path) && Object.hasOwn(manifest.sha256,path)) continue;
      if (/^node_modules\/vapor-music\/(?:audio\/|track\/|check\.mjs$)/.test(path)) continue;
      throw Error('Unexpected module in the offline editor: '+path);
    }
    return result.outputFiles[0].text.replaceAll(/<\/script/gi,'<\\/script');
  }
  const base={'import.meta.url':'globalThis.location.href'};
  const worker=await bundle('experiments/blood/audio/worker.mjs',{define:base});
  const moduleText=async name=>texel?bundle(sdk+'src/'+name,{format:'esm'}):'';
  const adapter=await bundle('experiments/blood/adapter.mjs',{globalName:'studio',
    define:{...base,__AUDIO_WORKER__:JSON.stringify(worker),__PANEL__:JSON.stringify(wasm),
      __TEXEL_WORKER__:JSON.stringify(await moduleText('texel-worker.js')),
      __TEXEL_WORKLET__:JSON.stringify(await moduleText('texel-worklet.js'))}});
  const html=offlineDocument(template,credit,adapter+'\n'+host,texel);
  await writeFile(new URL('build/'+name,dir),html);
  console.log('Built',name,Buffer.byteLength(html),'bytes, SHA-256',createHash('sha256').update(html).digest('hex'));
}

await buildEditor(true,'Studio.html');
await buildEditor(false,'Core.html');
await writeFile(new URL('build/NOTICES.txt',dir),notices);
