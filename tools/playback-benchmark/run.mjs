import { verifyPluginMenus } from './plugins.mjs';
import assert from 'node:assert/strict';
import { promisify } from 'node:util';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { cpus, totalmem, platform, release, tmpdir } from 'node:os';
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const source=dirname(fileURLToPath(import.meta.url));
const out=resolve('benchmark-results');
mkdirSync(out,{recursive:true});
const scenario=process.env.BENCH_SCENARIO??'quick';
const exe=process.env.BENCH_EXE;
assert(exe&&existsSync(exe),'Packaged executable required');
const report={version:process.env.BENCH_VERSION??'candidate',scenario,scope:'Published Windows executable with a local synthetic YouTube Music DOM/API, actual HTMLMediaElement decoding and WebAudio. No Google account, no network playback or physical audio device verification.',machine:{os:platform()+' '+release(),cpu:cpus()[0]?.model,logicalCores:cpus().length,totalRamMiB:Math.round(totalmem()/1048576)},checks:{},metrics:{},media:{},errors:[],limitations:['CPU normalized to runner logical CPUs; process churn can undercount','Working sets may double-count shared pages; private commit is not physical RAM','No meaningful GPU/VRAM or watt measurement on hosted VM','Instrumentation adds small overhead; local audio has no adaptive network buffering']};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const root=join(tmpdir(),'ytmd-perf-'+scenario+'-'+process.pid);
const appdata=join(root,'roaming'),profile=join(appdata,'YT Music');
mkdirSync(profile,{recursive:true});
const phaseFile=join(out,'phase.txt'),stopFile=join(out,'stop.txt'),csv=join(out,'process-samples.csv');
const phase=name=>{writeFileSync(phaseFile,name);console.log('PHASE '+name);};
const quantile=(a,p)=>{const s=a.filter(Number.isFinite).toSorted((x,y)=>x-y);return s.length?Number(s[Math.floor((s.length-1)*p)].toFixed(2)):null;};
const check=(name,ok)=>{report.checks[name]=Boolean(ok);console.log((ok?'PASS ':'FAIL ')+name);if(!ok)report.errors.push(name);};
let server,browser,app,sampler,page,appLog,serverURL;
const tracks=[];
function wave(freq,seconds){
  const rate=48000,frames=rate*seconds,buffer=Buffer.alloc(44+frames*4);
  buffer.write('RIFF',0);buffer.writeUInt32LE(buffer.length-8,4);buffer.write('WAVEfmt ',8);
  buffer.writeUInt32LE(16,16);buffer.writeUInt16LE(1,20);buffer.writeUInt16LE(2,22);
  buffer.writeUInt32LE(rate,24);buffer.writeUInt32LE(rate*4,28);buffer.writeUInt16LE(4,32);buffer.writeUInt16LE(16,34);
  buffer.write('data',36);buffer.writeUInt32LE(frames*4,40);
  // Fill a periodic waveform once, then copy blocks. Exact integer Hz, one second period.
  const second=Buffer.alloc(rate*4);
  for(let i=0;i<rate;i++){const value=Math.round(5000*Math.sin(2*Math.PI*freq*i/rate));second.writeInt16LE(value,i*4);second.writeInt16LE(value,i*4+2);}
  for(let i=0;i<seconds;i++)second.copy(buffer,44+i*second.length);
  return buffer;
}
function makeTrack(i){
  // Use the runner's ffmpeg when available; the WAV fallback still decodes real media.
  const f=join(root,'track-'+i+'.m4a'),freq=i?523:440;
  const r=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','sine=frequency='+freq+':sample_rate=48000','-t','720','-ac','2','-c:a','aac','-b:a','192k','-movflags','+faststart',f],{timeout:120000,windowsHide:true,stdio:'ignore'});
  if(r.status===0&&existsSync(f)){return {data:readFileSync(f),type:'audio/mp4',codec:'AAC 192 kb/s'};}
  return {data:wave(freq,720),type:'audio/wav',codec:'PCM 48 kHz stereo'};
}
function serveAudio(req,res,track){
  const size=track.data.length,range=req.headers.range;
  const headers={'Content-Type':track.type,'Accept-Ranges':'bytes','Cache-Control':'no-store'};
  if(range){
    const match=/^bytes=(\d+)-(\d*)$/.exec(range);
    if(!match){res.writeHead(416,{'Content-Range':'bytes */'+size});res.end();return;}
    const start=Number(match[1]),end=match[2]?Math.min(Number(match[2]),size-1):size-1;
    if(start>=size||end<start){res.writeHead(416,{'Content-Range':'bytes */'+size});res.end();return;}
    res.writeHead(206,{...headers,'Content-Range':'bytes '+start+'-'+end+'/'+size,'Content-Length':end-start+1});
    res.end(req.method==='HEAD'?undefined:track.data.subarray(start,end+1));return;
  }
  res.writeHead(200,{...headers,'Content-Length':size});res.end(req.method==='HEAD'?undefined:track.data);
}
const snapshot=()=>page.evaluate(()=>window.bench.snapshot());
async function waitReady(serial,timeout=10000){await page.waitForFunction(n=>{const s=window.bench.snapshot();return s.readySerial===n&&!s.paused&&s.readyState>=2},serial,{timeout});}
async function playingFor(name,ms){
  phase(name);await page.evaluate(()=>window.bench.expectPlaying(true));
  const before=await snapshot(),start=performance.now();
  await sleep(ms);const after=await snapshot(),elapsed=(performance.now()-start)/1000;
  const advanced=after.position-before.position;
  report.media[name]={elapsedSeconds:elapsed,mediaSeconds:advanced,signalSamples:after.signalSamples-before.signalSamples,silentSamples:after.silentSamples-before.silentSamples,clockStalls:after.clockStalls-before.clockStalls,unexpectedStops:after.unexpectedStops-before.unexpectedStops,waitingEvents:after.waitingEvents-before.waitingEvents,stalledEvents:after.stalledEvents-before.stalledEvents,decodedAudioBytes:after.decodedAudioBytes===null||before.decodedAudioBytes===null?null:after.decodedAudioBytes-before.decodedAudioBytes};
  console.log('PLAYBACK_PHASE '+name+' '+JSON.stringify(report.media[name]));
  check(name+': horloge audio avance',advanced>elapsed*.9&&advanced<elapsed*1.1&&!after.paused);
  check(name+': aucun arret inattendu',after.unexpectedStops===before.unexpectedStops&&after.clockStalls===before.clockStalls);
  check(name+': signal WebAudio present',after.signalSamples>before.signalSamples&&(after.silentSamples-before.silentSamples)<=Math.max(1,(after.signalSamples-before.signalSamples)*.02));
}
async function clickMenu(id){
  return page.evaluate(async id=>{
    const snapshot=await window.ipcRenderer.invoke('get-menu');
    const walk=items=>{for(const item of items??[]){if(item.id===id)return item;const sub=walk(item.submenu?.items);if(sub)return sub;}};
    const item=walk(snapshot?.items);
    if(!item?.ytmdPath)return false;
    return window.ipcRenderer.invoke('peard:menu-event',item.ytmdPath);
  },id);
}
function directoryBytes(path){try{let sum=0;for(const item of readdirSync(path,{withFileTypes:true})){const p=join(path,item.name);if(item.isDirectory())sum+=directoryBytes(p);else if(item.isFile())sum+=statSync(p).size;}return sum;}catch{return 0;}}
try{
  tracks.push(makeTrack(0),makeTrack(1));report.media.codec=tracks.map(t=>t.codec);
  const html=readFileSync(join(source,'fixture.html')),js=readFileSync(join(source,'fixture.js'));
  server=createServer((req,res)=>{
    const path=new URL(req.url,'http://127.0.0.1').pathname;
    if(path==='/fixture.js'){res.writeHead(200,{'Content-Type':'application/javascript','Cache-Control':'no-store'});res.end(js);}
    else if(path==='/audio-0'||path==='/audio-1'){serveAudio(req,res,tracks[Number(path.at(-1))]);}
    else if(path==='/history'||path==='/'){res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});res.end(html);}
    else{res.writeHead(404);res.end();}
  });
  await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)});
  serverURL='http://127.0.0.1:'+server.address().port+'/history';
  const config={'window-size':{width:1280,height:800},'window-position':{x:0,y:0},'window-maximized':false,url:serverURL,options:{language:'fr',resumeOnStart:true,autoUpdates:false,startAtLogin:false,appVisible:true,hideMenu:false,alwaysOnTop:true,disableHardwareAcceleration:false},plugins:{'transparent-player':{enabled:true,opacity:0.5},'in-app-menu':{enabled:true},'anti-pause':{enabled:true}}};
  for(const name of ['YT Music','yt-music']){const dir=join(appdata,name);mkdirSync(dir,{recursive:true});writeFileSync(join(dir,'config.json'),JSON.stringify(config));}
  try {
    await verifyPluginMenus(exe, root, serverURL, config);
  } catch (error) {
    console.error(error);
    report.errors.push('Plugins: ' + String(error));
  }
  phase('startup');
  sampler=spawn('pwsh',['-NoProfile','-File',join(source,'sample.ps1'),'-Output',csv,'-PhaseFile',phaseFile,'-StopFile',stopFile],{windowsHide:true,stdio:['ignore','inherit','inherit']});
  const start=performance.now(),port=9222;
  app=spawn(exe,['--remote-debugging-port='+port,'--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,'--autoplay-policy=no-user-gesture-required'],{env:{...process.env,APPDATA:appdata},windowsHide:false,stdio:['ignore','pipe','pipe']});
  appLog=[];for(const stream of [app.stdout,app.stderr])stream.on('data',b=>{if(appLog.join('').length<100000)appLog.push(b.toString())});
  app.on('error',e=>report.errors.push('spawn: '+String(e)));
  const endpoint='http://127.0.0.1:'+port;
  for(let i=0;i<120&&!browser;i++){
    try{const r=await fetch(endpoint+'/json/version',{signal:AbortSignal.timeout(1000)});if(r.ok)browser=await chromium.connectOverCDP(endpoint,{timeout:5000});}catch{}
    if(!browser)await sleep(500);
  }
  assert(browser,'CDP unavailable');
  const context=browser.contexts()[0];
  for(let i=0;i<120&&!page;i++){
    page=context.pages().find(p=>p.url().startsWith(serverURL))??context.pages().find(p=>!p.url().startsWith('devtools:'));
    if(!page)await sleep(250);
  }
  assert(page,'Main renderer unavailable');
  page.on('pageerror',e=>{report.errors.push('renderer: '+String(e));console.error('RENDERER_ERROR '+String(e))});
  // The runner owns a disposable profile. If Electron ignored the seeded
  // config path, navigate this exact app window to the fixture via local CDP.
  if(!page.url().startsWith(serverURL))await page.goto(serverURL,{waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForFunction(()=>window.bench?.playerReady(),undefined,{timeout:60000});
  report.metrics.localReadyMs=performance.now()-start;
  check('preload et renderer reels actifs',await page.evaluate(()=>Boolean(window.mainConfig&&window.ipcRenderer&&window.bench.playerReady())));
  await page.bringToFront();
  if (process.env.RUNNER_ENVIRONMENT === 'github-hosted') {
    const hover = await promisify(execFile)('pwsh', [
      '-NoProfile', '-NonInteractive', '-File', join(source,'taskbar-hover.ps1'), '-ProcessId', String(app.pid),
    ], {timeout: 60000, windowsHide: true}).catch(error => { console.error('HOVER_DETAIL '+error.stderr); throw error; });
    console.log('TASKBAR_HOVER '+hover.stdout.trim());
    if (hover.stdout.includes('SKIP')) report.limitations.push(hover.stdout.trim());
    else check('barre Windows au premier plan sans clic',hover.stdout.includes('PASS Taskbar'));
  }
  if (await page.evaluate(()=>window.mainConfig.get('options.alwaysOnTop'))) {
    assert(await clickMenu('ytmd-option:alwaysOnTop'));
  }
  const history = page.locator('#guide a[data-ytmd-history-link]');
  await history.waitFor({state:'visible', timeout:10000});
  const historyCheck = await history.evaluate(link => {
    const host = document.createElement('div');
    document.body.append(host);
    try {
      // Electron can inject styles into shadow trees. Remove the selector
      // on the clone so it only has the inline first-paint fallback.
      const clone = link.cloneNode(true);
      clone.removeAttribute('data-ytmd-history-link');
      host.append(clone);
      const icon = link.querySelector('svg').getBoundingClientRect();
      return {unstyled: getComputedStyle(clone).display, styled: getComputedStyle(link).display,
        width: icon.width, height: icon.height};
    } finally {
      host.remove();
    }
  });
  console.log('HISTORY_ICON '+JSON.stringify(historyCheck));
  check('historique sans flash avant le style et taille normale ensuite',
    historyCheck.unstyled==='none' && historyCheck.styled==='flex' &&
    historyCheck.width>0 && historyCheck.width<=32 && historyCheck.height>0 && historyCheck.height<=32);
  const menuCheck = await page.evaluate(async () => {
    const menu = document.createElement('ytmusic-multi-page-menu-renderer');
    const actions = ['Votre chaîne', 'Obtenir Music Premium', 'Changer de compte', 'Se déconnecter',
      'Importer de la musique', 'Historique', 'Paramètres', "Conditions d'utilisation et confidentialité",
      'Aide', 'Envoyer des commentaires'];
    const populate = () => menu.replaceChildren(...actions.map(text => {
      const row = document.createElement('yt-compact-link-renderer');
      const label = document.createElement('yt-formatted-string');
      label.textContent = text;
      row.append(label);
      return row;
    }));
    const visible = () => Array.from(menu.children).filter(row => getComputedStyle(row).display !== 'none').map(row => row.textContent);
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    document.body.append(menu);
    try {
      populate();
      await frame();
      const first = visible();
      populate();
      await frame();
      const second = visible();
      menu.children[1].firstChild.textContent = 'Paramètres';
      await frame();
      return {first, second, reused: visible().length};
    } finally {
      menu.remove();
    }
  });
  const expectedMenu = ['Votre chaîne','Changer de compte','Se déconnecter','Importer de la musique','Historique','Paramètres'];
  check('menu du compte filtre avant affichage et apres reconstruction',
    [menuCheck.first,menuCheck.second].every(rows=>JSON.stringify(rows)===JSON.stringify(expectedMenu)) && menuCheck.reused===7);
  const header = await page.evaluate(() => {
    const nav = document.querySelector('ytmusic-nav-bar');
    const box = selector => nav.querySelector(selector).getBoundingClientRect();
    const avatar = box('ytmusic-settings-button img'), brand = box('picture img');
    const button = box('#avatar-btn');
    const avatarStyle = getComputedStyle(nav.querySelector('ytmusic-settings-button img'));
    return { height: nav.getBoundingClientRect().height, avatar: avatar.width, logo: brand.height,
      centered: Math.abs(avatar.x + avatar.width / 2 - button.x - button.width / 2) < 1 &&
        Math.abs(avatar.y + avatar.height / 2 - button.y - button.height / 2) < 1 &&
        avatar.height === 34 && avatarStyle.objectPosition === '50% 50%' && avatarStyle.objectFit === 'cover',
      offset: Math.abs(avatar.y + avatar.height / 2 - brand.y - brand.height / 2),
      border: getComputedStyle(nav).borderBottomWidth,
      divider: getComputedStyle(document.querySelector('#nav-bar-divider')).display };
  });
  console.log('HEADER', JSON.stringify(header));
  check('entete compact sans trait, logo et avatar centres', header.height===64 && header.avatar===34 &&
    header.centered && header.logo===28 && header.offset<=2 && header.border==='0px' && header.divider==='none');
  phase('idle');await sleep(12000);
  const first=await page.evaluate(async()=>{await window.bench.resumeAudioContext();return window.bench.begin();});
  await waitReady(first);
  await page.waitForFunction(()=>window.bench.snapshot().audioContext==='running',undefined,{timeout:10000});
  await page.evaluate(()=>window.bench.expectPlaying(true));
  if(scenario==='endurance'){
    await playingFor('audio_first_5min',300000);
  } else {
    await playingFor('audio_foreground',30000);
  }
  phase('scroll_audio');const before=await snapshot();
  report.metrics.scroll=await page.evaluate(()=>window.bench.scroll(8000));
  const after=await snapshot();console.log('SCROLL '+JSON.stringify(report.metrics.scroll));
  check('historique transparent et pagination',report.metrics.scroll.blur==='blur(8px)'&&report.metrics.scroll.initialGroups===40&&report.metrics.scroll.finalGroups===42);
  check('defilement reel pendant lecture',report.metrics.scroll.scrollPixels>2000&&after.position-before.position>6.5&&!after.paused);
  check('defilement a 60 FPS ou plus',report.metrics.scroll.fps>=60&&report.metrics.scroll.p95Ms<=20&&report.metrics.scroll.over33ms<=4);
  phase('switches');
  const initial=await snapshot();const switchCount=scenario==='endurance'?30:20;
  for(let i=0;i<switchCount;i++){
    const serial=await page.evaluate(()=>{const old=window.bench.snapshot().serial;document.querySelector('#next-button').click();return old+1;});
    await waitReady(serial);await sleep(250);
  }
  const switched=await snapshot();report.metrics.switches={count:switched.serial-initial.serial,p50Ms:quantile(switched.transitions.slice(-switchCount).map(x=>x.latencyMs),.5),p95Ms:quantile(switched.transitions.slice(-switchCount).map(x=>x.latencyMs),.95),maxMs:Math.max(...switched.transitions.slice(-switchCount).map(x=>x.latencyMs))};
  check('changements de morceaux',switched.serial-initial.serial===switchCount&&switched.readySerial===switched.serial);
  phase('mini_player');
  check('ouverture mini-lecteur par commande native',await clickMenu('ytmd-mini-player')===true);
  let mini;for(let i=0;i<80&&!mini;i++){mini=context.pages().find(p=>p!==page&&p.url().includes('mini-player.html'));if(!mini)await sleep(125);}
  assert(mini,'Mini-player missing');
  await mini.waitForFunction(()=>document.documentElement.dataset.miniReady==='true' );
  check('trois commandes de lecture',await mini.locator('.controls button').count()===3);
  // Simulate a native player replacing its video while its API is briefly unavailable.
  const moviePlayer = page.locator('#movie_player');
  await moviePlayer.evaluate(player => {
    player.benchOriginalGetState = player.getPlayerState;
    player.getPlayerState = () => undefined;
    const replacement = document.createElement('video');
    replacement.id = 'bench-replacement-media';
    player.prepend(replacement);
    replacement.dispatchEvent(new Event('pause'));
  });
  try {
    await mini.waitForFunction(()=>document.querySelector('#play').getAttribute('aria-label')==='Lecture');
  } finally {
    await moviePlayer.evaluate(player => {
      player.querySelector('#bench-replacement-media')?.remove();
      player.getPlayerState = player.benchOriginalGetState;
      delete player.benchOriginalGetState;
      document.querySelector('video').dispatchEvent(new Event('playing'));
    });
  }
  await mini.waitForFunction(()=>document.querySelector('#play').getAttribute('aria-label')==='Pause');
  check('etat du mini-lecteur apres remplacement du media',true);
  await page.evaluate(()=>window.bench.expectPlaying(false));await mini.locator('#play').click();
  await page.waitForFunction(()=>window.bench.snapshot().paused);
  const paused=await snapshot();await sleep(1000);check('pause reelle',Math.abs((await snapshot()).position-paused.position)<.05);
  await mini.locator('#play').click();await waitReady(paused.serial);
  check('reprise reelle',!(await snapshot()).paused);
  const previous=await snapshot();await mini.locator('#next').click();await waitReady(previous.serial+1);
  check('piste suivante depuis mini-lecteur',true);
  await mini.waitForFunction(n=>document.querySelector('#title').textContent==='Piste '+n,previous.serial+1);
  check('metadonnees actualisees dans mini-lecteur',true);
  const old=await snapshot();
  await mini.locator('#previous').click();
  await waitReady(old.serial+1);
  check('precedent depuis mini-lecteur avec nouveau DOM',true);
  // Remove both native buttons to verify the API fallback. Do not retain
  // an old selector in the fixture which would hide the reported regression.
  await page.evaluate(()=>{document.querySelector('#next-button').remove();document.querySelector('#previous-button').remove();});
  const fallback=await snapshot();
  await mini.locator('#next').click();
  await waitReady(fallback.serial+1);
  await mini.locator('#previous').click();
  await waitReady(fallback.serial+2);
  check('deux fleches via API de secours',true);
  await playingFor('audio_mini_player',15000);
  await mini.locator('#close').click();await sleep(500);
  phase('window_cycles');
  const session = await context.newCDPSession(page);
  const counters = async () => {
    await session.send('HeapProfiler.collectGarbage');
    const dom = await session.send('Memory.getDOMCounters');
    const heap = await session.send('Runtime.getHeapUsage');
    return {...dom, heapMiB: heap.usedSize / 1048576};
  };
  const baseline = await counters();
  for (let cycle = 0; cycle < 10; cycle++) {
    const opened = context.waitForEvent('page', {timeout: 10000});
    assert(await clickMenu('ytmd-mini-player'));
    const popout = await opened;
    await popout.waitForFunction(()=>document.documentElement.dataset.miniReady==='true');
    const closed = popout.waitForEvent('close', {timeout: 10000});
    await popout.locator('#close').click();
    await closed;
  }
  await sleep(1000);
  const finalCounters = await counters();
  report.metrics.windowCycles = {baseline, finalCounters};
  console.log('WINDOW_CYCLES '+JSON.stringify(report.metrics.windowCycles));
  check('aucune fenetre du mini-lecteur restante', !context.pages().some(p=>p.url().includes('mini-player.html')));
  check('ecouteurs stables apres dix cycles', finalCounters.jsEventListeners<=baseline.jsEventListeners+5);
  check('tas JS stable apres dix cycles', finalCounters.heapMiB<=baseline.heapMiB+4);
  await session.detach();
  // Chromium visibility can remain active when DevTools is attached.
  // Verify the actual Windows HWND on both sides of each transition.
  const windowState = async (minimize) => {
    const args = ['-NoProfile', '-NonInteractive', '-File', join(source,'restore.ps1'), '-ProcessId', String(app.pid)];
    if (minimize) args.push('-Minimize');
    const result = await promisify(execFile)('pwsh', args, {timeout: 60000, windowsHide: true});
    console.log('WINDOW_STATE '+result.stdout.trim());
    assert(result.stdout.includes(minimize ? 'Main window minimized' : 'Main window restored'));
  };
  phase('minimized');
  for (let cycle = 0; cycle < 3; cycle++) {
    await windowState(true);
    if (cycle === 0) await playingFor('audio_background',20000);
    await windowState(false);
  }
  check('trois reductions et restaurations natives', true);
  await page.bringToFront();
  await sleep(500);
  phase('scroll_restore');
  report.metrics.restoredScroll = await page.evaluate(()=>window.bench.scroll(8000));
  console.log('RESTORED_SCROLL '+JSON.stringify(report.metrics.restoredScroll));
  check('60 FPS apres trois restaurations',report.metrics.restoredScroll.fps>=60 &&
    report.metrics.restoredScroll.p95Ms<=20 && report.metrics.restoredScroll.over33ms<=4);
  if(scenario==='endurance')await playingFor('audio_last_5min',300000);
  else await playingFor('audio_final',10000);
  report.media.final=await snapshot();check('une seule source WebAudio',report.media.final.sourceCount===1);
  check('pas d erreur media',report.media.final.errors.length===0);
  report.metrics.profileSizeMiB=Number((directoryBytes(appdata)/1048576).toFixed(2));
}catch(error){report.errors.push(String(error));console.error(error);}
finally{
  writeFileSync(stopFile,'stop');await sleep(2200);
  if(sampler&&!sampler.killed)sampler.kill();
  if(page)try{await page.evaluate(()=>window.bench?.clearMonitoring());}catch{}
  if(browser)try{await browser.close();}catch{}
  if(app&&!app.killed)app.kill();
  if(server){server.closeAllConnections();server.close();}
  if(appLog)writeFileSync(join(out,'app.log'),appLog.join(''));
  if(existsSync(csv)){
    const lines=readFileSync(csv,'utf8').replace(/^\uFEFF/,'').trim().split(/\r?\n/);
    const cols=lines.shift()?.replaceAll('"','').split(',')??[];
    const rows=lines.filter(Boolean).map(l=>Object.fromEntries(l.replaceAll('"','').split(',').map((x,i)=>[cols[i],x])));
    report.metrics.processes={};
    for(const name of new Set(rows.map(r=>r.phase))){
      const samples=rows.filter(r=>r.phase===name&&Number(r.processes)>0);
      // Skip the first measurement of each phase, which straddles a transition.
      const steady=samples.slice(1);
      const cpu=steady.filter(r=>r.cpu_percent_total!==''&&Number(r.matched_cpu_processes)>0).map(r=>Number(r.cpu_percent_total));
      const rawCpu=steady.filter(r=>r.cim_cpu_percent_total!==''&&Number(r.matched_cim_processes)>0).map(r=>Number(r.cim_cpu_percent_total));
      const mean=a=>a.length?Number((a.reduce((s,n)=>s+n,0)/a.length).toFixed(3)):null;
      const working=steady.map(r=>Number(r.working_set_mib)),privateMem=steady.map(r=>Number(r.private_commit_mib));
      report.metrics.processes[name]={samples:steady.length,cpuMedianPercent:quantile(cpu,.5),cpuP95Percent:quantile(cpu,.95),cpuMeanPercent:mean(cpu),cpuMaxPercent:quantile(cpu,1),cpuSamples:cpu.length,cimCpuMeanPercent:mean(rawCpu),cimCpuMedianPercent:quantile(rawCpu,.5),cimCpuP95Percent:quantile(rawCpu,.95),cimCpuSamples:rawCpu.length,workingSetMedianMiB:quantile(working,.5),workingSetMaxMiB:quantile(working,1),privateCommitMedianMiB:quantile(privateMem,.5),privateCommitMaxMiB:quantile(privateMem,1),privateCommitFirstMiB:privateMem.at(0)??null,privateCommitLastMiB:privateMem.at(-1)??null,processCountMax:quantile(steady.map(r=>Number(r.processes)),1)};
      console.log('PROCESS_PHASE '+name+' '+JSON.stringify(report.metrics.processes[name]));
    }
    check('echantillons RAM valides',Object.values(report.metrics.processes).some(p=>p.samples>=5&&p.workingSetMedianMiB>0));
    // A trace containing only zero CPU deltas during actual scrolling and
    // audio decoding is not evidence of zero consumption.
    const active=rows.filter(r=>r.phase.startsWith('audio_')||r.phase==='scroll_audio'||r.phase==='switches');
    const netValid=active.some(r=>Number(r.matched_cpu_processes)>0&&Number(r.cpu_percent_total)>0);
    const cimValid=active.some(r=>Number(r.matched_cim_processes)>0&&Number(r.cim_cpu_percent_total)>0);
    report.metrics.cpuValidation={netValid,cimValid,netMatchedSamples:active.filter(r=>Number(r.matched_cpu_processes)>0).length,cimMatchedSamples:active.filter(r=>Number(r.matched_cim_processes)>0).length};
    check('compteurs CPU mesurables sous charge',netValid||cimValid);
    if(!netValid)report.limitations.push('GetProcess TotalProcessorTime non valide sous charge; ne pas interpreter les zeros');
    if(!cimValid)report.limitations.push('Compteur CIM CPU indisponible ou sans variation; ne pas interpreter les zeros');
  }else report.errors.push('No process samples');
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2));
  console.log('BENCHMARK_REPORT '+JSON.stringify(report));
}
if(report.errors.length||Object.values(report.checks).some(v=>!v))process.exitCode=1;
