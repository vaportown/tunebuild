// CI and Workers Builds run Node without the native Blood toolchain. Keep
// the two compiled inputs small and require a rebuild if their sources move.
import {readFile,readdir,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
const root=new URL('./',import.meta.url),runtime=new URL('../../vendor/blood/',root);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

async function manifest(panel,host) {
  const files=(await readdir(root)).filter(name=>name.endsWith('.blood') || name==='package.lock').sort();
  const sources=Object.fromEntries(await Promise.all(files.map(async name=>[name,hash(await readFile(new URL(name,root)))])));
  return JSON.stringify({compiler:'0.0.29',sources,panel:hash(panel),host:hash(host)},null,2)+'\n';
}

export async function writeRuntime(wasm,host) {
  const panel=Buffer.from(wasm,'base64');
  if (!WebAssembly.validate(panel)) throw Error('Invalid Blood WebAssembly module.');
  await mkdir(runtime,{recursive:true});
  await writeFile(new URL('panel.wasm.gz',runtime),gzipSync(panel,{level:9}));
  await writeFile(new URL('host.js.gz',runtime),gzipSync(host,{level:9}));
  await writeFile(new URL('manifest.json',runtime),await manifest(panel,host));
}

export async function readRuntime() {
  const unpack=async name=>gunzipSync(await readFile(new URL(name,runtime)),{maxOutputLength:4*1024*1024});
  const panel=await unpack('panel.wasm.gz'),host=(await unpack('host.js.gz')).toString();
  const recorded=await readFile(new URL('manifest.json',runtime),'utf8');
  if (recorded!==await manifest(panel,host) || !WebAssembly.validate(panel) || !host.includes('studio-frame'))
    throw Error('Rebuild Studio with Blood 0.0.29. See vendor/blood/README.md.');
  return {wasm:panel.toString('base64'),host};
}
