async function activateNavigation(page,view){const target=page.locator(`#tabbar [data-view="${view}"]`);if(view==='ai-console'&&!await target.isVisible()){await page.locator('#ui-shortcuts-open').click();await page.locator('#ui-mobile-ai').click();}else{const group=await page.evaluate(view=>window.DashboardNavigation.groups.find(group=>group.views.includes(view)).id,view);if(await page.locator('#ui-group-nav').isVisible())await page.locator(`#ui-group-nav [data-ui-group="${group}"]`).click();if(!await target.isVisible())await page.locator(`[data-ui-collapse="${group}"]`).click();await target.click();}await page.waitForFunction(view=>document.querySelector('.view.active')?.id==='view-'+view,view);await page.waitForFunction(()=>!document.getElementById('main-content').inert);}

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('./qa-browser');
const root=path.resolve(__dirname,'..');
const captures=[],layouts=[],errors=[],contrast=[];
let sequence=0;

async function stable(page){await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));}
async function capture(page,state){
  await page.mouse.move(page.viewportSize().width-8,70);
  await stable(page);
  const name=`acceptance-${String(++sequence).padStart(2,'0')}-${state}.png`;
  await page.screenshot({path:path.join(__dirname,name),fullPage:false});
  captures.push({step:sequence,state,file:name,width:page.viewportSize().width,url:page.url()});
}
async function checkLayout(page,state){
  const result=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
    active:document.querySelector('.view.active')?.id,
    overflow:[...document.querySelectorAll('.view.active *')].filter(n=>n.getClientRects().length&&n.getBoundingClientRect().right>innerWidth+1&&getComputedStyle(n).position!=='fixed').slice(0,12).map(n=>({tag:n.tagName,id:n.id,cls:n.className,right:n.getBoundingClientRect().right})),
    unnamedButtons:[...document.querySelectorAll('button')].filter(button=>button.getClientRects().length&&!button.getAttribute('aria-label')&&!button.textContent.trim()&&!button.getAttribute('title')).length,
    duplicateIds:[...document.querySelectorAll('[id]')].map(node=>node.id).filter((id,index,all)=>all.indexOf(id)!==index)}));
  layouts.push({state,...result});
  assert(result.scrollWidth<=result.width+1,`${state} has horizontal page overflow: ${JSON.stringify(result)}`);
  assert.equal(result.unnamedButtons,0,`${state}: visible button has no accessible name`);
  assert.equal(result.duplicateIds.length,0,`${state}: duplicate IDs`);
}

async function checkDarkText(page,stateName){
  const checks=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const rgba=value=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=value;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].map((value,index)=>index===3?value/255:value);};
    const blend=(front,back)=>front.slice(0,3).map((value,index)=>value*front[3]+back[index]*(1-front[3]));
    const luminance=color=>color.map(value=>{value/=255;return value<=.04045?value/12.92:Math.pow((value+.055)/1.055,2.4);}).reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index],0);
    const selector='.view.active :is(.apple-ai-item b,.apple-ai-item>span,.apple-ai-metric,.ad-monitor-heading h2,.ad-monitor-empty h3,.exposure-ops-hero h2,.exposure-ops-kpi>b,.exposure-ai-heading>b,.exposure-ai-card h3,.exposure-ops-panel-head>div>span,.channel-panel-head .title,.channel-basic-settings input,.channel-context-bar .current,.channel-guard b,.table-summary-dock .summary-cell b,.event-status)';
    return [...document.querySelectorAll(selector)].filter(node=>node.getClientRects().length).map(node=>{
      const chain=[];for(let current=node;current;current=current.parentElement)chain.unshift(current);
      const background=chain.reduce((color,current)=>blend(rgba(getComputedStyle(current).backgroundColor),color),[255,255,255]);
      const foreground=blend(rgba(getComputedStyle(node).color),background),a=luminance(foreground),b=luminance(background);
      return {text:node.textContent.trim().slice(0,30)||node.value||node.className,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
    });
  });
  contrast.push({state:stateName,checks});
  checks.forEach(check=>assert(check.ratio>=4.5,`${stateName}: ${check.text} contrast ${check.ratio.toFixed(2)} < 4.5`));
}

(async()=>{
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{localStorage.clear();sessionStorage.clear();localStorage.setItem('dashboard-theme','light');window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
    await page.goto(pathToFileURL(path.join(root,'index.html')).href);
    await page.waitForSelector('#kpis .kpi');
    await activateNavigation(page,'entry-lead');
    await page.locator('#view-entry-lead [data-entry-view-mode="list"]').click();
    assert(await page.locator('#lead-list-empty-state').isVisible(),'Empty table explains its state');
    assert.equal(await page.locator('#lead-list tbody tr').count(),0,'Empty hint is not a fake data row');
    await capture(page,'empty-leads-desktop');
    await page.setViewportSize({width:390,height:844});await capture(page,'empty-leads-mobile');
    await page.setViewportSize({width:1440,height:1000});
    await page.evaluate(()=>{
      const activity=state.data.activities.find(row=>row.year===2026&&row.tier2_id)||state.data.activities[0];
      const places=[['广东','深圳',22.54,114.06],['浙江','杭州',30.25,120.15],['江苏','苏州',31.30,120.58]];
      state.data.customers=Array.from({length:6},(_,index)=>{const place=places[index%3];return{id:`QA-C-${index+1}`,seq:String(index+1),name:`验收测试客户${index+1}有限公司`,short:`测试客户${index+1}`,sign_date:'2026-02-01',sign_year:2026,tier2_id:activity.tier2_id,activity_codes:[activity.code],channel_tags:[],product:['清关'],owner:'测试负责人',location_country:'中国',location_province:place[0],location_city:place[1],geo_lat:place[2],geo_lng:place[3]};});
      state.data.leads=Array.from({length:24},(_,index)=>{const place=places[index%3];return{id:`QA-L-${index+1}`,date:`2026-10-${String(index%7+1).padStart(2,'0')}`,year:2026,company:`验收测试线索${index+1}供应链有限公司`,contact:'测试联系人',phone:'13000000000',type:'货代',level:index%3?'B':'A',status:'new',owner:'测试负责人',is_opportunity:index%4===0,activity_code:activity.code,tier2_id:activity.tier2_id,customer_profile:'跨境品牌商',demand_countries:['美国'],demand_products:['清关'],location_country:'中国',location_province:place[0],location_city:place[1],geo_lat:place[2],geo_lng:place[3]};});
      state.data.revenues=state.data.customers.flatMap((customer,index)=>[{customer:customer.id,month:'2026-01',amount:1500+index*100},{customer:customer.id,month:'2026-02',amount:index?1000:0}]);
      state.data.event_library=[{id:'QA-EVENT',name:'验收测试展会',start_date:'2026-10-12',end_date:'2026-10-14',country:'中国',province:'浙江',city:'杭州',owner:'测试负责人',participation:'参展学习',channel_codes:[activity.code],tasks:[],schedule:[],history:[],scores:{}}];
      clearAggCache();renderAll();
    });
    assert.equal(await page.locator('#lead-list-empty-state').count(),0,'Hint disappears when real rows exist');
    const views=await page.locator('#tabbar button[data-view]').evaluateAll(buttons=>buttons.map(button=>button.dataset.view));
    assert.equal(views.length,13);assert(views.includes('ai-console'),'新版AI工作区必须纳入全站导航验收');
    for(const width of [1440,1280,768,390]){
      await page.setViewportSize({width,height:width===390?844:1000});
      for(const view of views){
        const nav=page.locator(`#tabbar button[data-view="${view}"]`);
        await activateNavigation(page,view);
        await page.waitForSelector(`#view-${view}.active`);
        if(view==='region')await page.waitForFunction(()=>DashboardResources.status('region').status==='ready');
        await stable(page);
        assert.equal(await nav.getAttribute('aria-current'),'page',`${view} navigation context`);
        assert.equal(new URL(page.url()).hash,`#view=${view}`);
        await checkLayout(page,`${view}-${width}`);
        if(width===1440||width===390)await capture(page,`${view}-${width}`);
      }
    }
    await page.goBack();await page.waitForSelector(`#view-${views.at(-2)}.active`);
    await page.goForward();await page.waitForSelector(`#view-${views.at(-1)}.active`);

    for(const width of [1440,390]){
      await page.setViewportSize({width,height:width===390?844:1000});
      await activateNavigation(page,'entry-act');
      await page.evaluate(()=>DashboardAdMonitor.open()); // Compatibility route probe: the normal monitor entry is separately reported as hidden.

      await page.waitForSelector('#view-ad-monitor',{state:'visible'});
      assert.equal(await page.locator('#view-entry-act').getAttribute('data-entry-workspace-mode'),'monitor');
      await checkLayout(page,`ad-monitor-${width}`);await capture(page,`ad-monitor-${width}`);
      await activateNavigation(page,'entry-lead');
      await page.locator('#view-entry-lead [data-entry-view-mode="list"]').click();
      await checkLayout(page,`lead-list-${width}`);await capture(page,`lead-list-${width}`);
      await activateNavigation(page,'entry-exp');
      await page.locator('#view-entry-exp [data-entry-view-mode="analysis"]').click();
      await checkLayout(page,`exposure-analysis-${width}`);await capture(page,`exposure-analysis-${width}`);
    }
    await page.setViewportSize({width:1440,height:1000});
    await activateNavigation(page,'dash');
    await page.selectOption('#f-range-mode','custom');
    assert(await page.locator('#f-range-start').isVisible(),'Choosing custom should expose editable dates');
    await page.fill('#f-range-start','2025-07');await page.fill('#f-range-end','2025-12');
    const range=await page.evaluate(()=>resolvedRangeState(state.filters));
    assert.deepEqual(range,{start:'2025-07',end:'2025-12'});
    await capture(page,'custom-range-desktop');
    await page.keyboard.press('Control+k');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'apple-global-search');
    await page.keyboard.press('Escape');
    for(const width of [1440,390]){
      await page.setViewportSize({width,height:width===390?844:1000});
      if(await page.evaluate(()=>document.documentElement.dataset.theme!=='dark'))await page.locator('#theme-toggle').click();
      for(const view of views){
        await activateNavigation(page,view);
        await checkDarkText(page,`dark-${view}-${width}`);
        await checkLayout(page,`dark-${view}-${width}`);await capture(page,`dark-${view}-${width}`);
      }
      await activateNavigation(page,'dash');
      await stable(page);
      await page.locator('.apple-ai-card').scrollIntoViewIfNeeded();
      const aiTitle=await page.locator('.apple-ai-title').boundingBox();
      assert(aiTitle&&aiTitle.y>=55&&aiTitle.y<page.viewportSize().height-80,'AI screenshot must show the card title');
      await capture(page,`dark-ai-insights-${width}`);
    }
    const form=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
    form.on('pageerror',error=>errors.push(error.message));
    await form.addInitScript(()=>{window.DESIGN_REQUEST_FORCE_DEMO=true;});
    await form.goto(pathToFileURL(path.join(root,'public-design-request.html')).href);
    const categories=await form.locator('[name="category"]').evaluateAll(inputs=>inputs.map(input=>input.value));
    for(const width of [1440,390]){
      await form.setViewportSize({width,height:width===390?844:1000});
      await form.evaluate(()=>scrollTo(0,0));
      await capture(form,`public-intro-${width}`);
      for(let index=0;index<categories.length;index++){
        const input=form.locator(`[name="category"][value="${categories[index]}"]`);
        await form.locator('label').filter({has:input}).click();
        assert(await input.isChecked(),'Clicking visible category label selects the underlying radio');
        await form.locator('.public-form-card').scrollIntoViewIfNeeded();
        await checkLayout(form,`public-form-${index+1}-${width}`);await capture(form,`public-form-${index+1}-${width}`);
      }
    }
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(__dirname,'acceptance-layout.json'),JSON.stringify({version:await page.locator('.apple-version-badge').textContent(),views,layouts,captures,contrast,errors,productionWrites:false,mapTiles:'isolated placeholder only; production tiles not verified'},null,2));
    console.log(JSON.stringify({ok:true,mainViews:views.length,layoutChecks:layouts.length,screenshots:captures.length,errors}));
  }finally{await browser.close();}
})().catch(error=>{fs.writeFileSync(path.join(__dirname,'acceptance-layout-failed.json'),JSON.stringify({error:error.message,layouts,captures,errors},null,2));console.error(error.stack||error);process.exitCode=1;});
