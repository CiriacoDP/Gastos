/* Interface exclusiva do perfil mobile.
   O fluxo principal de troca de telas permanece compartilhado no app.js. */
function syncMobileHeaderHeading(){
 if(window.__overviewProfile!=='mobile')return;
 const activeView=document.querySelector('.view.active');
 if(activeView?.id==='settingsUpdates')window.initMobileUpdatesHeader?.();
}
let mobileViewTransitionBusy=false;
function isMobileViewTransitionBusy(){return mobileViewTransitionBusy;}
function runMobileViewTransition({current,name,goingBack,previousScrollY,nextNavigationIndex,onNavigationPreselected,applyView}){
 const outgoing=document.getElementById(current),incoming=document.getElementById(name);
 if(!outgoing||!incoming||!outgoing.parentElement)return false;
 const parent=outgoing.parentElement,previousParentPosition=parent.style.position,outgoingOffset=outgoing.offsetTop;
 const previousIncomingStyle={position:incoming.style.position,top:incoming.style.top,left:incoming.style.left,width:incoming.style.width,zIndex:incoming.style.zIndex,display:incoming.style.display};
 const duration=350;
 parent.style.position='relative';
 incoming.style.animation='none';incoming.style.position='absolute';incoming.style.top=outgoingOffset+'px';incoming.style.left='0';incoming.style.width='100%';incoming.style.zIndex='2';incoming.style.display='block';
 outgoing.style.position='relative';outgoing.style.zIndex='1';
 const playSlide=(element,from,to)=>new Promise(resolve=>{
  const animation=element.animate([{transform:from},{transform:to}],{duration,easing:'cubic-bezier(.42,0,.58,1)',fill:'forwards'});
  animation.addEventListener('finish',()=>{animation.cancel();resolve();},{once:true});
  animation.addEventListener('cancel',resolve,{once:true});
 });
 mobileViewTransitionBusy=true;
 if(nextNavigationIndex>=0){window.selectMobileNav(nextNavigationIndex,false);onNavigationPreselected?.();}
 Promise.all([playSlide(outgoing,'translateX(0)',goingBack?'translateX(100%)':'translateX(-100%)'),playSlide(incoming,goingBack?'translateX(-100%)':'translateX(100%)','translateX(0)')]).then(applyView).finally(()=>{
  incoming.style.position=previousIncomingStyle.position;incoming.style.top=previousIncomingStyle.top;incoming.style.left=previousIncomingStyle.left;incoming.style.width=previousIncomingStyle.width;incoming.style.zIndex=previousIncomingStyle.zIndex;incoming.style.display=previousIncomingStyle.display;
  outgoing.style.position='';outgoing.style.zIndex='';parent.style.position=previousParentPosition;mobileViewTransitionBusy=false;
  if(name.startsWith('settings'))requestAnimationFrame(()=>{
   const root=document.documentElement,previousBehavior=root.style.scrollBehavior;
   root.style.scrollBehavior='auto';window.scrollTo(0,previousScrollY);
   requestAnimationFrame(()=>{root.style.scrollBehavior=previousBehavior;});
  });
 });
 return true;
}
window.syncMobileHeaderHeading=syncMobileHeaderHeading;
window.isMobileViewTransitionBusy=isMobileViewTransitionBusy;
window.runMobileViewTransition=runMobileViewTransition;
window.syncQuickAdd=syncQuickAdd;
window.toggleQuickAddMenu=toggleQuickAddMenu;
const quickAddButton=$('quickAddButton'),quickAddMenu=$('quickAddMenu'),quickAddScrim=$('quickAddScrim');
function toggleQuickAddMenu(open){
 if(!quickAddButton||!quickAddMenu||!quickAddScrim)return;
 open=open??!quickAddMenu.classList.contains('open');
 quickAddMenu.classList.toggle('open',open);quickAddScrim.classList.toggle('open',open);quickAddMenu.inert=!open;quickAddButton.setAttribute('aria-expanded',String(open));
}
function syncQuickAdd(){
 if(!quickAddButton)return;
 const show=document.querySelector('.view.active')?.id==='overview';
 quickAddButton.disabled=!show;if(!show)toggleQuickAddMenu(false);
}
if(quickAddButton)quickAddButton.addEventListener('click',()=>toggleQuickAddMenu());
if(quickAddScrim)quickAddScrim.addEventListener('click',()=>toggleQuickAddMenu(false));
if(quickAddMenu)quickAddMenu.addEventListener('click',event=>{
 const option=event.target.closest('.quick-add-option');if(!option)return;
 const action=option.dataset.action;toggleQuickAddMenu(false);
 if(action==='expense')openSheet(null,'Gasto');
 else if(action==='income')openSheet(null,'Entrada');
 else if(action==='search'){switchView('transactions');requestAnimationFrame(()=>{setTransactionSearchOpen(true);$('listSearch').focus();});}
 else if(action==='pdf')exportMonthPdf();
});
document.addEventListener('click',event=>{
 if(quickAddMenu&&!quickAddMenu.hidden&&!event.target.closest('#mobileNavigation'))toggleQuickAddMenu(false);
});
document.addEventListener('keydown',event=>{if(event.key==='Escape')toggleQuickAddMenu(false);});
syncQuickAdd();
