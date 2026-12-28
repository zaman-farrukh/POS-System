import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Cross-platform dev launcher for Electron + Vite.
 *
 * Some IDE terminals (e.g., VS Code / Antigravity) inherit `ELECTRON_RUN_AS_NODE=1`,
 * which forces `electron.exe` to boot as plain Node.js where `electron.app` is undefined.
 * This wrapper strips that variable before starting Vite so `npm run dev` works
 * reliably in every shell.
 */
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const args = process.argv.slice(2);
const child = spawn(process.execPath, [viteBin, ...args], {
  cwd: rootDir,
  env,
  stdio: 'inherit',
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});

child.on('error', (err) => {
  console.error('[dev] Failed to start Vite:', err);
  process.exit(1);
});
