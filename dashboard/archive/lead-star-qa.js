const fs=require('fs');
const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const {VERSION_SELECTOR,assertVersionMatchesSource}=require('./qa-contract');

const root=path.resolve(__dirname,'..');
const pagePath=path.join(root,'index.html');
const url=process.env.DASHBOARD_URL||pathToFileURL(pagePath).href;
const output=path.join(__dirname,'lead-star');
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

async function prepare(page){
  await page.goto(`${url}#view=entry-lead`,{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForFunction(()=>document.querySelector('#view-entry-lead')?.dataset.entryWorkspaceReady==='true',{timeout:60000});
  await page.evaluate(()=>{
    showView('entry-lead');
    const activity=(state.data.activities||[]).find(item=>item.code&&item.tier2_id)||(state.data.activities||[])[0];
    if(!activity)throw new Error('没有可用于星标回归的市场渠道');
    state.data.leads=(state.data.leads||[]).filter(item=>!String(item.id||'').startsWith('QA-LEAD-STAR-'));
    const base={date:'2026-08-10',year:2026,activity_code:activity.code,tier2_id:activity.tier2_id||null,type:'货代同行',level:'B',status:'new',demand_tags:[],demand_countries:[],demand_continents:[],location_country:'中国'};
    state.data.leads.push({...base,id:'QA-LEAD-STAR-1',company:'QA星标客户甲',starred:false},{...base,id:'QA-LEAD-STAR-2',company:'QA星标客户乙',starred:false});
    state.listUi.lead={...defaultListUi().lead,q:'QA星标',rows:'all'};
    window.setEntryWorkspaceMode?.('entry-lead','list');
    renderLeadList();
  });
  await page.waitForSelector('[data-lead-star="QA-LEAD-STAR-1"]',{state:'visible'});
}

(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  const report={ok:false,checks:{},screenshots:{}};
  const page=await browser.newPage({viewport:{width:1117,height:837}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.clear();sessionStorage.clear();});
  await prepare(page);

  const initial=await page.evaluate(versionSelector=>({
    version:document.querySelector(versionSelector)?.textContent.trim(),
    header:document.querySelector('.lead-star-th')?.textContent.trim(),
    buttons:[...document.querySelectorAll('[data-lead-star]')].map(button=>({id:button.dataset.leadStar,pressed:button.getAttribute('aria-pressed'),label:button.getAttribute('aria-label'),width:button.getBoundingClientRect().width,height:button.getBoundingClientRect().height})),
    filterOptions:[...document.querySelectorAll('#lf-starred option')].map(option=>option.textContent.trim()),
    sortOptions:[...document.querySelectorAll('#lf-sort option')].map(option=>option.textContent.trim()),
    pageOverflow:document.documentElement.scrollWidth-innerWidth
  }),VERSION_SELECTOR);
  assertVersionMatchesSource(initial.version,pagePath);
  assert(initial.header==='星标'&&initial.buttons.length===2&&initial.buttons.every(button=>button.pressed==='false'&&button.width>=40&&button.height>=40),'星标列、状态或点击尺寸错误');
  assert(initial.buttons.every(button=>button.label.includes('设为星标：QA星标客户')),'星标按钮缺少明确的无障碍名称');
  assert(initial.filterOptions.join('|')==='全部线索|仅看星标|未星标'&&initial.sortOptions.includes('星标优先'),'星标筛选或排序入口缺失');
  assert(initial.pageOverflow<=1,'桌面端出现页面级横向溢出');
  report.checks.initial=initial;

  await page.click('[data-lead-star="QA-LEAD-STAR-1"]');
  const starred=await page.evaluate(()=>({
    data:state.data.leads.find(item=>item.id==='QA-LEAD-STAR-1')?.starred,
    timestamp:state.data.leads.find(item=>item.id==='QA-LEAD-STAR-1')?.starred_at,
    pressed:document.querySelector('[data-lead-star="QA-LEAD-STAR-1"]')?.getAttribute('aria-pressed'),
    rowClass:document.querySelector('[data-lead-row="QA-LEAD-STAR-1"]')?.classList.contains('lead-row-starred'),
    count:document.getElementById('lead-count')?.textContent.trim()
  }));
  assert(starred.data===true&&starred.timestamp&&starred.pressed==='true'&&starred.rowClass&&starred.count.includes('星标 1/1'),'星标没有保存或列表状态未同步');
  report.checks.starred=starred;

  await page.click('#view-entry-lead .entry-list-more-toggle');
  await page.selectOption('#lf-starred','starred');
  const filtered=await page.evaluate(()=>({rows:[...document.querySelectorAll('#lead-list tbody [data-lead-row]')].map(row=>row.dataset.leadRow),value:state.listUi.lead.starred}));
  assert(filtered.value==='starred'&&filtered.rows.join('|')==='QA-LEAD-STAR-1','仅看星标没有正确过滤');
  await page.click('[data-lead-star="QA-LEAD-STAR-1"]');
  const removed=await page.evaluate(()=>({rows:document.querySelectorAll('#lead-list tbody [data-lead-row]').length,starred:state.data.leads.find(item=>item.id==='QA-LEAD-STAR-1')?.starred}));
  assert(removed.rows===0&&removed.starred===false,'在星标筛选中取消星标后记录没有移出视图');
  report.checks.filter={filtered,removed};

  await page.selectOption('#lf-starred','all');
  await page.click('[data-lead-star="QA-LEAD-STAR-2"]');
  await page.selectOption('#lf-sort','star_desc');
  const sorted=await page.evaluate(()=>({first:document.querySelector('#lead-list tbody [data-lead-row]')?.dataset.leadRow,sort:state.listUi.lead.sort}));
  assert(sorted.sort==='star_desc'&&sorted.first==='QA-LEAD-STAR-2','星标优先排序未生效');
  await page.evaluate(()=>{editLead('QA-LEAD-STAR-2');saveLead();});
  const preserved=await page.evaluate(()=>({starred:state.data.leads.find(item=>item.id==='QA-LEAD-STAR-2')?.starred,starredAt:state.data.leads.find(item=>item.id==='QA-LEAD-STAR-2')?.starred_at}));
  assert(preserved.starred===true&&preserved.starredAt,'编辑保存线索后星标被清除');
  report.checks.sortAndEdit={sorted,preserved};
  report.screenshots.desktop=path.join(output,'desktop.png');
  await page.evaluate(()=>{window.setEntryWorkspaceMode?.('entry-lead','list');renderLeadList();});
  await page.screenshot({path:report.screenshots.desktop,fullPage:false});

  const mobile=await browser.newPage({viewport:{width:390,height:844}}),mobileErrors=[];
  mobile.on('pageerror',error=>mobileErrors.push(error.message));
  mobile.on('console',message=>{if(message.type()==='error')mobileErrors.push(message.text());});
  await mobile.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.clear();sessionStorage.clear();});
  await prepare(mobile);
  const mobileCheck=await mobile.evaluate(()=>({pageOverflow:document.documentElement.scrollWidth-innerWidth,buttonWidth:document.querySelector('[data-lead-star]')?.getBoundingClientRect().width,buttonHeight:document.querySelector('[data-lead-star]')?.getBoundingClientRect().height,tableOverflow:document.querySelector('#lead-list')?.scrollWidth>document.querySelector('#lead-list')?.closest('.data-scroll')?.clientWidth,filterExists:!!document.getElementById('lf-starred')}));
  assert(mobileCheck.pageOverflow<=1&&mobileCheck.buttonWidth>=40&&mobileCheck.buttonHeight>=40&&mobileCheck.tableOverflow&&mobileCheck.filterExists,'手机端星标交互尺寸、筛选或表格滚动错误');
  report.checks.mobile=mobileCheck;
  report.screenshots.mobile=path.join(output,'mobile.png');
  await mobile.screenshot({path:report.screenshots.mobile,fullPage:false});

  assert(!errors.length&&!mobileErrors.length,`页面错误：${[...errors,...mobileErrors].join(' | ')}`);
  report.ok=true;
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
  console.log(JSON.stringify(report,null,2));
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
