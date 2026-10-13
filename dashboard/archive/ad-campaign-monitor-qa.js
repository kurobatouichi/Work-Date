const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const {VERSION_SELECTOR,assertVersionMatchesSource}=require('./qa-contract');

const root=path.resolve(__dirname,'..');
const pagePath=path.join(root,'index.html');
const url=process.env.DASHBOARD_URL||pathToFileURL(pagePath).href;
const output=path.join(__dirname,'ad-campaign-monitor');
const report={url,checks:{},errors:[],screenshots:{}};

function assert(condition,message){if(!condition)throw new Error(message);}

async function campaignChannelState(page){
  return page.evaluate(()=>({
    tier1Count:state.data.channels.tier1.length,
    tier2Count:state.data.channels.tier2.length,
    tier3Count:state.data.activities.filter(item=>!item.tier3_parent_code).length,
    tier1:document.querySelector('#ad-campaign-tier1').value,
    tier2:document.querySelector('#ad-campaign-tier2').value,
    tier3:document.querySelector('#ad-campaign-tier3').value,
    activity:document.querySelector('#ad-campaign-activity').value,
  }));
}

async function verifyCampaignChannelCancel(page,level){
  const before=await campaignChannelState(page),button=page.locator(`#ad-campaign-add-${level}`);
  page.once('dialog',dialog=>dialog.dismiss());
  await button.click();
  const after=await campaignChannelState(page);
  assert(JSON.stringify(after)===JSON.stringify(before),`${level} 取消后数据或选中值发生变化`);
  assert(await button.getAttribute('aria-busy')===null&&!await button.isDisabled(),`${level} 取消后按钮状态未恢复`);
  return after;
}

async function verifyCampaignChannelFailure(page,level,name,reason){
  const before=await campaignChannelState(page),button=page.locator(`#ad-campaign-add-${level}`);
  await page.evaluate(({name,reason,level})=>{
    const originalPersist=persist,originalPrompt=window.prompt;
    window.__QA_AD_CHANNEL_RESTORE=()=>{persist=originalPersist;window.prompt=originalPrompt;delete window.__QA_AD_CHANNEL_RESTORE;delete window.__QA_AD_CHANNEL_REJECT;};
    persist=()=>new Promise((_,reject)=>{window.__QA_AD_CHANNEL_REJECT=()=>reject(new Error(reason));});
    window.prompt=()=>name;
    document.querySelector(`#ad-campaign-add-${level}`).click();
  },{name,reason,level});
  await page.waitForFunction(level=>{const target=document.querySelector(`#ad-campaign-add-${level}`);return target?.disabled&&target.getAttribute('aria-busy')==='true'&&target.textContent.includes('正在保存');},level);
  await page.evaluate(()=>window.__QA_AD_CHANNEL_REJECT());
  await page.waitForFunction(reason=>document.querySelector('#toast')?.textContent.includes(reason),reason);
  const after=await campaignChannelState(page),toast=await page.locator('#toast').textContent();
  assert(JSON.stringify(after)===JSON.stringify(before),`${level} 保存失败后数据或选中值未回滚`);
  assert(toast.includes('新增失败')&&toast.includes(reason),`${level} 保存失败未显示具体原因：${toast}`);
  assert(await button.getAttribute('aria-busy')===null&&!await button.isDisabled(),`${level} 保存失败后按钮状态未恢复`);
  await page.evaluate(()=>window.__QA_AD_CHANNEL_RESTORE());
  return {state:after,toast};
}

(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  const context=await browser.newContext({viewport:{width:1536,height:1024}});
  const page=await context.newPage();
  page.on('pageerror',error=>report.errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')report.errors.push(message.text());});
  await page.addInitScript(()=>{localStorage.clear();window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  await page.goto(url);
  await page.waitForSelector('#kpis .kpi');

  await page.locator('#tabbar [data-view="entry-act"]').click();
  const workspaceSwitcher=await page.evaluate(()=>{const switcher=document.querySelector('#view-entry-act .entry-view-switch'),monitor=document.getElementById('ad-monitor-open');return{labels:[...(switcher?.querySelectorAll(':scope>button')||[])].map(button=>button.textContent.trim()),monitorParent:monitor?.parentElement===switcher};});
  assert(workspaceSwitcher.labels.join('|')==='市场活动列表|投放监控|录入渠道'&&workspaceSwitcher.monitorParent,'投放监控没有并入市场渠道三段入口');
  await page.click('#ad-monitor-open');
  const monitorMode=await page.evaluate(()=>({outerActive:document.querySelector('#view-entry-act').classList.contains('active'),mode:document.querySelector('#view-entry-act').dataset.entryWorkspaceMode,panelVisible:!!document.querySelector('#view-ad-monitor').offsetParent,buttonActive:document.querySelector('#ad-monitor-open').classList.contains('active'),selected:document.querySelector('#ad-monitor-open').getAttribute('aria-selected')}));
  assert(monitorMode.outerActive&&monitorMode.mode==='monitor'&&monitorMode.panelVisible&&monitorMode.buttonActive&&monitorMode.selected==='true','投放监控未按统一工作模式激活');
  assert((await page.locator('#ad-campaign-open').textContent()).trim()==='项目管理','投放监控仍使用单项目设置入口');
  assert(await page.locator('#ad-monitor-empty').isVisible(),'无项目时未显示空状态');
  await page.click('#view-entry-act [data-entry-view-mode="list"]');
  assert(await page.locator('#view-entry-act').evaluate(el=>el.classList.contains('active')&&el.dataset.entryWorkspaceMode==='list'),'从投放监控返回后市场活动列表未恢复');
  await page.click('#ad-monitor-open');
  report.checks.workspaceSwitcher=workspaceSwitcher;

  await page.click('#ad-daily-open');
  assert(await page.locator('#ad-campaign-modal').evaluate(el=>el.classList.contains('show')),'无投放项目时点击录入日报没有打开项目管理');
  assert((await page.locator('#ad-campaign-modal-title').textContent()).trim()==='投放项目管理','无项目引导打开了错误窗口');
  const modalLayer=await page.evaluate(()=>{const modal=document.querySelector('#ad-campaign-modal'),header=document.querySelector('body>header');return{openedProjectManager:true,portaled:modal.parentElement===document.body,zIndex:Number(getComputedStyle(modal).zIndex),headerZ:Number(getComputedStyle(header).zIndex)};});
  assert(modalLayer.portaled&&modalLayer.zIndex>modalLayer.headerZ,'投放项目弹窗没有脱离页面层叠上下文，仍可能被固定导航遮挡');
  report.checks.emptyDailyEntry=modalLayer;
  await page.click('#ad-campaign-close');
  await page.click('#ad-empty-create');
  assert(await page.inputValue('#ad-campaign-owner')==='Tata','新项目负责人没有默认填入 Tata');
  assert(await page.locator('#ad-campaign-platform-options option').count()>=6,'广告平台缺少常用选项');
  await page.fill('#ad-campaign-platform','自定义QA广告平台');
  const channelCreation={cancelled:{},failed:{}};
  channelCreation.cancelled.tier1=await verifyCampaignChannelCancel(page,'tier1');
  channelCreation.failed.tier1=await verifyCampaignChannelFailure(page,'tier1','QA失败一级','QA模拟投放渠道一级保存失败');
  page.once('dialog',dialog=>dialog.accept('广告投放QA一级渠道'));
  await page.click('#ad-campaign-add-tier1');
  await page.waitForFunction(()=>document.querySelector('#ad-campaign-tier1').selectedOptions[0]?.textContent.trim()==='广告投放QA一级渠道'&&!document.querySelector('#ad-campaign-add-tier2').disabled);
  channelCreation.cancelled.tier2=await verifyCampaignChannelCancel(page,'tier2');
  channelCreation.failed.tier2=await verifyCampaignChannelFailure(page,'tier2','QA失败二级','QA模拟投放渠道二级保存失败');
  page.once('dialog',dialog=>dialog.accept('广告投放QA二级渠道'));
  await page.click('#ad-campaign-add-tier2');
  await page.waitForFunction(()=>document.querySelector('#ad-campaign-tier2').selectedOptions[0]?.textContent.trim()==='广告投放QA二级渠道'&&!document.querySelector('#ad-campaign-add-tier3').disabled);
  channelCreation.cancelled.tier3=await verifyCampaignChannelCancel(page,'tier3');
  channelCreation.failed.tier3=await verifyCampaignChannelFailure(page,'tier3','QA失败三级','QA模拟投放渠道三级保存失败');
  page.once('dialog',dialog=>dialog.accept('广告投放QA三级渠道'));
  await page.click('#ad-campaign-add-tier3');
  await page.waitForFunction(()=>document.querySelector('#ad-campaign-tier3').selectedOptions[0]?.textContent.trim()==='广告投放QA三级渠道'&&document.querySelector('#ad-campaign-activity').value===document.querySelector('#ad-campaign-tier3').value);
  const activityCode=await page.inputValue('#ad-campaign-activity');
  const channelCascade=await page.evaluate(()=>({tier1:document.querySelector('#ad-campaign-tier1').value,tier2:document.querySelector('#ad-campaign-tier2').value,tier3:document.querySelector('#ad-campaign-tier3').value,activity:document.querySelector('#ad-campaign-activity').value}));
  assert(channelCascade.tier1&&channelCascade.tier2&&channelCascade.tier3&&channelCascade.activity===channelCascade.tier3,'渠道逐级新建或关联失败');
  await page.fill('#ad-campaign-name','朋友圈广告QA项目A');
  await page.fill('#ad-campaign-start','2026-07-18');
  await page.fill('#ad-campaign-end','2026-07-31');
  await page.fill('#ad-campaign-budget','10000');
  await page.fill('#ad-campaign-target-valid','10');
  await page.locator('#ad-campaign-funnel-targets').evaluate(element=>{element.open=true;});
  await page.fill('#ad-campaign-target-impressions','25000');
  await page.fill('#ad-campaign-target-clicks','500');
  await page.fill('#ad-campaign-target-platform-leads','30');
  await page.fill('#ad-campaign-target-opportunities','4');
  await page.fill('#ad-campaign-target-signed','2');
  await page.fill('#ad-campaign-target-revenue','100000');
  assert(await page.inputValue('#ad-campaign-target-cpql')==='1000','目标 CPQL 没有按预算除以目标有效线索自动计算');
  await page.click('[data-ad-campaign-pane="phases"]');
  const emptyPhasePlan=await page.evaluate(()=>({cards:document.querySelectorAll('.ad-phase-editor').length,text:document.querySelector('#ad-phase-list')?.textContent||'',tabCount:document.querySelector('#ad-campaign-phase-tab-count')?.textContent||''}));
  assert(emptyPhasePlan.cards===0&&emptyPhasePlan.tabCount==='0'&&emptyPhasePlan.text.includes('未设置分期'),'新项目不应自动生成整体投放阶段');
  await page.click('#ad-phase-add');
  await page.locator('.ad-phase-editor').nth(0).locator('[data-ad-phase-field="end_date"]').fill('2026-07-23');
  await page.locator('.ad-phase-editor').nth(0).locator('[data-ad-phase-field="budget"]').fill('6000');
  await page.locator('.ad-phase-editor').nth(0).locator('[data-ad-phase-field="target_valid_leads"]').fill('6');
  await page.locator('.ad-phase-editor').nth(0).locator('[data-ad-phase-field="strategy"]').fill('第一期测试人群和素材组合');
  await page.click('#ad-phase-add');
  await page.locator('.ad-phase-editor').nth(1).locator('[data-ad-phase-field="budget"]').fill('4000');
  await page.locator('.ad-phase-editor').nth(1).locator('[data-ad-phase-field="target_valid_leads"]').fill('4');
  await page.locator('.ad-phase-editor').nth(1).locator('[data-ad-phase-field="strategy"]').fill('第二期放大优质人群并验收 CPQL');
  const phasePlan=await page.evaluate(()=>({cards:document.querySelectorAll('.ad-phase-editor').length,allocation:document.querySelector('#ad-phase-allocation')?.textContent||'',tabCount:document.querySelector('#ad-campaign-phase-tab-count')?.textContent||''}));
  assert(phasePlan.cards===2&&phasePlan.tabCount==='2'&&phasePlan.allocation.includes('待分配 ¥0'),'A 项目两期计划或预算分配没有正确生成');
  report.checks.projectSettings={channelCascade,activityCode,channelCreation,owner:await page.inputValue('#ad-campaign-owner'),platform:await page.inputValue('#ad-campaign-platform'),targetCpql:Number(await page.inputValue('#ad-campaign-target-cpql')),targetRevenue:Number(await page.inputValue('#ad-campaign-target-revenue'))};
  report.screenshots.desktopProjectSettings=path.join(output,'desktop-project-settings.png');
  await page.locator('#ad-campaign-modal .modal').screenshot({path:report.screenshots.desktopProjectSettings});
  await page.click('#ad-campaign-save');
  await page.waitForFunction(()=>document.querySelector('#ad-campaign-modal').classList.contains('show')&&document.querySelectorAll('[data-ad-campaign-edit]').length===1);
  assert(await page.locator('#ad-monitor-content').isVisible(),'项目保存后监控内容仍未显示');
  assert(!(await page.locator('#ad-monitor-empty').isVisible()),'项目保存后空状态仍然可见');

  const campaignA=await page.evaluate(()=>{const campaign=state.data.ad_campaigns.find(row=>row.name==='朋友圈广告QA项目A');return campaign&&{id:campaign.id,name:campaign.name,status:campaign.status,activityCode:campaign.activity_code,phases:campaign.phases};});
  assert(campaignA?.id&&campaignA.status==='running'&&campaignA.phases.length===2&&campaignA.phases.reduce((sum,phase)=>sum+phase.budget,0)===10000,'项目A没有作为含两期计划的独立项目保存');

  await page.click('#ad-campaign-new');
  assert(await page.inputValue('#ad-campaign-name')===''&&await page.inputValue('#ad-campaign-owner')==='Tata','新建项目没有清空表单或保留默认负责人');
  await page.selectOption('#ad-campaign-tier1',channelCascade.tier1);
  await page.selectOption('#ad-campaign-tier2',channelCascade.tier2);
  await page.selectOption('#ad-campaign-tier3',channelCascade.tier3);
  await page.selectOption('#ad-campaign-activity',activityCode);
  await page.fill('#ad-campaign-name','朋友圈广告QA项目B');
  await page.fill('#ad-campaign-platform','QA备用广告平台');
  await page.fill('#ad-campaign-start','2026-07-18');
  await page.fill('#ad-campaign-end','2026-07-31');
  await page.fill('#ad-campaign-budget','6000');
  await page.fill('#ad-campaign-target-valid','6');
  await page.selectOption('#ad-campaign-status','completed');
  await page.fill('#ad-campaign-note','B项目独立备注');
  const delayedSave=await page.evaluate(()=>{const original=persist;let release,calls=0;persist=()=>{calls++;return new Promise(resolve=>{release=resolve;});};document.querySelector('#ad-campaign-save').click();document.querySelector('#ad-campaign-save').click();document.querySelector('#ad-campaign-close').click();document.querySelector('#ad-campaign-modal').click();document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return new Promise(resolve=>setTimeout(()=>{const snapshot={calls,count:state.data.ad_campaigns.filter(row=>row.name==='朋友圈广告QA项目B').length,saveDisabled:document.querySelector('#ad-campaign-save').disabled,saveBusy:document.querySelector('#ad-campaign-save').getAttribute('aria-busy'),newDisabled:document.querySelector('#ad-campaign-new').disabled,closeDisabled:document.querySelector('#ad-campaign-close').disabled,modalOpen:document.querySelector('#ad-campaign-modal').classList.contains('show'),modalBusy:document.querySelector('#ad-campaign-modal').getAttribute('aria-busy')};release();persist=original;resolve(snapshot);},20));});
  assert(delayedSave.calls===1&&delayedSave.count===1&&delayedSave.saveDisabled&&delayedSave.saveBusy==='true'&&delayedSave.newDisabled&&delayedSave.closeDisabled&&delayedSave.modalOpen&&delayedSave.modalBusy==='true','项目保存中未阻止重复写入、关闭或切换项目');
  await page.waitForFunction(()=>!document.querySelector('#ad-campaign-save').disabled&&document.querySelector('#ad-campaign-save').getAttribute('aria-busy')===null&&document.querySelector('#ad-campaign-modal').getAttribute('aria-busy')===null&&document.querySelector('#ad-campaign-modal').classList.contains('show')&&document.querySelectorAll('[data-ad-campaign-edit]').length===2);

  const campaignB=await page.evaluate(()=>{const campaign=state.data.ad_campaigns.find(row=>row.name==='朋友圈广告QA项目B');return campaign&&{id:campaign.id,name:campaign.name,status:campaign.status,activityCode:campaign.activity_code,phases:campaign.phases};});
  assert(campaignB?.id&&campaignB.id!==campaignA.id&&campaignB.status==='completed'&&campaignB.activityCode===campaignA.activityCode&&campaignB.phases.length===0,'未设置分期的项目B没有以 0 期保存');
  const projectList=await page.evaluate(()=>({count:document.querySelectorAll('[data-ad-campaign-edit]').length,text:document.querySelector('#ad-campaign-list')?.textContent||'',summary:document.querySelector('#ad-campaign-summary')?.textContent||'',modalOpen:document.querySelector('#ad-campaign-modal').classList.contains('show')}));
  assert(projectList.modalOpen&&projectList.count===2&&projectList.text.includes('朋友圈广告QA项目A')&&projectList.text.includes('朋友圈广告QA项目B')&&projectList.summary.includes('已结束')&&!projectList.text.includes('0 期'),'项目管理列表没有正确展示分期与未分期项目');

  await page.click(`[data-ad-campaign-edit="${campaignA.id}"]`);
  const reopenedA=await page.evaluate(()=>({name:document.querySelector('#ad-campaign-name').value,tier1:document.querySelector('#ad-campaign-tier1').value,tier2:document.querySelector('#ad-campaign-tier2').value,tier3:document.querySelector('#ad-campaign-tier3').value,activity:document.querySelector('#ad-campaign-activity').value,owner:document.querySelector('#ad-campaign-owner').value,platform:document.querySelector('#ad-campaign-platform').value,budget:document.querySelector('#ad-campaign-budget').value,targetCpql:document.querySelector('#ad-campaign-target-cpql').value,targetImpressions:document.querySelector('#ad-campaign-target-impressions').value,targetRevenue:document.querySelector('#ad-campaign-target-revenue').value,status:document.querySelector('#ad-campaign-status').value}));
  assert(reopenedA.name==='朋友圈广告QA项目A'&&reopenedA.tier1===channelCascade.tier1&&reopenedA.tier2===channelCascade.tier2&&reopenedA.tier3===channelCascade.tier3&&reopenedA.activity===activityCode&&reopenedA.owner==='Tata'&&reopenedA.platform==='自定义QA广告平台'&&reopenedA.targetCpql==='1000'&&reopenedA.targetImpressions==='25000'&&reopenedA.targetRevenue==='100000'&&reopenedA.status==='running','从项目列表切换项目A后表单或漏斗目标回显错误');
  const phaseTree=await page.evaluate(()=>({nodes:document.querySelectorAll('.ad-campaign-tree.active [data-ad-campaign-phase-edit]').length,adds:document.querySelectorAll('.ad-campaign-tree.active [data-ad-campaign-phase-add]').length,text:document.querySelector('.ad-campaign-tree.active')?.textContent||''}));
  assert(phaseTree.nodes===2&&phaseTree.adds===1&&phaseTree.text.includes('第一期')&&phaseTree.text.includes('新增分期计划'),'当前项目没有以项目-分期树展示阶段和新增入口');
  report.screenshots.desktopProjectTree=path.join(output,'desktop-project-tree.png');
  await page.locator('#ad-campaign-modal .modal').screenshot({path:report.screenshots.desktopProjectTree});
  await page.click(`[data-ad-campaign-phase-edit="${campaignA.phases[0].id}"]`);
  await page.waitForFunction(id=>document.querySelector('[data-ad-campaign-pane="phases"]')?.classList.contains('active')&&document.activeElement?.closest('[data-ad-phase-id]')?.dataset.adPhaseId===id,campaignA.phases[0].id);
  const phaseShortcut=await page.evaluate(id=>({pane:document.querySelector('[data-ad-campaign-pane="phases"]').classList.contains('active'),focused:document.activeElement?.closest('[data-ad-phase-id]')?.dataset.adPhaseId||'',visible:!!document.querySelector(`[data-ad-phase-id="${CSS.escape(id)}"]`)?.offsetParent}),campaignA.phases[0].id);
  assert(phaseShortcut.pane&&phaseShortcut.focused===campaignA.phases[0].id&&phaseShortcut.visible,'点击分期树节点没有进入并定位对应阶段');
  await page.setViewportSize({width:842,height:837});
  await page.waitForTimeout(80);
  const tabletLayout=await page.evaluate(()=>{
    const rect=selector=>document.querySelector(selector)?.getBoundingClientRect();
    const modal=rect('#ad-campaign-modal .modal'),manager=rect('.ad-campaign-manager'),library=rect('.ad-campaign-library'),editor=rect('.ad-campaign-editor'),tree=rect('.ad-campaign-tree.active'),visibleCards=[...document.querySelectorAll('.ad-phase-editor')].filter(node=>node.offsetParent),visibleHeaders=visibleCards.map(card=>card.querySelector('header')).filter(Boolean),visibleGrid=visibleCards[0]?.querySelector('.ad-phase-editor-grid');
    const phaseGrid=visibleGrid;
    const managerNode=document.querySelector('.ad-campaign-manager');
    const controls=visibleCards.flatMap(card=>[...card.querySelectorAll('header .toolbtn')]).map(node=>{const box=node.getBoundingClientRect();return{width:box.width,height:box.height,right:box.right};}),status=visibleHeaders[0]?.querySelector('select')?.getBoundingClientRect();
    return {
      modalWidth:modal?.width||0,
      managerWidth:manager?.width||0,
      libraryWidth:library?.width||0,
      stacked:!!library&&!!editor&&library.bottom<=editor.top+1,
      treeWidth:tree?.width||0,
      managerOverflow:managerNode?managerNode.scrollWidth-managerNode.clientWidth:999,
      phaseHeaderOverflow:visibleHeaders.length?Math.max(...visibleHeaders.map(node=>node.scrollWidth-node.clientWidth)):999,
      phaseColumns:phaseGrid?getComputedStyle(phaseGrid).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length:0,
      controls,
      statusWidth:status?.width||0,
      cardRects:visibleCards.map(node=>({rect:node.getBoundingClientRect().toJSON(),parent:node.parentElement?.className||'',hidden:node.hidden,display:getComputedStyle(node).display})),
      headerRects:visibleHeaders.map(node=>({rect:node.getBoundingClientRect().toJSON(),clientWidth:node.clientWidth,scrollWidth:node.scrollWidth})),
      headerMaxRight:visibleHeaders.length?Math.max(...visibleHeaders.map(node=>node.getBoundingClientRect().right)):0
    };
  });
  assert(tabletLayout.stacked&&tabletLayout.libraryWidth>=tabletLayout.managerWidth-2,`842px 平板下项目库没有改为顶部独立工作区：${JSON.stringify(tabletLayout)}`);
  assert(tabletLayout.treeWidth>=275&&tabletLayout.managerOverflow<=1,'842px 平板下项目卡仍被压缩或弹窗出现横向溢出');
  assert(tabletLayout.phaseColumns===2&&tabletLayout.phaseHeaderOverflow<=1,`842px 平板下分期字段或分期标题栏仍然拥挤：${JSON.stringify(tabletLayout)}`);
  assert(tabletLayout.statusWidth>=110&&tabletLayout.controls.length===4&&tabletLayout.controls.every(control=>control.width>=39&&control.height>=39&&control.right<=tabletLayout.headerMaxRight+1),'842px 平板下分期状态或复制删除按钮仍有重叠');
  report.checks.tabletProjectManager=tabletLayout;
  report.screenshots.tabletProjectManager=path.join(output,'tablet-project-manager.png');
  await page.locator('#ad-campaign-modal .modal').screenshot({path:report.screenshots.tabletProjectManager});
  await page.setViewportSize({width:1536,height:1024});
  await page.waitForTimeout(80);
  await page.click('[data-ad-campaign-pane="overview"]');
  await page.fill('#ad-campaign-note','A项目已复核');
  await page.click('#ad-campaign-save');
  await page.waitForFunction(id=>state.data.ad_campaigns.find(row=>row.id===id)?.note==='A项目已复核',campaignA.id);
  await page.click(`[data-ad-campaign-edit="${campaignB.id}"]`);
  const reopenedB=await page.evaluate(()=>({name:document.querySelector('#ad-campaign-name').value,platform:document.querySelector('#ad-campaign-platform').value,budget:document.querySelector('#ad-campaign-budget').value,status:document.querySelector('#ad-campaign-status').value,note:document.querySelector('#ad-campaign-note').value,count:state.data.ad_campaigns.length,phaseCards:document.querySelectorAll('.ad-phase-editor').length}));
  assert(reopenedB.name==='朋友圈广告QA项目B'&&reopenedB.platform==='QA备用广告平台'&&reopenedB.budget==='6000'&&reopenedB.status==='completed'&&reopenedB.note==='B项目独立备注'&&reopenedB.count===2&&reopenedB.phaseCards===0,'编辑项目A后影响了未分期项目B或项目数量');
  await page.click(`[data-ad-campaign-phase-add="${campaignB.id}"]`);
  await page.waitForFunction(()=>document.querySelector('[data-ad-campaign-pane="phases"]')?.classList.contains('active')&&document.querySelectorAll('.ad-phase-editor').length===1&&document.activeElement?.matches('[data-ad-phase-field="name"]'));
  const phaseAddShortcut=await page.evaluate(()=>({pane:document.querySelector('[data-ad-campaign-pane="phases"]').classList.contains('active'),cards:document.querySelectorAll('.ad-phase-editor').length,focused:document.activeElement?.matches('[data-ad-phase-field="name"]')}));
  assert(phaseAddShortcut.pane&&phaseAddShortcut.cards===1&&phaseAddShortcut.focused,'项目树新增分期入口没有创建并聚焦新阶段');
  await page.click('.ad-phase-editor [data-ad-phase-remove]');
  await page.click('[data-ad-campaign-pane="overview"]');
  report.checks.multiProjectManager={campaignA,campaignB,projectList,reopenedA,reopenedB,phaseTree,phaseShortcut,phaseAddShortcut};
  await page.click('#ad-campaign-close');

  await page.selectOption('#ad-monitor-status','completed');
  const completedFilter=await page.evaluate(()=>({options:[...document.querySelectorAll('#ad-monitor-campaign option')].map(option=>option.value),selected:document.querySelector('#ad-monitor-campaign').value,title:document.querySelector('#ad-monitor-campaign').selectedOptions[0]?.textContent||'',contentVisible:!document.querySelector('#ad-monitor-content').hidden,phaseCardHidden:document.querySelector('.ad-monitor-phase-card').hidden,targetScopeOptions:[...document.querySelectorAll('#ad-monitor-target-scope option')].map(option=>option.value),targetScopeDisabled:document.querySelector('#ad-monitor-target-scope').disabled}));
  assert(completedFilter.options.length===1&&completedFilter.options[0]===campaignB.id&&completedFilter.selected===campaignB.id&&completedFilter.title.includes('项目B')&&completedFilter.contentVisible&&completedFilter.phaseCardHidden&&completedFilter.targetScopeDisabled&&completedFilter.targetScopeOptions.join('|')==='project','未分期项目仍显示无效分期入口或分期执行对比');
  await page.selectOption('#ad-monitor-status','all');
  await page.selectOption('#ad-monitor-campaign',campaignA.id);
  report.checks.completedFilter=completedFilter;

  await page.click('#ad-daily-open');
  await page.fill('#ad-daily-date','2026-07-20');
  await page.locator('#ad-daily-date').dispatchEvent('change');
  await page.fill('#ad-daily-group','异步写入锁测试组');
  await page.fill('#ad-daily-impressions','1000');
  await page.fill('#ad-daily-clicks','80');
  await page.fill('#ad-daily-visits','60');
  await page.fill('#ad-daily-leads','8');
  await page.fill('#ad-daily-spend','500');
  const delayedDailySave=await page.evaluate(()=>{
    const original=persist;let release,calls=0;
    persist=()=>{calls++;return new Promise(resolve=>{release=resolve;});};
    document.querySelector('#ad-daily-save').click();
    document.querySelector('#ad-daily-save').click();
    document.querySelector('#ad-daily-close').click();
    document.querySelector('#ad-daily-modal').click();
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    return new Promise(resolve=>setTimeout(()=>{
      const rows=state.data.ad_delivery_daily.filter(row=>row.ad_group==='异步写入锁测试组');
      const result={calls,rows:rows.length,saveDisabled:document.querySelector('#ad-daily-save').disabled,saveBusy:document.querySelector('#ad-daily-save').getAttribute('aria-busy'),closeDisabled:document.querySelector('#ad-daily-close').disabled,modalOpen:document.querySelector('#ad-daily-modal').classList.contains('show'),modalBusy:document.querySelector('#ad-daily-modal').getAttribute('aria-busy'),monitorDisabled:document.querySelector('#ad-monitor-campaign').disabled};
      release();persist=original;resolve(result);
    },20));
  });
  assert(delayedDailySave.calls===1&&delayedDailySave.rows===1&&delayedDailySave.saveDisabled&&delayedDailySave.saveBusy==='true'&&delayedDailySave.closeDisabled&&delayedDailySave.modalOpen&&delayedDailySave.modalBusy==='true'&&delayedDailySave.monitorDisabled,`日报异步保存未阻止重复写入、关闭或切换项目：${JSON.stringify(delayedDailySave)}`);
  await page.waitForFunction(()=>!document.querySelector('#ad-daily-save').disabled&&document.querySelector('#ad-daily-save').getAttribute('aria-busy')===null&&document.querySelector('#ad-monitor-campaign').disabled===false);
  await page.click('#ad-daily-close');
  await page.evaluate(()=>{
    state.data.ad_delivery_daily=state.data.ad_delivery_daily.filter(row=>row.ad_group!=='异步写入锁测试组');
    renderAll();
  });
  report.checks.delayedDailySave=delayedDailySave;

  async function saveDaily(date,group,impressions,clicks,visits,leads,spend,expectPhase=true){
    await page.click('#ad-daily-open');
    await page.fill('#ad-daily-date',date);
    await page.locator('#ad-daily-date').dispatchEvent('change');
    const phaseState=await page.evaluate(()=>({value:document.querySelector('#ad-daily-phase').value,hidden:document.querySelector('#ad-daily-phase-field').hidden}));
    assert(expectPhase?(!phaseState.hidden&&!!phaseState.value):phaseState.hidden,'日报分期字段没有根据项目是否分期正确切换');
    await page.fill('#ad-daily-group',group);
    await page.fill('#ad-daily-impressions',String(impressions));
    await page.fill('#ad-daily-clicks',String(clicks));
    await page.fill('#ad-daily-visits',String(visits));
    await page.fill('#ad-daily-leads',String(leads));
    await page.fill('#ad-daily-spend',String(spend));
    await page.click('#ad-daily-save');
    await page.waitForTimeout(60);
    await page.click('#ad-daily-close');
  }
  await saveDaily('2026-07-18','目标人群A版',10000,180,120,12,2800);
  await saveDaily('2026-07-19','重点地区B组',8000,120,80,8,2200);
  await page.selectOption('#ad-monitor-campaign',campaignB.id);
  await saveDaily('2026-07-18','目标人群A版',3000,60,40,3,900,false);
  await page.selectOption('#ad-monitor-campaign',campaignA.id);

  const injected=await page.evaluate(({campaignAId,campaignBId})=>{
    const campaign=state.data.ad_campaigns.find(row=>row.id===campaignAId),campaignB=state.data.ad_campaigns.find(row=>row.id===campaignBId);
    state.data.leads.push(
      {id:'AD-QA-L1',date:'2026-07-18',year:2026,activity_code:campaign.activity_code,ad_campaign_id:campaign.id,status:'valid',level:'A',ad_group:'目标人群A版',company:'广告线索A1'},
      {id:'AD-QA-L2',date:'2026-07-19',year:2026,activity_code:campaign.activity_code,ad_campaign_id:campaign.id,customer_id:'AD-QA-C1',status:'opportunity',is_opportunity:true,level:'A',ad_group:'重点地区B组',company:'广告线索A2'},
      {id:'AD-QA-L3',date:'2026-07-18',year:2026,activity_code:campaignB.activity_code,ad_campaign_id:campaignB.id,status:'valid',level:'A',ad_group:'目标人群A版',company:'广告线索B1'},
      {id:'AD-QA-L5',date:'2026-07-20',year:2026,activity_code:campaignB.activity_code,ad_campaign_id:campaignB.id,customer_id:'AD-QA-C1',status:'valid',level:'A',ad_group:'目标人群A版',company:'同客户跨项目线索'},
      {id:'AD-QA-L4',date:'2026-07-18',year:2026,activity_code:campaign.activity_code,status:'valid',level:'A',ad_group:'目标人群A版',company:'重叠项目未指定线索'}
    );
    state.data.customers.push({id:'AD-QA-C1',name:'广告签约客户',short:'广告签约客户',activity_codes:[campaign.activity_code],sign_date:'2026-07-20',sign_year:2026,product:[]});
    state.data.revenues.push({id:'AD-QA-R1',customer:'AD-QA-C1',month:'2026-07',amount:50000});
    renderAll();
    const stats=DashboardAdMonitor.calculateCampaign(campaign,state.data,{start:'2026-07-18',end:'2026-07-31'}),statsB=DashboardAdMonitor.calculateCampaign(campaignB,state.data,{start:'2026-07-18',end:'2026-07-31'});
    return {
      campaignId:campaign.id,activityCode:campaign.activity_code,spend:stats.spend,valid:stats.validLeads.length,opportunities:stats.opportunities.length,signed:stats.signed,revenue:stats.revenue,cpql:stats.cpql,groups:DashboardAdMonitor.groupStats(stats).length,leadIds:stats.leads.map(row=>row.id),dailyIds:stats.rows.map(row=>row.id),
      campaignBId:campaignB.id,spendB:statsB.spend,validB:statsB.validLeads.length,signedB:statsB.signed,revenueB:statsB.revenue,leadIdsB:statsB.leads.map(row=>row.id),dailyIdsB:statsB.rows.map(row=>row.id),
      sameKeyRows:state.data.ad_delivery_daily.filter(row=>row.date==='2026-07-18'&&row.ad_group==='目标人群A版').map(row=>({campaignId:row.campaign_id,spend:row.spend,id:row.id}))
    };
  },{campaignAId:campaignA.id,campaignBId:campaignB.id});
  assert(injected.spend===5000&&injected.spendB===900,`不同项目的日报消耗没有按 campaign_id 隔离：${JSON.stringify(injected)}`);
  assert(injected.sameKeyRows.length===2&&new Set(injected.sameKeyRows.map(row=>row.campaignId)).size===2&&new Set(injected.sameKeyRows.map(row=>row.id)).size===2,'A/B同日期同广告组日报被错误覆盖或合并');
  assert(injected.valid===2&&injected.opportunities===1&&injected.validB===2,'明确 ad_campaign_id 的线索没有只归属指定项目');
  assert(injected.leadIds.includes('AD-QA-L1')&&injected.leadIds.includes('AD-QA-L2')&&!injected.leadIds.includes('AD-QA-L3')&&!injected.leadIds.includes('AD-QA-L4')&&injected.leadIdsB.includes('AD-QA-L3')&&!injected.leadIdsB.includes('AD-QA-L1')&&!injected.leadIdsB.includes('AD-QA-L4'),'指定项目线索串项目，或重叠项目的未指定线索被重复归因');
  assert(injected.signed===1&&injected.revenue===50000,'现有客户或营业额没有正确进入广告漏斗');
  assert(injected.leadIdsB.includes('AD-QA-L5')&&injected.signedB===0&&injected.revenueB===0,'同一客户的签约或收入被重复归因到多个项目');
  assert(injected.cpql===2500,'CPQL 口径错误');
  assert(injected.groups===2,'广告组聚合错误');
  report.checks.metricReconciliation=injected;

  const targetComparison=await page.evaluate(()=>({
    rows:document.querySelectorAll('#ad-monitor-funnel .ad-funnel-node').length,
    progressbars:document.querySelectorAll('#ad-monitor-funnel [role="progressbar"]').length,
    text:document.querySelector('#ad-monitor-funnel')?.textContent||'',
    guidance:document.querySelector('.ad-funnel-guidance')?.textContent||'',
    horizontalOverflow:document.querySelector('#ad-monitor-funnel').scrollWidth-document.querySelector('#ad-monitor-funnel').clientWidth,
    scope:document.querySelector('#ad-monitor-target-scope').value,
    scopeOptions:[...document.querySelectorAll('#ad-monitor-target-scope option')].map(option=>option.textContent.trim())
  }));
  assert(targetComparison.rows===7&&targetComparison.progressbars===7&&targetComparison.scope==='project'&&targetComparison.scopeOptions.length===3&&targetComparison.scopeOptions[0]==='总项目'&&targetComparison.text.includes('目标 25,000')&&targetComparison.text.includes('目标 ¥100,000')&&targetComparison.text.includes('还差')&&targetComparison.guidance.includes('改善重点'),'总项目漏斗或总项目/分期目标选择器显示错误');
  assert(targetComparison.horizontalOverflow<=1,'目标对比视图出现横向滚动');
  report.checks.targetComparison=targetComparison;
  await page.selectOption('#ad-monitor-target-scope',campaignA.phases[0].id);
  const firstPhaseTarget=await page.evaluate(()=>({
    scope:document.querySelector('#ad-monitor-target-scope').value,
    date:document.querySelector('#ad-monitor-funnel-scope').textContent.trim(),
    text:document.querySelector('#ad-monitor-funnel').textContent,
    configured:[...document.querySelectorAll('#ad-monitor-funnel .ad-funnel-values small')].map(node=>node.textContent.trim()),
    validActual:[...document.querySelectorAll('#ad-monitor-funnel .ad-funnel-node')].find(node=>node.textContent.includes('有效线索'))?.querySelector('.ad-funnel-values b')?.textContent.trim()
  }));
  assert(firstPhaseTarget.scope===campaignA.phases[0].id&&firstPhaseTarget.date.includes(campaignA.phases[0].start_date)&&firstPhaseTarget.date.includes(campaignA.phases[0].end_date)&&firstPhaseTarget.text.includes('分期时间进度')&&firstPhaseTarget.text.includes('目标 6')&&firstPhaseTarget.validActual==='2'&&firstPhaseTarget.configured.filter(value=>value==='未设置目标').length===6,'切换第一期后日期、实际值或分期目标没有同步更新');
  report.checks.firstPhaseTarget=firstPhaseTarget;
  await page.selectOption('#ad-monitor-target-scope',campaignA.phases[1].id);
  const secondPhaseTarget=await page.evaluate(()=>({scope:document.querySelector('#ad-monitor-target-scope').value,date:document.querySelector('#ad-monitor-funnel-scope').textContent.trim(),text:document.querySelector('#ad-monitor-funnel').textContent}));
  assert(secondPhaseTarget.scope===campaignA.phases[1].id&&secondPhaseTarget.date.includes(campaignA.phases[1].start_date)&&secondPhaseTarget.date.includes(campaignA.phases[1].end_date)&&secondPhaseTarget.text.includes('目标 4'),'切换第二期后日期或目标没有同步更新');
  report.checks.secondPhaseTarget=secondPhaseTarget;
  await page.selectOption('#ad-monitor-target-scope','project');
  const phaseComparison=await page.evaluate(()=>({count:document.querySelectorAll('#ad-monitor-phases .ad-phase-performance').length,text:document.querySelector('#ad-monitor-phases')?.textContent||'',phaseCount:document.querySelector('#ad-monitor-phase-count')?.textContent||''}));
  assert(phaseComparison.count===2&&phaseComparison.phaseCount.includes('2')&&phaseComparison.text.includes('第一期')&&phaseComparison.text.includes('第二期')&&phaseComparison.text.includes('预算执行'),'监控页没有显示分期执行对比');
  report.checks.phaseComparison=phaseComparison;

  await page.click('#ad-campaign-open');
  await page.click(`[data-ad-campaign-edit="${campaignA.id}"]`);
  await page.fill('#ad-campaign-end','2026-07-18');
  await page.click('#ad-campaign-save');
  await page.waitForTimeout(80);
  const incompatibleEdit=await page.evaluate(id=>({end:state.data.ad_campaigns.find(row=>row.id===id)?.end_date,modal:document.querySelector('#ad-campaign-modal').classList.contains('show'),message:document.querySelector('.toast')?.textContent||''}),campaignA.id);
  assert(incompatibleEdit.end==='2026-07-31'&&incompatibleEdit.modal&&incompatibleEdit.message.includes('关联线索'),'项目周期修改会排除既有关联线索时未被拦截');
  await page.fill('#ad-campaign-end','2026-07-31');
  await page.click('#ad-campaign-close');
  report.checks.incompatibleEdit=incompatibleEdit;

  const csv=await page.evaluate(campaignId=>{
    const before=state.data.ad_delivery_daily.length;
    const parsed=DashboardAdMonitor.dailyObjects([
      ['日期','广告组/创意','曝光','点击','落地页访问','广告留资','消耗'],
      ['2026-07-18','目标人群A版','12000','200','140','14','3000']
    ],campaignId);
    const result=DashboardAdMonitor.upsertDailyRows(parsed.rows,state.data);
    const row=state.data.ad_delivery_daily.find(item=>item.campaign_id===campaignId&&item.date==='2026-07-18'&&item.ad_group==='目标人群A版');
    renderAll();
    return {before,after:state.data.ad_delivery_daily.length,errors:parsed.errors,result,updatedSpend:row.spend};
  },injected.campaignId);
  assert(!csv.errors.length&&csv.result.updated===1&&csv.before===csv.after&&csv.updatedSpend===3000,'CSV 相同键没有更新原日报');
  report.checks.csvUpsert=csv;

  await page.click('#ad-monitor-groups [data-ad-lead-group="目标人群A版"]');
  const leadLink=await page.evaluate(()=>({active:document.querySelector('#view-entry-lead').classList.contains('active'),fieldVisible:!document.querySelector('#l-ad-group-field').hidden,value:document.querySelector('#l-ad-group').value}));
  assert(leadLink.active&&leadLink.fieldVisible&&leadLink.value==='目标人群A版','广告组没有带入现有线索表单');
  report.checks.leadReuse=leadLink;

  const dateRevalidation=await page.evaluate(()=>{document.querySelector('#l-date').value='2026-08-15';document.querySelector('#l-date').dispatchEvent(new Event('change',{bubbles:true}));return{campaign:document.querySelector('#l-ad-campaign').value,campaignHidden:document.querySelector('#l-ad-campaign-field').hidden,groupHidden:document.querySelector('#l-ad-group-field').hidden};});
  assert(!dateRevalidation.campaign&&dateRevalidation.campaignHidden&&dateRevalidation.groupHidden,'线索日期离开项目周期后仍保留无效项目选择');
  report.checks.dateRevalidation=dateRevalidation;

  const action=await page.evaluate(campaignId=>{
    const alert=DashboardAdMonitor.collectAlerts(state.data).find(item=>item.campaignId===campaignId&&item.id.includes('-cpql-'));
    const inActionCenter=DashboardActions.collect(state.data).some(item=>item.id===alert?.id);
    if(alert)DashboardActions.openAction(alert.id);
    return {alert:alert?.id||'',inActionCenter,monitorActive:document.querySelector('#view-entry-act').dataset.entryWorkspaceMode==='monitor'&&!!document.querySelector('#view-ad-monitor').offsetParent};
  },injected.campaignId);
  assert(action.alert&&action.inActionCenter&&action.monitorActive,'广告预警没有进入经营行动中心或无法回到监控页');
  report.checks.actionCenter=action;

  await page.waitForTimeout(2200);
  await page.evaluate(()=>document.querySelector('.toast')?.classList.remove('show'));
  report.screenshots.desktop=path.join(output,'desktop.png');
  await page.screenshot({path:report.screenshots.desktop,fullPage:false});
  const desktop=await page.evaluate(versionSelector=>{const funnel=document.querySelector('#ad-monitor-funnel'),last=funnel?.querySelector('.ad-funnel-node:last-child'),wrap=document.querySelector('#ad-monitor-groups')?.parentElement,first=document.querySelector('#ad-monitor-groups th');return {overflow:document.documentElement.scrollWidth-innerWidth,kpis:document.querySelectorAll('#ad-monitor-kpis .ad-monitor-kpi').length,groups:document.querySelectorAll('#ad-monitor-groups tbody tr').length,alerts:document.querySelectorAll('#ad-monitor-alerts .ad-monitor-alert-row').length,version:document.querySelector(versionSelector)?.textContent.trim(),funnelRight:last?.getBoundingClientRect().right,funnelCardRight:funnel?.getBoundingClientRect().right,tableScroll:wrap?.scrollLeft,firstHeaderLeft:first?.getBoundingClientRect().left,tableWrapLeft:wrap?.getBoundingClientRect().left};},VERSION_SELECTOR);
  assertVersionMatchesSource(desktop.version,pagePath);
  assert(desktop.overflow<=1&&desktop.kpis===4&&desktop.groups>=2&&desktop.alerts>=1,`桌面监控页结构或边界错误：${JSON.stringify(desktop)}`);
  assert(desktop.funnelRight<=desktop.funnelCardRight+1,'桌面投放漏斗最后阶段未完整显示');
  assert(desktop.tableScroll===0&&desktop.firstHeaderLeft>=desktop.tableWrapLeft-1,`广告组表格默认没有从首列开始：${JSON.stringify(desktop)}`);
  report.checks.desktop=desktop;

  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{DashboardAdMonitor.open();window.scrollTo(0,0);});
  await page.waitForTimeout(120);
  const mobile=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth-innerWidth,root:document.querySelector('#view-ad-monitor').getBoundingClientRect().toJSON(),toolbar:document.querySelector('.ad-monitor-toolbar').getBoundingClientRect().toJSON()}));
  assert(mobile.overflow<=1&&mobile.root.left>=-1&&mobile.root.right<=391&&mobile.toolbar.left>=-1&&mobile.toolbar.right<=391,'手机端监控页横向溢出');
  await page.click('#ad-campaign-open');
  await page.waitForTimeout(320);
  const modal=await page.locator('#ad-campaign-modal .modal').boundingBox();
  const mobileManager=await page.evaluate(()=>{
    const dialog=document.querySelector('#ad-campaign-modal .modal'),list=document.querySelector('#ad-campaign-list'),cards=[...document.querySelectorAll('[data-ad-campaign-edit]')],trees=[...document.querySelectorAll('.ad-campaign-tree')];
    const box=element=>element?.getBoundingClientRect().toJSON();
    return {documentOverflow:document.documentElement.scrollWidth-innerWidth,dialogOverflow:dialog.scrollWidth-dialog.clientWidth,listScrollable:list?list.scrollWidth>list.clientWidth:false,dialog:box(dialog),list:box(list),cards:cards.map(box),trees:trees.map(box),cardCount:cards.length};
  });
  assert(modal&&modal.x>=-1&&modal.x+modal.width<=391&&modal.y>=-1&&modal.y+modal.height<=845,`手机端项目管理弹窗越出视口：${JSON.stringify(modal)}`);
  assert(mobileManager.documentOverflow<=1&&mobileManager.dialogOverflow<=1&&mobileManager.cardCount===2&&mobileManager.list.left>=-1&&mobileManager.list.right<=391&&mobileManager.cards.every(box=>box.width<=mobileManager.list.width+1)&&mobileManager.trees.every(box=>box.width<=mobileManager.list.width+1),`手机端项目树或编辑区越出弹窗：${JSON.stringify(mobileManager)}`);
  report.screenshots.mobileProjectSettings=path.join(output,'mobile-project-settings.png');
  await page.screenshot({path:report.screenshots.mobileProjectSettings,fullPage:false});
  await page.click('#ad-campaign-close');
  report.screenshots.mobile=path.join(output,'mobile.png');
  await page.screenshot({path:report.screenshots.mobile,fullPage:false});
  report.checks.mobile={overflow:mobile.overflow,modal,manager:mobileManager};

  assert(!report.errors.length,`浏览器错误：${report.errors.join(' | ')}`);
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
  console.log(JSON.stringify({ok:true,report:path.join(output,'report.json'),checks:report.checks,screenshots:report.screenshots,errors:report.errors},null,2));
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
