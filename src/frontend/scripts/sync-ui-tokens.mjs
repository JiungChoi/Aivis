// Copies @aivis/ui-tokens dist CSS into src/styles/ui-tokens/.
// Why: the dev container bind-mounts only src/ (node_modules is baked into the image), so importing the
// package path directly would break the running container until it is rebuilt. The package stays the
// source of truth; `--check` fails when the vendored copy drifts from the installed version.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = join(root, 'node_modules/@aivis/ui-tokens');
const outDir = join(root, 'src/styles/ui-tokens');
const files = ['tokens.css', 'components.css'];
const check = process.argv.includes('--check');

if (!existsSync(pkgDir)) {
  console.error('sync-ui-tokens: @aivis/ui-tokens not installed (npm install)');
  process.exit(1);
}
const { version } = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
let drift = 0;
for (const f of files) {
  const body = `/* vendored from @aivis/ui-tokens v${version} dist/${f} by scripts/sync-ui-tokens.mjs — do not edit */\n`
    + readFileSync(join(pkgDir, 'dist', f), 'utf8');
  const out = join(outDir, f);
  if (check) {
    if (!existsSync(out) || readFileSync(out, 'utf8') !== body) { console.error(`drift: ${f}`); drift++; }
  } else {
    writeFileSync(out, body);
    console.log(`synced ${f} (v${version})`);
  }
}
if (drift) process.exit(1);
if (check) console.log(`ui-tokens v${version} vendored copy up to date`);
