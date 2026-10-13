const path = require('path');
const fs = require('fs');
const {pathToFileURL} = require('url');
const {chromium} = require('./qa-browser');

const root = path.resolve(__dirname, '..');
const url = process.env.DASHBOARD_URL || pathToFileURL(path.join(root, 'index.html')).href;
const outputDir = path.join(__dirname, 'column-menu-audit');

(async()=>{
  fs.mkdirSync(outputDir,{recursive:true});
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:867,height:1046}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  await page.goto(url);
  await page.waitForSelector('#kpis .kpi');
  await page.click('#nav-entry-toggle');
  await page.waitForFunction(()=>document.querySelector('#nav-entry-toggle')?.getAttribute('aria-expanded')==='true');
  await page.click('#tabbar [data-view="entry-cust"]');
  await page.click('#cust-list .col-menu-btn');
  await page.waitForSelector('body > .col-menu-pop.portal-open');
  const result=await page.evaluate(()=>{
    const button=document.querySelector('#cust-list .col-menu-btn');
    const pop=document.querySelector('body > .col-menu-pop.portal-open');
    const rect=pop.getBoundingClientRect();
    return {
      icon:button.querySelector('svg')?.getAttribute('data-lucide'),
      expanded:button.getAttribute('aria-expanded'),
      optionCount:pop.querySelectorAll('[data-col-toggle]').length,
      popover:{left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom},
      viewport:{width:innerWidth,height:innerHeight},
      inViewport:rect.left>=8&&rect.right<=innerWidth-8&&rect.top>=8&&rect.bottom<=innerHeight-8
    };
  });
  await page.screenshot({path:path.join(outputDir,'tablet-open.png'),fullPage:false});
  await browser.close();
  if(errors.length) throw new Error(errors.join(' | '));
  if(result.icon!=='columns-3'||result.expanded!=='true'||!result.inViewport||result.optionCount<4) throw new Error(JSON.stringify(result));
  console.log(JSON.stringify({ok:true,url,result,errors},null,2));
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
