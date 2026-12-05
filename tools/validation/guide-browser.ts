import { syncGuideViewport, type GuideViewportState } from '../../src/providers/guide-viewport';
import '../../src/plugins/in-app-menu/titlebar.css';
import '../../src/music-player.css';

const list = document.getElementById('scroll')!;
for (let i=0;i<100;i++) {
  const item=document.createElement('ytmusic-guide-entry-renderer');
  item.textContent='Playlist '+(i+1);
  list.append(item);
}
const state:GuideViewportState={fitted:new Set(),observed:new Set()};
Object.assign(window,{fitGuide:()=>syncGuideViewport(document,state)});
