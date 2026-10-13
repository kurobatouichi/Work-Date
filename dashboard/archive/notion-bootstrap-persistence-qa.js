#!/usr/bin/env node
const assert=require('assert');
const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const root=path.resolve(__dirname,'..');

(async()=>{
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1117,height:837}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error'&&!message.text().includes('Notion活动导入失败'))errors.push(message.text());});
  await page.addInitScript(()=>{localStorage.clear();sessionStorage.clear();window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  await page.goto(pathToFileURL(path.join(root,'index.html')).href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>typeof window.persist==='function'&&typeof window.mergeEventLibrary==='function');
  const before=await page.evaluate(()=>{
    window.__NOTION_ORIGINAL_PERSIST=window.persist;
    window.persist=()=>new Promise((_resolve,reject)=>{window.__NOTION_REJECT=reject;});
    window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=false;
    return {count:state.data.event_library.length,snapshot:JSON.stringify(state.data)};
  });
  await page.addScriptTag({path:path.join(root,'notion-event-library-bootstrap.js')});
  await page.waitForFunction(()=>window.DashboardNotionBootstrap?.status==='saving');
  const pending=await page.evaluate(()=>({
    status:DashboardNotionBootstrap.status,
    marker:!!state.data.meta?.external_imports?.['notion-img-market-events-20260713-v1'],
    success:/Notion活动已整理录入/.test(document.getElementById('toast')?.textContent||'')
  }));
  assert(pending.status==='saving'&&pending.marker&&!pending.success,'Notion导入保存等待状态异常 '+JSON.stringify(pending));
  await page.evaluate(()=>window.__NOTION_REJECT(new Error('QA模拟Notion保存失败')));
  await page.waitForFunction(()=>window.DashboardNotionBootstrap?.status==='error');
  const rollback=await page.evaluate(snapshot=>({
    same:JSON.stringify(state.data)===snapshot,
    marker:!!state.data.meta?.external_imports?.['notion-img-market-events-20260713-v1'],
    status:DashboardNotionBootstrap.status,
    error:DashboardNotionBootstrap.error,
    toast:document.getElementById('toast')?.textContent||''
  }),before.snapshot);
  assert(rollback.same&&!rollback.marker&&rollback.status==='error'&&rollback.error.includes('QA模拟Notion保存失败')&&rollback.toast.includes('已撤销本次更改'),'Notion导入失败没有完整回滚 '+JSON.stringify(rollback));
  await page.evaluate(()=>{window.persist=window.__NOTION_ORIGINAL_PERSIST;DashboardNotionBootstrap.retry();});
  await page.waitForFunction(()=>window.DashboardNotionBootstrap?.status==='complete');
  const committed=await page.evaluate(count=>({
    count:state.data.event_library.length,
    added:state.data.event_library.length-count,
    marker:state.data.meta?.external_imports?.['notion-img-market-events-20260713-v1']||null,
    status:DashboardNotionBootstrap.status,
    toast:document.getElementById('toast')?.textContent||''
  }),before.count);
  assert(committed.added>0&&committed.marker&&committed.status==='complete'&&committed.toast.includes('Notion活动已整理录入'),'Notion导入重试后没有真正完成 '+JSON.stringify(committed));
  assert(!errors.length,'页面错误：'+errors.join(' | '));
  console.log(JSON.stringify({ok:true,pending,rollback,committed:{added:committed.added,status:committed.status,marker:!!committed.marker},errors},null,2));
  await browser.close();
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
