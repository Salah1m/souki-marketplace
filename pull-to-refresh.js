(function(){
"use strict";
if(window.__soukiPullRefreshInstalled)return;
window.__soukiPullRefreshInstalled=true;
const root=document.documentElement;
root.style.overscrollBehaviorY="contain";
const indicator=document.createElement("div");
indicator.id="soukiPullRefreshIndicator";
Object.assign(indicator.style,{position:"fixed",top:"calc(env(safe-area-inset-top,0px) - 42px)",left:"50%",width:"30px",height:"30px",boxSizing:"border-box",border:"3px solid #d5d9d6",borderTopColor:"#087443",borderRightColor:"#087443",borderRadius:"50%",zIndex:"99999",opacity:"0",transition:"top .16s ease,opacity .16s ease",pointerEvents:"none",background:"transparent",animation:"none"});
const css=document.createElement("style");css.textContent="@keyframes soukiRefreshSpin{to{transform:translateX(-50%) rotate(360deg)}}";document.head.appendChild(css);
function mount(){if(!indicator.isConnected&&document.body)document.body.appendChild(indicator)}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
let startY=0,startX=0,tracking=false,pulling=false,busy=false,ready=false;
const threshold=75;
function blocked(target){
 if(!target||!target.closest)return false;
 return !!target.closest("input,textarea,select,button,a,[contenteditable=true],form,audio,video,dialog,[role=dialog],.modal,.categories,.leaflet-container,.chat-composer,.message-input");
}
function topAllowed(target){
 let node=target;
 while(node&&node!==document.body&&node!==document.documentElement){
  const style=getComputedStyle(node);
  if((style.overflowY==="auto"||style.overflowY==="scroll")&&node.scrollHeight>node.clientHeight+4&&node.scrollTop>1)return false;
  node=node.parentElement;
 }
 return window.scrollY<=2||document.documentElement.scrollTop<=2;
}
function reset(){
 tracking=false;pulling=false;ready=false;
 indicator.style.top="calc(env(safe-area-inset-top,0px) - 42px)";
 indicator.style.opacity="0";indicator.style.animation="none";
}
document.addEventListener("touchstart",event=>{
 if(busy||event.touches.length!==1||blocked(event.target)||!topAllowed(event.target)){reset();return}
 startY=event.touches[0].clientY;startX=event.touches[0].clientX;
 tracking=true;pulling=false;ready=false;
},{passive:true});
document.addEventListener("touchmove",event=>{
 if(!tracking||busy||event.touches.length!==1)return;
 const dy=event.touches[0].clientY-startY,dx=event.touches[0].clientX-startX;
 if(dy<=0||Math.abs(dx)>Math.max(20,dy*.7)){if(!pulling)tracking=false;return}
 if(!topAllowed(event.target)){reset();return}
 if(dy>8){
  pulling=true;event.preventDefault();ready=dy>=threshold;mount();
  indicator.style.top="calc(env(safe-area-inset-top,0px) + "+Math.min(12+dy*.48,54)+"px)";
  indicator.style.opacity=String(Math.min(.35+dy/threshold*.65,1));
  indicator.style.animation="soukiRefreshSpin .8s linear infinite";
 }
},{passive:false});
document.addEventListener("touchend",async()=>{
 const run=tracking&&pulling&&ready&&!busy;reset();if(!run)return;
 const refresh=window.soukiRefreshPage;
 if(typeof refresh!=="function")return;
 busy=true;mount();indicator.style.top="calc(env(safe-area-inset-top,0px) + 12px)";indicator.style.opacity="1";indicator.style.animation="soukiRefreshSpin .8s linear infinite";
 try{await refresh()}catch(error){console.error("SOUKI pull refresh:",error)}
 finally{busy=false;reset()}
},{passive:true});
document.addEventListener("touchcancel",reset,{passive:true});
})();