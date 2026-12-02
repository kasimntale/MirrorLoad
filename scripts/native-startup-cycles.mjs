// Debug baseline only: release qualification must use the installed artifact.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execute = promisify(execFile);
const powershell = (script, args) => execute('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.resolve(script), ...args], { windowsHide: true, timeout: 30000 });
const directory = path.resolve('artifacts/startup-cycles', String(Date.now()));
process.env.MIRRORLOAD_NATIVE_ARTIFACTS = path.relative(process.cwd(), directory);
await mkdir(directory, { recursive: true });
const { launch, until } = await import('./native-driver.mjs');
const results = [];
for (let cycle = 0; cycle < 10; cycle++) {
  let app;
  const began = performance.now();
  const result = { cycle: cycle + 1, at: new Date().toISOString(), profile: cycle === 0 ? 'fresh' : 'reused', configuration: 'debug' };
  try {
    app = await launch({ startupTimeout: 90000 });
    result.coordinatorReadyMs = performance.now() - began;
    await until(() => app.evaluate("window.__TAURI_INTERNALS__.invoke('test_command',{operation:'reports',payload:{operation:'init'}}).then(r=>r.ready)"), 'report initialization', 35000);
    result.reportingReadyMs = performance.now() - began;
    const snapshotPath = path.join(directory, `owned-${cycle + 1}.json`);
    const snapshot = await powershell('scripts/sample-process-tree.ps1', ['-RootProcessId', String(app.child.pid)]);
    await writeFile(snapshotPath, snapshot.stdout);
    result.observedProcesses = JSON.parse(snapshot.stdout).processes.length;
    const shutdown = performance.now();
    await app.close();
    app = null;
    result.shutdownMs = performance.now() - shutdown;
    await powershell('scripts/check-owned-exits.ps1', ['-SnapshotPath', snapshotPath]);
    result.observedProcessesExited = true;
    result.status = 'passed';
  } catch (error) {
    result.status = 'failed';
    result.error = String(error);
    result.cleanupOutput = error.stdout ?? null;
    if (app) await app.close().catch(() => app.child.kill());
  }
  results.push(result);
  await writeFile(path.join(directory, 'result.json'), JSON.stringify({ results, limitations: ['No reboot or OS cache flush', 'Debug executable only', 'No browser execution', 'Cleanup covers identities observed before shutdown, not unobserved transient children'] }, null, 2));
  console.log(JSON.stringify(result));
  if (result.status === 'failed') { process.exitCode = 1; break; }
}
