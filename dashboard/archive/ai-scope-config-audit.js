const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

(async()=>{
  const root=path.resolve(__dirname,'..');
  const out=path.join(root,'qa','ai-scope-config-audit');
  fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:1050}});
  const errors=[];
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.removeItem('event-ai-config-local-v1');sessionStorage.removeItem('event-ai-config-session-v1');});
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.goto(pathToFileURL(path.join(root,'index.html')).href);
  await page.waitForSelector('#kpis .kpi');
  await page.evaluate(()=>{
    window.__AI_QA_REQUESTS=[];
    window.__EVENT_AI_MOCK_FETCH=async(url,options={})=>{
      const body=options.body?JSON.parse(options.body):null;
      window.__AI_QA_REQUESTS.push({url,body,authorization:options.headers?.Authorization});
      if(String(url).endsWith('/models'))return {ok:true,status:200,json:async()=>({data:String(url).startsWith('https://backup.example')?[{id:'backup-model'},{id:'backup-alt-model'}]:[{id:'event-model'},{id:'dashboard-model'},{id:'exposure-model'},{id:'image-model'}]})};
      if(String(url).startsWith('https://mock.example'))return {ok:false,status:503,json:async()=>({message:'primary unavailable'})};
      return {ok:true,status:200,json:async()=>({choices:[{message:{content:JSON.stringify({summary:'AI测试完成',highlights:[{title:'测试洞察',metric:'42',unit:'条',tone:'blue',detail:'使用首页独立模型完成分析'}],risks:[],actions:[],report:{overview:'测试',acquisition:'测试',conversion:'测试',revenue:'测试',risks:'无',next_steps:['继续验证']}})}}]})};
    };
  });
  const legacyMigration=await page.evaluate(()=>{window.eventAiImportTest.writeConfig({baseUrl:'https://legacy.example/v1',apiKey:'legacy-key',dashboardModel:'legacy-dashboard-model',eventModel:'legacy-event-model',remember:false});const exposure=window.eventAiImportTest.readConfig('exposure'),workbench=window.eventAiImportTest.readConfig('workbench');return{exposureModel:exposure.model,workbenchModel:workbench.model,depth:workbench.workbenchDepth,threshold:workbench.workbenchThreshold};});

  await page.evaluate(()=>{localStorage.removeItem('event-ai-config-local-v1');sessionStorage.removeItem('event-ai-config-session-v1');});

  const nav=await page.evaluate(()=>{const button=document.getElementById('ai-workbench-open'),config=document.getElementById('ai-import-config');return{insideTabbar:button?.parentElement?.id==='tabbar',afterRegion:button?.previousElementSibling?.dataset?.view==='region',independentConfig:!!document.getElementById('event-ai-config-open'),label:button?.textContent.trim(),configInsideConsole:!!config?.closest('#ai-import-modal')};});
  await page.click('#ai-workbench-open');
  await page.click('#ai-import-config');
  await page.waitForSelector('#event-ai-drawer.open');
  const workbenchEntryScope=await page.locator('[data-ai-config-scope].active').getAttribute('data-ai-config-scope');
  await page.click('[data-ai-config-scope="connection"]');
  const initialScope=await page.locator('[data-ai-config-scope].active').getAttribute('data-ai-config-scope');
  await page.fill('#event-ai-base-url','https://mock.example/v1');
  await page.fill('#event-ai-key','qa-key');
  await page.click('#event-ai-refresh');
  await page.waitForFunction(()=>document.querySelector('#event-ai-status')?.classList.contains('good'));
  await page.fill('#event-ai-fallback-url','https://backup.example/v1');
  await page.fill('#event-ai-fallback-key','backup-key');
  await page.click('#event-ai-fallback-refresh');
  await page.waitForFunction(()=>document.querySelector('#event-ai-fallback-state')?.classList.contains('good'));
  await page.screenshot({path:path.join(out,'desktop-connection.png'),fullPage:false});
  await page.click('[data-ai-config-scope="dashboard"]');
  await page.selectOption('#event-ai-dashboard-model','dashboard-model');
  await page.selectOption('#event-ai-dashboard-depth','deep');
  await page.fill('#event-ai-dashboard-focus','重点判断渠道ROI和签约转化');
  await page.click('[data-ai-config-scope="exposure"]');
  await page.selectOption('#event-ai-exposure-model','exposure-model');
  await page.selectOption('#event-ai-exposure-depth','deep');
  await page.fill('#event-ai-exposure-focus','重点分析岗位贡献和平台效率');
  await page.click('[data-ai-config-scope="workbench"]');
  await page.selectOption('#event-ai-workbench-model','dashboard-model');
  await page.selectOption('#event-ai-workbench-fallback-model','backup-model');
  await page.selectOption('#event-ai-workbench-depth','deep');
  await page.selectOption('#event-ai-workbench-threshold','0.85');
  await page.waitForTimeout(240);
  await page.screenshot({path:path.join(out,'desktop-exposure.png'),fullPage:false});
  await page.click('[data-ai-config-scope="event"]');
  await page.selectOption('#event-ai-model','event-model');
  await page.selectOption('#event-ai-fallback-model','backup-alt-model');
  await page.selectOption('#event-ai-search-mode','responses');
  await page.click('#event-ai-save');
  const configs=await page.evaluate(()=>({dashboard:window.eventAiImportTest.readConfig('dashboard'),exposure:window.eventAiImportTest.readConfig('exposure'),event:window.eventAiImportTest.readConfig('event'),workbench:window.eventAiImportTest.readConfig('workbench')}));
  await page.screenshot({path:path.join(out,'desktop-event.png'),fullPage:false});
  await page.click('#event-ai-done');

  await page.click('#tabbar [data-view="dash"]');
  await page.click('#apple-ai-config');
  const dashboardScope=await page.locator('[data-ai-config-scope].active').getAttribute('data-ai-config-scope');
  await page.screenshot({path:path.join(out,'desktop-dashboard.png'),fullPage:false});
  await page.click('#event-ai-done');
  await page.click('#apple-ai-run');
  await page.waitForFunction(()=>document.querySelector('#apple-ai-status')?.classList.contains('ready'));
  const requests=await page.evaluate(()=>window.__AI_QA_REQUESTS.filter(x=>String(x.url).endsWith('/chat/completions')));
  const request=requests.at(-1);

  await page.click('#apple-ai-config');
  await page.setViewportSize({width:390,height:844});
  await page.waitForTimeout(180);
  const mobile=await page.evaluate(()=>({documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,scope:document.querySelector('[data-ai-config-scope].active')?.dataset.aiConfigScope,drawerWidth:document.querySelector('#event-ai-drawer')?.getBoundingClientRect().width}));
  await page.screenshot({path:path.join(out,'mobile-dashboard.png'),fullPage:false});
  await browser.close();

  const result={nav,legacyMigration,workbenchEntryScope,initialScope,dashboardScope,configs,requests:requests.map(x=>({url:x.url,model:x.body?.model,authorization:x.authorization})),request:{model:request?.body?.model,system:request?.body?.messages?.[0]?.content,authorization:request?.authorization,url:request?.url},mobile,errors};
  console.log(JSON.stringify(result,null,2));
  if(!nav.insideTabbar||!nav.afterRegion||nav.independentConfig||nav.label!=='AI控制台'||!nav.configInsideConsole||legacyMigration.exposureModel!=='legacy-dashboard-model'||legacyMigration.workbenchModel!=='legacy-dashboard-model'||legacyMigration.depth!=='standard'||legacyMigration.threshold!==.72||workbenchEntryScope!=='workbench'||initialScope!=='connection'||dashboardScope!=='dashboard'||configs.dashboard.model!=='dashboard-model'||configs.exposure.model!=='exposure-model'||configs.event.model!=='event-model'||configs.event.fallbackModel!=='backup-alt-model'||configs.workbench.model!=='dashboard-model'||configs.workbench.fallbackModel!=='backup-model'||configs.dashboard.fallbackKey!=='backup-key'||configs.dashboard.fallbackAvailableModels.join('|')!=='backup-model|backup-alt-model'||configs.workbench.workbenchDepth!=='deep'||configs.workbench.workbenchThreshold!==.85||configs.dashboard.dashboardDepth!=='deep'||configs.exposure.exposureDepth!=='deep'||configs.exposure.exposureFocus!=='重点分析岗位贡献和平台效率'||requests.length!==2||requests[0]?.body?.model!=='dashboard-model'||requests[0]?.authorization!=='Bearer qa-key'||request?.body?.model!=='backup-model'||request?.authorization!=='Bearer backup-key'||!request?.url?.startsWith('https://backup.example')||!request?.body?.messages?.[0]?.content?.includes('重点判断渠道ROI和签约转化')||mobile.scope!=='dashboard'||mobile.documentWidth>mobile.viewportWidth||Math.round(mobile.drawerWidth)!==390||errors.length)process.exit(1);
})().catch(error=>{console.error(error);process.exit(1);});
