// These tests only use synthetic app files and an injected command runner.
// No Apple account, keychain, signing identity, SDK, or network is used.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import test from 'node:test';
import {releaseMac} from './release-mac.mjs';

const team = 'TEST012345';
const identity = 'Developer ID Application: Example (' + team + ')';
const submission = '12345678-abcd-abcd-abcd-123456789abc';
const other = 'abcdef12-1234-1234-1234-123456789abc';
const zipName = 'TuneBuild-Mac.zip';
const read = path => readFileSync(path, 'utf8');
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const exe = app => join(app, 'Contents/MacOS/TuneBuild');
const ticket = app => join(app, 'Contents/CodeResources');

function fixture(t) {
  const out = realpathSync(mkdtempSync(join(tmpdir(), 'studio-release-')));
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const html = join(out, 'Studio.html');
  const source = join(out, 'Mac.xcarchive/Products/Applications/TuneBuild.app');
  const symbols = join(out, 'Mac.xcarchive/dSYMs/TuneBuild.app.dSYM');
  const output = join(out, zipName);
  const state = join(out, 'MacRelease.json');
  const dir = () => join(out, JSON.parse(read(state)).workspace);
  const meta = {CFBundleIdentifier: 'build.tune.studio', CFBundleShortVersionString: '1.0', CFBundleVersion: '1'};
  const bundle = {...meta, CFBundleExecutable: 'TuneBuild', CFBundleName: 'TuneBuild', CFBundlePackageType: 'APPL',
    NSPrincipalClass: 'NSApplication'};
  for (const part of ['MacOS', 'Resources', '_CodeSignature'])
    mkdirSync(join(source, 'Contents', part), {recursive: true});
  mkdirSync(symbols, {recursive: true});
  writeFileSync(html, 'test editor');
  writeFileSync(exe(source), 'synthetic', {mode: 0o700});
  writeFileSync(join(source, 'Contents/Info.plist'), 'test plist');
  writeFileSync(join(source, 'Contents/Resources/Studio.html'), read(html));
  writeFileSync(join(source, 'Contents/Resources/AppIcon.icns'), 'test icon');
  writeFileSync(join(source, 'Contents/_CodeSignature/CodeResources'), 'test signature');

  const options = {TUNE_DEVELOPER_ID: identity, TUNE_NOTARY_PROFILE: 'mock profile'};
  const f = {out, html, source, output, state, options, dir, bundle,
    decision: 'Accepted', architecture: 'x86_64 arm64', calls: []};
  const count = name => f.calls.filter(item => item === name).length;
  function run(tool, ...args) {
    const a = args[0], b = args[1], target = args.at(-1);
    const name = tool === 'xcrun' ? a + ' ' + b : tool + ' ' + a;
    f.calls.push(name);
    if (f.fail === name) throw Error('Simulated interruption at ' + name);
    if (tool === 'plutil' && a === '-extract') return JSON.stringify({...meta, ApplicationPath: 'Applications/TuneBuild.app'});
    if (tool === 'plutil' && a === '-convert') return JSON.stringify(bundle);
    if (tool === 'lipo') return f.architecture;
    if (name === 'dwarfdump --uuid') return 'UUID: ' + submission + ' (arm64) fake\nUUID: '
      + (f.wrongSymbols && target === symbols ? submission : other) + ' (x86_64) fake';
    if (tool === 'ditto') {
      if (a === '-c') {
        const files = {};
        for (const path of readdirSync(args[3], {recursive: true})) {
          const file = join(args[3], path);
          if (statSync(file).isFile()) files[path] = read(file);
        }
        writeFileSync(target, JSON.stringify(files), {flag: 'wx'});
      } else if (a === '-x') {
        const app = join(target, 'TuneBuild.app');
        for (const [path, data] of Object.entries(JSON.parse(read(args[2])))) {
          const file = join(app, path);
          mkdirSync(dirname(file), {recursive: true});
          writeFileSync(file, data, {mode: 0o700});
        }
        if (f.extraFile) writeFileSync(join(target, 'extra'), 'other');
        if (f.changedAfterStaple && existsSync(ticket(app))) writeFileSync(exe(app), 'signed, different binary');
      } else cpSync(a, b, {recursive: true});
      return '';
    }
    if (name === 'codesign --force') {
      assert.deepEqual(args.slice(0, -1), ['--force', '--timestamp', '--options', 'runtime', '--sign', identity]);
      writeFileSync(exe(target), 'signed');
      return '';
    }
    if (name === 'codesign --verify') {
      assert.deepEqual(args.slice(0, -1), ['--verify', '--strict', '--all-architectures']);
      return '';
    }
    if (name === 'codesign --display') {
      const prefix = 'Identifier=' + meta.CFBundleIdentifier + '\n';
      if (!read(exe(target)).startsWith('signed')) return prefix + 'Signature=adhoc';
      let detail = 'Authority=' + identity + '\nTeamIdentifier=' + team
        + '\nCodeDirectory v=20500 size=12 flags=0x10000(runtime) hashes=1\nTimestamp=example';
      if (args[3] === 'x86_64' && f.omit) detail = detail.replace(f.omit, '');
      return prefix + detail;
    }
    if (a === 'notarytool') {
      assert.equal(args[args.indexOf('--keychain-profile') + 1], options.TUNE_NOTARY_PROFILE);
      const id = args[2];
      if (b === 'submit') {
        f.submitted = hash(id);
        f.onSubmit?.();
        return JSON.stringify({id: submission});
      }
      if (b === 'info') return JSON.stringify({id, status: 'In Progress'});
      if (b === 'wait') return JSON.stringify({id, status: f.decision});
      if (b === 'log') return JSON.stringify({jobId: f.wrongJob || id, status: f.decision,
        sha256: id === submission ? f.submitted : '0'.repeat(64), issues: f.decision === 'Invalid' ? ['fixture'] : []});
    }
    if (name === 'stapler staple') {
      writeFileSync(ticket(target), 'stapled', {flag: 'wx'});
      return '';
    }
    if (name === 'stapler validate') return assert.equal(read(ticket(target)), 'stapled');
    if (tool === 'spctl') {
      assert.equal(read(ticket(target)), 'stapled');
      assert.deepEqual(args.slice(0, -1), ['--assess', '--type', 'execute', '--verbose=4']);
      return f.assessment || 'accepted\nsource=Notarized Developer ID';
    }
    if (tool === 'syspolicy_check' && a === 'distribution') return '';
    throw Error('Unexpected tool ' + name);
  }
  f.go = action => releaseMac(action, html, out, options, run, () => {});
  f.count = count;
  return f;
}

test('signing is private and repeatable, final download contains the ticket and survives independent verification', t => {
  const f = fixture(t);
  f.go('check-mac');
  assert.equal(f.count('codesign --force'), 0);
  f.go('sign-mac');
  f.go('sign-mac');
  const zip = join(f.dir(), 'Submission.zip');
  assert.equal(f.count('codesign --force'), 1);
  assert.equal(f.count('notarytool submit'), 0);
  assert.equal(existsSync(f.output), false);
  assert.throws(() => f.go('verify-mac'), /No verified release/);
  f.go('notarize-mac');
  assert.equal(hash(zip), f.submitted);
  assert.notEqual(hash(f.output), f.submitted);
  assert.equal(JSON.parse(read(f.output))['Contents/CodeResources'], 'stapled');
  assert.equal(read(f.output + '.sha256'), hash(f.output) + '  ' + zipName + '\n');
  assert.equal(read(exe(f.source)), 'synthetic');
  delete f.options.TUNE_DEVELOPER_ID;
  delete f.options.TUNE_NOTARY_PROFILE;
  f.go('verify-mac');
  f.go('resume-mac');
  assert.equal(f.count('notarytool submit'), 1);
  assert.equal(f.count('notarytool log'), 1);
  assert.equal(f.count('stapler staple'), 1);
  assert.equal(f.count('spctl --assess'), 3);
  assert.equal(f.count('syspolicy_check distribution'), 3);
});

test('preflight rejects other projects, previews, editors, slices, symbols, and symlinks before signing', t => {
  const f = fixture(t);
  f.options.TUNE_VERSION = '2.0';
  assert.throws(() => f.go('sign-mac'), /Wrong Mac archive/);
  delete f.options.TUNE_VERSION;
  f.bundle.CFBundleIdentifier += '.check';
  assert.throws(() => f.go('sign-mac'), /Unexpected app CFBundleIdentifier/);
  f.bundle.CFBundleIdentifier = 'build.tune.studio';
  f.architecture = 'arm64';
  assert.throws(() => f.go('sign-mac'), /universal/);
  f.architecture = 'arm64 x86_64';
  f.wrongSymbols = true;
  assert.throws(() => f.go('sign-mac'), /symbols/);
  f.wrongSymbols = false;
  writeFileSync(f.html, 'different editor');
  assert.throws(() => f.go('sign-mac'), /Studio.html differs/);
  writeFileSync(f.html, 'test editor');
  const icon = join(f.source, 'Contents/Resources/AppIcon.icns');
  unlinkSync(icon);
  symlinkSync(f.html, icon);
  assert.throws(() => f.go('sign-mac'), /Unexpected link/);
  assert.equal(f.count('codesign --force'), 0);
});

test('both signatures require the selected Developer ID, hardened runtime and timestamp', t => {
  const f = fixture(t);
  for (const omit of ['Authority=', 'TeamIdentifier=', 'runtime', 'Timestamp=']) {
    f.omit = omit;
    assert.throws(() => f.go('sign-mac'), /Developer ID/);
    assert.equal(existsSync(f.state), false);
  }
  f.omit = '';
  f.fail = 'codesign --force';
  assert.throws(() => f.go('sign-mac'), /interruption/);
  f.fail = '';
  f.go('sign-mac');
  assert.equal(f.count('notarytool submit'), 0);
});

test('profile and signing checks, accidental resume, and altered submissions cannot trigger an upload', t => {
  const f = fixture(t);
  f.options.TUNE_DEVELOPER_ID = 'Apple Distribution: Example (' + team + ')';
  assert.throws(() => f.go('sign-mac'), /Developer ID/);
  f.options.TUNE_DEVELOPER_ID = identity;
  f.go('sign-mac');
  f.options.TUNE_NOTARY_PROFILE = '';
  assert.throws(() => f.go('notarize-mac'), /TUNE_NOTARY_PROFILE/);
  f.options.TUNE_NOTARY_PROFILE = 'mock profile';
  assert.throws(() => f.go('resume-mac'), /No pending submission/);
  f.extraFile = true;
  assert.throws(() => f.go('notarize-mac'), /Unexpected ZIP/);
  f.extraFile = false;
  writeFileSync(join(f.dir(), 'Submission.zip'), 'unrelated');
  assert.throws(() => f.go('notarize-mac'), /submission ZIP changed/);
  assert.equal(f.count('notarytool submit'), 0);
});


test('lost submit response requires an operator ID and a matching Apple digest before adoption', t => {
  const f = fixture(t);
  f.go('sign-mac');
  f.onSubmit = () => {
    assert.throws(() => f.go('notarize-mac'), /TUNE_NOTARY_ID/);
    throw Error('upload response lost');
  };
  assert.throws(() => f.go('notarize-mac'), /response lost/);
  assert.throws(() => f.go('notarize-mac'), /TUNE_NOTARY_ID/);
  f.options.TUNE_NOTARY_ID = '--wrong';
  assert.throws(() => f.go('resume-mac'), /TUNE_NOTARY_ID/);
  f.options.TUNE_NOTARY_ID = other;
  assert.throws(() => f.go('resume-mac'), /does not match/);
  assert.equal(existsSync(join(f.dir(), 'Submission.json')), false);
  assert.equal(existsSync(f.output), false);
  f.options.TUNE_NOTARY_ID = submission.toUpperCase();
  f.go('resume-mac');
  assert.equal(f.count('notarytool submit'), 1);
  delete f.options.TUNE_NOTARY_ID;
  f.go('verify-mac');
});

test('a saved ID survives a wait timeout, a stale ID, and a mismatched Apple response', t => {
  const f = fixture(t);
  f.go('sign-mac');
  f.fail = 'notarytool wait';
  assert.throws(() => f.go('notarize-mac'), /interruption/);
  assert.equal(JSON.parse(read(join(f.dir(), 'Submission.json'))).id, submission);
  f.fail = '';
  f.options.TUNE_NOTARY_ID = other;
  assert.throws(() => f.go('resume-mac'), /Different submission/);
  delete f.options.TUNE_NOTARY_ID;
  f.wrongJob = other;
  assert.throws(() => f.go('resume-mac'), /does not match/);
  assert.equal(existsSync(f.output), false);
  f.wrongJob = undefined;
  f.go('notarize-mac');
  assert.equal(f.count('notarytool submit'), 1);
  assert.equal(f.count('stapler staple'), 1);
});

test('rejection preserves the decision and never staples or publishes', t => {
  const f = fixture(t);
  f.go('sign-mac');
  f.decision = 'Invalid';
  assert.throws(() => f.go('notarize-mac'), /did not accept/);
  const result = JSON.parse(read(join(f.dir(), 'Notarization.json')));
  assert.deepEqual(result.issues, ['fixture']);
  assert.throws(() => f.go('resume-mac'), /did not accept/);
  assert.equal(f.count('notarytool submit'), 1);
  assert.equal(f.count('stapler staple'), 0);
  assert.equal(existsSync(f.output), false);
});

test('ticket, content, Gatekeeper, and distribution checks fail closed and can resume from acceptance', t => {
  const f = fixture(t);
  f.go('sign-mac');
  f.fail = 'stapler staple';
  assert.throws(() => f.go('notarize-mac'), /interruption/);
  delete f.options.TUNE_NOTARY_PROFILE;
  for (const fail of ['stapler validate', 'spctl --assess', 'syspolicy_check distribution']) {
    f.fail = fail;
    assert.throws(() => f.go('resume-mac'), /interruption/);
    assert.equal(existsSync(f.output), false);
  }
  f.fail = '';
  f.changedAfterStaple = true;
  assert.throws(() => f.go('resume-mac'), /executable or resources/);
  f.changedAfterStaple = false;
  f.assessment = 'accepted\nsource=User Override';
  assert.throws(() => f.go('resume-mac'), /Gatekeeper/);
  assert.equal(existsSync(f.output), false);
  f.assessment = '';
  f.go('resume-mac');
  assert.equal(f.count('notarytool submit'), 1);
  assert.equal(f.count('notarytool log'), 1);
});

test('publish resumes after either missing file, and refuses a foreign ZIP or checksum', t => {
  const f = fixture(t);
  f.go('sign-mac');
  f.go('notarize-mac');
  const checksum = f.output + '.sha256';
  const line = read(checksum);
  unlinkSync(checksum);
  unlinkSync(f.output);
  f.go('resume-mac');
  assert.equal(read(checksum), line);
  unlinkSync(checksum);
  f.go('resume-mac');
  assert.equal(read(checksum), line);
  writeFileSync(checksum, 'different');
  assert.throws(() => f.go('resume-mac'), /Different release checksum/);
  assert.equal(read(checksum), 'different');
  writeFileSync(checksum, line);
  unlinkSync(f.output);
  writeFileSync(f.output, 'unrelated');
  assert.throws(() => f.go('resume-mac'), /Different release ZIP/);
  assert.throws(() => f.go('verify-mac'), /Different release ZIP/);
  assert.equal(read(f.output), 'unrelated');
  assert.equal(f.count('notarytool submit'), 1);
  assert.equal(f.count('stapler staple'), 1);
});

test('unrelated artifacts and dangling links block work before any signing or upload', t => {
  const f = fixture(t);
  symlinkSync(join(f.out, 'missing'), f.output);
  assert.throws(() => f.go('sign-mac'), /already exists/);
  assert.equal(f.count('codesign --force'), 0);
  unlinkSync(f.output);
  f.go('sign-mac');
  writeFileSync(f.output, 'prior build');
  assert.throws(() => f.go('notarize-mac'), /already exists/);
  assert.equal(read(f.output), 'prior build');
  assert.equal(f.count('notarytool submit'), 0);
});

test('shell refuses an occupied preparation folder and iOS output before invoking any build or signing tool', t => {
  const f = fixture(t);
  symlinkSync(join(f.out, 'missing'), join(f.out, 'TuneBuild.ipa'));
  for (const command of ['prepare', 'sign-ios']) {
    const result = spawnSync('/bin/bash', ['./distribute.sh', command, f.html, f.out], {
      cwd: import.meta.dirname, env: {PATH: '/usr/bin:/bin'}, encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /fresh output directory/);
  }
});

test('archive and profile mismatches stop distribution even when Bash ignores errexit', () => {
  const script = read(new URL('distribute.sh', import.meta.url));
  const guards = script.split('\n').filter(line => /^\s*\[\[ (?:-n "\$uuids"|\$\(plutil -extract Entitlements\.)/.test(line));
  assert.equal(guards.length, 3);
  const verify = (uuid, application, debug) => spawnSync('/bin/bash', ['-c', `
    set +e
    uuids="archived (arm64)"
    team=TEST
    identifier=studio
    xcrun() { echo "UUID: $UUID (arm64)"; }
    plutil() {
      case "$2" in
        Entitlements.application-identifier) echo "$APPLICATION" ;;
        Entitlements.get-task-allow) echo "$DEBUG" ;;
        *) exit 2 ;;
      esac
    }
    ${guards.join('\n')}
    exit 0
  `], {env:{PATH:'/bin:/usr/bin', UUID:uuid, APPLICATION:application, DEBUG:debug}}).status;
  assert.equal(verify('archived', 'TEST.studio', 'false'), 0);
  assert.equal(verify('wrong', 'TEST.studio', 'false'), 1);
  assert.equal(verify('archived', 'TEST.other', 'false'), 1);
  assert.equal(verify('archived', 'TEST.studio', 'true'), 1);
});
