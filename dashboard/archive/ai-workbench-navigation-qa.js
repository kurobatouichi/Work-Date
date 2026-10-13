const fs=require('fs');
const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const {readSourceVersion}=require('./qa-contract');

const root=path.resolve(__dirname,'..');
const pagePath=path.join(root,'index.html');
const url=process.env.DASHBOARD_URL||pathToFileURL(pagePath).href;
const output=path.join(__dirname,'ai-workbench-navigation');
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  const results=[];
  for(const viewport of [
    {name:'desktop',width:1396,height:1046},
    {name:'comment',width:842,height:837},
    {name:'mobile',width:390,height:844}
  ]){
    const page=await browser.newPage({viewport});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.addInitScript(()=>{localStorage.clear();sessionStorage.clear();window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
    await page.goto(url);
    await page.waitForFunction(()=>typeof showView==='function'&&!!window.DashboardAiImport);

    const open=async()=>{
      await page.click('#ai-workbench-open');
      await page.waitForSelector('#ai-import-modal.show');
    };
    const assertClosed=async context=>{
      const closed=await page.evaluate(()=>({
        show:document.getElementById('ai-import-modal').classList.contains('show'),
        body:document.body.classList.contains('ai-import-open'),
        expanded:document.getElementById('ai-workbench-open').getAttribute('aria-expanded')
      }));
      assert(!closed.show&&!closed.body&&closed.expanded==='false',`${viewport.name}/${context}: 离开后AI控制台仍遮挡导航 ${JSON.stringify(closed)}`);
    };

    await open();
    const visual=await page.evaluate(()=>{
      const head=document.querySelector('.ai-import-head'),modules=document.querySelector('.ai-import-modules'),active=document.querySelector('.ai-import-modules button.active'),shell=document.querySelector('.ai-import-shell');
      showView('design-requests');
      const design=document.querySelector('.dr-workspace');
      const result={
        role:shell.getAttribute('role'),
        ariaModal:shell.getAttribute('aria-modal'),
        headBackground:getComputedStyle(head).backgroundColor,
        modulesBackground:getComputedStyle(modules).backgroundColor,
        activeBackground:getComputedStyle(active).backgroundColor,
        designBackground:getComputedStyle(design).backgroundColor,
        pageBackground:getComputedStyle(document.body).backgroundColor
      };
      showView('dash');
      return result;
    });
    assert(visual.role==='region'&&!visual.ariaModal,`${viewport.name}: AI控制台仍使用阻断导航的模态语义 ${JSON.stringify(visual)}`);
    assert(visual.headBackground==='rgb(255, 255, 255)'&&visual.modulesBackground===visual.pageBackground,`${viewport.name}: AI控制台没有跟随项目浅色主题 ${JSON.stringify(visual)}`);
    assert(visual.activeBackground==='rgb(0, 113, 227)',`${viewport.name}: 当前导入模块缺少明确主色状态 ${JSON.stringify(visual)}`);
    await page.screenshot({path:path.join(output,`${viewport.name}-workbench.png`),fullPage:false});

    for(const target of ['dash','eventlib','design-requests','channels','region']){
      await page.click(`#tabbar [data-view="${target}"]`);
      await page.waitForFunction(name=>document.getElementById(`view-${name}`)?.classList.contains('active'),target);
      await assertClosed(target);
      await open();
    }

    await page.click('#nav-entry-toggle');
    await assertClosed('data-entry-toggle');
    assert(await page.locator('#nav-entry-group').evaluate(node=>node.classList.contains('open')),`${viewport.name}: 数据录入菜单没有继续执行原操作`);
    await page.click('#nav-entry-menu [data-view="entry-lead"]');
    await page.waitForFunction(()=>document.getElementById('view-entry-lead')?.classList.contains('active'));
    await open();

    await page.click('#ai-import-config');
    assert(await page.locator('#event-ai-drawer').evaluate(node=>node.classList.contains('open')),`${viewport.name}: 控制台内AI配置没有打开`);
    assert(await page.locator('#ai-import-modal').evaluate(node=>node.classList.contains('show')),`${viewport.name}: 打开AI配置后控制台被意外关闭`);
    assert(await page.locator('[data-ai-config-scope="workbench"]').getAttribute('aria-selected')==='true',`${viewport.name}: AI控制台配置没有默认打开自身设置模块`);
    await page.click('#event-ai-config-close');
    assert(await page.locator('#ai-import-modal').evaluate(node=>node.classList.contains('show')),`${viewport.name}: 关闭AI配置后没有返回控制台`);

    if(viewport.width>680){
      await page.click('#brand-home');
      await page.waitForFunction(()=>document.getElementById('view-dash')?.classList.contains('active'));
      await assertClosed('brand-home');
      await open();
    }

    const activeBeforeBlockedNavigation=await page.locator('.view.active').getAttribute('id');
    await page.evaluate(()=>{window.DashboardAiImport.state.busy=true;});
    await page.click('#tabbar [data-view="eventlib"]');
    const blocked=await page.evaluate(()=>({
      show:document.getElementById('ai-import-modal').classList.contains('show'),
      active:document.querySelector('.view.active')?.id,
      toast:document.getElementById('toast')?.textContent||''
    }));
    assert(blocked.show&&blocked.active===activeBeforeBlockedNavigation&&blocked.toast.includes('正在识别资料'),`${viewport.name}: 处理中导航没有被明确保护 ${JSON.stringify({activeBeforeBlockedNavigation,blocked})}`);
    await page.evaluate(()=>{window.DashboardAiImport.state.busy=false;window.DashboardAiImport.close();});

    assert(!errors.length,`${viewport.name}: ${errors.join(' | ')}`);
    results.push({viewport:viewport.name,visual,blocked,errors});
    await page.close();
  }
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({version:readSourceVersion(pagePath),url,results},null,2));
  await browser.close();
  console.log(JSON.stringify({ok:true,report:path.join(output,'report.json'),viewports:results.map(item=>item.viewport)},null,2));
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
