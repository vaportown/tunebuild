// Recreate both inputs from the locked Blood packages. Verification leaves
// the distributed runtime alone. Use --write after editing the panel.
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,realpath} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {readRuntime,writeRuntime} from './runtime.mjs';

const write=process.argv[2]==='--write';
if (process.argv.length!==(write?3:2)) throw Error('Use npm run rebuild:blood or npm run rebuild:blood -- --write.');
const cwd=fileURLToPath(new URL('./',import.meta.url));
const version=execFileSync('blood',['--version'],{cwd,encoding:'utf8'});
if (!/^blood 0\.0\.29\b/.test(version)) throw Error('Install Blood 0.0.29 before rebuilding Studio.');
const run=(...args)=>execFileSync('blood',[...args,'--frozen'],{cwd,stdio:'inherit'});
const panel=join(cwd,'build/panel.wasm');
await mkdir(join(cwd,'build'),{recursive:true});
run('pkg','fetch');
run('check');
run('test');
run('build','--offline','--target','wasm32-unknown-unknown','--emit','cdylib','-o',panel);

const lock=await readFile(join(cwd,'package.lock'),'utf8');
const digest=lock.match(/name: "ui\.web"[^}]*hash: "blake3:([0-9a-f]{64})"/)?.[1];
if (!digest) throw Error('Check the ui.web package in package.lock.');
const cache=process.env.XDG_CACHE_HOME??join(homedir(),'.cache');
const entry=await realpath(join(cache,'blood/v1/pkgs',digest,'js/host.js'));
const redraw={
  name:'studio-frame',
  setup(b) {
    b.onLoad({filter:/[\\/]host\.js$/},async({path})=>{
      if (path!==entry) return;
      const source=await readFile(path,'utf8');
      // Send Studio redraws through the host's own frame pump.
      const at="listen(window, 'resize', resize)";
      if (source.split(at).length!==2) throw Error('Check the ui.web frame listener.');
      return {contents:source.replace(at,at+"\n    listen(surface, 'studio-frame', () => send())")};
    });
  },
};
const result=await build({entryPoints:[entry],write:false,bundle:true,platform:'browser',format:'esm',
  minify:true,plugins:[redraw],define:{fetch:'studio.asset','WebAssembly.instantiate':'studio.mount'}});
const host=result.outputFiles[0].text.replaceAll(/<\/script/gi,'<\\/script');
const wasm=await readFile(panel,'base64');
if (write) await writeRuntime(wasm,host);
const pinned=await readRuntime();
if (host!==pinned.host || wasm!==pinned.wasm) throw Error('The rebuilt Blood runtime differs from vendor/blood. Compare compiler and linker versions before replacing it.');
console.log('Verified the Blood panel and browser host against vendor/blood.');
