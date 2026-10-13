#!/usr/bin/env node
const assert=require('assert');
const path=require('path');
if(process.env.NODE_PATH)require('module').Module._initPaths();
const {chromium}=require('./qa-browser');
const {readPageVersion}=require('./qa-contract');

const pagePath=path.resolve(__dirname,'..','index.html');
const expected=['channels','activities','ad_campaigns','ad_delivery_daily','leads','customers','revenues','exposures','exposure_channels','event_library','promotion','projects','design_requests','action_center','performance_management','ai_insights','system_settings'];

(async()=>{
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1282,height:1046}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{localStorage.clear();sessionStorage.clear();});
  await page.goto(`file://${pagePath}`);
  await page.waitForFunction(()=>window.DashboardDesignRequests&&typeof dataModules==='function'&&typeof exportSourceData==='function');

  const model=await page.evaluate(async expected=>{
    state.data.meta.performance_targets=[{id:'QA-TARGET',month:'2026-07'}];
    state.data.meta.performance_reviews=[{id:'QA-REVIEW',month:'2026-07'}];
    state.data.meta.dashboard_ai_analyses=[{id:'QA-AI'}];
    state.data.meta.action_snoozes={'QA-ACTION':{until:'2026-08-01'}};
    state.data.meta.change_log=[{id:'PRIVATE-AUDIT'}];
    state.data.meta.import_batches=[{id:'PRIVATE-IMPORT'}];
    state.data.meta.external_imports={notion:{token:'PRIVATE-RUNTIME'}};
    const first=window.DashboardDesignRequests.rows()[0];
    first.public_token='PRIVATE-PUBLIC-TOKEN';
    first.attachments=[{name:'参考图.png',path:'qa/reference.png',size:1234,type:'image/png',data_url:'PRIVATE-FILE-BODY'}];
    const source=await exportSourceData(),modules=dataModules(source),selected=modules.filter(item=>item.count>0).map(item=>item.id),payload=moduleExportPayload(source,selected),design=payload.data.design_requests?.[0]||{},settings=payload.data.system_settings||{};
    const legacy={meta:{performance_targets:[{id:'LEGACY-TARGET'}],tag_to_code_map:{legacy:'QA'},change_log:[{id:'LEGACY-LOG'}]}};
    const legacyAvailable=dataModules(legacy).filter(module=>moduleAvailable(legacy,module)).map(module=>module.id),legacySettings=moduleImportValue(legacy,'system_settings');
    return {ids:modules.map(item=>item.id),groups:[...new Set(modules.map(item=>item.group))],version:payload.version,schema:payload.schema_version,policy:payload.attachment_policy,designCount:payload.data.design_requests?.length||0,designHasToken:Object.prototype.hasOwnProperty.call(design,'public_token'),designHasBody:JSON.stringify(design).includes('PRIVATE-FILE-BODY'),management:Object.keys(payload.data.performance_management||{}),ai:Object.keys(payload.data.ai_insights||{}),actions:Object.keys(payload.data.action_center||{}),settingsHasAudit:Object.prototype.hasOwnProperty.call(settings,'change_log'),settingsHasImport:Object.prototype.hasOwnProperty.call(settings,'import_batches'),settingsHasRuntime:Object.prototype.hasOwnProperty.call(settings,'external_imports'),legacyAvailable,legacyTarget:moduleImportValue(legacy,'performance_management').performance_targets?.[0]?.id,legacyMap:legacySettings.tag_to_code_map?.legacy,legacyHasLog:Object.prototype.hasOwnProperty.call(legacySettings,'change_log'),expected};
  },expected);
  assert.deepStrictEqual(model.ids,expected,'统一导入导出模块清单不完整');
  assert.deepStrictEqual(model.groups,['core','collaboration','management','system'],'模块分组不完整');
  assert(model.version==='v2-modular'&&model.schema===2&&model.policy==='metadata-only','新版数据包协议不正确');
  assert(model.designCount>0&&!model.designHasToken&&!model.designHasBody,'设计需求导出泄露上传凭证或附件文件本体');
  assert(model.management.includes('performance_targets')&&model.management.includes('performance_reviews'),'经营目标或复盘未拆分导出');
  assert(model.ai.includes('dashboard_ai_analyses')&&model.actions.includes('action_snoozes'),'AI结果或行动状态未拆分导出');
  assert(!model.settingsHasAudit&&!model.settingsHasImport&&!model.settingsHasRuntime,'系统设置包混入日志或运行态记录');
  assert.deepStrictEqual(model.legacyAvailable,['performance_management','system_settings'],'旧版 meta 数据包没有映射为新版业务分组');
  assert(model.legacyTarget==='LEGACY-TARGET'&&model.legacyMap==='QA'&&!model.legacyHasLog,'旧版 meta 数据包兼容映射错误');

  await page.evaluate(()=>showView('dash'));
  await page.click('#apple-system-trigger');
  await page.click('#btn-export');
  await page.waitForFunction(()=>document.querySelector('.modal-overlay input[data-module-id="design_requests"]'));
  const dialog=await page.evaluate(()=>{const overlay=document.querySelector('.modal-overlay'),dialog=overlay.firstElementChild,list=[...dialog.children].find(node=>node.querySelector?.('input[data-module-id]')),rect=dialog.getBoundingClientRect();return {ids:[...overlay.querySelectorAll('input[data-module-id]')].map(input=>input.dataset.moduleId),checked:[...overlay.querySelectorAll('input[data-module-id]:checked')].map(input=>input.dataset.moduleId),text:overlay.textContent,inside:rect.top>=0&&rect.bottom<=innerHeight,listScroll:list?list.scrollHeight>list.clientHeight:false};});
  assert.deepStrictEqual(dialog.ids,expected,'导出弹窗没有呈现全部模块');
  assert(dialog.checked.includes('design_requests')&&dialog.text.includes('经营数据')&&dialog.text.includes('业务协同')&&dialog.text.includes('经营管理')&&dialog.text.includes('系统配置'),'导出弹窗分组或默认选中状态错误');
  assert(dialog.inside&&dialog.listScroll,'导出弹窗没有在当前视口内形成独立滚动区');
  await page.locator('.modal-overlay button').filter({hasText:'取消'}).click();

  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>exportJSON());
  await page.waitForFunction(()=>document.querySelector('.modal-overlay input[data-module-id="design_requests"]'));
  const mobileDialog=await page.evaluate(()=>{const dialog=document.querySelector('.modal-overlay').firstElementChild,rect=dialog.getBoundingClientRect();return {left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,width:rect.width,viewport:[innerWidth,innerHeight],overflow:document.documentElement.scrollWidth-innerWidth,actions:[...dialog.querySelectorAll('button')].every(button=>button.getBoundingClientRect().height>=32)};});
  assert(mobileDialog.left>=0&&mobileDialog.right<=mobileDialog.viewport[0]&&mobileDialog.top>=0&&mobileDialog.bottom<=mobileDialog.viewport[1]&&mobileDialog.overflow<=1&&mobileDialog.actions,'手机端导入导出弹窗越界或操作命中区异常');
  await page.locator('.modal-overlay button').filter({hasText:'取消'}).click();
  await page.setViewportSize({width:1282,height:1046});

  const importPackage={version:'v2-modular',schema_version:2,data:{design_requests:[{request_no:'DR-QA-PORTABLE',source:'json_import',title:'QA统一导入设计需求',category:'未分类',priority:'P2',department:'市场部',requester_name:'QA',status:'pending_review',stage:'待审核',attachments:[]}],performance_management:{performance_targets:[{id:'QA-IMPORTED-TARGET',month:'2026-08'}]},system_settings:{design_wip_limit:15}}};
  await page.setInputFiles('#file-input',{name:'marketing-dashboard-data.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(importPackage))});
  await page.waitForFunction(()=>document.querySelector('.modal-overlay input[data-module-id="design_requests"]'));
  const importIds=await page.locator('.modal-overlay input[data-module-id]').evaluateAll(inputs=>inputs.map(input=>input.dataset.moduleId));
  assert.deepStrictEqual(importIds,['design_requests','performance_management','system_settings'],'新版分组数据包识别错误');
  await page.locator('.modal-overlay button').filter({hasText:'确认'}).click();
  await page.waitForFunction(()=>state.data.design_requests?.some(row=>row.request_no==='DR-QA-PORTABLE'));
  const imported=await page.evaluate(()=>({design:state.data.design_requests.find(row=>row.request_no==='DR-QA-PORTABLE')?.title,target:state.data.meta.performance_targets?.find(row=>row.id==='QA-IMPORTED-TARGET')?.month,wip:state.data.meta.design_wip_limit}));
  assert.deepStrictEqual(imported,{design:'QA统一导入设计需求',target:'2026-08',wip:15},'统一导入没有正确恢复设计需求或管理配置');
  assert(!errors.length,`浏览器错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,version:await readPageVersion(page,pagePath),modules:model.ids,groups:model.groups,designCount:model.designCount,dialogInsideViewport:dialog.inside,mobileDialog,errors},null,2));
  await browser.close();
})().catch(error=>{console.error(error);process.exit(1);});
