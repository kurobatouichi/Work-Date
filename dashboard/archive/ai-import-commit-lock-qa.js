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
  await page.waitForSelector('#kpis .kpi');
  await page.evaluate(()=>{
    DashboardAiImport.open('lead');
    const work=DashboardAiImport.state,seed=state.data.leads[0]||{},company=`QA导入锁-${Date.now()}`;
    work.files=[{id:'QA-SOURCE',name:'qa.xlsx',kind:'sheet',status:'done'}];
    work.rows=[{id:'QA-ROW',sourceId:'QA-SOURCE',sourceName:'qa.xlsx',sourceRow:1,selected:true,status:'ready',reviewAccepted:true,duplicate:null,duplicateAction:'skip',confidence:1,values:{date:'2026-08-13',company,contact:'测试联系人',phone:'',tier1:'',tier2:'',activity:'',customer_profile:'测试客户画像',demand:'',owner:'',note:''},sourceValues:{date:'2026-08-13',company,contact:'测试联系人',phone:'',tier1:'',tier2:'',activity:'',customer_profile:'测试客户画像',demand:'',owner:'',note:''},sourceFields:{date:{mapped:true,sourceHeader:'线索日期',sourceValue:'2026-08-13'},company:{mapped:true,sourceHeader:'公司名称',sourceValue:company},contact:{mapped:true,sourceHeader:'联系人',sourceValue:'测试联系人'}},obj:{...seed,id:`QA-LEAD-${Date.now()}`,date:'2026-08-13',company,contact:'测试联系人',customer_profile:'测试客户画像',demand:''},warnings:[],error:'',warning:'',fieldDiagnostics:{date:{mapped:true,sourceValue:'2026-08-13',resultValue:'2026-08-13',status:'matched',reason:'已匹配'}} }];
    window.__QA_ORIGINAL_PERSIST=window.persist;window.__QA_PERSIST_CALLS=0;
    window.persist=()=>{window.__QA_PERSIST_CALLS++;return new Promise((_,reject)=>{window.__QA_REJECT_IMPORT=()=>reject(new Error('QA模拟AI导入保存失败'));});};
    DashboardAiImport.recalculate();
    DashboardAiImport.state.stage='review';
    document.getElementById('ai-import-review-stage').hidden=false;
    document.getElementById('ai-import-upload-stage').hidden=true;
    document.getElementById('ai-import-processing-stage').hidden=true;
    document.getElementById('ai-import-success-stage').hidden=true;
  });
  await page.waitForSelector('#ai-import-confirm:not([disabled])');
  await page.click('#ai-import-confirm');
  await page.waitForFunction(()=>typeof window.__QA_REJECT_IMPORT==='function');
  const pending=await page.evaluate(()=>({busy:DashboardAiImport.state.busy,commitBusy:DashboardAiImport.state.commitBusy,calls:window.__QA_PERSIST_CALLS,disabled:document.getElementById('ai-import-confirm').disabled,label:document.getElementById('ai-import-confirm').textContent,open:document.getElementById('ai-import-modal').classList.contains('show'),stage:DashboardAiImport.state.stage}));
  assert(!pending.busy&&pending.commitBusy&&pending.calls===1&&pending.disabled&&pending.label.includes('正在导入')&&pending.open&&pending.stage==='review',`AI导入保存期间没有进入独立锁定状态：${JSON.stringify(pending)}`);
  await page.evaluate(()=>{
    document.getElementById('ai-import-confirm').click();
    document.getElementById('ai-import-close').click();
    document.getElementById('ai-import-back').click();
    document.querySelector('[data-ai-import-module="revenue"]').click();
    document.querySelector('#tabbar button[data-view="eventlib"]').click();
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  });
  assert.strictEqual(await page.evaluate(()=>window.__QA_PERSIST_CALLS),1,'AI导入保存期间重复触发了第二次请求');
  const blocked=await page.evaluate(()=>({open:document.getElementById('ai-import-modal').classList.contains('show'),stage:DashboardAiImport.state.stage,module:DashboardAiImport.state.module,view:document.querySelector('#tabbar button.active')?.dataset.view||'',toast:document.getElementById('toast')?.textContent||''}));
  assert(blocked.open&&blocked.stage==='review'&&blocked.module==='lead'&&blocked.view!=='eventlib'&&blocked.toast.includes('正在保存导入结果'),'AI导入保存期间关闭、返回、切模块或顶部导航仍可生效');
  await page.evaluate(()=>window.__QA_REJECT_IMPORT());
  await page.waitForFunction(()=>!DashboardAiImport.state.commitBusy&&document.getElementById('toast')?.textContent.includes('QA模拟AI导入保存失败'));
  const failed=await page.evaluate(()=>({stage:DashboardAiImport.state.stage,rows:DashboardAiImport.state.rows.length,open:document.getElementById('ai-import-modal').classList.contains('show'),calls:window.__QA_PERSIST_CALLS,disabled:document.getElementById('ai-import-confirm').disabled,label:document.getElementById('ai-import-confirm').textContent,rowVisible:document.querySelectorAll('#ai-import-table tbody tr').length,leadPersisted:state.data.leads.some(item=>item.id===DashboardAiImport.state.rows[0]?.obj?.id)}));
  assert(failed.stage==='review'&&failed.rows===1&&failed.open&&failed.calls===1&&!failed.disabled&&failed.label.includes('确认导入')&&failed.rowVisible===1&&!failed.leadPersisted,'AI导入保存失败后未恢复按钮、回滚数据或保留校对结果');
  await page.evaluate(()=>{window.persist=window.__QA_ORIGINAL_PERSIST;delete window.__QA_ORIGINAL_PERSIST;delete window.__QA_REJECT_IMPORT;});
  assert(!errors.length,`页面错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,pending,failed,errors},null,2));
  await browser.close();
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
