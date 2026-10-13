const {chromium}=require('./qa-browser');
const path=require('path');

const pageUrl='file://'+path.resolve(__dirname,'../index.html');
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

(async()=>{
  const browser=await chromium.launch();
  const context=await browser.newContext({viewport:{width:1396,height:1046}});
  const page=await context.newPage();
  const errors=[];
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  await page.goto(pageUrl);
  await page.waitForSelector('#kpis .kpi');

  const modules=await page.evaluate(()=>({
    collaboration:!!window.DashboardCollaboration,
    storage:!!window.DashboardCloudFiles,
    health:!!window.DashboardHealth,
    score:window.DashboardHealth?.score(window.DashboardHealth.collect(state.data))
  }));
  assert(modules.collaboration&&modules.storage&&modules.health,'基础升级模块未全部加载');
  assert(Number.isFinite(modules.score),'数据健康评分无效');
  const currentChannelDateIssues=await page.evaluate(()=>DashboardHealth.collect(state.data).filter(item=>item.title==='市场渠道缺少发生日期').map(item=>item.detail));
  assert(!currentChannelDateIssues.some(detail=>String(detail).includes('2026公众号')),'滚动渠道“2026公众号”仍被提示缺少发生日期');

  await page.click('[data-operations-open="data-health-open"]');
  await page.waitForSelector('#data-health-modal.show');
  await page.waitForTimeout(350);
  assert(await page.locator('#data-health-kpis > div').count()===4,'数据健康 KPI 数量错误');
  assert(await page.locator('#data-health-list > *').count()>0,'数据健康清单未渲染');
  await page.screenshot({path:path.resolve(__dirname,'data-health-desktop.png'),fullPage:false});
  const dispositionId=await page.locator('[data-health-action="defer"]').first().getAttribute('data-health-id');
  await page.locator('[data-health-action="defer"]').first().click();
  await page.waitForTimeout(120);
  const deferred=await page.evaluate(id=>state.data.meta?.health_actions?.[id],dispositionId);
  assert(deferred?.status==='deferred'&&deferred?.until,'暂缓7天没有写入数据');
  await page.selectOption('#data-health-status','deferred');
  assert(await page.locator('.data-health-row.status-deferred').count()>0,'已暂缓问题无法筛选');
  await page.locator('[data-health-action="restore"]').first().click();
  await page.waitForTimeout(120);
  const restored=await page.evaluate(id=>state.data.meta?.health_actions?.[id]||null,dispositionId);
  assert(restored===null,'问题没有恢复为待处理');
  await page.selectOption('#data-health-status','pending');
  const acceptedId=await page.locator('[data-health-action="accept"]').first().getAttribute('data-health-id');
  await page.locator('[data-health-action="accept"]').first().click();
  await page.waitForTimeout(120);
  const accepted=await page.evaluate(id=>state.data.meta?.health_actions?.[id],acceptedId);
  assert(accepted?.status==='accepted','确认例外没有写入数据');
  await page.selectOption('#data-health-status','accepted');
  assert(await page.locator('.data-health-row.status-accepted').count()>0,'已确认例外无法筛选');
  await page.locator('[data-health-action="restore"]').first().click();
  await page.waitForTimeout(120);
  await page.selectOption('#data-health-status','pending');
  await page.click('#data-health-close');

  const logResult=await page.evaluate(()=>{
    const before=(state.data.meta?.change_log||[]).length;
    persist('QA 变更记录');
    const first=state.data.meta?.change_log?.[0];
    return {before,after:(state.data.meta?.change_log||[]).length,label:first?.label,actor:first?.actor};
  });
  assert(logResult.label==='QA 变更记录','保存操作未写入变更记录');
  assert(logResult.after>=logResult.before,'变更记录数量异常');
  await page.click('[data-operations-open="data-health-open"]');
  await page.fill('#data-change-query','QA 变更记录');
  assert((await page.locator('#data-change-log').textContent()).includes('QA 变更记录'),'变更记录搜索未生效');
  await page.fill('#data-change-query','');
  await page.click('#data-health-close');

  const healthChecks=await page.evaluate(()=>{
    const sample=JSON.parse(JSON.stringify(state.data));
    sample.event_library=sample.event_library||[];
    sample.event_library.push({id:'QA-MISSING',name:'',start_date:'',files:[{id:'F1',name:'legacy.pdf',data_url:'data:application/pdf;base64,QQ=='}]});
    const issues=window.DashboardHealth.collect(sample),issuesAgain=window.DashboardHealth.collect(sample);
    return {
      missing:issues.some(x=>x.title==='活动缺少关键字段'),
      legacy:issues.some(x=>x.title==='活动仍使用旧式内嵌附件'),
      stable:issues.map(x=>x.id).join('|')===issuesAgain.map(x=>x.id).join('|')
    };
  });
  assert(healthChecks.missing&&healthChecks.legacy&&healthChecks.stable,'数据健康边界规则或稳定编号未生效');

  const healthLeadFixture=await page.evaluate(()=>{
    const source=state.data.leads?.[0]||{},record={...source,id:'QA-HEALTH-LEAD-DIRECT',company:'',contact:'',date:source.date||'2026-07-01'};
    state.data.leads.push(record);
    state.listUi.lead={...defaultListUi().lead,rangeMode:'custom',rangeStart:'2030-01',rangeEnd:'2030-01',status:'invalid'};
    const issue=DashboardHealth.collect(state.data).find(item=>item.title==='线索缺少识别信息'&&item.record_id===record.id);
    DashboardHealth.render();return {recordId:record.id,issueId:issue?.id,recordIssueId:issue?.record_id};
  });
  assert(healthLeadFixture.issueId&&healthLeadFixture.recordIssueId===healthLeadFixture.recordId,'线索健康问题没有保留原始记录ID');
  await page.click('[data-operations-open="data-health-open"]');
  await page.locator(`[data-health-open="${healthLeadFixture.issueId}"]`).click();
  await page.waitForTimeout(120);
  const healthLeadNavigation=await page.evaluate(fixture=>({
    active:document.getElementById('view-entry-lead')?.classList.contains('active'),
    mode:document.getElementById('view-entry-lead')?.dataset.entryWorkspaceMode,
    editing:state.editingLead,
    label:document.getElementById('lead-editing')?.textContent||'',
    modalOpen:document.getElementById('data-health-modal')?.classList.contains('show')
  }),healthLeadFixture);
  assert(healthLeadNavigation.active&&healthLeadNavigation.mode==='editor'&&healthLeadNavigation.editing===healthLeadFixture.recordId&&healthLeadNavigation.modalOpen,'健康问题“处理”没有保持数据健康上下文并打开对应线索编辑页');
  assert(await page.locator('#data-health-modal.context-mode').count()===1,'健康问题处理后没有进入上下文面板模式');
  await page.evaluate(()=>showView('dash'));

  const rollingChecks=await page.evaluate(()=>{
    const sample={
      channels:{
        tier1:[{id:'QA-T1-ROLL',name:'滚动上级',tracking_mode:'rolling'},{id:'QA-T1-EVENT',name:'一次性上级',tracking_mode:'event'}],
        tier2:[{id:'QA-T2-INHERIT',tier1_id:'QA-T1-ROLL',name:'继承一级'},{id:'QA-T2-ROLL',tier1_id:'QA-T1-EVENT',name:'二级滚动',tracking_mode:'rolling'},{id:'QA-T2-EVENT',tier1_id:'QA-T1-EVENT',name:'一次性二级'}],
        tier4:[{id:'QA-T4-ROLL',tier3_code:'QA-T4-PARENT',name:'四级滚动',tracking_mode:'rolling'}]
      },
      activities:[
        {code:'QA-DIRECT-ROLL',tier2_id:'QA-T2-EVENT',name:'自身滚动',tracking_mode:'rolling',year:2026},
        {code:'QA-T1-INHERIT',tier2_id:'QA-T2-INHERIT',name:'继承一级滚动',year:2026},
        {code:'QA-T2-INHERIT',tier2_id:'QA-T2-ROLL',name:'继承二级滚动',year:2026},
        {code:'QA-PARENT-ROLL',tier2_id:'QA-T2-EVENT',name:'三级父级滚动',tracking_mode:'rolling',year:2026},
        {code:'QA-PARENT-CHILD',tier2_id:'QA-T2-EVENT',tier3_parent_code:'QA-PARENT-ROLL',name:'继承三级父级',year:2026},
        {code:'QA-T4-PARENT',tier2_id:'QA-T2-EVENT',name:'四级父级',date:'2026-01-01',year:2026},
        {code:'QA-T4-CHILD',tier2_id:'QA-T2-EVENT',tier3_parent_code:'QA-T4-PARENT',tier4_id:'QA-T4-ROLL',name:'继承四级滚动',year:2026},
        {code:'QA-ONE-OFF',tier2_id:'QA-T2-EVENT',name:'一次性无日期',year:2026}
      ],
      event_library:[],leads:[],customers:[],revenues:[],exposures:[],exposure_channels:[]
    };
    const dateIssues=DashboardHealth.collect(sample).filter(item=>item.title==='市场渠道缺少发生日期');
    return {dateIssues:dateIssues.map(item=>item.detail),annualMonth:activityMonthValue({year:2026})};
  });
  assert(rollingChecks.dateIssues.length===1&&rollingChecks.dateIssues[0]==='一次性无日期','滚动渠道日期豁免或一次性渠道告警口径错误');
  assert(rollingChecks.annualMonth==='2026-01','年度滚动渠道没有按当年1月建立统计锚点');

  await page.evaluate(()=>{
    state.data.channels.tier1.push({id:'QA-BATCH-T1',name:'QA批量一级',tracking_mode:'event'});
    state.data.channels.tier2.push({id:'QA-BATCH-T2',tier1_id:'QA-BATCH-T1',name:'QA批量二级',tracking_mode:'event'});
    state.data.channels.tier2.push({id:'QA-BATCH-OTHER',tier1_id:'QA-MISSING-T1',name:'QA其他问题',tracking_mode:'event'});
    state.data.activities.push({code:'QA-BATCH-A',tier2_id:'QA-BATCH-T2',name:'QA批量渠道A',year:2026},{code:'QA-BATCH-B',tier2_id:'QA-BATCH-T2',name:'QA批量渠道B',year:2026});
  });
  await page.click('[data-operations-open="data-health-open"]');
  await page.selectOption('#data-health-status','pending');
  await page.selectOption('#data-health-severity','warn');
  await page.selectOption('#data-health-module','渠道');
  const batchFixture=await page.evaluate(()=>{
    const type=document.getElementById('data-health-batch-type').value;
    const rows=[...document.querySelectorAll(`.data-health-row[data-health-type="${type}"]`)];
    const ids=rows.map(row=>row.querySelector('[data-health-id]')?.dataset.healthId).filter(Boolean);
    const other=DashboardHealth.collect(state.data).find(item=>item.title==='二级渠道上级失效'&&item.detail.includes('QA其他问题'));
    window.__QA_HEALTH_PERSIST=window.persist;window.__QA_HEALTH_PERSIST_CALLS=0;
    window.persist=label=>{window.__QA_HEALTH_PERSIST_CALLS++;return window.__QA_HEALTH_PERSIST(label);};
    return {type,ids,otherId:other?.id,otherBefore:state.data.meta.health_actions?.[other?.id]||null,countText:document.getElementById('data-health-batch-count').textContent};
  });
  assert(batchFixture.type&&batchFixture.ids.length>=2&&batchFixture.countText.includes(String(batchFixture.ids.length)),'同类问题没有正确分组或统计');
  await page.click('#data-health-batch-defer');
  await page.waitForTimeout(160);
  const batchDeferred=await page.evaluate(fixture=>({calls:window.__QA_HEALTH_PERSIST_CALLS,statuses:fixture.ids.map(id=>state.data.meta.health_actions?.[id]?.status),other:state.data.meta.health_actions?.[fixture.otherId]||null}),batchFixture);
  assert(batchDeferred.calls===1&&batchDeferred.statuses.every(status=>status==='deferred'),'批量暂缓没有一次完成或重复保存');
  assert(JSON.stringify(batchDeferred.other)===JSON.stringify(batchFixture.otherBefore),'批量操作误处理了其他问题类型');

  await page.selectOption('#data-health-status','deferred');
  await page.selectOption('#data-health-batch-type',batchFixture.type);
  await page.click('#data-health-batch-restore');
  await page.waitForTimeout(160);
  await page.selectOption('#data-health-status','pending');
  await page.selectOption('#data-health-batch-type',batchFixture.type);
  await page.click('#data-health-batch-accept');
  await page.waitForTimeout(160);
  const batchAccepted=await page.evaluate(fixture=>fixture.ids.map(id=>state.data.meta.health_actions?.[id]?.status),batchFixture);
  assert(batchAccepted.every(status=>status==='accepted'),'批量确认例外没有覆盖全部同类问题');
  await page.selectOption('#data-health-status','accepted');
  await page.selectOption('#data-health-batch-type',batchFixture.type);
  await page.click('#data-health-batch-restore');
  await page.waitForTimeout(160);

  await page.selectOption('#data-health-status','pending');
  await page.selectOption('#data-health-batch-type',batchFixture.type);
  await page.evaluate(()=>{window.__QA_HEALTH_BEFORE_FAILURE=JSON.stringify(state.data.meta.health_actions||{});window.persist=()=>Promise.reject(new Error('QA批量保存失败'));});
  await page.click('#data-health-batch-accept');
  await page.waitForTimeout(180);
  const batchRollback=await page.evaluate(()=>{const result={same:JSON.stringify(state.data.meta.health_actions||{})===window.__QA_HEALTH_BEFORE_FAILURE,toast:document.getElementById('toast')?.textContent||''};window.persist=window.__QA_HEALTH_PERSIST;return result;});
  assert(batchRollback.same&&batchRollback.toast.includes('已恢复修改前状态'),'批量保存失败后没有完整回滚');
  await page.click('#data-health-close');

  await page.setViewportSize({width:390,height:844});
  await page.click('[data-operations-open="data-health-open"]');
  await page.waitForSelector('#data-health-modal.show');
  await page.waitForTimeout(350);
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth+1);
  assert(!overflow,'手机端数据健中心出现页面横向溢出');
  await page.screenshot({path:path.resolve(__dirname,'data-health-mobile.png'),fullPage:false});

  assert(errors.length===0,`console errors: ${errors.join(' | ')}`);
  await browser.close();
  console.log(JSON.stringify({modules,currentChannelDateIssues,logResult,healthChecks,healthLeadFixture,healthLeadNavigation,rollingChecks,batchFixture,batchDeferred,batchAccepted,batchRollback,errors},null,2));
})().catch(error=>{console.error(error);process.exit(1);});
