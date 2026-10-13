const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('./qa-browser');
const fixture={meta:{qa_legacy:'legacy retained'},channels:{tier1:[],tier2:[],tier4:[]},activities:[],leads:[{id:'LEGACY-LEAD',company:'迁移测试',date:'2026-10-01',status:'valid'}],customers:[],revenues:[]};
(async()=>{const browser=await chromium.launch();try{
 for(const scenario of ['legacy','future','broken']){
 const context=await browser.newContext();const page=await context.newPage();await page.addInitScript(({scenario,fixture})=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.clear();const data=structuredClone(fixture);if(scenario==='future')data.meta.schema_version=999;localStorage.setItem('marketing-dashboard-v1',scenario==='broken'?'{broken':JSON.stringify(data));localStorage.setItem('marketing-dashboard-backups-v1',JSON.stringify([{id:'B-old',created_at:'2026-10-01',starred:true,data:fixture}]));},{scenario,fixture});
 await page.goto('file://'+path.resolve(__dirname,'../index.html'));
 if(scenario==='legacy'){
  await page.waitForSelector('#data-recovery-gate',{state:'hidden'});assert.equal(await page.evaluate(()=>state.data.leads[0].id),'LEGACY-LEAD');assert.equal(await page.evaluate(()=>state.data.meta.schema_version),1);assert(await page.evaluate(()=>DashboardDataRuntime.backups().some(b=>b.id==='B-old')));assert.equal(await page.evaluate(()=>localStorage.getItem('marketing-dashboard-v1')),null);
 }else{
  await page.waitForSelector('#data-recovery-gate button');assert((await page.locator('#data-recovery-gate').textContent()).includes(scenario==='future'?'更新版本':'数据未能安全载入'));assert(await page.evaluate(()=>!!localStorage.getItem('marketing-dashboard-v1')));assert(await page.evaluate(async()=>{try{await persist('不得覆盖');return false;}catch(_){return true;}}));
 }
 await context.close();
 }
 console.log('PASS: legacy state/checkpoint migration, future version and corrupt legacy write protection');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
