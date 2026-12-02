import { fileURLToPath } from 'node:url';
import { copyFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { buildCoordinator, binary } from './coordinator.mjs';
import { run, tool } from './toolchain.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
try {
  await buildCoordinator();
  const cli = require.resolve('@tauri-apps/cli/tauri.js');
  const toolPath = [path.dirname(tool('cargo')), path.dirname(tool('go')), process.env['PATH'] ?? ''].join(path.delimiter);
  run(process.execPath, [cli, ...process.argv.slice(2)], { cwd: path.join(root, 'apps/desktop'), env: { ...process.env, PATH: toolPath, CARGO_BUILD_JOBS: process.env['CARGO_BUILD_JOBS'] ?? '2' } });
  if (process.argv[2] === 'build') {
    // No-bundle development builds still need the owned sidecar beside the executable.
    const name = `mirrorload-coordinator${process.platform === 'win32' ? '.exe' : ''}`;
    const profile = process.argv.includes('--debug') ? 'debug' : 'release';
    await copyFile(binary, path.join(root, 'apps/desktop/src-tauri/target', profile, name));
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
