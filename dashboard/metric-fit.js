(function(){
  'use strict';
  const selector='.kpi .val,.eventlib-kpi b,.dr-kpi b,.pm-kpi b,.pr-kpi b,.pr-metric b,.exposure-ops-kpi b,.ad-monitor-kpi-value,.geo-kpi b,.operating-result>button,.operating-result>b';
  const observed=new Set(),canvas=document.createElement('canvas'),context=canvas.getContext('2d');
  let frame=0;
  function fit(element){
    if(!element.isConnected||!element.getClientRects().length)return;
    const style=getComputedStyle(element),card=element.closest('.kpi,.eventlib-kpi,.dr-kpi,.pm-kpi,.pr-kpi,.pr-metric,.exposure-ops-kpi,.ad-monitor-kpi,.geo-kpi,.operating-result');
    if(!card)return;
    const box=getComputedStyle(card),parent=getComputedStyle(element.parentElement);
    const parentWidth=element.parentElement.clientWidth-parseFloat(parent.paddingLeft)-parseFloat(parent.paddingRight);
    const available=Math.max(0,Math.min(card.clientWidth-parseFloat(box.paddingLeft)-parseFloat(box.paddingRight),parentWidth));
    if(!available)return;
    const target=element.querySelector(':scope>span')||element,text=target.textContent.trim();
    const base=Number(style.getPropertyValue('--metric-base-size'))||28,min=Number(style.getPropertyValue('--metric-min-size'))||20;
    context.font=`${style.fontWeight} ${base}px ${style.fontFamily}`;
    const icons=[...element.querySelectorAll(':scope>svg')].reduce((sum,icon)=>sum+icon.getBoundingClientRect().width+4,0);
    const measured=context.measureText(text).width;
    const size=Math.max(min,Math.min(base,Math.floor(base*(available-icons-4)/Math.max(1,measured))));
    const value=`${size}px`;
    if(element.style.getPropertyValue('--metric-fit-size')!==value)element.style.setProperty('--metric-fit-size',value);
    element.classList.toggle('metric-wrap',measured*min/base>available-icons-4);
  }
  const resize=new ResizeObserver(()=>schedule());
  function refresh(){
    frame=0;
    for(const element of observed)if(!element.isConnected){resize.unobserve(element);observed.delete(element);}
    document.querySelectorAll(selector).forEach(element=>{
      if(!observed.has(element)){observed.add(element);resize.observe(element);}
      fit(element);
    });
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(refresh);}
  new MutationObserver(records=>{if(records.some(record=>record.type==='characterData'||record.addedNodes.length||record.removedNodes.length))schedule();}).observe(document.body,{childList:true,subtree:true,characterData:true});
  document.addEventListener('dashboard:view-change',schedule);
  document.fonts?.ready.then(schedule);
  window.DashboardMetricFit={refresh:schedule};
  schedule();
})();
