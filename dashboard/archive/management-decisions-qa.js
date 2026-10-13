const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const root=path.resolve(__dirname,'..');
const url=process.env.DASHBOARD_URL||pathToFileURL(path.join(root,'index.html')).href;
const outputDir=path.join(__dirname,'management-decision-audit');
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

function review(){
  const actual={leads:60,valid_customers:25,opportunities:9,signed:4,revenue:1200000,cost_total:90000};
  const targets={leads:100,valid_customers:50,opportunities:20,signed:10,revenue:1000000,cost_total:100000};
  return {id:'QA-DECISION-JUN',month:'2026-06',tier1_id:'all',tier2_id:'all',tier3_code:'all',status:'final',owner:'吴涛',conclusion:'营业额达标，线索转化仍需修复。',reasons:'有效线索不足。',actions:'复核重点线索。',action_items:[],snapshot:{captured_at:'2026-06-30T12:00:00.000Z',attribution_mode:'primary',actual,targets,ratios:Object.fromEntries(Object.keys(targets).map(key=>[key,actual[key]/targets[key]])),top_channels:[]},updated_at:'2026-06-30T12:00:00.000Z'};
}

(async()=>{
  fs.mkdirSync(outputDir,{recursive:true});
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{
    window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.__qaCopied=value;}}});
  });
  await page.goto(url);
  await page.waitForSelector('#performance-review-open',{state:'attached'});
  const current=review();
  await page.evaluate(current=>{
    eventToday=()=> '2026-07-20';
    window.__qaPersistLabels=[];
    persist=label=>{window.__qaPersistLabels.push(label);return Promise.resolve();};
    state.data.meta.performance_reviews=[current];
    DashboardReviews.render();
    DashboardExecutiveReport.open(current.id);
  },current);
  await page.waitForSelector('#executive-report-modal.show');
  await page.click('#executive-report-decisions');
  await page.waitForSelector('#executive-decision-panel:not([hidden])');
  await page.fill('#executive-decision-title','缩减低转化活动预算');
  await page.fill('#executive-decision-owner','市场活动');
  await page.fill('#executive-decision-due','2026-07-10');
  await page.selectOption('#executive-decision-priority','high');
  await page.click('#executive-decision-save');
  await page.waitForSelector('[data-executive-decision-id]');

  const created=await page.evaluate(()=>{
    const row=state.data.meta.performance_reviews[0].management_decisions?.[0];
    const action=DashboardActions.collect(state.data).find(item=>item.type==='management-decision');
    return {row,action,labels:window.__qaPersistLabels.slice(),reportText:document.getElementById('executive-report-body').textContent};
  });
  assert(created.row?.title==='缩减低转化活动预算'&&created.row.owner==='市场活动','管理决策没有保存到当前复盘');
  assert(created.action?.priority==='critical'&&created.action.reviewId==='QA-DECISION-JUN','逾期管理决策没有进入行动中心或提级为紧急');
  assert(created.labels.some(label=>/新增管理决策/.test(label)),'管理决策保存没有进入现有持久化队列');
  assert(/管理决策/.test(created.reportText)&&/缩减低转化活动预算/.test(created.reportText),'管理决策没有同步显示在经营简报');

  await page.click('[data-executive-decision-edit]');
  await page.fill('#executive-decision-title','暂停低转化活动并重分配预算');
  await page.click('#executive-decision-save');
  await page.waitForFunction(()=>state.data.meta.performance_reviews[0].management_decisions[0].title==='暂停低转化活动并重分配预算');

  await page.evaluate(()=>{DashboardActions.render();const action=DashboardActions.collect(state.data).find(item=>item.type==='management-decision');DashboardActions.openAction(action.id);});
  await page.waitForSelector('#executive-report-modal.show #executive-decision-panel:not([hidden])');
  const reopened=await page.evaluate(()=>({rows:document.querySelectorAll('[data-executive-decision-id]').length,text:document.getElementById('executive-decision-list').textContent}));
  assert(reopened.rows===1&&/暂停低转化活动并重分配预算/.test(reopened.text),'行动中心没有返回对应简报决策');

  await page.selectOption('[data-executive-decision-status]','done');
  await page.waitForFunction(()=>state.data.meta.performance_reviews[0].management_decisions[0].status==='done');
  const completed=await page.evaluate(()=>({actions:DashboardActions.collect(state.data).filter(item=>item.type==='management-decision').length,summary:DashboardExecutiveReport.summaryText(),row:state.data.meta.performance_reviews[0].management_decisions[0]}));
  assert(completed.actions===0,'已完成的管理决策仍留在行动中心');
  assert(completed.row.status==='done'&&/\[已完成\] 暂停低转化活动并重分配预算/.test(completed.summary),'复制摘要没有反映管理决策完成状态');

  await page.evaluate(()=>{
    window.__qaAiRequest=null;
    eventAiImportTest.readConfig=()=>({baseUrl:'https://mock.example/v1',apiKey:'QA-DECISION-SECRET',model:'gpt-decision-test',dashboardFocus:'重点看经营结果与决策落实'});
    eventAiImportTest.requestModelJson=async(config,path,makeOptions)=>{const options=makeOptions(config.model);window.__qaAiRequest={path,body:JSON.parse(options.body)};return {headline:'收入达标但转化承压',conclusion:'营业额达到目标。',reasons:'有效线索不足。',recommendations:'按既定决策调整预算。',risk_note:''};};
  });
  await page.click('#executive-report-ai');
  await page.waitForSelector('.executive-ai-note');
  const aiRequest=await page.evaluate(()=>window.__qaAiRequest);
  const aiPayload=JSON.stringify(aiRequest.body);
  assert(/management_decisions/.test(aiPayload)&&/暂停低转化活动并重分配预算/.test(aiPayload),'AI简报没有参考已记录管理决策');
  assert(!/QA-DECISION-SECRET/.test(aiPayload),'AI请求正文泄露了API Key');

  const downloadPromise=page.waitForEvent('download');
  await page.click('#executive-report-export');
  const download=await downloadPromise,downloadPath=path.join(outputDir,'qa-management-decision-report.html');
  await download.saveAs(downloadPath);
  const exported=fs.readFileSync(downloadPath,'utf8');
  assert(/暂停低转化活动并重分配预算/.test(exported)&&/管理决策/.test(exported),'导出简报没有包含管理决策');
  assert(!/QA-DECISION-SECRET/.test(exported),'导出简报包含API Key');

  await page.evaluate(()=>document.getElementById('toast')?.classList.remove('show'));
  await page.screenshot({path:path.join(outputDir,'desktop-management-decisions.png'),fullPage:false});
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{document.querySelector('#executive-report-modal .modal-body').scrollTo(0,0);document.getElementById('executive-decision-panel').hidden=false;});
  await page.waitForTimeout(180);
  const mobile=await page.evaluate(()=>{const modal=document.querySelector('#executive-report-modal .modal'),body=document.querySelector('#executive-report-modal .modal-body'),panel=document.getElementById('executive-decision-panel'),rect=modal.getBoundingClientRect(),panelRect=panel.getBoundingClientRect();return {viewportWidth:innerWidth,documentWidth:document.documentElement.scrollWidth,modalLeft:rect.left,modalRight:rect.right,bodyScrollWidth:body.scrollWidth,bodyClientWidth:body.clientWidth,panelLeft:panelRect.left,panelRight:panelRect.right};});
  assert(mobile.documentWidth<=mobile.viewportWidth+1&&mobile.bodyScrollWidth<=mobile.bodyClientWidth+1,'手机端管理决策造成横向溢出');
  assert(mobile.modalLeft>=-1&&mobile.modalRight<=mobile.viewportWidth+1&&mobile.panelLeft>=-1&&mobile.panelRight<=mobile.viewportWidth+1,'手机端管理决策越出视口');
  await page.screenshot({path:path.join(outputDir,'mobile-management-decisions.png'),fullPage:false});

  await browser.close();
  assert(!errors.length,`运行错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,decisionId:created.row.id,actionPriority:created.action.priority,persistLabels:created.labels.length,aiModel:aiRequest.body.model,download:download.suggestedFilename(),mobile,errors},null,2));
})().catch(error=>{console.error(error);process.exit(1);});
