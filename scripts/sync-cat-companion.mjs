import { readFile, writeFile } from 'node:fs/promises';
import { createCatCompanion } from '../lib/cat-companion.js';
import { createAsciiScene } from '../lib/ascii-scene.js';
import { createAsciiPortrait } from '../lib/ascii-portrait.js';
import { minify } from 'terser';

const root = new URL('../', import.meta.url), source = createCatCompanion.toString();
const compact = (await minify('var Cat=' + source, { compress: true, mangle: true, format: { comments: false } })).code.replace(/^var Cat=/, '').replace(/;$/, '');
for (const [path, text, kind] of [
  ['bookmarklet.js', 'P.catMake=' + compact + ';', 'CAT COMPANION'],
  ['public/widget.html', createAsciiScene.toString(), 'ASCII SCENE'],
  ['public/widget.html', createAsciiPortrait.toString(), 'ASCII PORTRAIT'],
]) {
  const file = new URL(path, root), before = await readFile(file, 'utf8');
  const start = '/* BEGIN SHARED ' + kind + ' */', end = '/* END SHARED ' + kind + ' */';
  if (!before.includes(start) || !before.includes(end)) throw new Error('Missing cat companion boundaries: ' + path);
  const a = before.indexOf(start) + start.length, b = before.indexOf(end, a);
  const after = before.slice(0, a) + '\n' + text + '\n' + before.slice(b);
  if (process.argv.includes('--check')) { if (before !== after) throw new Error('Regenerate shared Cat code: ' + path); }
  else await writeFile(file, after);
}
