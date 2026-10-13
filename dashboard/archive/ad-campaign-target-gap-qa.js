const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const root=path.resolve(__dirname,'..');
const url=process.env.DASHBOARD_URL||pathToFileURL(path.join(root,'index.html')).href;
const output=path.join(__dirname,'ad-campaign-target-gap');
const report={url,checks:{},errors:[],screenshots:{}};
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1366,height:960}});
  page.on('pageerror',error=>report.errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')report.errors.push(message.text());});
  await page.addInitScript(()=>{localStorage.clear();window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  await page.goto(url);
  await page.waitForSelector('#kpis .kpi');

  const seeded=await page.evaluate(()=>{
    const activity=(state.data.activities||[]).find(row=>row.code)||{code:'QA-AD-ACT',name:'QA投放活动'};
    if(!(state.data.activities||[]).some(row=>row.code===activity.code))state.data.activities.push(activity);
    const campaign={id:'QA-CMP-TARGET-GAP',name:'QA漏斗目标对比',activity_code:activity.code,platform:'QA Ads',start_date:'2026-08-01',end_date:'2026-09-30',budget:27000,target_impressions:10000,target_clicks:200,target_platform_leads:20,target_valid_leads:10,target_opportunities:5,target_signed:2,target_revenue:100000,target_cpql:2700,owner:'Tata',status:'running',note:'QA整体投放方案'};
    const legacy={id:'QA-CMP-LEGACY',name:'QA旧项目',activity_code:activity.code,platform:'QA Ads',start_date:'2026-08-01',end_date:'2026-09-30',budget:10000,target_valid_leads:5,owner:'Tata',status:'running',note:'QA旧项目投放方案'};
    state.data.ad_campaigns=[campaign,legacy];
    state.data.ad_delivery_daily=[{id:'QA-DAY-1',campaign_id:campaign.id,date:'2026-08-05',ad_group:'A',impressions:4000,clicks:100,landing_visits:70,leads:10,spend:6000}];
    state.data.leads=(state.data.leads||[]).filter(row=>!String(row.id||'').startsWith('QA-GAP-'));
    state.data.leads.push(
      {id:'QA-GAP-L1',date:'2026-08-05',activity_code:activity.code,ad_campaign_id:campaign.id,status:'valid',company:'QA线索1'},
      {id:'QA-GAP-L2',date:'2026-08-06',activity_code:activity.code,ad_campaign_id:campaign.id,status:'opportunity',is_opportunity:true,customer_id:'QA-GAP-C1',company:'QA线索2'}
    );
    state.data.customers=(state.data.customers||[]).filter(row=>row.id!=='QA-GAP-C1');
    state.data.customers.push({id:'QA-GAP-C1',name:'QA签约客户',activity_codes:[activity.code],sign_date:'2026-08-08'});
    state.data.revenues=(state.data.revenues||[]).filter(row=>row.id!=='QA-GAP-R1');
    state.data.revenues.push({id:'QA-GAP-R1',customer:'QA-GAP-C1',month:'2026-08',amount:30000});
    DashboardAdMonitor.open(campaign.id);
    return {campaignId:campaign.id,legacyId:legacy.id};
  });
  await page.waitForTimeout(120);

  const comparison=await page.evaluate(()=>({
    rows:document.querySelectorAll('#ad-monitor-funnel .ad-funnel-node').length,
    progressbars:document.querySelectorAll('#ad-monitor-funnel [role="progressbar"]').length,
    text:document.querySelector('#ad-monitor-funnel')?.textContent||'',
    guidance:document.querySelector('.ad-funnel-guidance')?.textContent||'',
    cardOverflow:document.querySelector('#ad-monitor-funnel').scrollWidth-document.querySelector('#ad-monitor-funnel').clientWidth,
    version:document.querySelector('.apple-version-badge')?.textContent.trim(),
    phaseCardHidden:document.querySelector('.ad-monitor-phase-card').hidden
  }));
  assert(comparison.rows===7&&comparison.progressbars===7,'目标对比未完整渲染7个漏斗阶段');
  assert(comparison.text.includes('目标 10,000')&&comparison.text.includes('目标 ¥100,000')&&comparison.text.includes('还差')&&comparison.guidance.includes('改善重点'),'目标、实际、缺口或改善动作未完整显示');
  assert(comparison.cardOverflow<=1&&/^V\d{8}$/.test(comparison.version||'')&&comparison.phaseCardHidden,`桌面目标对比横向溢出、版本号格式错误或未分期项目仍显示分期卡：${JSON.stringify(comparison)}`);
  report.checks.comparison=comparison;
  report.screenshots.desktop=path.join(output,'desktop.png');
  await page.locator('.ad-monitor-funnel-card').screenshot({path:report.screenshots.desktop});

  await page.click('#ad-campaign-open');
  const restored=await page.evaluate(()=>({
    impressions:document.querySelector('#ad-campaign-target-impressions').value,
    clicks:document.querySelector('#ad-campaign-target-clicks').value,
    valid:document.querySelector('#ad-campaign-target-valid').value,
    revenue:document.querySelector('#ad-campaign-target-revenue').value
  }));
  assert(restored.impressions==='10000'&&restored.clicks==='200'&&restored.valid==='10'&&restored.revenue==='100000','漏斗目标没有正确回显到项目编辑器');
  await page.locator('#ad-campaign-funnel-targets').evaluate(element=>{element.open=true;});
  await page.fill('#ad-campaign-target-clicks','240');
  await page.fill('#ad-campaign-target-revenue','120000');
  await page.evaluate(()=>{persist=()=>Promise.resolve();});
  await page.click('#ad-campaign-save');
  await page.waitForTimeout(180);
  const saved=await page.evaluate(id=>{const row=state.data.ad_campaigns.find(item=>item.id===id);return {clicks:row.target_clicks,revenue:row.target_revenue,text:document.querySelector('#ad-monitor-funnel')?.textContent||'',toast:document.querySelector('.toast')?.textContent||'',saving:document.querySelector('#ad-campaign-save')?.disabled};},seeded.campaignId);
  assert(saved.clicks===240&&saved.revenue===120000&&saved.text.includes('目标 240')&&saved.text.includes('目标 ¥120,000'),`修改后的漏斗目标未保存或未同步回监控视图：${JSON.stringify(saved)}`);
  report.checks.saveAndRestore={restored,saved};
  await page.click('#ad-campaign-close');

  await page.selectOption('#ad-monitor-campaign',seeded.legacyId);
  const legacy=await page.evaluate(()=>({text:document.querySelector('#ad-monitor-funnel')?.textContent||'',unset:[...document.querySelectorAll('#ad-monitor-funnel .ad-funnel-node.unset')].length,rows:document.querySelectorAll('#ad-monitor-funnel .ad-funnel-node').length,phaseCardHidden:document.querySelector('.ad-monitor-phase-card').hidden}));
  assert(legacy.rows===7&&legacy.unset===6&&legacy.text.includes('未设置目标')&&legacy.phaseCardHidden,'旧项目的空目标或未分期状态未正确兼容');
  report.checks.legacyCompatibility=legacy;

  await page.setViewportSize({width:390,height:844});
  await page.selectOption('#ad-monitor-campaign',seeded.campaignId);
  await page.waitForTimeout(80);
  const mobile=await page.evaluate(()=>{const root=document.querySelector('#view-ad-monitor'),funnel=document.querySelector('#ad-monitor-funnel'),flow=document.querySelector('.ad-funnel-flow');return {documentOverflow:document.documentElement.scrollWidth-innerWidth,rootRight:root.getBoundingClientRect().right,funnelOverflow:funnel.scrollWidth-funnel.clientWidth,flowScrollable:flow.scrollWidth>flow.clientWidth,rows:document.querySelectorAll('#ad-monitor-funnel .ad-funnel-node').length};});
  assert(mobile.documentOverflow<=1&&mobile.rootRight<=391&&mobile.funnelOverflow<=1&&mobile.flowScrollable&&mobile.rows===7,'手机端流程视图没有在卡片内滚动，或阶段缺失');
  report.checks.mobile=mobile;
  report.screenshots.mobile=path.join(output,'mobile.png');
  await page.locator('.ad-monitor-funnel-card').screenshot({path:report.screenshots.mobile});

  assert(!report.errors.length,`浏览器错误：${report.errors.join(' | ')}`);
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
  console.log(JSON.stringify({ok:true,report:path.join(output,'report.json'),checks:report.checks,screenshots:report.screenshots},null,2));
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
