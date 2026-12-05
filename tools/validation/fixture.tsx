import { render } from 'solid-js/web';
import { TitleBar } from '../../src/plugins/in-app-menu/renderer/TitleBar';
import { setupToastDismiss } from '../../src/providers/toast-dismiss';
import { polishHistoryShelf } from '../../src/providers/history-polish';
import '../../src/music-player.css';
import '../../src/plugins/in-app-menu/titlebar.css';
import '../../src/plugins/transparent-player/style.css';
const item = (label: string, path: string, type = 'checkbox') => ({
  label, ytmdPath: path, id: path, type, enabled: true, visible: true, checked: false, toolTip: 'Description '+label,
});
const entries = Array.from({length:31}, (_, i) => item('Plugin '+(i+1), '0/'+i));
const nested = {...item('Réglages plugin','0/31','submenu'), submenu:{items:[item('Option test','0/31/0')]}};
const snapshot = { items:[{...item('Plugins','0','submenu'),submenu:{items:[...entries,nested]}},{...item('Paramètres','1','submenu'),submenu:{items:[item('Qualité','1/0')]}}]};
const listeners = new Map<string, Function[]>();
const invoke = async (name:string, path?:string) => {
  if(name==='get-menu') return structuredClone(snapshot);
  if(name==='window-is-maximized') return false;
  if(name==='peard:menu-event'){
    const target=[...entries,...nested.submenu.items,...snapshot.items[1].submenu.items].find(it=>it.ytmdPath===path);
    if(!target) return false;
    target.checked=!target.checked;
    for(const fn of listeners.get('refresh-in-app-menu') ?? []) fn();
    return true;
  }
};
const ipc = {invoke,send(){},on(name:string,fn:Function){listeners.set(name,[...(listeners.get(name)??[]),fn]);},removeAllListeners(name:string){listeners.delete(name);}};
(window as any).ipcRenderer=ipc;
render(()=><TitleBar ipc={ipc as any} initialCollapsed={false}/>,document.getElementById('mount')!);
setupToastDismiss();
let closed=0, actions=0;
const toast=document.createElement('tp-yt-paper-toast') as HTMLElement & {opened:boolean;close:()=>void};
toast.hidden=true; toast.opened=false;
const label=document.createElement('span'), action=document.createElement('button');
action.textContent='Afficher'; action.addEventListener('click',()=>actions++);
toast.append(label,action);
toast.close=()=>{closed++;toast.opened=false;toast.hidden=true;toast.removeAttribute('opened');};
document.body.append(toast);
const showToast=(text:string)=>{label.textContent=text;toast.opened=true;toast.hidden=false;toast.setAttribute('opened','');toast.dispatchEvent(new Event('iron-overlay-opened',{bubbles:true}));};
const shelf=document.createElement('ytmusic-shelf-renderer');
shelf.innerHTML='<div id="header"><h2 id="title"><span>Il y a 2 jours</span></h2></div>';
for(let i=0;i<1000;i++){const row=document.createElement('ytmusic-responsive-list-item-renderer');row.textContent='Titre '+i;shelf.append(row);}
document.querySelector('#content')!.append(shelf);
polishHistoryShelf(shelf,new Date(2026,11,5,12));
document.documentElement.setAttribute('data-ytmd-history-page','');
Object.assign(window,{validation:{showToast,toastState:()=>({closed,actions,opened:toast.opened}),entries}});
