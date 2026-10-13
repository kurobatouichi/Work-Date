const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

(async()=>{
  const root=path.resolve(__dirname,'..');
  const out=path.join(root,'qa','channel-workspace-audit');
  fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:1100}});
  const errors=[];
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.goto(pathToFileURL(path.join(root,'index.html')).href);
  await page.waitForSelector('#kpis .kpi');
  await page.click('#tabbar [data-view="channels"]');
  await page.waitForSelector('#chan-editor .channel-tree-group');

  const initial=await page.evaluate(()=>({
    stats:document.querySelectorAll('.channel-overview .channel-stat').length,
    groups:document.querySelectorAll('.channel-tree-group').length,
    expanded:document.querySelectorAll('.channel-tree-group:not(.collapsed)').length,
    visibleTier2:[...document.querySelectorAll('.channel-tree-row')].filter(x=>x.getClientRects().length).length,
    visibleTier3:[...document.querySelectorAll('.channel-tier3-chip')].filter(x=>x.getClientRects().length).length,
    path:document.querySelector('.channel-breadcrumb')?.textContent.trim(),
    guardOpen:document.querySelector('.channel-guard')?.open,
    documentWidth:document.documentElement.scrollWidth,
    viewportWidth:innerWidth
  }));
  const firstTier2=page.locator('[data-ch-select="tier2"]').first();
  if(!(await firstTier2.isVisible()))await page.locator('[data-ch-toggle]').first().click();
  await firstTier2.click();
  await page.waitForTimeout(100);
  const tier2=await page.evaluate(()=>({
    visibleTier3:[...document.querySelectorAll('.channel-tier3-chip')].filter(x=>x.getClientRects().length).length,
    pathButtons:document.querySelectorAll('.channel-breadcrumb button').length,
    detail:document.querySelector('.channel-detail-title b')?.textContent.trim(),
    selectedType:channelManagerUi().selectedType
  }));
  const firstTier3=page.locator('.channel-tier3-chip:visible').first();
  if(await firstTier3.count())await firstTier3.click();
  await page.waitForTimeout(100);
  const tier3=await page.evaluate(()=>({
    pathButtons:document.querySelectorAll('.channel-breadcrumb button').length,
    detail:document.querySelector('.channel-detail-title b')?.textContent.trim(),
    selectedType:channelManagerUi().selectedType,
    actionCount:document.querySelectorAll('.channel-detail-actions button').length
  }));
  await page.locator('.channel-guard summary').click();
  const guardOpen=await page.locator('.channel-guard').evaluate(el=>el.open);
  await page.screenshot({path:path.join(out,'desktop.png'),fullPage:false});

  await page.setViewportSize({width:390,height:844});
  await page.waitForTimeout(180);
  const mobile=await page.evaluate(()=>({
    documentWidth:document.documentElement.scrollWidth,
    viewportWidth:innerWidth,
    statWidth:document.querySelector('.channel-stat')?.getBoundingClientRect().width,
    managerColumns:getComputedStyle(document.querySelector('.channel-manager')).gridTemplateColumns,
    detailRight:document.querySelector('.channel-detail-panel')?.getBoundingClientRect().right
  }));
  await page.screenshot({path:path.join(out,'mobile.png'),fullPage:false});
  await browser.close();

  const result={initial,tier2,tier3,guardOpen,mobile,errors};
  console.log(JSON.stringify(result,null,2));
  if(initial.stats<5||initial.groups<1||initial.expanded>1||initial.visibleTier3!==0||initial.documentWidth>initial.viewportWidth||tier2.selectedType!=='tier2'||tier2.visibleTier3<1||tier2.pathButtons!==2||tier3.selectedType!=='tier3'||tier3.pathButtons!==3||tier3.actionCount<3||!guardOpen||mobile.documentWidth>mobile.viewportWidth||mobile.detailRight>mobile.viewportWidth+1||errors.length)process.exit(1);
})().catch(error=>{console.error(error);process.exit(1);});
