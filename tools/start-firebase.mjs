import { existsSync, readdirSync } from 'node:fs';
import { resolve, join, delimiter } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const env = { ...process.env };
const hosted = process.argv.includes('--hosted');
const projectId = hosted ? 'cartsync-hacksync-7f26' : 'demo-cartsync';
env.GCLOUD_PROJECT = projectId;
if (hosted) {
  delete env.FIRESTORE_EMULATOR_HOST;
  delete env.FIREBASE_AUTH_EMULATOR_HOST;
}
// Generate discovery directly through Node to avoid Windows npm command-shim issues.
const manifest = spawnSync(process.execPath, [
  resolve(root, 'functions/node_modules/firebase-functions/lib/bin/firebase-functions.js'),
  resolve(root, 'functions'),
], {
  env: { ...env, FUNCTIONS_MANIFEST_OUTPUT_PATH: resolve(root, 'functions/functions.yaml') },
  cwd: resolve(root, 'functions'),
  stdio: 'inherit', windowsHide: true,
});
if (manifest.status !== 0) process.exit(manifest.status ?? 1);
if (process.platform === 'win32') {
  const folder = join(env.ProgramFiles ?? 'C:/Program Files', 'Eclipse Adoptium');
  if (existsSync(folder)) {
    const version = readdirSync(folder).find((name) => name.startsWith('jdk-25'));
    if (version) {
      env.JAVA_HOME = join(folder, version);
      env.PATH = `${join(env.JAVA_HOME, 'bin')}${delimiter}${env.PATH}`;
    }
  }
}
const args = [
  resolve(root, 'node_modules/firebase-tools/lib/bin/firebase.js'),
  'emulators:start', '--project', projectId,
  '--only', hosted ? 'functions' : 'auth,firestore,functions',
];
if (hosted) args.push('--config', 'firebase.local-backend.json');
else {
  args.push('--export-on-exit=.firebase-data');
  if (existsSync(join(root, '.firebase-data/firebase-export-metadata.json'))) args.push('--import=.firebase-data');
}
const child = spawn(process.execPath, args, { cwd: root, env, stdio: 'inherit', windowsHide: true });
child.on('exit', (code) => { process.exitCode = code ?? 1; });
