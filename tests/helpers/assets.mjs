import { readFile } from 'node:fs/promises';

const files = new Set(['wallpapers.json', 'inter-latin.woff2']);
export async function fulfillAsset(route) {
  const file = new URL(route.request().url()).pathname.slice('/assets/'.length);
  if (!files.has(file)) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ contentType: file.endsWith('.woff2') ? 'font/woff2' : 'application/json', body: await readFile(new URL('../../public/assets/' + file, import.meta.url)) });
}
