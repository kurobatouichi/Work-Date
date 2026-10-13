const fs=require('fs');
const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const {VERSION_SELECTOR,assertVersionMatchesSource}=require('./qa-contract');

const root=path.resolve(__dirname,'..');
const pagePath=path.join(root,'index.html');
const url=process.env.DASHBOARD_URL||pathToFileURL(pagePath).href;
const output=path.join(__dirname,'apple-redesign');
const assert=(value,message)=>{if(!value)throw new Error(message);};

(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  const report=[];
  for(const viewport of [
    {name:'desktop',width:1396,height:1046},
    {name:'tablet',width:1092,height:1046},
    {name:'comment_view',width:842,height:837},
    {name:'compact',width:782,height:837},
    {name:'mobile',width:390,height:844}
  ]){
    const page=await browser.newPage({viewport});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.setItem('dashboard-theme','light');});
    await page.goto(url);
    await page.waitForSelector('#kpis .kpi');
    await page.waitForTimeout(180);

    const initial=await page.evaluate(versionSelector=>{
      const rect=selector=>{const node=document.querySelector(selector);if(!node)return null;const box=node.getBoundingClientRect();return{x:box.x,y:box.y,width:box.width,height:box.height,right:box.right,bottom:box.bottom};};
      const navItems=[...document.querySelectorAll('#tabbar>:is(button,.nav-entry-group)')].map(node=>{
        const button=node.matches('button')?node:node.querySelector(':scope>.nav-entry-toggle');
        const icon=button?.querySelector('.apple-nav-icon'),svg=icon?.querySelector('svg');
        if(!button||!icon||!svg)return null;
        const buttonBox=button.getBoundingClientRect(),iconBox=icon.getBoundingClientRect(),svgBox=svg.getBoundingClientRect();
        return {key:button.dataset.view||button.id,button:{x:buttonBox.x,y:buttonBox.y,width:buttonBox.width,height:buttonBox.height,cx:buttonBox.x+buttonBox.width/2,cy:buttonBox.y+buttonBox.height/2},icon:{x:iconBox.x,y:iconBox.y,width:iconBox.width,height:iconBox.height,cx:iconBox.x+iconBox.width/2,cy:iconBox.y+iconBox.height/2},svg:{width:svgBox.width,height:svgBox.height,cx:svgBox.x+svgBox.width/2,cy:svgBox.y+svgBox.height/2}};
      }).filter(Boolean);
      const kpis=[...document.querySelectorAll('#kpis .kpi')];
      const visibleKpiValues=kpis.filter(node=>node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden').map(node=>{const value=node.querySelector('.val'),box=value?.getBoundingClientRect();return{label:node.querySelector('.lbl')?.textContent.trim(),text:value?.textContent.trim(),fontSize:value?parseFloat(getComputedStyle(value).fontSize):0,clientWidth:value?.clientWidth||0,scrollWidth:value?.scrollWidth||0,right:box?.right||0,cardRight:node.getBoundingClientRect().right};});
      const description=document.querySelector('#view-dash .apple-view-heading p'),rank=document.querySelector('.rank-badge'),brand=document.getElementById('brand-home'),brandBox=brand?.getBoundingClientRect(),brandMark=brand?getComputedStyle(brand,'::before'):null,summaryPill=document.querySelector('#action-center-summary>span'),summaryNumber=summaryPill?.querySelector('b'),summaryLabel=summaryPill?.querySelector('em'),summaryNumberBox=summaryNumber?.getBoundingClientRect(),summaryLabelBox=summaryLabel?.getBoundingClientRect();
      return {
        version:document.querySelector(versionSelector)?.textContent.trim(),
        totalKpis:kpis.length,
        visibleKpis:kpis.filter(node=>node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden').length,
        visibleTiers:[...document.querySelectorAll('#kpis .dashboard-kpi-tier')].filter(node=>getComputedStyle(node).display!=='none').map(node=>node.dataset.kpiTier),
        sidebar:rect('body>header'),topbar:rect('.apple-topbar'),main:rect('body>main'),
        intelligence:rect('.apple-intelligence-grid'),trend:rect('.apple-intelligence-main'),ai:rect('.apple-ai-card'),
        overflow:document.documentElement.scrollWidth-innerWidth,
        productTitle:document.querySelector('.apple-product-title b')?.textContent.trim(),
        navLabels:[...document.querySelectorAll('#tabbar button[data-view]')].map(node=>({title:node.title,label:node.getAttribute('aria-label')})),navItems,visibleKpiValues,
        descriptionFont:description?parseFloat(getComputedStyle(description).fontSize):0,
        rank:rank?{fontSize:parseFloat(getComputedStyle(rank).fontSize),width:rank.getBoundingClientRect().width,height:rank.getBoundingClientRect().height}:null,
        brand:brandBox?{cx:brandBox.x+brandBox.width/2,cy:brandBox.y+brandBox.height/2,markDisplay:brandMark.display,markWidth:parseFloat(brandMark.width),markHeight:parseFloat(brandMark.height),markPlaceItems:brandMark.placeItems,markPaddingTop:parseFloat(brandMark.paddingTop),markPaddingLeft:parseFloat(brandMark.paddingLeft)}:null,
        actionSummary:summaryPill&&summaryNumberBox&&summaryLabelBox?{display:getComputedStyle(summaryPill).display,numberCy:summaryNumberBox.y+summaryNumberBox.height/2,labelCy:summaryLabelBox.y+summaryLabelBox.height/2}:null,
        toggle:document.getElementById('dashboard-kpi-toggle')?.getAttribute('aria-expanded')
      };
    },VERSION_SELECTOR);

    assertVersionMatchesSource(initial.version,pagePath,`${viewport.name} 版本号`);
    assert(initial.totalKpis===12&&initial.visibleKpis===4,`${viewport.name}: 首屏应常驻 4/12 核心指标 ${JSON.stringify(initial)}`);
    assert(initial.visibleTiers.join('|')==='outcome',`${viewport.name}: 次级指标未渐进隐藏`);
    assert(initial.toggle==='false',`${viewport.name}: 指标展开状态错误`);
    assert(initial.overflow<=1,`${viewport.name}: 横向溢出 ${initial.overflow}px`);
    assert(initial.productTitle==='市场部经营看板',`${viewport.name}: 应用标题缺失`);
    assert(initial.navLabels.every(item=>item.title&&item.label),`${viewport.name}: 图标导航缺少可访问名称`);
    assert(initial.navItems.length===7,`${viewport.name}: 主导航不完整 ${JSON.stringify(initial.navItems)}`);
    assert(initial.visibleKpiValues.every(item=>item.scrollWidth<=item.clientWidth+1&&item.right<=item.cardRight+1),`${viewport.name}: KPI 数值越出所属列 ${JSON.stringify(initial.visibleKpiValues)}`);
    assert(Math.max(...initial.visibleKpiValues.map(item=>item.fontSize))-Math.min(...initial.visibleKpiValues.map(item=>item.fontSize))<=.1,`${viewport.name}: 同级 KPI 数字字号不统一 ${JSON.stringify(initial.visibleKpiValues)}`);
    assert(initial.descriptionFont<=12,`${viewport.name}: 页面辅助说明字号过大 ${initial.descriptionFont}px`);
    assert(initial.rank&&initial.rank.fontSize<=7&&initial.rank.height<=11&&initial.rank.width<=30,`${viewport.name}: TOP 标记仍抢占数据空间 ${JSON.stringify(initial.rank)}`);
    if(viewport.name!=='mobile')assert(initial.brand&&Math.abs(initial.brand.cx-(initial.sidebar.x+initial.sidebar.width/2))<=.5&&initial.brand.markDisplay==='grid'&&initial.brand.markPlaceItems==='center'&&initial.brand.markPaddingTop===0&&initial.brand.markPaddingLeft===0,`${viewport.name}: 品牌字母没有在侧栏内完成居中 ${JSON.stringify({brand:initial.brand,sidebar:initial.sidebar})}`);
    assert(initial.actionSummary&&['flex','inline-flex'].includes(initial.actionSummary.display)&&Math.abs(initial.actionSummary.numberCy-initial.actionSummary.labelCy)<=.5,`${viewport.name}: 待处理数字与文字未垂直对齐 ${JSON.stringify(initial.actionSummary)}`);
    const firstNav=initial.navItems[0],navCenters=initial.navItems.map(item=>({key:item.key,buttonX:item.button.cx,buttonY:item.button.cy,iconX:item.icon.cx,iconY:item.icon.cy,svgX:item.svg.cx,svgY:item.svg.cy}));
    assert(initial.navItems.every(item=>Math.abs(item.icon.cx-item.button.cx)<=.5&&Math.abs(item.svg.cx-item.icon.cx)<=.5&&Math.abs(item.svg.cy-item.icon.cy)<=.5),`${viewport.name}: 导航图标水平中心不一致 ${JSON.stringify(navCenters)}`);
    assert(initial.navItems.every(item=>Math.abs(item.icon.width-firstNav.icon.width)<=.5&&Math.abs(item.icon.height-firstNav.icon.height)<=.5&&Math.abs(item.svg.width-18)<=.5&&Math.abs(item.svg.height-18)<=.5),`${viewport.name}: 导航图标尺寸不统一 ${JSON.stringify(initial.navItems)}`);
    if(viewport.name!=='mobile')assert(initial.navItems.every(item=>Math.abs(item.icon.cy-item.button.cy)<=.5),`${viewport.name}: 图标未在按钮内垂直居中 ${JSON.stringify(navCenters)}`);
    else assert(initial.navItems.every(item=>Math.abs(item.button.y-firstNav.button.y)<=.5&&Math.abs(item.icon.cy-firstNav.icon.cy)<=.5),`${viewport.name}: 底部导航图标或文字基线不齐 ${JSON.stringify(navCenters)}`);
    if(viewport.name==='desktop'){
      assert(initial.sidebar.width===80&&initial.topbar.x===80,`desktop: 应用壳尺寸错误 ${JSON.stringify({sidebar:initial.sidebar,topbar:initial.topbar})}`);
      assert(Math.abs(initial.trend.y-initial.ai.y)<=1&&Math.abs(initial.trend.bottom-initial.ai.bottom)<=1,'desktop: 趋势与 AI 面板没有对齐');
    }
    await page.screenshot({path:path.join(output,`${viewport.name}-dashboard.png`),fullPage:false});

    await page.click('#nav-entry-toggle');
    assert(await page.locator('#nav-entry-group').evaluate(node=>node.classList.contains('open')),`${viewport.name}: 数据录入菜单无法点击展开`);
    await page.locator('main').click({position:{x:1,y:1}});
    assert(await page.locator('#nav-entry-group').evaluate(node=>!node.classList.contains('open')),`${viewport.name}: 数据录入菜单点击页面外后没有收起`);

    await page.click('#dashboard-kpi-toggle');
    const expanded=await page.evaluate(()=>({
      state:document.getElementById('dashboard-kpi-toggle').getAttribute('aria-expanded'),
      tiers:[...document.querySelectorAll('#kpis .dashboard-kpi-tier')].filter(node=>getComputedStyle(node).display!=='none').map(node=>node.dataset.kpiTier),
      visible:[...document.querySelectorAll('#kpis .kpi')].filter(node=>node.getClientRects().length).length
    }));
    assert(expanded.state==='true'&&expanded.tiers.length===3&&expanded.visible===12,`${viewport.name}: 完整指标无法展开 ${JSON.stringify(expanded)}`);
    await page.click('#dashboard-kpi-toggle');

    await page.click('[data-dashboard-analysis="funnel"]');
    assert(await page.locator('#funnel-drilldown-modal').evaluate(node=>node.classList.contains('show')),`${viewport.name}: 漏斗深入分析入口无效`);
    await page.click('#funnel-drilldown-close');

    await page.click('[data-dashboard-analysis="operations"]');
    assert(await page.locator('.operations-workbench-body').evaluate(node=>!node.hidden),`${viewport.name}: 目标与行动无法展开`);

    await page.screenshot({path:path.join(output,`${viewport.name}-operations.png`),fullPage:false});

    await page.evaluate(()=>showView('design-requests'));
    await page.waitForSelector('#design-requests-root .dr-workspace');
    await page.waitForTimeout(80);
    const design=await page.evaluate(()=>({
      active:document.querySelector('#tabbar button.active')?.dataset.view,
      overflow:document.documentElement.scrollWidth-innerWidth,
      filters:[...document.querySelectorAll('#view-design-requests .dr-filter-row :is(input,select,button)')].map(node=>{const box=node.getBoundingClientRect();return{left:box.left,right:box.right,top:box.top,bottom:box.bottom};}),
      workspace:document.querySelector('#view-design-requests .dr-workspace')?.getBoundingClientRect().width
    }));
    assert(design.active==='design-requests'&&design.overflow<=1&&design.workspace>0,`${viewport.name}: 设计需求池边界错误 ${JSON.stringify(design)}`);
    await page.screenshot({path:path.join(output,`${viewport.name}-design.png`),fullPage:false});

    await page.goto(pathToFileURL(path.join(root,'public-design-request.html')).href);
    await page.waitForSelector('#design-request-form');
    const publicForm=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth-innerWidth,fields:document.querySelectorAll('#design-request-form input,#design-request-form select,#design-request-form textarea').length,title:document.querySelector('.public-intro h1')?.textContent.trim()}));
    assert(publicForm.overflow<=1&&publicForm.fields>8&&publicForm.title,`${viewport.name}: 公开设计表单边界或字段错误 ${JSON.stringify(publicForm)}`);
    await page.screenshot({path:path.join(output,`${viewport.name}-public-form.png`),fullPage:false});
    assert(!errors.length,`${viewport.name}: ${errors.join(' | ')}`);
    report.push({viewport:viewport.name,initial,expanded,design,publicForm,errors});
    await page.close();
  }
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({url,report},null,2));
  await browser.close();
  console.log(JSON.stringify({ok:true,report:path.join(output,'report.json')},null,2));
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
