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

  const beforeCount=await page.evaluate(()=>state.data.design_requests.length);
  await page.click('#dr-add-request');
  await page.fill('[data-dr-intake-field="title"]','QA新增失败保留');
  await page.fill('[data-dr-intake-field="department"]','市场中心');
  await page.fill('[data-dr-intake-field="requester_name"]','QA需求人');
  await page.fill('[data-dr-intake-field="requirement_doc"]','验证失败回滚与输入保留');
  await page.evaluate(()=>{window.__QA_ORIGINAL_PERSIST=window.persist;window.persist=()=>new Promise((_,reject)=>{window.__QA_REJECT_DESIGN=()=>reject(new Error('QA模拟设计新增失败'));});});
  await page.click('#dr-intake-save');
  await page.waitForFunction(()=>typeof window.__QA_REJECT_DESIGN==='function');
  assert(await page.locator('#dr-intake-save').isDisabled(),'设计需求新增保存期间按钮未锁定');
  await page.evaluate(()=>window.__QA_REJECT_DESIGN());
  await page.waitForFunction(()=>document.getElementById('toast')?.textContent.includes('QA模拟设计新增失败'));
  const intake=await page.evaluate(before=>({count:state.data.design_requests.length,exists:state.data.design_requests.some(row=>row.title==='QA新增失败保留'),modal:!!document.querySelector('.dr-intake-modal'),title:document.querySelector('[data-dr-intake-field="title"]')?.value,busy:document.getElementById('dr-intake-save')?.disabled,toast:document.getElementById('toast')?.textContent||'',before}),beforeCount);
  assert(intake.count===beforeCount&&!intake.exists&&intake.modal&&intake.title==='QA新增失败保留'&&!intake.busy&&intake.toast.includes('QA模拟设计新增失败'),'设计需求新增失败后数据、弹窗、输入或按钮恢复不完整');
  await page.click('[data-dr-intake-close]');

  const deleteId=await page.evaluate(()=>state.data.design_requests[0].id);
  await page.evaluate(()=>{delete window.__QA_REJECT_DESIGN;});
  await page.evaluate(id=>DashboardDesignRequests.open(id),deleteId);
  await page.evaluate(()=>{window.__QA_ORIGINAL_CONFIRM=window.confirm;window.confirm=()=>true;});
  await page.click('#dr-delete-request');
  await page.waitForFunction(()=>typeof window.__QA_REJECT_DESIGN==='function');
  await page.evaluate(()=>window.__QA_REJECT_DESIGN());
  await page.waitForFunction(()=>document.getElementById('toast')?.textContent.includes('QA模拟设计新增失败'));
  const deleted=await page.evaluate(id=>({exists:state.data.design_requests.some(row=>String(row.id)===String(id)),selected:document.querySelector('.dr-modal-no')?.textContent||'',modal:!!document.querySelector('.dr-modal'),disabled:document.getElementById('dr-delete-request')?.disabled}),deleteId);
  assert(deleted.exists&&deleted.modal&&!deleted.disabled,'设计需求删除失败后记录、详情弹窗或按钮未恢复');

  const importBefore=await page.evaluate(()=>JSON.stringify(state.data));
  await page.evaluate(()=>{delete window.__QA_REJECT_DESIGN;});
  const importPromise=page.evaluate(async()=>{
    try{await DashboardDesignRequests.importRows([{request_no:'DR-QA-ROLLBACK',title:'QA导入失败回滚',department:'市场中心',requester_name:'QA需求人'}],{persistLocal:true});return{ok:true};}
    catch(error){return{ok:false,message:error.message};}
  });
  await page.waitForFunction(()=>typeof window.__QA_REJECT_DESIGN==='function');
  await page.evaluate(()=>window.__QA_REJECT_DESIGN());
  const importResult=await importPromise;
  const imported=await page.evaluate(before=>({data:JSON.stringify(state.data),exists:state.data.design_requests.some(row=>row.request_no==='DR-QA-ROLLBACK'),visible:document.body.textContent.includes('QA导入失败回滚'),before}),importBefore);
  assert(!importResult.ok&&importResult.message.includes('QA模拟设计新增失败')&&imported.data===importBefore&&!imported.exists&&!imported.visible,'设计需求本地导入失败后数据或页面未完整恢复');

  await page.evaluate(()=>{window.persist=window.__QA_ORIGINAL_PERSIST;window.confirm=window.__QA_ORIGINAL_CONFIRM;delete window.__QA_ORIGINAL_PERSIST;delete window.__QA_ORIGINAL_CONFIRM;delete window.__QA_REJECT_DESIGN;});
  assert(!errors.length,`页面错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,intake,deleted,importResult,imported:{exists:imported.exists,visible:imported.visible},errors},null,2));
  await browser.close();
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
