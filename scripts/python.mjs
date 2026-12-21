// Runs the server's own Python, inside server/:  node scripts/python.mjs -m app --reload
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const server = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../server');
export const venvPython = path.join(server, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');

export function startPython(args, options = {}) {
  if (!fs.existsSync(venvPython)) {
    console.error('The Python packages are not installed yet. Run: npm run setup');
    process.exit(1);
  }
  const env = { ...process.env, PYTHONUTF8: '1', ...options.env };
  return spawn(venvPython, args, { cwd: server, stdio: 'inherit', ...options, env });
}

/** Resolves with the exit code. */
export function runPython(args) {
  const child = startPython(args);
  // Ctrl+C reaches the child by itself; waiting lets it finish cleanly.
  process.on('SIGINT', () => {});
  process.on('SIGTERM', () => child.kill('SIGTERM'));
  return new Promise((done) => child.on('exit', (code) => done(code ?? 1)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(await runPython(process.argv.slice(2)));
