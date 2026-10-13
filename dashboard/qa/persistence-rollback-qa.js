#!/usr/bin/env node
const assert=require('assert');
const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const pagePath=path.resolve(__dirname,'..','index.html');

(async()=>{
  const browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1117,height:837}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error'&&!message.text().includes('QA模拟'))errors.push(message.text());});
  await page.addInitScript(()=>{localStorage.clear();sessionStorage.clear();window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  await page.goto(pathToFileURL(pagePath).href,{waitUntil:'domcontentloaded'});
  await page.evaluate(()=>showView('design-requests'));
  await page.waitForFunction(()=>window.DashboardDesignRequests&&document.querySelector('.dr-request-card'));

  const designId=await page.evaluate(()=>state.data.design_requests[0].id);
  await page.evaluate(id=>window.DashboardDesignRequests.open(id),designId);
  const originalDesigner=await page.locator('#dr-edit-designer').inputValue(),nextDesigner=`QA设计师-${Date.now()}`;
  await page.locator('#dr-edit-designer').fill(nextDesigner);
  await page.evaluate(()=>{
    window.__QA_ORIGINAL_PERSIST=window.persist;
    window.persist=()=>new Promise((_,reject)=>{window.__QA_REJECT_DESIGN_PERSIST=()=>reject(new Error('QA模拟设计保存失败'));});
  });
  await page.click('#dr-save-edit');
  await page.waitForFunction(()=>typeof window.__QA_REJECT_DESIGN_PERSIST==='function');
  assert(await page.locator('#dr-save-edit').isDisabled(),'设计需求保存期间按钮未锁定');
  assert(await page.locator('.dr-modal').isVisible(),'设计需求在保存完成前关闭了详情');
  assert(await page.locator('#dr-edit-designer').inputValue()===nextDesigner,'设计需求保存期间没有保留待保存内容');
  await page.evaluate(()=>window.__QA_REJECT_DESIGN_PERSIST());
  await page.waitForFunction(()=>document.getElementById('toast')?.textContent.includes('QA模拟设计保存失败'));
  const design=await page.evaluate(id=>{const row=state.data.design_requests.find(item=>String(item.id)===String(id));return{designer:row?.designer,modal:!!document.querySelector('.dr-modal'),value:document.getElementById('dr-edit-designer')?.value,toast:document.getElementById('toast')?.textContent||''};},designId);
  assert(design.designer===originalDesigner&&design.value===originalDesigner&&design.modal,'设计需求保存失败没有回滚原记录或保留详情');
  await page.evaluate(()=>{window.persist=window.__QA_ORIGINAL_PERSIST;delete window.__QA_ORIGINAL_PERSIST;delete window.__QA_REJECT_DESIGN_PERSIST;});
  await page.click('button[data-dr-close-modal]');
  await page.waitForSelector('[data-dr-close-modal]',{state:'detached'});

  await page.evaluate(()=>showView('region'));
  await page.waitForFunction(()=>window.DashboardResources?.status('region').status==='ready'&&window.regionDashboardTest);
  await page.evaluate(()=>{
    state.data.customers=[{id:'QA-GEO-ROLLBACK',name:'QA定位回滚客户',sign_date:'2026-08-01',location_country:'中国',location_province:'广东',location_city:'深圳',location_district:'福田区',location_address:'深南国际大厦A座',activity_codes:[],product:[],channel_tags:[]}];
    state.data.event_library=[];state.data.leads=[];state.data.revenues=[];state.geoUi.rangeMode='all';state.geoUi.view='customers';
    window.__QA_ORIGINAL_FETCH=window.fetch;window.__QA_ORIGINAL_PERSIST=window.persist;
    window.fetch=async (input,options)=>String(input).includes('/api/geocode')?new Response(JSON.stringify([{lon:'114.063',lat:'22.529',display_name:'深南国际大厦A座',addresstype:'building',class:'building',type:'yes',address:{building:'深南国际大厦A座'}}]),{status:200,headers:{'Content-Type':'application/json'}}):window.__QA_ORIGINAL_FETCH(input,options);
    window.persist=()=>new Promise((_,reject)=>{window.__QA_REJECT_GEO_PERSIST=()=>reject(new Error('QA模拟定位保存失败'));});
    renderAll();
  });
  await page.click('[data-geo-map-mode="map"]');
  await page.waitForFunction(()=>window.regionDashboardTest.getGlobe().locateState?.running===true&&typeof window.__QA_REJECT_GEO_PERSIST==='function');
  const pendingRegion=await page.evaluate(()=>({task:window.regionDashboardTest.getGlobe().locateState,status:document.getElementById('geo-location-status')?.textContent||'',toast:document.getElementById('toast')?.textContent||''}));
  assert(pendingRegion.task.done===1&&pendingRegion.status.includes('正在通过 API 解析地址')&&!pendingRegion.toast.includes('定位完成'),'定位保存未完成时提前显示了完成状态');
  await page.evaluate(()=>window.__QA_REJECT_GEO_PERSIST());
  await page.waitForFunction(()=>document.getElementById('toast')?.textContent.includes('QA模拟定位保存失败'),{timeout:10000});
  const region=await page.evaluate(()=>{const row=state.data.customers.find(item=>item.id==='QA-GEO-ROLLBACK'),task=window.regionDashboardTest.getGlobe().locateState;return{lng:row?.geo_lng,lat:row?.geo_lat,error:row?.geo_lookup_error,running:task?.running,toast:document.getElementById('toast')?.textContent||''};});
  assert(region.lng==null&&region.lat==null&&!region.error&&region.running===false,'定位结果保存失败后未回滚本批数据或任务未结束');
  assert(region.toast.includes('未保存的本批结果已撤销'),'定位保存失败没有给出明确回滚说明');
  await page.evaluate(()=>{window.fetch=window.__QA_ORIGINAL_FETCH;window.persist=window.__QA_ORIGINAL_PERSIST;delete window.__QA_ORIGINAL_FETCH;delete window.__QA_ORIGINAL_PERSIST;delete window.__QA_REJECT_GEO_PERSIST;});

  assert(!errors.length,`页面错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,design,pendingRegion,region,errors},null,2));
  await browser.close();
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
