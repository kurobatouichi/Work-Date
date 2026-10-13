const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url'),{chromium}=require('./qa-browser');
const out=path.join(__dirname,'studio-workspace');fs.mkdirSync(out,{recursive:true});
(async()=>{const browser=await chromium.launch(),report={ok:false,layouts:[],errors:[]};try{
 const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});page.on('pageerror',error=>report.errors.push(error.message));
 await page.addInitScript(()=>{localStorage.clear();sessionStorage.clear();window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
 await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);await page.waitForSelector('#kpis .kpi');
 await page.evaluate(()=>document.getElementById('ai-workbench-open').click());await page.waitForSelector('#ai-import-modal[aria-hidden="false"]');
 for(const theme of ['light','dark'])for(const width of [1440,1180,900,680,390]){
  await page.setViewportSize({width,height:width===390?844:1000});await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
  const layout=await page.evaluate(()=>{const modal=document.getElementById('ai-import-modal').getBoundingClientRect(),head=document.querySelector('.ai-import-heading').getBoundingClientRect(),left=innerWidth<=680?0:document.querySelector('body>header').getBoundingClientRect().right;return{width:innerWidth,modalLeft:modal.left,headerLeft:head.left,sidebarRight:left,right:modal.right,overflow:document.documentElement.scrollWidth-innerWidth};});
  assert(layout.modalLeft>=layout.sidebarRight-1,'AI控制台被侧栏遮挡');assert(layout.headerLeft>=layout.modalLeft,'AI标题被裁切');assert(layout.right<=width+1&&layout.overflow<=1,'AI控制台横向溢出');report.layouts.push({theme,...layout});
  if(width===1440||width===390)await page.screenshot({path:path.join(out,`ai-${theme}-${width}.png`)});
 }
 await page.evaluate(()=>document.getElementById('ai-import-close').click());await page.waitForSelector('#ai-import-modal[aria-hidden="true"]',{state:'hidden'});
 await page.setViewportSize({width:1440,height:1000});
 await page.evaluate(()=>{state.data.leads=[{id:'STUDIO-READONLY',company:'只读验收公司',date:'2026-10-09',status:'new',level:'A'}];window.DASHBOARD_SNAPSHOT=true;showView('entry-lead');renderLeadList();setEntryWorkspaceMode('entry-lead','list');DashboardStudio.refresh();});
 await page.waitForSelector('#studio-lead-cards .studio-record');assert.equal(await page.locator('#studio-lead-cards [data-lead-star]').count(),0,'只读状态出现星标写入入口');
 await page.click('#studio-lead-cards [data-studio-detail]');await page.waitForSelector('#studio-detail-mask.show');await page.waitForFunction(()=>document.getElementById('main-content').inert);assert.equal(await page.locator('[data-studio-edit]').count(),0,'只读状态出现编辑入口');
 await page.keyboard.press('Tab');assert(await page.evaluate(()=>document.getElementById('studio-detail-mask').contains(document.activeElement)),'详情焦点逃出对话框');
 await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.getElementById('main-content').inert);await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert(await page.evaluate(()=>document.activeElement.matches('[data-studio-detail]')),'关闭详情未恢复焦点');
 assert.deepEqual(report.errors,[]);report.ok=true;
}finally{await browser.close();fs.writeFileSync(path.join(out,'overlay-report.json'),JSON.stringify(report,null,2));}console.log(JSON.stringify(report));})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
