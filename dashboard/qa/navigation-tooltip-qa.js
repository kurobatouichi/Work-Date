const path = require('path');
const {pathToFileURL} = require('url');
const {chromium} = require('./qa-browser');

const root = path.resolve(__dirname, '..');
const url = pathToFileURL(path.join(root, 'index.html')).href;

function assert(condition, message){
  if(!condition) throw new Error(message);
}

(async()=>{
  const browser = await chromium.launch();
  const page = await browser.newPage({viewport:{width:842,height:837}});
  const errors = [];
  page.on('pageerror', error=>errors.push(error.message));
  page.on('console', message=>{ if(message.type()==='error') errors.push(message.text()); });
  await page.addInitScript(()=>{
    window.DASHBOARD_SKIP_NOTION_BOOTSTRAP = true;
    try{ localStorage.clear(); sessionStorage.clear(); }catch(_){}
  });
  await page.goto(url, {waitUntil:'domcontentloaded'});
  await page.waitForSelector('#tabbar button[data-ui-label]');

  const expected=['市场看板','市场活动','项目管理','设计需求','市场渠道','渠道宣发','市场线索','市场客户','营业额','品牌曝光','渠道管理','区域看板','AI控制台'];
  const labels=await page.locator('#tabbar button[data-ui-label]').evaluateAll(buttons=>buttons.map(button=>button.dataset.uiLabel));
  assert(JSON.stringify([...labels].sort())===JSON.stringify([...expected].sort()), `导航提示名称错误: ${JSON.stringify(labels)}`);
  assert(await page.locator('[data-nav-group]').count()===4, '需要四个业务导航组');
  assert(await page.locator('#tabbar button[title]').count()===0, '导航仍保留原生 title，可能出现重复提示');

  const projectButton='#tabbar button[data-view="projects"]';
  await page.hover(projectButton);
  await page.waitForTimeout(320);
  const hover=await page.locator(projectButton).evaluate(button=>{
    const style=getComputedStyle(button,'::after');
    return {
      aria:button.getAttribute('aria-label'),
      content:style.content.replace(/^['"]|['"]$/g,''),
      opacity:style.opacity,
      visibility:style.visibility,
      pointerEvents:style.pointerEvents,
      left:style.left,display:style.display,text:button.textContent.trim()
    };
  });
  assert(hover.aria==='项目管理', `项目管理无障碍名称错误: ${hover.aria}`);
  assert(hover.display==='none'&&hover.text.includes('项目管理'), `鼠标悬停提示未显示: ${JSON.stringify(hover)}`);
  assert(hover.display==='none'||hover.pointerEvents==='none', '悬停提示会阻挡鼠标操作');
  await page.screenshot({path:path.join(root,'qa','navigation-tooltip-desktop.png'),fullPage:false});

  await page.mouse.move(500,500);
  const designButton='#tabbar button[data-view="design-requests"]';
  await page.focus(designButton);
  await page.waitForTimeout(320);
  const keyboard=await page.locator(designButton).evaluate(button=>{
    const style=getComputedStyle(button,'::after');
    return {content:style.content.replace(/^['"]|['"]$/g,''),opacity:style.opacity,visibility:style.visibility,display:style.display,focused:button===document.activeElement,text:button.textContent.trim()};
  });
  assert(keyboard.focused&&keyboard.text.includes('设计需求')&&keyboard.display==='none', `键盘聚焦提示未显示: ${JSON.stringify(keyboard)}`);

  await page.setViewportSize({width:390,height:844});
  await page.locator('#ui-group-nav [data-ui-group="execution"]').click();
  await page.mouse.move(200,300);
  await page.locator('body').focus();
  const mobile=await page.locator(projectButton).evaluate(button=>{
    const style=getComputedStyle(button,'::after');
    return {
      viewport:innerWidth,
      documentWidth:document.documentElement.scrollWidth,
      content:style.content,display:style.display,
      visibleText:button.textContent.trim()
    };
  });
  assert(mobile.documentWidth<=mobile.viewport+1, '移动端导航出现页面级横向溢出');
  assert(mobile.display==='none', `移动端仍显示悬浮提示: ${JSON.stringify(mobile)}`);
  assert(mobile.visibleText.includes('项目管理'), '移动端底部导航缺少类目文字');
  await page.screenshot({path:path.join(root,'qa','navigation-tooltip-mobile.png'),fullPage:false});

  assert(errors.length===0, '页面运行错误: '+errors.join(' | '));
  console.log(JSON.stringify({labels,hover,keyboard,mobile,screenshots:['qa/navigation-tooltip-desktop.png','qa/navigation-tooltip-mobile.png'],errors},null,2));
  await browser.close();
})().catch(error=>{
  console.error(error);
  process.exit(1);
});
