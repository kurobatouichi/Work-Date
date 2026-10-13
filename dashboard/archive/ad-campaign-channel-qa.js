#!/usr/bin/env node
const assert=require('assert');
const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const pagePath=path.resolve(__dirname,'..','index.html');
const snapshot=page=>page.evaluate(()=>({
  tier1Count:state.data.channels.tier1.length,
  tier2Count:state.data.channels.tier2.length,
  tier3Count:state.data.activities.filter(item=>!item.tier3_parent_code).length,
  tier1:document.querySelector('#ad-campaign-tier1')?.value||'',
  tier2:document.querySelector('#ad-campaign-tier2')?.value||'',
  tier3:document.querySelector('#ad-campaign-tier3')?.value||'',
  activity:document.querySelector('#ad-campaign-activity')?.value||'',
}));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

async function cancel(page,level){
  const before=await snapshot(page),button=page.locator(`#ad-campaign-add-${level}`);
  page.once('dialog',dialog=>dialog.dismiss());
  await button.click();
  const after=await snapshot(page);
  assert(same(after,before),`${level}取消后数据或选中值发生变化`);
  assert(await button.getAttribute('aria-busy')===null&&!await button.isDisabled(),`${level}取消后按钮状态未恢复`);
  return after;
}

async function fail(page,level,name,reason){
  const before=await snapshot(page),button=page.locator(`#ad-campaign-add-${level}`);
  await page.evaluate(({reason})=>{
    window.__QA_CHANNEL_ORIGINAL_PERSIST=window.persist;
    window.persist=()=>new Promise((_,reject)=>{window.__QA_CHANNEL_REJECT=()=>reject(new Error(reason));});
  },{reason});
  page.once('dialog',dialog=>dialog.accept(name));
  await button.click();
  await page.waitForFunction(level=>{
    const target=document.querySelector(`#ad-campaign-add-${level}`);
    return target?.disabled&&target.getAttribute('aria-busy')==='true'&&target.textContent.includes('正在保存');
  },level);
  await page.evaluate(()=>window.__QA_CHANNEL_REJECT());
  await page.waitForFunction(reason=>document.querySelector('#toast')?.textContent.includes(reason),reason);
  const after=await snapshot(page),toast=await page.locator('#toast').textContent();
  assert(same(after,before),`${level}保存失败后未回滚数据或选中值`);
  assert(toast.includes('新增失败')&&toast.includes(reason),`${level}保存失败未显示具体原因：${toast}`);
  assert(await button.getAttribute('aria-busy')===null&&!await button.isDisabled(),`${level}保存失败后按钮未恢复`);
  await page.evaluate(()=>{window.persist=window.__QA_CHANNEL_ORIGINAL_PERSIST;delete window.__QA_CHANNEL_ORIGINAL_PERSIST;delete window.__QA_CHANNEL_REJECT;});
  return {state:after,toast};
}

async function success(page,level,name){
  const button=page.locator(`#ad-campaign-add-${level}`),select=`#ad-campaign-${level}`;
  page.once('dialog',dialog=>dialog.accept(name));
  await button.click();
  await page.waitForFunction(({select,name})=>document.querySelector(select)?.selectedOptions?.[0]?.textContent.trim()===name,{select,name});
  assert(await button.getAttribute('aria-busy')===null&&!await button.isDisabled(),`${level}保存成功后按钮未恢复`);
  return page.inputValue(select);
}

(async()=>{
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1117,height:837}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{localStorage.clear();sessionStorage.clear();window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  await page.goto(pathToFileURL(pagePath).href,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#kpis .kpi');
  await page.click('#nav-entry-toggle');
  await page.evaluate(()=>document.querySelector('#nav-entry-menu [data-view="entry-act"]')?.click());
  await page.click('#ad-monitor-open');
  await page.click('#ad-campaign-open');
  await page.waitForSelector('#ad-campaign-modal.show');

  const cancelled={tier1:await cancel(page,'tier1')};
  const failed={tier1:await fail(page,'tier1','QA失败一级','QA模拟投放渠道一级保存失败')};
  const tier1=await success(page,'tier1','QA投放一级');
  cancelled.tier2=await cancel(page,'tier2');
  failed.tier2=await fail(page,'tier2','QA失败二级','QA模拟投放渠道二级保存失败');
  const tier2=await success(page,'tier2','QA投放二级');
  cancelled.tier3=await cancel(page,'tier3');
  failed.tier3=await fail(page,'tier3','QA失败三级','QA模拟投放渠道三级保存失败');
  const tier3=await success(page,'tier3','QA投放三级');
  const result=await page.evaluate(({tier1,tier2,tier3})=>({
    tier1:state.data.channels.tier1.find(item=>item.id===tier1),
    tier2:state.data.channels.tier2.find(item=>item.id===tier2),
    tier3:state.data.activities.find(item=>item.code===tier3),
    selected:{tier1:document.querySelector('#ad-campaign-tier1').value,tier2:document.querySelector('#ad-campaign-tier2').value,tier3:document.querySelector('#ad-campaign-tier3').value,activity:document.querySelector('#ad-campaign-activity').value},
  }),{tier1,tier2,tier3});
  assert(result.tier1?.name==='QA投放一级','一级渠道新增成功后数据未保存');
  assert(result.tier2?.name==='QA投放二级'&&result.tier2.tier1_id===tier1,'二级渠道父级不正确');
  assert(result.tier3?.name==='QA投放三级'&&result.tier3.tier2_id===tier2,'三级渠道父级不正确');
  assert(same(result.selected,{tier1,tier2,tier3,activity:tier3}),'成功新增后未自动选中完整级联');
  assert(!errors.length,`页面错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,result,cancelled,failed,errors},null,2));
  await browser.close();
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
