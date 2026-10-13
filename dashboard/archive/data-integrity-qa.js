#!/usr/bin/env node
const assert=require('assert');
const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const pagePath=path.resolve(__dirname,'..','index.html');

(async()=>{
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1117,height:837}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error'&&!message.text().includes('QA模拟'))errors.push(message.text());});
  await page.addInitScript(()=>{localStorage.clear();sessionStorage.clear();window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  await page.goto(pathToFileURL(pagePath).href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>typeof normalizeData==='function'&&typeof persistStateChange==='function');

  const normalized=await page.evaluate(()=>{
    state.data={meta:{},channels:{tier1:[],tier2:[],tier4:[]},activities:{bad:true},customers:'bad',revenues:{},event_library:[{id:'QA-EVT',name:'云端附件',files:[{id:'QA-FILE',name:'云端资料.pdf',storage_path:'team/event/qa.pdf',storage_bucket:'event-sources'}]}]};
    normalizeData();
    return {activities:Array.isArray(state.data.activities),customers:Array.isArray(state.data.customers),revenues:Array.isArray(state.data.revenues),file:state.data.event_library[0]?.files?.[0]};
  });
  assert(normalized.activities&&normalized.customers&&normalized.revenues,'异常集合没有被隔离为安全空数组');
  assert(normalized.file?.storage_path==='team/event/qa.pdf','云端附件元数据在规范化时被丢弃');

  const rollback=await page.evaluate(async()=>{
    state.data=seedData();normalizeData();
    const before=clone(state.data),originalPersist=window.persist;
    state.data.revenues.push({customer:'QA-CUSTOMER',month:'2026-08',amount:123});
    window.persist=()=>Promise.reject(new Error('QA模拟云端保存失败'));
    const ok=await persistStateChange(before,'QA保存失败',{failurePrefix:'营业额保存失败'});
    const result={ok,hasRow:state.data.revenues.some(row=>row.customer==='QA-CUSTOMER'),toast:document.getElementById('toast')?.textContent||''};
    window.persist=originalPersist;
    return result;
  });
  assert(rollback.ok===false&&!rollback.hasRow&&rollback.toast.includes('QA模拟云端保存失败'),'保存失败没有回滚或没有展示明确原因');
  assert(!errors.length,`页面错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,normalized,rollback,errors},null,2));
  await browser.close();
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
