import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { minify } from 'terser';
import { createCatCompanion } from '../lib/cat-companion.js';
import { createAsciiScene } from '../lib/ascii-scene.js';
import { createAsciiPortrait } from '../lib/ascii-portrait.js';
import { bookmarkletHref, compileBookmarklet } from '../lib/bookmarklet.js';

test('legacy page helpers remain consistent while the active widget omits the retired Cat runtime', async () => {
  const source = createCatCompanion.toString();
  const compact = (await minify('var Cat=' + source, { compress: true, mangle: true, format: { comments: false } })).code.replace(/^var Cat=/, '').replace(/;$/, '');
  const bookmark = await readFile(new URL('../bookmarklet.js', import.meta.url), 'utf8'), widget = await readFile(new URL('../public/widget.html', import.meta.url), 'utf8');
  assert.ok(bookmark.includes('P.catMake=' + compact + ';'));
  assert.ok(!widget.includes(source), 'the retired companion is not shipped in the active widget');
  assert.ok(widget.includes(createAsciiScene.toString()), 'the scene renderer is compiled from its tested shared source');
  assert.ok(widget.includes(createAsciiPortrait.toString()), 'the stationary portrait is compiled from its tested shared source');
  const url = bookmarkletHref(await compileBookmarklet(bookmark), 'https://pagebot.example.test', 26);
  assert.ok(url.length < 65536, `bookmark is ${url.length} bytes`);
});
