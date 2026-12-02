// Windows-only native integration test using WebView2's documented local CDP hook.
// This is test infrastructure, not a browser execution engine.
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

if (process.platform !== 'win32') throw new Error('This native smoke harness requires Windows WebView2.');
const root = fileURLToPath(new URL('../', import.meta.url));
const artifacts = path.join(root, process.env.MIRRORLOAD_NATIVE_ARTIFACTS || 'artifacts/native-smoke');
await mkdir(artifacts, { recursive: true });

/** Wait on observable state with a deadline; never treat elapsed time as success. */
export async function until(operation, label, timeout = 30000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    try { const result = await operation(); if (result) return result; } catch (error) { if(error.fatal)throw error;last = error; }
    await delay(200);
  }
  throw new Error(`${label} timed out${last ? `: ${last.message}` : ''}`);
}

export async function launch({startupTimeout=30000,profileDirectory=path.join(artifacts,'config'),webviewDirectory=path.join(artifacts,'webview'),artifactDirectory=artifacts,extraEnv={}}={}) {
  await mkdir(artifactDirectory, { recursive: true });
  const socket = createServer(); socket.listen(0, '127.0.0.1'); await once(socket, 'listening');
  const port = socket.address().port; await new Promise((resolve) => socket.close(resolve));
  const child = spawn(path.join(root, 'apps/desktop/src-tauri/target/debug/mirrorload.exe'), [], {
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...extraEnv, MIRRORLOAD_TEST_CONFIG_DIR: profileDirectory, WEBVIEW2_USER_DATA_FOLDER: webviewDirectory, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1` },
  });
  let logs = ''; child.stderr.on('data', (chunk) => { logs = (logs + chunk).slice(-16384); });
  child.stdout.on('data', (chunk) => { logs = (logs + chunk).slice(-16384); });
  const exit = once(child, 'exit');
  try {
    const target = await until(async () => {
      if (child.exitCode !== null) throw Object.assign(new Error('Native host exited before readiness'),{fatal:true});
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1000) });
      return (await response.json()).find((page) => page.type === 'page' && /tauri|localhost/.test(page.url));
    }, 'Native WebView2 startup', startupTimeout);
    const ws = new WebSocket(target.webSocketDebuggerUrl); await once(ws, 'open');
    let sequence = 0; const pending = new Map();
    ws.addEventListener('message', (event) => {
      const reply = JSON.parse(event.data);
      const request = pending.get(reply.id);
      if (request) { pending.delete(reply.id); clearTimeout(request.timer); reply.error ? request.reject(new Error(reply.error.message)) : request.resolve(reply.result); }
    });
	ws.addEventListener('close',()=>{for(const request of pending.values()){clearTimeout(request.timer);request.reject(new Error('Native debugging connection closed'));}pending.clear();});
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timed out`)); }, 10000);
      pending.set(id, { resolve, reject, timer }); ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expression) => {
      const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (reply.exceptionDetails) {
        const exception = reply.exceptionDetails.exception;
        throw new Error(exception?.description ?? String(exception?.value ?? reply.exceptionDetails.text));
      }
      return reply.result.value;
    };
    try { await until(() => evaluate("document.body.innerText.includes('Coordinator ready')"), 'Coordinator UI readiness', startupTimeout); }
    catch(error){await writeFile(path.join(artifactDirectory,'startup-failure.json'),JSON.stringify({error:String(error),ui:await evaluate('document.body.innerText').catch(()=>null),logs},null,2));throw error;}
    const close = async ({expectCoordinatorShutdown=true}={}) => {
		const execute = promisify(execFile);
		const snapshotPath = path.join(artifactDirectory, `close-owned-${child.pid}.json`);
		const sample = await execute('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts/sample-process-tree.ps1'), '-RootProcessId', String(child.pid)], {windowsHide:true, timeout:30000});
		await writeFile(snapshotPath, sample.stdout);
		// Closing the app can destroy the CDP response channel. Observe the owned
		// process exit rather than waiting for a reply from a destroyed WebView.
      void evaluate("window.__TAURI_INTERNALS__.invoke('plugin:window|close', {label:'main'}).catch(()=>{})").catch(() => {});
      const result = await Promise.race([exit, delay(10000).then(() => { throw new Error('Native shutdown timeout'); })]);
		ws.close();
      assert.equal(result[0], 0);
      if(expectCoordinatorShutdown)assert.match(logs, /coordinator_stopped/);
		// Host exit can precede WebView2/profile release. Verify owned identities
		// using the existing bounded check before a harness restarts that profile.
		await execute('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts/check-owned-exits.ps1'), '-SnapshotPath', snapshotPath], {windowsHide:true, timeout:30000});
    };
    child.once('exit',()=>ws.close());
    return { child, send, evaluate, close, logs: () => logs };
  } catch (error) { child.kill(); await writeFile(path.join(artifactDirectory, 'failure.log'), logs); throw error; }
}

