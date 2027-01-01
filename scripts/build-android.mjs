import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');

const env = {
  ...process.env,
  // Capacitor Android WebView serves from https://localhost/ root path
  // Override any GitHub Pages subpath (e.g. /VEGIFY/) for APK/AAB builds.
  VITE_BASE_PATH: '/',
  // Explicitly mark native build target so diagnostics stay clear
  VITE_APP_TARGET: 'capacitor-android',
};

const result = spawnSync(process.execPath, [viteBin, 'build'], {
  cwd: root,
  env,
  stdio: 'inherit',
});

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const distIndex = path.join(root, 'dist', 'index.html');
if (!fs.existsSync(distIndex)) {
  console.error('ERROR: dist/index.html was not generated.');
  process.exit(1);
}

const html = fs.readFileSync(distIndex, 'utf8');
if (html.includes('/VEGIFY/assets/')) {
  console.error('ERROR: Detected /VEGIFY/ base path in dist/index.html. Expected root / for Capacitor Android.');
  process.exit(1);
}

console.log('Android web bundle ready in dist/ with root base path (/).');
