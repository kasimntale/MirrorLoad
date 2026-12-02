import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

/** Prefer PATH; support newly installed official Windows tools before terminal restart. */
export function tool(name) {
  const probe = spawnSync(name, ['--version'], { windowsHide: true, stdio: 'ignore', timeout: 15000 });
  if (!probe.error || probe.error.code !== 'ENOENT') return name;
  const fallback = name === 'go' ? path.join(process.env['ProgramFiles'] ?? 'C:/Program Files', 'Go/bin/go.exe') : path.join(os.homedir(), '.cargo/bin', `${name}.exe`);
  if (process.platform === 'win32' && existsSync(fallback)) return fallback;
  throw new Error(`${name} is not available. Install the documented toolchain and restart your terminal.`);
}

/** Run a development tool without a shell; fail on spawn errors and nonzero exits. */
export function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', windowsHide: true, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status ?? result.signal}`);
}
