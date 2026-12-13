import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_DIR = path.resolve(__dirname, '..');

const CACHE_ELECTRON = 'D:\\DevEnv\\cache\\electron';
const CACHE_BUILDER = 'D:\\DevEnv\\cache\\electron-builder';
fs.mkdirSync(CACHE_ELECTRON, { recursive: true });
fs.mkdirSync(CACHE_BUILDER, { recursive: true });

const env = {
  ...process.env,
  ELECTRON_CACHE: CACHE_ELECTRON,
  electron_config_cache: CACHE_ELECTRON,
  ELECTRON_BUILDER_CACHE: CACHE_BUILDER,
  ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/',
  ELECTRON_CUSTOM_DIR: '{{ version }}',
  ELECTRON_BUILDER_BINARIES_MIRROR: 'https://npmmirror.com/mirrors/electron-builder-binaries/',
};

function runNode(scriptPath, args) {
  const res = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: PROJECT_DIR,
    env,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

runNode(path.join(PROJECT_DIR, 'scripts', 'clean-dist.mjs'), []);
runNode(path.join(PROJECT_DIR, 'node_modules', 'typescript', 'bin', 'tsc'), ['--noEmit']);
runNode(path.join(PROJECT_DIR, 'node_modules', 'vite', 'bin', 'vite.js'), ['build']);

if (process.argv.includes('--smoke')) {
  const cliJs = path.join(PROJECT_DIR, 'node_modules', 'electron', 'cli.js');
  runNode(cliJs, ['.', '--fred-smoke']);
} else if (process.argv.includes('--run')) {
  const cliJs = path.join(PROJECT_DIR, 'node_modules', 'electron', 'cli.js');
  runNode(cliJs, ['.']);
} else {
  const builderCli = path.join(PROJECT_DIR, 'node_modules', 'electron-builder', 'cli.js');
  runNode(builderCli, ['--win', '--x64']);
}
