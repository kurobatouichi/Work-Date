const { chromium } = require('./qa-browser');

const url = require('node:url').pathToFileURL(require('node:path').resolve(__dirname,'../index.html')).href;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1117, height: 837 } });
  const errors = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', error => errors.push(error.message));

  await page.goto(url);
  await page.click('button[data-view="region"]');
  await page.waitForFunction(() => window.DashboardResources?.status('region').status === 'ready' && window.regionDashboardTest);
  await page.evaluate(() => {
    state.data.event_library = [
      { id:'QA-KPI-EVENT', name:'QA上海活动', start_date:'2026-08-02', country:'中国', province:'上海', city:'上海', venue:'国家会展中心', participation:'办展活动', channel_codes:[] }
    ];
    state.data.leads = [
      { id:'QA-KPI-LEAD', company:'QA深圳线索', date:'2026-08-03', location_country:'中国', location_province:'广东', location_city:'深圳', location_district:'南山区', location_address:'科技园', status:'valid' }
    ];
    state.data.customers = [
      { id:'QA-KPI-CUSTOMER', name:'QA纽约客户', sign_date:'2026-08-04', location_country:'美国', location_province:'纽约州', location_city:'纽约', location_address:'350 Fifth Avenue', activity_codes:[], product:[], channel_tags:[] }
    ];
    state.data.revenues = [];
    Object.assign(state.geoUi,{rangeMode:'all',rangeStart:'',rangeEnd:'',view:'all',level:'city',source:'all',eventMode:'all',selected:'',rankLimit:'all',tableQuery:'',tableLimit:'all'});
    renderAll();
  });

  const readState = () => page.evaluate(() => ({
    view:state.geoUi.view,
    selected:state.geoUi.selected,
    activeKpi:document.querySelector('[data-geo-kpi-view].active')?.dataset.geoKpiView||'',
    activeSegment:document.querySelector('[data-geo-view].active')?.dataset.geoView||'',
    rows:[...document.querySelectorAll('#geo-table tbody tr[data-geo-region]')].map(row=>row.dataset.geoRegion),
    pointKinds:window.regionDashboardTest.getGlobe().mapPoints.map(point=>point.kind),
    pressed:[...document.querySelectorAll('[data-geo-kpi-view]')].filter(button=>button.getAttribute('aria-pressed')==='true').map(button=>button.dataset.geoKpiView),
    overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
  }));

  let result = await readState();
  assert(result.view==='all'&&result.activeKpi==='all'&&result.activeSegment==='all', `综合视图默认状态错误：${JSON.stringify(result)}`);
  assert(result.rows.includes('上海')&&result.rows.includes('深圳')&&result.rows.includes('纽约'), `综合视图没有展示全部区域：${JSON.stringify(result.rows)}`);
  assert(new Set(result.pointKinds).size===3, `综合地图没有活动、线索和客户点：${JSON.stringify(result.pointKinds)}`);

  await page.click('[data-geo-kpi-view="customers"]');
  result = await readState();
  assert(result.view==='customers'&&result.activeKpi==='customers'&&result.activeSegment==='customers', `客户 KPI 与顶部视图没有同步：${JSON.stringify(result)}`);
  assert(result.rows.length===1&&result.rows[0]==='纽约', `客户视图仍混入其他区域：${JSON.stringify(result.rows)}`);
  assert(result.pointKinds.length===1&&result.pointKinds[0]==='customer', `客户地图仍混入其他点位：${JSON.stringify(result.pointKinds)}`);
  assert(result.pressed.length===1&&result.pressed[0]==='customers', `客户 KPI 的 aria-pressed 状态错误：${JSON.stringify(result.pressed)}`);

  await page.click('[data-geo-kpi-view="leads"]');
  result = await readState();
  assert(result.view==='leads'&&result.rows.length===1&&result.rows[0]==='深圳', `线索视图没有只展示线索区域：${JSON.stringify(result)}`);
  assert(result.pointKinds.length===1&&result.pointKinds[0]==='lead', `线索地图仍混入其他点位：${JSON.stringify(result.pointKinds)}`);

  await page.click('[data-geo-view="events"]');
  result = await readState();
  assert(result.view==='events'&&result.activeKpi==='events'&&result.rows.length===1&&result.rows[0]==='上海', `顶部活动视图没有反向同步 KPI：${JSON.stringify(result)}`);
  assert(result.pointKinds.length===1&&result.pointKinds[0]==='event', `活动地图仍混入其他点位：${JSON.stringify(result.pointKinds)}`);
  assert(result.overflow<=1, `桌面视图产生横向溢出：${result.overflow}`);

  await page.setViewportSize({ width:390, height:844 });
  await page.waitForTimeout(180);
  result = await readState();
  assert(result.overflow<=1, `手机视图产生横向溢出：${result.overflow}`);
  await page.screenshot({ path:require('node:path').resolve(__dirname,'../qa/region-kpi-view-mobile.png'), fullPage:false });

  await browser.close();
  console.log(JSON.stringify({ok:true,result,errors},null,2));
  if (errors.length) process.exitCode=1;
})().catch(error => {
  console.error(error);
  process.exit(1);
});
