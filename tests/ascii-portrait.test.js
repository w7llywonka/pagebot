import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {before,after,test} from 'node:test';
import {chromium} from 'playwright';
import {createAsciiPortrait} from '../lib/ascii-portrait.js';

const reference = 'data:image/jpeg;base64,' + (await readFile(new URL('../public/assets/wallpapers/santa-cat.jpg',import.meta.url))).toString('base64');
let browser;
before(async () => {browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',headless:true,args:['--no-sandbox']});});
after(async () => {await browser?.close();});

// Real glyph drawing and source decoding, with a deterministic clock for gaze and brief blinks.
async function scene(t,{width=420,height=780,dpr=1,expanded=false,still=false}={}) {
  const context=await browser.newContext({viewport:{width:Math.max(width,440),height:Math.max(height,800)},deviceScaleFactor:dpr});
  t.after(()=>context.close()); const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
  await page.setContent('<!doctype html><html style="--hd:54px"><body style="margin:0"><canvas></canvas></body></html>');
  await page.evaluate(({factory,reference,width,height,expanded,still})=>{
    window.__time=1000;window.__frames=new Map();window.__timers=new Map();let id=0;
    window.requestAnimationFrame=cb=>{const n=++id;__frames.set(n,cb);return n;};
    window.cancelAnimationFrame=n=>__frames.delete(n);
    window.setTimeout=(cb,delay)=>{const n=++id;__timers.set(n,{cb,at:__time+delay});return n;};
    window.clearTimeout=n=>__timers.delete(n);
    Object.defineProperty(performance,'now',{value:()=>__time});Math.random=()=>0;
    window.__decoded=0;const RealImage=Image;
    window.Image=function(){const im=new RealImage(),decode=im.decode.bind(im);im.decode=async()=>{await decode();__decoded++;};return im;};
    window.__prefs={src:reference,detail:'fine',eyes:true,blink:true};window.__quiet=false;window.__paused=false;
    window.__canvas=document.querySelector('canvas');__canvas.style.cssText=`width:${width}px;height:${height}px;display:block`;
    if(expanded)document.body.classList.add('expanded');
    const ctx=__canvas.getContext('2d'),fill=ctx.fillText.bind(ctx);window.__glyphs=[];
    ctx.fillText=(text,x,y)=>{__glyphs.push(text);return fill(text,x,y);};
    window.__portrait=(0,eval)('('+factory+')')(document,{canvas:__canvas,still,settings:()=>__prefs,quiet:()=>__quiet,paused:()=>__paused});
    window.__tick=dt=>{
      __time+=dt;
      for(const [n,timer]of[...__timers])if(timer.at<=__time){__timers.delete(n);timer.cb();}
      const frames=[...__frames.values()];__frames.clear();frames.forEach(cb=>cb(__time));
    };
    window.__hash=()=>{
      const c=__canvas,p=c.getContext('2d').getImageData(0,0,c.width,c.height).data,r=c.getBoundingClientRect(),sx=c.width/r.width,sy=c.height/r.height,b=JSON.parse(c.dataset.bounds);
      let body=2166136261,eyes=2166136261,red=0,cream=0,fur=0,blue=0;
      for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
        const i=(y*c.width+x)*4,eye=b.eyes.some(e=>Math.abs(x/sx-e.x)<e.rx+3&&Math.abs(y/sy-e.y)<e.ry+3);
        for(let n=0;n<4;n++)if(eye)eyes=Math.imul(eyes^p[i+n],16777619);else body=Math.imul(body^p[i+n],16777619);
        if(p[i]>140&&p[i+1]<100&&p[i+2]<155)red++;
        if(p[i]>210&&p[i+1]>210&&p[i+2]>200)cream++;
        if(p[i]<110&&p[i+1]<130&&p[i+2]<145)fur++;
        if(p[i+2]>p[i]+15&&p[i+1]>p[i]+10)blue++;
      }
      return {body:body>>>0,eyes:eyes>>>0,red,cream,fur,blue};
    };
  },{factory:createAsciiPortrait.toString(),reference,width,height,expanded,still});
  await page.waitForFunction(()=>__decoded===1,null,{polling:10});await page.evaluate(()=>__tick(40));
  await page.waitForFunction(()=>__canvas.dataset.ready==='true',null,{polling:10});
  const tick=dt=>page.evaluate(dt=>__tick(dt),dt),hash=()=>page.evaluate(()=>__hash());
  const settle=()=>page.evaluate(()=>{for(let n=0;n<30;n++)__tick(34);});
  return {page,tick,hash,settle};
}

test('the actual reference becomes colored ASCII with a red hat, cream eyes, charcoal fur and blue stripes',async t=>{
  const f=await scene(t),colors=await f.hash();
  assert.ok(colors.red>100,JSON.stringify(colors));assert.ok(colors.cream>100);assert.ok(colors.fur>2000);assert.ok(colors.blue>10000);
  assert.equal(await f.page.locator('canvas').getAttribute('data-format'),'colored-ascii');
  assert.ok(await f.page.evaluate(()=>__glyphs.every(s=>/^[\x20-\x7e]$/.test(s))));
  const idle=await f.hash();await f.tick(500);assert.deepEqual(await f.hash(),idle);
  assert.equal(await f.page.evaluate(()=>__frames.size),0,'idle gaze has no animation-frame loop');
});

test('only eye pixels change when the cursor moves; head, hat, body and stripes are byte-identical',async t=>{
  const f=await scene(t),before=await f.hash();
  await f.page.mouse.move(0,80);await f.settle();const left=await f.hash();
  const gazeLeft=await f.page.locator('canvas').getAttribute('data-gaze');
  await f.page.mouse.move(419,400);await f.settle();const right=await f.hash();
  assert.equal(left.body,before.body);assert.equal(right.body,before.body);assert.notEqual(left.eyes,right.eyes);
  assert.ok(+gazeLeft.split(',')[0]<0);assert.ok(+(await f.page.locator('canvas').getAttribute('data-gaze')).split(',')[0]>0);
  await f.page.evaluate(()=>{document.dispatchEvent(new Event('scroll'));document.dispatchEvent(new Event('input'));document.dispatchEvent(new MouseEvent('click',{clientX:12,clientY:12}));});
  await f.tick(100);assert.deepEqual(await f.hash(),right,'clicks, typing and scroll do not animate the character');
  assert.equal(await f.page.locator('canvas').evaluate(c=>getComputedStyle(c).transform),'none');
});

test('dense glyph coverage preserves the source colors instead of washing charcoal and red into the blue background',async t=>{
  const f=await scene(t);
  const regions=await f.page.evaluate(async src=>{
    const im=new Image();im.src=src;await im.decode();
    const original=document.createElement('canvas');original.width=original.height=736;original.getContext('2d').drawImage(im,0,0);
    const b=JSON.parse(__canvas.dataset.bounds);
    const average=(canvas,x,y,w,h)=>{const p=canvas.getContext('2d').getImageData(Math.floor(x),Math.floor(y),Math.ceil(w),Math.ceil(h)).data,sum=[0,0,0];for(let i=0;i<p.length;i+=4)for(let j=0;j<3;j++)sum[j]+=p[i+j];return sum.map(v=>v/(p.length/4));};
    return [{name:'charcoal body',x:.42,y:.81,w:.12,h:.1},{name:'red hat',x:.54,y:.14,w:.13,h:.08},{name:'cream trim',x:.40,y:.28,w:.16,h:.045},{name:'blue stripes',x:.02,y:.06,w:.10,h:.15}].map(r=>{
      const reference=average(original,r.x*736,r.y*736,r.w*736,r.h*736),rendered=average(__canvas,b.x+r.x*b.size,b.y+r.y*b.size,r.w*b.size,r.h*b.size);
      return {name:r.name,reference,rendered,error:reference.reduce((n,v,i)=>n+Math.abs(v-rendered[i]),0)/3};
    });
  },reference);
  for(const r of regions)assert.ok(r.error<35,JSON.stringify(r));
});

test('blinking closes and reopens the original eyes without changing a single body pixel',async t=>{
  const f=await scene(t),open=await f.hash();
  await f.tick(4001);await f.tick(90);const shut=await f.hash();
  assert.equal(await f.page.locator('canvas').getAttribute('data-blink'),'closed');
  assert.equal(shut.body,open.body);assert.notEqual(shut.eyes,open.eyes);
  await f.tick(140);assert.equal(await f.page.locator('canvas').getAttribute('data-blink'),'open');assert.deepEqual(await f.hash(),open);
  assert.equal(await f.page.evaluate(()=>__frames.size),0);assert.equal(await f.page.evaluate(()=>__timers.size),1);
});

test('tracking and blinking can be disabled independently; reduced motion and hidden views stop all work',async t=>{
  const f=await scene(t);
  await f.page.evaluate(()=>{__prefs.eyes=false;__portrait.refresh();});await f.tick(40);
  await f.page.mouse.move(410,600);await f.tick(4001);await f.tick(90);
  assert.equal(await f.page.locator('canvas').getAttribute('data-gaze'),'0.000,0.000');
  assert.equal(await f.page.locator('canvas').getAttribute('data-blink'),'closed','blinking works with tracking disabled');
  await f.page.evaluate(()=>{__prefs.eyes=false;__prefs.blink=false;__portrait.refresh();});await f.tick(40);
  const still=await f.hash();await f.page.mouse.move(410,600);await f.tick(10000);assert.deepEqual(await f.hash(),still);
  assert.equal(await f.page.evaluate(()=>__frames.size+__timers.size),0);
  await f.page.evaluate(()=>{__prefs.eyes=true;__portrait.refresh();__portrait.point(410,600);});await f.settle();
  assert.notEqual(await f.page.locator('canvas').getAttribute('data-gaze'),'0.000,0.000');
  assert.equal(await f.page.evaluate(()=>__timers.size),0,'tracking works with blinking disabled');
  await f.page.evaluate(()=>{__prefs.eyes=true;__prefs.blink=true;__quiet=true;__portrait.refresh();});await f.tick(40);
  await f.page.mouse.move(5,15);await f.tick(10000);assert.deepEqual(await f.hash(),still);assert.equal(await f.page.evaluate(()=>__frames.size+__timers.size),0);
  await f.page.evaluate(()=>{__quiet=false;__portrait.refresh();});await f.tick(40);assert.equal(await f.page.evaluate(()=>__timers.size),1);
  await f.page.evaluate(()=>{__paused=true;__portrait.refresh();});assert.equal(await f.page.evaluate(()=>__frames.size+__timers.size),0);
  await f.page.mouse.move(300,500);await f.tick(10000);assert.deepEqual(await f.hash(),still);
  await f.page.evaluate(()=>{__paused=false;__portrait.refresh();});await f.tick(40);assert.equal(await f.page.evaluate(()=>__timers.size),1);
  await f.page.evaluate(()=>__portrait.destroy());assert.equal(await f.page.evaluate(()=>__frames.size+__timers.size),0);
});

test('wide high-density portraits fit their canvas, cap their backing store and reuse the source decode',async t=>{
  const f=await scene(t,{width:1440,height:900,dpr:3,expanded:true});
  const values=await f.page.locator('canvas').evaluate(c=>({pixels:c.width*c.height,cols:+c.dataset.cols,b:JSON.parse(c.dataset.bounds)}));
  assert.ok(values.pixels<=2000000);assert.ok(values.cols<=220);assert.ok(values.b.x>=0&&values.b.y>=0);
  assert.ok(values.b.x+values.b.size<=1440&&values.b.y+values.b.size<=900);
  await f.page.evaluate(()=>{__prefs.detail='ultra';__portrait.refresh();});await f.tick(40);
  assert.equal(await f.page.evaluate(()=>__decoded),1);
  const before=+(await f.page.locator('canvas').getAttribute('data-frames'));
  await f.page.evaluate(()=>{__portrait.point(20,200);for(let n=0;n<60;n++)__tick(1000/60);});
  assert.ok(+(await f.page.locator('canvas').getAttribute('data-frames'))-before<=30);
});
