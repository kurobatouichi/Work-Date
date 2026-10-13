(function(){
  'use strict';

  const COLORS={event:'#2f80ed',lead:'#f4ad12',customer:'#26b979'};
  const CITY_DATA={
    '深圳':{province:'广东',country:'中国',coord:[114.0579,22.5431]},'广州':{province:'广东',country:'中国',coord:[113.2644,23.1291]},'东莞':{province:'广东',country:'中国',coord:[113.7518,23.0207]},'佛山':{province:'广东',country:'中国',coord:[113.1214,23.0215]},'珠海':{province:'广东',country:'中国',coord:[113.5767,22.2707]},
    '上海':{province:'上海',country:'中国',coord:[121.4737,31.2304]},'宁波':{province:'浙江',country:'中国',coord:[121.5503,29.8746]},'杭州':{province:'浙江',country:'中国',coord:[120.1551,30.2741]},'义乌':{province:'浙江',country:'中国',coord:[120.0751,29.3068]},'温州':{province:'浙江',country:'中国',coord:[120.6994,27.9943]},
    '厦门':{province:'福建',country:'中国',coord:[118.0894,24.4798]},'福州':{province:'福建',country:'中国',coord:[119.2965,26.0745]},'泉州':{province:'福建',country:'中国',coord:[118.6759,24.8741]},
    '北京':{province:'北京',country:'中国',coord:[116.4074,39.9042]},'天津':{province:'天津',country:'中国',coord:[117.2009,39.0842]},'南京':{province:'江苏',country:'中国',coord:[118.7969,32.0603]},'苏州':{province:'江苏',country:'中国',coord:[120.5853,31.2989]},'无锡':{province:'江苏',country:'中国',coord:[120.3119,31.4912]},'徐州':{province:'江苏',country:'中国',coord:[117.2841,34.2058]},
    '青岛':{province:'山东',country:'中国',coord:[120.3826,36.0671]},'济南':{province:'山东',country:'中国',coord:[117.1201,36.6512]},'烟台':{province:'山东',country:'中国',coord:[121.4479,37.4638]},
    '成都':{province:'四川',country:'中国',coord:[104.0665,30.5723]},'重庆':{province:'重庆',country:'中国',coord:[106.5516,29.563]},'武汉':{province:'湖北',country:'中国',coord:[114.3054,30.5931]},'长沙':{province:'湖南',country:'中国',coord:[112.9388,28.2282]},'西安':{province:'陕西',country:'中国',coord:[108.9398,34.3416]},'郑州':{province:'河南',country:'中国',coord:[113.6254,34.7466]},
    '合肥':{province:'安徽',country:'中国',coord:[117.2272,31.8206]},'南昌':{province:'江西',country:'中国',coord:[115.8582,28.6829]},'南宁':{province:'广西',country:'中国',coord:[108.3669,22.817]},'昆明':{province:'云南',country:'中国',coord:[102.8329,24.8801]},'贵阳':{province:'贵州',country:'中国',coord:[106.6302,26.647]},'海口':{province:'海南',country:'中国',coord:[110.1983,20.044]},
    '石家庄':{province:'河北',country:'中国',coord:[114.5149,38.0428]},'太原':{province:'山西',country:'中国',coord:[112.5489,37.8706]},'沈阳':{province:'辽宁',country:'中国',coord:[123.4315,41.8057]},'大连':{province:'辽宁',country:'中国',coord:[121.6147,38.914]},'长春':{province:'吉林',country:'中国',coord:[125.3235,43.8171]},'哈尔滨':{province:'黑龙江',country:'中国',coord:[126.5349,45.8038]},'兰州':{province:'甘肃',country:'中国',coord:[103.8343,36.0611]},'乌鲁木齐':{province:'新疆',country:'中国',coord:[87.6168,43.8256]},
    '香港':{province:'香港',country:'中国',coord:[114.1694,22.3193]},'澳门':{province:'澳门',country:'中国',coord:[113.5439,22.1987]},'台北':{province:'台湾',country:'中国',coord:[121.5654,25.033]},
    '洛杉矶':{province:'加利福尼亚州',country:'美国',coord:[-118.2437,34.0522]},'纽约':{province:'纽约州',country:'美国',coord:[-74.006,40.7128]},'芝加哥':{province:'伊利诺伊州',country:'美国',coord:[-87.6298,41.8781]},'达拉斯':{province:'得克萨斯州',country:'美国',coord:[-96.797,32.7767]},'迈阿密':{province:'佛罗里达州',country:'美国',coord:[-80.1918,25.7617]},'西雅图':{province:'华盛顿州',country:'美国',coord:[-122.3321,47.6062]},
    '伦敦':{province:'英格兰',country:'英国',coord:[-0.1276,51.5072]},'阿姆斯特丹':{province:'北荷兰省',country:'荷兰',coord:[4.9041,52.3676]},'法兰克福':{province:'黑森州',country:'德国',coord:[8.6821,50.1109]},'巴黎':{province:'法兰西岛',country:'法国',coord:[2.3522,48.8566]},
    '新加坡':{province:'新加坡',country:'新加坡',coord:[103.8198,1.3521]},'吉隆坡':{province:'吉隆坡',country:'马来西亚',coord:[101.6869,3.139]},'曼谷':{province:'曼谷',country:'泰国',coord:[100.5018,13.7563]},'东京':{province:'东京都',country:'日本',coord:[139.6917,35.6895]},'首尔':{province:'首尔',country:'韩国',coord:[126.978,37.5665]},'迪拜':{province:'迪拜',country:'阿联酋',coord:[55.2708,25.2048]}
  };
  const PROVINCE_DATA={
    '广东':[113.2665,23.1322],'上海':[121.4737,31.2304],'浙江':[120.1536,30.2656],'福建':[119.2965,26.0745],'北京':[116.4074,39.9042],'天津':[117.2009,39.0842],'江苏':[118.7632,32.0617],'山东':[117.0204,36.6683],'四川':[104.0759,30.6517],'重庆':[106.5516,29.563],'湖北':[114.3419,30.5465],'湖南':[112.9834,28.1127],'陕西':[108.9542,34.2655],'河南':[113.7536,34.7655],'安徽':[117.2849,31.8612],'江西':[115.9092,28.6757],'广西':[108.3275,22.8152],'云南':[102.7097,25.0453],'贵州':[106.7074,26.5982],'海南':[110.3492,20.0174],'河北':[114.5304,38.0377],'山西':[112.5627,37.8735],'辽宁':[123.4291,41.8357],'吉林':[125.3251,43.8965],'黑龙江':[126.6617,45.7423],'甘肃':[103.8263,36.0594],'新疆':[87.6271,43.793],'香港':[114.1694,22.3193],'澳门':[113.5439,22.1987],'台湾':[121.5654,25.033]
  };
  const COUNTRY_DATA={
    '中国':[104.1954,35.8617],'美国':[-98.5795,39.8283],'加拿大':[-106.3468,56.1304],'墨西哥':[-102.5528,23.6345],'巴西':[-51.9253,-14.235],'阿根廷':[-63.6167,-38.4161],
    '英国':[-3.436,55.3781],'荷兰':[5.2913,52.1326],'德国':[10.4515,51.1657],'法国':[2.2137,46.2276],'西班牙':[-3.7492,40.4637],'意大利':[12.5674,41.8719],'俄罗斯':[105.3188,61.524],'土耳其':[35.2433,38.9637],
    '印度':[78.9629,20.5937],'日本':[138.2529,36.2048],'韩国':[127.7669,35.9078],'新加坡':[103.8198,1.3521],'马来西亚':[101.9758,4.2105],'泰国':[100.9925,15.87],'越南':[108.2772,14.0583],'印度尼西亚':[113.9213,-0.7893],'阿联酋':[53.8478,23.4241],'沙特阿拉伯':[45.0792,23.8859],
    '埃及':[30.8025,26.8206],'南非':[22.9375,-30.5595],'澳大利亚':[133.7751,-25.2744]
  };
  const DISTRICT_DATA={
    '深圳·福田区':[114.055,22.5215],'深圳·南山区':[113.9304,22.5333],'深圳·罗湖区':[114.1317,22.5484],'深圳·宝安区':[113.8831,22.5537],'深圳·龙岗区':[114.2478,22.7209],'深圳·龙华区':[114.0449,22.6967],'深圳·盐田区':[114.2367,22.5578],'深圳·坪山区':[114.3507,22.7088],'深圳·光明区':[113.9361,22.7489],'深圳·大鹏新区':[114.4799,22.5879],
    '广州·天河区':[113.3612,23.1247],'广州·越秀区':[113.2668,23.129],'广州·海珠区':[113.3174,23.0838],'广州·荔湾区':[113.2442,23.1259],'广州·白云区':[113.2732,23.1579],'广州·番禺区':[113.3842,22.9376],'广州·黄埔区':[113.4598,23.1064],'广州·花都区':[113.2202,23.4042],'广州·南沙区':[113.5252,22.8016],'广州·增城区':[113.8109,23.2615],'广州·从化区':[113.5865,23.5483],
    '上海·浦东新区':[121.5447,31.2215],'上海·黄浦区':[121.4844,31.2317],'上海·徐汇区':[121.4365,31.1885],'上海·长宁区':[121.4246,31.2204],'上海·静安区':[121.4594,31.229],'上海·普陀区':[121.3955,31.2495],'上海·虹口区':[121.5051,31.2646],'上海·杨浦区':[121.526,31.2595],'上海·闵行区':[121.3817,31.1133],'上海·宝山区':[121.4896,31.4053],'上海·嘉定区':[121.2653,31.3756],'上海·松江区':[121.2277,31.0322],'上海·青浦区':[121.1242,31.15],'上海·奉贤区':[121.4737,30.9184],'上海·金山区':[121.3418,30.7418],'上海·崇明区':[121.3975,31.6236],
    '北京·朝阳区':[116.4436,39.9215],'北京·海淀区':[116.2981,39.9593],'北京·东城区':[116.4173,39.9285],'北京·西城区':[116.3659,39.9123],'北京·丰台区':[116.2867,39.8585],'北京·石景山区':[116.2229,39.9066],'北京·通州区':[116.6564,39.9097],'北京·顺义区':[116.6547,40.1302],'北京·大兴区':[116.3414,39.7269],
    '杭州·上城区':[120.1973,30.2265],'杭州·拱墅区':[120.1414,30.3191],'杭州·西湖区':[120.1302,30.2595],'杭州·滨江区':[120.2119,30.2084],'杭州·萧山区':[120.2643,30.1841],'杭州·余杭区':[120.2994,30.419],
    '宁波·海曙区':[121.5508,29.8591],'宁波·江北区':[121.5552,29.8863],'宁波·鄞州区':[121.5466,29.8173],'宁波·镇海区':[121.7165,29.9489],'宁波·北仑区':[121.8442,29.8998],
    '厦门·思明区':[118.0827,24.4456],'厦门·湖里区':[118.1468,24.5128],'厦门·集美区':[118.0973,24.5759],'厦门·海沧区':[118.0329,24.4846],'厦门·同安区':[118.1521,24.7227],'厦门·翔安区':[118.2478,24.6185],
    '福州·鼓楼区':[119.3039,26.0823],'福州·台江区':[119.3149,26.052],'福州·仓山区':[119.2735,26.047],'福州·晋安区':[119.3285,26.0812],'福州·马尾区':[119.4556,25.9897],
    '青岛·市南区':[120.4124,36.0757],'青岛·市北区':[120.3748,36.0875],'青岛·崂山区':[120.4689,36.1075],'青岛·李沧区':[120.4327,36.1456],'青岛·黄岛区':[120.1978,35.9604],
    '南京·玄武区':[118.7978,32.0486],'南京·秦淮区':[118.7948,32.0392],'南京·建邺区':[118.7316,32.0036],'南京·鼓楼区':[118.7697,32.0663],'南京·雨花台区':[118.7791,31.9913],'南京·江宁区':[118.8395,31.9532],
    '成都·锦江区':[104.0833,30.6561],'成都·青羊区':[104.0625,30.6746],'成都·武侯区':[104.0434,30.6419],'成都·成华区':[104.1019,30.6598],'成都·高新区':[104.0648,30.5744],
    '武汉·江汉区':[114.2709,30.6015],'武汉·武昌区':[114.3164,30.5544],'武汉·汉阳区':[114.2186,30.5542],'武汉·洪山区':[114.3439,30.5006],'武汉·江岸区':[114.3094,30.5998]
  };
  const CITY_ALIASES={'深圳市':'深圳','广州市':'广州','上海市':'上海','北京市':'北京','天津市':'天津','重庆市':'重庆','香港特别行政区':'香港','澳门特别行政区':'澳门','台北市':'台北','Los Angeles':'洛杉矶','New York':'纽约','Chicago':'芝加哥','Dallas':'达拉斯','Miami':'迈阿密','Seattle':'西雅图','London':'伦敦','Amsterdam':'阿姆斯特丹','Frankfurt':'法兰克福','Paris':'巴黎','Singapore':'新加坡','Kuala Lumpur':'吉隆坡','Bangkok':'曼谷','Tokyo':'东京','Seoul':'首尔','Dubai':'迪拜'};
  const COUNTRY_ALIASES={'中华人民共和国':'中国','中国大陆':'中国','大陆':'中国','USA':'美国','US':'美国','United States':'美国','United States of America':'美国','UK':'英国','United Kingdom':'英国','UAE':'阿联酋','United Arab Emirates':'阿联酋','Korea':'韩国','South Korea':'韩国'};
  const CONTINENT_LABELS=[
    {name:'亚洲',coord:[88,35]},{name:'欧洲',coord:[15,53]},{name:'北美洲',coord:[-105,45]},
    {name:'南美洲',coord:[-60,-18]},{name:'非洲',coord:[20,3]},{name:'大洋洲',coord:[136,-25]}
  ];
  const QUICK_PLACES={
    global:{label:'全球',coord:[105,25],globeZoom:.84,mapZoom:2},asia:{label:'亚洲',coord:[88,35],globeZoom:1,mapZoom:3},northAmerica:{label:'北美洲',coord:[-105,42],globeZoom:1,mapZoom:3},europe:{label:'欧洲',coord:[15,51],globeZoom:1.08,mapZoom:4},oceania:{label:'大洋洲',coord:[136,-25],globeZoom:1.08,mapZoom:4},
    china:{label:'中国',coord:COUNTRY_DATA['中国'],globeZoom:1.2,mapZoom:5},usa:{label:'美国',coord:COUNTRY_DATA['美国'],globeZoom:1.2,mapZoom:5},uk:{label:'英国',coord:COUNTRY_DATA['英国'],globeZoom:1.28,mapZoom:6},australia:{label:'澳大利亚',coord:COUNTRY_DATA['澳大利亚'],globeZoom:1.2,mapZoom:5},
    shenzhen:{label:'深圳',coord:CITY_DATA['深圳'].coord,globeZoom:1.55,mapZoom:10},losAngeles:{label:'洛杉矶',coord:CITY_DATA['洛杉矶'].coord,globeZoom:1.55,mapZoom:10},newYork:{label:'纽约',coord:CITY_DATA['纽约'].coord,globeZoom:1.55,mapZoom:10},london:{label:'伦敦',coord:CITY_DATA['伦敦'].coord,globeZoom:1.55,mapZoom:10}
  };
  const GLOBE_MIN_ZOOM=.72,GLOBE_MAP_THRESHOLD=1.62,MAP_GLOBE_THRESHOLD=2,MAP_ENTRY_ZOOM=4;
  const GEOCODE_DELAY_MS=1100,GEOCODE_TIMEOUT_MS=16000,GEOCODE_STRATEGY='building-v3',GEOCODE_CACHE_KEY='dashboard:osm-geocode-cache:building-v3';
  function geocodeEndpoint(){
    const configured=cleanText(window.MARKET_GEO_CONFIG?.endpoint);
    if(configured)return configured.replace(/\/$/,'');
    if(window.location?.protocol==='file:')return 'http://127.0.0.1:4173/api/geocode';
    return '/api/geocode';
  }
  const PHOTON_ENDPOINT='https://photon.komoot.io/api/';
  function photonHits(payload){
    return (Array.isArray(payload?.features)?payload.features:[]).map(feature=>{const p=feature?.properties||{},coordinates=feature?.geometry?.coordinates||[];return{lon:String(coordinates[0]??''),lat:String(coordinates[1]??''),display_name:[p.name,p.street,p.district,p.city,p.state,p.country].filter(Boolean).join(', '),addresstype:p.type==='house'?'house':p.osm_key==='building'?'building':p.street?'road':p.type||'',class:p.osm_key||'place',type:p.osm_value||p.type||'',_provider:'photon',address:{house_number:p.housenumber||'',road:p.street||'',suburb:p.district||'',city:p.city||'',state:p.state||'',country:p.country||'',postcode:p.postcode||''}};}).filter(hit=>Number.isFinite(Number(hit.lon))&&Number.isFinite(Number(hit.lat)));
  }
  const BUILDING_PLACE_RE=/(?:国际会展中心|会展中心|国际博览中心|博览中心|展览中心|采购中心|物流园|产业园|工业园|科技园|创意园|园区|大厦|广场|写字楼|商务楼|办公楼|酒店|宾馆|仓库|基地|市场|场馆|展馆|博物馆|体育馆|中心)/i;

  let globe={lon:105,lat:25,zoom:1,drag:null,hits:[],navHits:[],rows:[],points:[],view:'all',selected:null,hover:null,pulse:0,lastPaint:0,animationFrame:null,observer:null,mode:'globe',map:null,mapLayer:null,mapFitted:false,suppressMapSwitch:false,tileErrors:0,locateState:null,showLocateIssues:false};

  function cleanText(v){return String(v||'').trim().replace(/\s+/g,' ');}
  function normalizeCity(v){
    const raw=cleanText(v); if(!raw)return '';
    if(CITY_ALIASES[raw])return CITY_ALIASES[raw];
    const aliasKey=Object.keys(CITY_ALIASES).find(x=>raw.toLowerCase().includes(x.toLowerCase()));if(aliasKey)return CITY_ALIASES[aliasKey];
    const cut=raw.replace(/(特别行政区|自治州|地区|盟|市)$/,'');
    if(CITY_DATA[cut])return cut;
    const key=Object.keys(CITY_DATA).find(x=>raw.includes(x));
    return key||'';
  }
  function normalizeProvince(v){
    const raw=cleanText(v); if(!raw)return '';
    const cut=raw.replace(/(壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区|省|市|州)$/,'');
    const alias={'内蒙古自治区':'内蒙古','新疆维吾尔自治区':'新疆','广西壮族自治区':'广西','宁夏回族自治区':'宁夏','西藏自治区':'西藏'}[raw];
    return alias||Object.keys(PROVINCE_DATA).find(x=>x===cut||raw.includes(x))||'';
  }
  function normalizeCountry(v){
    const raw=cleanText(v); if(!raw)return '';
    if(COUNTRY_ALIASES[raw])return COUNTRY_ALIASES[raw];
    const aliasKey=Object.keys(COUNTRY_ALIASES).find(x=>raw.toLowerCase().includes(x.toLowerCase()));if(aliasKey)return COUNTRY_ALIASES[aliasKey];
    return Object.keys(COUNTRY_DATA).find(x=>x===raw||raw.includes(x))||'';
  }
  function normalizeDistrict(v,city){
    const raw=cleanText(v);if(!raw||!city)return '';
    const candidates=Object.keys(DISTRICT_DATA).filter(k=>k.startsWith(city+'·'));
    return candidates.find(k=>{const name=k.split('·')[1],short=name.replace(/(新区|区|县)$/,'');return raw.includes(name)||raw.includes(short);})||'';
  }
  function resolveAddressText(countryRaw,addressRaw){
    const address=cleanText(addressRaw),rawCountry=cleanText(countryRaw);if(!address&&!rawCountry)return{country:'',province:'',city:'',district:''};
    let city=normalizeCity(address),cityInfo=city?CITY_DATA[city]:null,province=normalizeProvince(address)||cityInfo?.province||'';
    if(!city){
      const provinceIndex=province?address.indexOf(province):-1,tail=provinceIndex>=0?address.slice(provinceIndex+province.length):address;
      const cityMatch=tail.match(/([\u4e00-\u9fa5]{2,8})市/);city=cityMatch?.[1]||'';cityInfo=CITY_DATA[city]||null;
    }
    const country=normalizeCountry(rawCountry)||normalizeCountry(address)||cityInfo?.country||(province&&PROVINCE_DATA[province]?'中国':rawCountry);
    const knownDistrict=normalizeDistrict(address,city),districtTail=(city&&address.includes(city)?address.slice(address.indexOf(city)+city.length):address).replace(/^市/,'');
    const genericDistrict=districtTail.match(/([\u4e00-\u9fa5]{1,8}(?:新区|自治县|区|县|旗))/)?.[1]||'';
    return{country,province:province||cityInfo?.province||'',city,district:knownDistrict.split('·')[1]||genericDistrict};
  }
  function geoLocationOf(item,kind,level=(state.geoUi?.level||'city')){
    const city=normalizeCity(kind==='event'?item?.city:item?.location_city);
    const cityInfo=city?CITY_DATA[city]:null;
    const province=normalizeProvince(kind==='event'?item?.province:item?.location_province)||cityInfo?.province||'';
    const country=normalizeCountry(kind==='event'?item?.country:item?.location_country)||cityInfo?.country||(province&&PROVINCE_DATA[province]?'中国':'');
    const districtRaw=kind==='event'?(item?.district||item?.venue):(item?.location_district||'');
    const districtKey=normalizeDistrict(districtRaw,city),district=districtKey.split('·')[1]||'';
    if(level==='district'&&districtKey)return {name:districtKey.replace('·',' · '),coord:DISTRICT_DATA[districtKey],district,city,province:cityInfo?.province||province,country:cityInfo?.country||country};
    if(level==='city'&&cityInfo)return {name:city,coord:cityInfo.coord,city,province:cityInfo.province,country:cityInfo.country};
    if(level==='province'&&province){
      const coord=PROVINCE_DATA[province]||cityInfo?.coord;
      if(coord)return {name:province,coord,city,province,country:country||cityInfo?.country||''};
    }
    if(level==='country'&&country&&COUNTRY_DATA[country])return {name:country,coord:COUNTRY_DATA[country],city,province,country};
    return null;
  }
  function validCoordinate(value,min,max){if(value===null||value===undefined||String(value).trim()==='')return null;const number=Number(value);return Number.isFinite(number)&&number>=min&&number<=max?number:null;}
  function storedCoordinate(item){
    const lon=validCoordinate(item?.geo_lng??item?.location_lng??item?.longitude??item?.lng,-180,180),lat=validCoordinate(item?.geo_lat??item?.location_lat??item?.latitude??item?.lat,-90,90);
    return lon===null||lat===null?null:[lon,lat];
  }
  function uniqueAddressParts(parts){
    return parts.map(cleanText).filter(Boolean).reduce((result,part)=>{
      if(result.some(existing=>existing===part||existing.includes(part)))return result;
      return result.filter(existing=>!part.includes(existing)).concat(part);
    },[]).join(' ');
  }
  function recordAddress(item,kind){
    if(kind==='event')return uniqueAddressParts([item?.country,item?.province,item?.city,item?.district,item?.venue]);
    return uniqueAddressParts([item?.location_country,item?.location_province,item?.location_city,item?.location_district,item?.location_address]);
  }
  function recordSpecificAddress(item,kind){return cleanText(kind==='event'?item?.venue:item?.location_address);}
  function addressContext(item,kind){
    if(kind==='event')return uniqueAddressParts([item?.country,item?.province,item?.city,item?.district]);
    return uniqueAddressParts([item?.location_country,item?.location_province,item?.location_city,item?.location_district]);
  }
  function primaryFixedPlace(value){
    const raw=cleanText(value);if(!raw)return '';
    const parts=raw.split(/\s*(?:&|＆|、|\||\/|；|;)\s*/).map(cleanText).filter(Boolean);
    return parts.find(part=>BUILDING_PLACE_RE.test(part))||parts[0]||raw;
  }
  function stripAddressUnitDetails(value){
    let result=cleanText(value);if(!result)return '';
    result=result
      .replace(/\([^)]*(?:楼|层|室|房间?|办公室|单元|铺位|展位|摊位|档口|room|suite|floor)[^)]*\)/gi,' ')
      .replace(/(?:第\s*)?\d{1,3}\s*(?:楼|层)(?:以上|以下)?/gi,' ')
      .replace(/\b(?:B\d{1,2}|\d{1,3})\s*(?:F|FL|Floor)\b/gi,' ')
      .replace(/(?:Room|Suite)\s*[A-Z0-9-]+/gi,' ')
      .replace(/[A-Z]?\d+(?:[-－—]\d+)?\s*(?:室|房间?|办公室|单元|铺位|展位|摊位|档口)/gi,' ')
      .replace(/(?:室|房间?|办公室|单元|铺位|展位|摊位|档口)\s*[A-Z0-9一二三四五六七八九十-]*/gi,' ')
      .replace(/\s+/g,' ').replace(/^[,，·\-—\s]+|[,，·\-—\s]+$/g,'');
    if(BUILDING_PLACE_RE.test(result)){
      result=result.replace(/((?:国际会展中心|会展中心|国际博览中心|博览中心|展览中心|采购中心|物流园|产业园|工业园|科技园|创意园|园区|大厦|广场|写字楼|商务楼|办公楼|酒店|宾馆|仓库|基地|市场|场馆|展馆|博物馆|体育馆|中心)(?:[A-Z一二三四五六七八九十甲乙丙丁0-9]+(?:座|栋|幢))?)\s*[#＃]?\d+(?:[-－–—]\d+)?(?:号馆|馆)?$/i,'$1');
    }
    return cleanText(result);
  }
  function buildingAddressCandidates(point){
    const context=addressContext(point.item,point.kind),specific=recordSpecificAddress(point.item,point.kind),primary=stripAddressUnitDetails(primaryFixedPlace(specific)),cleanedAll=stripAddressUnitDetails(specific),candidates=[];
    const add=value=>{const query=uniqueAddressParts([context,value]);if(query&&!candidates.includes(query))candidates.push(query);};
    add(primary);if(cleanedAll&&cleanedAll!==primary)add(cleanedAll);
    if(!candidates.length&&point.address)add(stripAddressUnitDetails(point.address));
    return candidates.slice(0,2);
  }
  function recordTitle(item,kind){return cleanText(kind==='event'?item?.name:(item?.company||item?.short||item?.name||item?.contact))||`${kind==='event'?'活动':kind==='lead'?'线索':'客户'}记录`;}
  function recordSubtitle(item,kind){
    if(kind==='event')return [item?.start_date,item?.participation||item?.status].filter(Boolean).join(' · ');
    if(kind==='lead')return [item?.date,item?.status,item?.owner].filter(Boolean).join(' · ');
    return [item?.sign_date,item?.owner].filter(Boolean).join(' · ');
  }
  function fallbackLocation(item,kind){
    for(const precision of ['district','city','province','country']){const location=geoLocationOf(item,kind,precision);if(location)return{location,precision};}
    return null;
  }
  function recordPoint(item,kind){
    const address=recordAddress(item,kind),coord=storedCoordinate(item),fallback=fallbackLocation(item,kind),specific=recordSpecificAddress(item,kind);
    if(!coord&&!fallback&&!specific)return null;
    const invalidSpecific=/^(?:-|—|无|暂无|待定|tbd|线上|在线|网络|zoom|teams|腾讯会议)$/i.test(specific),sameAddress=String(item?.geo_lookup_address||'')===address,sameStrategy=String(item?.geo_lookup_strategy||'')===GEOCODE_STRATEGY,sameLookup=sameAddress&&sameStrategy,lookupError=sameLookup?cleanText(item?.geo_lookup_error):'',storedPrecision=cleanText(item?.geo_precision),precision=coord?(storedPrecision==='building'?'building':storedPrecision==='address'?'address':'exact'):fallback?.precision||'pending';
    return{id:String(item?.id||item?.code||recordTitle(item,kind)),kind,item,title:recordTitle(item,kind),subtitle:recordSubtitle(item,kind),address,coord:coord||fallback?.location?.coord||null,precision,location:fallback?.location||null,canGeocode:!!specific&&!invalidSpecific&&!coord&&!lookupError,lookupError,lookupErrorCode:sameLookup?cleanText(item?.geo_lookup_error_code):'',lookupQuery:sameLookup?cleanText(item?.geo_lookup_query):'',displayAddress:(coord||sameAddress)?cleanText(item?.geo_display_name):'',provider:cleanText(item?.geo_provider)};
  }
  function recordPoints(events,leads,customers){
    const view=state.geoUi?.view||'all',points=[];
    if(view==='all'||view==='events')events.forEach(item=>{const point=recordPoint(item,'event');if(point)points.push(point);});
    if(view==='all'||view==='leads')leads.forEach(item=>{const point=recordPoint(item,'lead');if(point)points.push(point);});
    if(view==='all'||view==='customers')customers.forEach(item=>{const point=recordPoint(item,'customer');if(point)points.push(point);});
    return points;
  }
  function recordMonth(item,kind){
    const value=kind==='event'?item?.start_date:kind==='lead'?item?.date:item?.sign_date;
    return /^\d{4}-\d{2}/.test(String(value||''))?String(value).slice(0,7):'';
  }
  function monthOK(month,range){
    if(!range.start&&!range.end)return true;
    if(!month)return false;
    return (!range.start||month>=range.start)&&(!range.end||month<=range.end);
  }
  function itemTier1Ids(item,kind){
    const m=maps(),ids=[];
    const addTier2=id=>{const t1=m.t2[id]?.tier1_id;if(t1)ids.push(t1);};
    if(kind==='event'){
      (item.channel_codes||[]).forEach(code=>addTier2(m.act[code]?.tier2_id||m.t2[code]?.id));
    }else if(kind==='lead'){
      addTier2(item.tier2_id||m.act[item.activity_code]?.tier2_id);
    }else{
      (item.activity_codes||[]).forEach(code=>addTier2(m.act[code]?.tier2_id));
      addTier2(item.tier2_id);
    }
    return [...new Set(ids)];
  }
  function sourceOK(item,kind,source){return source==='all'||itemTier1Ids(item,kind).includes(source);}
  function eventModeOK(item,mode){
    const participation=cleanText(item?.participation);
    if(!mode||mode==='all')return true;
    if(mode==='hosted')return participation==='办展活动';
    if(mode==='attending')return ['参展学习','物料赞助'].includes(participation);
    return !participation||['线上收集','改期'].includes(participation);
  }
  function eventModeLabel(mode,short=false){return ({all:short?'活动数':'全部活动',collected:short?'收录数':'仅收录',hosted:short?'办展数':'我方办展',attending:short?'参展数':'我方参展'})[mode]||'全部活动';}
  function addMetric(map,loc,key,amount=1){
    let row=map.get(loc.name);
    if(!row){row={name:loc.name,coord:loc.coord,district:loc.district||'',city:loc.city||'',province:loc.province||'',country:loc.country||'',events:0,leads:0,valid:0,opportunities:0,customers:0,revenue:0};map.set(loc.name,row);}
    row[key]=(row[key]||0)+amount;
  }
  function regionDataset(){
    const ui=state.geoUi,range=resolvedRangeState(ui),source=ui.source||'all',level=ui.level||'city',eventMode=ui.eventMode||'all';
    const map=new Map(),unlocated={events:0,leads:0,customers:0,revenue:0};
    const events=(state.data.event_library||[]).filter(x=>monthOK(recordMonth(x,'event'),range)&&sourceOK(x,'event',source)&&eventModeOK(x,eventMode));
    events.forEach(ev=>{const loc=geoLocationOf(ev,'event',level);loc?addMetric(map,loc,'events'):unlocated.events++;});
    const leads=(state.data.leads||[]).filter(x=>monthOK(recordMonth(x,'lead'),range)&&sourceOK(x,'lead',source));
    leads.forEach(l=>{const loc=geoLocationOf(l,'lead',level);if(!loc){unlocated.leads++;return;}addMetric(map,loc,'leads');if(['valid','opportunity','converted'].includes(l.status)||l.is_opportunity===true||l.customer_id)addMetric(map,loc,'valid');if(l.is_opportunity===true||['opportunity','converted'].includes(l.status))addMetric(map,loc,'opportunities');});
    const customers=(state.data.customers||[]).filter(x=>monthOK(recordMonth(x,'customer'),range)&&sourceOK(x,'customer',source));
    customers.forEach(c=>{const loc=geoLocationOf(c,'customer',level);loc?addMetric(map,loc,'customers'):unlocated.customers++;});
    const customerById=Object.fromEntries((state.data.customers||[]).map(c=>[c.id,c]));
    (state.data.revenues||[]).filter(r=>monthOK(String(r.month||''),range)).forEach(r=>{
      const c=customerById[r.customer]; if(!c||!sourceOK(c,'customer',source))return;
      const loc=geoLocationOf(c,'customer',level);if(loc)addMetric(map,loc,'revenue',Number(r.amount)||0);else unlocated.revenue+=Number(r.amount)||0;
    });
    const rows=[...map.values()].map(row=>Object.assign(row,{conversion:row.leads?row.customers/row.leads:null}));
    const focus=ui.view||'all';
    const score=row=>focus==='events'?row.events:focus==='leads'?row.leads:focus==='customers'?row.customers:(row.events*5+row.leads+row.customers*4);
    rows.sort((a,b)=>score(b)-score(a)||b.revenue-a.revenue||a.name.localeCompare(b.name,'zh-CN'));
    const visibleRows=focus==='events'?rows.filter(row=>row.events>0):focus==='leads'?rows.filter(row=>row.leads>0):focus==='customers'?rows.filter(row=>row.customers>0):rows;
    return {rows,visibleRows,unlocated,range,source,level,eventMode,events,leads,customers,points:recordPoints(events,leads,customers)};
  }
  function visibleMetric(key){const v=state.geoUi?.view||'all';return v==='all'||v===key;}
  function geoMoney(v){return '¥'+fmtMoney(v||0);}
  function renderGeoFilters(dataset){
    syncRangeControls('geo',state.geoUi);
    $('geo-level').value=state.geoUi.level;
    $('geo-view-seg').querySelectorAll('[data-geo-view]').forEach(b=>{const active=b.dataset.geoView===state.geoUi.view;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
    const options=(state.data.channels?.tier1||[]).filter(x=>x.active!==false).sort((a,b)=>(a.order||0)-(b.order||0));
    $('geo-source').innerHTML='<option value="all">全部渠道</option>'+options.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
    if(!['all',...options.map(x=>x.id)].includes(state.geoUi.source))state.geoUi.source='all';
    $('geo-source').value=state.geoUi.source;
    $('geo-event-mode').value=state.geoUi.eventMode;
    $('geo-scope-label').textContent=`${rangeLabel(dataset.range)} · ${{district:'区/县',city:'城市',province:'省份/州',country:'国家/地区'}[dataset.level]}`;
  }
  function renderGeoKpis(data){
    const counts={all:data.rows.length,events:data.rows.filter(x=>x.events).length,leads:data.rows.filter(x=>x.leads).length,customers:data.rows.filter(x=>x.customers).length};
    $('geo-kpis').innerHTML=[
      ['all','◎','覆盖区域',counts.all,'已定位数据覆盖'],['events','▥','活动举办地',counts.events,`${eventModeLabel(data.eventMode)} ${data.events.length} 场`],['leads','●','线索所在地',counts.leads,`线索 ${data.leads.length} 条`],['customers','♟','客户所在地',counts.customers,`客户 ${data.customers.length} 家`]
    ].map(([cls,icon,label,value,note])=>`<button type="button" class="geo-kpi ${cls} ${state.geoUi.view===cls?'active':''}" data-geo-kpi-view="${cls}" aria-pressed="${state.geoUi.view===cls}" title="查看${label}对应的区域数据"><span class="geo-kpi-icon" aria-hidden="true">${icon}</span><span class="geo-kpi-copy"><span>${label}</span><b>${fmtNum(value)}</b><span>${esc(note)}</span></span></button>`).join('');
  }
  function renderGeoRank(data){
    const max={events:Math.max(1,...data.rows.map(x=>x.events)),leads:Math.max(1,...data.rows.map(x=>x.leads)),customers:Math.max(1,...data.rows.map(x=>x.customers))};
    const sourceRows=data.visibleRows||data.rows,limit=state.geoUi.rankLimit==='all'?sourceRows.length:Math.max(1,Number(state.geoUi.rankLimit)||5),rows=sourceRows.slice(0,limit);
    $('geo-rank-limit').value=state.geoUi.rankLimit;
    $('geo-rank').innerHTML=rows.length?rows.map((r,i)=>`<div class="geo-rank-row ${state.geoUi.selected===r.name?'active':''}" data-geo-region="${esc(r.name)}"><b>${i+1}</b><span class="geo-rank-name">${esc(r.name)}</span><div class="geo-bars"><span class="geo-bar event"><i style="width:${r.events/max.events*100}%"></i><b>${r.events}</b></span><span class="geo-bar lead"><i style="width:${r.leads/max.leads*100}%"></i><b>${r.leads}</b></span><span class="geo-bar customer"><i style="width:${r.customers/max.customers*100}%"></i><b>${r.customers}</b></span></div></div>`).join(''):'<div class="geo-empty">当前筛选范围没有可定位数据</div>';
  }
  function renderGeoDetail(data){
    const sourceRows=data.visibleRows||data.rows,row=sourceRows.find(x=>x.name===state.geoUi.selected)||sourceRows[0];
    // The preview must not silently apply a region filter to the record list.
    $('geo-detail-title').textContent=row?`${row.name}详情摘要`:'区域详情摘要';
    $('geo-detail').innerHTML=row?[
      ['event','活动',`${fmtNum(row.events)}场`],['lead','线索',`${fmtNum(row.leads)}条`],['customer','客户',`${fmtNum(row.customers)}家`],['revenue','营业额',geoMoney(row.revenue)]
    ].map(x=>`<div class="geo-detail-item ${x[0]}"><span>${x[1]}</span><b>${x[2]}</b></div>`).join(''):'<div class="geo-empty" style="grid-column:1/-1">点击地图或排行查看区域</div>';
  }
  function renderGeoTable(data){
    const query=cleanText(state.geoUi.tableQuery).toLocaleLowerCase('zh-CN');
    const sourceRows=data.visibleRows||data.rows,matched=sourceRows.filter(r=>!query||r.name.toLocaleLowerCase('zh-CN').includes(query));
    const limit=state.geoUi.tableLimit==='all'?matched.length:Math.max(1,Number(state.geoUi.tableLimit)||5);
    const rows=matched.slice(0,limit),max=Math.max(1,...rows.map(x=>x.leads));
    const body=rows.map(r=>{const i=sourceRows.indexOf(r);return `<tr data-geo-region="${esc(r.name)}"><td class="txt">${i+1}　<b>${esc(r.name)}</b></td><td>${fmtNum(r.events)}</td><td><div class="geo-metric"><span>${fmtNum(r.leads)}</span><i class="geo-metric-track"><i style="width:${r.leads/max*100}%"></i></i></div></td><td>${fmtNum(r.valid)}</td><td>${fmtNum(r.opportunities)}</td><td>${fmtNum(r.customers)}</td><td>${r.conversion==null?'-':fmtNum(r.conversion*100,1)+'%'}</td><td>${geoMoney(r.revenue)}</td></tr>`;}).join('');
    $('geo-table').innerHTML=`<thead><tr><th class="txt">区域</th><th title="当前口径：${esc(eventModeLabel(state.geoUi.eventMode))}">${esc(eventModeLabel(state.geoUi.eventMode,true))}</th><th>线索数</th><th>有效线索</th><th>商机</th><th>客户数</th><th>线索→客户</th><th>营业额</th></tr></thead><tbody>${body||'<tr><td colspan="8"><div class="geo-empty">暂无可定位数据，请在活动、线索或客户中补充所在地</div></td></tr>'}</tbody>`;
    if($('geo-table-query').value!==state.geoUi.tableQuery)$('geo-table-query').value=state.geoUi.tableQuery;
    $('geo-table-limit').value=state.geoUi.tableLimit;
    $('geo-table-count').textContent=`显示 ${fmtNum(rows.length)} / ${fmtNum(matched.length)}`;
    const u=data.unlocated,total=u.events+u.leads+u.customers;
    $('geo-unlocated').textContent=total?`未标记：活动 ${u.events} · 线索 ${u.leads} · 客户 ${u.customers}`:'所在地数据均已标记';
  }
  function renderGeoDashboard(){
    if(!$('view-region')||!state?.data)return;
    state.geoUi=Object.assign({rangeMode:'all',rangeStart:'',rangeEnd:'',view:'all',level:'city',source:'all',eventMode:'all',selected:'',rankLimit:'5',tableQuery:'',tableLimit:'5'},state.geoUi||{});
    const data=regionDataset();
    const visibleRows=data.visibleRows||data.rows;
    if(state.geoUi.selected&&!visibleRows.some(x=>x.name===state.geoUi.selected))state.geoUi.selected=visibleRows[0]?.name||'';
    renderGeoFilters(data);renderGeoKpis(data);renderGeoRank(data);renderGeoDetail(data);renderGeoTable(data);window.DashboardModuleWorkspaces?.region(data);
    globe.rows=visibleRows;globe.points=data.points;globe.view=state.geoUi.view;globe.selected=state.geoUi.selected;
    $('geo-map-card')?.querySelectorAll('.geo-legend span').forEach((item,index)=>{const kind=['events','leads','customers'][index];item.hidden=state.geoUi.view!=='all'&&kind!==state.geoUi.view;});
    updateMapModeUi();renderLocationStatus();
    if(globe.mode==='map')requestAnimationFrame(()=>{globe.map?.invalidateSize(false);renderDetailedMarkers(false);startAutoGeocoding();});else drawGlobe();
  }

  function canvasMetrics(){
    const canvas=$('geo-globe');if(!canvas)return null;
    const rect=canvas.getBoundingClientRect(),dpr=Math.min(2,window.devicePixelRatio||1);
    const w=Math.max(320,rect.width||canvas.clientWidth||700),h=Math.max(300,rect.height||canvas.clientHeight||470);
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
    const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);
    return {canvas,ctx,w,h,cx:w*.5,cy:h*.51,r:Math.min(w,h)*.405*globe.zoom};
  }
  function project(lon,lat,m){
    const rad=Math.PI/180,dl=(lon-globe.lon)*rad,p=lat*rad,p0=globe.lat*rad;
    const cosc=Math.sin(p0)*Math.sin(p)+Math.cos(p0)*Math.cos(p)*Math.cos(dl);
    if(cosc<=0)return null;
    return [m.cx+m.r*Math.cos(p)*Math.sin(dl),m.cy-m.r*(Math.cos(p0)*Math.sin(p)-Math.sin(p0)*Math.cos(p)*Math.cos(dl)),cosc];
  }
  function traceGeoLine(ctx,points,m){
    let drawing=false,prev=null;
    for(const p of points){
      const q=project(p[0],p[1],m);
      if(!q){drawing=false;prev=null;continue;}
      if(!drawing||!prev||Math.hypot(q[0]-prev[0],q[1]-prev[1])>m.r*.32){ctx.moveTo(q[0],q[1]);drawing=true;}else ctx.lineTo(q[0],q[1]);
      prev=q;
    }
  }
  function geoRings(geometry){
    if(!geometry)return[];
    if(geometry.type==='Polygon')return geometry.coordinates;
    if(geometry.type==='MultiPolygon')return geometry.coordinates.flat();
    return[];
  }
  function selectedGeoRow(){return globe.rows.find(x=>x.name===state.geoUi?.selected)||globe.rows[0]||null;}
  function wrapLon(value){return ((Number(value||0)+540)%360)-180;}
  function outsideChina(lon,lat){return lon<72.004||lon>137.8347||lat<.8293||lat>55.8271;}
  function gcjTransformLat(x,y){return -100+2*x+3*y+.2*y*y+.1*x*y+.2*Math.sqrt(Math.abs(x))+(20*Math.sin(6*x*Math.PI)+20*Math.sin(2*x*Math.PI))*2/3+(20*Math.sin(y*Math.PI)+40*Math.sin(y/3*Math.PI))*2/3+(160*Math.sin(y/12*Math.PI)+320*Math.sin(y*Math.PI/30))*2/3;}
  function gcjTransformLon(x,y){return 300+x+2*y+.1*x*x+.1*x*y+.1*Math.sqrt(Math.abs(x))+(20*Math.sin(6*x*Math.PI)+20*Math.sin(2*x*Math.PI))*2/3+(20*Math.sin(x*Math.PI)+40*Math.sin(x/3*Math.PI))*2/3+(150*Math.sin(x/12*Math.PI)+300*Math.sin(x/30*Math.PI))*2/3;}
  function wgs84ToGcj02(coord){
    const lon=Number(coord?.[0]||0),lat=Number(coord?.[1]||0);if(outsideChina(lon,lat))return[lon,lat];
    let dLat=gcjTransformLat(lon-105,lat-35),dLon=gcjTransformLon(lon-105,lat-35),radLat=lat/180*Math.PI;
    let magic=Math.sin(radLat);magic=1-.00669342162296594323*magic*magic;const sqrtMagic=Math.sqrt(magic);
    dLat=dLat*180/((6378245*(1-.00669342162296594323))/(magic*sqrtMagic)*Math.PI);dLon=dLon*180/(6378245/sqrtMagic*Math.cos(radLat)*Math.PI);
    return[lon+dLon,lat+dLat];
  }
  function gcj02ToWgs84(coord){const lon=Number(coord?.[0]||0),lat=Number(coord?.[1]||0);if(outsideChina(lon,lat))return[lon,lat];const shifted=wgs84ToGcj02([lon,lat]);return[lon*2-shifted[0],lat*2-shifted[1]];}
  function mapLatLng(coord){const shifted=wgs84ToGcj02(coord);return[shifted[1],shifted[0]];}
  function mapCenterWgs(){if(!globe.map)return[globe.lon,globe.lat];const center=globe.map.getCenter();return gcj02ToWgs84([center.lng,center.lat]);}
  function nearestPlace(entries,lon,lat){
    let best=null;
    Object.entries(entries).forEach(([name,value])=>{
      const coord=Array.isArray(value)?value:value.coord;if(!coord)return;
      const dx=wrapLon(coord[0]-lon)*Math.cos((lat+coord[1])*.5*Math.PI/180),dy=coord[1]-lat,score=dx*dx+dy*dy;
      if(!best||score<best.score)best={name,coord,score};
    });
    return best;
  }
  function syncGlobeFromMap(){
    if(!globe.map)return;
    const center=mapCenterWgs();globe.lon=wrapLon(center[0]);globe.lat=Math.max(-70,Math.min(70,center[1]));
    globe.zoom=Math.max(.86,Math.min(GLOBE_MAP_THRESHOLD-.06,.86+(globe.map.getZoom()-2)*.12));
  }
  function mapZoomFromGlobe(){return Math.max(3,Math.min(6,Math.round(3+(globe.zoom-1)*3)));}
  function updateMapModeUi(){
    const card=$('geo-map-card');if(!card)return;
    card.classList.toggle('is-map',globe.mode==='map');
    $('geo-map-mode')?.querySelectorAll('[data-geo-map-mode]').forEach(b=>b.classList.toggle('active',b.dataset.geoMapMode===globe.mode));
    const hint=card.querySelector('.geo-globe-hint');if(hint)hint.textContent=globe.mode==='map'?'地图细看 · 缩小到全球自动返回地球':'拖动旋转 · 滚轮缩放 · 放大后进入地图';
    updateMapBreadcrumb(globe.mode==='map'?null:selectedGeoRow());
  }
  function updateMapBreadcrumb(row){
    const box=$('geo-map-breadcrumb');if(!box)return;
    let parts=['数据总览'];
    if(globe.mode==='map'){
      if(row)parts=[row.country,row.province,row.city,row.district].filter(Boolean);
      else if(globe.map){
        const center=mapCenterWgs(),country=nearestPlace(COUNTRY_DATA,center[0],center[1]),city=nearestPlace(CITY_DATA,center[0],center[1]);
        const cityInfo=city?.score<400?CITY_DATA[city.name]:null,countryName=cityInfo?.country||country?.name;
        parts=[countryName];if(globe.map.getZoom()>=6&&city?.score<120)parts.push(cityInfo?.province,city.name);parts=[...new Set(parts.filter(Boolean))];
      }
    }
    box.innerHTML='<button type="button" data-geo-map-home>全球</button>'+parts.map(x=>`<span>›</span><b>${esc(x)}</b>`).join('');
  }
  function initDetailedMap(){
    if(globe.map||!$('geo-detail-map'))return globe.map;
    if(!window.L){$('geo-map-offline')?.classList.add('show');return null;}
    globe.map=L.map('geo-detail-map',{zoomControl:false,minZoom:2,maxZoom:18,worldCopyJump:true,preferCanvas:true,scrollWheelZoom:true,zoomAnimation:true,fadeAnimation:true,wheelDebounceTime:25,wheelPxPerZoomLevel:70}).setView(mapLatLng([globe.lon,globe.lat]),MAP_ENTRY_ZOOM);
    const tiles=L.tileLayer('https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',{maxZoom:18,maxNativeZoom:18,subdomains:'1234',attribution:'© 高德地图'}).addTo(globe.map);
    tiles.on('tileload',()=>{$('geo-map-offline')?.classList.remove('show');globe.tileErrors=0;});
    tiles.on('tileerror',()=>{globe.tileErrors++;if(globe.tileErrors>8)$('geo-map-offline')?.classList.add('show');});
    L.control.scale({imperial:false,position:'bottomright'}).addTo(globe.map);
    globe.map.on('moveend',()=>{if(globe.mode!=='map')return;syncGlobeFromMap();updateMapBreadcrumb();});
    globe.map.on('zoomend',()=>{
      renderDetailedMarkers(false);if(globe.mode!=='map')return;syncGlobeFromMap();updateMapBreadcrumb();
      if(!globe.suppressMapSwitch&&globe.map.getZoom()<=MAP_GLOBE_THRESHOLD)setMapMode('globe',{fromMap:true});
    });
    return globe.map;
  }
  function markerColor(row){
    const view=state.geoUi?.view||'all';
    if(view==='events')return COLORS.event;
    if(view==='leads')return COLORS.lead;
    if(view==='customers')return COLORS.customer;
    if(row.customers)return COLORS.customer;
    if(row.leads)return COLORS.lead;
    return COLORS.event;
  }
  function markerValue(row){
    const view=state.geoUi?.view||'all';
    return view==='events'?row.events:view==='leads'?row.leads:view==='customers'?row.customers:row.events+row.leads+row.customers;
  }
  function pointKindLabel(kind){return kind==='event'?'市场活动':kind==='lead'?'市场线索':'签约客户';}
  function isLocatedPoint(point){return point?.precision==='exact'||point?.precision==='building'||point?.precision==='address';}
  function precisionLabel(precision){return precision==='building'?'大厦级 API 定位':precision==='address'?'地址级 API 定位':precision==='exact'?'已保存精确坐标':precision==='district'?'区县中心临时定位':precision==='city'?'城市中心临时定位':precision==='province'?'省级中心临时定位':precision==='country'?'国家中心临时定位':'等待大厦自动定位';}
  function pointPopup(point){
    const resolved=point.displayAddress&&point.displayAddress!==point.address?`<small class="geo-resolved-address">识别结果：${esc(point.displayAddress)}</small>`:'';
    const failure=point.lookupError?`<div class="geo-record-error"><b>定位失败</b><span>${esc(point.lookupError)}</span></div>`:'';
    return `<div class="geo-record-popup"><span class="geo-record-kind ${point.kind}">${pointKindLabel(point.kind)}</span><b>${esc(point.title)}</b>${point.subtitle?`<small>${esc(point.subtitle)}</small>`:''}<p>${esc(point.address||'未填写大厦、园区或场馆')}</p>${resolved}${failure}<div class="geo-record-popup-foot"><span class="geo-precision ${isLocatedPoint(point)?'exact':'approximate'}">${precisionLabel(point.precision)}</span><span class="geo-record-actions"><button type="button" data-geo-record-kind="${point.kind}" data-geo-record-id="${esc(point.id)}">打开记录</button></span></div></div>`;
  }
  function approximateGroups(){
    const groups=new Map();globe.points.filter(point=>!isLocatedPoint(point)&&point.coord).forEach(point=>{const key=`${point.coord[0].toFixed(4)}:${point.coord[1].toFixed(4)}`;if(!groups.has(key))groups.set(key,{coord:point.coord,points:[]});groups.get(key).points.push(point);});return [...groups.values()];
  }
  function approximatePopup(group){
    const first=group.points[0],items=group.points.slice(0,8).map(point=>`<li><span><span class="geo-record-kind ${point.kind}">${pointKindLabel(point.kind)}</span>${esc(point.title)}</span><button type="button" data-geo-record-kind="${point.kind}" data-geo-record-id="${esc(point.id)}">打开</button></li>`).join('');
    return `<div class="geo-record-popup geo-record-popup-group"><b>${esc(first.location?.name||'区域中心')} · ${fmtNum(group.points.length)} 条记录</b><small>${precisionLabel(first.precision)}</small><p>当前为区域临时点，不代表真实建筑位置；补充大厦、园区或场馆名称后会自动解析。</p><ul>${items}</ul>${group.points.length>8?`<small>另有 ${fmtNum(group.points.length-8)} 条，可通过筛选缩小范围后查看。</small>`:''}</div>`;
  }
  function geocodeIssuePoints(){return globe.points.filter(point=>point.lookupError);}
  function geocodeCounts(){
    const located=globe.points.filter(isLocatedPoint).length,temporary=globe.points.filter(point=>!isLocatedPoint(point)&&point.coord).length,pending=globe.points.filter(point=>point.canGeocode).length,failed=geocodeIssuePoints().length;
    return{located,temporary,pending,failed};
  }
  function geocodeEta(count){const seconds=Math.ceil(Math.max(0,count)*GEOCODE_DELAY_MS/1000);return seconds<60?`约 ${seconds} 秒`:`约 ${Math.ceil(seconds/60)} 分钟`;}
  function renderLocationStatus(){
    const box=$('geo-location-status');if(!box)return;const counts=geocodeCounts(),task=globe.locateState;
    box.classList.toggle('running',!!task?.running);box.classList.toggle('has-error',counts.failed>0);
    if(task?.running){const remaining=Math.max(0,task.total-task.done),progress=task.total?Math.min(1,task.done/task.total):0;box.innerHTML=`<span class="geo-location-copy"><b>正在通过 API 解析地址 ${fmtNum(task.done)} / ${fmtNum(task.total)}</b><small>${esc(task.current||'准备解析大厦、园区或场馆')} · ${geocodeEta(remaining)}</small></span><span class="geo-location-progress" aria-hidden="true"><i style="--geo-progress:${progress}"></i></span><button type="button" data-geo-locate-stop>停止</button>`;return;}
    box.innerHTML=`<span class="geo-location-copy"><b>API 定位 ${fmtNum(counts.located)} · 临时定位 ${fmtNum(counts.temporary)}</b><small>${counts.pending?`待自动定位 ${fmtNum(counts.pending)} 条`:counts.failed?'部分地址未能解析':'地址已完成 API 解析'} · OpenStreetMap 地址服务</small></span>${counts.failed?`<button type="button" data-geo-locate-issues>失败 ${fmtNum(counts.failed)}</button>`:''}`;
  }
  function renderLocationIssues(){
    const box=$('geo-location-issues');if(!box)return;const points=geocodeIssuePoints();box.classList.toggle('show',globe.showLocateIssues&&points.length>0);
    if(!points.length){box.innerHTML='';return;}
    box.innerHTML=`<div class="geo-location-issues-head"><span><b>未识别 ${fmtNum(points.length)} 条</b><small>将优先匹配大厦，找不到时使用道路/门牌级 API 坐标</small></span><button type="button" data-geo-locate-issues-close aria-label="关闭定位失败清单">×</button></div><ul>${points.map(point=>`<li><span><b>${esc(point.title)}</b><small>地址：${esc(point.address||'未填写固定建筑')}</small>${point.lookupQuery?`<small>查询：${esc(point.lookupQuery)}</small>`:''}<em>${esc(point.lookupError)}${point.lookupErrorCode?`（${esc(point.lookupErrorCode)}）`:''}</em></span><button type="button" data-geo-record-kind="${point.kind}" data-geo-record-id="${esc(point.id)}">打开记录</button></li>`).join('')}</ul><div class="geo-location-issues-foot"><button type="button" data-geo-locate-retry>API 重新定位失败项</button><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap 数据说明</a></div>`;
  }
  function addressCacheKey(address){let hash=2166136261;for(const char of cleanText(address).toLowerCase()){hash^=char.charCodeAt(0);hash=Math.imul(hash,16777619);}return(hash>>>0).toString(36);}
  function readGeocodeCache(){try{const value=JSON.parse(localStorage.getItem(GEOCODE_CACHE_KEY)||'{}');return value&&typeof value==='object'?value:{};}catch(_){return{};}}
  function writeGeocodeCache(cache){try{const entries=Object.entries(cache).sort((a,b)=>String(b[1]?.updatedAt||'').localeCompare(String(a[1]?.updatedAt||''))).slice(0,500);localStorage.setItem(GEOCODE_CACHE_KEY,JSON.stringify(Object.fromEntries(entries)));}catch(_){}
  }
  function geocodeErrorReason(error){
    if(error?.code==='TIMEOUT')return'地理编码服务响应超时，请稍后点击“重新定位失败项”';
    if(error?.name==='AbortError')return'定位已停止';
    if(error?.code==='NO_BUILDING'||error?.code==='NO_RESULT')return'未找到可确认的大厦/园区/场馆或道路坐标，请补充更完整地址后重试';
    if(error?.code==='NOMINATIM_UNAVAILABLE')return cleanText(error?.serverMessage)||'Nominatim 当前网络不可达，备用地址服务尚未授权启用';
    if(error?.status===429)return'地理编码服务请求频率受限，请稍后点击“重新定位失败项”';
    if(error?.status===403)return'地理编码服务拒绝请求，请检查云端代理配置';
    if(error?.status>=500)return`地理编码服务暂时不可用（HTTP ${error.status}），请稍后重试`;
    if(error?.status)return`地理编码请求失败（HTTP ${error.status}）`;
    return'浏览器无法连接同源地理编码代理，请确认页面通过云端域名或本地 HTTP 服务打开';
  }
  function isBuildingGeocodeHit(hit){
    if(!hit||typeof hit!=='object')return false;
    const address=hit.address||{},type=cleanText(hit.addresstype||hit.type).toLowerCase(),category=cleanText(hit.class||hit.category).toLowerCase();
    if(['building','house','amenity','office','shop','tourism','commercial','industrial','warehouse'].includes(type))return true;
    if(['building','amenity','office','shop','tourism'].includes(category))return true;
    if(['building','house_number','amenity','office','shop','tourism','commercial','industrial','warehouse'].some(key=>cleanText(address[key])))return true;
    return BUILDING_PLACE_RE.test(cleanText(hit.display_name));
  }
  function isAddressGeocodeHit(hit){
    if(!hit||typeof hit!=='object')return false;
    const address=hit.address||{},type=cleanText(hit.addresstype||hit.type).toLowerCase(),category=cleanText(hit.class||hit.category).toLowerCase();
    if(['country','state','region','county','city','town','village','municipality','postcode','continent'].includes(type))return false;
    if(cleanText(address.house_number))return true;
    if(cleanText(address.road||address.pedestrian||address.street||address.residential))return true;
    return ['highway','place','residential','road'].includes(category)&&!!cleanText(hit.display_name);
  }
  async function fetchGeocode(candidates,signal){
    let requested=0,addressFallback=null;
    for(const address of candidates){
      if(requested)await waitGeocodeDelay();requested++;
      const params=new URLSearchParams({format:'jsonv2',addressdetails:'1',limit:'5','accept-language':'zh-CN',q:address});
      let response,payload,hits=[],responseProvider='';
      try{
        response=await fetch(`${geocodeEndpoint()}?${params}`,{signal,headers:{Accept:'application/json','Accept-Language':'zh-CN'}});
        const contentType=cleanText(response.headers.get('Content-Type')).toLowerCase();
        if(!response.ok){let serverError=null;try{serverError=await response.json();}catch(_){}const error=new Error(serverError?.error?.message||`HTTP ${response.status}`);error.status=response.status;error.code=serverError?.error?.code||'';error.serverMessage=serverError?.error?.message||'';error.query=serverError?.error?.query||address;throw error;}
        if(!contentType.includes('application/json')){const error=new Error('同源地理编码接口返回了网页而不是JSON');error.code='PROXY_NOT_DEPLOYED';error.query=address;throw error;}
        payload=await response.json();hits=Array.isArray(payload)?payload:[];responseProvider=cleanText(response.headers.get('X-Market-Geocode-Proxy'));
      }catch(proxyError){
        if(proxyError?.name==='AbortError')throw proxyError;
        const photonParams=new URLSearchParams({limit:'5',q:address}),photonResponse=await fetch(`${PHOTON_ENDPOINT}?${photonParams}`,{signal,headers:{Accept:'application/json','Accept-Language':'zh-CN'}});
        if(!photonResponse.ok){const error=new Error(`同源代理不可用；Photon HTTP ${photonResponse.status}`);error.status=photonResponse.status;error.code='PHOTON_HTTP';error.query=address;throw error;}
        hits=photonHits(await photonResponse.json());responseProvider='photon';
      }
      const buildingHit=hits.find(isBuildingGeocodeHit),hit=buildingHit||hits.find(isAddressGeocodeHit),lng=validCoordinate(hit?.lon,-180,180),lat=validCoordinate(hit?.lat,-90,90);
      if(hit&&lng!==null&&lat!==null){const result={lng,lat,displayName:cleanText(hit.display_name)||address,query:address,precision:buildingHit?'building':'address',provider:cleanText(hit._provider)||responseProvider||'nominatim'};if(buildingHit)return result;if(!addressFallback)addressFallback=result;}
    }
    if(addressFallback)return addressFallback;
    const error=new Error('no building result');error.code='NO_BUILDING';error.query=candidates.join('；');throw error;
  }
  async function fetchGeocodeWithAi(point,candidates,signal){
    try{return await fetchGeocode(candidates,signal);}catch(error){
      if(error?.code!=='NO_BUILDING'||typeof window.eventAiImportTest?.normalizeGeoAddress!=='function')throw error;
      try{
        const ai=await window.eventAiImportTest.normalizeGeoAddress(point.address),aiCandidates=(ai?.queries||[]).filter(query=>!candidates.includes(query));
        if(!aiCandidates.length)throw error;
        return await fetchGeocode(aiCandidates,signal);
      }catch(aiError){
        if(aiError===error)throw error;
        error.aiMessage=cleanText(aiError?.message||aiError);throw error;
      }
    }
  }
  function applyGeocodeResult(point,result){
    const precision=result.precision||'building',now=new Date().toISOString();Object.assign(point.item,{geo_lng:Number(result.lng.toFixed(7)),geo_lat:Number(result.lat.toFixed(7)),geo_precision:precision,geo_provider:result.provider||'nominatim',geo_display_name:result.displayName||'',geo_lookup_address:point.address,geo_lookup_query:result.query||'',geo_lookup_strategy:GEOCODE_STRATEGY,geo_lookup_error:'',geo_lookup_error_code:'',geo_updated_at:now});
    Object.assign(point,{coord:[result.lng,result.lat],precision,canGeocode:false,lookupError:'',lookupErrorCode:'',displayAddress:result.displayName||'',provider:result.provider||'nominatim'});
  }
  function applyGeocodeFailure(point,error){
    const reason=geocodeErrorReason(error),code=error?.code||error?.status||'NETWORK';Object.assign(point.item,{geo_lng:null,geo_lat:null,geo_precision:null,geo_provider:'nominatim',geo_display_name:'',geo_lookup_address:point.address,geo_lookup_query:error?.query||'',geo_lookup_strategy:GEOCODE_STRATEGY,geo_lookup_error:reason,geo_lookup_error_code:code,geo_updated_at:new Date().toISOString()});
    Object.assign(point,{canGeocode:false,lookupError:reason,lookupErrorCode:String(code),lookupQuery:error?.query||'',provider:'nominatim'});
  }
  function cloneDashboardData(){return JSON.parse(JSON.stringify(state.data));}
  function stopAutoGeocoding(){const task=globe.locateState;if(!task?.running)return;task.cancelled=true;task.controller?.abort();task.current='正在停止';renderLocationStatus();}
  function waitGeocodeDelay(){return new Promise(resolve=>setTimeout(resolve,GEOCODE_DELAY_MS));}
  async function persistGeocodeBatch(task,batchSnapshot){
    if(!task.dirty)return batchSnapshot;
    try{
      await Promise.resolve(typeof persist==='function'?persist('保存大厦自动定位结果'):null);
      task.dirty=0;
      return cloneDashboardData();
    }catch(error){
      state.data=batchSnapshot;
      if(typeof normalizeData==='function')normalizeData();
      throw error;
    }
  }
  async function startAutoGeocoding({retry=false}={}){
    if(globe.locateState?.running)return;
    const queue=globe.points.filter(point=>point.address&&!storedCoordinate(point.item)&&(retry?point.lookupError:point.canGeocode));
    if(!queue.length){renderLocationStatus();renderLocationIssues();return;}
    const task=globe.locateState={running:true,cancelled:false,total:queue.length,done:0,success:0,failed:0,current:'准备解析地址',controller:null,dirty:0,bypassCache:retry};let batchSnapshot=cloneDashboardData();renderLocationStatus();renderLocationIssues();
    const cache=readGeocodeCache();
    try{
      for(const point of queue){
        if(task.cancelled)break;task.current=`${pointKindLabel(point.kind)} · ${point.title}`;renderLocationStatus();
        const candidates=buildingAddressCandidates(point),cacheKey=addressCacheKey(`${GEOCODE_STRATEGY}|${candidates.join('|')}`),cached=!task.bypassCache?cache[cacheKey]:null;
        try{
          let result=cached?.lng!=null&&cached?.lat!=null?cached:null;
          if(!result){task.controller=new AbortController();let timedOut=false;const timer=setTimeout(()=>{timedOut=true;task.controller?.abort();},GEOCODE_TIMEOUT_MS);try{result=await fetchGeocodeWithAi(point,candidates,task.controller.signal);}catch(error){if(timedOut)error.code='TIMEOUT';throw error;}finally{clearTimeout(timer);task.controller=null;}}
          if(task.cancelled)break;applyGeocodeResult(point,result);task.success++;cache[cacheKey]={lng:result.lng,lat:result.lat,displayName:result.displayName,query:result.query||'',precision:result.precision||'building',strategy:GEOCODE_STRATEGY,updatedAt:new Date().toISOString()};writeGeocodeCache(cache);
        }catch(error){if(task.cancelled)break;applyGeocodeFailure(point,error);task.failed++;}
        task.done++;task.dirty++;renderLocationStatus();renderLocationIssues();
        if(task.dirty>=5){batchSnapshot=await persistGeocodeBatch(task,batchSnapshot);renderDetailedMarkers(false);}
        if(task.done<task.total&&!cached)await waitGeocodeDelay();
      }
      batchSnapshot=await persistGeocodeBatch(task,batchSnapshot);
    }catch(error){
      task.running=false;task.current='';task.dirty=0;
      const refreshed=regionDataset();globe.rows=refreshed.rows;globe.points=refreshed.points;renderDetailedMarkers(false);renderLocationStatus();renderLocationIssues();
      toast(`大厦自动定位结果保存失败：${error?.message||error}，未保存的本批结果已撤销`);
      return;
    }
    task.running=false;task.current='';
    const refreshed=regionDataset();globe.rows=refreshed.rows;globe.points=refreshed.points;renderDetailedMarkers(false);renderLocationIssues();
    if(task.cancelled)toast(`大厦自动定位已停止，已完成 ${task.done} / ${task.total} 条`);else if(task.failed)toast(`大厦自动定位完成：成功 ${task.success} 条，失败 ${task.failed} 条`);else toast(`大厦自动定位完成：${task.success} 条`);
  }
  function openGeoRecord(kind,id){
    if(kind==='event'){showView('eventlib');requestAnimationFrame(()=>openEventDetail?.(id));return;}
    if(kind==='lead'){showView('entry-lead');requestAnimationFrame(()=>editLead?.(id));return;}
    showView('entry-cust');requestAnimationFrame(()=>editCustomer?.(id));
  }
  function renderDetailedMarkers(focusSelected=false){
    const map=initDetailedMap();if(!map)return;
    if(globe.mapLayer)globe.mapLayer.remove();
    globe.mapLayer=L.layerGroup().addTo(map);
    const permanent=map.getZoom()>=13;
    globe.points.filter(isLocatedPoint).forEach(point=>{
      const color=COLORS[point.kind],marker=L.circleMarker(mapLatLng(point.coord),{radius:7,color:'#fff',weight:2,fillColor:color,fillOpacity:.94,className:`geo-leaf-marker geo-leaf-marker-${point.kind}`}).addTo(globe.mapLayer);
      marker.bindTooltip(point.title,{permanent,direction:'top',offset:[0,-8],className:'geo-map-tooltip',opacity:.96});marker.bindPopup(pointPopup(point),{closeButton:true,maxWidth:330,className:'geo-record-leaflet-popup'});
    });
    approximateGroups().forEach(group=>{
      const kinds=new Set(group.points.map(point=>point.kind)),color=kinds.size===1?COLORS[[...kinds][0]]:'#64748b',radius=Math.min(17,7+Math.sqrt(group.points.length)*2.4),marker=L.circleMarker(mapLatLng(group.coord),{radius,color,weight:2,dashArray:'3 3',fillColor:'#fff',fillOpacity:.88,className:'geo-leaf-marker geo-leaf-marker-approximate'}).addTo(globe.mapLayer);
      marker.bindTooltip(`${group.points[0].location?.name||'区域中心'} · ${group.points.length}`,{permanent:permanent&&group.points.length<4,direction:'top',offset:[0,-radius],className:'geo-map-tooltip',opacity:.96});marker.bindPopup(approximatePopup(group),{closeButton:true,maxWidth:330,className:'geo-record-leaflet-popup'});
    });
    renderLocationStatus();
    renderLocationIssues();
    const row=selectedGeoRow();
    if(focusSelected&&row){
      const level=state.geoUi?.level||'city',zoom=level==='district'?14:level==='city'?10:level==='province'?7:5;
      globe.mapFitted=true;
      const mapPoint=mapLatLng(row.coord);map.flyTo(mapPoint,zoom,{duration:.65});
      setTimeout(()=>{globe.mapLayer?.eachLayer(layer=>{const ll=layer.getLatLng?.();if(ll&&Math.abs(ll.lat-mapPoint[0])<.0001&&Math.abs(ll.lng-mapPoint[1])<.0001)layer.openPopup?.();});},720);
    }else if(!globe.mapFitted&&globe.rows.length){
      const pointCoords=globe.points.map(point=>point.coord).filter(Boolean),bounds=L.latLngBounds((pointCoords.length?pointCoords:globe.rows.map(row=>row.coord)).map(mapLatLng));
      map.fitBounds(bounds,{padding:[52,52],maxZoom:7});globe.mapFitted=true;
    }
  }
  function setMapMode(mode,{focus=false,fromMap=false}={}){
    const next=mode==='map'?'map':'globe',row=focus?selectedGeoRow():null;
    if(next==='globe'){
      if((fromMap||globe.mode==='map')&&globe.map)syncGlobeFromMap();
      globe.mode='globe';updateMapModeUi();requestAnimationFrame(drawGlobe);return;
    }
    if(row){globe.lon=row.coord[0];globe.lat=row.coord[1];globe.zoom=Math.max(globe.zoom,1.42);}
    globe.mode='map';updateMapModeUi();
    requestAnimationFrame(()=>{
      const map=initDetailedMap();if(!map)return;map.invalidateSize(true);globe.suppressMapSwitch=true;
      const level=state.geoUi?.level||'city',zoom=row?(level==='district'?14:level==='city'?10:level==='province'?7:5):mapZoomFromGlobe();
      const targetCoord=row?.coord||[globe.lon,globe.lat],mapPoint=mapLatLng(targetCoord);
      map.setView(mapPoint,zoom,{animate:true});globe.mapFitted=true;renderDetailedMarkers(false);updateMapBreadcrumb(row);startAutoGeocoding();
      setTimeout(()=>{globe.suppressMapSwitch=false;if(globe.mode==='map'&&map.getZoom()<=MAP_GLOBE_THRESHOLD){setMapMode('globe',{fromMap:true});return;}if(row)globe.mapLayer?.eachLayer(layer=>{const ll=layer.getLatLng?.();if(ll&&Math.abs(ll.lat-mapPoint[0])<.0001&&Math.abs(ll.lng-mapPoint[1])<.0001)layer.openPopup?.();});},520);
    });
  }
  function resetDetailedMap(){
    const map=initDetailedMap();if(!map)return;globe.mapFitted=false;
    const pointCoords=globe.points.map(point=>point.coord).filter(Boolean),coords=pointCoords.length?pointCoords:globe.rows.map(row=>row.coord);if(coords.length){const bounds=L.latLngBounds(coords.map(mapLatLng));map.fitBounds(bounds,{padding:[52,52],maxZoom:9});globe.mapFitted=true;}else map.setView(mapLatLng([105,34.5]),4);
  }
  function boxesOverlap(a,b){return !(a.right<b.left||a.left>b.right||a.bottom<b.top||a.top>b.bottom);}
  function drawGlobeLabel(ctx,m,item,kind,boxes){
    const p=project(item.coord[0],item.coord[1],m);if(!p||p[2]<.16)return;
    const style=kind==='continent'?{font:'700 13px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif',fill:'rgba(25,73,111,.66)',pad:6}:kind==='country'?{font:'650 10px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif',fill:'rgba(35,77,111,.8)',pad:5}:{font:'600 9px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif',fill:'rgba(41,80,112,.86)',pad:4};
    ctx.font=style.font;const width=ctx.measureText(item.name).width,height=kind==='continent'?16:12,box={left:p[0]-width/2-style.pad,top:p[1]-height/2-style.pad/2,right:p[0]+width/2+style.pad,bottom:p[1]+height/2+style.pad/2};
    if(boxes.some(x=>boxesOverlap(x,box)))return;boxes.push(box);
    if(kind==='city'){ctx.beginPath();ctx.arc(p[0],p[1]+8,1.8,0,Math.PI*2);ctx.fillStyle='rgba(0,113,227,.7)';ctx.fill();}
    ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineWidth=3;ctx.strokeStyle='rgba(247,252,255,.92)';ctx.strokeText(item.name,p[0],p[1]);ctx.fillStyle=style.fill;ctx.fillText(item.name,p[0],p[1]);ctx.restore();
    globe.navHits.push({left:box.left,top:box.top,right:box.right,bottom:box.bottom,name:item.name,coord:item.coord,kind});
  }
  function drawGlobeLabels(ctx,m){
    const boxes=[];globe.navHits=[];
    if(globe.zoom<1.2)CONTINENT_LABELS.forEach(item=>drawGlobeLabel(ctx,m,item,'continent',boxes));
    if(globe.zoom>=.88)Object.entries(COUNTRY_DATA).forEach(([name,coord])=>drawGlobeLabel(ctx,m,{name,coord},'country',boxes));
    if(globe.zoom>=1.18){
      const priority=new Set(globe.rows.map(row=>row.city||row.name));
      Object.entries(CITY_DATA).sort(([a],[b])=>(priority.has(b)?1:0)-(priority.has(a)?1:0)).forEach(([name,value])=>drawGlobeLabel(ctx,m,{name,coord:value.coord},'city',boxes));
    }
  }
  function globeHitAt(x,y){
    const data=[...globe.hits].reverse().find(hit=>Math.hypot(x-hit.x,y-hit.y)<=hit.r);if(data)return {type:'data',...data};
    const place=[...globe.navHits].reverse().find(hit=>x>=hit.left&&x<=hit.right&&y>=hit.top&&y<=hit.bottom);return place?{type:'place',...place}:null;
  }
  function openGlobePlace(hit){
    if(!hit?.coord)return;globe.lon=hit.coord[0];globe.lat=hit.coord[1];globe.zoom=Math.max(globe.zoom,hit.kind==='city'?1.52:1.28);state.geoUi.selected='';setMapMode('map');
  }
  function drawGlobe(){
    const m=canvasMetrics();if(!m)return;const {ctx,w,h,cx,cy,r}=m;
    ctx.clearRect(0,0,w,h);
    ctx.save();ctx.globalAlpha=.55;ctx.strokeStyle='#8fc5f6';ctx.lineWidth=1;
    [[1.25,.22,-.15],[1.12,.34,.18],[.9,.42,-.33]].forEach(([sx,sy,rot])=>{ctx.save();ctx.translate(cx,cy);ctx.rotate(rot);ctx.scale(1,sy);ctx.beginPath();ctx.arc(0,0,r*sx,0,Math.PI*2);ctx.stroke();ctx.restore();});ctx.restore();
    const ocean=ctx.createRadialGradient(cx-r*.3,cy-r*.36,r*.08,cx,cy,r*1.06);ocean.addColorStop(0,'#ffffff');ocean.addColorStop(.42,'#eef8ff');ocean.addColorStop(.78,'#cfe9fb');ocean.addColorStop(1,'#93c9ee');
    ctx.save();ctx.shadowColor='rgba(36,132,206,.22)';ctx.shadowBlur=28;ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fillStyle=ocean;ctx.fill();ctx.restore();
    ctx.save();ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.clip();
    ctx.strokeStyle='rgba(81,153,210,.17)';ctx.lineWidth=.7;
    for(let lat=-60;lat<=60;lat+=20){ctx.beginPath();const pts=[];for(let lon=-180;lon<=180;lon+=4)pts.push([lon,lat]);traceGeoLine(ctx,pts,m);ctx.stroke();}
    for(let lon=-180;lon<180;lon+=30){ctx.beginPath();const pts=[];for(let lat=-86;lat<=86;lat+=3)pts.push([lon,lat]);traceGeoLine(ctx,pts,m);ctx.stroke();}
    const features=window.WORLD_GEO?.features||[];
    ctx.fillStyle='rgba(255,255,255,.52)';ctx.strokeStyle='rgba(72,145,205,.52)';ctx.lineWidth=.72;
    features.forEach(f=>geoRings(f.geometry).forEach(ring=>{ctx.beginPath();traceGeoLine(ctx,ring,m);ctx.fill();ctx.stroke();}));
    const shade=ctx.createLinearGradient(cx-r,cy-r,cx+r,cy+r);shade.addColorStop(0,'rgba(255,255,255,.22)');shade.addColorStop(.62,'rgba(67,153,214,0)');shade.addColorStop(1,'rgba(32,111,177,.16)');ctx.fillStyle=shade;ctx.fillRect(cx-r,cy-r,r*2,r*2);ctx.restore();
    ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.strokeStyle='rgba(76,155,216,.65)';ctx.lineWidth=1.2;ctx.stroke();
    drawGlobeLabels(ctx,m);
    globe.hits=[];
    const max={events:Math.max(1,...globe.rows.map(x=>x.events)),leads:Math.max(1,...globe.rows.map(x=>x.leads)),customers:Math.max(1,...globe.rows.map(x=>x.customers))};
    const defs=[['events','event',-8],['leads','lead',0],['customers','customer',8]];
    globe.rows.forEach((row,rowIndex)=>{
      const p=project(row.coord[0],row.coord[1],m);if(!p)return;
      if(row.name===globe.selected||row.name===globe.hover){
        const pulse=.5+.5*Math.sin((globe.pulse||0)/420),radius=row.name===globe.hover?21:18+pulse*5;
        ctx.beginPath();ctx.arc(p[0],p[1],radius,0,Math.PI*2);ctx.strokeStyle=row.name===globe.hover?'rgba(0,113,227,.72)':'rgba(0,113,227,.3)';ctx.lineWidth=row.name===globe.hover?2:1.5;ctx.stroke();
      }
      defs.forEach(([key,type,offset])=>{if(!visibleMetric(key)||!row[key])return;const size=4+Math.sqrt(row[key]/max[key])*10;const x=p[0]+offset,y=p[1];ctx.beginPath();ctx.arc(x,y,size,0,Math.PI*2);ctx.fillStyle=COLORS[type]+'b8';ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='rgba(255,255,255,.88)';ctx.stroke();globe.hits.push({x,y,r:size+5,name:row.name});});
      if(row.name===globe.selected||row.name===globe.hover||rowIndex<3){ctx.font='600 11px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif';ctx.fillStyle='#1c3550';ctx.shadowColor='rgba(255,255,255,.95)';ctx.shadowBlur=4;ctx.fillText(row.name,p[0]+13,p[1]-10);ctx.shadowBlur=0;}
    });
    if(!globe.rows.length){ctx.fillStyle='#71869a';ctx.font='500 12px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif';ctx.textAlign='center';ctx.fillText('补充所在地后，区域分布会自动显示在地球上',cx,cy);ctx.textAlign='start';}
  }
  function hideGlobeTooltip(){
    const hadHover=!!globe.hover;globe.hover=null;globe.hoverNav=null;const tip=$('geo-globe-tooltip'),canvas=$('geo-globe');if(tip)tip.classList.remove('show');if(canvas&&!globe.drag)canvas.style.cursor='grab';if(hadHover&&globe.mode==='globe')drawGlobe();
  }
  function showGlobeTooltip(name,clientX,clientY){
    const tip=$('geo-globe-tooltip'),card=$('geo-map-card');if(!tip||!card)return;
    const row=globe.rows.find(x=>x.name===name);if(!row){hideGlobeTooltip();return;}
    globe.hover=row.name;const canvas=$('geo-globe');if(canvas)canvas.style.cursor='pointer';
    tip.innerHTML=`<b>${esc(row.name)}</b><span>活动<strong>${fmtNum(row.events)} 场</strong></span><span>线索<strong>${fmtNum(row.leads)} 条</strong></span><span>客户<strong>${fmtNum(row.customers)} 家</strong></span><span>营业额<strong>${geoMoney(row.revenue)}</strong></span>`;
    const rect=card.getBoundingClientRect(),left=Math.max(10,Math.min(rect.width-182,clientX-rect.left+14)),top=Math.max(52,Math.min(rect.height-128,clientY-rect.top+14));
    tip.style.left=`${left}px`;tip.style.top=`${top}px`;tip.classList.add('show');drawGlobe();
  }
  function showGlobePlaceTooltip(hit,clientX,clientY){
    const tip=$('geo-globe-tooltip'),card=$('geo-map-card'),canvas=$('geo-globe');if(!tip||!card||!hit){hideGlobeTooltip();return;}
    globe.hoverNav=hit.name;if(canvas)canvas.style.cursor='pointer';tip.innerHTML=`<b>${esc(hit.name)}</b><span>${hit.kind==='continent'?'洲级总览':hit.kind==='country'?'国家视图':'城市视图'}<strong>进入地图 ›</strong></span>`;
    const rect=card.getBoundingClientRect(),left=Math.max(10,Math.min(rect.width-182,clientX-rect.left+14)),top=Math.max(52,Math.min(rect.height-88,clientY-rect.top+14));tip.style.left=`${left}px`;tip.style.top=`${top}px`;tip.classList.add('show');
  }
  function animateGlobe(){
    if(globe.animationFrame||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
    const tick=ts=>{globe.animationFrame=requestAnimationFrame(tick);if(ts-globe.lastPaint<72)return;globe.lastPaint=ts;globe.pulse=ts;if(globe.mode==='globe'&&!document.hidden&&$('view-region')?.classList.contains('active'))drawGlobe();};
    globe.animationFrame=requestAnimationFrame(tick);
  }
  function selectRegion(name,{openMap=true}={}){
    if(!name)return;state.geoUi.selected=name;renderGeoDashboard();
    if(openMap)setMapMode('map',{focus:true});
  }
  function selectGeoView(view){
    if(!['all','events','leads','customers'].includes(view))return;
    state.geoUi.view=view;state.geoUi.selected='';globe.mapFitted=false;renderGeoDashboard();
  }
  function adjustGlobeZoom(delta){
    globe.zoom=Math.max(GLOBE_MIN_ZOOM,Math.min(GLOBE_MAP_THRESHOLD,globe.zoom+delta));
    if(globe.zoom>=GLOBE_MAP_THRESHOLD)setMapMode('map');else drawGlobe();
  }
  function jumpToPlace(key){
    const place=QUICK_PLACES[key];if(!place)return;globe.lon=place.coord[0];globe.lat=place.coord[1];globe.zoom=place.globeZoom;state.geoUi.selected='';
    if(key==='global'){setMapMode('globe');return;}
    if(globe.mode==='map'){
      const map=initDetailedMap();if(!map)return;globe.suppressMapSwitch=true;map.flyTo(mapLatLng(place.coord),place.mapZoom,{duration:.7});setTimeout(()=>{globe.suppressMapSwitch=false;if(globe.mode==='map'&&map.getZoom()<=MAP_GLOBE_THRESHOLD)setMapMode('globe',{fromMap:true});},760);
    }else drawGlobe();
  }
  function bindGeo(){
    if($('geo-globe')?.dataset.bound)return;$('geo-globe').dataset.bound='1';
    bindRangeControls('geo',()=>state.geoUi,{onChange:renderGeoDashboard});
    $('geo-view-seg').addEventListener('click',e=>{const b=e.target.closest('[data-geo-view]');if(!b)return;selectGeoView(b.dataset.geoView);});
    $('geo-kpis').addEventListener('click',e=>{const b=e.target.closest('[data-geo-kpi-view]');if(!b)return;selectGeoView(b.dataset.geoKpiView);});
    $('geo-level').addEventListener('change',e=>{state.geoUi.level=e.target.value;state.geoUi.selected='';renderGeoDashboard();});
    $('geo-source').addEventListener('change',e=>{state.geoUi.source=e.target.value;state.geoUi.selected='';renderGeoDashboard();});
    $('geo-event-mode').addEventListener('change',e=>{state.geoUi.eventMode=e.target.value;state.geoUi.selected='';renderGeoDashboard();});
    $('geo-clear').onclick=()=>{Object.assign(state.geoUi,{rangeMode:'all',rangeStart:'',rangeEnd:'',view:'all',level:'city',source:'all',eventMode:'all',selected:'',rankLimit:'5',tableQuery:'',tableLimit:'5'});globe.lon=105;globe.lat=25;globe.zoom=1;globe.mapFitted=false;setMapMode('globe');renderGeoDashboard();};
    $('geo-rank-limit').addEventListener('change',e=>{state.geoUi.rankLimit=e.target.value;renderGeoRank(regionDataset());});
    $('geo-table-query').addEventListener('input',e=>{state.geoUi.tableQuery=e.target.value;renderGeoTable(regionDataset());window.DashboardModuleWorkspaces?.region(regionDataset());});
    $('geo-table-limit').addEventListener('change',e=>{state.geoUi.tableLimit=e.target.value;renderGeoTable(regionDataset());window.DashboardModuleWorkspaces?.region(regionDataset());});
    $('geo-rank').addEventListener('click',e=>selectRegion(e.target.closest('[data-geo-region]')?.dataset.geoRegion));
    $('geo-table').addEventListener('click',e=>selectRegion(e.target.closest('[data-geo-region]')?.dataset.geoRegion));
    $('geo-map-mode').addEventListener('click',e=>{const b=e.target.closest('[data-geo-map-mode]');if(b)setMapMode(b.dataset.geoMapMode);});
    $('geo-map-breadcrumb').addEventListener('click',e=>{if(e.target.closest('[data-geo-map-home]')){globe.lon=105;globe.lat=25;globe.zoom=.84;setMapMode('globe');}});
    $('geo-map-card').addEventListener('click',e=>{
      if(e.target.closest('[data-geo-locate-stop]')){stopAutoGeocoding();return;}
      if(e.target.closest('[data-geo-locate-retry]')){globe.showLocateIssues=false;renderLocationIssues();startAutoGeocoding({retry:true});return;}
      if(e.target.closest('[data-geo-locate-issues]')){globe.showLocateIssues=true;renderLocationIssues();return;}
      if(e.target.closest('[data-geo-locate-issues-close]')){globe.showLocateIssues=false;renderLocationIssues();return;}
      const record=e.target.closest('[data-geo-record-kind][data-geo-record-id]');if(record)openGeoRecord(record.dataset.geoRecordKind,record.dataset.geoRecordId);
    });
    $('geo-quick-place')?.addEventListener('change',e=>jumpToPlace(e.target.value));
    $('geo-zoom-in').onclick=()=>{if(globe.mode==='map')globe.map?.zoomIn();else adjustGlobeZoom(.16);};
    $('geo-zoom-out').onclick=()=>{if(globe.mode==='map')globe.map?.zoomOut();else adjustGlobeZoom(-.13);};
    $('geo-reset-view').onclick=()=>{if(globe.mode==='map')resetDetailedMap();else{globe.lon=105;globe.lat=25;globe.zoom=1;drawGlobe();}};
    $('geo-fullscreen').onclick=async()=>{const card=$('geo-map-card');try{if(!document.fullscreenElement)await card.requestFullscreen();else await document.exitFullscreen();}catch(_){card.classList.toggle('fullscreen-fallback');}setTimeout(()=>{globe.map?.invalidateSize(true);drawGlobe();},120);};
    document.addEventListener('fullscreenchange',()=>setTimeout(()=>{globe.map?.invalidateSize(true);drawGlobe();},100));
    const canvas=$('geo-globe');
    canvas.addEventListener('pointerdown',e=>{globe.drag={x:e.clientX,y:e.clientY,lon:globe.lon,lat:globe.lat,moved:false};canvas.classList.add('dragging');try{canvas.setPointerCapture(e.pointerId);}catch(_){}});
    canvas.addEventListener('pointermove',e=>{
      if(globe.drag){const dx=e.clientX-globe.drag.x,dy=e.clientY-globe.drag.y;if(Math.abs(dx)+Math.abs(dy)>4)globe.drag.moved=true;globe.lon=((globe.drag.lon-dx*.32+540)%360)-180;globe.lat=Math.max(-70,Math.min(70,globe.drag.lat+dy*.25));hideGlobeTooltip();drawGlobe();return;}
      const rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top,hit=globeHitAt(x,y);
      if(hit?.type==='data')showGlobeTooltip(hit.name,e.clientX,e.clientY);else if(hit?.type==='place')showGlobePlaceTooltip(hit,e.clientX,e.clientY);else hideGlobeTooltip();
    });
    const stop=e=>{if(!globe.drag)return;const moved=globe.drag.moved;globe.drag=null;canvas.classList.remove('dragging');if(!moved){const rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top,hit=globeHitAt(x,y);if(hit?.type==='data')selectRegion(hit.name);else if(hit?.type==='place')openGlobePlace(hit);}};
    canvas.addEventListener('pointerup',stop);canvas.addEventListener('pointercancel',()=>{globe.drag=null;canvas.classList.remove('dragging');});
    canvas.addEventListener('pointerleave',hideGlobeTooltip);
    canvas.addEventListener('wheel',e=>{e.preventDefault();adjustGlobeZoom(e.deltaY<0?.14:-.1);},{passive:false});
    if(window.ResizeObserver){globe.observer=new ResizeObserver(()=>{if(globe.mode==='map')globe.map?.invalidateSize(false);else drawGlobe();});globe.observer.observe($('geo-map-card'));}
  }
  function init(){
    state.geoUi=Object.assign({rangeMode:'all',rangeStart:'',rangeEnd:'',view:'all',level:'city',source:'all',eventMode:'all',selected:'',rankLimit:'5',tableQuery:'',tableLimit:'5'},state.geoUi||{});
    bindGeo();
    const baseRenderAll=renderAll;
    renderAll=function(){baseRenderAll();renderGeoDashboard();};
    const baseShowView=showView;
    showView=function(name){baseShowView(name);if(name==='region')requestAnimationFrame(renderGeoDashboard);};
    renderGeoDashboard();
    animateGlobe();
  }
  window.regionDashboardTest={render:renderGeoDashboard,selectGeoView,openRecord:openGeoRecord,selectRegion,dataset:regionDataset,locationOf:geoLocationOf,pointOf:recordPoint,resolveAddress:resolveAddressText,stripAddressUnitDetails,buildingAddressCandidates,isBuildingGeocodeHit,isAddressGeocodeHit,geocodeStrategy:GEOCODE_STRATEGY,setMapMode,jumpToPlace,startAutoGeocoding,stopAutoGeocoding,setMapZoom:zoom=>globe.map?.setZoom(zoom),getGlobe:()=>({lon:globe.lon,lat:globe.lat,zoom:globe.mode==='map'?(globe.map?.getZoom()||0):globe.zoom,hits:globe.hits.length,navHits:globe.navHits.length,sampleHit:globe.hits[0]||null,sampleNavHit:globe.navHits[0]||null,mode:globe.mode,mapReady:!!globe.map,mapCenter:globe.map?globe.map.getCenter():null,mapMarkers:globe.mapLayer?.getLayers?.().length||0,mapPoints:globe.points.map(point=>({id:point.id,kind:point.kind,title:point.title,address:point.address,precision:point.precision,coord:point.coord,lookupError:point.lookupError})),locateState:globe.locateState?{running:globe.locateState.running,total:globe.locateState.total,done:globe.locateState.done,success:globe.locateState.success,failed:globe.locateState.failed}:null,mapProvider:'高德中文地图',geocoder:'Nominatim',geocodeStrategy:GEOCODE_STRATEGY})};
  init();
})();
