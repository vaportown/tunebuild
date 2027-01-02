// Developer ID releases only. Keep the zip submitted to Apple separate from
// the zip for customers. All receipts are create-once files on the same volume.
import {spawnSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {
  linkSync, lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync,
  rmSync, unlinkSync, writeFileSync,
} from 'node:fs';
import {basename, join, resolve} from 'node:path';
import {argv, env} from 'node:process';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';

const product = 'TuneBuild-Mac.zip';
const appName = 'TuneBuild.app';
const cpus = ['arm64', 'x86_64'];
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const stat = file => lstatSync(file, {throwIfNoEntry: false});
const digest = data => createHash('sha256').update(data).digest('hex');

function requireValue(valid, message) {
  if (!valid) throw Error(message);
}
function bytes(file) {
  requireValue(stat(file)?.isFile(), 'Expected a regular file at ' + file);
  return readFileSync(file);
}
function folder(path) {
  requireValue(stat(path)?.isDirectory() && realpathSync(path) === path, 'Expected a directory without links at ' + path);
  return path;
}
function json(path) {
  return JSON.parse(bytes(path));
}
function create(path, data) {
  const temp = path + '.' + randomUUID();
  writeFileSync(temp, data, {flag: 'wx', mode: 0o600, flush: true});
  try { linkSync(temp, path); } finally { unlinkSync(temp); }
}
function record(path, object) {
  create(path, JSON.stringify(object, null, 2) + '\n');
}
function tool(command, ...args) {
  const bin = command === 'spctl' ? '/usr/sbin/spctl' : '/usr/bin/' + command;
  const result = spawnSync(bin, args, {encoding: 'utf8', maxBuffer: 16 * 1024 * 1024});
  const action = command === 'xcrun' ? args.slice(0, 2).join(' ') : command;
  // Don't echo authentication diagnostics or the full command line.
  if (result.status !== 0) throw Error(action + ' failed.' + (args[0] === 'notarytool' ? '' : ' ' + (result.stderr || '').trim()));
  return (command === 'codesign' || command === 'spctl' ? result.stdout + result.stderr : result.stdout).trim();
}

function developerTeam(identity) {
  const team = /^Developer ID Application: [^\r\n]+ \(([A-Z0-9]{10})\)$/.exec(identity)?.[1];
  requireValue(team, 'Set TUNE_DEVELOPER_ID to the full Developer ID Application identity, including the team ID.');
  return team;
}

function validateBundle(run, app, expected, identity, stapled = false) {
  folder(app);
  const directories = ['Contents', 'Contents/MacOS', 'Contents/Resources', 'Contents/_CodeSignature'];
  const contents = ['Contents/Info.plist', 'Contents/MacOS/TuneBuild', 'Contents/Resources/AppIcon.icns',
    'Contents/Resources/Studio.html', 'Contents/_CodeSignature/CodeResources'];
  for (const item of readdirSync(app, {recursive: true, withFileTypes: true})) {
    const name = join(item.parentPath, item.name).slice(app.length + 1);
    requireValue(item.isFile() || item.isDirectory(), 'Unexpected link or special file in the app.');
    requireValue(item.isDirectory() ? directories.includes(name)
      : contents.includes(name) || (stapled && name === 'Contents/CodeResources'),
      'Unexpected app content at ' + name);
  }
  const root = join(app, 'Contents');
  const plist = join(root, 'Info.plist');
  const binary = join(root, 'MacOS/TuneBuild');
  const editor = bytes(join(root, 'Resources/Studio.html'));
  requireValue(editor.length && digest(editor) === expected.html, 'The embedded Studio.html differs from the selected editor.');
  const metadata = JSON.parse(run('plutil', '-convert', 'json', '-o', '-', plist));
  for (const [key, value] of Object.entries({...expected.bundle, CFBundleExecutable: 'TuneBuild',
    CFBundleName: 'TuneBuild', CFBundlePackageType: 'APPL', NSPrincipalClass: 'NSApplication'}))
    requireValue(metadata[key] === value, 'Unexpected app ' + key + '.');
  requireValue(stat(binary)?.mode & 0o111, 'The app binary is not executable.');
  requireValue(run('lipo', '-archs', binary).split(/\s+/).sort().join(' ') === cpus.join(' '),
    'Expected a universal arm64 and x86_64 binary.');
  requireValue(uuids(run, binary) === expected.uuids, 'The app binary and archive symbols do not match.');
  run('codesign', '--verify', '--strict', '--all-architectures', app);
  for (const cpu of cpus) {
    const detail = run('codesign', '--display', '--verbose=4', '--arch', cpu, app);
    const lines = detail.split('\n');
    requireValue(lines.includes('Identifier=' + metadata.CFBundleIdentifier), 'Wrong signature bundle ID.');
    if (!identity) {
      requireValue(lines.includes('Signature=adhoc'), 'Use the ad hoc Mac archive from prepare.');
      continue;
    }
    requireValue(lines.includes('Authority=' + identity) && lines.includes('TeamIdentifier=' + developerTeam(identity)),
      'The signed app has a different Developer ID.');
    requireValue(/^CodeDirectory .* flags=0x[\da-f]+\([^)]*\bruntime\b/m.test(detail)
      && /^Timestamp=.+/m.test(detail), 'The Developer ID signature needs the hardened runtime and a secure timestamp.');
  }
  return {executable: digest(bytes(binary)), plist: digest(bytes(plist)), icon: digest(bytes(join(root, 'Resources/AppIcon.icns')))};
}

function uuids(run, file) {
  const lines = run('xcrun', 'dwarfdump', '--uuid', file).split('\n');
  const ids = lines.map(line => /^UUID: ([\da-f-]+) \((arm64|x86_64)\) /i.exec(line));
  requireValue(ids.length === 2 && ids.every(id => id && uuid.test(id[1]))
    && cpus.every(cpu => ids.some(id => id[2] === cpu)), 'Expected both universal debug symbol UUIDs.');
  return ids.map(id => id[2] + '=' + id[1]).sort().join(' ');
}

function archiveInput(html, out, options, run) {
  const archive = folder(join(out, 'Mac.xcarchive'));
  const source = join(archive, 'Products/Applications', appName);
  const bundle = {CFBundleIdentifier: options.TUNE_APP_ID || 'build.tune.studio',
    CFBundleShortVersionString: options.TUNE_VERSION || '1.1', CFBundleVersion: options.TUNE_BUILD || '2'};
  const properties = JSON.parse(run('plutil', '-extract', 'ApplicationProperties', 'json', '-o', '-', join(archive, 'Info.plist')));
  requireValue(properties.ApplicationPath === 'Applications/' + appName
    && Object.keys(bundle).every(key => properties[key] === bundle[key]), 'Wrong Mac archive. Check TUNE_APP_ID, TUNE_VERSION and TUNE_BUILD.');
  const symbols = folder(join(archive, 'dSYMs/TuneBuild.app.dSYM'));
  const expected = {bundle, html: digest(bytes(html)), uuids: uuids(run, symbols)};
  return {source, expected, original: validateBundle(run, source, expected)};
}

function notarize(run, options, dir, input, submit, report) {
  const receipt = join(dir, 'Submission.json');
  const requested = join(dir, 'Requested.json');
  const log = join(dir, 'Notarization.json');
  const profile = options.TUNE_NOTARY_PROFILE;
  const notary = (action, value) => {
    requireValue(profile && !profile.startsWith('-'), 'Set TUNE_NOTARY_PROFILE to the existing notarytool Keychain profile name.');
    const format = action === 'log' ? [] : ['--output-format', 'json'];
    const flags = action === 'wait' ? ['--timeout', '30m'] : [];
    const response = run('xcrun', 'notarytool', action, value, '--keychain-profile', profile, ...format, ...flags);
    try { return JSON.parse(response); }
    catch { throw Error('Unexpected notarytool response. Use resume-mac to recover the submission.'); }
  };
  const saved = stat(receipt) && json(receipt);
  const override = options.TUNE_NOTARY_ID?.toLowerCase();
  let id = saved?.id || override;
  if (!stat(requested)) {
    requireValue(submit && !id && !saved && !stat(log), 'No pending submission. Run notarize-mac to submit this signed build.');
    requireValue(profile && !profile.startsWith('-'), 'Set TUNE_NOTARY_PROFILE to the existing notarytool Keychain profile name.');
    // Reserve the upload before starting it. A retry cannot submit twice, even
    // if the response is lost or two operators run the command concurrently.
    record(requested, {sha256: input});
    id = notary('submit', join(dir, 'Submission.zip')).id?.toLowerCase();
    requireValue(uuid.test(id), 'No submission UUID received. Recover it with TUNE_NOTARY_ID and resume-mac.');
    record(receipt, {id, sha256: input});
  }
  requireValue(uuid.test(id), 'Submission may have started. Look up the UUID and use TUNE_NOTARY_ID with resume-mac.');
  requireValue(json(requested).sha256 === input && (!saved || (saved.id === id && saved.sha256 === input))
    && (!override || override === id), 'Different submission ID or archive.');
  report('Apple submission ' + id);
  if (!stat(log)) {
    let status = notary('info', id);
    if (status.status === 'In Progress') status = notary('wait', id);
    requireValue(status.id?.toLowerCase() === id && ['Accepted', 'Invalid', 'Rejected'].includes(status.status),
      'No final decision for this submission. Run resume-mac to try again.');
    const result = notary('log', id);
    requireValue(result.jobId?.toLowerCase() === id && result.sha256?.toLowerCase() === input && result.status === status.status,
      'Apple’s log does not match the submission and exact signed archive.');
    // An operator-supplied ID becomes durable only after the service binds it
    // to these bytes. A typo must not prevent another recovery attempt.
    if (!stat(receipt)) record(receipt, {id, sha256: input});
    record(log, result);
  }
  const result = json(log);
  requireValue(result.jobId?.toLowerCase() === id && result.sha256?.toLowerCase() === input && result.status === 'Accepted',
    'Apple did not accept this archive. Review ' + log);
}

// The injectable runner is used by the local tests. The CLI always invokes
// the installed Apple tools, never a test mode selected through the environment.
export function releaseMac(action, html, out, options, run = tool, report = console.log) {
  requireValue(['check-mac', 'sign-mac', 'notarize-mac', 'resume-mac', 'verify-mac'].includes(action), 'Unknown Mac release action.');
  const {source, expected, original} = archiveInput(html, folder(out), options, run);
  if (action === 'check-mac') return report('Verified universal Mac archive and Studio.html SHA-256 ' + expected.html);
  const state = join(out, 'MacRelease.json');
  const output = join(out, product);
  const checksum = output + '.sha256';
  let release = stat(state) && json(state);
  const identity = options.TUNE_DEVELOPER_ID || release?.identity;
  developerTeam(identity);
  const pack = (app, zip) => run('ditto', '-c', '-k', '--keepParent', app, zip);
  const unused = () => requireValue(!stat(output) && !stat(checksum), 'A release ZIP or checksum already exists. Use a fresh release directory.');
  const assertSame = actual => requireValue(actual.plist === original.plist && actual.icon === original.icon,
    'The signed resources differ from the Mac archive.');
  const signing = !release;
  if (signing) {
    requireValue(action === 'sign-mac', 'Run sign-mac before notarization.');
    requireValue(!stat(join(out, 'SignedMac')), 'Choose a fresh release directory for this build.');
    unused();
    const dir = mkdtempSync(join(out, 'SignedMac-'));
    const app = join(dir, appName);
    const zip = join(dir, 'Submission.zip');
    run('ditto', source, app);
    requireValue(isDeepStrictEqual(validateBundle(run, app, expected), original), 'Staged app differs from the archive.');
    run('codesign', '--force', '--timestamp', '--options', 'runtime', '--sign', identity, app);
    const signed = validateBundle(run, app, expected, identity);
    assertSame(signed);
    pack(app, zip);
    release = {workspace: basename(dir), expected, original, identity, signed, sha256: digest(bytes(zip))};
  }
  requireValue(/^SignedMac-[a-zA-Z0-9]{6}$/.test(release.workspace) && release.identity === identity
    && isDeepStrictEqual(release.expected, expected) && isDeepStrictEqual(release.original, original),
    'The release directory belongs to a different build or signing identity.');
  const dir = folder(join(out, release.workspace));
  const zip = join(dir, 'Submission.zip');
  const shipment = join(dir, 'Shipment.json');
  requireValue(digest(bytes(zip)) === release.sha256, 'The signed submission ZIP changed.');
  function unpack(file, stapled, visit) {
    const scratch = mkdtempSync(join(dir, 'Inspect-'));
    const app = join(scratch, appName);
    try {
      run('ditto', '-x', '-k', file, scratch);
      requireValue(isDeepStrictEqual(readdirSync(scratch), [appName]), 'Unexpected ZIP contents.');
      const signed = validateBundle(run, app, expected, identity, stapled);
      assertSame(signed);
      requireValue(isDeepStrictEqual(signed, release.signed), 'The signed executable or resources changed.');
      if (stapled) {
        run('xcrun', 'stapler', 'validate', app);
        const assessment = run('spctl', '--assess', '--type', 'execute', '--verbose=4', app);
        requireValue(/^source=Notarized Developer ID$/m.test(assessment), 'Gatekeeper did not report a notarized Developer ID.');
        run('syspolicy_check', 'distribution', app);
      }
      visit?.(app);
    } finally {
      rmSync(scratch, {recursive: true, force: true});
    }
  }
  if (action === 'sign-mac') {
    unpack(zip, false);
    if (signing) record(state, release);
    return report('Signed submission SHA-256 ' + release.sha256 + '\n' + zip);
  }
  const verify = action === 'verify-mac';
  const published = stat(shipment);
  if (verify) requireValue(published && stat(join(dir, 'Notarization.json')), 'No verified release to inspect.');
  if (!published) {
    unused();
    if (!stat(join(dir, 'Requested.json'))) unpack(zip, false);
  }
  notarize(run, options, dir, release.sha256, action === 'notarize-mac', report);
  if (!published) {
    const filename = randomUUID() + '.zip';
    const staged = join(dir, filename);
    unpack(zip, false, app => {
      run('xcrun', 'stapler', 'staple', app);
      run('xcrun', 'stapler', 'validate', app);
      pack(app, staged);
    });
    unpack(staged, true);
    record(shipment, {filename, sha256: digest(bytes(staged))});
  }
  const {filename, sha256} = json(shipment);
  requireValue(filename.endsWith('.zip') && uuid.test(filename.slice(0, -4)), 'Invalid shipment receipt.');
  const staged = join(dir, filename);
  requireValue(digest(bytes(staged)) === sha256, 'The stapled archive changed.');
  const line = sha256 + '  ' + product + '\n';
  if (stat(checksum)) requireValue(bytes(checksum).toString() === line, 'Different release checksum.');
  if (!verify && !stat(output)) {
    // A restart may have reached the shipment receipt but not the final links.
    // Check that artifact again before exposing it under the download name.
    if (published) unpack(staged, true);
    linkSync(staged, output);
  }
  requireValue(digest(bytes(output)) === sha256, 'Different release ZIP.');
  if (published) unpack(output, true);
  if (!verify && !stat(checksum)) create(checksum, line);
  requireValue(bytes(checksum).toString() === line, 'Missing or incorrect release checksum.');
  report(line.trim() + '\n' + output);
}

if (import.meta.main ?? (argv[1] && stat(argv[1]) && realpathSync(argv[1]) === fileURLToPath(import.meta.url))) {
  try {
    requireValue(argv.length === 5, 'Run distribute.sh with a command, Studio.html and release directory.');
    releaseMac(argv[2], resolve(argv[3]), resolve(argv[4]), env);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
