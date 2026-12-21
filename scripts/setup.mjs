// npm run setup: makes server/.venv, installs the Python packages and creates server/.env.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { runPython, server, venvPython } from './python.mjs';

const NEEDED = [3, 12];
const isNewEnough = `import sys; sys.exit(sys.version_info < (${NEEDED}))`;
const found = [['py', '-3'], ['python3'], ['python']].find(
  ([command, ...args]) => spawnSync(command, [...args, '-c', isNewEnough], { stdio: 'ignore' }).status === 0,
);

if (!fs.existsSync(venvPython)) {
  if (!found) {
    console.error(`GoFake needs Python ${NEEDED.join('.')} or newer. Install it from https://www.python.org/downloads/ and run this again.`);
    process.exit(1);
  }
  const [command, ...args] = found;
  console.log('Creating server/.venv');
  if (spawnSync(command, [...args, '-m', 'venv', '.venv'], { cwd: server, stdio: 'inherit' }).status !== 0) process.exit(1);
}
console.log('Installing the Python packages');
for (const step of [
  ['-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', '-r', 'requirements-dev.txt'],
  ['scripts/setup_env.py'],
]) {
  const code = await runPython(step);
  if (code !== 0) process.exit(code);
}
