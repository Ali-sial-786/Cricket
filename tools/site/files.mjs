// The list of what is in the published site, for sw.js (the game kept on your device): every file with the start of its SHA-256, the
// three.js modules it loads from the CDN, and the version (the commit it was published from). Run as the site is put together
// (.github/workflows/pages.yml):   node tools/site/files.mjs <site> [version]   ->  <site>/files.js
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const hash = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 12);
const NOT = new Set(['files.js', 'sw.js', '.nojekyll']);         // (the browser sees to the worker's own two files)

export function walk(dir, at = '') {
  return fs.readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(dir, at + e.name + '/') : [at + e.name])).filter((p) => !NOT.has(p)).sort();
}
// three.js as index.html's import map has it: its module, the core that one loads, and each add-on the game imports.
export function cdnOf(dir) {
  const map = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'))[1]).imports, out = new Set([map.three, new URL('./three.core.js', map.three).href]);
  for (const p of walk(dir).filter((f) => /^src\/.*\.js$/.test(f))) for (const m of fs.readFileSync(path.join(dir, p), 'utf8').matchAll(/from\s+['"]three\/addons\/([^'"]+)['"]/g)) out.add(map['three/addons/'] + m[1]);
  return [...out].sort();
}
export function listOf(dir, version) {
  return { version, cdn: cdnOf(dir), files: Object.fromEntries(walk(dir).map((p) => [p, hash(fs.readFileSync(path.join(dir, p)))])) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, version = 'local'] = process.argv.slice(2);
  if (!dir) { console.error('usage: node tools/site/files.mjs <site> [version]'); process.exit(2); }
  const list = listOf(dir, version.slice(0, 12));
  fs.writeFileSync(path.join(dir, 'files.js'), `self.SITE = ${JSON.stringify(list)};\n`);
  console.log(`${Object.keys(list.files).length} files, version ${list.version}`);
}
