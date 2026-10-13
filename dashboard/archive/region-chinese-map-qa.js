const { chromium } = require('./qa-browser');

const url = 'file:///Users/tata/WorkBuddy/%E5%B7%A5%E4%BD%9C%E7%A9%BA%E9%97%B4/dashboard/index.html';
const screenshot = '/Users/tata/WorkBuddy/工作空间/dashboard/qa/region-chinese-map-tablet.png';
const europeScreenshot = '/Users/tata/WorkBuddy/工作空间/dashboard/qa/region-chinese-map-europe-tablet.png';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 867, height: 1046 } });
  const errors = [];
  const tileResponses = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.url().includes('autonavi.com/appmaptile')) tileResponses.push(response.status());
  });

  await page.goto(url);
  await page.click('button[data-view="region"]');
  await page.waitForFunction(() => window.DashboardResources?.status('region').status === 'ready' && window.regionDashboardTest);
  await page.waitForSelector('#geo-map-card');
  await page.evaluate(() => {
    state.data.customers.push({id:'QA-MAP-PIN',name:'QA深圳地图点',sign_date:'2026-08-01',location_country:'中国',location_province:'广东',location_city:'深圳',location_district:'福田区',location_address:'福华一路1号',geo_lng:114.0555,geo_lat:22.523,geo_provider:'nominatim',geo_precision:'address',activity_codes:[],product:[],channel_tags:[]});
    state.geoUi.rangeMode='all';state.geoUi.view='customers';state.geoUi.level='city';renderAll();
  });
  await page.selectOption('#geo-quick-place', 'shenzhen');
  await page.click('[data-geo-map-mode="map"]');
  await page.waitForSelector('#geo-map-card.is-map');
  await page.waitForTimeout(2500);

  const result = await page.evaluate(() => {
    const tiles = [...document.querySelectorAll('#geo-detail-map img.leaflet-tile')];
    const attribution = document.querySelector('#geo-detail-map .leaflet-control-attribution')?.textContent || '';
    const mapState = window.regionDashboardTest?.getGlobe?.() || {};
    const center = mapState.mapCenter || null;
    return {
      tileCount: tiles.length,
      chineseTileUrls: tiles.filter(tile => tile.src.includes('lang=zh_cn')).length,
      loadedTiles: tiles.filter(tile => tile.complete && tile.naturalWidth > 0).length,
      attribution,
      center: center ? { lat: center.lat, lng: center.lng } : null,
      breadcrumb: document.querySelector('#geo-map-breadcrumb')?.textContent.trim() || '',
      markerCount: mapState.mapMarkers || 0,
      mapProvider: mapState.mapProvider || '',
      noHorizontalOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
    };
  });
  await page.screenshot({ path: screenshot, fullPage: false });
  await page.selectOption('#geo-quick-place', 'europe');
  await page.waitForTimeout(900);
  await page.evaluate(() => window.regionDashboardTest?.setMapZoom?.(6));
  await page.waitForTimeout(900);
  await page.screenshot({ path: europeScreenshot, fullPage: false });
  await browser.close();

  const output = { result, successfulTileResponses: tileResponses.filter(status => status === 200).length, errors };
  console.log(JSON.stringify(output, null, 2));
  if (errors.length || !result.tileCount || result.chineseTileUrls !== result.tileCount || !result.loadedTiles || !result.attribution.includes('高德地图') || !result.breadcrumb.includes('中国') || !result.markerCount || result.mapProvider !== '高德中文地图' || !result.noHorizontalOverflow || !tileResponses.some(status => status === 200)) process.exitCode = 1;
})().catch(error => {
  console.error(error);
  process.exit(1);
});
