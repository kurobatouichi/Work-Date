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
  await page.waitForSelector('#kpis .kpi');

  const leadType=`QA客户类型-${Date.now()}`;
  await page.evaluate(()=>showView('entry-lead'));
  await page.click('#view-entry-lead [data-entry-view-mode="editor"]');
  const originalLeadType=await page.locator('#l-type').inputValue();
  await page.evaluate(()=>{window.__QA_ORIGINAL_PERSIST=window.persist;window.persist=()=>new Promise((_,reject)=>{window.__QA_REJECT_CATALOG=()=>reject(new Error('QA模拟客户类型保存失败'));});});
  const leadPromise=page.evaluate(value=>addLeadType(value,document.getElementById('l-type-add')),leadType);
  await page.waitForFunction(()=>typeof window.__QA_REJECT_CATALOG==='function');
  assert(await page.locator('#l-type-add').isDisabled(),'客户类型保存期间新增按钮未锁定');
  await page.evaluate(()=>window.__QA_REJECT_CATALOG());
  assert.strictEqual(await leadPromise,false,'客户类型保存失败仍返回成功');
  const failedLead=await page.evaluate(value=>({catalog:(state.data.meta.lead_types||[]).includes(value),selected:document.getElementById('l-type')?.value,disabled:document.getElementById('l-type-add')?.disabled,toast:document.getElementById('toast')?.textContent||''}),leadType);
  assert(!failedLead.catalog&&failedLead.selected===originalLeadType&&!failedLead.disabled&&failedLead.toast.includes('QA模拟客户类型保存失败'),'客户类型失败后目录、原选择、按钮或错误原因恢复不完整');

  await page.evaluate(()=>{window.persist=window.__QA_ORIGINAL_PERSIST;delete window.__QA_REJECT_CATALOG;});
  assert.strictEqual(await page.evaluate(value=>addLeadType(value),leadType),true,'客户类型恢复保存后未成功');
  assert(await page.evaluate(value=>(state.data.meta.lead_types||[]).includes(value),leadType),'客户类型成功保存后未写入');

  await page.evaluate(()=>showView('entry-cust'));
  await page.click('#view-entry-cust [data-entry-view-mode="editor"]');
  await page.click('#view-entry-cust [data-entry-form-tab="products"]');
  await page.selectOption('#c-product-continent','美洲');
  await page.selectOption('#c-product-country','美国');
  const product=`QA产品-${Date.now()}`;
  await page.fill('#c-product-new',product);
  const beforeProduct=await page.evaluate(()=>({data:JSON.stringify(state.data),draft:JSON.stringify(state.customerProductDraft),market:JSON.stringify(state.customerProductMarketDraft),needsPersist:state._needsPersist}));
  await page.evaluate(()=>{window.persist=()=>new Promise((_,reject)=>{window.__QA_REJECT_CATALOG=()=>reject(new Error('QA模拟产品保存失败'));});});
  await page.click('#c-product-add');
  await page.waitForFunction(()=>typeof window.__QA_REJECT_CATALOG==='function');
  assert(await page.locator('#c-product-add').isDisabled(),'产品保存期间新增按钮未锁定');
  await page.evaluate(()=>window.__QA_REJECT_CATALOG());
  await page.waitForFunction(()=>document.getElementById('toast')?.textContent.includes('QA模拟产品保存失败'));
  const failedProduct=await page.evaluate(value=>({catalog:(state.data.meta.products||[]).includes(value),draft:(state.customerProductDraft||[]).includes(value),input:document.getElementById('c-product-new')?.value,map:state.data.meta.product_market_map?.[value],data:JSON.stringify(state.data),draftJson:JSON.stringify(state.customerProductDraft),market:JSON.stringify(state.customerProductMarketDraft),needsPersist:state._needsPersist,disabled:document.getElementById('c-product-add')?.disabled,toast:document.getElementById('toast')?.textContent||''}),product);
  assert(!failedProduct.catalog&&!failedProduct.draft&&!failedProduct.map&&failedProduct.input===product&&failedProduct.data===beforeProduct.data&&failedProduct.draftJson===beforeProduct.draft&&failedProduct.market===beforeProduct.market&&failedProduct.needsPersist===beforeProduct.needsPersist&&!failedProduct.disabled&&failedProduct.toast.includes('QA模拟产品保存失败'),'产品保存失败后数据、目录、草稿、市场、待保存状态、输入或按钮回滚不完整');

  await page.evaluate(()=>{window.persist=window.__QA_ORIGINAL_PERSIST;delete window.__QA_ORIGINAL_PERSIST;delete window.__QA_REJECT_CATALOG;});
  await page.click('#c-product-add');
  await page.waitForFunction(value=>(state.data.meta.products||[]).includes(value),product);
  const savedProduct=await page.evaluate(value=>({catalog:(state.data.meta.products||[]).includes(value),draft:(state.customerProductDraft||[]).includes(value),input:document.getElementById('c-product-new')?.value,map:state.data.meta.product_market_map?.[value]}),product);
  assert(savedProduct.catalog&&savedProduct.draft&&Array.isArray(savedProduct.map)&&savedProduct.map.includes('美洲|美国')&&savedProduct.input==='','产品重试成功后的目录、草稿或市场映射不完整');

  assert(!errors.length,`页面错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,leadType,failedProduct,savedProduct,errors},null,2));
  await browser.close();
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
