async function activateNavigation(page,view){const group=await page.evaluate(view=>window.DashboardNavigation.groups.find(group=>group.views.includes(view)).id,view);if(await page.locator('#ui-group-nav').isVisible())await page.locator(`#ui-group-nav [data-ui-group="${group}"]`).click();const target=page.locator(`#tabbar [data-view="${view}"]`);if(!await target.isVisible())await page.locator(`[data-ui-collapse="${group}"]`).click();await target.click();await page.waitForFunction(view=>document.querySelector('.view.active')?.id==='view-'+view,view);}

const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const root=path.resolve(__dirname,'..');
const url=process.env.DASHBOARD_URL||pathToFileURL(path.join(root,'index.html')).href;
const outputDir=path.join(__dirname,'action-center-audit');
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
  await page.waitForSelector('#action-center-preview',{state:'attached'});

  const injected=await page.evaluate(async()=>{
    const shift=days=>{const d=new Date(`${eventToday()}T00:00:00Z`);d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);};
    persist=()=>Promise.resolve();
    state.data.event_library.push({
      id:'EV-ACTION-QA',name:'QA行动中心活动',status:'筹备中',owner:'QA负责人',
      start_date:shift(10),registration_deadline:shift(5),next_action:'确认QA展位方案',
      tasks:[{id:'TASK-ACTION-QA',title:'完成QA展位设计',due_date:shift(-8),owner:'QA负责人',priority:'high',status:'todo'}]
    });
    state.data.leads.push({id:'LEAD-ACTION-QA',date:shift(-65),company:'QA长期未跟进客户',owner:'QA负责人',status:'new'});
    state.data.activities.push({code:'QA-ACT-INVALID',name:'QA失效渠道活动',tier2_id:'MISSING-QA-T2',date:eventToday()});
    state.data.design_requests.push({id:'DR-ACTION-QA',request_no:'DR-ACTION-QA',source:'internal_manual',title:'QA逾期设计需求',department:'市场部',designer:'QA负责人',priority:'P0',status:'in_progress',due_date:shift(-3)});
    state.data.design_requests.push({id:'DR-HISTORY-OLD-QA',request_no:'DR-HISTORY-OLD-QA',source:'history_pool',title:'QA历史旧需求',department:'市场部',designer:'QA负责人',priority:'P0',status:'in_progress',due_date:shift(-90)});
    DashboardActions.render();
    const rows=DashboardActions.collect(state.data);
    const ours=rows.filter(item=>item.id.includes('ACTION-QA')||item.detail.includes('QA失效渠道活动'));
    const oldHistory=rows.some(item=>item.id==='ACT-design-DR-HISTORY-OLD-QA');
    return {today:eventToday(),ours:ours.map(item=>({id:item.id,type:item.type,priority:item.priority,title:item.title,status:item.status})),oldHistory,preview:document.querySelectorAll('#action-center-preview .action-center-row').length};
  });

  const types=new Set(injected.ours.map(item=>item.type));
  ['event-task','registration','next-action','stale-lead','data-health','design-request'].forEach(type=>assert(types.has(type),`未生成 ${type} 行动事项`));
  assert(injected.ours.find(item=>item.type==='event-task')?.priority==='critical','逾期活动任务没有标记为紧急');
  assert(injected.ours.find(item=>item.type==='stale-lead')?.priority==='critical','超过60天线索没有标记为紧急');
  assert(injected.ours.find(item=>item.type==='registration')?.priority==='high','临近报名截止没有标记为优先');
  assert(injected.ours.find(item=>item.type==='design-request')?.priority==='critical'&&!injected.oldHistory,'设计逾期没有进入行动中心或历史旧需求没有被降噪');
  assert(injected.preview>0&&injected.preview<=5,'首页行动预览没有限制在1至5条');

  await page.click('[data-operations-open="action-center-open"]');
  await page.waitForSelector('#action-center-modal.show');
  await page.selectOption('#action-center-owner',{label:'QA负责人'});
  const ownerRows=await page.locator('#action-center-list .action-center-row').count();
  assert(ownerRows>=4,'负责人筛选没有显示对应活动和线索事项');

  const taskId='ACT-taqa-placeholder-key';
  const snoozed=await page.evaluate(async id=>{
    const before=Date.now();
    await DashboardActions.setSnooze(id,'snooze');
    const row=state.data.meta.action_snoozes?.[id];
    return {saved:!!row,status:DashboardActions.statusFor(id,state.data),pendingVisible:!!document.querySelector(`[data-action-open="${id}"]`),delayDays:(new Date(row?.until).getTime()-before)/86400000};
  },taskId);
  assert(snoozed.saved&&snoozed.status==='snoozed'&&!snoozed.pendingVisible,'暂缓7天没有从待处理列表移除');
  assert(snoozed.delayDays>6.99&&snoozed.delayDays<=7.01,`暂缓周期不是7天：${snoozed.delayDays}`);
  await page.selectOption('#action-center-status','snoozed');
  assert(await page.locator(`[data-action-open="${taskId}"]`).count()===1,'已暂缓筛选没有显示暂缓事项');
  const restored=await page.evaluate(async id=>{await DashboardActions.setSnooze(id,'restore');return !state.data.meta.action_snoozes?.[id]&&DashboardActions.statusFor(id,state.data)==='pending';},taskId);
  assert(restored,'恢复待处理没有清除暂缓状态');

  await page.selectOption('#action-center-status','pending');
  const closed=await page.evaluate(async id=>{
    await DashboardActions.setSnooze(id,'close');
    return {saved:state.data.meta.action_snoozes?.[id]?.status,status:DashboardActions.statusFor(id,state.data),pendingVisible:!!document.querySelector(`[data-action-id="${id}"]`)};
  },taskId);
  assert(closed.saved==='closed'&&closed.status==='closed'&&!closed.pendingVisible,'闭环后事项没有从待处理列表移除');
  await page.selectOption('#action-center-status','closed');
  assert(await page.locator(`[data-action-id="${taskId}"][data-action-state="restore"]`).count()===1,'已闭环筛选没有显示恢复入口');
  assert(await page.locator(`[data-action-id="${taskId}"][data-action-state="snooze"]`).count()===0,'已闭环事项仍显示暂缓操作');
  const reopened=await page.evaluate(async id=>{await DashboardActions.setSnooze(id,'restore');return !state.data.meta.action_snoozes?.[id]&&DashboardActions.statusFor(id,state.data)==='pending';},taskId);
  assert(reopened,'已闭环事项无法恢复待处理');
  await page.selectOption('#action-center-status','all');
  assert(await page.locator('#action-center-list').innerText().then(text=>!text.includes('暂缓3天')),'行动中心仍出现旧的暂缓3天文案');

  await page.evaluate(()=>DashboardActions.openAction('ACT-registration-EV-ACTION-QA'));
  const eventNav=await page.evaluate(()=>({view:document.querySelector('#view-eventlib')?.classList.contains('active'),section:state.eventUi.section,event:state.eventUi.taskEvent}));
  assert(eventNav.view&&eventNav.section==='tasks'&&eventNav.event==='EV-ACTION-QA','活动事项没有直达对应活动待办');

  await page.evaluate(()=>{DashboardActions.render();DashboardActions.openAction('ACT-lead-LEAD-ACTION-QA');});
  const leadNav=await page.evaluate(()=>({view:document.querySelector('#view-entry-lead')?.classList.contains('active'),editing:state.editingLead}));
  assert(leadNav.view&&leadNav.editing==='LEAD-ACTION-QA','线索事项没有直达对应线索编辑');

  await page.evaluate(()=>{DashboardActions.render();DashboardActions.openAction('ACT-design-DR-ACTION-QA');});
  const designNav=await page.evaluate(()=>({view:document.querySelector('#view-design-requests')?.classList.contains('active'),title:document.querySelector('#dr-modal-title')?.textContent.trim()}));
  assert(designNav.view&&designNav.title==='QA逾期设计需求','设计事项没有直达对应需求详情');
  await page.click('button[data-dr-close-modal]');
  await page.waitForSelector('[data-dr-close-modal]',{state:'detached'});
  const designContext=await page.evaluate(()=>({
    shown:document.getElementById('action-center-modal')?.classList.contains('show'),
    context:document.getElementById('action-center-modal')?.classList.contains('context-mode'),
    ariaModal:document.querySelector('#action-center-modal [role="dialog"]')?.getAttribute('aria-modal')
  }));
  assert(designContext.shown&&designContext.context&&designContext.ariaModal==='false','关闭设计需求详情后没有返回保持中的行动中心');

  const healthId=await page.evaluate(()=>DashboardActions.collect(state.data).find(item=>item.type==='data-health'&&item.detail.includes('QA失效渠道活动'))?.id||'');
  assert(healthId,'没有找到专项数据风险事项');
  await page.evaluate(id=>{DashboardActions.render();DashboardActions.openAction(id);},healthId);
  assert(await page.locator('#view-channels.active').count()===1,'数据风险事项没有直达渠道处理页');

  await activateNavigation(page,'dash');
  await page.setViewportSize({width:390,height:844});
  await page.click('#operations-detail-toggle');
  await page.evaluate(()=>{DashboardActions.render();window.scrollTo(0,0);});
  await page.waitForTimeout(280);
  const mobile=await page.evaluate(()=>{
    const card=document.getElementById('action-center-card').getBoundingClientRect();
    return {documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,cardLeft:card.left,cardRight:card.right};
  });
  assert(mobile.documentWidth<=mobile.viewportWidth+1,'手机端行动中心造成页面横向溢出');
  assert(mobile.cardLeft>=-1&&mobile.cardRight<=mobile.viewportWidth+1,'手机端行动中心卡片越出视口');
  await page.screenshot({path:path.join(outputDir,'mobile-dashboard.png'),fullPage:false});
  await page.click('[data-operations-open="action-center-open"]');
  await page.waitForSelector('#action-center-modal.show');
  await page.waitForTimeout(280);
  await page.selectOption('#action-center-status','pending');
  await page.selectOption('#action-center-type','all');
  await page.selectOption('#action-center-owner','all');
  await page.waitForTimeout(80);
  const modalMobile=await page.evaluate(()=>{const mask=document.getElementById('action-center-modal'),modal=mask.querySelector('.modal'),rect=modal.getBoundingClientRect(),style=getComputedStyle(mask);return {left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,width:rect.width,height:rect.height,viewportWidth:innerWidth,viewportHeight:innerHeight,display:style.display,opacity:style.opacity,zIndex:style.zIndex};});
  assert(modalMobile.display==='flex'&&Number(modalMobile.opacity||1)>0,`手机端行动中心弹窗没有真正显示：${JSON.stringify(modalMobile)}`);
  assert(modalMobile.left>=-1&&modalMobile.right<=modalMobile.viewportWidth+1,'手机端行动中心弹窗越出视口');
  assert(modalMobile.top>=-1&&modalMobile.top<modalMobile.viewportHeight,'手机端行动中心弹窗不在当前可视区域');
  await page.screenshot({path:path.join(outputDir,'mobile-modal.png'),fullPage:false});

  await browser.close();
  assert(!errors.length,`运行错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,types:[...types],ownerRows,mobile,modalMobile,errors},null,2));
})().catch(error=>{console.error(error);process.exit(1);});
