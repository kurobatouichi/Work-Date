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
  await page.waitForFunction(()=>window.eventAiImportTest&&typeof window.persist==='function');

  const batchBefore=await page.evaluate(()=>{
    window.__EVENT_IMPORT_ORIGINAL_PERSIST=window.persist;
    const before=state.data.event_library.length;
    const now=new Date().toISOString();
    const incoming={id:'QA-BATCH-PERSIST',name:'QA事务批量导入',start_date:'2028-01-01',end_date:'2028-01-02',scale:{},schedule:[],history:[],tasks:[],channel_codes:[],source_system:'file',source_record_id:'qa-persist.csv#1',updated_at:now,_source_row:1,_warnings:[]};
    eventAiImportTest.openImport();
    eventAiImportTest.renderBatchPreview([incoming],'qa-persist.csv');
    window.persist=()=>new Promise((_resolve,reject)=>{window.__EVENT_IMPORT_REJECT=reject;});
    document.getElementById('event-import-apply').click();
    return before;
  });
  await page.waitForFunction(()=>document.getElementById('event-import-apply')?.getAttribute('aria-busy')==='true');
  const batchPending=await page.evaluate(()=>({
    modal:document.getElementById('event-import-modal').classList.contains('show'),
    busy:document.getElementById('event-import-apply').disabled,
    closeDisabled:document.getElementById('event-import-close').disabled,
    resetDisabled:document.getElementById('event-import-reset').disabled,
    memoryAdded:state.data.event_library.some(row=>row.id==='QA-BATCH-PERSIST'),
    success:/批量导入完成/.test(document.getElementById('toast')?.textContent||'')
  }));
  assert(batchPending.modal&&batchPending.busy&&batchPending.closeDisabled&&batchPending.resetDisabled&&batchPending.memoryAdded&&!batchPending.success,'批量导入保存等待状态异常 '+JSON.stringify(batchPending));
  await page.evaluate(()=>window.__EVENT_IMPORT_REJECT(new Error('QA模拟批量导入保存失败')));
  await page.waitForFunction(()=>document.getElementById('event-import-message')?.textContent.includes('QA模拟批量导入保存失败'));
  const batchRollback=await page.evaluate(before=>({
    count:state.data.event_library.length,
    hasRow:state.data.event_library.some(row=>row.id==='QA-BATCH-PERSIST'),
    modal:document.getElementById('event-import-modal').classList.contains('show'),
    preview:document.getElementById('event-batch-preview').classList.contains('show'),
    batchRetained:!!eventAiImportTest.state.batchEvents?.length,
    enabled:!document.getElementById('event-import-apply').disabled,
    message:document.getElementById('event-import-message').textContent,
    toast:document.getElementById('toast')?.textContent||'',
    before
  }),batchBefore);
  assert(batchRollback.count===batchRollback.before&&!batchRollback.hasRow&&batchRollback.modal&&batchRollback.preview&&batchRollback.batchRetained&&batchRollback.enabled&&batchRollback.message.includes('已撤销本次更改')&&batchRollback.toast.includes('已撤销本次更改'),'批量导入失败没有完整回滚 '+JSON.stringify(batchRollback));
  await page.evaluate(()=>{window.persist=window.__EVENT_IMPORT_ORIGINAL_PERSIST;document.getElementById('event-import-apply').click();});
  await page.waitForFunction(()=>!document.getElementById('event-import-modal').classList.contains('show'));
  assert(await page.evaluate(()=>state.data.event_library.some(row=>row.id==='QA-BATCH-PERSIST')),'批量导入失败后无法重试成功');

  const enrichBefore=await page.evaluate(()=>{
    const target={id:'QA-ENRICH-PERSIST',name:'QA补齐事务活动',start_date:'2028-02-01',end_date:'2028-02-01',organizer:'',scale:{},schedule:[],history:[],tasks:[],channel_codes:[],attachments:'',updated_at:new Date().toISOString()};
    state.data.event_library.push(target);normalizeData();renderAll();
    eventAiImportTest.openImport();
    eventAiImportTest.state.enrichTargetId=target.id;
    eventAiImportTest.state.returnToDetail=true;
    eventAiImportTest.state.sourceText='QA补齐资料';
    eventAiImportTest.state.sourceLabel='QA补齐来源';
    eventAiImportTest.state.result=eventAiImportTest.normalizeResult({event:{organizer:'QA补齐主办方'},scale:{},schedule:[],history:[],sources:[{title:'QA来源',url:'https://qa.example/event'}]});
    eventAiImportTest.renderImportPreview();
    window.persist=()=>new Promise((_resolve,reject)=>{window.__EVENT_IMPORT_REJECT=reject;});
    document.getElementById('event-import-apply').click();
    return state.data.event_library.length;
  });
  await page.waitForFunction(()=>document.getElementById('event-import-apply')?.getAttribute('aria-busy')==='true');
  const enrichPending=await page.evaluate(()=>({
    modal:document.getElementById('event-import-modal').classList.contains('show'),
    organizer:state.data.event_library.find(row=>row.id==='QA-ENRICH-PERSIST')?.organizer,
    success:/AI已补齐/.test(document.getElementById('toast')?.textContent||'')
  }));
  assert(enrichPending.modal&&enrichPending.organizer==='QA补齐主办方'&&!enrichPending.success,'AI补齐保存等待状态异常 '+JSON.stringify(enrichPending));
  await page.evaluate(()=>window.__EVENT_IMPORT_REJECT(new Error('QA模拟AI补齐保存失败')));
  await page.waitForFunction(()=>document.getElementById('event-import-message')?.textContent.includes('QA模拟AI补齐保存失败'));
  const enrichRollback=await page.evaluate(before=>({
    count:state.data.event_library.length,
    organizer:state.data.event_library.find(row=>row.id==='QA-ENRICH-PERSIST')?.organizer,
    modal:document.getElementById('event-import-modal').classList.contains('show'),
    preview:document.getElementById('event-import-preview').classList.contains('show'),
    target:eventAiImportTest.state.enrichTargetId,
    result:eventAiImportTest.state.result?.event?.organizer,
    enabled:!document.getElementById('event-import-apply').disabled,
    message:document.getElementById('event-import-message').textContent,
    before
  }),enrichBefore);
  assert(enrichRollback.count===enrichRollback.before&&enrichRollback.organizer===''&&enrichRollback.modal&&enrichRollback.preview&&enrichRollback.target==='QA-ENRICH-PERSIST'&&enrichRollback.result==='QA补齐主办方'&&enrichRollback.enabled&&enrichRollback.message.includes('已撤销本次更改'),'AI补齐失败没有完整回滚 '+JSON.stringify(enrichRollback));
  await page.evaluate(()=>{window.persist=window.__EVENT_IMPORT_ORIGINAL_PERSIST;document.getElementById('event-import-apply').click();});
  await page.waitForFunction(()=>document.getElementById('event-detail-modal').classList.contains('show'));
  const enrichCommitted=await page.evaluate(()=>({
    organizer:state.data.event_library.find(row=>row.id==='QA-ENRICH-PERSIST')?.organizer,
    modal:document.getElementById('event-import-modal').classList.contains('show'),
    toast:document.getElementById('toast')?.textContent||''
  }));
  assert(enrichCommitted.organizer==='QA补齐主办方'&&!enrichCommitted.modal&&enrichCommitted.toast.includes('AI已补齐'),'AI补齐重试后没有真正完成 '+JSON.stringify(enrichCommitted));

  assert(!errors.length,'页面错误：'+errors.join(' | '));
  console.log(JSON.stringify({ok:true,batchPending,batchRollback,enrichPending,enrichRollback,enrichCommitted,errors},null,2));
  await browser.close();
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
