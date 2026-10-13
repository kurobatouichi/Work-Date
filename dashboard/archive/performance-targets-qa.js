const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const root=path.resolve(__dirname,'..');
const url=process.env.DASHBOARD_URL||pathToFileURL(path.join(root,'index.html')).href;
const outputDir=path.join(__dirname,'performance-targets-audit');
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

async function targetCount(page,month){
  return page.evaluate(month=>(state.data.meta.performance_targets||[]).filter(item=>item.month===month&&item.tier1_id==='all'&&item.tier2_id==='all'&&item.tier3_code==='all').length,month);
}

(async()=>{
  fs.mkdirSync(outputDir,{recursive:true});
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  await page.goto(url);
  await page.waitForSelector('#target-progress-card',{state:'attached'});

  const baseline=await page.evaluate(()=>{
    const month=eventToday().slice(0,7),tier2=state.data.channels.tier2.find(item=>item.active!==false);
    if(!tier2)throw new Error('专项测试需要至少一个启用的二级渠道');
    persist=()=>Promise.resolve();
    state.data.meta.performance_targets=[];
    state.data.activities.push({
      code:'QA-PERFORMANCE-TARGET',name:'QA经营目标活动',tier2_id:tier2.id,
      date:eventToday(),leads:20,valid_customers:8,opportunities:3,
      cost_exhibition:2000,cost_travel:500,cost_labor:0
    });
    clearAggCache();DashboardTargets.render();DashboardActions.render();
    const snapshot=DashboardTargets.collect(month,{tier1:'all',tier2:'all',tier3:'all'});
    const expected=totalAgg(aggregateByTier2({
      period:'all',rangeStart:month,rangeEnd:month,tier1:'all',tier2:'all',tier3:'all',
      revenueView:'all',partnerView:'revenue',attributionMode:state.filters.attributionMode||'primary'
    }));
    expected.signed=signedCustomerIds({
      period:'all',rangeStart:month,rangeEnd:month,tier1:'all',tier2:'all',tier3:'all',
      revenueView:'all',partnerView:'revenue',attributionMode:state.filters.attributionMode||'primary'
    }).size;
    return {month,actual:snapshot.actual,expected};
  });
  ['leads','valid_customers','opportunities','signed','revenue','cost_total'].forEach(key=>{
    assert(Math.abs((baseline.actual[key]||0)-(baseline.expected[key]||0))<0.01,`${key}实际值与现有聚合口径不一致`);
  });

  await page.click('[data-operations-open="target-manage-open"]');
  await page.waitForSelector('#target-modal.show');
  await page.fill('#target-month',baseline.month);
  await page.fill('#target-leads_target','1000');
  await page.fill('#target-valid_target','500');
  await page.fill('#target-opportunities_target','300');
  await page.fill('#target-signed_target','100');
  await page.fill('#target-revenue_target','10000000');
  await page.fill('#target-cost_budget','100');
  await page.fill('#target-valid_rate_target','40');
  await page.fill('#target-sign_rate_target','5');
  await page.fill('#target-exposure_target','1000000');
  await page.fill('#target-design_on_time_target','90');
  await page.fill('#target-owner','QA负责人');
  await page.fill('#target-note','第五阶段专项测试');
  await page.click('#target-save');
  await page.waitForTimeout(100);
  assert(await targetCount(page,baseline.month)===1,'首次保存没有生成唯一目标');

  const firstSave=await page.evaluate(month=>{
    const item=DashboardTargets.findTarget(month,{tier1:'all',tier2:'all',tier3:'all'});
    const snapshot=DashboardTargets.collect(month,{tier1:'all',tier2:'all',tier3:'all'});
    return {
      id:item?.id,owner:item?.owner,leadRatio:snapshot.metrics.find(row=>row.key==='leads')?.ratio,
      budgetRatio:snapshot.metrics.find(row=>row.key==='cost_total')?.ratio,
      validRateTarget:snapshot.metrics.find(row=>row.key==='valid_rate')?.target,
      cardCount:document.querySelectorAll('#target-progress-grid .target-progress-item').length,
      badge:document.getElementById('target-progress-badge')?.textContent
    };
  },baseline.month);
  assert(firstSave.id&&firstSave.owner==='QA负责人','目标字段没有正确保存');
  assert(firstSave.cardCount===10,'首页没有显示十项经营目标');
  assert(firstSave.validRateTarget===.4,'百分比目标没有按0到1口径保存');
  assert(Math.abs(firstSave.leadRatio-baseline.actual.leads/1000)<0.0001,'线索达成率计算错误');
  assert(Math.abs(firstSave.budgetRatio-baseline.actual.cost_total/100)<0.0001,'预算使用率计算错误');
  assert(/预警/.test(firstSave.badge),'超预算后首页没有显示预警状态');

  await page.click('#target-clear');
  await page.fill('#target-month',baseline.month);
  await page.fill('#target-leads_target','1200');
  await page.fill('#target-valid_target','500');
  await page.fill('#target-opportunities_target','300');
  await page.fill('#target-signed_target','100');
  await page.fill('#target-revenue_target','12000000');
  await page.fill('#target-cost_budget','100');
  await page.fill('#target-valid_rate_target','45');
  await page.fill('#target-sign_rate_target','6');
  await page.fill('#target-exposure_target','1200000');
  await page.fill('#target-design_on_time_target','92');
  await page.fill('#target-owner','QA负责人');
  await page.click('#target-save');
  await page.waitForTimeout(100);
  assert(await targetCount(page,baseline.month)===1,'相同月份和渠道范围被重复保存');
  const updated=await page.evaluate(month=>DashboardTargets.findTarget(month,{tier1:'all',tier2:'all',tier3:'all'}),baseline.month);
  assert(updated.id===firstSave.id&&updated.leads_target===1200,'重复范围没有更新原目标');

  const alert=await page.evaluate(()=>{
    DashboardActions.render();
    const item=DashboardActions.collect(state.data).find(row=>row.type==='target-risk'&&row.targetId);
    return item?{id:item.id,targetId:item.targetId,priority:item.priority,title:item.title}:null;
  });
  assert(alert&&alert.targetId===firstSave.id,'超预算没有进入经营行动中心');
  assert(alert.priority==='critical'&&alert.title.startsWith('预算超支'),'预算预警级别或标题错误');
  const paceAlert=await page.evaluate(month=>{
    const item=DashboardTargets.findTarget(month,{tier1:'all',tier2:'all',tier3:'all'});
    item.cost_budget=999999999;
    const alert=DashboardTargets.collectAlerts(state.data).find(row=>row.targetId===item.id);
    item.cost_budget=100;
    return alert?{priority:alert.priority,title:alert.title,detail:alert.detail}:null;
  },baseline.month);
  assert(paceAlert&&paceAlert.priority==='high'&&paceAlert.title.startsWith('目标进度落后'),'线索或营业额落后时没有生成进度预警');
  await page.click('#target-modal-close');
  if(await page.locator('#operations-workbench-body').evaluate(node=>node.hidden))await page.click('#operations-detail-toggle');
  await page.click('#target-progress-grid .target-progress-item:first-child');
  await page.waitForSelector('#target-modal.show');
  const cardOpened=await page.evaluate(()=>({title:document.getElementById('target-editor-title')?.textContent,month:document.getElementById('target-month')?.value,owner:document.getElementById('target-owner')?.value}));
  assert(cardOpened.title==='编辑经营目标'&&cardOpened.month===baseline.month&&cardOpened.owner==='QA负责人','点击目标进度卡没有打开当前目标');
  await page.click('#target-modal-close');
  await page.click('[data-operations-open="action-center-open"]');
  await page.waitForSelector('#action-center-modal.show');
  await page.selectOption('#action-center-type','target-risk');
  assert(await page.locator('#action-center-list .action-center-row').count()>=1,'目标预警筛选没有显示事项');
  await page.locator(`#action-center-list [data-action-open="${alert.id}"]`).click();
  await page.waitForSelector('#target-modal.show');
  const opened=await page.evaluate(()=>({title:document.getElementById('target-editor-title')?.textContent,month:document.getElementById('target-month')?.value,owner:document.getElementById('target-owner')?.value}));
  assert(opened.title==='编辑经营目标'&&opened.month===baseline.month&&opened.owner==='QA负责人','目标预警没有打开对应目标');

  const rollback=await page.evaluate(async month=>{
    const before=DashboardTargets.findTarget(month,{tier1:'all',tier2:'all',tier3:'all'}).revenue_target;
    persist=()=>Promise.reject(new Error('QA模拟保存失败'));
    document.getElementById('target-revenue_target').value=before+999;
    document.getElementById('target-save').click();
    await new Promise(resolve=>setTimeout(resolve,80));
    const after=DashboardTargets.findTarget(month,{tier1:'all',tier2:'all',tier3:'all'}).revenue_target;
    persist=()=>Promise.resolve();
    return {before,after,toast:document.getElementById('toast')?.textContent};
  },baseline.month);
  assert(rollback.before===rollback.after,'保存失败后目标数据没有回滚');
  assert(/保存失败/.test(rollback.toast),'保存失败没有给出明确反馈');

  await page.evaluate(id=>{DashboardTargets.open(id);document.getElementById('toast')?.classList.remove('show');},firstSave.id);
  await page.waitForTimeout(280);
  await page.screenshot({path:path.join(outputDir,'desktop-target-editor.png'),fullPage:false});
  await page.click('#target-modal-close');
  await page.setViewportSize({width:390,height:844});
  if(await page.locator('#operations-workbench-body').evaluate(node=>node.hidden))await page.click('#operations-detail-toggle');
  await page.evaluate(()=>{DashboardTargets.render();window.scrollTo(0,document.getElementById('target-progress-card').offsetTop-80);});
  await page.waitForTimeout(280);
  const mobileCard=await page.evaluate(()=>{
    const card=document.getElementById('target-progress-card').getBoundingClientRect();
    return {documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,left:card.left,right:card.right};
  });
  assert(mobileCard.documentWidth<=mobileCard.viewportWidth+1,'手机端经营目标造成页面横向溢出');
  assert(mobileCard.left>=-1&&mobileCard.right<=mobileCard.viewportWidth+1,'手机端经营目标卡片越出视口');
  await page.screenshot({path:path.join(outputDir,'mobile-target-card.png'),fullPage:false});
  await page.click('[data-operations-open="target-manage-open"]');
  await page.waitForSelector('#target-modal.show');
  await page.waitForTimeout(280);
  const mobileModal=await page.evaluate(()=>{
    const modal=document.querySelector('#target-modal .modal'),body=document.querySelector('#target-modal .modal-body'),rect=modal.getBoundingClientRect();
    return {left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,viewportWidth:innerWidth,viewportHeight:innerHeight,scrollWidth:body.scrollWidth,clientWidth:body.clientWidth};
  });
  assert(mobileModal.left>=-1&&mobileModal.right<=mobileModal.viewportWidth+1,'手机端目标弹窗横向越界');
  assert(mobileModal.top>=-1&&mobileModal.bottom<=mobileModal.viewportHeight+1,'手机端目标弹窗纵向越界');
  assert(mobileModal.scrollWidth<=mobileModal.clientWidth+1,'手机端目标弹窗主体横向溢出');
  await page.screenshot({path:path.join(outputDir,'mobile-target-editor.png'),fullPage:false});

  await browser.close();
  assert(!errors.length,`运行错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,month:baseline.month,actuals:baseline.actual,targetId:firstSave.id,alert,mobileCard,mobileModal,errors},null,2));
})().catch(error=>{console.error(error);process.exit(1);});
