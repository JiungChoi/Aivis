// Copies @aivis/ui-tokens dist CSS into src/styles/ui-tokens/ and the self-hosted Pretendard woff2 into public/fonts/.
// Why: the dev container bind-mounts only src/ (node_modules is baked into the image), so importing the
// package path directly would break the running container until it is rebuilt. The package stays the
// source of truth; `--check` fails when the vendored copy drifts from the installed version.
// Fonts: fonts.css is rewritten to load from /fonts/pretendard/... (public/, served as-is by Vite) instead of the CDN.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = join(root, 'node_modules/@aivis/ui-tokens');
const outDir = join(root, 'src/styles/ui-tokens');
const fontSrc = join(pkgDir, 'fonts/pretendard');
const fontOut = join(root, 'public/fonts/pretendard');
const FONT_URL = '/fonts/pretendard/';
const check = process.argv.includes('--check');

if (!existsSync(pkgDir)) {
  console.error('sync-ui-tokens: @aivis/ui-tokens not installed (npm install)');
  process.exit(1);
}
const { version } = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
const header = (src) => `/* vendored from @aivis/ui-tokens v${version} ${src} by scripts/sync-ui-tokens.mjs — do not edit */\n`;

// [output name, body]
const css = ['tokens.css', 'base.css', 'components.css'].map((f) => [f, header(`dist/${f}`) + readFileSync(join(pkgDir, 'dist', f), 'utf8')]);
css.push(['fonts.css', header('fonts/fonts.css') + readFileSync(join(pkgDir, 'fonts/fonts.css'), 'utf8').replaceAll('url(./pretendard/', `url(${FONT_URL}`)]);

// Binary font files (+ license), relative to fonts/pretendard/.
function listFiles(dir, rel = '') {
  return readdirSync(join(dir, rel), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listFiles(dir, join(rel, e.name)) : [join(rel, e.name)]);
}
const fonts = listFiles(fontSrc);

let drift = 0;
for (const [f, body] of css) {
  const out = join(outDir, f);
  if (check) {
    if (!existsSync(out) || readFileSync(out, 'utf8') !== body) { console.error(`drift: ${f}`); drift++; }
  } else {
    writeFileSync(out, body);
  }
}
for (const rel of fonts) {
  const src = join(fontSrc, rel);
  const out = join(fontOut, rel);
  if (check) {
    if (!existsSync(out) || !readFileSync(out).equals(readFileSync(src))) { console.error(`drift: public/fonts/pretendard/${rel}`); drift++; }
  } else {
    mkdirSync(dirname(out), { recursive: true });
    copyFileSync(src, out);
  }
}
if (!check) console.log(`synced ${css.length} css + ${fonts.length} font files (v${version})`);
if (drift) process.exit(1);
if (check) console.log(`ui-tokens v${version} vendored copy up to date`);
