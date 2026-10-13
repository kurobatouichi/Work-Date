const {chromium}=require('./qa-browser');
const fs=require('fs');
const path=require('path');

const ROOT=path.resolve(__dirname,'..');
const URL=`file://${path.join(ROOT,'index.html')}`;
const OUT=path.join(__dirname,'funnel-drilldown');
const assert=(value,message)=>{if(!value)throw new Error(message);};

async function inspect(page,label){
  await page.goto(URL);
  await page.waitForSelector('#kpis .kpi');
  const snapshot=await page.evaluate(()=>window.DashboardFunnel.collect());
  const expected=await page.evaluate(()=>{
    const totals=totalAgg(aggregateByTier2());
    return {leads:totals.leads,valid:totals.valid_customers,opportunities:totals.opportunities,customers:signedCustomerIds().size,revenue:totals.revenue};
  });
  assert(snapshot.stages.leads.metric.summary===expected.leads,`${label}: 总线索与首页口径不一致`);
  assert(snapshot.stages.valid.metric.summary===expected.valid,`${label}: 有效线索与首页口径不一致`);
  assert(snapshot.stages.opportunities.metric.summary===expected.opportunities,`${label}: 商机与首页口径不一致`);
  assert(snapshot.stages.customers.metric.summary===expected.customers,`${label}: 签约客户与首页口径不一致`);
  assert(Math.abs(snapshot.stages.revenue.metric.summary-expected.revenue)<0.01,`${label}: 营业额与首页口径不一致`);
  assert(Math.abs(snapshot.stages.revenue.metric.summary-snapshot.stages.revenue.metric.traceable)<0.01,`${label}: 营业额归因明细未闭合`);
  const attributionChecks=await page.evaluate(()=>{
    const original=state.filters.attributionMode;
    const rows=['primary','split','full'].map(mode=>{
      state.filters.attributionMode=mode;clearAggCache();
      const metric=window.DashboardFunnel.collect().stages.revenue.metric;
      return {mode,summary:metric.summary,traceable:metric.traceable,difference:Math.abs(metric.summary-metric.traceable)};
    });
    state.filters.attributionMode=original;clearAggCache();
    return rows;
  });
  attributionChecks.forEach(row=>assert(row.difference<0.01,`${label}: ${row.mode}归因明细未闭合`));
  for(const id of ['leads','valid','opportunities']){
    const metric=snapshot.stages[id].metric;
    assert(Math.abs(metric.gap-Math.max(0,metric.summary-metric.traceable))<0.01,`${label}: ${id}手工差额计算错误`);
  }

  for(const [stage,title] of [['customers','签约客户明细'],['revenue','客户营业额明细']]){
    const trigger=`[data-kpi-drilldown="${stage}"]`;
    assert(await page.locator(trigger).count()===1,`${label}: ${stage} KPI 下钻入口缺失`);
    await page.click(trigger);
    await page.waitForSelector('#funnel-drilldown-modal.show');
    const direct=await page.evaluate(expected=>({
      title:document.getElementById('funnel-drilldown-title')?.textContent.trim(),
      active:document.querySelector('#funnel-drilldown-tabs [aria-selected="true"]')?.dataset.funnelTab,
      rows:document.querySelectorAll('#funnel-drilldown-list .funnel-record').length,
      named:[...document.querySelectorAll('#funnel-drilldown-list .funnel-record-main b')].every(node=>node.textContent.trim().length>0),
      money:expected==='revenue'?[...document.querySelectorAll('#funnel-drilldown-list .funnel-record>strong')].every(node=>node.textContent.trim().startsWith('¥')):true
    }),stage);
    assert(direct.title===title&&direct.active===stage&&direct.rows>0&&direct.named&&direct.money,`${label}: ${stage} KPI 未打开对应客户明细 ${JSON.stringify(direct)}`);
    await page.click('#funnel-drilldown-close');
  }

  await page.evaluate(()=>window.DashboardFunnel.openStage('leads'));
  await page.waitForSelector('#funnel-drilldown-modal.show');
  assert(await page.locator('#funnel-drilldown-tabs [data-funnel-tab]').count()===6,`${label}: 不是六阶段下钻`);
  for(const id of ['activities','leads','valid','opportunities','customers','revenue']){
    await page.click(`[data-funnel-tab="${id}"]`);
    assert(await page.getAttribute(`[data-funnel-tab="${id}"]`,'aria-selected')==='true',`${label}: ${id}阶段没有激活`);
  }
  const bounds=await page.evaluate(()=>{
    const modal=document.querySelector('#funnel-drilldown-modal .modal').getBoundingClientRect();
    const body=document.querySelector('#funnel-drilldown-modal .modal-body');
    const overflow=[...body.querySelectorAll('*')].map(element=>{const rect=element.getBoundingClientRect();return {tag:element.tagName,id:element.id,className:element.className?.baseVal||element.className||'',right:rect.right,width:rect.width,scrollWidth:element.scrollWidth,clientWidth:element.clientWidth};}).filter(row=>row.right>innerWidth+1||row.scrollWidth>row.clientWidth+1).sort((a,b)=>Math.max(b.right-innerWidth,b.scrollWidth-b.clientWidth)-Math.max(a.right-innerWidth,a.scrollWidth-a.clientWidth)).slice(0,8);
    return {left:modal.left,right:modal.right,top:modal.top,bottom:modal.bottom,viewportWidth:innerWidth,viewportHeight:innerHeight,scrollWidth:body.scrollWidth,clientWidth:body.clientWidth,overflow};
  });
  await page.screenshot({path:path.join(OUT,`${label}.png`),fullPage:false});
  assert(bounds.left>=-1&&bounds.right<=bounds.viewportWidth+1,`${label}: 弹窗横向超出视口`);
  assert(bounds.top>=-1&&bounds.bottom<=bounds.viewportHeight+1,`${label}: 弹窗纵向超出视口`);
  assert(bounds.scrollWidth<=bounds.clientWidth+1,`${label}: 弹窗主体出现横向溢出 ${JSON.stringify(bounds)}`);
  return {snapshot,bounds,attributionChecks};
}

(async()=>{
  fs.mkdirSync(OUT,{recursive:true});
  const browser=await chromium.launch();
  const errors=[];
  const desktop=await browser.newPage({viewport:{width:1396,height:960}});
  desktop.on('console',message=>{if(message.type()==='error')errors.push(`desktop console: ${message.text()}`);});
  desktop.on('pageerror',error=>errors.push(`desktop page: ${error.message}`));
  const desktopResult=await inspect(desktop,'desktop');

  await desktop.click('[data-funnel-tab="activities"]');
  const activityButton=desktop.locator('#funnel-drilldown-list [data-funnel-record]').first();
  if(await activityButton.count()){
    await activityButton.click();
    await desktop.waitForSelector('#view-entry-act.active');
    assert(await desktop.evaluate(()=>!!state.editingActivity),'渠道活动记录没有直达编辑页');
  }

  const mobile=await browser.newPage({viewport:{width:390,height:844}});
  mobile.on('console',message=>{if(message.type()==='error')errors.push(`mobile console: ${message.text()}`);});
  mobile.on('pageerror',error=>errors.push(`mobile page: ${error.message}`));
  const mobileResult=await inspect(mobile,'mobile');
  assert(errors.length===0,errors.join('\n'));
  await browser.close();
  console.log(JSON.stringify({ok:true,desktop:{scope:desktopResult.snapshot.scope,stages:Object.fromEntries(Object.entries(desktopResult.snapshot.stages).map(([key,value])=>[key,value.metric])),attributionChecks:desktopResult.attributionChecks},mobileBounds:mobileResult.bounds,errors},null,2));
})().catch(error=>{console.error(error);process.exit(1);});
