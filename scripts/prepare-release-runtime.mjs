// Explicit build-time Node download only. No browser or system installation.
import {mkdir, readFile, writeFile, mkdtemp} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {releasePlatform} from './release-platform.mjs';
import {run} from './toolchain.mjs';
const p = releasePlatform(), root = path.resolve('artifacts/release-downloads');
await mkdir(root, {recursive:true});
const archive = path.join(root, p.archive);
let bytes = await readFile(archive).catch(()=>null);
if (!bytes) {
  const response = await fetch(`https://nodejs.org/dist/v24.22.3/${p.archive}`, {signal:AbortSignal.timeout(120000)});
  if (!response.ok) throw new Error(`Node download failed: ${response.status}`);
  bytes = Buffer.from(await response.arrayBuffer());
}
if (createHash('sha256').update(bytes).digest('hex') !== p.sha256) throw new Error('Pinned official Node archive hash mismatch');
await writeFile(archive, bytes);
// A fresh extraction prevents stale or modified extracted binaries being staged.
const extracted = await mkdtemp(path.join(root, 'verified-'));
if (p.platform === 'win32') {
  const quote = s => "'" + s.replaceAll("'", "''") + "'";
  const destination=path.join(extracted,p.directory);await mkdir(destination);
  // Only the executable and its complete notices are runtime inputs. Avoid
  // extracting thousands of npm/development files that are never shipped.
  run(path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'), ['-NoProfile', '-Command', `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; $zip=[IO.Compression.ZipFile]::OpenRead(${quote(archive)}); try { foreach($name in @('node.exe','LICENSE')) { $entry=$zip.GetEntry(${quote(p.directory+'/')}+$name); if($null -eq $entry){throw 'Runtime archive entry missing'}; [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,[IO.Path]::Combine(${quote(destination)},$name)) } } finally { $zip.Dispose() }`]);
} else run('/usr/bin/tar', ['-xzf', archive, '-C', extracted, `${p.directory}/bin/node`, `${p.directory}/LICENSE`]);
await writeFile(path.join(root, 'verified-runtime.json'), JSON.stringify({target:p.target, archive:p.archive, sha256:p.sha256, directory:path.join(extracted,p.directory)}));
console.log(`Verified and extracted ${p.archive}`);
