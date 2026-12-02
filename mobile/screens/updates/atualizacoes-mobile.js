window.initMobileUpdatesHeader=function(){
 if(APP_PROFILE!=='mobile')return;
 const screen=document.getElementById('settingsUpdates');
 const scrollArea=document.getElementById('settingsUpdatesScroll');
 const header=screen?.querySelector('.update-ios-header');
 const largeTitle=document.getElementById('settingsUpdatesLargeTitle');
 const compactTitle=document.getElementById('settingsUpdatesCompactTitle');
 if(!screen||!scrollArea||!header||!largeTitle||!compactTitle||scrollArea.dataset.headerSyncReady==='true')return;
 const sync=()=>{
  const scrollTop=scrollArea.scrollTop;
  const progress=Math.max(0,Math.min(1,(scrollTop-72)/28));
  header.classList.toggle('is-scrolled',scrollTop>8);
  compactTitle.classList.toggle('is-visible',progress>0.01);
  compactTitle.style.opacity=String(progress);
  compactTitle.style.transform='translate(-50%,'+((1-progress)*6)+'px)';
  largeTitle.style.opacity=String(1-progress);
  largeTitle.style.transform='translateY('+(-5*progress)+'px)';
 };
 scrollArea.dataset.headerSyncReady='true';
 scrollArea.addEventListener('scroll',sync,{passive:true});
 window.addEventListener('resize',sync);
 sync();
}
