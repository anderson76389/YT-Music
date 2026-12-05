import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import solid from 'vite-plugin-solid';
import { chromium } from '@playwright/test';
const report={scope:'Composants source reels, Chromium, DOM local simule; ni compte Google ni GPU du PC',checks:{},metrics:{},errors:[]};
let server,browser;
async function check(name,fn){try{await fn();report.checks[name]=true;console.log('PASS '+name);}catch(e){report.checks[name]=false;report.errors.push(name+': '+String(e));console.error('FAIL '+name+' '+e);}}
try{
  server=await createServer({configFile:false,root:process.cwd(),plugins:[solid()],resolve:{alias:{'@':resolve('src')}},server:{host:'127.0.0.1',port:5178,strictPort:true}});
  await server.listen();
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.on('pageerror',error=>report.errors.push('pageerror: '+String(error)));
  await page.goto('http://127.0.0.1:5178/tools/validation/fixture.html');
  await page.waitForFunction(()=>!!window.validation);
  const menu=page.locator('nav[data-ytmd-main-panel]').getByText('Plugins',{exact:true});
  const panels=page.locator('ul[data-ytmd-sub-panel]');
  page.setDefaultTimeout(8000);
  const outside=page.locator('#outside');
  await check('menu ferme sans panneaux caches',async()=>{await menu.waitFor();assert.equal(await panels.count(),0);});
  await check('31 plugins, ouverture, fermeture et rafraichissement',async()=>{
    const times=[];
    for(let i=0;i<20;i++){const t=performance.now();await menu.click();await panels.first().waitFor({state:'visible'});times.push(performance.now()-t);assert.equal(await panels.count(),1);await outside.click();await panels.first().waitFor({state:'detached'});}
    times.sort((a,b)=>a-b);report.metrics.menuOpenMedianMs=times[10];report.metrics.menuOpenP95Ms=times[18];
    await menu.click();const row=panels.first().getByText('Plugin 1',{exact:true});await row.click();await page.waitForFunction(()=>window.validation.entries[0].checked);assert.equal(await panels.first().locator('li').count(),32);
    await outside.click();await menu.click();await panels.first().getByText('Plugin 1',{exact:true}).waitFor();await outside.click();
  });
  await check('sous-menu ouvert, action et fermeture sans panneau residuel',async()=>{
    if(await panels.count()) await outside.click();
    await menu.click();const nested=panels.first().getByText('Réglages plugin',{exact:true});await nested.hover();await page.getByText('Option test',{exact:true}).waitFor({state:'visible'});assert.equal(await panels.count(),2);await page.getByText('Option test',{exact:true}).click();await outside.click();await panels.first().waitFor({state:'detached'});
  });
  await check('notification 3 secondes et nouvel affichage',async()=>{
    await page.evaluate(()=>window.validation.showToast('Enregistre dans la bibliotheque'));
    await page.waitForTimeout(2400);assert.equal(await page.evaluate(()=>window.validation.toastState().opened),true);
    await page.waitForFunction(()=>!window.validation.toastState().opened,undefined,{timeout:1500});
    assert.deepEqual(await page.evaluate(()=>window.validation.toastState()),{closed:1,actions:0,opened:false});
    await page.evaluate(()=>window.validation.showToast('Enregistre dans la bibliotheque'));
    await page.getByText('Afficher',{exact:true}).click();
    assert.equal(await page.evaluate(()=>window.validation.toastState().actions),1);
    await page.waitForFunction(()=>window.validation.toastState().closed===2,undefined,{timeout:4200});
  });
  await check('transparence du haut (CSS effectif)',async()=>{
    const colors=await page.evaluate(()=>['ytmusic-nav-bar','#nav-bar-background','nav[data-ytmd-main-panel]'].map(s=>getComputedStyle(document.querySelector(s)).backgroundColor));
    assert.deepEqual(colors,['rgba(0, 0, 0, 0)','rgba(0, 0, 0, 0)','rgba(0, 0, 0, 0)']);
    const top=await page.locator('#nav-bar-background').evaluate(e=>getComputedStyle(e).top);assert.equal(top,'0px');
  });
  await check('barre video masquee puis visible au survol',async()=>{
    await page.locator('#layout').evaluate(e=>e.setAttribute('data-ytmd-expanded-video',''));
    await page.mouse.move(1200,400);await page.waitForTimeout(250);
    const bar=page.locator('ytmusic-player-bar');assert.equal(await bar.evaluate(e=>getComputedStyle(e).opacity),'0');
    await bar.hover();await page.waitForTimeout(250);assert.equal(await bar.evaluate(e=>getComputedStyle(e).opacity),'1');
    await page.locator('#layout').evaluate(e=>e.removeAttribute('data-ytmd-expanded-video'));
    await page.mouse.move(1200,400);assert.equal(await bar.evaluate(e=>getComputedStyle(e).opacity),'1');
  });
  await check('historique date exacte et 1000 lignes preservees',async()=>{
    assert.equal(await page.locator('#header #title').innerText(),'Jeudi 3 décembre 2026');
    assert.equal(await page.locator('ytmusic-responsive-list-item-renderer').count(),1000);
  });
  // Frame timing is informational: CI headless/browser is not the user's monitor.
  report.metrics.syntheticScroll=await page.evaluate(async()=>{
    const layout=document.querySelector('#layout');const frames=[];let previous=performance.now(),start=previous;
    await new Promise(done=>{function tick(t){frames.push(t-previous);previous=t;layout.scrollTop+=30;if(t-start<2000)requestAnimationFrame(tick);else done();}requestAnimationFrame(tick);});
    const sorted=frames.sort((a,b)=>a-b);return {frames:frames.length,medianFrameMs:sorted[Math.floor(sorted.length/2)],p95FrameMs:sorted[Math.floor(sorted.length*.95)]};
  });
}catch(e){report.errors.push(String(e));}finally{
  await browser?.close();await server?.close();writeFileSync('browser-validation.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}
if(report.errors.length||Object.values(report.checks).some(v=>!v))process.exitCode=1;
