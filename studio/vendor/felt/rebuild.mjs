// SPDX-License-Identifier: MIT
// Run with Blood 0.0.30 and a local checkout of anomalyco/blood-sound.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const revision='16b3b76f1fb5b42344ddc04fe78a2d3c9e6d548e';
if (process.argv.length!==3) throw Error('Pass the path to the Blood Sound checkout.');
const repo=resolve(process.argv[2]);
const git=(...args)=>execFileSync('git',['--no-replace-objects','-C',repo,...args],{maxBuffer:128*1024*1024});
const version=execFileSync('blood',['--version'],{encoding:'utf8'});
if (!/^blood 0\.0\.30\b/.test(version)) throw Error('Use Blood 0.0.30 for the felt upright.');
const root=mkdtempSync(join(tmpdir(),'studio-felt-'));
try {
  // Read only the identified revision. No demos, plug-ins, jobs, or local edits.
  const files=git('ls-tree','-r','--name-only',revision,'pkg/sounds').toString().split('\n')
    .filter(f=>/^pkg\/sounds\/(?:package\.blood|(?:core|dsp|phys|score|synth|voice|tests)\/[a-zA-Z0-9_./-]+\.blood)$/.test(f));
  const input=files.map(f=>revision+':'+f+'\n').join('');
  const blobs=execFileSync('git',['--no-replace-objects','-C',repo,'cat-file','--batch'],{input,maxBuffer:128*1024*1024});
  let offset=0;
  for(const file of files) {
    const next=blobs.indexOf(10,offset),head=blobs.toString('ascii',offset,next).split(' ');
    if(head[1]!=='blob'||file.includes('..'))throw Error('Missing pinned source '+file);
    const end=next+1+Number(head[2]);
    mkdirSync(join(root,file,'..'),{recursive:true});
    writeFileSync(join(root,file),blobs.subarray(next+1,end));
    offset=end+1;
  }
  mkdirSync(join(root,'felt'));
  for(const f of ['package.blood','voice.blood'])writeFileSync(join(root,'felt',f),readFileSync(new URL(f,import.meta.url)));
  writeFileSync(join(root,'workspace.blood'),'Workspace {\n    toolchain: "0.0.30"\n    members: ["pkg/sounds", "felt"]\n    default: ["felt"]\n}\n');
  execFileSync('blood',['build','studio.felt','--offline','--release','--opt','3','--target','wasm32-unknown-unknown','--emit','cdylib','--wasm-stack-size','4194304','-o','felt.wasm'],{cwd:root,stdio:'inherit'});
  const wasm=readFileSync(join(root,'felt.wasm'));
  const module=new WebAssembly.Module(wasm);
  if(WebAssembly.Module.imports(module).length || !WebAssembly.Module.exports(module).some(e=>e.name==='studio_felt'))
    throw Error('Check the standalone piano exports.');
  const sha=createHash('sha256').update(wasm).digest('hex');
  writeFileSync(new URL('runtime.mjs',import.meta.url),'// Blood Sound '+revision+', MIT. See vendor/blood/NOTICES.txt.\n// SHA-256 '+sha+'\nexport default '+JSON.stringify(wasm.toString('base64'))+';\n');
  console.log(sha);
} finally {
  rmSync(root,{force:true,recursive:true});
}
