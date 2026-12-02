// Run with a fresh isolated Windows profile prepared by release-test-profile.ps1.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const install = process.argv[2];
if (process.platform !== 'win32' || !install) throw new Error('Supply the installed Windows candidate directory');

const directory = path.resolve('artifacts/release-startup-cycles', String(Date.now()));
await mkdir(directory, { recursive: true });
const results = [];
for (let cycle = 1; cycle <= 10; cycle++) {
  const child = spawn(process.execPath, ['scripts/release-launch.mjs', install, '--startup-cycle', '--close-after-audit'], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.pipe(process.stderr, { end: false });
  const [exitCode] = await once(child, 'close');
  const read = async filename => JSON.parse(await readFile(path.join(artifact, filename), 'utf8'));
  const firstLine = stdout.trim().split(/\r?\n/, 1)[0];
  let artifact, timing, shutdown;
  try {
    artifact = JSON.parse(firstLine).artifact;
    timing = await read('startup.json');
    shutdown = await read('shutdown.json');
  } catch {/* Incomplete evidence is a failed attempt. */}
  const result = {
    cycle,
    profile: cycle === 1 ? 'fresh' : 'reused',
    artifact: artifact ? path.relative(process.cwd(), artifact) : null,
    status: exitCode === 0 && shutdown?.status === 'passed' && timing?.uiReadyAt ? 'passed' : 'failed',
    exitCode,
    timing,
    shutdown,
  };
  results.push(result);
  await writeFile(path.join(directory, 'result.json'), JSON.stringify({ results, expectedCycles: 10 }, null, 2));
  console.log(JSON.stringify(result));
  if (!shutdown?.observedProcessesExited) break; // Do not launch over an unconfirmed process tree.
}

if (results.length !== 10 || results.some(result => result.status !== 'passed')) process.exitCode = 1;
