const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const {VERSION_SELECTOR,assertVersionMatchesSource}=require('./qa-contract');

const root=path.resolve(__dirname,'..');
const pagePath=path.join(root,'index.html');
const url=process.env.DASHBOARD_URL||pathToFileURL(pagePath).href;
const output=path.join(__dirname,'stage10-simplification');

function assert(condition,message){if(!condition)throw new Error(message);}

(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  const report={url,viewports:[],errors:[]};

  for(const viewport of [{name:'desktop',width:1440,height:1000},{name:'tablet',width:1092,height:1046},{name:'mobile',width:390,height:844}]){
    const page=await browser.newPage({viewport});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
    await page.goto(url);
    await page.waitForSelector('#kpis .kpi');

    const initial=await page.evaluate(versionSelector=>{
      const visible=el=>{const style=getComputedStyle(el),rect=el.getBoundingClientRect();return style.display!=='none'&&style.visibility!=='hidden'&&rect.width>0&&rect.height>0;};
      const directNav=[...document.querySelectorAll('#tabbar > button,#tabbar > .nav-entry-group > .nav-entry-toggle')].filter(visible);
      const panels=[...document.querySelectorAll('[data-dashboard-detail-panel]')];
      return {
        version:document.querySelector(versionSelector)?.textContent?.trim(),
        topLevelCards:document.querySelectorAll('#view-dash>.card').length,
        allDashboardCards:document.querySelectorAll('#view-dash .card').length,
        nestedCards:document.querySelectorAll('#view-dash .card .card').length,
        primaryNav:directNav.length,
        entryMenuVisible:visible(document.querySelector('#nav-entry-menu')),
        filterMoreOpen:document.querySelector('#dashboard-filter-more-toggle')?.getAttribute('aria-expanded')==='true',
        detailPanelsVisible:panels.filter(visible).map(panel=>panel.dataset.dashboardDetailPanel),
        documentWidth:document.documentElement.scrollWidth,
        viewportWidth:innerWidth
      };
    },VERSION_SELECTOR);

    await page.click('#dashboard-filter-more-toggle');
    const filterLayout=await page.evaluate(()=>{
      const filters=document.querySelector('.dashboard-filters').getBoundingClientRect();
      const panel=document.querySelector('.dashboard-filter-more-grid');
      const panelRect=panel.getBoundingClientRect();
      const kpis=document.getElementById('kpis').getBoundingClientRect();
      const style=getComputedStyle(panel);
      return {filtersLeft:filters.left,filtersRight:filters.right,filtersBottom:filters.bottom,panelLeft:panelRect.left,panelRight:panelRect.right,panelBottom:panelRect.bottom,kpisTop:kpis.top,position:style.position,boxShadow:style.boxShadow};
    });
    if(viewport.name==='desktop')await page.screenshot({path:path.join(output,'desktop-filter-open.png'),fullPage:false});
    await page.click('#dashboard-filter-more-toggle');

    await page.click('[data-dashboard-detail="pivot"]');
    const pivot=await page.evaluate(()=>({
      pivotVisible:!!document.querySelector('[data-dashboard-detail-panel="pivot"]')?.offsetParent,
      valueVisible:!!document.querySelector('[data-dashboard-detail-panel="value"]')?.offsetParent,
      selected:document.querySelector('[data-dashboard-detail="pivot"]')?.getAttribute('aria-selected')
    }));

    await page.click('#nav-entry-toggle');
    const menu=await page.locator('#nav-entry-menu').boundingBox();
    const menuState=await page.evaluate(()=>({
      expanded:document.querySelector('#nav-entry-toggle')?.getAttribute('aria-expanded'),
      entries:document.querySelectorAll('#nav-entry-menu [data-view^="entry-"]').length,
      visibleEntries:[...document.querySelectorAll('#nav-entry-menu [data-view^="entry-"]')].filter(button=>button.offsetParent!==null).length,
      position:getComputedStyle(document.querySelector('#nav-entry-menu')).position,
      toggleRight:document.querySelector('#nav-entry-toggle').getBoundingClientRect().right,
      menuBottom:document.querySelector('#nav-entry-menu').getBoundingClientRect().bottom,
      channelsTop:document.querySelector('#tabbar [data-view="channels"]').getBoundingClientRect().top,
      hitTest:document.elementFromPoint(Math.min(innerWidth-2,document.querySelector('#nav-entry-menu').getBoundingClientRect().left+100),document.querySelector('#nav-entry-menu').getBoundingClientRect().top+20)?.closest('#nav-entry-menu')?.id||'',
      documentWidth:document.documentElement.scrollWidth,
      viewportWidth:innerWidth
    }));
    if(viewport.name==='desktop'||viewport.name==='tablet')await page.screenshot({path:path.join(output,`${viewport.name}-nav-open.png`),fullPage:false});
    await page.click('#nav-entry-menu [data-view="entry-lead"]');
    const entryNavigation=await page.evaluate(()=>({
      leadActive:document.querySelector('#view-entry-lead')?.classList.contains('active'),
      groupActive:document.querySelector('#nav-entry-toggle')?.classList.contains('group-active'),
      menuClosed:!document.querySelector('#nav-entry-group')?.classList.contains('open')
    }));
    if(viewport.name==='desktop'){
      await page.click('#nav-entry-toggle');await page.click('#nav-entry-menu [data-view="entry-cust"]');
      const customerNavigation=await page.evaluate(()=>({
        customerActive:document.querySelector('#view-entry-cust')?.classList.contains('active'),
        menuOpen:document.querySelector('#nav-entry-group')?.classList.contains('open'),
        customerVisible:document.querySelector('#nav-entry-menu [data-view="entry-cust"]')?.offsetParent!==null
      }));
      assert(customerNavigation.customerActive&&!customerNavigation.menuOpen&&!customerNavigation.customerVisible,'desktop: 选择数据页面后浮出菜单没有收起');
      await page.waitForTimeout(180);
      await page.screenshot({path:path.join(output,'desktop-entry-customer-open.png'),fullPage:false});
    }
    await page.evaluate(()=>window.scrollTo(0,Math.min(900,document.documentElement.scrollHeight-innerHeight)));
    await page.evaluate(()=>document.querySelector('#tabbar [data-view="dash"]')?.click());
    await page.waitForFunction(()=>scrollY<=1,null,{timeout:1000});
    const returnedScroll=await page.evaluate(()=>scrollY);
    const returnedTop=returnedScroll<=1;

    if(viewport.name==='desktop'){
      for(const [button,modal,close] of [
        ['[data-operations-open="target-manage-open"]','#target-modal','#target-modal-close'],
        ['[data-operations-open="action-center-open"]','#action-center-modal','#action-center-close'],
        ['[data-operations-open="performance-review-open"]','#performance-review-modal','#review-modal-close'],
        ['[data-operations-open="data-health-open"]','#data-health-modal','#data-health-close'],
        ['#methodology-open','#methodology-modal','#methodology-close']
      ]){
        await page.click(button);assert(await page.locator(modal).evaluate(el=>el.classList.contains('show')),`${button} 没有打开原功能`);await page.click(close);
      }
    }

    await page.screenshot({path:path.join(output,`${viewport.name}-dashboard.png`),fullPage:false});
    const row={name:viewport.name,initial,filterLayout,pivot,menuState,entryNavigation,returnedTop,returnedScroll,menu,errors};
    report.viewports.push(row);report.errors.push(...errors.map(error=>`${viewport.name}: ${error}`));

    assertVersionMatchesSource(initial.version,pagePath,`${viewport.name} 版本号`);
    assert(initial.topLevelCards===2,`${viewport.name}: 首页顶层管理区未收敛为两个工作台`);
    assert(initial.allDashboardCards<=4,`${viewport.name}: 首页卡片仍然过多`);
    assert(initial.nestedCards===0,`${viewport.name}: 首页出现卡片嵌套`);
    assert(initial.primaryNav===7,`${viewport.name}: 一级导航不是7项`);
    assert(!initial.entryMenuVisible,`${viewport.name}: 数据录入菜单默认没有收起`);
    assert(!initial.filterMoreOpen,`${viewport.name}: 更多筛选默认没有收起`);
    assert(filterLayout.position==='static'&&filterLayout.panelBottom<=filterLayout.filtersBottom+1&&filterLayout.filtersBottom<=filterLayout.kpisTop+1,`${viewport.name}: 更多筛选仍然覆盖KPI卡片`);
    assert(filterLayout.panelLeft<=filterLayout.filtersLeft+16&&filterLayout.panelRight>=filterLayout.filtersRight-16,`${viewport.name}: 更多筛选没有占满筛选区宽度`);
    assert(initial.detailPanelsVisible.length===1&&initial.detailPanelsVisible[0]==='value',`${viewport.name}: 两张经营明细仍同时显示`);
    assert(initial.documentWidth<=initial.viewportWidth+1,`${viewport.name}: 首页横向溢出`);
    assert(pivot.pivotVisible&&!pivot.valueVisible&&pivot.selected==='true',`${viewport.name}: 营业额透视切换失败`);
    assert(menuState.expanded==='true'&&menuState.entries===5&&menuState.visibleEntries===5,`${viewport.name}: 数据录入菜单内容不完整`);
    if(viewport.name==='tablet')assert(menuState.hitTest==='nav-entry-menu',`${viewport.name}: 数据录入菜单已展开但被紧凑侧栏裁切`);
    if(viewport.name==='desktop')assert(menuState.position==='absolute'&&menu.x>=menuState.toggleRight,`${viewport.name}: 数据录入菜单没有从侧栏向右浮出`);
    assert(menu&&menu.x>=0&&menu.x+menu.width<=viewport.width+1,`${viewport.name}: 数据录入菜单超出视口`);
    assert(menuState.documentWidth<=menuState.viewportWidth+1,`${viewport.name}: 打开数据录入菜单后横向溢出`);
    assert(entryNavigation.leadActive&&entryNavigation.groupActive&&entryNavigation.menuClosed,`${viewport.name}: 数据录入导航状态错误`);
    assert(returnedTop,`${viewport.name}: 跨页面切换没有返回页面顶部，scrollY=${returnedScroll}`);
    assert(!errors.length,`${viewport.name}: ${errors.join(' | ')}`);
    await page.close();
  }

  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
  console.log(JSON.stringify({ok:true,report:path.join(output,'report.json'),viewports:report.viewports.map(row=>({name:row.name,cards:row.initial.allDashboardCards,primaryNav:row.initial.primaryNav,detail:row.initial.detailPanelsVisible,errors:row.errors}))},null,2));
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
