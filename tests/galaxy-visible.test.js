import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from 'playwright';
import {createAsciiScene} from '../lib/ascii-scene.js';
import {fulfillAsset} from './helpers/assets.mjs';

test('the actual Galaxy reference forms a visibly bright disc in a phone-sized panel',async () => {
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:420,height:780}}), errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>new URL(route.request().url()).pathname.startsWith('/assets/') ? fulfillAsset(route) : route.fulfill({contentType:'text/html',body:'<!doctype html><html style="--bg:#15131e;background:#15131e"><body style="margin:0"><canvas style="display:block;width:420px;height:780px"></canvas></body></html>'}));
    await page.goto('https://pagebot.example.test/scene');
    await page.evaluate(factory=>{
      window.__scene=(0,eval)('('+factory+')')(document,{canvas:document.querySelector('canvas'),settings:()=>({theme:'galaxy',kind:'galaxy',detail:'fine',src:'/assets/wallpapers/galaxy.jpg',ambient:false}),quiet:()=>true});
    },createAsciiScene.toString());
    await page.waitForFunction(()=>document.querySelector('canvas').dataset.ready==='true');
    const actual=await page.locator('canvas').evaluate(c=>{
      const p=c.getContext('2d').getImageData(0,0,420,450).data;let bright=0,outer=0;
      for(let i=0;i<p.length;i+=4){
        // Alpha-weighted brightness measures visible glyph ink, not invisible RGB in empty pixels.
        const value=(p[i]+p[i+1]+p[i+2])/3*p[i+3]/255;
        if(value>50){bright++;const at=i/4,x=at%420,y=Math.floor(at/420);if(Math.hypot(x-210,y-223)>50)outer++;}
      }
      return {bright,outer};
    });
    // The former faint scene had only 4,389 bright pixels, largely in its core. Arms must read at normal phone size.
    assert.ok(actual.bright>10000,JSON.stringify(actual));
    assert.ok(actual.outer>6000,JSON.stringify(actual));
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
});
