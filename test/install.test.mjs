// Runs public/install.sh for real against a local server that looks like a
// GitHub releases page, with `uname` replaced so every platform can be tried.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/install.sh');

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const temp = () => mkdtempSync(path.join(tmpdir(), 'install-test-'));

/** A dryadup archive for `target` whose program records how it was called. */
function dryadupArchive(version, target) {
  const top = `dryadup-${version}-${target}`;
  const dir = temp();
  mkdirSync(path.join(dir, top, 'bin'), { recursive: true });
  const program = path.join(dir, top, 'bin', 'dryadup');
  writeFileSync(program, '#!/bin/sh\nprintf "%s\\n" "$*" >> "$RECORD"\n');
  chmodSync(program, 0o755);
  const file = path.join(dir, `${top}.tar.gz`);
  execFileSync('tar', ['-czf', file, '-C', dir, top]);
  return { name: `${top}.tar.gz`, bytes: readFileSync(file) };
}

let server;
let base;
let files; // url path -> Buffer
let requested; // url paths asked for

before(async () => {
  server = http.createServer((request, response) => {
    requested.push(request.url);
    const body = files[request.url];
    response.writeHead(body ? 200 : 404);
    response.end(body ?? 'not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}/releases`;
});

after(() => server.close());

/** Publishes dryadup `version` for `targets`; `tamper` corrupts the archives after checksumming. */
function publish({ version = '0.1.0', targets = ['x86_64-linux'], prefix = '/releases/latest/download', tamper = false, sums = true } = {}) {
  files = {};
  requested = [];
  const lines = [];
  for (const target of targets) {
    const { name, bytes } = dryadupArchive(version, target);
    lines.push(`${sha256(bytes)}  ${name}`);
    files[`${prefix}/${name}`] = tamper ? Buffer.concat([bytes, Buffer.from([0])]) : bytes;
  }
  if (sums) files[`${prefix}/SHA256SUMS`] = Buffer.from(`${lines.join('\n')}\n`);
}

/** Runs the installer on a pretend platform. */
async function install(args = [], { os = 'Linux', arch = 'x86_64', env = {}, translated = '' } = {}) {
  const dir = temp();
  const shims = path.join(dir, 'shims');
  mkdirSync(shims);
  for (const [name, output] of [['uname', `if [ "$1" = -s ]; then echo ${os}; else echo ${arch}; fi`], ['sysctl', `echo "${translated}"`]]) {
    writeFileSync(path.join(shims, name), `#!/bin/sh\n${output}\n`);
    chmodSync(path.join(shims, name), 0o755);
  }
  const record = path.join(dir, 'record');
  writeFileSync(record, '');
  try {
    const { stdout, stderr } = await run('sh', [SCRIPT, ...args], {
      env: { PATH: `${shims}:${process.env.PATH}`, HOME: dir, RECORD: record, DRYADUP_RELEASES_URL: base, ...env },
    });
    return { code: 0, stdout, stderr, calls: readFileSync(record, 'utf8').trim().split('\n').filter(Boolean) };
  } catch (error) {
    return { code: error.code, stdout: error.stdout, stderr: error.stderr, calls: readFileSync(record, 'utf8').trim().split('\n').filter(Boolean) };
  }
}

test('the newest dryadup is downloaded, checked and run in setup mode', async () => {
  publish();
  const result = await install();
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(result.calls, ['setup --yes']);
  assert.deepEqual(requested, ['/releases/latest/download/SHA256SUMS', '/releases/latest/download/dryadup-0.1.0-x86_64-linux.tar.gz']);
  assert.match(result.stdout, /Downloading dryadup 0\.1\.0/);
});

test('options are passed to setup, and --yes is always there without a terminal', async () => {
  publish();
  assert.deepEqual((await install(['-y', '--no-modify-path', '--pre'])).calls, ['setup --yes --no-modify-path --pre']);
  assert.deepEqual((await install(['--yes'])).calls, ['setup --yes']);
});

test('a version can be pinned by option or environment, with or without v', async () => {
  publish({ version: '0.2.0', prefix: '/releases/download/v0.2.0' });
  assert.equal((await install(['--version', '0.2.0'])).code, 0);
  assert.ok(requested.every((url) => url.startsWith('/releases/download/v0.2.0/')), requested.join());
  assert.equal((await install(['--version=v0.2.0'])).code, 0);
  assert.equal((await install([], { env: { DRYADUP_VERSION: '0.2.0' } })).code, 0);
});

test('every supported platform asks for its own archive', async () => {
  const cases = [
    ['Linux', 'x86_64', 'x86_64-linux'],
    ['Linux', 'aarch64', 'aarch64-linux'],
    ['Linux', 'amd64', 'x86_64-linux'],
    ['Darwin', 'x86_64', 'x86_64-macos'],
    ['Darwin', 'arm64', 'aarch64-macos'],
  ];
  for (const [os, arch, target] of cases) {
    publish({ targets: [target] });
    const result = await install([], { os, arch });
    assert.equal(result.code, 0, `${os} ${arch}: ${result.stderr}`);
    assert.ok(requested.some((url) => url.endsWith(`-${target}.tar.gz`)), `${os} ${arch}: ${requested}`);
  }
});

test('a shell running under Rosetta gets the native build', async () => {
  publish({ targets: ['aarch64-macos'] });
  const result = await install([], { os: 'Darwin', arch: 'x86_64', translated: '1' });
  assert.equal(result.code, 0, result.stderr);
  assert.ok(requested.some((url) => url.endsWith('-aarch64-macos.tar.gz')));
  publish({ targets: ['x86_64-macos'] });
  assert.equal((await install([], { os: 'Darwin', arch: 'x86_64', translated: '0' })).code, 0);
});

test('other platforms are refused with a reason and nothing is downloaded', async () => {
  publish();
  const cases = [
    [{ os: 'FreeBSD' }, /no releases for FreeBSD/],
    [{ arch: 'riscv64' }, /no releases for the riscv64 architecture/],
    [{ os: 'MINGW64_NT-10.0' }, /install\.ps1/],
    [{ os: 'CYGWIN_NT-10.0' }, /install\.ps1/],
  ];
  for (const [platform, message] of cases) {
    const result = await install([], platform);
    assert.equal(result.code, 1, JSON.stringify(platform));
    assert.match(result.stderr, message);
    assert.deepEqual(result.calls, []);
  }
  assert.deepEqual(requested, []);
});

test('an archive that does not match its checksum is never run', async () => {
  publish({ tamper: true });
  const result = await install();
  assert.equal(result.code, 1);
  assert.match(result.stderr, /does not match its checksum/);
  assert.deepEqual(result.calls, []);
});

test('a release without a dryadup for this platform, or without checksums, stops', async () => {
  publish({ targets: ['aarch64-linux'] });
  const missing = await install();
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /no dryadup for x86_64-linux/);

  publish({ sums: false });
  const none = await install();
  assert.equal(none.code, 1);
  assert.match(none.stderr, /could not download .*SHA256SUMS/);
  assert.deepEqual(none.calls, []);
});

test('a checksum list cannot smuggle in another file name', async () => {
  publish();
  const { bytes } = dryadupArchive('0.1.0', 'x86_64-linux');
  files['/releases/latest/download/SHA256SUMS'] = Buffer.from(`${sha256(bytes)}  evil-dryadup-0.1.0-x86_64-linux.tar.gz\n${sha256(bytes)}  dryadup-0.1.0-x86_64-linux.tar.gz.sig\n`);
  const result = await install();
  assert.equal(result.code, 1);
  assert.match(result.stderr, /no dryadup for x86_64-linux/);
});

test('bad arguments are refused before anything happens', async () => {
  publish();
  for (const [args, message] of [
    [['--frobnicate'], /unknown option --frobnicate/],
    [['--version'], /--version needs a value/],
    [['--version', '../../etc'], /not a version/],
    [['--version', '1.0.0/../x'], /not a version/],
  ]) {
    const result = await install(args);
    assert.equal(result.code, 1, args.join(' '));
    assert.match(result.stderr, message);
  }
  assert.deepEqual(requested, []);
});

test('--help prints the usage and exits', async () => {
  const result = await install(['--help']);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /curl -fsSL https:\/\/dryadlang\.org\/install\.sh \| sh/);
  assert.match(result.stdout, /DRYADUP_RELEASES_URL/);
});

test('the script is a single function called last, so a truncated download runs nothing', () => {
  const lines = readFileSync(SCRIPT, 'utf8').trimEnd().split('\n');
  assert.equal(lines.at(-1), 'main "$@"');
  const topLevelCommands = lines.filter((line) => /^(curl|tar|rm|mkdir|download|sha256sum)\b/.test(line) && !line.endsWith('{'));
  assert.deepEqual(topLevelCommands, []);
});

test('/install serves exactly install.sh as text', async () => {
  const { GET } = await import('../src/pages/install.ts');
  const response = GET();
  assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(await response.text(), readFileSync(SCRIPT, 'utf8'));
});
