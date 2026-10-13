#!/usr/bin/env node
const assert=require('assert');
const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const root=path.resolve(__dirname,'..');
const url=pathToFileURL(path.join(root,'index.html')).href;

(async()=>{
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.clear();sessionStorage.clear();});
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForFunction(()=>window.DashboardModalAccessibility&&window.DashboardDesignRequests&&document.querySelectorAll('#kpis .kpi').length>0,{timeout:60000});
  await page.evaluate(()=>showView('design-requests'));
  await page.waitForSelector('#dr-add-request',{state:'visible'});

  const backgroundState=async selector=>page.evaluate(selector=>{
    const overlay=document.querySelector(selector),dialog=overlay?.querySelector('[role="dialog"][aria-modal="true"]'),content=document.getElementById('main-content');
    return {active:document.activeElement?.id||document.activeElement?.getAttribute('data-dr-intake-field')||'',dialogTabIndex:dialog?.tabIndex,contentInert:content?.inert,contentHidden:content?.getAttribute('aria-hidden'),bodyScroll:getComputedStyle(document.body).overflow};
  },selector);

  await page.focus('#dr-add-request');
  await page.click('#dr-add-request');
  await page.waitForSelector('[data-dr-intake-backdrop]');
  await page.waitForTimeout(360);
  const intakeOpen=await backgroundState('[data-dr-intake-backdrop]');
  assert(intakeOpen.dialogTabIndex===-1&&intakeOpen.contentInert&&intakeOpen.contentHidden==='true',`新增需求弹窗打开状态异常 ${JSON.stringify(intakeOpen)}`);
  await page.locator('[data-dr-intake-backdrop] button').last().focus();
  await page.keyboard.press('Tab');
  assert(await page.evaluate(()=>document.querySelector('[data-dr-intake-backdrop]')?.contains(document.activeElement)),'新增需求弹窗 Tab 离开了弹窗');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-dr-intake-backdrop]',{state:'detached'});
  await page.waitForTimeout(80);
  const intakeClose=await page.evaluate(()=>({active:document.activeElement?.id||'',contentInert:document.getElementById('main-content').inert,contentHidden:document.getElementById('main-content').getAttribute('aria-hidden')}));
  assert(intakeClose.active==='dr-add-request'&&!intakeClose.contentInert,`新增需求弹窗关闭后焦点或背景没有恢复 ${JSON.stringify(intakeClose)}`);

  await page.focus('#dr-category-manage');
  await page.click('#dr-category-manage');
  await page.waitForSelector('[data-dr-category-backdrop]');
  await page.waitForTimeout(180);
  const categoryOpen=await backgroundState('[data-dr-category-backdrop]');
  assert(categoryOpen.contentInert,`类目弹窗没有锁定背景 ${JSON.stringify(categoryOpen)}`);
  const categoryRows=await page.locator('[data-dr-category-row]').count();
  await page.click('#dr-category-add');
  await page.waitForFunction(count=>document.querySelectorAll('[data-dr-category-row]').length===count+1,categoryRows);
  const categoryAfterRender=await backgroundState('[data-dr-category-backdrop]');
  assert(categoryAfterRender.contentInert&&categoryAfterRender.contentHidden==='true',`类目弹窗重绘后背景没有保持锁定 ${JSON.stringify(categoryAfterRender)}`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-dr-category-backdrop]',{state:'detached'});
  assert(await page.evaluate(()=>document.activeElement?.id==='dr-category-manage'&&!document.getElementById('main-content').inert),'类目弹窗关闭后焦点或背景没有恢复');

  await page.focus('[data-dr-open]');
  await page.click('[data-dr-open]');
  await page.waitForSelector('[data-dr-close-modal]');
  await page.waitForTimeout(180);
  const detailOpen=await backgroundState('[data-dr-close-modal]');
  assert(detailOpen.contentInert&&detailOpen.dialogTabIndex===-1,`需求详情弹窗没有锁定背景 ${JSON.stringify(detailOpen)}`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-dr-close-modal]',{state:'detached'});
  assert(await page.evaluate(()=>!document.getElementById('main-content').inert),'需求详情弹窗关闭后背景没有恢复');

  await page.evaluate(()=>showView('eventlib'));
  await page.waitForSelector('#event-smart-import',{state:'visible'});
  await page.click('#event-smart-import');
  await page.click('[data-event-import-source="file"]');
  const uploadSurface=await page.evaluate(()=>{const drop=document.getElementById('event-import-drop'),input=document.getElementById('event-import-file'),paste=document.getElementById('event-import-paste-target');return {role:drop?.getAttribute('role'),tabindex:drop?.getAttribute('tabindex'),label:drop?.getAttribute('aria-labelledby'),describedby:drop?.getAttribute('aria-describedby'),inputLabel:input?.getAttribute('aria-label'),pasteLabel:paste?.getAttribute('aria-label')};});
  assert(uploadSurface.role==='group'&&uploadSurface.tabindex==='0'&&uploadSurface.label==='event-import-drop-title'&&uploadSurface.describedby?.includes('event-import-file-status')&&uploadSurface.inputLabel&&uploadSurface.pasteLabel,`活动导入上传区语义不完整 ${JSON.stringify(uploadSurface)}`);
  await page.click('#event-import-close');

  assert(!errors.length,`运行时错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,intakeOpen,categoryOpen,detailOpen,uploadSurface,errors},null,2));
  await browser.close();
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
