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
  const manifest = JSON.parse(readFileSync(join(root, 'package.json')));
  const entries = Object.entries(manifest.exports).filter(([, entry]) => entry.types);
  const config = ts.getParsedCommandLineOfConfigFile(join(dir, 'types/tsconfig.json'), {}, ts.sys);
  const program = ts.createProgram([...config.fileNames, ...entries.map(([, entry]) => join(root, entry.types))], config.options);
  const errors = [...config.errors, ...ts.getPreEmitDiagnostics(program)];
  if (errors.length) throw Error(ts.formatDiagnostics(errors, {
    getCanonicalFileName: name => name, getCurrentDirectory: () => dir, getNewLine: () => '\n',
  }));
  const checker = program.getTypeChecker();
  for (const [name, entry] of entries) {
    const source = program.getSourceFile(join(root, entry.types));
    const symbols = checker.getExportsOfModule(checker.getSymbolAtLocation(source));
    const values = symbols.filter(symbol => {
      const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
      return target.flags & ts.SymbolFlags.Value;
    });
    const actual = await import(pathToFileURL(join(root, entry.import)));
    assert.deepEqual(values.map(s => s.getName()).sort(), Object.keys(actual).sort(), name);
  }
} finally {
  rmSync(dir, {recursive: true, force: true});
}
