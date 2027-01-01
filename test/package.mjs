// SPDX-License-Identifier: MIT
// Use the tarball so a declaration omitted from the package fails here too.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';

const dir = mkdtempSync(join(tmpdir(), 'tunebuild-types-'));
try {
  const [pack] = JSON.parse(execFileSync(process.execPath, [process.env.npm_execpath,
    'pack', '--ignore-scripts', '--json', '--pack-destination', dir]));
  execFileSync(process.execPath, [process.env.npm_execpath, 'install', '--prefix', dir, '--offline',
    '--no-audit', '--no-fund', '--ignore-scripts', join(dir, pack.filename)]);
  cpSync('test/types', join(dir, 'types'), {recursive: true});

  const root = join(dir, 'node_modules/tunebuild');
  assert.ok(!pack.files.some(({path})=>path.startsWith('studio/')), 'Studio ships separately from the SDK');
  const manifest = JSON.parse(readFileSync(join(root, 'package.json')));
  const entries = Object.entries(manifest.exports).filter(([, entry]) => entry.types);
  const config = ts.getParsedCommandLineOfConfigFile(join(dir, 'types/tsconfig.json'), {}, ts.sys);
  const program = ts.createProgram([...config.fileNames, ...entries.map(([, entry]) => join(root, entry.types))], config.options);
  const errors = [...config.errors, ...ts.getPreEmitDiagnostics(program)];
  if (errors.length) throw Error(ts.formatDiagnostics(errors, {
    getCanonicalFileName: name => name, getCurrentDirectory: () => dir, getNewLine: () => '\n',
  }));
  const checker = program.getTypeChecker();
  // Standalone exports must load before the optional engine is present.
  const shared = './edits/bundler';
  const modules = new Map();
  for (const [name, entry] of entries.sort(([a],[b]) => Number(a === shared) - Number(b === shared))) {
    if (name === shared) {
      const peer = 'node_modules/vapor-music';
      assert.equal(manifest.peerDependencies['vapor-music'], JSON.parse(readFileSync(join(peer, 'package.json'))).version);
      cpSync(peer, join(dir, peer), {recursive:true});
    }
    const source = program.getSourceFile(join(root, entry.types));
    const symbols = checker.getExportsOfModule(checker.getSymbolAtLocation(source));
    const values = symbols.filter(symbol => {
      const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
      return target.flags & ts.SymbolFlags.Value;
    });
    const actual = await import(pathToFileURL(join(root, entry.import)));
    modules.set(name, actual);
    assert.deepEqual(values.map(s => s.getName()).sort(), Object.keys(actual).sort(), name);
  }
  const standalone = modules.get('./edits'), bundler = modules.get(shared);
  // Worker and worklet URLs resolve beside the public Texel module.
  const texel = modules.get('./texel');
  assert.deepEqual(texel.readPreset(texel.vstPreset(texel.presets[0])), texel.presets[0]);
  for (const name of ['texel', 'texel-worker', 'texel-worklet', 'texel-editor']) {
    const entry = manifest.exports['./' + name];
    assert.equal(entry.import ?? entry, './dist/' + name + '.js');
    assert.match(readFileSync(join(root, 'dist', name + '.js'), 'utf8'), /^\/\*! Texel, MIT\./);
  }
  const command = modules.get('./edit-plan').parseDirection('add 3 hits in 7 on clave');
  const score = 'v19/tempo=120/human=0/d:kit/A=bars:2;d.c:..x./form=A.A';
  function preview(api) {
    const original = api.createProject(score);
    const undo = api.encodeProjectFile(original);
    const candidate = api.applyDirection(original, command);
    assert.notEqual(candidate.project.score, score);
    assert.deepEqual(api.decodeProjectFile(undo).project, original);
    assert.equal(original.score, score);
    return api.encodeProjectFile(candidate.project);
  }
  assert.equal(preview(standalone), preview(bundler));
  for (const name of ['edits.js','edit-plan.js']) {
    assert.match(readFileSync(join(root,'dist',name),'utf8'), /^\/\*! tunebuild, MIT\./);
    assert.ok(readFileSync(join(root,'dist','LICENSE.md'),'utf8').includes(name));
  }
} finally {
  rmSync(dir, {recursive: true, force: true});
}
