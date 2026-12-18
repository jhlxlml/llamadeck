const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const root = path.resolve(__dirname, '..');
const required = [
  ['production HTML', path.join(root, 'dist', 'index.html')],
  ['Windows icon', path.join(root, 'build', 'icon.ico')],
  ['portable executable', path.join(root, 'release', 'win-unpacked', 'LlamaDeck.exe')],
];

for (const [label, file] of required.slice(0, 2)) {
  if (!fs.existsSync(file)) throw new Error(`${label} is missing: ${file}`);
}
const html = fs.readFileSync(required[0][1], 'utf8');
if (!/<meta\s+charset=["']UTF-8/i.test(html) || !html.includes('id="root"')) throw new Error('Production HTML failed the static smoke check.');
const icon = fs.readFileSync(required[1][1]);
if (icon.readUInt16LE(0) !== 0 || icon.readUInt16LE(2) !== 1 || icon.readUInt16LE(4) < 3) throw new Error('Windows ICO failed the static smoke check.');

const executable = required[2][1];
if (!fs.existsSync(executable)) {
  console.log('Static production smoke checks passed; no release/win-unpacked directory is present, so EXE launch was skipped.');
  process.exit(0);
}

// Do not launch an older artifact left from a previous package run. The
// executable is only launch-tested when it was produced after the current
// renderer build; this keeps the check deterministic and network-independent.
const distMtime = fs.statSync(required[0][1]).mtimeMs;
const executableMtime = fs.statSync(executable).mtimeMs;
if (executableMtime < distMtime) {
  console.log('Static production smoke checks passed; existing EXE predates the current build, so launch was skipped. Run npm run package, then npm run smoke:package.');
  process.exit(0);
}

const child = spawn(executable, ['--smoke-test'], { cwd: path.dirname(executable), windowsHide: true });
const timer = setTimeout(() => { child.kill(); console.error('Packaged EXE smoke test timed out.'); process.exit(1); }, 15000);
child.once('error', (error) => { clearTimeout(timer); throw error; });
child.once('exit', (code) => { clearTimeout(timer); if (code !== 0) { console.error(`Packaged EXE smoke test exited with code ${code}.`); process.exit(1); } console.log('Packaged EXE smoke test passed.'); });
