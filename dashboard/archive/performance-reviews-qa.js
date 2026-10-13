const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const root=path.resolve(__dirname,'..');
const url=process.env.DASHBOARD_URL||pathToFileURL(path.join(root,'index.html')).href;
const outputDir=path.join(__dirname,'performance-reviews-audit');
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

async function reviewCount(page,month){
  return page.evaluate(month=>(state.data.meta.performance_reviews||[]).filter(item=>item.month===month&&item.tier1_id==='all'&&item.tier2_id==='all'&&item.tier3_code==='all').length,month);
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
  await page.waitForSelector('#performance-review-badge');

  const baseline=await page.evaluate(()=>{
    eventToday=()=> '2026-07-20';
    persist=()=>Promise.resolve();
    const month='2026-06',tier2=state.data.channels.tier2.find(item=>item.active!==false);
    if(!tier2)throw new Error('专项测试需要至少一个启用的二级渠道');
    state.data.meta.performance_reviews=[];
    state.data.meta.performance_targets=[{
      id:'QA-REVIEW-TARGET',month,tier1_id:'all',tier2_id:'all',tier3_code:'all',
      leads_target:100,valid_target:50,opportunities_target:20,signed_target:10,
      revenue_target:1000000,cost_budget:100000,owner:'QA负责人'
    }];
    state.data.activities.push({
      code:'QA-PERFORMANCE-REVIEW',name:'QA月度复盘活动',tier2_id:tier2.id,
      date:'2026-06-15',leads:20,valid_customers:8,opportunities:3,
      cost_exhibition:2000,cost_travel:500,cost_labor:0
    });
    clearAggCache();DashboardTargets.render();DashboardReviews.render();DashboardActions.render();
    const review=DashboardReviews.collect(month,{tier1:'all',tier2:'all',tier3:'all'});
    const target=DashboardTargets.collect(month,{tier1:'all',tier2:'all',tier3:'all'});
    return {month,review,target:{actual:target.actual,metrics:target.metrics.map(item=>({key:item.key,target:item.target,ratio:item.ratio}))}};
  });

  ['leads','valid_customers','opportunities','signed','revenue','cost_total'].forEach(key=>{
    const targetMetric=baseline.target.metrics.find(item=>item.key===key);
    assert(Math.abs((baseline.review.actual[key]||0)-(baseline.target.actual[key]||0))<0.01,`${key}复盘实际值与经营目标口径不一致`);
    assert(Math.abs((baseline.review.targets[key]||0)-(targetMetric?.target||0))<0.01,`${key}复盘目标快照不一致`);
    const left=baseline.review.ratios[key],right=targetMetric?.ratio;
    assert(left===right||Math.abs(left-right)<0.0001,`${key}复盘达成率不一致`);
  });
  assert(baseline.review.target_id==='QA-REVIEW-TARGET','复盘快照没有关联对应经营目标');

  const draft=await page.evaluate(snapshot=>DashboardReviews.generateDraft(snapshot),baseline.review);
  assert(draft.conclusion&&draft.reasons&&draft.actions,'自动复盘草稿字段不完整');

  await page.click('[data-operations-open="performance-review-open"]');
  await page.waitForSelector('#performance-review-modal.show');
  await page.fill('#review-month',baseline.month);
  await page.fill('#review-owner','QA复盘负责人');
  await page.fill('#review-conclusion',draft.conclusion);
  await page.fill('#review-reasons',draft.reasons);
  await page.fill('#review-actions',draft.actions);
  await page.selectOption('#review-status','draft');
  await page.click('#review-save');
  await page.waitForTimeout(100);
  assert(await reviewCount(page,baseline.month)===1,'首次保存没有生成唯一月度复盘');

  const firstSave=await page.evaluate(month=>{
    const item=DashboardReviews.findReview(month,{tier1:'all',tier2:'all',tier3:'all'});
    return {id:item?.id,status:item?.status,owner:item?.owner,snapshot:item?.snapshot,badge:document.getElementById('performance-review-badge')?.textContent};
  },baseline.month);
  assert(firstSave.id&&firstSave.status==='draft'&&firstSave.owner==='QA复盘负责人','草稿字段没有正确保存');
  assert(firstSave.snapshot.actual.leads===baseline.review.actual.leads,'保存时没有冻结实际值快照');
  assert(/草稿/.test(firstSave.badge),'首页没有显示上月复盘草稿状态');

  await page.click('#review-new');
  await page.fill('#review-month',baseline.month);
  await page.fill('#review-owner','QA更新负责人');
  await page.fill('#review-conclusion','更新后的复盘结论');
  await page.fill('#review-reasons',draft.reasons);
  await page.fill('#review-actions',draft.actions);
  await page.selectOption('#review-status','draft');
  await page.click('#review-save');
  await page.waitForTimeout(100);
  assert(await reviewCount(page,baseline.month)===1,'相同月份和渠道范围被重复保存');
  const updated=await page.evaluate(month=>DashboardReviews.findReview(month,{tier1:'all',tier2:'all',tier3:'all'}),baseline.month);
  assert(updated.id===firstSave.id&&updated.owner==='QA更新负责人','重复范围没有更新原复盘');

  const alert=await page.evaluate(()=>{
    DashboardActions.render();
    const item=DashboardActions.collect(state.data).find(row=>row.type==='monthly-review');
    return item?{id:item.id,reviewId:item.reviewId,reviewMonth:item.reviewMonth,priority:item.priority,title:item.title}:null;
  });
  assert(alert&&alert.reviewId===firstSave.id,'草稿复盘没有进入经营行动中心');
  assert(alert.priority==='medium'&&/经营复盘/.test(alert.title),'复盘提醒级别或标题错误');

  await page.click('#review-modal-close');
  await page.click('[data-operations-open="action-center-open"]');
  await page.waitForSelector('#action-center-modal.show');
  await page.selectOption('#action-center-type','monthly-review');
  assert(await page.locator('#action-center-list .action-center-row').count()===1,'月度复盘筛选没有显示对应提醒');
  await page.locator(`#action-center-list [data-action-open="${alert.id}"]`).click();
  await page.waitForSelector('#performance-review-modal.show');
  const opened=await page.evaluate(()=>({title:document.getElementById('review-editor-title')?.textContent,month:document.getElementById('review-month')?.value,owner:document.getElementById('review-owner')?.value}));
  assert(opened.title==='编辑月度复盘'&&opened.month===baseline.month&&opened.owner==='QA更新负责人','复盘提醒没有打开对应记录');

  await page.selectOption('#review-status','final');
  await page.fill('#review-conclusion','六月经营复盘已确认定稿');
  await page.click('#review-save');
  await page.waitForTimeout(100);
  const finalized=await page.evaluate(month=>({
    item:DashboardReviews.findReview(month,{tier1:'all',tier2:'all',tier3:'all'}),
    alerts:DashboardReviews.collectAlerts(state.data),
    badge:document.getElementById('performance-review-badge')?.textContent,
    badgeClass:document.getElementById('performance-review-badge')?.className
  }),baseline.month);
  assert(finalized.item.status==='final','月度复盘没有定稿');
  assert(finalized.alerts.length===0,'定稿后仍生成月度复盘提醒');
  assert(/已定稿/.test(finalized.badge)&&/final/.test(finalized.badgeClass),'首页没有显示复盘已定稿状态');

  const rollback=await page.evaluate(async month=>{
    const before=DashboardReviews.findReview(month,{tier1:'all',tier2:'all',tier3:'all'}).conclusion;
    persist=()=>Promise.reject(new Error('QA模拟保存失败'));
    document.getElementById('review-conclusion').value='不应保留的失败内容';
    document.getElementById('review-save').click();
    await new Promise(resolve=>setTimeout(resolve,100));
    const after=DashboardReviews.findReview(month,{tier1:'all',tier2:'all',tier3:'all'}).conclusion;
    persist=()=>Promise.resolve();
    return {before,after,toast:document.getElementById('toast')?.textContent};
  },baseline.month);
  assert(rollback.before===rollback.after,'保存失败后复盘数据没有回滚');
  assert(/保存失败/.test(rollback.toast),'复盘保存失败没有明确反馈');

  await page.evaluate(id=>{DashboardReviews.open(id);document.getElementById('toast')?.classList.remove('show');},firstSave.id);
  await page.waitForTimeout(280);
  await page.screenshot({path:path.join(outputDir,'desktop-review-editor.png'),fullPage:false});
  await page.click('#review-modal-close');
  await page.setViewportSize({width:390,height:844});
  await page.click('#operations-detail-toggle');
  await page.evaluate(()=>DashboardReviews.render());
  await page.locator('.operations-workbench').scrollIntoViewIfNeeded();
  await page.waitForTimeout(280);
  const mobileCard=await page.evaluate(()=>{
    const card=document.querySelector('.operations-workbench').getBoundingClientRect();
    return {documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,left:card.left,right:card.right};
  });
  assert(mobileCard.documentWidth<=mobileCard.viewportWidth+1,'手机端月度复盘造成页面横向溢出');
  assert(mobileCard.left>=-1&&mobileCard.right<=mobileCard.viewportWidth+1,'手机端月度复盘卡片越出视口');
  await page.locator('.operations-workbench').screenshot({path:path.join(outputDir,'mobile-review-card.png')});
  await page.click('[data-operations-open="performance-review-open"]');
  await page.waitForSelector('#performance-review-modal.show');
  await page.waitForTimeout(280);
  const mobileModal=await page.evaluate(()=>{
    const modal=document.querySelector('#performance-review-modal .modal'),body=document.querySelector('#performance-review-modal .modal-body'),rect=modal.getBoundingClientRect();
    return {left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,viewportWidth:innerWidth,viewportHeight:innerHeight,scrollWidth:body.scrollWidth,clientWidth:body.clientWidth};
  });
  assert(mobileModal.left>=-1&&mobileModal.right<=mobileModal.viewportWidth+1,'手机端复盘弹窗横向越界');
  assert(mobileModal.top>=-1&&mobileModal.bottom<=mobileModal.viewportHeight+1,`手机端复盘弹窗纵向越界 ${JSON.stringify(mobileModal)}`);
  assert(mobileModal.scrollWidth<=mobileModal.clientWidth+1,'手机端复盘弹窗主体横向溢出');
  await page.screenshot({path:path.join(outputDir,'mobile-review-editor.png'),fullPage:false});

  await browser.close();
  assert(!errors.length,`运行错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,month:baseline.month,reviewId:firstSave.id,alert,mobileCard,mobileModal,errors},null,2));
})().catch(error=>{console.error(error);process.exit(1);});
