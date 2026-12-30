import { checkBrowse } from './browse-browser.mjs';
import { checkFullscreen } from './fullscreen-browser.mjs';
import { checkFastWheel } from './history-fast-wheel.mjs';
import { checkHistory } from './history-browser.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';

let server,browser;
try {
  server=await createServer({configFile:false,optimizeDeps:{entries:['tools/validation/guide-browser.html']},server:{host:'127.0.0.1',port:5181,strictPort:true}});
  await server.listen();
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.goto('http://127.0.0.1:5181/tools/validation/guide-browser.html');
  await page.waitForFunction(()=>typeof window.fitGuide==='function');
  const check=async (expected)=>{
    await page.evaluate(()=>window.fitGuide());
    await page.evaluate(()=>window.fitGuide());
    const geometry=await page.evaluate(()=>Object.fromEntries(['guide-wrapper','guide','clip','scroll'].map(id=>[id,document.getElementById(id).getBoundingClientRect().bottom])));
    console.log(JSON.stringify({expected,geometry}));
    for(const [id,bottom] of Object.entries(geometry)) assert.ok(Math.abs(bottom-expected)<=1,id+' bottom '+bottom+' != '+expected);
  };
  await check(820);
  await page.locator('#scroll').evaluate(el=>{el.scrollTop=el.scrollHeight;});
  const visible=await page.evaluate(()=>{
    const list=document.getElementById('scroll'), item=list.lastElementChild;
    return item.getBoundingClientRect().bottom<=list.getBoundingClientRect().bottom+1;
  });
  assert.equal(visible,true,'last playlist must be reachable');
  await page.setViewportSize({width:1024,height:700});
  await check(620);
  await page.locator('ytmusic-player-bar').evaluate(el=>{el.hidden=true;});
  await check(700);
  await page.locator('#layout').evaluate(el=>el.setAttribute('data-ytmd-expanded-video',''));
  await page.evaluate(()=>window.fitGuide());
  assert.equal(await page.locator('[data-ytmd-guide-fit]').count(),0);
  console.log('GUIDE_BROWSER_PASS: clipping chain, scroll, resize, stopped playback, fullscreen reset');
  await checkHistory(page);
  await page.goto('http://127.0.0.1:5181/tools/validation/guide-browser.html');
  await page.waitForFunction(()=>typeof window.fitGuide==='function');
  await checkFastWheel(page);
  await page.goto('http://127.0.0.1:5181/tools/validation/guide-browser.html');
  await page.waitForFunction(()=>typeof window.fitGuide==='function');
  await checkBrowse(page);
  await page.goto('http://127.0.0.1:5181/tools/validation/guide-browser.html');
  await page.waitForFunction(()=>typeof window.fitGuide==='function');
  await checkFullscreen(page);
} finally { await browser?.close(); await server?.close(); }
