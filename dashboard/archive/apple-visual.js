const fs=require('fs');
const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const {VERSION_SELECTOR,assertVersionMatchesSource}=require('./qa-contract');

(async()=>{
  const root=path.resolve(__dirname,'..');
  const pagePath=path.join(root,'index.html');
  const output=path.join(__dirname,'apple-visual');
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  const errors=[];
  const page=await browser.newPage({viewport:{width:1440,height:1100},deviceScaleFactor:1});
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(pathToFileURL(path.join(root,'index.html')).href);
  await page.waitForSelector('#kpis .kpi');
  await page.waitForTimeout(800);
  await page.screenshot({path:path.join(output,'apple-dashboard-check.png'),fullPage:false});
  const desktop=await page.evaluate(versionSelector=>({
    width:innerWidth,documentWidth:document.documentElement.scrollWidth,
    nav:document.querySelector('header')?.getBoundingClientRect().toJSON(),
    topbar:document.querySelector('.apple-topbar')?.getBoundingClientRect().toJSON(),
    kpis:document.querySelectorAll('#kpis .kpi').length,
    chart:!!document.querySelector('#apple-trend-chart svg'),
    insights:document.querySelectorAll('#apple-ai-list .apple-ai-item').length,
    version:document.querySelector(versionSelector)?.textContent
  }),VERSION_SELECTOR);
  assertVersionMatchesSource(desktop.version,pagePath);
  await page.fill('#apple-global-search','CHWE');
  await page.waitForTimeout(80);
  const searchResults=await page.locator('#apple-search-results .apple-search-result').count();
  await page.press('#apple-global-search','Escape');
  await page.click('#tabbar [data-view="eventlib"]');
  await page.waitForTimeout(250);
  const eventlibWidth=await page.evaluate(()=>document.documentElement.scrollWidth);
  await page.screenshot({path:path.join(output,'apple-eventlib-check.png'),fullPage:false});
  await page.click('#tabbar [data-view="region"]');
  await page.waitForFunction(()=>window.DashboardResources?.status('region').status==='ready'&&window.regionDashboardTest);
  await page.waitForTimeout(700);
  const regionWidth=await page.evaluate(()=>document.documentElement.scrollWidth);
  await page.screenshot({path:path.join(output,'apple-region-check.png'),fullPage:false});
  await page.click('#tabbar [data-view="dash"]');
  await page.setViewportSize({width:390,height:844});
  await page.waitForTimeout(350);
  await page.screenshot({path:path.join(output,'apple-dashboard-mobile-check.png'),fullPage:false});
  const mobile=await page.evaluate(()=>({
    width:innerWidth,documentWidth:document.documentElement.scrollWidth,
    nav:document.querySelector('header')?.getBoundingClientRect().toJSON(),
    topbar:document.querySelector('.apple-topbar')?.getBoundingClientRect().toJSON(),
    actions:document.querySelector('.hdr-actions')?.getBoundingClientRect().toJSON()
  }));
  await browser.close();
  console.log(JSON.stringify({desktop,mobile,searchResults,eventlibWidth,regionWidth,errors},null,2));
  if(errors.length||!searchResults||desktop.documentWidth>desktop.width||eventlibWidth>desktop.width||regionWidth>desktop.width||mobile.documentWidth>mobile.width) process.exit(1);
})().catch(e=>{console.error(e);process.exit(1);});
