#!/usr/bin/env node
const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

function assert(condition,message){if(!condition)throw new Error(message);}

(async()=>{
  const root=path.resolve(__dirname,'..');
  const url=process.env.DASHBOARD_URL||pathToFileURL(path.join(root,'index.html')).href;
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1282,height:1046}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{localStorage.clear();sessionStorage.clear();});
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#kpis .kpi');

  const initial=await page.evaluate(()=>({
    statuses:['region','pdf','notion-library'].map(name=>[name,DashboardResources.status(name).status]),
    globals:{region:!!window.regionDashboardTest,world:!!window.WORLD_GEO,pdf:!!window.pdfjsLib,worker:!!window.pdfjsWorker},
    scripts:[...document.scripts].map(node=>node.src).filter(Boolean)
  }));
  assert(initial.statuses.every(([,status])=>status==='idle'),'扩展资源在首屏已进入加载状态');
  assert(Object.values(initial.globals).every(value=>!value),'地图或PDF资源仍在首屏同步执行');
  assert(!initial.scripts.some(src=>/region-dashboard|world-geo|pdf\.global|pdf\.worker|notion-event-library-bootstrap/.test(src)),'首屏仍包含重资源脚本');

  await page.evaluate(()=>{
    const appendChild=Node.prototype.appendChild;
    let failedOnce=false;
    Node.prototype.appendChild=function(node){
      if(!failedOnce&&node?.dataset?.dashboardResource==='./notion-event-library-bootstrap.js'){
        failedOnce=true;
        queueMicrotask(()=>node.dispatchEvent(new Event('error')));
        return node;
      }
      return appendChild.call(this,node);
    };
  });
  const firstFailure=await page.evaluate(()=>DashboardResources.loadNotionLibrary().then(()=>'',error=>error.message));
  assert(/\u52a0\u8f7d\u5931\u8d25/.test(firstFailure),'首次资源失败没有向上返回错误');
  assert(await page.evaluate(()=>DashboardResources.status('notion-library').status)==='error','资源失败状态未记录');
  assert(await page.locator('script[data-dashboard-resource="./notion-event-library-bootstrap.js"]').count()===0,'失败的资源节点没有移除');

  await page.click('#tabbar [data-view="eventlib"]');
  await page.waitForFunction(()=>DashboardResources.status('notion-library').status==='ready');
  await page.waitForFunction(()=>state.data.meta?.external_imports?.['notion-img-market-events-20260713-v1']);
  const notionCount=await page.evaluate(()=>state.data.event_library.length);
  assert(notionCount>100,'活动库按需历史数据没有导入');

  await page.click('#tabbar [data-view="region"]');
  await page.waitForFunction(()=>DashboardResources.status('region').status==='ready'&&window.regionDashboardTest&&window.WORLD_GEO?.features?.length>100);
  await page.evaluate(()=>DashboardResources.loadPdf());
  const final=await page.evaluate(()=>({
    statuses:['region','pdf','notion-library'].map(name=>[name,DashboardResources.status(name).status]),
    globals:{region:!!window.regionDashboardTest,world:window.WORLD_GEO?.features?.length||0,pdf:!!window.pdfjsLib?.getDocument,worker:!!window.pdfjsWorker},
    scripts:[...document.scripts].map(node=>node.src).filter(src=>/region-dashboard|world-geo|pdf\.global|pdf\.worker|notion-event-library-bootstrap/.test(src))
  }));
  assert(final.statuses.every(([,status])=>status==='ready'),'扩展资源没有完成按需加载');
  assert(final.globals.region&&final.globals.world>100&&final.globals.pdf&&final.globals.worker,'扩展资源加载后未正确初始化');
  assert(final.scripts.length===5,'按需脚本数量异常');

  const cloudRetryPage=await browser.newPage();
  await cloudRetryPage.setContent('<!doctype html><html><head></head><body></body></html>');
  await cloudRetryPage.addScriptTag({path:path.resolve(root,'..','market-cloud','resource-loader.js')});
  const cloudRetry=await cloudRetryPage.evaluate(async()=>{
    const appendChild=Node.prototype.appendChild;let attempts=0;
    Node.prototype.appendChild=function(node){
      if(node?.dataset?.dashboardResource==='./notion-event-library-bootstrap.js'){
        attempts++;
        queueMicrotask(()=>node.dispatchEvent(new Event(attempts===1?'error':'load')));
        return node;
      }
      return appendChild.call(this,node);
    };
    const first=await DashboardResources.loadNotionLibrary().then(()=>'',error=>error.message);
    const firstStatus=DashboardResources.status('notion-library').status;
    await DashboardResources.loadNotionLibrary();
    return {attempts,first,firstStatus,finalStatus:DashboardResources.status('notion-library').status};
  });
  assert(cloudRetry.attempts===2&&/\u52a0\u8f7d\u5931\u8d25/.test(cloudRetry.first)&&cloudRetry.firstStatus==='error'&&cloudRetry.finalStatus==='ready','云端资源加载器没有在首次失败后完成真正重试');
  await cloudRetryPage.close();
  assert(!errors.length,`浏览器错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,initial,notionCount,final,cloudRetry,errors},null,2));
  await browser.close();
})().catch(error=>{console.error(error);process.exit(1);});
