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
    window.__GEO_QA_REQUESTS = [];
    const originalFetch = window.fetch;
    window.fetch = async (input, options = {}) => {
      const value = String(input);
      if (!value.includes('/api/geocode') && !value.startsWith('https://nominatim.openstreetmap.org/search')) return originalFetch(input, options);
      const query = new URL(value,location.href).searchParams.get('q') || '';
      window.__GEO_QA_REQUESTS.push({ query, at:Date.now() });
      if (query.includes('不存在测试地址')) return new Response('[]', { status:200, headers:{'Content-Type':'application/json'} });
      if (query.includes('地址级测试路')) return new Response(JSON.stringify([{ lon:'114.071', lat:'22.535', display_name:'中国广东省深圳市福田区地址级测试路', addresstype:'road', class:'highway', type:'road', address:{ country:'中国', country_code:'cn', state:'广东省', city:'深圳市', city_district:'福田区', road:'地址级测试路' } }]), { status:200, headers:{'Content-Type':'application/json'} });
      return new Response(JSON.stringify([{ lon:'114.063', lat:'22.529', display_name:'中国广东省深圳市福田区深南国际大厦A座', addresstype:'building', class:'building', type:'yes', address:{ country:'中国', country_code:'cn', state:'广东省', city:'深圳市', city_district:'福田区', building:'深南国际大厦A座' } }]), { status:200, headers:{'Content-Type':'application/json'} });
    };
    state.data.customers = [
      { id:'QA-GEO-EXACT', name:'QA已有坐标客户', sign_date:'2026-08-01', location_country:'中国', location_province:'广东', location_city:'深圳', location_district:'福田区', location_address:'福华一路1号', geo_lng:114.0555, geo_lat:22.523, geo_provider:'nominatim', geo_precision:'address', activity_codes:[], product:[], channel_tags:[] },
      { id:'QA-GEO-AUTO', name:'QA自动定位客户', sign_date:'2026-08-02', location_country:'中国', location_province:'广东', location_city:'深圳', location_district:'福田区', location_address:'深南国际大厦A座18楼1801室', activity_codes:[], product:[], channel_tags:[] },
      { id:'QA-GEO-ADDRESS', name:'QA地址级定位客户', sign_date:'2026-08-02', location_country:'中国', location_province:'广东', location_city:'深圳', location_district:'福田区', location_address:'地址级测试路88号', activity_codes:[], product:[], channel_tags:[] },
      { id:'QA-GEO-FAIL', name:'QA失败地址客户', sign_date:'2026-08-03', location_country:'中国', location_province:'广东', location_city:'深圳', location_district:'福田区', location_address:'不存在测试地址999号', geo_lookup_address:'中国 广东 深圳 福田区 不存在测试地址999号', geo_lookup_strategy:'address-v0', geo_lookup_error:'旧策略未找到匹配位置', geo_lookup_error_code:'NO_RESULT', activity_codes:[], product:[], channel_tags:[] }
    ];
    state.data.event_library = [];
    state.data.leads = [];
    state.data.revenues = [];
    state.geoUi.rangeMode='all';state.geoUi.view='customers';state.geoUi.level='city';state.geoUi.selected='深圳';renderAll();
  });

  await page.click('[data-geo-map-mode="map"]');
  await page.waitForSelector('#geo-map-card.is-map');
  await page.waitForFunction(() => {
    const task=window.regionDashboardTest.getGlobe().locateState;
    return task && !task.running && task.done===3;
  }, { timeout:15000 });

  const result = await page.evaluate(() => {
    const globe=window.regionDashboardTest.getGlobe(),auto=state.data.customers.find(item=>item.id==='QA-GEO-AUTO'),address=state.data.customers.find(item=>item.id==='QA-GEO-ADDRESS'),failed=state.data.customers.find(item=>item.id==='QA-GEO-FAIL');
    return {globe,auto,address,failed,requests:window.__GEO_QA_REQUESTS,status:document.querySelector('#geo-location-status')?.textContent||'',overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
  });
  assert(result.requests.length>=3, `每个待定位记录必须发起解析，实际 ${result.requests.length}`);
  assert(result.requests.every(item=>!item.query.includes('QA')&&!item.query.includes('客户')), '定位请求发送了客户名称等非地址信息');
  assert(!result.requests[0].query.includes('18楼')&&!result.requests[0].query.includes('1801室'), `大厦定位请求仍包含楼层或房号：${result.requests[0].query}`);
  assert(result.requests[0].query.includes('深南国际大厦A座'), `大厦定位请求丢失固定建筑名称：${result.requests[0].query}`);
  assert(result.requests[1].at-result.requests[0].at>=1000, `Nominatim 请求间隔不足 1 秒：${result.requests[1].at-result.requests[0].at}ms`);
  assert(result.auto.geo_provider==='nominatim'&&result.auto.geo_precision==='building'&&result.auto.geo_lookup_strategy==='building-v3'&&Number.isFinite(result.auto.geo_lng)&&Number.isFinite(result.auto.geo_lat), '大厦定位坐标或策略没有写回客户记录');
  assert(result.address.geo_provider==='nominatim'&&result.address.geo_precision==='address'&&Number.isFinite(result.address.geo_lng)&&Number.isFinite(result.address.geo_lat), '地址级 API 兜底没有写回经纬度');
  assert(result.failed.geo_lookup_strategy==='building-v3', '旧策略失败记录没有使用新策略自动重试');
  assert(result.failed.geo_lookup_error.includes('未找到可确认的大厦/园区/场馆或道路坐标'), '失败记录没有保存地址 API 具体原因');
  assert(result.status.includes('API 定位 3')&&result.status.includes('失败 1'), '定位状态没有汇总 API 定位和失败数量');
  assert(result.overflow<=1, '桌面区域地图产生横向溢出');

  await page.click('[data-geo-locate-issues]');
  await page.waitForSelector('#geo-location-issues.show');
  assert((await page.locator('#geo-location-issues').textContent()).includes('QA失败地址客户'), '失败清单没有显示对应记录');
  assert((await page.locator('#geo-location-issues').textContent()).includes('未找到可确认的大厦/园区/场馆'), '失败清单没有显示具体原因');
  await page.screenshot({ path:require('node:path').resolve(__dirname,'../qa/region-record-points-desktop.png'), fullPage:false });

  await page.click('[data-geo-locate-issues-close]');
  await page.setViewportSize({ width:390, height:844 });
  await page.waitForTimeout(250);
  const mobile = await page.evaluate(() => ({overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,status:document.querySelector('#geo-location-status')?.getBoundingClientRect().toJSON(),map:document.querySelector('#geo-map-card')?.getBoundingClientRect().toJSON()}));
  assert(mobile.overflow<=1, '手机端区域地图产生横向溢出');
  assert(mobile.status.left>=mobile.map.left-1&&mobile.status.right<=mobile.map.right+1, `手机端定位状态栏超出地图范围：${JSON.stringify(mobile)}`);
  await page.screenshot({ path:require('node:path').resolve(__dirname,'../qa/region-record-points-mobile.png'), fullPage:false });

  await browser.close();
  console.log(JSON.stringify({ok:true,result:{status:result.status,requests:result.requests,auto:{lng:result.auto.geo_lng,lat:result.auto.geo_lat},failure:result.failed.geo_lookup_error},mobile,errors},null,2));
  if (errors.length) process.exitCode=1;
})().catch(error => {
  console.error(error);
  process.exit(1);
});
