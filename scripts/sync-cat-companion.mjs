import { readFile, writeFile } from 'node:fs/promises';
import { createCatCompanion } from '../lib/cat-companion.js';
import { minify } from 'terser';

const root = new URL('../', import.meta.url), source = createCatCompanion.toString();
const compact = (await minify('var Cat=' + source, { compress: true, mangle: true, format: { comments: false } })).code.replace(/^var Cat=/, '').replace(/;$/, '');
for (const [path, text] of [
  ['bookmarklet.js', 'P.catMake=' + compact + ';'],
  ['public/widget.html', source],
]) {
  const file = new URL(path, root), before = await readFile(file, 'utf8');
  const start = '/* BEGIN SHARED CAT COMPANION */', end = '/* END SHARED CAT COMPANION */';
  if (!before.includes(start) || !before.includes(end)) throw new Error('Missing cat companion boundaries: ' + path);
  const a = before.indexOf(start) + start.length, b = before.indexOf(end, a);
  const after = before.slice(0, a) + '\n' + text + '\n' + before.slice(b);
  if (process.argv.includes('--check')) { if (before !== after) throw new Error('Regenerate shared Cat code: ' + path); }
  else await writeFile(file, after);
}
