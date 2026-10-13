const fs = require('fs');
const path = require('path');
const {pathToFileURL} = require('url');
const {chromium} = require('./qa-browser');

(async()=>{
  const output=path.join(__dirname,'optimization-20260907',process.env.QA_PHASE||'before');
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{localStorage.clear();window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.setItem('dashboard-theme','light');});
    await page.route(/^https?:/,route=>route.abort());
    await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href,{waitUntil:'load'});
    await page.waitForSelector('#kpis .kpi');
    const baseline=await page.evaluate(()=>{
      const timings=[];
      for(let i=0;i<3;i++){const start=performance.now();renderAll();timings.push(Math.round(performance.now()-start));}
      const css=[...document.styleSheets].map(sheet=>{
        try{
          const rules=[...sheet.cssRules].map(rule=>rule.cssText),seen=new Set();let duplicates=0,bytes=0;
          for(const rule of rules){if(seen.has(rule)){duplicates++;bytes+=rule.length;}seen.add(rule);}
          return {file:sheet.href?.split('/').pop(),rules:rules.length,duplicates,bytes};
        }catch(e){return {file:sheet.href,error:e.message};}
      });
      return {renderAllMs:timings,domNodes:document.querySelectorAll('*').length,css};
    });
    console.log('BASELINE',JSON.stringify(baseline));
    const views=await page.locator('#tabbar [data-view]').evaluateAll(nodes=>nodes.map(node=>node.dataset.view));
    const layouts=[];
    for(const width of [1440,768,390]){
      await page.setViewportSize({width,height:1000});
      for(const view of views){
        await page.evaluate(view=>showView(view),view);
        if(view==='region')await page.waitForFunction(()=>DashboardResources.status('region').status==='ready');
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const result=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,view:document.querySelector('.view.active')?.id}));
        layouts.push(result);
        if(['dash','projects','entry-exp'].includes(view)&&width!==768)await page.screenshot({path:path.join(output,`${view}-${width}.png`)});
      }
    }
    const result={...baseline,layouts,errors};
    fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(result,null,2));
    console.log(JSON.stringify({layouts,errors,output}));
    if(errors.length||layouts.some(x=>x.scrollWidth>x.width))process.exitCode=1;
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
