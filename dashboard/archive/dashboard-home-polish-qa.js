const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const {VERSION_SELECTOR,assertVersionMatchesSource}=require('./qa-contract');

const root=path.resolve(__dirname,'..');
const pagePath=path.join(root,'index.html');
const url=process.env.DASHBOARD_URL||pathToFileURL(pagePath).href;
const output=path.join(__dirname,'dashboard-home-polish');

function assert(condition,message){if(!condition)throw new Error(message);}

(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  const results=[];
  for(const viewport of [{name:'desktop',width:1396,height:1046},{name:'tablet',width:900,height:1000},{name:'mobile',width:390,height:844}]){
    const page=await browser.newPage({viewport});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
    await page.goto(url);
    await page.waitForSelector('#kpis .kpi');
    await page.waitForTimeout(180);

    const layout=await page.evaluate(versionSelector=>{
      const rect=selector=>{const value=document.querySelector(selector)?.getBoundingClientRect();return value?{x:value.x,y:value.y,width:value.width,height:value.height,right:value.right,bottom:value.bottom}:null;};
      const cards=[...document.querySelectorAll('#kpis .kpi')];
      const labels=cards.map(card=>card.querySelector('.lbl')?.textContent?.trim());
      const exposureCard=cards.find(card=>card.querySelector('.lbl')?.textContent?.trim()==='总曝光');
      const range=resolvedRangeState(state.filters);
      const expected=(state.data.exposures||[]).filter(row=>monthRangeOK(row.month,range.start,range.end)).reduce((sum,row)=>sum+Number(row.reads||0),0);
      const displayed=Number(String(exposureCard?.querySelector('.val')?.textContent||'').replace(/[^0-9.-]/g,''));
      const rank=document.querySelector('.rank-badge');
      const rankStyle=rank?getComputedStyle(rank):null;
      const freshness=DashboardFreshness.summary(),freshnessNode=document.getElementById('dashboard-freshness');
      const localInsight=appleInsightTest.localInsightResult();
      return {
        version:document.querySelector(versionSelector)?.textContent?.trim(),
        labels,expected,displayed,
        visibleKpis:cards.filter(card=>card.getClientRects().length&&getComputedStyle(card).visibility!=='hidden').length,
        visibleTiers:[...document.querySelectorAll('#kpis .dashboard-kpi-tier')].filter(tier=>getComputedStyle(tier).display!=='none').map(tier=>tier.dataset.kpiTier),
        toggleExpanded:document.getElementById('dashboard-kpi-toggle')?.getAttribute('aria-expanded'),
        exposureSub:exposureCard?.querySelector('.sub')?.textContent?.trim(),
        filterContext:document.querySelector('.dashboard-filter-context')?.textContent?.trim(),
        freshness:{...freshness,text:freshnessNode?.textContent?.trim(),status:freshnessNode?.dataset.freshness,title:freshnessNode?.title},
        localRiskCount:localInsight.risks?.length||0,
        kpiBox:rect('#kpis'),
        kpiRects:cards.map(card=>{const value=card.getBoundingClientRect();return{x:value.x,y:value.y,width:value.width,height:value.height};}),
        main:rect('.apple-intelligence-main'),ai:rect('.apple-ai-card'),
        aiRun:rect('#apple-ai-run'),aiReport:rect('#apple-ai-report-open'),
        typography:['.apple-intelligence-main .apple-panel-block:last-child .apple-panel-head h3','.apple-ai-heading-label'].map(selector=>{const element=document.querySelector(selector),style=getComputedStyle(element),box=element.getBoundingClientRect();return{selector,text:element.textContent.trim(),fontFamily:style.fontFamily,fontSize:parseFloat(style.fontSize),fontWeight:Number(style.fontWeight),lineHeight:parseFloat(style.lineHeight),height:box.height};}),
        funnelAction:(()=>{const element=document.querySelector('[data-dashboard-analysis="funnel"]'),style=getComputedStyle(element),box=element.getBoundingClientRect();return{text:element.textContent.trim(),fontSize:parseFloat(style.fontSize),fontWeight:Number(style.fontWeight),whiteSpace:style.whiteSpace,height:box.height,scrollHeight:element.scrollHeight};})(),
        rank:rank?{position:rankStyle.position,fontSize:parseFloat(rankStyle.fontSize),height:rank.getBoundingClientRect().height}:null,
        statusButtons:document.querySelectorAll('.operations-status-strip>button').length,
        kpiTiers:document.querySelectorAll('#kpis .dashboard-kpi-tier').length,
        kpiTierLayouts:[...document.querySelectorAll('#kpis .dashboard-kpi-tier')].map(tier=>{const style=getComputedStyle(tier),grid=getComputedStyle(tier.querySelector('.dashboard-kpi-tier-grid')),head=tier.querySelector('.dashboard-kpi-tier-head')?.getBoundingClientRect();return{display:style.display,columns:style.gridTemplateColumns,gap:parseFloat(style.columnGap),gridColumns:grid.gridTemplateColumns,headWidth:head?.width||0};}),
        kpiCardStyles:cards.map(card=>{const style=getComputedStyle(card);return{radius:parseFloat(style.borderRadius),border:parseFloat(style.borderTopWidth),shadow:style.boxShadow};}),
        kpiMenus:document.querySelectorAll('#kpis .kpi-option-menu').length,
        projectPortfolio:Boolean(document.querySelector('.market-project-portfolio')),
        documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth
      };
    },VERSION_SELECTOR);

    assertVersionMatchesSource(layout.version,pagePath,`${viewport.name} 版本号`);
    assert(layout.labels.length===12&&layout.labels.includes('总曝光'),`${viewport.name}: 首页没有保留12项经营指标或缺少总曝光`);
    assert(layout.visibleKpis===4&&layout.visibleTiers.join('|')==='outcome'&&layout.toggleExpanded==='false',`${viewport.name}: 首屏没有按新规范收敛为4项经营结果 ${JSON.stringify({visibleKpis:layout.visibleKpis,visibleTiers:layout.visibleTiers,toggle:layout.toggleExpanded})}`);
    assert(layout.displayed===layout.expected,`${viewport.name}: 总曝光与品牌曝光记录不一致`);
    assert(layout.exposureSub.includes('仅跟随时间')&&layout.exposureSub.includes('阅读字段覆盖'),`${viewport.name}: 总曝光没有显示独立筛选口径或覆盖率`);
    assert(layout.filterContext.includes('总曝光仅跟随时间范围'),`${viewport.name}: 首页筛选范围说明不准确`);
    assert(layout.freshness.latest&&layout.freshness.text.includes('数据截至')&&layout.freshness.status!=='checking'&&layout.freshness.title.includes('系统最近保存'),`${viewport.name}: 数据新鲜度没有按业务日期展示 ${JSON.stringify(layout.freshness)}`);
    assert(layout.localRiskCount>0,`${viewport.name}: 本地经营洞察仍然丢失风险结果`);
    assert(layout.kpiTiers===3,`${viewport.name}: 首页没有形成经营结果、漏斗质量、资源风险三层指标`);
    assert(layout.kpiMenus===2,`${viewport.name}: 投入与CPL没有使用整洁的费用选项菜单`);
    assert(layout.kpiCardStyles.every(item=>item.radius===0&&item.shadow==='none'),`${viewport.name}: 首页核心结果没有使用无阴影的平面结果带 ${JSON.stringify(layout.kpiCardStyles)}`);
    assert(!layout.projectPortfolio,`${viewport.name}: 首页仍显示已取消的项目经营模块`);
    assert(layout.statusButtons===4,`${viewport.name}: 经营状态入口没有全部按钮化`);
    assert(layout.documentWidth<=layout.viewportWidth+1,`${viewport.name}: 首页出现横向溢出`);
    assert(layout.typography.length===2&&layout.typography.every(item=>item.fontSize===16&&item.fontWeight>=650&&item.fontFamily===layout.typography[0].fontFamily),`${viewport.name}: 转化漏斗与AI经营洞察字体规范不一致 ${JSON.stringify(layout.typography)}`);
    assert(layout.funnelAction.text.includes('漏斗质量')&&layout.funnelAction.fontSize===12&&layout.funnelAction.fontWeight>=500&&layout.funnelAction.whiteSpace==='nowrap'&&layout.funnelAction.height>=36&&layout.funnelAction.scrollHeight<=layout.funnelAction.height,`${viewport.name}: 漏斗深入分析入口字体或换行异常 ${JSON.stringify(layout.funnelAction)}`);
    if(viewport.name==='desktop'){
      assert(Math.abs(layout.main.y-layout.ai.y)<=1&&Math.abs(layout.main.bottom-layout.ai.bottom)<=1,'desktop: 渠道趋势与AI洞察卡片没有对齐');
      assert(Math.abs(layout.aiRun.width-layout.aiReport.width)<=1&&Math.abs(layout.aiRun.height-layout.aiReport.height)<=1,`desktop: AI操作按钮尺寸不一致 ${JSON.stringify({run:layout.aiRun,report:layout.aiReport})}`);
      assert(layout.kpiBox.height<=185&&layout.kpiRects.filter(item=>item.height>0).every(item=>item.height<=175),`desktop: 默认KPI结果带密度超出约束 ${JSON.stringify({box:layout.kpiBox.height,cards:layout.kpiRects.map(item=>item.height)})}`);
      assert(layout.rank&&layout.rank.position==='static'&&layout.rank.fontSize<=8&&layout.rank.height<=13,'desktop: TOP标记仍抢占数据空间');
      await page.click('#dashboard-kpi-toggle');
      const expanded=await page.evaluate(()=>({state:document.getElementById('dashboard-kpi-toggle')?.getAttribute('aria-expanded'),visible:[...document.querySelectorAll('#kpis .kpi')].filter(card=>card.getClientRects().length).length,tiers:[...document.querySelectorAll('#kpis .dashboard-kpi-tier')].filter(tier=>getComputedStyle(tier).display!=='none').length}));
      assert(expanded.state==='true'&&expanded.visible===12&&expanded.tiers===3,`desktop: 完整经营指标无法展开 ${JSON.stringify(expanded)}`);
      await page.click('.cost-kpi .kpi-option-menu>summary');
      assert(await page.locator('.cost-kpi .kpi-option-menu').evaluate(node=>node.open),'desktop: 费用项菜单无法展开');
      await page.click('.cost-kpi [data-cost-view="travel"]');
      await page.waitForFunction(()=>state.filters.costView==='travel'&&document.querySelector('.cost-kpi .lbl')?.textContent.trim()==='差旅');
      await page.evaluate(()=>{state.filters.costView='total';renderKpis();window.lucide?.createIcons({attrs:{'aria-hidden':'true'}});});
      await page.click('#dashboard-kpi-toggle');
    }

    for(const [trigger,modal,close] of [
      ['[data-operations-open="action-center-open"]','#action-center-modal','#action-center-close'],
      ['[data-operations-open="data-health-open"]','#data-health-modal','#data-health-close'],
      ['[data-operations-open="performance-review-open"]','#performance-review-modal','#review-modal-close']
    ]){
      await page.click(trigger);
      assert(await page.locator(modal).evaluate(element=>element.classList.contains('show')),`${viewport.name}: ${trigger} 点击没有打开对应弹窗`);
      await page.click(close);
    }

    await page.screenshot({path:path.join(output,`${viewport.name}.png`),fullPage:false});
    assert(!errors.length,`${viewport.name}: ${errors.join(' | ')}`);
    results.push({name:viewport.name,labels:layout.labels,exposure:layout.displayed,main:layout.main,ai:layout.ai,aiRun:layout.aiRun,aiReport:layout.aiReport,rank:layout.rank,errors});
    await page.close();
  }
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({url,results},null,2));
  await browser.close();
  console.log(JSON.stringify({ok:true,report:path.join(output,'report.json'),results},null,2));
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
