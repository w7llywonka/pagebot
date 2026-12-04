import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { minify } from 'terser';
import { createCatCompanion } from '../lib/cat-companion.js';

test('widget and packaged page tools use the same tested Cat runtime, and the bookmark stays under 64 KiB', async () => {
  const source = createCatCompanion.toString();
  const compact = (await minify('var Cat=' + source, { compress: true, mangle: true, format: { comments: false } })).code.replace(/^var Cat=/, '').replace(/;$/, '');
  const bookmark = await readFile(new URL('../bookmarklet.js', import.meta.url), 'utf8'), widget = await readFile(new URL('../public/widget.html', import.meta.url), 'utf8');
  assert.ok(bookmark.includes('P.catMake=' + compact + ';'));
  assert.ok(widget.includes(source));
  const url = 'javascript:' + encodeURIComponent(bookmark.replaceAll('__ORIGIN__', 'https://pagebot.example.test').replaceAll('__VERSION__', '16').replace(/\n\s*/g, ''));
  assert.ok(url.length < 65536, `bookmark is ${url.length} bytes`);
});
