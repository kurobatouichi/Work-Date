(function(){
  'use strict';

  const tasks=new Map();
  const states=Object.create(null);
  const RESOURCE_TIMEOUT_MS=15000;

  function mark(name,status,error=''){
    states[name]={status,error:String(error?.message||error||''),updatedAt:new Date().toISOString()};
    document.dispatchEvent(new CustomEvent('dashboard:resource-state',{detail:{name,...states[name]}}));
  }
  function waitForResource(node,label){
    return new Promise((resolve,reject)=>{
      let settled=false;
      const cleanup=()=>{clearTimeout(timer);node.removeEventListener('load',onload);node.removeEventListener('error',onerror);};
      const finish=(callback,value)=>{if(settled)return;settled=true;cleanup();callback(value);};
      const onload=()=>{node.dataset.loaded='true';delete node.dataset.failed;finish(resolve);};
      const fail=message=>{node.dataset.failed='true';node.remove();finish(reject,new Error(message));};
      const onerror=()=>fail(`${label}加载失败`);
      const timer=setTimeout(()=>fail(`${label}加载超时`),RESOURCE_TIMEOUT_MS);
      node.addEventListener('load',onload,{once:true});
      node.addEventListener('error',onerror,{once:true});
    });
  }
  function loadScript(src,test){
    if(test?.())return Promise.resolve();
    let node=[...document.scripts].find(item=>item.dataset.dashboardResource===src);
    if(node?.dataset.loaded==='true')return Promise.resolve();
    if(node?.dataset.failed==='true'){node.remove();node=null;}
    if(!node){node=document.createElement('script');node.src=src;node.async=true;node.dataset.dashboardResource=src;}
    const task=waitForResource(node,`资源：${src}`);
    if(!node.isConnected)document.body.appendChild(node);
    return task;
  }
  function loadStyle(href){
    const suffix=href.replace(/^\.\//,'');
    if([...document.styleSheets].some(sheet=>String(sheet.href||'').endsWith(suffix)))return Promise.resolve();
    let node=document.querySelector(`link[data-dashboard-resource="${href}"]`);
    if(node?.dataset.loaded==='true')return Promise.resolve();
    if(node?.dataset.failed==='true'){node.remove();node=null;}
    if(!node){node=document.createElement('link');node.rel='stylesheet';node.href=href;node.dataset.dashboardResource=href;}
    const task=waitForResource(node,`样式：${href}`);
    if(!node.isConnected)document.head.appendChild(node);
    return task;
  }
  function once(name,loader){
    if(tasks.has(name))return tasks.get(name);
    mark(name,'loading');
    const task=Promise.resolve().then(loader).then(value=>{mark(name,'ready');return value;}).catch(error=>{tasks.delete(name);mark(name,'error',error);throw error;});
    tasks.set(name,task);return task;
  }
  function loadPdf(){
    return once('pdf',async()=>{
      if(window.pdfjsLib?.getDocument&&window.pdfjsWorker)return window.pdfjsLib;
      await loadScript('./vendor/pdf.worker.global.min.js',()=>!!window.pdfjsWorker);
      await loadScript('./vendor/pdf.global.min.js',()=>!!window.pdfjsLib?.getDocument);
      if(!window.pdfjsLib?.getDocument||!window.pdfjsWorker)throw new Error('PDF解析组件未正确初始化');
      return window.pdfjsLib;
    });
  }
  function loadRegion(){
    return once('region',async()=>{
      await loadStyle('./vendor/leaflet.css');
      await loadScript('./vendor/leaflet.js',()=>!!window.L?.map);
      await loadScript('./vendor/world-geo.js',()=>!!window.WORLD_GEO?.features?.length);
      await loadScript('./region-dashboard.js',()=>!!window.regionDashboardTest);
      if(!window.regionDashboardTest)throw new Error('区域看板未正确初始化');
      return window.regionDashboardTest;
    });
  }
  function loadNotionLibrary(){
    if(window.DASHBOARD_SKIP_NOTION_BOOTSTRAP){mark('notion-library','skipped');return Promise.resolve({skipped:true});}
    return once('notion-library',()=>loadScript('./notion-event-library-bootstrap.js'));
  }
  function status(name){return name?states[name]||{status:'idle'}:{...states};}

  window.DashboardResources={loadPdf,loadRegion,loadNotionLibrary,status};
})();
