#!/usr/bin/env node
const assert=require('assert');
const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const pagePath=path.resolve(__dirname,'..','index.html');

(async()=>{
  const browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1117,height:837}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error'&&!message.text().includes('QA模拟'))errors.push(message.text());});
  await page.addInitScript(()=>{localStorage.clear();sessionStorage.clear();window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  await page.goto(pathToFileURL(pagePath).href,{waitUntil:'domcontentloaded'});
  await page.evaluate(()=>showView('design-requests'));
  await page.waitForFunction(()=>window.DashboardDesignRequests&&document.querySelector('.dr-request-card'));

  await page.click('#dr-add-request');
  await page.fill('[data-dr-intake-field="title"]','QA本地新增回滚');
  await page.fill('[data-dr-intake-field="department"]','市场部');
  await page.fill('[data-dr-intake-field="requester_name"]','QA');
  const beforeAdd=await page.evaluate(()=>(state.data.design_requests||[]).length);
  await page.evaluate(()=>{window.__QA_ORIGINAL_PERSIST=window.persist;window.persist=()=>new Promise((_,reject)=>{window.__QA_REJECT_DESIGN=()=>reject(new Error('QA模拟设计新增失败'));});});
  await page.click('#dr-intake-save');
  await page.waitForFunction(()=>typeof window.__QA_REJECT_DESIGN==='function');
  await page.evaluate(()=>window.__QA_REJECT_DESIGN());
  await page.waitForFunction(()=>document.getElementById('toast')?.textContent.includes('QA模拟设计新增失败'));
  const addFailure=await page.evaluate(()=>({count:(state.data.design_requests||[]).length,modal:!!document.querySelector('.dr-intake-modal'),title:document.querySelector('[data-dr-intake-field="title"]')?.value}));
  assert(addFailure.count===beforeAdd&&addFailure.modal&&addFailure.title==='QA本地新增回滚','本地设计需求新增失败后未回滚数据或保留表单');
  await page.click('[data-dr-intake-close]');

  const designId=await page.evaluate(()=>state.data.design_requests[0].id);
  await page.evaluate(id=>DashboardDesignRequests.open(id),designId);
  await page.evaluate(()=>{window.confirm=()=>true;window.persist=()=>new Promise((_,reject)=>{window.__QA_REJECT_DESIGN=()=>reject(new Error('QA模拟设计删除失败'));});});
  await page.click('#dr-delete-request');
  await page.waitForFunction(()=>typeof window.__QA_REJECT_DESIGN==='function');
  await page.evaluate(()=>window.__QA_REJECT_DESIGN());
  await page.waitForFunction(()=>document.getElementById('toast')?.textContent.includes('QA模拟设计删除失败'));
  const deleteFailure=await page.evaluate(id=>({exists:(state.data.design_requests||[]).some(row=>String(row.id)===String(id)),modal:!!document.querySelector('.dr-modal')}),designId);
  assert(deleteFailure.exists&&deleteFailure.modal,'本地设计需求删除失败后记录或详情未恢复');

  await page.evaluate(()=>{window.persist=window.__QA_ORIGINAL_PERSIST;delete window.__QA_ORIGINAL_PERSIST;delete window.__QA_REJECT_DESIGN;});
  assert(!errors.length,`页面错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,addFailure,deleteFailure,errors},null,2));
  await browser.close();
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
