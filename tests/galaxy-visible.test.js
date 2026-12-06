import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createAsciiScene } from '../lib/ascii-scene.js';
import { fulfillAsset } from './helpers/assets.mjs';

function measureSpiral(canvas) {
  const { width, height } = canvas;
  const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  const artHeight = height * .55, cx = width / 2, cy = artHeight * .52;
  const radius = Math.min(width * .455, artHeight * .60), cos = Math.cos(.32), sin = Math.sin(.32);
  const sectorCount = 48;
  const rings = [[.28, .42], [.43, .58], [.59, .76]].map(([inner, outer]) => ({
    inner, outer, sectors: Array.from({ length: sectorCount }, () => ({ light: 0, pixels: 0 })),
  }));
  let coreLight = 0, corePixels = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const dx = x + .5 - cx, dy = y + .5 - cy;
    const u = (dx * cos + dy * sin) / radius, v = (-dx * sin + dy * cos) / (radius * .74);
    const distance = Math.hypot(u, v), pixel = (y * width + x) * 4;
    // Alpha-weighted brightness measures drawn glyph ink instead of empty canvas pixels.
    const light = (pixels[pixel] + pixels[pixel + 1] + pixels[pixel + 2]) / 3 * pixels[pixel + 3] / 255;
    if (distance < .105) { coreLight += light; corePixels++; }
    const ring = rings.find(({ inner, outer }) => distance >= inner && distance < outer);
    if (!ring) continue;
    const angle = Math.atan2(v, u);
    const sector = ring.sectors[Math.min(sectorCount - 1, Math.floor((angle + Math.PI) / (Math.PI * 2) * sectorCount))];
    sector.light += light;
    sector.pixels++;
  }
  return {
    core: coreLight / corePixels,
    rings: rings.map(({ sectors }) => {
      const profile = sectors.map(sector => sector.light / sector.pixels);
      const sorted = [...profile].sort((a, b) => a - b);
      const dim = sorted[Math.floor(sectorCount * .2)], bright = sorted[Math.floor(sectorCount * .8)];
      const dark = profile.map(ink => ink < bright * .55);
      let lanes = 0;
      for (let i = 0; i < sectorCount; i++) {
        if (!dark[i] || dark[(i + sectorCount - 1) % sectorCount]) continue;
        // A lane must span three adjacent sectors, so sparse glyphs alone cannot pass.
        if (dark[(i + 1) % sectorCount] && dark[(i + 2) % sectorCount]) lanes++;
      }
      return { dim, bright, lanes };
    }),
  };
}

test('the bundled Whirlpool Galaxy retains its bright core and separated dark lanes through rotation', async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 420, height: 780 }, deviceScaleFactor: 1 }), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).pathname.startsWith('/assets/') ? fulfillAsset(route) : route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html style="--bg:#15131e;background:#15131e"><body style="margin:0"><canvas style="display:block;width:420px;height:780px"></canvas></body></html>',
    }));
    await page.goto('https://pagebot.example.test/scene');
    await page.evaluate(factory => {
      let now = 1000, id = 0;
      const pending = new Map();
      window.requestAnimationFrame = callback => { pending.set(++id, callback); return id; };
      window.cancelAnimationFrame = id => pending.delete(id);
      const NativeImage = Image;
      window.Image = function () {
        const image = new NativeImage(), decode = image.decode.bind(image);
        image.decode = async () => { await decode(); window.sourceDecoded = true; };
        return image;
      };
      window.advanceScene = frames => {
        const context = document.querySelector('canvas').getContext('2d'), drawText = context.fillText;
        // Fast-forward animation state without rasterizing frames we will not inspect.
        context.fillText = () => {};
        try {
          for (let i = 0; i < frames; i++) {
            if (i === frames - 1) context.fillText = drawText;
            now += 60;
            const callbacks = [...pending.values()];
            pending.clear();
            callbacks.forEach(callback => callback(now));
          }
        } finally { context.fillText = drawText; }
      };
      (0, eval)('(' + factory + ')')(document, {
        canvas: document.querySelector('canvas'),
        settings: () => ({ theme: 'galaxy', kind: 'galaxy', detail: 'fine', src: '/assets/wallpapers/m51.jpg', ambient: true }),
      });
    }, createAsciiScene.toString());
    await page.waitForFunction(() => window.sourceDecoded, null, { polling: 10 });
    await page.evaluate(() => advanceScene(1));
    const canvas = page.locator('canvas');
    assert.equal(await canvas.getAttribute('data-ready'), 'true');
    for (let phase = 0; phase < 4; phase++) {
      const measured = await canvas.evaluate(measureSpiral);
      assert.ok(measured.core > 100, `Phase ${phase}: ${JSON.stringify(measured)}`);
      for (const { dim, bright, lanes } of measured.rings) {
        assert.ok(bright > 25 && dim < bright * .5 && lanes >= 2, `Phase ${phase}: ${JSON.stringify(measured)}`);
      }
      if (phase < 3) await page.evaluate(() => advanceScene(130));
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
