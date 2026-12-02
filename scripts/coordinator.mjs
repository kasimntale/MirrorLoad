import { mkdir, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { tool, run } from './toolchain.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const cwd = path.join(root, 'engines/load');
const directory = path.join(root, 'apps/desktop/src-tauri/binaries');
const suffix = process.platform === 'win32' ? '.exe' : '';
export const binary = path.join(directory, `mirrorload-coordinator-dev${suffix}`);

/** Build one native binary plus Tauri's target-named bundle input. */
export async function buildCoordinator() {
  await mkdir(directory, { recursive: true });
  run(tool('go'), ['build', '-trimpath', '-o', binary, '.'], { cwd, env: { ...process.env, CGO_ENABLED: '0' } });
  const result = spawnSync(tool('rustc'), ['-vV'], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  if (result.error || result.status !== 0) throw new Error('Cannot determine the native Rust target.');
  const target = /^host: (.+)$/m.exec(result.stdout)?.[1]?.trim();
  if (!target) throw new Error('Rust target missing.');
  await copyFile(binary, path.join(directory, `mirrorload-coordinator-${target}${suffix}`));
}

/** Exercise a real child process without exposing its bootstrap credentials. */
async function smoke() {
  const child = spawn(binary, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let logs = '';
  child.stderr.on('data', (chunk) => { logs = (logs + chunk.toString()).slice(-8192); });
  const exit = once(child, 'exit');
  let bootstrap;
  try {
    bootstrap = await new Promise((resolve, reject) => {
      let line = '';
      const timer = setTimeout(() => reject(new Error('Coordinator startup timeout')), 15000);
      child.once('error', (error) => { clearTimeout(timer); reject(error); });
      child.stdout.on('data', (chunk) => {
        line += chunk.toString();
        if (line.length > 4096) { clearTimeout(timer); reject(new Error('Oversize bootstrap')); return; }
        if (line.includes('\n')) { clearTimeout(timer); try { resolve(JSON.parse(line.split('\n')[0])); } catch (error) { reject(error); } }
      });
      child.once('exit', () => { clearTimeout(timer); reject(new Error('Coordinator exited before readiness')); });
    });
    assert.equal(bootstrap.protocol, 1);
    assert.match(bootstrap.address, /^127\.0\.0\.1:\d+$/);
    const url = `http://${bootstrap.address}/v1/health`;
    const headers = { Authorization: `Bearer ${bootstrap.token}` };
    const request = (extra = {}) => fetch(url, { signal: AbortSignal.timeout(5000), ...extra });
    assert.equal((await request()).status, 401);
    assert.equal((await request({ headers: { ...headers, Origin: 'https://untrusted.invalid' } })).status, 403);
    const health = await request({ headers });
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { protocol: 1, status: 'ready', service: 'mirrorload-coordinator', loadGeneration: true });
    const command = async (operation, payload = {}) => {
      const response = await fetch(`http://${bootstrap.address}/v1/${operation}`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(10000) });
      const value = await response.json();
      assert.equal(response.status, 200, `${operation}: ${JSON.stringify(value)}`);
      return value;
    };
    const proof = await command('fixture');
    const config = { target: `${proof.scope.origin}/`, mode: 'independent', users: 10, durationSeconds: 10, paceMinMs: 10, paceMaxMs: 20, timeoutMs: 1000, maxRps: 50, navigation: 'discover', maxNavigations: 5, profile: 'balanced', resources: { cpus: 4, totalMiB: 8192, availableMiB: 4096, cpuPercent: 55, memoryPercent: 30, reserveMiB: 512 } };
    await command('validate', config); await command('create', config);
    let snapshot = await command('start');
    while (snapshot.state === 'running') snapshot = await command('events', { sequence: snapshot.sequence });
    assert.equal(snapshot.completed, 10);
    const stats = await command('fixture-stats');
    assert.equal(snapshot.metrics.total, stats.requests); assert.equal(stats.isolationErrors, 0);
    assert.equal(Object.keys(stats.sessions).length, 10);
    console.log(`PASS: real HTTP coordinator API, ten independent sessions, ${stats.requests} target requests, isolated cookies, and coalesced progress.`);
    await command('create', { ...config, target: `${proof.scope.origin}/slow`, timeoutMs: 5000, maxNavigations: 100 });
    await command('start');
    child.stdin.end();
    const [code] = await Promise.race([exit, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('Shutdown timeout')), 7000); timer.unref(); })]);
    assert.equal(code, 0);
    assert.ok(!logs.includes(bootstrap.token), 'Credential appeared in logs');
    assert.ok(logs.includes('coordinator_stopped'));
    await assert.rejects(fetch(url, { signal: AbortSignal.timeout(1000) }));
    await assert.rejects(fetch(proof.scope.origin, { signal: AbortSignal.timeout(1000) }));
    console.log('PASS: real coordinator health, authentication, hostile-origin rejection, EOF shutdown, port closure, and credential-free logs.');
  } finally {
    child.stdin.destroy();
    if (child.exitCode === null) child.kill();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const action = process.argv[2];
    if (action === 'build') await buildCoordinator();
    else if (action === 'test') { run(tool('go'), ['test', ...(process.argv.includes('--verbose') ? ['-v'] : []), './...'], { cwd }); run(tool('go'), ['vet', './...'], { cwd }); }
    else if (action === 'smoke') await smoke();
    else throw new Error('Usage: coordinator.mjs build|test|smoke');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
