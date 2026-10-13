async function activateNavigation(page,view){const group=await page.evaluate(view=>window.DashboardNavigation.groups.find(group=>group.views.includes(view)).id,view);if(await page.locator('#ui-group-nav').isVisible())await page.locator(`#ui-group-nav [data-ui-group="${group}"]`).click();const target=page.locator(`#tabbar [data-view="${view}"]`);if(!await target.isVisible())await page.locator(`[data-ui-collapse="${group}"]`).click();await target.click();await page.waitForFunction(view=>document.querySelector('.view.active')?.id==='view-'+view,view);}

const path = require('path');
const fs = require('fs');
const {pathToFileURL} = require('url');
const {chromium} = require('./qa-browser');

const root = path.resolve(__dirname, '..');
const url = process.env.DASHBOARD_URL || pathToFileURL(path.join(root, 'index.html')).href;

function assert(condition, message){
  if(!condition) throw new Error(message);
}

(async()=>{
  const browser = await chromium.launch();
  const page = await browser.newPage({viewport:{width:1237,height:1046}});
  await page.addInitScript(()=>{ window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true; });
  const errors = [];
  page.on('pageerror', err=>errors.push(err.message));
  page.on('console', msg=>{ if(msg.type() === 'error') errors.push(msg.text()); });
  await page.goto(url);
  await page.waitForSelector('#kpis .kpi');

  const desktop = await page.evaluate(()=>({
    viewport:innerWidth,
    documentWidth:document.documentElement.scrollWidth,
    duplicateIds:[...document.querySelectorAll('[id]')].map(el=>el.id).filter((id,i,all)=>all.indexOf(id)!==i),
    kpis:document.querySelectorAll('#kpis .kpi').length,
    valueRows:document.querySelector('#vv-rows')?.value,
    pivotRows:document.querySelector('#pv-rows')?.value,
    eventLibraryCount:state.data.event_library.length,
    metricAuto:combineActivityMetric(12,5,'auto'),
    metricPool:combineActivityMetric(12,5,'pool'),
    metricSum:combineActivityMetric(12,5,'sum'),
    countries:countryOptions().length,
    unmatched:matchDemandCountryDetails(['美国','不存在国家']).unmatched,
    rangeModes:[...document.querySelectorAll('#f-range-mode option')].map(x=>x.value),
    eventRangeModes:[...document.querySelectorAll('#evl-range-mode option')].map(x=>x.value),
    geoRangeModes:[...document.querySelectorAll('#geo-range-mode option')].map(x=>x.value),
    geoIdle:!window.regionDashboardTest&&!window.WORLD_GEO&&DashboardResources.status('region').status==='idle',
    geoNav:!!document.querySelector('#tabbar [data-view="region"]'),
    locationFields:['l-location-country','l-location-province','l-location-city','l-location-district','c-location-country','c-location-province','c-location-city','c-location-district','ev-country','ev-province','ev-district'].filter(id=>document.getElementById(id)).length,
    legacyEventTime:!!document.querySelector('#ef-time'),
    localRangeModes:['vv','af','lf','cf','rf','ef','exf'].map(prefix=>({prefix,values:[...document.querySelectorAll(`#${prefix}-range-mode option`)].map(x=>x.value)})),
    removedLegacyTimeControls:['f-period','vv-year','vv-quarter','vv-month','af-year','af-quarter','af-month','lf-year','lf-quarter','lf-month','cf-year','cf-quarter','cf-month','rf-year','rf-quarter','rf-month'].filter(id=>document.getElementById(id)),
      rangeHelpers:{
      year:presetMonthRange('year'),
      previousYear:presetMonthRange('previous_year'),
      previous:previousMonthRange({start:'2026-01',end:'2026-06'}),
      juneInH1:monthRangeOK('2026-06','2026-01','2026-06'),
      julyInH1:monthRangeOK('2026-07','2026-01','2026-06')
    },
    segmentedForms:['activity','lead','customer','exposure'].map(key=>({
      key,
      tabs:document.querySelectorAll(`[data-entry-form-key="${key}"]`).length,
      active:document.querySelectorAll(`[data-entry-form-key="${key}"].active:not([hidden])`).length
    })),
    eventEditorTabs:document.querySelectorAll('#event-editor-modal .entry-form-tabs [data-entry-form-tab]').length,
    detailExports:{
      value:[...document.querySelectorAll('[data-dashboard-detail-panel="value"] [data-export-table]')].map(button=>button.dataset.exportTable),
      pivot:[...document.querySelectorAll('[data-dashboard-detail-panel="pivot"] [data-export-table]')].map(button=>button.dataset.exportTable)
    }
  }));
  assert(desktop.documentWidth <= desktop.viewport, '桌面页面出现横向溢出');
  assert(desktop.duplicateIds.length === 0, '页面存在重复 ID: ' + desktop.duplicateIds.join(','));
  assert(desktop.kpis === 12, 'KPI 数量异常');
  assert(['6','all'].includes(desktop.valueRows) && desktop.pivotRows === '6', '看板表格默认行数异常');
  assert(desktop.metricAuto === 12 && desktop.metricPool === 5 && desktop.metricSum === 17, '渠道统计口径函数异常');
  assert(desktop.countries >= 240, '国家/地区目录不完整');
  assert(desktop.unmatched[0] === '不存在国家', '未匹配国家没有被保留');
  assert(JSON.stringify(desktop.rangeModes) === JSON.stringify(['year','previous_year','custom']), '顶部快捷时间范围选项不符合年度/自定义规范');
  assert(JSON.stringify(desktop.eventRangeModes) === JSON.stringify(['year','previous_year','custom']), '活动列表时间范围选项不符合年度/自定义规范');
  assert(desktop.geoRangeModes.length===0, '区域分布筛选在按需资源加载前已被初始化');
  assert(desktop.geoIdle&&desktop.geoNav, '区域分布资源没有保持首屏按需加载');
  assert(desktop.locationFields===11, '活动、线索或客户所在地字段不完整');
  assert(!desktop.legacyEventTime, '活动列表仍保留旧的未来/已结束时间筛选');
  assert(desktop.localRangeModes.every(x=>JSON.stringify(x.values)===JSON.stringify(['year','previous_year','custom'])), '明细表或曝光模块时间范围选项不统一');
  assert(desktop.removedLegacyTimeControls.length===0, '旧年度/季度/月份控件仍然存在');
  assert(desktop.rangeHelpers.year.start==='2026-01'&&desktop.rangeHelpers.year.end==='2026-12', '当前年份范围计算错误');
  assert(desktop.rangeHelpers.previousYear.start==='2025-01'&&desktop.rangeHelpers.previousYear.end==='2025-12', '上一年份范围计算错误');
  assert(desktop.rangeHelpers.previous.start==='2025-07'&&desktop.rangeHelpers.previous.end==='2025-12', '等长上一期计算错误');
  assert(desktop.rangeHelpers.juneInH1&&!desktop.rangeHelpers.julyInH1, '月份范围边界判断错误');
  assert(desktop.segmentedForms.every(x=>x.tabs===3&&x.active===1), '长表单没有统一拆分为三个可切换填写分区');
  assert(desktop.eventEditorTabs===5, '活动档案没有按五个业务阶段拆分');
  assert(desktop.detailExports.value.length===1&&desktop.detailExports.value[0]==='value-table', '渠道价值表头的导出按钮重复或归属错误');
  assert(desktop.detailExports.pivot.length===1&&desktop.detailExports.pivot[0]==='pivot-table', '营业额透视表头的导出按钮重复或归属错误');

  await page.selectOption('#f-range-mode','year');
  await page.waitForTimeout(80);
  const h1Range=await page.evaluate(()=>({
    range:resolvedRangeState(state.filters),
    start:document.querySelector('#f-range-start')?.value,
    end:document.querySelector('#f-range-end')?.value,
    disabled:document.querySelector('#f-range-start')?.disabled,
    activityMonths:selectedActivities().map(activityMonthValue),
    valueFollow:resolvedRangeState(state.valueUi,{allowFollow:true})
  }));
  assert(h1Range.range.start==='2026-01'&&h1Range.range.end==='2026-12', '当前年份没有转成 1–12 月');
  assert(h1Range.start===h1Range.range.start&&h1Range.end===h1Range.range.end&&h1Range.disabled, '年度范围没有正确回显或锁定起止月份');
  assert(h1Range.activityMonths.every(m=>m>=h1Range.range.start&&m<=h1Range.range.end), '活动数据未跟随顶部时间范围');
  assert(h1Range.valueFollow.start===h1Range.range.start&&h1Range.valueFollow.end===h1Range.range.end, '渠道价值表未跟随顶部范围');
  await page.selectOption('#f-range-mode','custom');
  if(!await page.locator('#dashboard-filter-more-panel').isVisible())await page.click('#dashboard-filter-more-toggle');
  await page.fill('#f-range-start','2025-07');
  await page.dispatchEvent('#f-range-start','change');
  await page.fill('#f-range-end','2025-12');
  await page.dispatchEvent('#f-range-end','change');
  await page.waitForTimeout(80);
  const customRange=await page.evaluate(()=>({range:resolvedRangeState(state.filters),valueRange:rangeLabel(rangeFromOpts(valueFilterContext())),label:document.querySelector('#value-scope')?.textContent}));
  assert(customRange.range.start==='2025-07'&&customRange.range.end==='2025-12', '自定义起止月份未生效');
  assert(customRange.label.includes(customRange.valueRange), '渠道价值表标签未显示实际独立筛选范围');
  await page.selectOption('#f-range-mode','previous_year');

  await page.evaluate(()=>showView('region'));
  await page.waitForFunction(()=>window.regionDashboardTest&&window.WORLD_GEO?.features?.length>100&&DashboardResources.status('region').status==='ready');
  await page.evaluate(()=>{
    window.__geoQaBackup={events:state.data.event_library.length,leads:state.data.leads.length,customers:state.data.customers.length,revenues:state.data.revenues.length};
    state.data.event_library.push(
      {id:'QA-GEO-E-HOST',name:'QA深圳办展',start_date:'2026-07-08',end_date:'2026-07-09',country:'中国',province:'广东省',city:'深圳市',district:'福田区',participation:'办展活动',channel_codes:[],tasks:[],schedule:[],history:[],scores:{}},
      {id:'QA-GEO-E-JOIN',name:'QA广州参展',start_date:'2026-07-08',end_date:'2026-07-09',country:'中国',province:'广东省',city:'广州市',participation:'参展学习',channel_codes:[],tasks:[],schedule:[],history:[],scores:{}},
      {id:'QA-GEO-E-COLLECT',name:'QA上海收录',start_date:'2026-07-08',end_date:'2026-07-09',country:'中国',province:'上海市',city:'上海市',participation:'线上收集',channel_codes:[],tasks:[],schedule:[],history:[],scores:{}}
    );
    state.data.leads.push({id:'QA-GEO-L',date:'2026-07-10',company:'QA深圳线索',location_country:'中国',location_province:'广东',location_city:'深圳',location_district:'福田区',status:'opportunity',is_opportunity:true});
    state.data.customers.push({id:'QA-GEO-C',name:'QA深圳客户',sign_date:'2026-07-11',sign_year:2026,location_country:'中国',location_province:'广东',location_city:'深圳',location_district:'福田区',activity_codes:[],product:[],channel_tags:[]});
    state.data.revenues.push({customer:'QA-GEO-C',month:'2026-07',amount:10000});
    state.geoUi.rangeMode='all';state.geoUi.level='city';state.geoUi.source='all';state.geoUi.eventMode='all';state.geoUi.view='all';state.geoUi.selected='';state.geoUi.rankLimit='5';state.geoUi.tableQuery='';state.geoUi.tableLimit='5';renderAll();
  });
  const geoRangeModes=await page.locator('#geo-range-mode option').evaluateAll(options=>options.map(option=>option.value));
  assert(JSON.stringify(geoRangeModes)===JSON.stringify(['year','previous_year','custom']), '区域分布时间范围选项不符合年度/自定义规范');
  await page.waitForTimeout(120);
  const geoDashboard=await page.evaluate(()=>{
    const data=window.regionDashboardTest.dataset(),shenzhen=data.rows.find(x=>x.name==='深圳');
    const demandOnly=window.regionDashboardTest.locationOf({demand_countries:['美国']},'lead','country');
    state.geoUi.level='district';const district=window.regionDashboardTest.dataset().rows.find(x=>x.name.includes('福田区'));state.geoUi.level='city';
    return {shenzhen,district,canvas:[document.querySelector('#geo-globe').width,document.querySelector('#geo-globe').height],hits:window.regionDashboardTest.getGlobe().hits,table:document.querySelector('#geo-table').textContent,tableRows:document.querySelectorAll('#geo-table tbody tr[data-geo-region]').length,totalRows:data.rows.length,detail:document.querySelector('#geo-detail-title').textContent,demandOnly};
  });
  assert(geoDashboard.shenzhen?.events===1&&geoDashboard.shenzhen?.leads===1&&geoDashboard.shenzhen?.customers===1&&geoDashboard.shenzhen?.revenue===10000, '区域分布没有正确聚合活动、线索、客户或营业额');
  assert(geoDashboard.canvas[0]>300&&geoDashboard.canvas[1]>250&&geoDashboard.hits>=3, '地球画布或数据点没有正确绘制');
  assert(geoDashboard.table.includes('深圳')&&geoDashboard.detail.includes('深圳'), '区域排行、明细或详情联动异常');
  assert(geoDashboard.tableRows===Math.min(5,geoDashboard.totalRows), '区域明细默认没有只显示前5条');
  assert(geoDashboard.district?.events===1&&geoDashboard.district?.leads===1&&geoDashboard.district?.customers===1, '区县级所在地没有正确聚合');
  assert(geoDashboard.demandOnly===null, '线索需求国家被错误当作客户所在地');
  const geoCompact=await page.evaluate(()=>({detailHeight:document.querySelector('#geo-detail')?.closest('.geo-panel')?.getBoundingClientRect().height,rankRows:document.querySelectorAll('#geo-rank [data-geo-region]').length,total:window.regionDashboardTest.dataset().rows.length,hit:window.regionDashboardTest.getGlobe().sampleHit,canvas:document.querySelector('#geo-globe').getBoundingClientRect().toJSON()}));
  assert(geoCompact.detailHeight<130, '区域详情摘要仍然占用过多高度');
  assert(geoCompact.rankRows===Math.min(5,geoCompact.total), '区域排行默认Top 5数量不正确');
  if(geoCompact.hit){await page.mouse.move(geoCompact.canvas.left+geoCompact.hit.x,geoCompact.canvas.top+geoCompact.hit.y);await page.waitForTimeout(100);assert(await page.locator('#geo-globe-tooltip.show').count()===1, '地球数据点悬停卡片没有显示');}
  await page.selectOption('#geo-rank-limit','10');
  assert(await page.locator('#geo-rank [data-geo-region]').count()===Math.min(10,geoCompact.total), '区域排行Top 10没有生效');
  await page.selectOption('#geo-rank-limit','all');
  assert(await page.locator('#geo-rank [data-geo-region]').count()===geoCompact.total, '区域排行全部显示没有生效');
  await page.selectOption('#geo-rank-limit','5');
  await page.selectOption('#geo-event-mode','hosted');
  assert(await page.evaluate(()=>window.regionDashboardTest.dataset().events.every(x=>x.participation==='办展活动')&&document.querySelector('#geo-table thead').textContent.includes('办展数')), '我方办展活动口径筛选不正确');
  await page.selectOption('#geo-event-mode','attending');
  assert(await page.evaluate(()=>window.regionDashboardTest.dataset().events.every(x=>['参展学习','物料赞助'].includes(x.participation))&&document.querySelector('#geo-table thead').textContent.includes('参展数')), '我方参展活动口径筛选不正确');
  await page.selectOption('#geo-event-mode','collected');
  assert(await page.evaluate(()=>window.regionDashboardTest.dataset().events.every(x=>!x.participation||['线上收集','改期'].includes(x.participation))&&document.querySelector('#geo-table thead').textContent.includes('收录数')), '仅收录活动口径筛选不正确');
  await page.selectOption('#geo-event-mode','all');
  const zoomBefore=await page.evaluate(()=>window.regionDashboardTest.getGlobe().zoom);
  for(let i=0;i<5;i++){
    if((await page.evaluate(()=>window.regionDashboardTest.getGlobe().mode))==='map')break;
    await page.click('#geo-zoom-in');
  }
  await page.waitForTimeout(900);
  const detailMap=await page.evaluate(()=>({mode:window.regionDashboardTest.getGlobe().mode,mapReady:window.regionDashboardTest.getGlobe().mapReady,zoom:window.regionDashboardTest.getGlobe().zoom,breadcrumb:document.querySelector('#geo-map-breadcrumb')?.textContent}));
  assert(detailMap.mode==='map'&&detailMap.mapReady&&detailMap.zoom>=5&&detailMap.breadcrumb.includes('中国'), '连续放大后没有从地球总览进入同一区域的详细地图');
  assert(detailMap.zoom>zoomBefore, '地球缩放按钮没有生效');
  await page.click('[data-geo-map-mode="globe"]');
  await page.click('#geo-table tbody tr[data-geo-region="深圳"]');
  await page.waitForTimeout(900);
  const shenzhenMap=await page.evaluate(()=>({mode:window.regionDashboardTest.getGlobe().mode,mapReady:window.regionDashboardTest.getGlobe().mapReady,zoom:window.regionDashboardTest.getGlobe().zoom,breadcrumb:document.querySelector('#geo-map-breadcrumb')?.textContent}));
  assert(shenzhenMap.mode==='map'&&shenzhenMap.mapReady&&shenzhenMap.zoom>=8&&shenzhenMap.breadcrumb.includes('深圳'), '点击深圳区域后没有进入深圳城市详细地图');
  await page.click('[data-geo-view="events"]');
  assert(await page.locator('[data-geo-view="events"].active').count()===1, '区域数据视图切换未生效');
  await page.fill('#geo-table-query','深圳');
  const geoSearch=await page.evaluate(()=>({rows:document.querySelectorAll('#geo-table tbody tr[data-geo-region]').length,text:document.querySelector('#geo-table').textContent,count:document.querySelector('#geo-table-count').textContent}));
  assert(geoSearch.rows===1&&geoSearch.text.includes('深圳')&&geoSearch.count.includes('1 / 1'), '区域明细搜索没有正确过滤结果');
  await page.fill('#geo-table-query','');
  await page.selectOption('#geo-table-limit','10');
  const geoTen=await page.evaluate(()=>({rows:document.querySelectorAll('#geo-table tbody tr[data-geo-region]').length,total:window.regionDashboardTest.dataset().rows.length}));
  assert(geoTen.rows===Math.min(10,geoTen.total), '区域明细前10条显示数量不正确');
  await page.selectOption('#geo-table-limit','all');
  const geoAll=await page.evaluate(()=>({rows:document.querySelectorAll('#geo-table tbody tr[data-geo-region]').length,total:window.regionDashboardTest.dataset().rows.length}));
  assert(geoAll.rows===geoAll.total, '区域明细全部显示没有生效');
  await page.click('#geo-clear');
  const geoCleared=await page.evaluate(()=>({query:document.querySelector('#geo-table-query').value,limit:document.querySelector('#geo-table-limit').value,rows:document.querySelectorAll('#geo-table tbody tr[data-geo-region]').length,total:window.regionDashboardTest.dataset().rows.length}));
  assert(!geoCleared.query&&geoCleared.limit==='5'&&geoCleared.rows===Math.min(5,geoCleared.total), '清除区域筛选没有恢复前5条默认状态');
  await page.click('#brand-home');
  assert(await page.locator('#view-dash.active').count()===1, '点击品牌标题没有返回首页');
  await activateNavigation(page,'region');
  await page.focus('#brand-home');
  await page.keyboard.press('Space');
  assert(await page.locator('#view-dash.active').count()===1, '键盘操作品牌标题没有返回首页');
  await page.evaluate(()=>{const b=window.__geoQaBackup;state.data.event_library.splice(b.events);state.data.leads.splice(b.leads);state.data.customers.splice(b.customers);state.data.revenues.splice(b.revenues);state.geoUi.rangeMode='all';state.geoUi.view='all';state.geoUi.level='city';state.geoUi.selected='';window.regionDashboardTest.setMapMode('globe');renderAll();showView('dash');delete window.__geoQaBackup;});

  const defaultHierarchy=await page.evaluate(()=>{
    const ctx=valueFilterContext(),display=valueRowsByHierarchy(ctx),base=aggregateByTier2(ctx),shown=totalAgg(display),raw=totalAgg(base);
    return {mode:valueHierarchyMode(ctx),rows:document.querySelectorAll('#value-table tbody tr').length,activeTier1:state.data.channels.tier1.filter(x=>x.active!==false).length,headers:[...document.querySelectorAll('#value-table thead th')].slice(0,2).map(x=>x.textContent.trim()),shown:{leads:shown.leads,revenue:shown.revenue,cost:shown.cost_total,partners:shown.partners},raw:{leads:raw.leads,revenue:raw.revenue,cost:raw.cost_total,partners:raw.partners}};
  });
  assert(defaultHierarchy.mode==='tier1'&&defaultHierarchy.rows===defaultHierarchy.activeTier1,'默认渠道价值表没有按一级渠道汇总为5行');
  assert(defaultHierarchy.headers.join('|')==='一级渠道|汇总范围','默认渠道价值表的层级表头不正确');
  assert(JSON.stringify(defaultHierarchy.shown)===JSON.stringify(defaultHierarchy.raw),'一级渠道汇总与原始二级渠道合计不一致');
  const hierarchyFixture=await page.evaluate(()=>{
    const t1=state.data.channels.tier1.filter(x=>x.active!==false).sort((a,b)=>a.order-b.order).find(x=>state.data.channels.tier2.some(t2=>t2.active!==false&&t2.tier1_id===x.id&&state.data.activities.some(a=>!isActivityLeaf(a)&&a.tier2_id===t2.id&&channelEntityActive('tier3',a,maps()))));
    const t2=state.data.channels.tier2.filter(x=>x.active!==false&&x.tier1_id===t1.id).sort((a,b)=>a.order-b.order).find(x=>state.data.activities.some(a=>!isActivityLeaf(a)&&a.tier2_id===x.id&&channelEntityActive('tier3',a,maps())));
    return {t1:t1.id,t2:t2.id,tier2Count:state.data.channels.tier2.filter(x=>x.active!==false&&x.tier1_id===t1.id).length,tier3Count:state.data.activities.filter(a=>!isActivityLeaf(a)&&a.tier2_id===t2.id&&channelEntityActive('tier3',a,maps())).length};
  });
  await page.click('.value-advanced-filters>summary');
  await page.selectOption('#vv-tier1',hierarchyFixture.t1);
  const tier2Hierarchy=await page.evaluate(()=>({mode:valueHierarchyMode(valueFilterContext()),rows:document.querySelectorAll('#value-table tbody tr').length,headers:[...document.querySelectorAll('#value-table thead th')].slice(0,2).map(x=>x.textContent.trim())}));
  assert(tier2Hierarchy.mode==='tier2'&&tier2Hierarchy.rows===hierarchyFixture.tier2Count&&tier2Hierarchy.headers.join('|')==='一级渠道|二级渠道','选择一级渠道后没有展示旗下二级渠道汇总');
  await page.selectOption('#vv-tier2',hierarchyFixture.t2);
  const tier3Hierarchy=await page.evaluate(()=>({mode:valueHierarchyMode(valueFilterContext()),rows:document.querySelectorAll('#value-table tbody tr').length,headers:[...document.querySelectorAll('#value-table thead th')].slice(0,2).map(x=>x.textContent.trim()),options:[...document.querySelectorAll('#vv-tier3 option')].map(x=>x.value).filter(x=>!['follow','all'].includes(x))}));
  assert(tier3Hierarchy.mode==='tier3'&&tier3Hierarchy.rows===hierarchyFixture.tier3Count&&tier3Hierarchy.headers.join('|')==='二级渠道|三级渠道','选择二级渠道后没有展示旗下三级渠道汇总');
  if(tier3Hierarchy.options.length){
    await page.selectOption('#vv-tier3',tier3Hierarchy.options[0]);
    const selectedTier3=await page.evaluate(()=>({mode:valueHierarchyMode(valueFilterContext()),rows:document.querySelectorAll('#value-table tbody tr').length}));
    assert(selectedTier3.mode==='tier3'&&selectedTier3.rows===1,'选择具体三级渠道后没有收敛为单行');
  }
  await page.click('#vv-clear');

  await activateNavigation(page,'eventlib');
  assert(await page.textContent('#btn-import') === '导入活动库' && await page.textContent('#btn-export') === '导出活动库', '活动库页面未显示独立导入导出入口');
  await page.evaluate(()=>{
    window.__EVENT_AI_MOCK_FETCH=async(url,options={})=>{
      if(String(url).endsWith('/models')) return new Response(JSON.stringify({data:[{id:'gpt-text-test'},{id:'gpt-image-2'}]}),{status:200,headers:{'Content-Type':'application/json'}});
      if(String(url).endsWith('/responses')){ window.__EVENT_AI_LAST_SEARCH_BODY=JSON.parse(options.body); await new Promise(resolve=>setTimeout(resolve,900)); const text=JSON.stringify({event:{name:'深圳测试物流展',brand:'深圳测试物流展',start_date:'2026-11-12',end_date:'2026-11-14',type:'展会',format:'线下',organizer:'搜索主办方',city:'深圳',venue:'深圳会展中心',description:'通过AI联网搜索补全。'},scale:{exhibitors:1200,visitors:50000,source:'活动官网'},schedule:[],history:[],confidence:{name:.96,organizer:.9},warnings:[]}); return new Response(JSON.stringify({output:[{type:'message',content:[{type:'output_text',text,annotations:[{type:'url_citation',url:'https://source.example/event',title:'活动官网'}]}]}]}),{status:200,headers:{'Content-Type':'application/json'}}); }
      if(String(url).endsWith('/chat/completions')){ window.__EVENT_AI_LAST_BODY=JSON.parse(options.body); await new Promise(resolve=>setTimeout(resolve,900)); const isBatch=String(window.__EVENT_AI_LAST_BODY?.messages?.[0]?.content||'').includes('活动数据表清洗助手'); const result=isBatch?{events:[{source_row:5,event:{name:'华南跨境物流测试展',start_date:'2026-11-08',end_date:'2026-11-08',city:'深圳',organizer:'测试物流协会',description:'重点关注'},scale:{},schedule:[],history:[],warnings:[]},{source_row:6,event:{name:'美国供应链测试峰会',start_date:'2026-12-03',end_date:'2026-12-03',city:'洛杉矶',organizer:'测试供应链联盟'},scale:{},schedule:[],history:[],warnings:[]}],ignored_rows:[{row:1,reason:'标题'},{row:2,reason:'说明'}]}:{event:{name:'AI导入测试活动',brand:'测试活动系列',start_date:'2026-10-20',end_date:'2026-10-21',type:'峰会',format:'线下',organizer:'测试主办方',city:'深圳',venue:'测试会展中心',description:'用于验证活动智能导入。'},scale:{exhibitors:800,visitors:20000,source:'测试资料'},schedule:[{date:'2026-10-20',time:'09:00',stage:'开幕式',topic:'跨境物流趋势',speaker:'测试嘉宾',location:'主会场',relevance:'高'}],history:[],confidence:{name:.98,start_date:.95,organizer:.9},warnings:[]}; return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(result)}}]}),{status:200,headers:{'Content-Type':'application/json'}}); }
      if(String(url)==='https://event.example/activity') return new Response('<html><body><main><h1>Shenzhen Event URL Fixture</h1><p>2026-10-20 logistics forum organized by IM GLOBAL QA at Shenzhen Convention Center. Registration and agenda details are available on this activity page.</p></main></body></html>',{status:200,headers:{'Content-Type':'text/html'}});
      return new Response('not found',{status:404});
    };
  });
  if(await page.locator('#ui-group-nav').isVisible()){await page.click('#ui-shortcuts-open');await page.click('#ui-mobile-ai');}else await page.click('#ai-workbench-open');
  await page.click('#ai-import-config');
  await page.click('[data-ai-config-scope="connection"]');
  await page.fill('#event-ai-base-url','https://mock.example/v1');
  await page.fill('#event-ai-key','qa-secret-key');
  await page.click('#event-ai-refresh');
  await page.waitForFunction(()=>document.querySelector('#event-ai-status')?.classList.contains('good'));
  assert(await page.locator('#event-ai-model option').count() === 1, '未过滤生图模型或未加载文字模型');
  await page.click('#event-ai-done');
  await page.click('#ai-import-close');
  await page.click('#event-smart-import');
  await page.click('[data-event-import-source="text"]');
  await page.fill('#event-import-text','2026年10月20日至21日，测试主办方将在深圳测试会展中心举办AI导入测试活动，活动包括跨境物流趋势主题论坛。');
  await page.click('#event-import-analyze');
  await page.waitForSelector('#event-import-meter.show');
  await page.waitForTimeout(300);
  const progressRunning=await page.evaluate(()=>({percent:Number(document.querySelector('#event-import-meter-percent')?.textContent.replace('%','')),eta:document.querySelector('#event-import-meter-eta')?.textContent,stage:document.querySelector('#event-import-meter-stage')?.textContent}));
  assert(progressRunning.percent>0&&progressRunning.percent<100, '解析运行中进度百分比异常');
  assert(progressRunning.eta.includes('预计剩余')&&progressRunning.stage, '解析运行中没有显示预计剩余时间或阶段');
  await page.waitForSelector('#event-import-preview.show');
  const progressComplete=await page.evaluate(()=>({percent:document.querySelector('#event-import-meter-percent')?.textContent,eta:document.querySelector('#event-import-meter-eta')?.textContent}));
  assert(progressComplete.percent==='100%'&&progressComplete.eta==='已完成','解析完成后进度条没有到100%');
  await page.click('#event-import-apply');
  await page.waitForSelector('#event-editor-modal.show');
  const eventAiImport = await page.evaluate(()=>({
    name:document.querySelector('#ev-name')?.value,
    organizer:document.querySelector('#ev-organizer')?.value,
    schedule:state.eventScheduleDraft?.[0]?.topic,
    model:document.querySelector('#event-ai-model')?.value,
    secretInDashboard:JSON.stringify(state.data).includes('qa-secret-key'),
    secretInLocal:[...Array(localStorage.length)].map((_,i)=>localStorage.getItem(localStorage.key(i))).some(x=>String(x).includes('qa-secret-key'))
  }));
  assert(eventAiImport.name === 'AI导入测试活动' && eventAiImport.organizer === '测试主办方', 'AI结果没有带入活动表单');
  assert(eventAiImport.schedule === '跨境物流趋势', 'AI日程没有带入活动表单');
  assert(eventAiImport.model === 'gpt-text-test', '文字模型选择异常');
  assert(!eventAiImport.secretInDashboard && !eventAiImport.secretInLocal, '未勾选记住时API Key进入了业务数据或长期存储');
  await page.click('#event-cancel');

  await page.click('#event-smart-import');
  await page.click('[data-event-import-source="file"]');
  await page.setInputFiles('#event-import-file',path.resolve(__dirname,'event-ai-fixture.pdf'));
  await page.click('#event-import-analyze');
  await page.waitForSelector('#event-import-preview.show');
  const pdfImport = await page.evaluate(()=>({
    source:document.querySelector('#event-import-source-label')?.textContent,
    extracted:document.querySelector('#event-import-original')?.textContent,
    message:document.querySelector('#event-import-message')?.textContent
  }));
  assert(pdfImport.source.includes('event-ai-fixture.pdf') && pdfImport.source.includes('1页'), 'PDF页数或文件名没有识别');
  assert(pdfImport.extracted.includes('Shenzhen logistics forum'), 'PDF文字提取失败');
  await page.click('#event-import-close');

  await page.click('#event-smart-import');
  await page.click('[data-event-import-source="file"]');
  await page.setInputFiles('#event-import-file',path.resolve(__dirname,'event-ai-fixture.png'));
  await page.click('#event-import-analyze');
  await page.waitForSelector('#event-import-preview.show');
  const imageImport = await page.evaluate(()=>({
    source:document.querySelector('#event-import-source-label')?.textContent,
    preview:document.querySelector('#event-import-image-preview')?.classList.contains('show'),
    multimodal:Array.isArray(window.__EVENT_AI_LAST_BODY?.messages?.[1]?.content),
    imageType:window.__EVENT_AI_LAST_BODY?.messages?.[1]?.content?.[1]?.type,
    hasDataUrl:String(window.__EVENT_AI_LAST_BODY?.messages?.[1]?.content?.[1]?.image_url?.url||'').startsWith('data:image/png;base64,')
  }));
  assert(imageImport.source.includes('event-ai-fixture.png') && imageImport.preview, '图片文件名或预览没有显示');
  assert(imageImport.multimodal && imageImport.imageType === 'image_url' && imageImport.hasDataUrl, '图片没有按多模态格式发送给模型');
  await page.click('#event-import-close');

  const pasteFixture=async(filePath,type,name)=>{
    const base64=fs.readFileSync(filePath).toString('base64');
    await page.evaluate(({base64,type,name})=>{
      const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),file=new File([bytes],name,{type}),transfer=new DataTransfer();
      transfer.items.add(file);
      document.querySelector('#event-import-paste-target').dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
    },{base64,type,name});
  };
  await page.click('#event-smart-import');
  await page.click('[data-event-import-source="file"]');
  await pasteFixture(path.resolve(__dirname,'event-ai-fixture.png'),'image/png','粘贴活动海报.png');
  const pastedImageReady=await page.evaluate(()=>({status:document.querySelector('#event-import-file-status')?.textContent,ready:document.querySelector('#event-import-file-status')?.classList.contains('ready')}));
  assert(pastedImageReady.ready&&pastedImageReady.status.includes('粘贴活动海报.png'),'剪贴板图片没有进入待解析状态');
  await page.click('#event-import-analyze');
  await page.waitForSelector('#event-import-preview.show');
  assert((await page.textContent('#event-import-source-label')).includes('粘贴活动海报.png'),'粘贴图片没有完成AI解析');
  await page.click('#event-import-close');

  await page.click('#event-smart-import');
  await page.click('[data-event-import-source="file"]');
  await pasteFixture(path.resolve(__dirname,'event-ai-fixture.pdf'),'application/pdf','粘贴活动手册.pdf');
  const pastedPdfReady=await page.evaluate(()=>({status:document.querySelector('#event-import-file-status')?.textContent,ready:document.querySelector('#event-import-file-status')?.classList.contains('ready')}));
  assert(pastedPdfReady.ready&&pastedPdfReady.status.includes('粘贴活动手册.pdf'),'剪贴板PDF没有进入待解析状态');
  await page.click('#event-import-analyze');
  await page.waitForSelector('#event-import-preview.show');
  const pastedPdf=await page.evaluate(()=>({source:document.querySelector('#event-import-source-label')?.textContent,text:document.querySelector('#event-import-original')?.textContent}));
  assert(pastedPdf.source.includes('粘贴活动手册.pdf')&&pastedPdf.text.includes('Shenzhen logistics forum'),'粘贴PDF没有完成文字提取和AI解析');
  await page.click('#event-import-close');

  await page.click('#event-smart-import');
  await page.click('[data-event-import-source="file"]');
  await page.setInputFiles('#event-import-file',path.resolve(__dirname,'event-library-irregular.csv'));
  await page.click('#event-import-analyze');
  await page.waitForSelector('#event-batch-preview.show');
  const batchPreview=await page.evaluate(()=>({summary:document.querySelector('#event-batch-summary')?.textContent,rows:document.querySelectorAll('#event-batch-rows tr').length,button:document.querySelector('#event-import-apply')?.textContent,prompt:String(window.__EVENT_AI_LAST_BODY?.messages?.[0]?.content||'')}));
  assert(batchPreview.rows===2&&batchPreview.summary.includes('新增2')&&batchPreview.button==='确认批量导入','不规范CSV没有生成正确的批量活动预览');
  assert(batchPreview.prompt.includes('活动数据表清洗助手'),'活动表格没有使用AI清洗提示词');
  await page.click('#event-import-apply');
  const batchSaved=await page.evaluate(()=>({a:state.data.event_library.find(x=>x.name==='华南跨境物流测试展'),b:state.data.event_library.find(x=>x.name==='美国供应链测试峰会')}));
  assert(batchSaved.a?.start_date==='2026-11-08'&&batchSaved.a?.source_system==='file'&&batchSaved.b?.city==='洛杉矶','批量活动没有正确写入活动库');
  await page.click('[data-event-section="list"]');
  await page.selectOption('#evl-range-mode','year');
  const eventYearRange=await page.evaluate(()=>({
    range:resolvedRangeState(state.eventUi,{anchor:eventRangeAnchorMonth()}),
    names:[...document.querySelectorAll('#event-list tbody .event-name')].map(x=>x.textContent.trim()),
    overlap:eventMonthRangeOK({start_date:'2026-10-30',end_date:'2026-11-02'},{rangeMode:'custom',rangeStart:'2026-11',rangeEnd:'2026-11'}),
    outside:eventMonthRangeOK({start_date:'2026-12-01',end_date:'2026-12-03'},{rangeMode:'custom',rangeStart:'2026-11',rangeEnd:'2026-11'})
  }));
  assert(eventYearRange.range.start==='2026-01'&&eventYearRange.range.end==='2026-12','活动列表年份选择没有覆盖完整年度');
  assert(eventYearRange.names.includes('华南跨境物流测试展')&&eventYearRange.names.includes('美国供应链测试峰会'),'活动列表没有按年份显示当年活动');
  assert(eventYearRange.overlap&&!eventYearRange.outside,'跨月活动的时间重叠判断错误');
  await page.click('#eventf-clear');

  await page.click('#event-smart-import');
  await page.click('[data-event-import-source="url"]');
  await page.fill('#event-import-url','https://event.example/activity');
  await page.click('#event-import-analyze');
  await page.waitForSelector('#event-import-preview.show');
  const urlImport = await page.evaluate(()=>({source:document.querySelector('#event-import-source-label')?.textContent,extracted:document.querySelector('#event-import-original')?.textContent}));
  assert(urlImport.source === 'https://event.example/activity' && urlImport.extracted.includes('Shenzhen Event URL Fixture'), '网址正文读取失败');
  await page.click('#event-import-close');

  await page.click('#event-smart-import');
  await page.evaluate(()=>{
    window.MARKET_FEISHU_CONFIG={endpoint:'https://worker.example/feishu/import'};
    window.__EVENT_FEISHU_MOCK_FETCH=async(_url,options)=>{window.__EVENT_FEISHU_LAST_BODY=JSON.parse(options.body);return {ok:true,json:async()=>({records:[{record_id:'rec1',fields:{活动名称:'飞书活动测试',开始日期:'2026-11-08',主办方:'测试协会'}}]})};};
  });
  await page.fill('#event-import-url','https://lcnhyai740n4.feishu.cn/base/IbJVbX29nazzUXsPrIscJ7lznVf?table=tblqswB7kP2rfdAw&view=vew3mE715Y');
  const feishuDetect=await page.evaluate(()=>({show:document.querySelector('#event-feishu-detect')?.classList.contains('show'),button:document.querySelector('#event-import-read-url')?.textContent,state:document.querySelector('#event-feishu-state')?.textContent,meta:document.querySelector('#event-feishu-meta')?.textContent,searchDisplay:document.querySelector('#event-import-search-url')?.style.display}));
  assert(feishuDetect.show&&feishuDetect.button==='读取飞书表格'&&feishuDetect.state==='云端连接已配置'&&feishuDetect.meta.includes('tblqswB7kP2rfdAw')&&feishuDetect.searchDisplay==='none','飞书链接没有被正确识别或分流');
  await page.click('#event-import-read-url');
  await page.waitForFunction(()=>document.querySelector('#event-import-message')?.textContent.includes('飞书表格读取成功'));
  const feishuRead=await page.evaluate(()=>({body:window.__EVENT_FEISHU_LAST_BODY,label:window.eventAiImportTest.parseFeishuUrl(document.querySelector('#event-import-url').value),fallback:document.querySelector('#event-url-fallback')?.classList.contains('show')}));
  assert(feishuRead.body.app_token==='IbJVbX29nazzUXsPrIscJ7lznVf'&&feishuRead.body.table_id==='tblqswB7kP2rfdAw'&&feishuRead.body.view_id==='vew3mE715Y'&&!feishuRead.fallback,'飞书接口请求参数不正确或误触发普通网址兜底');
  await page.click('#event-import-close');

  await page.click('#event-smart-import');
  await page.fill('#event-import-url','https://blocked.example/activity');
  await page.click('#event-import-read-url');
  await page.waitForFunction(()=>document.querySelector('#event-import-message')?.classList.contains('bad'));
  const blockedUrl=await page.evaluate(()=>({message:document.querySelector('#event-import-message')?.textContent,fallback:document.querySelector('#event-url-fallback')?.classList.contains('show'),actions:[...document.querySelectorAll('#event-url-fallback [data-event-url-fallback]')].map(x=>x.dataset.eventUrlFallback),searchButton:!!document.querySelector('#event-import-search-url')}));
  assert(blockedUrl.message.includes('替代方案')&&blockedUrl.fallback, '网址跨域或读取失败时没有显示兜底面板');
  assert(['search','text','file'].every(x=>blockedUrl.actions.includes(x))&&blockedUrl.searchButton, '网址读取失败后的AI搜索、正文或上传内容入口不完整');
  await page.click('#event-import-analyze');
  await page.waitForSelector('#event-import-preview.show');
  const urlFallbackSearch=await page.evaluate(()=>({label:document.querySelector('#event-import-source-label')?.textContent,query:window.__EVENT_AI_LAST_SEARCH_BODY?.input,sourceCount:document.querySelectorAll('#event-import-sources a').length,website:document.querySelector('[data-event-import-field="website"]')?.closest('.event-import-field')?.querySelector('.value')?.textContent}));
  assert(urlFallbackSearch.label.includes('AI搜索兜底')&&urlFallbackSearch.query.includes('https://blocked.example/activity'), '网址直读失败后没有自动切换AI联网搜索');
  assert(urlFallbackSearch.sourceCount===1&&urlFallbackSearch.website==='https://blocked.example/activity', 'AI兜底结果没有保留来源或原始网址');
  await page.click('#event-import-close');

  const cascadeFixture=await page.evaluate(()=>{
    const t1=state.data.channels.tier1.find(x=>x.active!==false), t2=state.data.channels.tier2.find(x=>x.active!==false&&x.tier1_id===t1?.id), t3=state.data.activities.find(x=>!isActivityLeaf(x)&&x.active!==false&&x.tier2_id===t2?.id);
    const t4={id:'QA-EVENT-T4',tier3_code:t3.code,name:'QA四级渠道',active:true,order:999}; state.data.channels.tier4.push(t4);
    return {t1:t1.id,t2:t2.id,t3:t3.code,t4:t4.id,t1Name:t1.name,t2Name:t2.name,t3Name:t3.name};
  });
  await page.click('#event-add');
  await page.fill('#ev-name','深圳测试物流展');
  await page.click('#ev-ai-search');
  await page.waitForSelector('#event-import-preview.show');
  const aiSearchPreview=await page.evaluate(()=>({sourceCount:document.querySelectorAll('#event-import-sources a').length,sourceText:document.querySelector('#event-import-sources')?.textContent,tool:window.__EVENT_AI_LAST_SEARCH_BODY?.tools?.[0]?.type}));
  assert(aiSearchPreview.sourceCount===1&&aiSearchPreview.sourceText.includes('活动官网'),'AI搜索结果没有显示来源链接');
  assert(aiSearchPreview.tool==='web_search','AI搜索请求没有携带Web Search工具');
  await page.click('#event-import-apply');
  await page.waitForSelector('#event-editor-modal.show');
  const aiSearchApplied=await page.evaluate(()=>({organizer:document.querySelector('#ev-organizer')?.value,source:document.querySelector('#ev-source')?.value,attachments:document.querySelector('#ev-attachments')?.value}));
  assert(aiSearchApplied.organizer==='搜索主办方'&&aiSearchApplied.source==='https://source.example/event','AI搜索字段没有补全当前活动表单');
  assert(aiSearchApplied.attachments.includes('https://source.example/event'),'AI搜索来源没有写入资料附件');
  await page.click('[data-entry-form-tab="step-4"]');
  assert(await page.isDisabled('#ev-channel-tier2') && await page.isDisabled('#ev-channel-tier3') && await page.isDisabled('#ev-channel-tier4'), '父级未选时下级渠道没有禁用');
  await page.selectOption('#ev-channel-tier1',cascadeFixture.t1);
  assert(!await page.isDisabled('#ev-channel-tier2'), '选择一级后没有解锁二级渠道');
  await page.selectOption('#ev-channel-tier2',cascadeFixture.t2);
  assert(!await page.isDisabled('#ev-channel-tier3'), '选择二级后没有解锁三级渠道');
  await page.selectOption('#ev-channel-tier3',cascadeFixture.t3);
  assert(!await page.isDisabled('#ev-channel-tier4'), '选择三级后没有解锁四级渠道');
  await page.selectOption('#ev-channel-tier4',cascadeFixture.t4);
  await page.click('#ev-channel-add');
  assert(await page.locator('#ev-channel-checks input:checked[value="T4:QA-EVENT-T4"]').count()===1, '四级渠道没有加入关联列表');
  await page.click('[data-entry-form-tab="step-1"]');
  await page.fill('#ev-name','QA市场活动');
  await page.fill('#ev-start','2026-09-23');
  await page.fill('#ev-end','2026-09-25');
  await page.fill('#ev-organizer','QA主办方');
  await page.click('[data-entry-form-tab="step-2"]');
  await page.selectOption('#ev-status','待审批');
  await page.selectOption('#ev-grade','A');
  await page.fill('#ev-score-match','88');
  await page.fill('#ev-score-lead','80');
  await page.fill('#ev-score-brand','76');
  await page.fill('#ev-score-resource','70');
  await page.fill('#ev-score-cost','72');
  await page.click('[data-entry-form-tab="step-3"]');
  await page.selectOption('#ev-participation','办展');
  await page.click('[data-entry-form-tab="step-5"]');
  await page.click('#ev-add-schedule');
  await page.fill('[data-ev-schedule="0"][data-key="topic"]','美国清关合规');
  await page.click('#ev-add-history');
  await page.fill('[data-ev-history="0"][data-key="edition"]','2025届');
  await page.fill('[data-ev-history="0"][data-key="our_leads"]','410');
  await page.click('#ev-add-task');
  await page.fill('[data-ev-task="0"][data-key="title"]','确认展位物料清单');
  await page.fill('[data-ev-task="0"][data-key="due_date"]','2026-09-20');
  await page.fill('[data-ev-task="0"][data-key="owner"]','QA负责人');
  await page.click('#event-save');
  await page.waitForSelector('#event-detail-modal.show');
  const eventLibrary = await page.evaluate(()=>{const qa=state.data.event_library.find(x=>x.name==='QA市场活动');return {
    count:state.data.event_library.length,
    names:state.data.event_library.map(x=>x.name),
    score:eventScore(qa),
    schedule:qa?.schedule?.[0]?.topic,
    history:qa?.history?.[0]?.our_leads,
    task:qa?.tasks?.[0]?.title,
    tabs:document.querySelectorAll('[data-event-tab]').length,
    channelRecords:state.data.activities.length,
    channelCode:qa?.channel_codes?.[0],
    channelLabel:eventChannelLabel(qa?.channel_codes?.[0])
  }});
  assert(eventLibrary.count === desktop.eventLibraryCount+3, `活动库保存失败（实际 ${eventLibrary.count} 条：${eventLibrary.names.join('、')}）`);
  assert(eventLibrary.score === 80, '活动评分计算异常');
  assert(eventLibrary.schedule === '美国清关合规', '活动日程保存失败');
  assert(eventLibrary.history === 410, '历届效果保存失败');
  assert(eventLibrary.task === '确认展位物料清单', '活动筹备任务保存失败');
  assert(eventLibrary.tabs === 8, '活动详情页签缺失');
  assert(eventLibrary.channelRecords === 44, '活动库操作影响了市场渠道记录');
  assert(eventLibrary.channelCode === 'T4:QA-EVENT-T4' && eventLibrary.channelLabel.includes('QA四级渠道'), '四级渠道关联保存或标签异常');
  await page.evaluate(()=>{ const ev=state.data.event_library.find(x=>x.name==='QA市场活动'); ev.organizer=''; ev.website=''; ev.scale.exhibitors=null; persist('QA准备AI补齐'); openEventDetail(ev.id); });
  const enrichEntry=await page.evaluate(()=>({label:document.querySelector('#event-detail-ai-complete')?.textContent,visible:!!document.querySelector('#event-detail-ai-complete')}));
  assert(enrichEntry.visible&&enrichEntry.label.includes('缺'), '活动详情页没有显示AI补齐资料入口或缺失项数量');
  await page.click('#event-detail-ai-complete');
  await page.waitForSelector('#event-import-preview.show');
  const enrichPreview=await page.evaluate(()=>({
    title:document.querySelector('#event-import-title')?.textContent,
    apply:document.querySelector('#event-import-apply')?.textContent,
    organizerChecked:document.querySelector('[data-event-import-field="organizer"]')?.checked,
    nameDisabled:document.querySelector('[data-event-import-field="name"]')?.disabled,
    stateText:document.querySelector('[data-event-import-field="name"]')?.closest('.event-import-field')?.textContent,
    query:window.__EVENT_AI_LAST_SEARCH_BODY?.input
  }));
  assert(enrichPreview.title==='AI补齐活动资料'&&enrichPreview.apply==='确认补齐当前活动','AI补齐流程标题或确认动作不清楚');
  assert(enrichPreview.organizerChecked&&enrichPreview.nameDisabled&&enrichPreview.stateText.includes('不覆盖'),'AI补齐没有区分空白字段和已有字段');
  assert(enrichPreview.query.includes('QA市场活动')&&enrichPreview.query.includes('2026'),'AI补齐搜索没有带入当前活动名称和年份');
  await page.click('#event-import-apply');
  await page.waitForSelector('#event-detail-modal.show');
  const enriched=await page.evaluate(()=>{const ev=state.data.event_library.find(x=>x.name==='QA市场活动');return {name:ev.name,organizer:ev.organizer,website:ev.website,exhibitors:ev.scale.exhibitors,schedule:ev.schedule?.[0]?.topic,attachments:ev.attachments,fields:ev.ai_enriched_fields};});
  assert(enriched.name==='QA市场活动','AI补齐覆盖了已有活动名称');
  assert(enriched.organizer==='搜索主办方'&&enriched.website==='https://source.example/event'&&enriched.exhibitors===1200,'AI补齐没有写入空白基本信息或规模字段');
  assert(enriched.schedule==='美国清关合规','AI补齐覆盖了已有日程');
  assert(enriched.attachments.includes('https://source.example/event')&&enriched.fields.includes('organizer'),'AI补齐没有保存来源或补齐记录');
  await page.click('#event-detail-edit');
  assert(await page.locator('#ev-channel-checks input:checked[value="T4:QA-EVENT-T4"]').count()===1, '重新编辑时四级渠道没有回显');
  await page.click('#event-cancel');

  await page.evaluate(()=>{ state.eventUi.calendarMonth='2026-09'; renderEventLibrary(); });
  await page.click('[data-event-section="calendar"]');
  const eventCalendar=await page.evaluate(()=>({title:document.querySelector('#event-calendar-title')?.textContent,chips:[...document.querySelectorAll('#event-calendar-grid .event-calendar-chip')].map(x=>x.textContent)}));
  assert(eventCalendar.title==='2026年9月'&&eventCalendar.chips.some(x=>x.includes('QA市场活动')), '活动日历未显示活动');
  assert(eventCalendar.chips.some(x=>x.includes('确认展位物料清单')), '活动日历未显示任务截止');
  await page.click('[data-event-section="tasks"]');
  assert(await page.locator('#event-task-list [data-event-task-toggle]').count()===1, '待办页面未显示可完成的筹备任务');
  await page.click('#event-task-list [data-event-task-toggle]');
  await page.waitForTimeout(80);
  const eventTaskStatus=await page.evaluate(()=>state.data.event_library.find(x=>x.name==='QA市场活动')?.tasks?.[0]?.status);
  assert(eventTaskStatus==='done', '待办完成状态未回写活动档案');

  const eventPackage=await page.evaluate(()=>{
    const payload=moduleExportPayload(state.data,['event_library']);
    return {type:payload.package_type,version:payload.version,count:payload.event_library?.length,modules:dataModules(state.data).map(x=>x.id)};
  });
  assert(eventPackage.type==='marketing-event-library'&&eventPackage.version==='v1'&&eventPackage.count===desktop.eventLibraryCount+3, '活动库独立数据包格式异常');
  assert(eventPackage.modules.includes('event_library')&&eventPackage.modules.includes('design_requests')&&eventPackage.modules.includes('performance_management')&&eventPackage.modules.includes('ai_insights')&&!eventPackage.modules.includes('meta'), '导入导出模块清单未按业务分组补齐');
  await page.click('#apple-system-trigger');
  await page.click('#btn-export');
  await page.waitForSelector('.modal-overlay');
  const exportDefaults=await page.evaluate(()=>({title:document.querySelector('.modal-overlay h3')?.textContent,checked:[...document.querySelectorAll('.modal-overlay input:checked')].map(x=>x.dataset.moduleId)}));
  assert(exportDefaults.title==='导出活动库数据包'&&exportDefaults.checked.length===1&&exportDefaults.checked[0]==='event_library', '活动库导出弹窗未默认单选活动库');
  await page.locator('.modal-overlay button').filter({hasText:'取消'}).click();

  const beforeEventImport=await page.evaluate(()=>({activities:state.data.activities.length,leads:state.data.leads.length,customers:state.data.customers.length}));
  const importEventPackage={package_type:'marketing-event-library',version:'v1',exported_at:'2026-07-13T10:00:00.000Z',event_library:[{id:'QA-IMPORTED-EVENT',name:'QA独立活动库包',start_date:'2026-12-01',end_date:'2026-12-02',status:'已收集',tasks:[],schedule:[],history:[],channel_codes:[],scores:{}}]};
  await page.setInputFiles('#file-input',{name:'marketing-event-library-2026-07-13.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(importEventPackage))});
  await page.waitForSelector('.modal-overlay');
  const importDialog=await page.evaluate(()=>({title:document.querySelector('.modal-overlay h3')?.textContent,message:document.querySelector('.modal-overlay p')?.textContent,modules:[...document.querySelectorAll('.modal-overlay input')].map(x=>x.dataset.moduleId)}));
  assert(importDialog.title==='导入活动库数据包'&&importDialog.message.includes('不影响渠道、线索、客户、营业额和曝光数据')&&importDialog.modules.join(',')==='event_library', '活动库数据包导入提示或模块识别异常');
  await page.locator('.modal-overlay button').filter({hasText:'确认'}).click();
  await page.waitForTimeout(100);
  const afterEventImport=await page.evaluate(()=>({name:state.data.event_library[0]?.name,activities:state.data.activities.length,leads:state.data.leads.length,customers:state.data.customers.length}));
  assert(afterEventImport.name==='QA独立活动库包', '独立活动库数据包未导入');
  assert(afterEventImport.activities===beforeEventImport.activities&&afterEventImport.leads===beforeEventImport.leads&&afterEventImport.customers===beforeEventImport.customers, '活动库独立导入影响了其他看板数据');

  const customerChannelStatus = await page.evaluate(()=>{
    const m = maps();
    const tier2 = state.data.channels.tier2.find(t2=>t2.active !== false && m.t1[t2.tier1_id]?.active !== false);
    const normal = {tier2_id:tier2?.id || null, channel_tags:[], activity_codes:[]};
    const historical = {...normal, channel_category:'旧二级标签', channel_tags:['QA-历史渠道']};
    const issue = {id:'QA-CHANNEL-ISSUE', name:'QA 渠道异常客户', short:'QA异常', sign_date:'2026-02-01', tier2_id:null, activity_codes:[], channel_tags:['QA-仍在使用旧渠道']};
    const otherActivity = state.data.activities.find(a=>!a.tier3_parent_code && a.tier2_id && a.tier2_id !== tier2?.id);
    const mismatch = {...normal, activity_codes:otherActivity ? [otherActivity.code] : []};
    state.data.customers.push(issue);
    state.listUi.customer = defaultListUi().customer;
    renderAll();
    return {
      normalIssues:customerChannelIssueDetails(normal, maps()).length,
      historicalIssues:customerChannelIssueDetails(historical, maps()).length,
      issueDetails:customerChannelIssueDetails(issue, maps()).map(x=>x.detail),
      mismatchDetails:customerChannelIssueDetails(mismatch, maps()).map(x=>x.detail),
      statusFilter:!!document.querySelector('#cf-channel-status'),
      formAlert:!!document.querySelector('#c-channel-issues')
    };
  });
  assert(customerChannelStatus.normalIssues === 0, '正常客户被误判为渠道异常');
  assert(customerChannelStatus.historicalIssues === 0, '已归入当前渠道的历史留痕被误判为异常');
  assert(customerChannelStatus.issueDetails.some(x=>x.includes('仍在使用旧渠道')), '仍在使用旧渠道标签的客户未识别');
  assert(customerChannelStatus.mismatchDetails.some(x=>x.includes('不一致')), '客户渠道存在但归属错挂时未标记异常');
  assert(customerChannelStatus.statusFilter && customerChannelStatus.formAlert, '客户渠道异常筛选或编辑提示缺失');

  const exposureUpsert = await page.evaluate(()=>{
    const originalRows = state.data.exposures;
    const originalChannels = state.data.exposure_channels;
    state.data.exposure_channels = [{id:'QA-CH',name:'测试渠道',region:'国内',type:'图文',active:true,order:1}];
    state.data.exposures = [{id:'QA-JUN',date:'2026-06-30',month:'2026-06',channel_id:'QA-CH',posts:1,reads:100,images:1,interactions:10,follower_gain:2,note:'保留备注'}];
    const batch = [
      {id:'IMPORT-JUN',date:'2026-06-30',month:'2026-06',channel_id:'QA-CH',posts:1,reads:100,images:1,interactions:10,follower_gain:2,note:null,_new_channel:null},
      {id:'IMPORT-JUL',date:'2026-07-07',month:'2026-07',channel_id:'QA-CH',posts:2,reads:200,images:2,interactions:20,follower_gain:3,note:null,_new_channel:null}
    ];
    const first = commitExposureImport(batch.map(x=>({...x})));
    const second = commitExposureImport(batch.map(x=>({...x})));
    const result = {
      first,second,
      rows:state.data.exposures.length,
      juneReads:state.data.exposures.find(x=>x.date==='2026-06-30')?.reads,
      julyReads:state.data.exposures.find(x=>x.date==='2026-07-07')?.reads,
      juneId:state.data.exposures.find(x=>x.date==='2026-06-30')?.id,
      juneNote:state.data.exposures.find(x=>x.date==='2026-06-30')?.note
    };
    state.data.exposures = originalRows;
    state.data.exposure_channels = originalChannels;
    return result;
  });
  assert(exposureUpsert.rows === 2, '重复曝光导入产生了额外记录');
  assert(exposureUpsert.juneReads === 100 && exposureUpsert.julyReads === 200, '重复曝光导入仍在叠加数值');
  assert(exposureUpsert.juneId === 'QA-JUN', '覆盖更新没有保留原记录 ID');
  assert(exposureUpsert.juneNote === '保留备注', '覆盖更新清除了已有备注');

  await page.evaluate(()=>showView('entry-exp'));
  await page.click('#view-entry-exp [data-entry-view-mode="analysis"]');
  await page.click('[data-exposure-analysis-mode="detail"]');
  await page.evaluate(()=>{
    window.__qaExposureRegionBackup = {
      exposures:state.data.exposures,
      filters:{expRegion:state.filters.expRegion,expChannel:state.filters.expChannel,expRangeMode:state.filters.expRangeMode,expRangeStart:state.filters.expRangeStart,expRangeEnd:state.filters.expRangeEnd,expWeek:state.filters.expWeek},
      ui:{...state.exposureRegionUi}
    };
    state.data.exposures = [
      {id:'QA-REG-CN-PREV',date:'2026-06-10',month:'2026-06',week:'2026-W24',channel_id:'QA-CN',region:'国内',type:'图文',posts:10,reads:100,interactions:20,follower_gain:5},
      {id:'QA-REG-CN-CUR',date:'2026-07-10',month:'2026-07',week:'2026-W28',channel_id:'QA-CN',region:'国内',type:'图文',posts:20,reads:200,interactions:40,follower_gain:10},
      {id:'QA-REG-EN-PREV',date:'2026-06-12',month:'2026-06',week:'2026-W24',channel_id:'QA-EN',region:'国外',type:'视频',posts:10,reads:100,interactions:10,follower_gain:4},
      {id:'QA-REG-EN-CUR',date:'2026-07-12',month:'2026-07',week:'2026-W28',channel_id:'QA-EN',region:'国外',type:'视频',posts:5,reads:50,interactions:5,follower_gain:2}
    ];
    state.filters.expRegion='all'; state.filters.expChannel='all'; state.filters.expRangeMode='all'; state.filters.expRangeStart=''; state.filters.expRangeEnd=''; state.filters.expWeek='all';
    state.exposureRegionUi={dateMode:'follow',dateStart:'',dateEnd:''};
    renderExposureEntryControls(); renderExposureRegionTable();
  });
  await page.selectOption('#expr-date-mode','custom');
  await page.fill('#expr-date-start','2026-07-01');
  await page.dispatchEvent('#expr-date-start','change');
  await page.fill('#expr-date-end','2026-07-31');
  await page.dispatchEvent('#expr-date-end','change');
  await page.waitForTimeout(80);
  const exposureRegionCompare = await page.evaluate(()=>({
    mode:document.querySelector('#expr-date-mode')?.value,
    start:document.querySelector('#expr-date-start')?.value,
    end:document.querySelector('#expr-date-end')?.value,
    note:document.querySelector('#expr-range-note')?.textContent,
    domestic:document.querySelector('[data-exp-region-row="国内"]')?.textContent.replace(/\s+/g,' ').trim(),
    overseas:document.querySelector('[data-exp-region-row="国外"]')?.textContent.replace(/\s+/g,' ').trim(),
    total:document.querySelector('#exp-region-table tfoot')?.textContent.replace(/\s+/g,' ').trim()
  }));
  assert(exposureRegionCompare.mode==='custom' && exposureRegionCompare.start==='2026-07-01' && exposureRegionCompare.end==='2026-07-31', '区域对比自定义日期范围未生效');
  assert(exposureRegionCompare.note.includes('2026-06-01 至 2026-06-30'), '区域对比没有显示等长上一周期');
  assert((exposureRegionCompare.domestic.match(/▲ \+100\.0%/g)||[]).length===4, '国内区域四项指标未显示较上期增长百分比');
  assert((exposureRegionCompare.overseas.match(/▼ -50\.0%/g)||[]).length===4, '国外区域四项指标未显示较上期下降百分比');
  assert(exposureRegionCompare.total.includes('▲ +50.0%'), '区域汇总未显示较上期增减百分比');
  await page.click('#expr-date-reset');
  assert(await page.inputValue('#expr-date-mode')==='year', '区域对比恢复当前年份操作失效');
  await page.evaluate(()=>{
    const backup=window.__qaExposureRegionBackup;
    state.data.exposures=backup.exposures;
    Object.assign(state.filters,backup.filters);
    state.exposureRegionUi=backup.ui;
    renderAll();
  });

  await activateNavigation(page,'channels');
  await page.evaluate(()=>{
    state.data.meta = state.data.meta || {};
    state.data.meta.deleted_channel_labels = state.data.meta.deleted_channel_labels || [];
    state.data.meta.deleted_channel_labels.unshift({
      key:'tier2:QA-DELETED-CHANNEL',
      type:'tier2',
      id:'QA-DELETED-CHANNEL',
      name:'QA待清除渠道',
      reason:'QA回归测试',
      deleted_at:new Date().toISOString(),
      snapshot:{id:'QA-DELETED-CHANNEL',tier1_id:'T1-MEDIA',name:'QA待清除渠道',order:999,active:false}
    });
    const ui = channelManagerUi();
    ui.section = 'hierarchy';
    ui.status = 'inactive';
    ui.q = 'QA待清除渠道';
    ui.selectedIssueKey = null;
    renderChannelEditor();
  });
  const deletedHistoryBefore = await page.evaluate(()=>state.data.meta.deleted_channel_labels.filter(x=>x.key==='tier2:QA-DELETED-CHANNEL').length);
  const purgeButton = page.locator('[data-issue-purge]').filter({hasText:'永久清除'}).first();
  assert(await purgeButton.count() === 1, '历史删除标签没有提供可直接点击的永久清除按钮');
  page.once('dialog', dialog=>dialog.accept());
  await purgeButton.click();
  await page.waitForTimeout(80);
  const deletedHistoryAfter = await page.evaluate(()=>state.data.meta.deleted_channel_labels.filter(x=>x.key==='tier2:QA-DELETED-CHANNEL').length);
  assert(deletedHistoryBefore===1 && deletedHistoryAfter===0, '历史删除标签点击永久清除后仍未删除');

  await page.click('[data-channel-workspace="media"]');
  await page.waitForSelector('#exp-channel-mgr.active');
  await page.click('[data-exp-media-stat="overseas"]');
  await page.waitForTimeout(450);
  const mediaRegionNavigation = await page.evaluate(()=>{
    const selected = state.data.exposure_channels.find(channel=>channel.id===exposureMediaManagerUi().selectedId);
    const section = document.querySelector('[data-exp-region-section="overseas"]');
    const rect = section?.getBoundingClientRect();
    return {
      focusRegion:exposureMediaManagerUi().focusRegion,
      selectedRegion:selected?.region,
      statActive:document.querySelector('[data-exp-media-stat="overseas"]')?.classList.contains('active'),
      sectionExpanded:section ? !section.classList.contains('collapsed') : false,
      sectionVisible:rect ? rect.top < innerHeight && rect.bottom > 0 : false
    };
  });
  assert(mediaRegionNavigation.focusRegion==='overseas' && mediaRegionNavigation.selectedRegion==='国外' && mediaRegionNavigation.statActive && mediaRegionNavigation.sectionExpanded && mediaRegionNavigation.sectionVisible, '媒体区域统计块点击后没有定位、展开并选中对应渠道');
  const externalBefore = await page.evaluate(()=>state.data.exposure_channels.filter(x=>x.region==='外部曝光').length);
  await page.click('[data-add-exp-ch="external"]');
  await page.waitForTimeout(80);
  const externalCreation = await page.evaluate(()=>{
    const channels = state.data.exposure_channels.filter(x=>x.region==='外部曝光');
    const latest = channels.slice().sort((a,b)=>(b.order||0)-(a.order||0))[0];
    const input = latest ? document.querySelector(`[data-exp-ch-name="${CSS.escape(latest.id)}"]`) : null;
    return {count:channels.length,id:latest?.id,name:latest?.name,inputValue:input?.value,focused:document.activeElement===input};
  });
  assert(externalCreation.count===externalBefore+1 && externalCreation.id && externalCreation.inputValue===externalCreation.name, '外部曝光渠道未成功新增或未进入可编辑状态');
  await page.click(`[data-exp-add-content="${externalCreation.id}"]`);
  await page.waitForTimeout(80);
  const exposurePrefill = await page.evaluate(()=>({
    active:document.querySelector('#view-entry-exp')?.classList.contains('active'),
    region:document.querySelector('#ex-region')?.value,
    channel:document.querySelector('#ex-channel')?.value,
    dateFocused:document.activeElement?.id==='ex-date'
  }));
  assert(exposurePrefill.active && exposurePrefill.region==='外部曝光' && exposurePrefill.channel===externalCreation.id, '从外部曝光渠道进入新增内容时未正确带入区域和渠道');
  await page.click('#view-entry-exp [data-entry-form-tab="performance"]');
  const exposureTabSwitch = await page.evaluate(()=>({
    active:document.querySelector('#view-entry-exp [data-entry-form-tab="performance"]')?.getAttribute('aria-selected'),
    readsVisible:!!document.querySelector('#ex-reads')?.offsetParent,
    dateVisible:!!document.querySelector('#ex-date')?.offsetParent
  }));
  assert(exposureTabSwitch.active==='true'&&exposureTabSwitch.readsVisible&&!exposureTabSwitch.dateVisible, '品牌曝光分段标签没有正确切换字段');
  await page.click('#view-entry-exp [data-entry-form-tab="publish"]');

  await page.evaluate(()=>showView('entry-lead'));
  await page.click('#view-entry-lead [data-entry-view-mode="editor"]');
  await page.click('[data-entry-form-tab="followup"]');
  await page.waitForSelector('#l-opportunity');
  await page.selectOption('#l-opportunity','yes');
  assert(await page.inputValue('#l-status') === 'opportunity', '商机选择没有同步线索状态');
  await page.selectOption('#l-opportunity','no');
  assert(await page.inputValue('#l-status') !== 'opportunity', '取消商机后状态仍为商机');
  assert(await page.locator('#l-next').count() === 0, '已取消的下次跟进字段仍存在');

  await page.evaluate(()=>showView('entry-cust'));
  await page.click('#view-entry-cust [data-entry-view-mode="editor"]');
  await page.fill('#c-name','');
  await page.click('#view-entry-cust [data-entry-form-tab="products"]');
  await page.click('#c-save');
  await page.waitForTimeout(80);
  const customerValidationTab = await page.evaluate(()=>({
    active:document.querySelector('#view-entry-cust [data-entry-form-tab="profile"]')?.getAttribute('aria-selected'),
    focused:document.activeElement?.id
  }));
  assert(customerValidationTab.active==='true'&&customerValidationTab.focused==='c-name', '客户表单校验没有自动返回缺失字段所在分区');
  await page.click('#view-entry-cust [data-entry-view-mode="list"]');
  await page.click('#view-entry-cust .entry-list-more-toggle');
  await page.selectOption('#cf-channel-status','issue');
  assert(await page.locator('#cust-list tr[data-cust-row="QA-CHANNEL-ISSUE"].customer-channel-issue-row').count() === 1, '客户渠道异常筛选或行标记失效');
  await page.setViewportSize({width:867,height:1046});
  await page.click('#cust-list .col-menu-btn');
  await page.waitForSelector('body > .col-menu-pop.portal-open');
  const customerColumnMenu = await page.evaluate(()=>{
    const button=document.querySelector('#cust-list .col-menu-btn');
    const pop=document.querySelector('body > .col-menu-pop.portal-open');
    const rect=pop?.getBoundingClientRect();
    return {
      icon:button?.querySelector('svg')?.getAttribute('data-lucide'),
      emoji:button?.textContent?.includes('👁'),
      expanded:button?.getAttribute('aria-expanded'),
      parent:pop?.parentElement===document.body,
      inViewport:!!rect&&rect.left>=8&&rect.right<=innerWidth-8&&rect.top>=8&&rect.bottom<=innerHeight-8,
      rect:rect?{left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,width:rect.width,height:rect.height,viewport:[innerWidth,innerHeight]}:null,
      options:pop?.querySelectorAll('[data-col-toggle]').length||0
    };
  });
  assert(customerColumnMenu.icon==='columns-3'&&!customerColumnMenu.emoji, '客户列表列管理仍使用异常 Emoji 图标');
  assert(customerColumnMenu.expanded==='true'&&customerColumnMenu.parent&&customerColumnMenu.inViewport&&customerColumnMenu.options>3, '客户列表列管理菜单未打开、被表格裁切或超出视口: '+JSON.stringify(customerColumnMenu));
  await page.click('body > .col-menu-pop [data-col-index="4"]');
  assert(await page.locator('#cust-list thead th:nth-child(5)').evaluate(el=>getComputedStyle(el).display)==='none', '客户列表隐藏列操作未生效');
  await page.click('body > .col-menu-pop [data-col-index="4"]');
  assert(await page.locator('#cust-list thead th:nth-child(5)').evaluate(el=>getComputedStyle(el).display)!=='none', '客户列表恢复显示列操作未生效');
  await page.click('body > .col-menu-pop [data-col-show-all]');
  await page.keyboard.press('Escape');
  assert(await page.locator('body > .col-menu-pop.portal-open').count()===0&&await page.locator('#cust-list .col-menu-btn').getAttribute('aria-expanded')==='false', '客户列表列管理菜单未正确关闭或状态未复位');
  await page.setViewportSize({width:1237,height:1046});
  await page.click('#cust-list tr[data-cust-row="QA-CHANNEL-ISSUE"]');
  assert(await page.locator('#c-channel-issues:not([hidden])').count() === 1, '编辑异常客户时未显示渠道提示');

  const eventLibraryMerge = await page.evaluate(()=>{
    const current=[{id:'LOCAL-1',name:'合并测试活动',start_date:'2026-08-01',city:'',owner:'吴涛',scale:{area:12000,exhibitors:null,visitors:18000},tasks:[{id:'T-1',title:'保留任务'}]}];
    const incoming=[
      {id:'NTN-1',source_system:'notion',source_record_id:'NTN-RECORD-1',name:'合并测试活动',start_date:'2026-08-01',city:'深圳',owner:'Notion负责人',scale:{area:99999,exhibitors:360,visitors:99999,professional_pct:78}},
      {id:'NTN-2',source_system:'notion',source_record_id:'NTN-RECORD-2',name:'新增测试活动',start_date:'2026-09-01',city:'广州'}
    ];
    const result=mergeEventLibrary(current,incoming), first=result.events.find(x=>x.name==='合并测试活动');
    return {count:result.events.length,stats:result.stats,city:first.city,owner:first.owner,task:first.tasks?.[0]?.title,sourceRecord:first.source_record_id,scale:first.scale};
  });
  assert(eventLibraryMerge.count===2&&eventLibraryMerge.stats.added===1&&eventLibraryMerge.stats.updated===1,'活动库安全合并数量异常');
  assert(eventLibraryMerge.city==='深圳'&&eventLibraryMerge.owner==='吴涛'&&eventLibraryMerge.task==='保留任务'&&eventLibraryMerge.sourceRecord==='NTN-RECORD-1'&&eventLibraryMerge.scale.area===12000&&eventLibraryMerge.scale.visitors===18000&&eventLibraryMerge.scale.exhibitors===360&&eventLibraryMerge.scale.professional_pct===78,'活动库安全合并覆盖了已有内容或未补充嵌套空字段');

  await page.setViewportSize({width:390,height:844});
  await activateNavigation(page,'dash');
  await page.waitForTimeout(120);
  const mobile = await page.evaluate(()=>({
    viewport:innerWidth,
    documentWidth:document.documentElement.scrollWidth,
    actions:document.querySelector('.hdr-actions')?.getBoundingClientRect().toJSON()
  }));
  assert(mobile.documentWidth <= mobile.viewport, '手机端页面横向溢出: ' + mobile.documentWidth + 'px');
  assert(mobile.actions && mobile.actions.left >= 0 && mobile.actions.right <= mobile.viewport + 1, '手机端顶栏操作不可达');
  await activateNavigation(page,'region');
  await page.waitForTimeout(120);
  const mobileGeo=await page.evaluate(()=>({documentWidth:document.documentElement.scrollWidth,canvas:document.querySelector('#geo-globe')?.getBoundingClientRect().toJSON(),filters:document.querySelector('.geo-filters')?.getBoundingClientRect().toJSON()}));
  assert(mobileGeo.documentWidth<=mobile.viewport&&mobileGeo.canvas?.width<=mobile.viewport&&mobileGeo.filters?.right<=mobile.viewport+1, '手机端区域分布页面出现横向溢出');
  await activateNavigation(page,'eventlib');
  if(await page.locator('#ui-group-nav').isVisible()){await page.click('#ui-shortcuts-open');await page.click('#ui-mobile-ai');}else await page.click('#ai-workbench-open');
  await page.click('#ai-import-config');
  await page.waitForSelector('#event-ai-drawer.open');
  await page.waitForTimeout(300);
  const mobileAiDrawer=await page.locator('#event-ai-drawer').evaluate(el=>el.getBoundingClientRect().toJSON());
  assert(mobileAiDrawer.left >= 0 && mobileAiDrawer.right <= mobile.viewport + 1, '手机端AI配置抽屉超出视口');
  await page.click('#event-ai-config-close');
  await page.click('#ai-import-close');
  await page.click('#event-smart-import');
  const mobileImport=await page.locator('#event-import-modal .modal').evaluate(el=>el.getBoundingClientRect().toJSON());
  assert(mobileImport.left >= 0 && mobileImport.right <= mobile.viewport + 1, '手机端智能导入弹窗超出视口');
  await page.click('#event-import-close');
  assert(errors.length === 0, '浏览器控制台错误: ' + errors.join(' | '));

  console.log(JSON.stringify({ok:true,url,desktop,geoDashboard,progressRunning,progressComplete,eventAiImport,pdfImport,imageImport,urlImport,aiSearchPreview,aiSearchApplied,eventLibrary,eventLibraryMerge,exposureUpsert,mobile,mobileGeo,mobileAiDrawer,mobileImport,errors},null,2));
  await browser.close();
})().catch(err=>{
  console.error(err.stack || err);
  process.exit(1);
});
