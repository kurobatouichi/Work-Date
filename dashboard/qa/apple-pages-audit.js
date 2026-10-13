const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const {VERSION_SELECTOR,assertVersionMatchesSource}=require('./qa-contract');

async function openView(page,view){
  await page.click(`#tabbar [data-view="${view}"]`);
  if(view==='region')await page.waitForFunction(()=>window.DashboardResources?.status('region').status==='ready'&&window.regionDashboardTest);
}

(async()=>{
  const root=path.resolve(__dirname,'..');
  const pagePath=path.join(root,'index.html');
  const output=path.join(root,'qa','apple-audit');
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:1100},deviceScaleFactor:1});
  const errors=[];
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(pathToFileURL(path.join(root,'index.html')).href);
  await page.waitForSelector('#kpis .kpi');
  const views=['dash','eventlib','entry-act','entry-lead','entry-cust','entry-rev','entry-exp','channels','region'];
  const audit=[];
  for(let i=0;i<views.length;i++){
    const view=views[i];
    await openView(page,view);
    await page.waitForTimeout(view==='region'?700:180);
    const state=await page.evaluate(v=>{
      const section=document.querySelector(`#view-${v}`);
      const firstCard=section?.querySelector('.card');
      return {
        view:v,
        heading:section?.querySelector('h2,.hd')?.textContent?.trim()?.slice(0,80)||'',
        documentWidth:document.documentElement.scrollWidth,
        viewportWidth:innerWidth,
        sectionTop:Math.round(section?.getBoundingClientRect().top||0),
        firstCardTop:Math.round(firstCard?.getBoundingClientRect().top||0),
        cardCount:section?.querySelectorAll('.card').length||0,
        filters:section?.querySelectorAll('.filters,.listtools,.eventlib-toolbar,.event-task-toolbar,.geo-filters').length||0
      };
    },view);
    audit.push(state);
    await page.screenshot({path:path.join(output,`${String(i+1).padStart(2,'0')}-${view}.png`),fullPage:false});
  }
  await page.click('#brand-home');
  const brandClickHome=await page.locator('#view-dash.active').count()===1;
  await page.click('#tabbar [data-view="region"]');
  await page.focus('#brand-home');
  await page.keyboard.press('Enter');
  const brandKeyboardHome=await page.locator('#view-dash.active').count()===1;
  await page.setViewportSize({width:1774,height:1354});
  await page.click('#tabbar [data-view="dash"]');
  await page.waitForTimeout(180);
  await page.screenshot({path:path.join(output,'10-dash-reference-size.png'),fullPage:false});
  const structure=await page.evaluate(versionSelector=>({
    pageHeroes:document.querySelectorAll('.apple-section-hero').length,
    formSections:document.querySelectorAll('.apple-form-section,.entry-form-panel').length,
    navIcons:document.querySelectorAll('#tabbar .lucide').length,
    version:document.querySelector(versionSelector)?.textContent?.trim()||'',
    systemToolsTrigger:document.querySelector('#apple-system-trigger')?.getAttribute('aria-label')||'',
    systemToolsClosedByDefault:!document.querySelector('.hdr-actions')?.classList.contains('open')
  }),VERSION_SELECTOR);
  assertVersionMatchesSource(structure.version,pagePath);
  await page.setViewportSize({width:900,height:900});
  await page.click('#apple-system-trigger');
  const systemMenuOpen=await page.locator('.hdr-actions').evaluate(el=>el.classList.contains('open'));
  await page.keyboard.press('Escape');
  const systemMenuClosed=await page.locator('.hdr-actions').evaluate(el=>!el.classList.contains('open'));
  await page.setViewportSize({width:1052,height:1046});
  await page.click('#tabbar [data-view="eventlib"]');
  await page.click('#event-add');
  await page.waitForTimeout(300);
  const modalLayering=await page.evaluate(()=>{
    const mask=document.querySelector('#event-editor-modal');
    const modal=mask?.querySelector('.modal');
    const sidebar=document.querySelector('header');
    const drawer=document.querySelector('#event-ai-drawer');
    const rect=modal?.getBoundingClientRect();
    const hit=rect?document.elementFromPoint(rect.left+12,Math.min(rect.bottom-12,rect.top+100)):null;
    return {
      maskZ:Number(getComputedStyle(mask).zIndex),
      sidebarZ:Number(getComputedStyle(sidebar).zIndex),
      drawerZ:Number(getComputedStyle(drawer).zIndex),
      formOwnsOverlap:Boolean(hit?.closest('#event-editor-modal')),
      documentWidth:document.documentElement.scrollWidth,
      viewportWidth:innerWidth
    };
  });
  await page.screenshot({path:path.join(output,'11-event-editor-medium.png'),fullPage:false});
  await page.click('#event-editor-close');
  await page.setViewportSize({width:390,height:844});
  const mobile=[];
  for(const view of views){
    await openView(page,view);
    await page.waitForTimeout(view==='region'?280:60);
    mobile.push(await page.evaluate(v=>({view:v,documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth}),view));
  }
  await browser.close();
  console.log(JSON.stringify({audit,structure,brandClickHome,brandKeyboardHome,systemMenuOpen,systemMenuClosed,modalLayering,mobile,errors},null,2));
  if(errors.length||audit.some(x=>x.documentWidth>x.viewportWidth)||mobile.some(x=>x.documentWidth>x.viewportWidth)||modalLayering.documentWidth>modalLayering.viewportWidth||modalLayering.maskZ<=modalLayering.sidebarZ||modalLayering.drawerZ<=modalLayering.sidebarZ||!modalLayering.formOwnsOverlap||structure.pageHeroes!==9||structure.formSections<10||structure.systemToolsTrigger!=='打开数据与系统工具'||!structure.systemToolsClosedByDefault||!brandClickHome||!brandKeyboardHome||!systemMenuOpen||!systemMenuClosed)process.exit(1);
})().catch(e=>{console.error(e);process.exit(1);});
