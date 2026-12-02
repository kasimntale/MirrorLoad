// Native-only release recipes. Never select a foreign runtime via emulation.
export const nodeVersion = '24.22.3';
const targets = {
  'win32-x64': ['x86_64-pc-windows-msvc', 'win-x64', '.zip', 'e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f', 'nsis'],
  'darwin-arm64': ['aarch64-apple-darwin', 'darwin-arm64', '.tar.gz', 'ff6e17d4874b76d272212b908cc020d6e815fba5a6c7eaaa06add725840307fd', 'app,dmg'],
  'darwin-x64': ['x86_64-apple-darwin', 'darwin-x64', '.tar.gz', '977614af0504c81045e7fd85596dbca0e5f951b96681516dadafedcca8c447f7', 'app,dmg'],
  'linux-x64': ['x86_64-unknown-linux-gnu', 'linux-x64', '.tar.gz', '061ec3e3062115705b56b51fa9cc330ab50d34b6969387d4e4b1a50c6809acc2', 'deb'],
};
export function releasePlatform(platform = process.platform, arch = process.arch) {
  const value = targets[`${platform}-${arch}`];
  if (!value) throw new Error(`Unsupported release target: ${platform}/${arch}`);
  const [target, distribution, extension, sha256, bundles] = value;
  const directory = `node-v${nodeVersion}-${distribution}`;
  return {platform, arch, target, directory, archive: directory + extension, sha256, bundles, suffix: platform === 'win32' ? '.exe' : ''};
}
export function assertRuntime(runtime, platform = releasePlatform()) {
  if (runtime.version !== `v${nodeVersion}` || runtime.platform !== platform.platform || runtime.arch !== platform.arch)
    throw new Error('Bundled runtime version/platform/architecture mismatch');
}
