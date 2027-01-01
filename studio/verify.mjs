import {readFile,realpath,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {readRuntime} from './experiments/blood/runtime.mjs';

const refresh=process.argv[2]==='--refresh';
if (process.argv.length!==(refresh?3:2)) throw Error('Use npm run verify or npm run verify -- --refresh.');
const manifest=new URL('./source-manifest.json',import.meta.url);
const inventory=JSON.parse(await readFile(manifest,'utf8'));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
await readRuntime();
for (const [path,expected] of Object.entries(inventory.sha256)) {
  if (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(path) || path.split('/').some(p=>p==='.'||p==='..'))
    throw Error('Invalid source inventory path.');
  const file=new URL(path,import.meta.url);
  if (await realpath(file)!==fileURLToPath(file)) throw Error('Expected a regular source file at '+path);
  const actual=hash(await readFile(file));
  if (actual!==expected && !refresh) throw Error('Source changed in '+path);
  inventory.sha256[path]=actual;
}
if (refresh) await writeFile(manifest,JSON.stringify(inventory,null,2)+'\n');
console.log(refresh?'Updated':'Verified',Object.keys(inventory.sha256).length,'files and the Blood runtime.');
