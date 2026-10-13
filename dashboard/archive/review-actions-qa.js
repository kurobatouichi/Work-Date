const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const root=path.resolve(__dirname,'..');
const url=process.env.DASHBOARD_URL||pathToFileURL(path.join(root,'index.html')).href;
const outputDir=path.join(__dirname,'review-actions-audit');
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

(async()=>{
  fs.mkdirSync(outputDir,{recursive:true});
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  await page.goto(url);
  await page.waitForSelector('#performance-review-open',{state:'attached'});
  await page.evaluate(()=>{
    eventToday=()=> '2026-07-20';
    persist=()=>Promise.resolve();
    state.data.meta.performance_reviews=[];
    DashboardReviews.render();DashboardActions.render();
  });

  await page.click('[data-operations-open="performance-review-open"]');
  await page.waitForSelector('#performance-review-modal.show');
  await page.fill('#review-month','2026-06');
  await page.fill('#review-owner','复盘总负责人');
  await page.fill('#review-conclusion','第七阶段行动追踪专项测试');
  await page.fill('#review-actions','- 补齐重点线索跟进\n2. 复核活动预算并形成结论');
  await page.selectOption('#review-status','final');
  await page.click('#review-action-seed');
  assert(await page.locator('#review-action-list .review-action-row').count()===2,'没有按行生成两条复盘行动');

  const generated=await page.locator('#review-action-list .review-action-row').evaluateAll(rows=>rows.map(row=>({
    title:row.querySelector('[data-review-action-field="title"]').value,
    owner:row.querySelector('[data-review-action-field="owner"]').value,
    due:row.querySelector('[data-review-action-field="due_date"]').value
  })));
  assert(generated[0].title==='补齐重点线索跟进'&&generated[1].title==='复核活动预算并形成结论','行动项没有清理项目符号');
  assert(generated.every(item=>item.owner==='复盘总负责人'),'生成行动项没有继承复盘负责人');
  assert(generated.every(item=>item.due==='2026-07-31'),'行动项默认截止日期不是复盘次月末');

  await page.click('#review-action-add');
  assert(await page.locator('#review-action-list .review-action-row').count()===3,'手工新增行动项失败');
  await page.locator('#review-action-list .review-action-row').nth(2).locator('[data-review-action-field="title"]').fill('临时行动');
  await page.locator('#review-action-list .review-action-row').nth(2).locator('[data-review-action-delete]').click();
  assert(await page.locator('#review-action-list .review-action-row').count()===2,'删除行动项失败');

  const firstRow=page.locator('#review-action-list .review-action-row').first();
  const secondRow=page.locator('#review-action-list .review-action-row').nth(1);
  await firstRow.locator('[data-review-action-field="owner"]').fill('吴涛');
  await firstRow.locator('[data-review-action-field="priority"]').selectOption('high');
  await firstRow.locator('[data-review-action-field="status"]').selectOption('doing');
  await secondRow.locator('[data-review-action-field="due_date"]').fill('2026-07-10');
  await page.click('#review-save');
  await page.waitForTimeout(120);

  const saved=await page.evaluate(()=>{
    const item=DashboardReviews.findReview('2026-06',{tier1:'all',tier2:'all',tier3:'all'}),alerts=DashboardActions.collect(state.data);
    return {id:item?.id,status:item?.status,actions:item?.action_items,badge:document.getElementById('performance-review-badge')?.textContent,reviewAlerts:alerts.filter(row=>row.type==='review-action'),monthlyAlerts:alerts.filter(row=>row.type==='monthly-review'),history:document.getElementById('review-list')?.textContent};
  });
  assert(saved.id&&saved.status==='final'&&saved.actions.length===2,'结构化行动项没有随复盘保存');
  assert(saved.actions[0].owner==='吴涛'&&saved.actions[0].status==='doing','行动负责人或状态保存错误');
  assert(saved.reviewAlerts.length===2&&saved.monthlyAlerts.length===0,'定稿后的复盘行动提醒数量错误');
  assert(saved.reviewAlerts.some(item=>item.priority==='critical'),'逾期超过7天的行动没有升级为紧急提醒');
  assert(/2项待办/.test(saved.badge)&&/行动 0\/2/.test(saved.history),'首页或历史记录没有显示行动进度');

  const firstAction=saved.actions[0],firstAlert=saved.reviewAlerts.find(item=>item.sourceId===firstAction.id);
  await page.click('#review-modal-close');
  await page.click('[data-operations-open="action-center-open"]');
  await page.waitForSelector('#action-center-modal.show');
  await page.selectOption('#action-center-type','review-action');
  assert(await page.locator('#action-center-list .action-center-row').count()===2,'行动中心没有显示两条复盘行动');
  await page.locator(`#action-center-list [data-action-open="${firstAlert.id}"]`).click();
  await page.waitForSelector('#performance-review-modal.show');
  assert(await page.inputValue('#review-month')==='2026-06','行动提醒没有打开来源复盘');

  const openedRow=page.locator(`[data-review-action-id="${firstAction.id}"]`);
  await openedRow.locator('[data-review-action-field="status"]').selectOption('done');
  await page.click('#review-save');
  await page.waitForTimeout(120);
  const completed=await page.evaluate(id=>{
    const item=DashboardReviews.findReview('2026-06',{tier1:'all',tier2:'all',tier3:'all'});
    return {status:item.action_items.find(action=>action.id===id)?.status,alerts:DashboardActions.collect(state.data).filter(row=>row.type==='review-action'),history:document.getElementById('review-list')?.textContent,badge:document.getElementById('performance-review-badge')?.textContent};
  },firstAction.id);
  assert(completed.status==='done'&&completed.alerts.length===1,'完成行动后没有自动移出提醒');
  assert(/行动 1\/2/.test(completed.history)&&/1项待办/.test(completed.badge),'完成后进度没有同步更新');

  const remainingId=completed.alerts[0].sourceId;
  const rollback=await page.evaluate(async remainingId=>{
    const before=DashboardReviews.findReview('2026-06',{tier1:'all',tier2:'all',tier3:'all'}).action_items.find(item=>item.id===remainingId).status;
    persist=()=>Promise.reject(new Error('QA模拟行动保存失败'));
    document.querySelector(`[data-review-action-id="${remainingId}"] [data-review-action-field="status"]`).value='done';
    document.querySelector(`[data-review-action-id="${remainingId}"] [data-review-action-field="status"]`).dispatchEvent(new Event('change',{bubbles:true}));
    document.getElementById('review-save').click();
    await new Promise(resolve=>setTimeout(resolve,120));
    const after=DashboardReviews.findReview('2026-06',{tier1:'all',tier2:'all',tier3:'all'}).action_items.find(item=>item.id===remainingId).status;
    persist=()=>Promise.resolve();
    return {before,after,toast:document.getElementById('toast')?.textContent};
  },remainingId);
  assert(rollback.before===rollback.after,'行动项保存失败后没有回滚');
  assert(/保存失败/.test(rollback.toast),'行动项保存失败没有明确反馈');

  await page.evaluate(id=>{DashboardReviews.open(id);document.getElementById('toast')?.classList.remove('show');},saved.id);
  await page.locator('.review-action-section').scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await page.locator('.review-action-section').screenshot({path:path.join(outputDir,'desktop-review-actions.png')});
  await page.setViewportSize({width:390,height:844});
  await page.locator('.review-action-section').scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  const mobile=await page.evaluate(()=>{
    const section=document.querySelector('.review-action-section'),body=document.querySelector('#performance-review-modal .modal-body'),rect=section.getBoundingClientRect();
    return {documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,left:rect.left,right:rect.right,bodyScrollWidth:body.scrollWidth,bodyClientWidth:body.clientWidth};
  });
  assert(mobile.documentWidth<=mobile.viewportWidth+1,'手机端复盘行动造成页面横向溢出');
  assert(mobile.left>=-1&&mobile.right<=mobile.viewportWidth+1,'手机端行动项区域越出视口');
  assert(mobile.bodyScrollWidth<=mobile.bodyClientWidth+1,'手机端复盘弹窗主体横向溢出');
  await page.locator('.review-action-section').screenshot({path:path.join(outputDir,'mobile-review-actions.png')});

  await browser.close();
  assert(!errors.length,`运行错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,reviewId:saved.id,alerts:saved.reviewAlerts.length,remainingAlerts:completed.alerts.length,mobile,errors},null,2));
})().catch(error=>{console.error(error);process.exit(1);});
