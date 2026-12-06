import { readFile } from 'node:fs/promises';

const files = new Set(['inter-latin.woff2', 'cat.webp', 'wallpapers/winter.jpg', 'wallpapers/galaxy.jpg', 'wallpapers/ngc2775.jpg', 'wallpapers/m51.jpg', 'wallpapers/nebula.jpg', 'wallpapers/santa-cat.jpg']);
export async function fulfillAsset(route) {
  const file = new URL(route.request().url()).pathname.slice('/assets/'.length);
  if (!files.has(file)) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ contentType: file.endsWith('.woff2') ? 'font/woff2' : file.endsWith('.webp') ? 'image/webp' : 'image/jpeg', body: await readFile(new URL('../../public/assets/' + file, import.meta.url)) });
}
