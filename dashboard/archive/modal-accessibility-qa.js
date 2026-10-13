const path = require('path');
const {pathToFileURL} = require('url');
const {chromium} = require('./qa-browser');
const {readSourceVersion} = require('./qa-contract');

const root = path.resolve(__dirname, '..');
const url = process.env.DASHBOARD_URL || pathToFileURL(path.join(root, 'index.html')).href;

function assert(condition, message){
  if(!condition)throw new Error(message);
}

(async()=>{
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const runtimeErrors=[];
  page.on('pageerror',error=>runtimeErrors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')runtimeErrors.push(message.text());});
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.clear();sessionStorage.clear();});
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForFunction(()=>window.DashboardModalAccessibility&&window.DashboardAiPrompts&&document.querySelectorAll('#kpis .kpi').length>0,{timeout:60000});

  await page.focus('#apple-ai-prompt');
  await page.click('#apple-ai-prompt');
  await page.waitForSelector('#apple-ai-prompt-editor.show');
  const promptOpen=await page.evaluate(()=>{
    const mask=document.querySelector('#apple-ai-prompt-editor'),dialog=mask.querySelector('[role="dialog"][aria-modal="true"]');
    const background=[...document.body.children].filter(node=>node!==mask&&!node.contains(mask));
    return {activeId:document.activeElement?.id,dialogTabIndex:dialog.tabIndex,backgroundInert:background.every(node=>node.inert&&node.getAttribute('aria-hidden')==='true')};
  });
  assert(promptOpen.activeId==='apple-ai-prompt-input','AI 提示词弹窗未聚焦到初始字段');
  assert(promptOpen.dialogTabIndex===-1,'弹窗本体缺少可程序聚焦的备用位置');
  assert(promptOpen.backgroundInert,'弹窗打开时背景仍可聚焦或可被辅助技术读取');

  const injectedBackground=await page.evaluate(()=>{const node=document.createElement('div');node.id='modal-qa-late-background';node.tabIndex=0;node.textContent='late background';document.body.appendChild(node);return node.id;});
  await page.waitForFunction(id=>document.getElementById(id)?.inert&&document.getElementById(id)?.getAttribute('aria-hidden')==='true',injectedBackground);

  await page.focus('#apple-ai-prompt-editor [data-ai-prompt-run]');
  await page.keyboard.press('Tab');
  assert(await page.evaluate(()=>document.activeElement===document.querySelector('#apple-ai-prompt-editor [data-ai-prompt-close]')),'Tab 未从末项回到弹窗首项');
  await page.keyboard.press('Shift+Tab');
  assert(await page.evaluate(()=>document.activeElement===document.querySelector('#apple-ai-prompt-editor [data-ai-prompt-run]')),'Shift+Tab 未在弹窗内反向循环');
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#apple-ai-prompt-editor')?.classList.contains('show'));
  assert(await page.evaluate(()=>document.activeElement?.id==='apple-ai-prompt'),'关闭 AI 提示词弹窗后未返回触发按钮');
  assert(await page.evaluate(()=>[...document.body.children].filter(node=>node.id!=='apple-ai-prompt-editor'&&node.id!=='ai-import-modal').every(node=>!node.inert&&node.getAttribute('aria-hidden')!=='true')),'关闭弹窗后背景 inert 或 aria-hidden 未恢复');
  await page.evaluate(id=>document.getElementById(id)?.remove(),injectedBackground);

  await page.click('#methodology-open');
  await page.waitForSelector('#methodology-modal.show');
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#methodology-modal')?.classList.contains('show'));
  assert(await page.evaluate(()=>document.activeElement?.id==='methodology-open'),'关闭静态弹窗后未返回触发按钮');
  assert(await page.evaluate(()=>[...document.body.children].filter(node=>node.id!=='apple-ai-prompt-editor'&&node.id!=='ai-import-modal').every(node=>!node.inert&&node.getAttribute('aria-hidden')!=='true')),'关闭静态弹窗后背景 inert 或 aria-hidden 未恢复');

  await page.evaluate(()=>{
    showView('eventlib');
    state.eventUi.section='list';
    renderEventLibrary();
  });
  await page.waitForSelector('#event-star-filter',{state:'visible'});
  const mobileTargets=await page.evaluate(()=>{
    const selectors=['#event-star-filter','#event-list-limit'];
    return Object.fromEntries(selectors.map(selector=>{
      const node=document.querySelector(selector),rect=node?.getBoundingClientRect(),style=node?getComputedStyle(node):null;
      return [selector,{width:rect?.width||0,height:rect?.height||0,fontSize:style?.fontSize||'',visible:!!rect&&rect.width>0&&rect.height>0}];
    }));
  });
  assert(mobileTargets['#event-star-filter'].width>=40&&mobileTargets['#event-star-filter'].height>=40,'移动端星标按钮命中区小于 40px');
  assert(mobileTargets['#event-list-limit'].height>=40,'移动端列表条数选择器命中区小于 40px');
  assert(/^V\d{8}$/.test(readSourceVersion(path.join(root,'index.html'))),'版本号格式错误');

  await browser.close();
  assert(runtimeErrors.length===0,`Runtime errors: ${runtimeErrors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,promptOpen,mobileTargets,runtimeErrors},null,2));
})().catch(error=>{console.error(error);process.exit(1);});
