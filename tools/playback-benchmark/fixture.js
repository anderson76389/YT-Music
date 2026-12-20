// The real packaged renderer runs in this page. Only the native service's
// player/DOM contract is simulated; actual decoding and WebAudio are Chromium.
(() => {
  const video=document.querySelector('video');
  const api=document.querySelector('#movie_player');
  const bar=document.querySelector('ytmusic-player-bar');
  const listeners=new Map();
  const nativeAdd=api.addEventListener.bind(api);
  const nativeRemove=api.removeEventListener.bind(api);
  const special=new Set(['videodatachange','onStateChange']);
  api.addEventListener=(name,fn,...args)=>{
    if(!special.has(name)) return nativeAdd(name,fn,...args);
    if(!listeners.has(name))listeners.set(name,new Set());
    listeners.get(name).add(fn);
  };
  api.removeEventListener=(name,fn,...args)=>{
    if(!special.has(name))return nativeRemove(name,fn,...args);
    listeners.get(name)?.delete(fn);
  };
  const emit=(name,...args)=>{for(const fn of [...(listeners.get(name)??[])])fn(...args)};
  const original=AudioContext.prototype.createMediaElementSource;
  let analyser=null, context=null, sourceCount=0, audioRms=0;
  let timeData=null;
  AudioContext.prototype.createMediaElementSource=function(media){
    const source=original.call(this,media);
    if(media===video){
      sourceCount++;context=this;analyser=this.createAnalyser();
      analyser.fftSize=1024;timeData=new Float32Array(analyser.fftSize);
      // The diagnostic branch has no output. It does not replace the real
      // source -> destination connection or change the volume.
      source.connect(analyser);
    }
    return source;
  };
  let track=0, serial=0, readySerial=0, lastPlaying=0, pendingTransition=0;
  const stats={playingEvents:0,waitingEvents:0,stalledEvents:0,errors:[],transitions:[],unexpectedStops:0,clockStalls:0,signalSamples:0,silentSamples:0,activeSamples:0};
  const getDetails=()=>({videoId:'benchmark'+serial,title:'Piste '+serial,author:'Signal local',lengthSeconds:String(video.duration||720),viewCount:'0',musicVideoType:'MUSIC_VIDEO_TYPE_ATV'});
  const data=()=>({videoId:'benchmark'+serial,title:'Piste '+serial,author:'Signal local'});
  const state=()=>video.ended?0:video.paused?2:video.readyState<3?3:1;
  Object.assign(api,{
    loadModule:()=>{},unloadModule:()=>{},setOption:()=>{},
    getOption:(_module, key)=>key==='tracklist' ? [{languageCode:'fr',displayName:'Français'}] : null,
    getPlayerResponse:()=>({videoDetails:getDetails()}),
    getVideoData:()=>({title:'Piste '+serial,author:'Signal local',video_id:'benchmark'+serial,list:''}),
    getWatchNextResponse:()=>({}),
    getCurrentTime:()=>video.currentTime,
    getDuration:()=>video.duration,
    getPlayerState:state,
    getVolume:()=>Math.round(video.volume*100),
    isMuted:()=>video.muted,
    setVolume:n=>{video.volume=Math.max(0,Math.min(1,n/100));document.querySelector('#volume').value=String(n)},
    playVideo:()=>{void video.play().catch(e=>stats.errors.push('play: '+String(e)))},
    pauseVideo:()=>video.pause(),
    seekTo:n=>{video.currentTime=n},
    seekBy:n=>{video.currentTime+=n},
    getAvailableQualityLevels:()=>[],
    setPlaybackQualityRange:()=>{},
    setPlaybackQuality:()=>{}
  });
  bar.updateVolume=n=>api.setVolume(n);
  document.querySelector('#volume').addEventListener('input',e=>api.setVolume(Number(e.target.value)));
  document.querySelector('#play').addEventListener('click',()=>video.paused?api.playVideo():api.pauseVideo());
  document.querySelector('ytmusic-app').navigate=()=>{};
  const startTrack=(direction=1)=>{
    const wasPlaying=!video.paused||serial===0;
    track=(track+direction+2)%2; serial++;
    pendingTransition=performance.now();
    document.querySelector('#track-title').textContent='Piste '+serial;
    video.src='/audio-'+track+'?serial='+serial;
    video.load();
    emit('videodatachange','dataloaded',data());
    if(wasPlaying)api.playVideo();
    return serial;
  };
  document.querySelector('#next-button').addEventListener('click',()=>startTrack(1));
  document.querySelector('#previous-button').addEventListener('click',()=>startTrack(-1));
  api.nextVideo=()=>startTrack(1);
  api.previousVideo=()=>startTrack(-1);
  video.addEventListener('loadedmetadata',()=>emit('videodatachange','dataupdated',data()));
  video.addEventListener('playing',()=>{
    stats.playingEvents++;lastPlaying=performance.now();readySerial=serial;
    if(pendingTransition){
      stats.transitions.push({serial,latencyMs:lastPlaying-pendingTransition});
      pendingTransition=0;
    }
    emit('onStateChange',state());
  });
  video.addEventListener('pause',()=>emit('onStateChange',state()));
  video.addEventListener('waiting',()=>{stats.waitingEvents++;emit('onStateChange',state())});
  video.addEventListener('stalled',()=>stats.stalledEvents++);
  video.addEventListener('error',()=>stats.errors.push('media: '+(video.error?.message||video.error?.code)));
  video.addEventListener('ended',()=>{stats.unexpectedStops++;emit('onStateChange',state())});
  const shelf=document.querySelector('#shelf');
  const cover=document.createElement('canvas');
  cover.width=cover.height=64;
  let trackNumber=0;
  const appendDay=day=>{
    const group=day===0?shelf:shelf.cloneNode(false);
    if(day!==0){
      group.removeAttribute('id');
      const heading=document.createElement('h2');
      heading.textContent='Il y a '+(day+2)+' jours';
      group.append(heading);
    }
    const list=document.createElement('div');
    list.id='contents';
    const ctx=cover.getContext('2d');
    ctx.fillStyle='hsl('+day*31+' 55% 40%)';
    ctx.fillRect(0,0,64,64);
    const src=cover.toDataURL();
    for(let i=0;i<25;i++){
      const row=document.createElement('ytmusic-responsive-list-item-renderer');
      const art=new Image(44,44);art.className='art';art.src=src;
      const title=document.createElement('span');title.textContent='Piste de bibliothèque '+(++trackNumber);
      row.append(art,title);list.append(row);
    }
    group.append(list);
    if(day!==0)shelf.parentElement.append(group);
  };
  for(let day=0;day<40;day++)appendDay(day);
  let monitoring=false,lastSample=null,expectedPlaying=false;
  setInterval(()=>{
    if(!monitoring)return;
    const now=performance.now(), pos=video.currentTime;
    if(expectedPlaying && readySerial===serial && now-lastPlaying>1000){
      stats.activeSamples++;
      if(video.paused||video.ended)stats.unexpectedStops++;
      if(lastSample&&lastSample.serial===serial&&now-lastSample.now>150&&
        now-lastSample.now<2500&&!video.paused&&pos-lastSample.pos<0.025)stats.clockStalls++;
      if(analyser&&context?.state==='running'&&!video.paused){
        analyser.getFloatTimeDomainData(timeData);
        let sum=0;for(const x of timeData)sum+=x*x;
        audioRms=Math.sqrt(sum/timeData.length);
        stats.signalSamples++;if(audioRms<0.0001)stats.silentSamples++;
      }
    }
    lastSample={now,pos,serial};
  },250);
  const snapshot=()=>({serial,readySerial,position:video.currentTime,paused:video.paused,readyState:video.readyState,volume:api.getVolume(),audioContext:context?.state??'absent',sourceCount,audioRms,decodedAudioBytes:video.webkitAudioDecodedByteCount??null,...structuredClone(stats)});
  const scroll=async(ms)=>{
    const panel=document.querySelector('#main-panel'),frames=[];
    const groups=()=>panel.querySelectorAll('[data-ytmd-history-height]').length;
    const initialGroups=groups();
    let nextBatch=1,blur='';
    const begin=performance.now();let last=begin,first=panel.scrollTop,advanced=0;
    await new Promise(resolve=>{
      function tick(t){
        const dt=t-last;if(dt>0)frames.push(dt);last=t;
        if(nextBatch<=2 && t-begin>nextBatch*ms/3){
          appendDay(trackNumber/25);
          nextBatch++;
          blur=getComputedStyle(document.getElementById('nav-bar-background')).backdropFilter;
        }
        if(panel.scrollTop>=panel.scrollHeight-panel.clientHeight-80)panel.scrollTop=0;
        const before=panel.scrollTop;panel.scrollTop+=24;advanced+=Math.abs(panel.scrollTop-before);
        if(t-begin<ms)requestAnimationFrame(tick);else resolve();
      }
      requestAnimationFrame(tick);
    });
    const sorted=frames.toSorted((a,b)=>a-b);
    return {initialGroups,finalGroups:groups(),blur,durationMs:last-begin,frames:frames.length,fps:frames.length*1000/(last-begin),p50Ms:sorted[Math.floor(sorted.length*.5)],p95Ms:sorted[Math.floor(sorted.length*.95)],over33ms:frames.filter(x=>x>33.4).length,scrollPixels:advanced,firstScrollTop:first,finalScrollTop:panel.scrollTop};
  };
  Object.assign(window,{bench:{
    begin:()=>startTrack(1), snapshot, scroll,
    expectPlaying:value=>{expectedPlaying=Boolean(value);monitoring=true;lastSample=null},
    resumeAudioContext:()=>context?.resume(),
    clearMonitoring:()=>{monitoring=false},
    playerReady:()=>sourceCount===1&&!!document.querySelector('nav[data-ytmd-main-panel]'),
    phaseStats:()=>snapshot()
  }});
})();
