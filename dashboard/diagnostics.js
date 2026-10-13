(function(){
  'use strict';
  const events=[],samples=[];
  const clean=text=>String(text||'').replace(/(?:Bearer\s+)?(?:sk-|sb_secret_|eyJ)[A-Za-z0-9_.-]+/gi,'[redacted]').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[email]').replace(/(?:https?:\/\/|file:\/\/)[^\s)]+/g,'[url]').replace(/\b\d{7,}\b/g,'[number]').slice(0,240);
  function record(kind,error){events.push({kind,time:new Date().toISOString(),type:clean(error?.name||'Error')});if(events.length>50)events.shift();}
  function sample(name,ms){samples.push({name,ms:Math.round(ms*100)/100,time:new Date().toISOString()});if(samples.length>100)samples.shift();}
  function measure(name,action){const start=performance.now();try{return action();}finally{sample(name,performance.now()-start);}}
  window.addEventListener('error',e=>record('runtime',e.error||e.message));window.addEventListener('unhandledrejection',e=>record('async',e.reason));
  let observer;try{observer=new PerformanceObserver(list=>{for(const entry of list.getEntries())sample('longtask',entry.duration);});observer.observe({type:'longtask',buffered:true});}catch(_){}
  window.DashboardDiagnostics={record,measure,sample,report:()=>({version:document.querySelector('.apple-version-badge')?.textContent?.trim(),errors:events.slice(),performance:samples.slice(),storage:window.DashboardDataRuntime?.status?.backend||'external',policy:'No business rows, inputs, account IDs, tokens or replay'}),dispose:()=>observer?.disconnect()};
})();
