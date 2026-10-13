const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const {VERSION_SELECTOR,assertVersionMatchesSource}=require('./qa-contract');

const root=path.resolve(__dirname,'..');
const pagePath=path.join(root,'index.html');
const url=process.env.DASHBOARD_URL||pathToFileURL(pagePath).href;
const output=path.join(__dirname,'stage11-simplification');
const entryViews=['entry-act','entry-lead','entry-cust','entry-rev','entry-exp'];
function assert(condition,message){if(!condition)throw new Error(message);}

(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  const results=[];
  for(const viewport of [{name:'desktop',width:1440,height:1000},{name:'tablet',width:900,height:1000},{name:'mobile',width:390,height:844}]){
    const page=await browser.newPage({viewport});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
    await page.goto(url);await page.waitForSelector('#kpis .kpi');await page.waitForTimeout(180);

    const initial=await page.evaluate(versionSelector=>{
      const visible=element=>!!element&&!!element.offsetParent;
      return{
        version:document.querySelector(versionSelector)?.textContent.trim(),
        statusButtons:document.querySelectorAll('.operations-status-strip>button').length,
        operationVisibleActions:[...document.querySelectorAll('.operations-workbench-actions>button')].filter(visible).map(button=>button.id),
        operationsBodyVisible:visible(document.querySelector('.operations-workbench-body')),
        systemTriggerVisible:visible(document.querySelector('#apple-system-trigger')),
        systemMenuVisible:visible(document.querySelector('.hdr-actions')),
        width:document.documentElement.scrollWidth,viewport:innerWidth
      };
    },VERSION_SELECTOR);
    assertVersionMatchesSource(initial.version,pagePath,`${viewport.name} 版本号`);
    assert(initial.statusButtons===4,`${viewport.name}: 经营状态入口不完整`);
    assert(!initial.operationsBodyVisible,`${viewport.name}: 经营详情没有默认收起`);
    assert(initial.operationVisibleActions.join('|')==='operations-detail-toggle|methodology-open',`${viewport.name}: 经营管理仍有重复按钮 ${initial.operationVisibleActions.join(',')}`);
    assert(initial.width<=initial.viewport+1,`${viewport.name}: 初始页面横向溢出`);

    await page.click('#operations-detail-toggle');
    assert(await page.locator('.operations-workbench-body').isVisible(),`${viewport.name}: 经营详情无法展开`);
    await page.click('#operations-detail-toggle');
    assert(!await page.locator('.operations-workbench-body').isVisible(),`${viewport.name}: 经营详情无法收起`);
    await page.click('[data-operations-open="action-center-open"]');
    assert(await page.locator('#action-center-modal').evaluate(element=>element.classList.contains('show')),`${viewport.name}: 状态块无法打开行动中心`);
    await page.click('#action-center-close');

    const modes=[];
    for(const view of entryViews){
      await page.evaluate(view=>showView(view),view);await page.waitForTimeout(40);
      const listState=await page.evaluate(view=>{const section=document.getElementById(`view-${view}`),editor=section.querySelector('[data-entry-workspace-panel="editor"]'),list=section.querySelector('[data-entry-workspace-panel="list"]'),summary=section.querySelector('[data-entry-workspace-panel="summary"]'),more=section.querySelector('.entry-list-more-toggle'),clear=section.querySelector('.entry-filter-clear'),morePanel=section.querySelector('.entry-list-more-panel'),switcher=section.querySelector('.entry-view-switch'),actionMetrics=[more,clear].filter(Boolean).map(button=>{const rect=button.getBoundingClientRect(),style=getComputedStyle(button),icon=button.querySelector('.apple-ui-icon svg')?.getBoundingClientRect();return{label:button.textContent.trim(),width:rect.width,height:rect.height,radius:parseFloat(style.borderRadius),fontSize:parseFloat(style.fontSize),fontWeight:Number(style.fontWeight),display:style.display,alignItems:style.alignItems,iconWidth:icon?.width,iconHeight:icon?.height};});return{mode:section.dataset.entryWorkspaceMode,editorVisible:!!editor.offsetParent,listVisible:!!list.offsetParent,summaryVisible:!!summary?.offsetParent,switches:section.querySelectorAll('[data-entry-view-mode]').length,switchButtons:switcher?.querySelectorAll(':scope>button').length||0,switchLabels:[...(switcher?.querySelectorAll(':scope>button')||[])].map(button=>button.textContent.trim()),monitorParent:document.getElementById('ad-monitor-open')?.parentElement===switcher,actionsVisible:!!section.querySelector('.apple-section-actions')?.offsetParent,more:!!more,morePanelVisible:!!morePanel?.offsetParent,actionMetrics};},view);
      const leadSummaryDefault=view==='entry-lead';
      assert((leadSummaryDefault?listState.mode==='summary'&&listState.summaryVisible&&!listState.listVisible:listState.mode==='list'&&!listState.summaryVisible&&listState.listVisible)&&!listState.editorVisible&&listState.switches===(['entry-act','entry-exp','entry-lead'].includes(view)?3:2)&&listState.more&&!listState.morePanelVisible,`${viewport.name}/${view}: 默认工作模式错误 ${JSON.stringify(listState)}`);
      if(view!=='entry-lead'){
        assert(listState.actionMetrics.length===2&&listState.actionMetrics.map(row=>row.label).join('|')==='更多筛选|清除',`${viewport.name}/${view}: 筛选操作按钮不完整 ${JSON.stringify(listState.actionMetrics)}`);
        assert(listState.actionMetrics.every(row=>row.height>=40&&row.radius===10&&row.fontSize===12&&row.fontWeight>=550&&row.display.includes('flex')&&row.alignItems==='center'&&row.iconWidth>=15&&row.iconWidth<=16.5&&row.iconHeight>=15&&row.iconHeight<=16.5),`${viewport.name}/${view}: 筛选操作按钮样式不统一 ${JSON.stringify(listState.actionMetrics)}`);
        assert(Math.abs(listState.actionMetrics[0].width-listState.actionMetrics[1].width)<.5,`${viewport.name}/${view}: 更多筛选与清除宽度不一致 ${JSON.stringify(listState.actionMetrics)}`);
      }
      if(view==='entry-act'){
        assert(listState.switchButtons===3&&listState.switchLabels.join('|')==='市场活动列表|投放监控|录入渠道'&&listState.monitorParent,`${viewport.name}/${view}: 三段工作模式入口错误 ${JSON.stringify(listState)}`);
        await page.click('#ad-monitor-open');await page.waitForTimeout(30);
        const monitorState=await page.evaluate(()=>{const section=document.getElementById('view-entry-act'),panel=document.getElementById('view-ad-monitor'),button=document.getElementById('ad-monitor-open');return{outerActive:section.classList.contains('active'),mode:section.dataset.entryWorkspaceMode,panelVisible:!!panel.offsetParent,buttonActive:button.classList.contains('active'),selected:button.getAttribute('aria-selected')};});
        assert(monitorState.outerActive&&monitorState.mode==='monitor'&&monitorState.panelVisible&&monitorState.buttonActive&&monitorState.selected==='true',`${viewport.name}/${view}: 投放监控没有作为第三面板激活 ${JSON.stringify(monitorState)}`);
        await page.click(`#view-${view} [data-entry-view-mode="list"]`);
      }else if(view==='entry-exp'){
        assert(listState.switchButtons===3&&listState.switchLabels.join('|')==='媒体曝光记录|曝光分析|录入曝光',`${viewport.name}/${view}: 曝光三段工作模式入口错误 ${JSON.stringify(listState)}`);
        await page.click('#view-entry-exp [data-entry-view-mode="analysis"]');await page.waitForTimeout(30);
        const analysisState=await page.evaluate(()=>{const section=document.getElementById('view-entry-exp'),panel=section.querySelector('[data-entry-workspace-panel="analysis"]'),button=section.querySelector('[data-entry-view-mode="analysis"]');return{mode:section.dataset.entryWorkspaceMode,panelVisible:!!panel?.offsetParent,buttonActive:button?.classList.contains('active'),selected:button?.getAttribute('aria-selected'),listVisible:!!section.querySelector('[data-entry-workspace-panel="list"]')?.offsetParent,editorVisible:!!section.querySelector('[data-entry-workspace-panel="editor"]')?.offsetParent};});
        assert(analysisState.mode==='analysis'&&analysisState.panelVisible&&analysisState.buttonActive&&analysisState.selected==='true'&&!analysisState.listVisible&&!analysisState.editorVisible,`${viewport.name}/${view}: 曝光分析没有作为独立面板激活 ${JSON.stringify(analysisState)}`);
        if(viewport.name==='desktop')await page.screenshot({path:path.join(output,'desktop-exposure-analysis.png'),fullPage:false});
        if(viewport.name==='mobile')await page.screenshot({path:path.join(output,'mobile-exposure-analysis.png'),fullPage:false});
        await page.click('#view-entry-exp [data-entry-view-mode="list"]');
      }else if(view==='entry-lead'){
        assert(listState.switchButtons===3&&listState.switchLabels.join('|')==='渠道汇总|线索明细|录入线索',`${viewport.name}/${view}: 线索三段工作模式入口错误 ${JSON.stringify(listState)}`);
        await page.click('#view-entry-lead [data-entry-view-mode="list"]');
      }else assert(listState.switchButtons===2,`${viewport.name}/${view}: 常规工作模式入口数量错误 ${listState.switchButtons}`);
      if(viewport.name==='mobile')assert(listState.actionsVisible,`${viewport.name}/${view}: 手机端模式切换不可见`);
      await page.click(`#view-${view} .entry-list-more-toggle`);assert(await page.locator(`#view-${view} .entry-list-more-panel`).isVisible(),`${viewport.name}/${view}: 更多筛选无法展开`);await page.click(`#view-${view} .entry-list-more-toggle`);
      await page.evaluate(view=>{const input=document.querySelector(`#view-${view} .entry-listtools-simplified input[type="text"]`);input.value='qa-filter';input.dispatchEvent(new Event('input',{bubbles:true}));document.body.click();},view);
      await page.click(`#view-${view} .entry-filter-clear`);
      assert(await page.evaluate(view=>document.querySelector(`#view-${view} .entry-listtools-simplified input[type="text"]`)?.value==='',view),`${viewport.name}/${view}: 清除按钮没有重置搜索条件`);
      await page.click(`#view-${view} [data-entry-view-mode="editor"]`);await page.waitForTimeout(30);
      const editorState=await page.evaluate(view=>{const section=document.getElementById(`view-${view}`);return{mode:section.dataset.entryWorkspaceMode,editorVisible:!!section.querySelector('[data-entry-workspace-panel="editor"]')?.offsetParent,listVisible:!!section.querySelector('[data-entry-workspace-panel="list"]')?.offsetParent};},view);
      assert(editorState.mode==='editor'&&editorState.editorVisible&&!editorState.listVisible,`${viewport.name}/${view}: 录入模式切换失败`);
      await page.click(`#view-${view} [data-entry-view-mode="list"]`);modes.push({view,listState,editorState});
    }

    if(viewport.name==='desktop'){
      assert(initial.systemTriggerVisible&&!initial.systemMenuVisible,'desktop: 系统工具没有收成单一入口');
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.click('#apple-system-trigger');assert(await page.locator('.hdr-actions').isVisible(),'desktop: 系统工具入口无法展开');
      await page.screenshot({path:path.join(output,'desktop-system-menu.png'),fullPage:false});await page.click('main');
      assert(!await page.locator('.hdr-actions').isVisible(),'desktop: 系统工具菜单无法关闭');
      await page.evaluate(()=>showView('entry-lead'));await page.click('#view-entry-lead [data-entry-view-mode="editor"]');await page.waitForTimeout(120);await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(output,'desktop-entry-editor.png'),fullPage:false});
      await page.click('#view-entry-lead [data-entry-view-mode="list"]');await page.waitForTimeout(120);await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(output,'desktop-entry-list.png'),fullPage:false});
      const autoEdit=await page.evaluate(()=>{
        const checks=[];
        const activity=state.data.activities?.[0];if(activity){editActivity(activity.code);checks.push(['entry-act',document.getElementById('view-entry-act').dataset.entryWorkspaceMode]);}
        const lead=state.data.leads?.[0];if(lead){editLead(lead.id);checks.push(['entry-lead',document.getElementById('view-entry-lead').dataset.entryWorkspaceMode]);}
        const customer=state.data.customers?.[0];if(customer){editCustomer(customer.id);checks.push(['entry-cust',document.getElementById('view-entry-cust').dataset.entryWorkspaceMode]);editRevenueCustomer(customer.id);checks.push(['entry-rev',document.getElementById('view-entry-rev').dataset.entryWorkspaceMode]);}
        const exposure=state.data.exposures?.[0];if(exposure){editExposure(exposure.id);checks.push(['entry-exp',document.getElementById('view-entry-exp').dataset.entryWorkspaceMode]);}
        return checks;
      });
      assert(autoEdit.length>=3&&autoEdit.every(([,mode])=>mode==='editor'),`desktop: 编辑记录没有自动打开表单 ${JSON.stringify(autoEdit)}`);
    }else if(viewport.name==='mobile'){
      await page.evaluate(()=>showView('entry-exp'));await page.waitForTimeout(80);await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(output,'mobile-entry-list.png'),fullPage:false});
      await page.click('#view-entry-exp [data-entry-view-mode="editor"]');await page.waitForTimeout(80);await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(output,'mobile-entry-editor.png'),fullPage:false});
    }
    await page.evaluate(()=>showView('dash'));await page.waitForTimeout(40);await page.screenshot({path:path.join(output,`${viewport.name}-dashboard.png`),fullPage:false});
    const finalWidth=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth}));assert(finalWidth.width<=finalWidth.viewport+1,`${viewport.name}: 交互后横向溢出`);
    assert(!errors.length,`${viewport.name}: ${errors.join(' | ')}`);results.push({name:viewport.name,initial,modes,errors});await page.close();
  }
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({url,results},null,2));await browser.close();console.log(JSON.stringify({ok:true,report:path.join(output,'report.json'),results:results.map(result=>({name:result.name,visibleActions:result.initial.operationVisibleActions,entryModes:result.modes.map(row=>row.view),errors:result.errors}))},null,2));
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
