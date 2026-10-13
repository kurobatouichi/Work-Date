const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url'),{chromium}=require('./qa-browser');
const out=path.join(__dirname,'studio-workspace');fs.mkdirSync(out,{recursive:true});
const report={ok:false,layouts:[],screenshots:[],checks:[],errors:[]};
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function screenshot(page,name){await settle(page);const file=name+'.png';await page.screenshot({path:path.join(out,file)});report.screenshots.push({name,file});}
async function go(page,view){await page.evaluate(value=>showView(value),view);await settle(page);}
(async()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
  page.on('pageerror',error=>report.errors.push(error.message));
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;if(!sessionStorage.getItem('studio-qa-init')){localStorage.clear();sessionStorage.setItem('studio-qa-init','1');}localStorage.setItem('dashboard-theme','light');});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);
  await page.waitForSelector('#kpis .kpi');
  await page.evaluate(()=>{
   const activity=state.data.activities.find(row=>row.year===2026&&row.tier2_id)||state.data.activities[0];
   state.data.leads=Array.from({length:18},(_,i)=>({id:'STUDIO-L-'+i,date:'2026-10-09',company:`设计验收线索${i+1}有限公司`,contact:'测试联系人',phone:'13000000000',status:i%3?'new':'valid',level:i%2?'B':'A',activity_code:activity.code,tier2_id:activity.tier2_id,demand_countries:['美国'],demand_tags:['清关T01'],owner:'验收跟进人',note:'验收备注',year:2026}));
   state.data.customers=Array.from({length:8},(_,i)=>({id:'STUDIO-C-'+i,name:`设计验收客户${i+1}有限公司`,short:`测试客户${i+1}`,contact:'测试经理',contact_info:'test@example.invalid',sign_date:'2026-10-08',sign_year:2026,location_country:'中国',tier2_id:activity.tier2_id,activity_codes:[activity.code],product:['清关T01','FBA送仓'],product_continent:'美洲',product_country:'美国',owner:'验收跟进人',channel_tags:[]}));
   clearAggCache();renderAll();
  });
  await go(page,'entry-lead');await page.click('#view-entry-lead [data-entry-view-mode="list"]');
  await page.waitForSelector('#studio-lead-cards .studio-record');
  const visible=await page.locator('#studio-lead-cards .studio-record').count();assert(visible>0&&visible<18,'卡片未分页');
  const first=await page.locator('#studio-lead-cards .studio-record').first().getAttribute('data-studio-record');
  await page.locator('#studio-lead-cards .studio-record').first().locator('[data-bulk-row]').check();await settle(page);
  assert(await page.evaluate(id=>bulkSelection.lead.has(id),first),'卡片批量选择未复用原选择集合');
  assert((await page.locator('[data-bulk-toolbar="lead"]').innerText()).includes('已选 1'),'批量操作未同步');
  const downloadPromise=page.waitForEvent('download');await page.click('[data-bulk-export="lead"]');const download=await downloadPromise;
  await download.saveAs(path.join(out,'selected-lead.csv'));assert((fs.readFileSync(path.join(out,'selected-lead.csv'),'utf8')).includes('设计验收线索'),'导出没有选择的记录');
  await page.locator('#studio-lead-cards .studio-record').first().locator('[data-lead-star]').click();await page.waitForFunction(id=>state.data.leads.find(row=>row.id===id).starred,first);
  await page.waitForFunction(()=>!DashboardDataRuntime.status.pending);await settle(page);
  await page.click('#studio-lead-cards [data-studio-page="1"]');await settle(page);
  assert.notEqual(await page.locator('#studio-lead-cards .studio-record').first().getAttribute('data-studio-record'),first,'下一页未切换记录');
  await page.click('#studio-lead-cards [data-studio-page="-1"]');await settle(page);
  await page.locator('#studio-lead-cards .studio-record').first().locator('[data-studio-detail]').click();
  await page.waitForSelector('#studio-detail-mask.show');assert((await page.locator('.studio-detail-body').innerText()).includes('验收备注'),'详情没有完整字段');
  assert.equal(await page.locator('#studio-detail-close').evaluate(node=>node===document.activeElement),true,'详情初始焦点错误');
  await screenshot(page,'lead-detail-desktop');await page.keyboard.press('Escape');await page.waitForSelector('#studio-detail-mask.show',{state:'hidden'});
  await page.waitForFunction(()=>!document.getElementById('main-content').inert);await settle(page);
  await page.fill('#lf-q','设计验收线索18有限公司');await settle(page);await page.waitForFunction(()=>document.querySelectorAll('#studio-lead-cards .studio-record').length===1);
  assert((await page.locator('#studio-lead-cards').innerText()).includes('设计验收线索18'),'卡片未跟随筛选');
  await page.fill('#lf-q','');await settle(page);
  await page.click('[data-studio-kind="lead"][data-studio-mode="table"]');await page.waitForSelector('#lead-list thead th:visible');
  const nativeRows=await page.locator('#lead-list tbody tr[data-lead-row]').count();assert.equal(nativeRows,18,'原表格丢失字段或记录');
  assert.equal(await page.locator('#lead-list th[data-col-header]').count()>=18,true,'列拖拽能力丢失');
  await page.click('[data-studio-kind="lead"][data-studio-mode="cards"]');await settle(page);
  await page.locator('#studio-lead-cards .studio-record').first().locator('[data-studio-detail]').click();await page.click('[data-studio-edit]');
  await page.waitForFunction(()=>!!state.editingLead);assert.equal(await page.locator('#l-company').inputValue(),await page.evaluate(id=>state.data.leads.find(row=>row.id===id).company,first),'详情编辑没有回到原表单');
  await page.waitForFunction(()=>!document.getElementById('main-content').inert);
  await page.click('#view-entry-lead [data-entry-form-tab="profile"]');
  await page.fill('#l-company','设计验收已修改公司');await page.click('#l-save');await page.waitForFunction(()=>!state.editingLead);
  await page.click('#view-entry-lead [data-entry-view-mode="list"]');await settle(page);
  assert((await page.locator('#studio-lead-cards').innerText()).includes('设计验收已修改公司'),'保存后卡片未更新');
  await go(page,'entry-cust');await page.click('#view-entry-cust [data-entry-view-mode="list"]');await page.waitForSelector('#studio-customer-cards .studio-record');
  await page.locator('#studio-customer-cards .studio-record').first().locator('[data-studio-detail]').click();await page.waitForSelector('#studio-detail-mask.show');
  assert((await page.locator('.studio-detail-body').innerText()).includes('FBA送仓'),'客户产品详情丢失');await page.keyboard.press('Escape');
  report.checks.push('filtered-card-parity','pagination','bulk-selection','selected-export','star-persistence','detail-focus','edit-save','native-table-fields','customer-products');
  const views=await page.locator('#tabbar [data-view]').evaluateAll(nodes=>nodes.map(node=>node.dataset.view));assert.equal(views.length,12);
  for(const theme of ['light','dark']){
    await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
    for(const width of [1440,1180,900,680,390]){
      await page.setViewportSize({width,height:width===390?844:1000});
      for(const view of views){
        await go(page,view);await settle(page);
        const layout=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,active:document.querySelector('.view.active')?.id,duplicates:(()=>{const ids=[...document.querySelectorAll('[id]')].map(node=>node.id);return ids.length-new Set(ids).size;})()}));
        assert(layout.scroll<=width+1,`${view}/${theme}/${width} 横向溢出 ${layout.scroll}`);assert.equal(layout.duplicates,0,'重复ID');
        report.layouts.push({view,theme,...layout});
        if(width===1440||width===390)await screenshot(page,`${view}-${theme}-${width}`);
      }
    }
  }
  await page.setViewportSize({width:1440,height:1000});await page.evaluate(()=>document.documentElement.dataset.theme='light');
  await go(page,'entry-act');await page.evaluate(()=>showView('ad-monitor'));await settle(page);await screenshot(page,'ad-monitor-light-1440');
  await page.evaluate(()=>document.getElementById('ai-workbench-open').click());await page.waitForSelector('#ai-import-modal[aria-hidden="false"]');await screenshot(page,'ai-light-1440');
  await page.keyboard.press('Escape');await page.evaluate(()=>document.getElementById('ai-import-modal').classList.remove('show'));
  await page.evaluate(()=>document.getElementById('btn-backups').click());await page.waitForSelector('#backup-modal.show');await screenshot(page,'settings-light-1440');await page.keyboard.press('Escape');
  assert.deepEqual(report.errors,[],'页面脚本异常');report.ok=true;
 }finally{await browser.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));}
 console.log(JSON.stringify({ok:report.ok,layouts:report.layouts.length,screenshots:report.screenshots.length,checks:report.checks,errors:report.errors}));
})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
