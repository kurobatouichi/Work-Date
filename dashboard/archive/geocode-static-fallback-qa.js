const { chromium } = require('./qa-browser');
const url='file:///Users/tata/WorkBuddy/%E5%B7%A5%E4%BD%9C%E7%A9%BA%E9%97%B4/dashboard/index.html';
function assert(condition,message){if(!condition)throw new Error(message);}
(async()=>{
  const browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1117,height:837}}),requests=[];
  await page.goto(url);await page.click('button[data-view="region"]');await page.waitForFunction(()=>window.regionDashboardTest);
  await page.evaluate(()=>{
    window.__GEO_STATIC_QA=[];const originalFetch=window.fetch;
    window.fetch=async(input,options={})=>{const value=String(input),query=new URL(value).searchParams.get('q')||'';
      if(value.includes('/api/geocode')){window.__GEO_STATIC_QA.push({kind:'proxy',query});return new Response('<!doctype html><title>看板</title>',{status:200,headers:{'Content-Type':'text/html; charset=utf-8'}});}
      if(value.startsWith('https://photon.komoot.io/api/')){window.__GEO_STATIC_QA.push({kind:'photon',query});return new Response(JSON.stringify({type:'FeatureCollection',features:[{properties:{name:'静态云端测试大厦',street:'测试路',city:'深圳市',state:'广东省',country:'中国',type:'house',osm_key:'building',osm_value:'yes'},geometry:{coordinates:[114.0579,22.5431]}}]}),{status:200,headers:{'Content-Type':'application/json'}});}
      return originalFetch(input,options);
    };
    state.data.customers=[{id:'QA-STATIC-GEO',name:'静态云端定位客户',sign_date:'2026-08-01',location_country:'中国',location_province:'广东',location_city:'深圳',location_district:'福田区',location_address:'静态云端测试大厦',activity_codes:[],product:[],channel_tags:[]}];state.data.event_library=[];state.data.leads=[];state.geoUi.rangeMode='all';state.geoUi.view='customers';state.geoUi.level='city';state.geoUi.selected='深圳';renderAll();
  });
  await page.click('[data-geo-map-mode="map"]');await page.waitForFunction(()=>{const task=window.regionDashboardTest.getGlobe().locateState;return task&&!task.running&&task.done===1;},{timeout:10000});
  const result=await page.evaluate(()=>({customer:state.data.customers[0],requests:window.__GEO_STATIC_QA,status:document.querySelector('#geo-location-status')?.textContent||''}));
  assert(result.requests.map(x=>x.kind).join(',')==='proxy,photon',`未按同源代理→Photon兜底：${JSON.stringify(result.requests)}`);assert(result.customer.geo_provider==='photon'&&result.customer.geo_precision==='building'&&Number.isFinite(result.customer.geo_lng),'Photon坐标未写入');assert(result.status.includes('API 定位 1'),'状态栏未显示成功定位');
  await browser.close();console.log(JSON.stringify({ok:true,result},null,2));
})().catch(error=>{console.error(error);process.exit(1);});
