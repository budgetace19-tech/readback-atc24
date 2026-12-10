// Builds the downloads: Readback-Mac.zip and Readback-Windows.zip.
//   npm install --no-save electron@45.7.0 @electron/packager@20.3.1   (in a folder outside this project)
//   node app/build.mjs <that folder> <where to put the zips>
import { cpSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const [tools, out] = process.argv.slice(2).map((p) => resolve(p)), here = fileURLToPath(new URL('.', import.meta.url));
const { packager } = await import(pathToFileURL(createRequire(join(tools, 'x.js')).resolve('@electron/packager')));
const src = join(out, 'src'); rmSync(src, { recursive: true, force: true }); mkdirSync(src, { recursive: true });
for (const f of ['package.json', 'main.mjs', 'preload.cjs', 'pop-preload.cjs', 'pop.html']) cpSync(join(here, f), join(src, f));
cpSync(join(here, '../worker/worker.js'), join(src, 'relay.mjs'));
const why = 'Readback listens to ATC in Discord, so it can write down what they say. Sound stays on this computer.';
for (const [platform, arch, name] of [['darwin', 'arm64', 'Mac'], ['win32', 'x64', 'Windows']]) {
  const [dir] = await packager({ dir: src, out, platform, arch, electronVersion: '45.7.0', overwrite: true, asar: true, name: 'Readback', appBundleId: 'io.github.budgetace19-tech.readback', appCopyright: 'Fan-made for ATC24',
    icon: join(out, platform === 'darwin' ? 'icon.icns' : 'icon.ico'), extendInfo: { NSAudioCaptureUsageDescription: why } });
  const zip = join(out, `Readback-${name}.zip`); rmSync(zip, { force: true });
  if (platform === 'darwin') { const a = join(dir, 'Readback.app'); execFileSync('codesign', ['--force', '--deep', '--sign', '-', a]); execFileSync('ditto', ['-c', '-k', '--keepParent', a, zip]); }
  else execFileSync('ditto', ['-c', '-k', '--norsrc', '--noextattr', '--keepParent', dir, zip]);
  console.log(zip);
}
