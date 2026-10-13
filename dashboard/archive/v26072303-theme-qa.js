/* V26072303 主题回归：浅色/深色 × 桌面/手机 × 核心视图截图与控制台错误 */
const fs=require('fs');
const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const {VERSION_SELECTOR,assertVersionMatchesSource}=require('./qa-contract');

(async()=>{
  const root=path.resolve(__dirname,'..');
  const pagePath=path.join(root,'index.html');
  const out=path.join(__dirname,'v26072303-theme');
  fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch();
  const errors=[];
  const views=[['dash','dash'],['design-requests','design-requests'],['channels','channels'],['entry-lead','entry-lead']];

  for(const theme of ['light','dark']){
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    await page.addInitScript((t)=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.setItem('dashboard-theme',t);},theme);
    page.on('pageerror',e=>errors.push(`[${theme}] `+e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(`[${theme}] `+m.text());});
    await page.goto(pathToFileURL(path.join(root,'index.html')).href);
    await page.waitForSelector('#kpis .kpi');
    await page.waitForTimeout(900);
    await page.screenshot({path:path.join(out,`desktop-${theme}-dash.png`)});
    for(const [view,name] of views.slice(1)){
      await page.evaluate(v=>{document.querySelector(`#tabbar [data-view="${v}"]`)?.click();},view);
      await page.waitForTimeout(700);
      await page.screenshot({path:path.join(out,`desktop-${theme}-${name}.png`)});
    }
    const meta=await page.evaluate(versionSelector=>({
      theme:document.documentElement.dataset.theme,
      version:document.querySelector(versionSelector)?.textContent.trim(),
      primary:getComputedStyle(document.documentElement).getPropertyValue('--c-primary').trim(),
      sidebarW:getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w').trim(),
      docW:document.documentElement.scrollWidth,winW:innerWidth
    }),VERSION_SELECTOR);
    assertVersionMatchesSource(meta.version,pagePath,`${theme} 主题版本号`);
    console.log(theme.toUpperCase(),JSON.stringify(meta));
    await page.close();
  }

  // 手机端
  for(const theme of ['light','dark']){
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await page.addInitScript((t)=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.setItem('dashboard-theme',t);},theme);
    page.on('pageerror',e=>errors.push(`[mobile-${theme}] `+e.message));
    await page.goto(pathToFileURL(path.join(root,'index.html')).href);
    await page.waitForSelector('#kpis .kpi');
    await page.waitForTimeout(900);
    await page.screenshot({path:path.join(out,`mobile-${theme}-dash.png`)});
    await page.close();
  }

  // 公开表单
  const pub=await browser.newPage({viewport:{width:1280,height:900}});
  await pub.goto(pathToFileURL(path.join(root,'public-design-request.html')).href);
  await pub.waitForTimeout(700);
  await pub.screenshot({path:path.join(out,'public-form-light.png')});
  await pub.emulateMedia({colorScheme:'dark'});
  await pub.waitForTimeout(400);
  await pub.screenshot({path:path.join(out,'public-form-dark.png')});
  await pub.close();

  await browser.close();
  console.log('console errors:',errors.length?errors.slice(0,8):'none');
})();
