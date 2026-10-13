/* =====================================================================
 * 市场部经营看板 - 业务协调层脚本目录
 * ---------------------------------------------------------------------
 * 1. 常量 / 全局 state            STORE_KEY ~ state
 * 2. 持久化 / 备份层               load / persist / readBackups / createBackup*
 * 3. 工具函数                      esc / n / fmt* / splitList / safeId
 * 4. 数据规整层                    normalizeData / ensureProductCatalog / migrate*
 * 5. 索引与配色                    maps(缓存) / channelPalette / channelTone
 * 6. 计算层                        归因 customerAttributionUnits / aggregateByTier2(缓存) / totalAgg
 * 7. 渲染层                        renderAll -> renderKpis / renderValueTable / renderPivot / renderLists / 图表
 * 8. 录入与编辑                    save/edit/delete 各类(活动/线索/客户/营业额/渠道)
 * 9. 导入导出 / 快照 / 事件绑定     exportJSON / snapshotHTML / bind
 * 说明: maps() 与 aggregateByTier2() 在一次 renderAll 内做缓存, 数据变更经 persist/renderAll 失效。
 * ===================================================================== */

const STORE_KEY = 'marketing-dashboard-v1';
const BACKUP_KEY = 'marketing-dashboard-backups-v1';
const COLUMN_UI_KEY = 'marketing-dashboard-column-ui-v1';
const BACKUP_KEEP = 20;
const ACTIVITY_CODE_RULE_VERSION = 'yyyymm-tier3-tier4-v2';
const ACTIVITY_CODE_RULE_LABEL = 'YYYYMM-三级渠道-四级渠道,未命名时按 01/02 递增';
window.DASHBOARD_CLOUD = true;
const CLOUD_TOKEN_KEY = 'marketing-dashboard-cloud-session-v1';
const CLOUD_CONFIG_SOURCE = window.MARKET_SUPABASE_CONFIG || window.MARKET_CLOUD_CONFIG || {};
const CLOUD_CONFIG = {
  url: CLOUD_CONFIG_SOURCE.url || CLOUD_CONFIG_SOURCE.supabaseUrl || '',
  anonKey: CLOUD_CONFIG_SOURCE.anonKey || CLOUD_CONFIG_SOURCE.supabaseAnonKey || ''
};
let cloudSession = null;
let cloudAccess = {role:'viewer',display_name:'',permissions:['view'],source:'pending'};
let cloudLastData = null;
let cloudLastLocalData = null;
let cloudLastUpdatedAt = null;
let cloudSaveQueue = Promise.resolve();
let cloudSavePending = 0;
let cloudSaveConflict = false;
let cloudRefreshPromise = null;
let cloudAuthBound = false;
let appBound = false;
const CLOUD_ROLE_LABELS = {admin:'管理员',editor:'编辑',reviewer:'审核',viewer:'只读'};
function cloudCan(permission){return !!cloudAccess?.permissions?.includes(permission);}
window.DashboardAccess = {
  isCloud:true,
  can:cloudCan,
  get role(){return cloudAccess?.role||'viewer';},
  get label(){return CLOUD_ROLE_LABELS[cloudAccess?.role]||'只读';},
  get source(){return cloudAccess?.source||'pending';}
};
const $ = (id) => document.getElementById(id);
function isConcreteChannelValue(v){ return !!v && v !== 'all' && v !== 'follow'; }
function setControlDisabled(id, disabled){
  const el = typeof id === 'string' ? $(id) : id;
  if(el) el.disabled = !!disabled;
}
function defaultListUi(){
  return {
    activity:{q:'',rangeMode:'year',rangeStart:'',rangeEnd:'',tier1:'all',tier2:'all',tier3:'all',tier4:'all',sort:'date',sortDir:'desc',freeze:1,rows:6},
    lead:{q:'',rangeMode:'year',rangeStart:'',rangeEnd:'',tier1:'all',tier2:'all',activity:'all',status:'all',level:'all',starred:'all',owner:'all',sort:'date_desc',freeze:1,rows:6},
    leadSummary:{rangeMode:'year',rangeStart:'',rangeEnd:'',owner:'all'},
    customer:{q:'',rangeMode:'year',rangeStart:'',rangeEnd:'',tier1:'all',tier2:'all',activity:'all',product:'all',owner:'all',channelStatus:'all',sort:'sign_desc',freeze:1,rows:6},
    revenue:{q:'',rangeMode:'year',rangeStart:'',rangeEnd:'',rangeDimension:'revenue',tier1:'all',tier2:'all',tier3:'all',sort:'month_desc',freeze:1,rows:6,trendMode:'all',trendN:5,trendShowLegend:false}
  };
}
function defaultValueUi(){
  return {rangeMode:'year', rangeStart:'', rangeEnd:'', tier1:'follow', tier2:'follow', tier3:'follow', leads:'all', rows:6, pivotRows:6};
}
let state = { data: null, filters: { rangeMode:'year', rangeStart:'', rangeEnd:'', period:'all', tier1: 'all', tier2: 'all', tier3: 'all', costView:'total', revenueView:'all', attributionMode:'primary', attributionWindow:'period', cplCosts:['exhibition','travel','labor','ad_spend'], valueFreeze:2, pivotFreeze:2, pivotView:'table', moneyUnit:'wan', expRangeMode:'year', expRangeStart:'', expRangeEnd:'' }, valueUi: defaultValueUi(), listUi: defaultListUi(), exposureRegionUi:{dateMode:'year',dateStart:'',dateEnd:''}, columnUi:{}, editingActivity: null, editingLead: null, editingCustomer: null, editingEvent:null, eventScheduleDraft:[], eventHistoryDraft:[], eventTaskDraft:[], eventFileDraft:[], eventUi:{q:'',rangeMode:'year',rangeStart:'',rangeEnd:'',type:'all',status:'all',grade:'all',quick:'all',starredOnly:false,detailTab:'overview',section:'overview',calendarMonth:'',listLimit:'5',sortDir:'desc',taskQ:'',taskStatus:'open',taskOwner:'all',taskEvent:'all'}, customerProductDraft: [], customerProductMarketDraft:{continent:'',country:''}, customerActivityDraft: [], leadDemandDraft: [], leadContinentDraft: [], leadCountryDraft: [], customerActivityUi:{tier1:'all',tier2:'all',activity:'all',tier4:'all'}, _needsPersist:false };
const bulkSelection = {activity:new Set(), lead:new Set(), customer:new Set(), revenue:new Set(), exposure:new Set()};
// Only deleted rows are retained for undo, never an entire old dashboard snapshot.
const undoCollections={leads:r=>String(r.id),customers:r=>String(r.id),revenues:r=>`${r.customer}\u001f${r.month}`,exposures:r=>String(r.id),promotion_projects:r=>String(r.id),promotion_contents:r=>String(r.id),promotion_deliveries:r=>String(r.id),promotion_followups:r=>String(r.id)};
let currentUndo=null,undoTimer=0,undoWorking=false;
const undoSession=()=>window.DASHBOARD_CLOUD?(typeof cloudSession!=='undefined'?cloudSession?.user?.id||'signed-out':'signed-out'):'local';
function emitUndoState(){document.dispatchEvent(new CustomEvent('dashboard:undo-state'));}
function clearUndo(){clearTimeout(undoTimer);currentUndo=null;emitUndoState();}
function offerUndo(record){
  if(window.DASHBOARD_SNAPSHOT||undoWorking)return;
  clearTimeout(undoTimer);currentUndo={...record,session:undoSession(),expires:Date.now()+30000};
  undoTimer=setTimeout(()=>{if(!undoWorking)clearUndo();},30000);emitUndoState();
}
function rememberDeletionUndo(before,label){
  if(undoWorking)return;
  if(!String(label).includes('删除')){
    const changes=[];
    for(const [collection,key] of Object.entries(undoCollections))for(const old of before[collection]||[]){
      const row=(state.data[collection]||[]).find(r=>key(r)===key(old));if(!row)continue;
      const fields=[...new Set([...Object.keys(old),...Object.keys(row)])].filter(k=>k!=='updated_at'&&JSON.stringify(old[k])!==JSON.stringify(row[k]));
      if(fields.length)changes.push({collection,key:key(old),fields,old:clone(old),next:clone(row)});
    }
    if(changes.length)offerUndo({kind:'edit',label:`${label} · ${changes.length} 条记录`,changes});
    return;
  }
  const entries=[];
  for(const [collection,key] of Object.entries(undoCollections)){
    const current=new Set((state.data[collection]||[]).map(key));
    const rows=(before[collection]||[]).filter(row=>!current.has(key(row)));
    if(rows.length)entries.push({collection,rows:clone(rows)});
  }
  if(!entries.length)return;
  const dependencies=[];
  const add=(collection,keyField,key)=>{if(key&&(before[collection]||[]).some(row=>String(row[keyField])===String(key)))dependencies.push({collection,keyField,key:String(key)});};
  for(const entry of entries)for(const row of entry.rows){
    if(entry.collection==='revenues')add('customers','id',row.customer);
    if(entry.collection==='leads'){
      add('customers','id',row.customer_id);add('activities','code',row.activity_code);
      if(row.tier2_id&&(before.channels?.tier2||[]).some(channel=>channel.id===row.tier2_id))dependencies.push({collection:'tier2',keyField:'id',key:String(row.tier2_id)});
    }
    if(entry.collection==='customers')for(const code of row.activity_codes||[])add('activities','code',code);
    if(entry.collection==='exposures')add('exposure_channels','id',row.channel_id);
  }
  offerUndo({kind:'deletion',label:`已删除 ${entries.reduce((sum,entry)=>sum+entry.rows.length,0)} 条记录`,entries,dependencies});
}
async function undoLastOperation(){
  const record=currentUndo;
  if(!record||undoWorking)return false;
  if(Date.now()>record.expires||record.session!==undoSession()){clearUndo();toast('撤销已过期或账号已切换');return false;}
  if(window.DASHBOARD_SNAPSHOT){clearUndo();return false;}
  if(window.__dashboardCloudPending||window.__dashboardOnlinePending){toast('当前仍在同步，请稍后撤销');return false;}
  if(record.kind==='deletion'){
    for(const entry of record.entries){const key=undoCollections[entry.collection],existing=new Set((state.data[entry.collection]||[]).map(key));if(entry.rows.some(row=>existing.has(key(row)))){toast('记录已存在或发生冲突，未执行撤销');return false;}}
    for(const dependency of record.dependencies){
      const restored=record.entries.find(entry=>entry.collection===dependency.collection)?.rows||[];
      const current=dependency.collection==='tier2'?state.data.channels?.tier2||[]:state.data[dependency.collection]||[];
      if(![...current,...restored].some(row=>String(row[dependency.keyField])===dependency.key)){toast('关联记录已变化，未执行撤销');return false;}
    }
  }
  undoWorking=true;clearTimeout(undoTimer);emitUndoState();
  try{
    if(record.kind==='deletion'){
      const before=clone(state.data);
      for(const entry of record.entries)state.data[entry.collection]=[...(state.data[entry.collection]||[]),...clone(entry.rows)];
      if(!await persistStateChange(before,'撤销删除记录',{failurePrefix:'撤销未保存'}))return false;
      clearAggCache();renderAll();renderExposureList();renderExposureDash();
    }else if(record.kind==='edit'){
      for(const c of record.changes){const row=(state.data[c.collection]||[]).find(r=>undoCollections[c.collection](r)===c.key);if(!row||c.fields.some(k=>JSON.stringify(row[k])!==JSON.stringify(c.next[k]))){toast('相关字段已有新修改，未执行撤销');return false;}}
      const before=clone(state.data);
      for(const c of record.changes){const row=state.data[c.collection].find(r=>undoCollections[c.collection](r)===c.key);for(const k of c.fields){if(c.old[k]===undefined)delete row[k];else row[k]=clone(c.old[k]);}}
      if(!await persistStateChange(before,'撤销编辑记录',{failurePrefix:'撤销未保存'}))return false;
      clearAggCache();renderAll();
    }else if(record.apply&&await record.apply()===false)return false;
    currentUndo=null;toast('已撤销');return true;
  }catch(error){toast(`撤销失败：${error.message||error}`);return false;}
  finally{
    undoWorking=false;
    if(currentUndo){const remaining=currentUndo.expires-Date.now();if(remaining>0)undoTimer=setTimeout(clearUndo,remaining);else currentUndo=null;}
    emitUndoState();
  }
}
window.DashboardUndo={recordDeletion:rememberDeletionUndo,offer:offerUndo,clear:clearUndo,undo:undoLastOperation,pending:()=>currentUndo?{label:currentUndo.label,expires:currentUndo.expires,busy:undoWorking,kind:currentUndo.kind}:null};

function bulkCheckHtml({label,kind,value='',all=false,checked=false}){
  const attr=all?`data-bulk-all="${esc(kind)}"`:`data-bulk-row="${esc(kind)}" value="${esc(value)}"`;
  return `<label class="bulk-check-target" title="${esc(label)}"><input class="bulk-check" type="checkbox" aria-label="${esc(label)}" ${attr}${checked?' checked':''}></label>`;
}

const LEAD_TYPE_MAP = {
  '贸易型货主':'出口品牌商',
  '出口品牌/制造商':'出口品牌商',
  '出口品牌商/制造商':'出口品牌商',
  '出口品牌':'出口品牌商',
  '制造商':'出口品牌商',
  '供应链型出口客户':'出口品牌商',
  '跨境物流服务商':'物流同行',
  '物流服务商':'物流同行',
  '货代同行':'货代同行',
  '跨境卖家':'跨境卖家',
  '平台客户':'平台客户'
};
const LEAD_STATUS_MAP = {
  '新线索':'new',
  '已联系':'contacted',
  '有效线索':'valid',
  '商机':'opportunity',
  '已转客户':'converted',
  '无效':'invalid',
  '暂缓':'paused',
  new:'new',
  contacted:'contacted',
  valid:'valid',
  opportunity:'opportunity',
  converted:'converted',
  invalid:'invalid',
  paused:'paused'
};
const LEAD_LEVEL_MAP = {A:'A',B:'B',C:'C',D:'D','A级':'A','B级':'B','C级':'C','D级':'D'};
const DEFAULT_LEAD_DEMANDS = ['清关T01','清关T11','尾程账号','海外仓','提派业务','卡派业务','FBA送仓','清转派','卡车转运','海运T01','美国海运','欧洲海运'];
const LEAD_DEMAND_ALIASES = {
  't01':'清关T01','清关t01':'清关T01','t11':'清关T11','清关t11':'清关T11',
  '尾程账号':'尾程账号','账号派送':'尾程账号','尾程账号派送':'尾程账号',
  '海外仓':'海外仓','提派':'提派业务','提派业务':'提派业务','卡派':'卡派业务','卡派业务':'卡派业务',
  'fba':'FBA送仓','fba送仓':'FBA送仓','清转派':'清转派','卡车转运':'卡车转运','提转':'卡车转运',
  '海运t01':'海运T01','美国海运':'美国海运','欧洲海运':'欧洲海运'
};
function canonicalLeadDemand(value){
  const clean=String(value||'').trim(),key=clean.toLowerCase().replace(/\s+/g,'');
  return DEFAULT_LEAD_DEMANDS.includes(clean)?clean:(LEAD_DEMAND_ALIASES[key]||'');
}
function classifyLeadDemandValues(demandValue,profileValue=''){
  const demands=[],profiles=splitList(profileValue),unresolved=[];
  splitList(demandValue).forEach(value=>{
    const product=canonicalLeadDemand(value);
    if(product)demands.push(product);
    else if(/清关|仓|派|转运|送仓|海运|尾程|fba|t0?1|t11/i.test(value))unresolved.push(value);
    else profiles.push(value);
  });
  return{demands:uniqueList(demands),profiles:uniqueList(profiles),unresolved:uniqueList(unresolved)};
}
// Unicode CLDR 洲别数据（含国家和常用地区），避免导入时因国家目录不完整而静默丢失。
const COUNTRY_GROUPS = [
  {name:'亚洲',countries:['阿富汗','阿拉伯联合酋长国','阿曼','阿塞拜疆','巴基斯坦','巴勒斯坦领土','巴林','不丹','朝鲜','东帝汶','菲律宾','格鲁吉亚','哈萨克斯坦','韩国','吉尔吉斯斯坦','柬埔寨','卡塔尔','科威特','老挝','黎巴嫩','马尔代夫','马来西亚','蒙古','孟加拉国','缅甸','尼泊尔','日本','塞浦路斯','沙特阿拉伯','斯里兰卡','塔吉克斯坦','中国台湾','泰国','土耳其','土库曼斯坦','文莱','乌兹别克斯坦','新加坡','叙利亚','亚美尼亚','也门','伊拉克','伊朗','以色列','印度','印度尼西亚','约旦','越南','中国','中国澳门','中国香港']},
  {name:'欧洲',countries:['阿尔巴尼亚','爱尔兰','爱沙尼亚','安道尔','奥地利','奥兰群岛','白俄罗斯','保加利亚','北马其顿','比利时','冰岛','波兰','波斯尼亚和黑塞哥维那','丹麦','德国','俄罗斯','法国','法罗群岛','梵蒂冈','芬兰','根西岛','荷兰','黑山','捷克','科索沃','克罗地亚','拉脱维亚','立陶宛','列支敦士登','卢森堡','罗马尼亚','马恩岛','马耳他','摩尔多瓦','摩纳哥','挪威','葡萄牙','瑞典','瑞士','萨克岛','塞尔维亚','圣马力诺','斯洛伐克','斯洛文尼亚','斯瓦尔巴和扬马延','乌克兰','西班牙','希腊','匈牙利','意大利','英国','泽西岛','直布罗陀']},
  {name:'美洲',countries:['阿根廷','阿鲁巴','安圭拉','安提瓜和巴布达','巴巴多斯','巴哈马','巴拉圭','巴拿马','巴西','百慕大','波多黎各','玻利维亚','伯利兹','布韦岛','多米尼加共和国','多米尼克','厄瓜多尔','法属圭亚那','法属圣马丁','福克兰群岛','哥伦比亚','哥斯达黎加','格林纳达','格陵兰','古巴','瓜德罗普','圭亚那','海地','荷属加勒比区','荷属圣马丁','洪都拉斯','加拿大','开曼群岛','库拉索','马提尼克','美国','美属维尔京群岛','蒙特塞拉特','秘鲁','墨西哥','南乔治亚和南桑威奇群岛','尼加拉瓜','萨尔瓦多','圣巴泰勒米','圣基茨和尼维斯','圣卢西亚','圣皮埃尔和密克隆群岛','圣文森特和格林纳丁斯','苏里南','特克斯和凯科斯群岛','特立尼达和多巴哥','危地马拉','委内瑞拉','乌拉圭','牙买加','英属维尔京群岛','智利']},
  {name:'非洲',countries:['阿尔及利亚','埃及','埃塞俄比亚','安哥拉','贝宁','博茨瓦纳','布基纳法索','布隆迪','赤道几内亚','多哥','厄立特里亚','法属南部领地','佛得角','冈比亚','刚果（布）','刚果（金）','吉布提','几内亚','几内亚比绍','加纳','加纳利群岛','加蓬','津巴布韦','喀麦隆','科摩罗','科特迪瓦','肯尼亚','莱索托','利比里亚','利比亚','留尼汪','卢旺达','马达加斯加','马拉维','马里','马约特','毛里求斯','毛里塔尼亚','摩洛哥','莫桑比克','纳米比亚','南非','南苏丹','尼日尔','尼日利亚','塞拉利昂','塞内加尔','塞舌尔','圣多美和普林西比','圣赫勒拿','斯威士兰','苏丹','索马里','坦桑尼亚','突尼斯','乌干达','西撒哈拉','休达及梅利利亚','英属印度洋领地','赞比亚','乍得','中非共和国']},
  {name:'大洋洲',countries:['澳大利亚','巴布亚新几内亚','北马里亚纳群岛','大洋洲边远群岛','法属波利尼西亚','斐济','关岛','赫德岛和麦克唐纳群岛','基里巴斯','科科斯（基林）群岛','库克群岛','马绍尔群岛','美国本土外小岛屿','美属萨摩亚','密克罗尼西亚','瑙鲁','纽埃','诺福克岛','帕劳','皮特凯恩群岛','萨摩亚','圣诞岛','所罗门群岛','汤加','图瓦卢','托克劳','瓦利斯和富图纳','瓦努阿图','新喀里多尼亚','新西兰']}
];

const CUSTOMER_PRODUCT_MARKETS = {
  countries:{
    '美国':['清关T01','清关T11','尾程账号','海外仓','提派业务','卡派业务','FBA送仓','清转派','卡车转运','海运T01','美国海运']
  },
  continents:{
    '欧洲':['欧洲海运']
  }
};

function clone(obj){ return JSON.parse(JSON.stringify(obj)); }
function seedData(){
  const inline=$('seed-data');
  if(inline?.textContent?.trim())return JSON.parse(inline.textContent);
  if(window.DASHBOARD_SEED)return clone(window.DASHBOARD_SEED);
  throw new Error('看板初始数据未加载');
}
function dataSignature(dataOrText){
  try{
    const obj = typeof dataOrText === 'string' ? JSON.parse(dataOrText) : clone(dataOrText);
    if(obj?.meta) delete obj.meta.updated_at;
    return JSON.stringify(obj);
  }catch(_){
    return String(dataOrText || '');
  }
}
function backupStats(data){
  return {
    activities: data?.activities?.length || 0,
    leads: data?.leads?.length || 0,
    customers: data?.customers?.length || 0,
    revenues: data?.revenues?.length || 0,
    projects: data?.projects?.length || 0,
    project_tasks: data?.project_tasks?.length || 0
  };
}
// backup-storage.js: classic-script API loaded by index.html.
function migrateExposureChannelsFromSeed(){
  // 兼容老 localStorage: 旧版本可能 exposure_channels 为空, 这里把 seed 里新增的渠道合并进去(不覆盖用户已改动的)
  if(window.DASHBOARD_SNAPSHOT) return;
  const seed = seedData();
  const seedExp = Array.isArray(seed.exposure_channels) ? seed.exposure_channels : [];
  if(!seedExp.length) return;
  const cur = state.data.exposure_channels = Array.isArray(state.data.exposure_channels) ? state.data.exposure_channels : [];
  const byId = new Map(cur.map(c=>[c.id, c]));
  let added = 0;
  for(const c of seedExp){
    if(!byId.has(c.id)){
      cur.push({...c});
      added++;
    }
  }
  if(added > 0){
    // 按 order 排序, 然后重新分配
    cur.sort((a,b)=>(a.order||0)-(b.order||0));
    cur.forEach((c,i)=>{ if(c.order == null) c.order = i+1; });
    state._needsPersist = true;
    console.log(`[migrate] exposure_channels: +${added} (now ${cur.length})`);
  }
}
function cloudConfigReady(){
  return !!(CLOUD_CONFIG.url && CLOUD_CONFIG.anonKey && !String(CLOUD_CONFIG.url).includes('YOUR_'));
}
function cloudApiUrl(path){
  return String(CLOUD_CONFIG.url || '').replace(/\/+$/,'') + path;
}
function cloudAuthHeaders(extra={}){
  return {
    apikey: CLOUD_CONFIG.anonKey || '',
    Authorization: `Bearer ${cloudSession?.access_token || ''}`,
    ...extra
  };
}

// Realtime 只负责通知有新版本，数据仍通过 REST 拉取并复用下面的版本校验/三方合并。
let cloudRealtimeSocket = null;
let cloudRealtimeHeartbeat = null;
let cloudRealtimeWatchdog = null;
let cloudRealtimeReconnectTimer = null;
let cloudRealtimeFlushTimer = null;
let cloudRealtimeReconnectAttempt = 0;
let cloudRealtimeRef = 0;
let cloudRealtimeJoinRef = '';
let cloudRealtimeLastMessageAt = 0;
let cloudRealtimePendingRecord = null;
let cloudRealtimeApplying = false;
let cloudRealtimeLifecycleBound = false;
let cloudRealtimePendingNotified = false;
let cloudRealtimeLastOwnUpdatedAt = null;
let cloudRealtimeStatus = 'offline';
const cloudRealtimeDirtyEditors = new Set();
const CLOUD_REALTIME_STATUS_LABELS = {
  offline:'实时未连接', connecting:'实时连接中', reconnecting:'实时重连中',
  online:'实时在线', error:'实时连接异常', pending:'有待同步更新'
};

function cloudRealtimeStatusElement(){
  let element=$('cloud-realtime-status');
  if(element) return element;
  const user=$('cloud-user'),copy=user?.querySelector('.cloud-account-copy');
  if(!copy) return null;
  element=document.createElement('span');
  element.id='cloud-realtime-status';
  element.className='cloud-realtime-status';
  copy.appendChild(element);
  return element;
}
function cloudRealtimeSetStatus(status,detail=''){
  cloudRealtimeStatus=String(status||'offline');
  const user=$('cloud-user');
  if(user) user.dataset.cloudStatus=cloudRealtimeStatus;
  const element=cloudRealtimeStatusElement();
  if(element){
    element.dataset.status=cloudRealtimeStatus;
    element.textContent=CLOUD_REALTIME_STATUS_LABELS[cloudRealtimeStatus]||cloudRealtimeStatus;
    element.title=detail||element.textContent;
  }
  window.__dashboardCloudRealtime={
    status:cloudRealtimeStatus,
    connected:cloudRealtimeStatus==='online',
    pending:!!cloudRealtimePendingRecord,
    updatedAt:new Date().toISOString(),
    detail:detail||''
  };
  window.dispatchEvent(new CustomEvent('dashboard:sync-status',{detail:window.__dashboardCloudRealtime}));
}
function cloudRealtimeEndpoint(){
  const source=String(CLOUD_CONFIG.url||'').replace(/\/+$/,'');
  const wsBase=source.replace(/^https:/i,'wss:').replace(/^http:/i,'ws:');
  return `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(CLOUD_CONFIG.anonKey||'')}&vsn=1.0.0`;
}
function cloudRealtimeSend(event,topic,payload={},ref=null){
  if(!cloudRealtimeSocket||cloudRealtimeSocket.readyState!==1)return false;
  const value={topic,event,payload,ref:ref==null?String(++cloudRealtimeRef):String(ref)};
  try{cloudRealtimeSocket.send(JSON.stringify(value));return true;}catch(error){console.warn('cloud realtime send failed',error);return false;}
}
function cloudRealtimePushAuth(){
  if(cloudRealtimeSocket?.readyState===1&&cloudSession?.access_token){
    cloudRealtimeSend('access_token','realtime:public:dashboard_state',{access_token:cloudSession.access_token},null);
  }
}
function cloudRealtimeClearTimers(){
  if(cloudRealtimeHeartbeat){clearInterval(cloudRealtimeHeartbeat);cloudRealtimeHeartbeat=null;}
  if(cloudRealtimeWatchdog){clearInterval(cloudRealtimeWatchdog);cloudRealtimeWatchdog=null;}
  if(cloudRealtimeReconnectTimer){clearTimeout(cloudRealtimeReconnectTimer);cloudRealtimeReconnectTimer=null;}
  if(cloudRealtimeFlushTimer){clearInterval(cloudRealtimeFlushTimer);cloudRealtimeFlushTimer=null;}
}
function cloudRealtimeStop({keepStatus=false}={}){
  cloudRealtimeClearTimers();
  const socket=cloudRealtimeSocket;
  cloudRealtimeSocket=null;
  cloudRealtimePendingRecord=null;
  cloudRealtimeApplying=false;
  cloudRealtimePendingNotified=false;
  cloudRealtimeReconnectAttempt=0;
  cloudRealtimeDirtyEditors.clear();
  if(socket){
    try{socket.onclose=null;socket.close(1000,'client logout');}catch(_){/* noop */}
  }
  if(!keepStatus)cloudRealtimeSetStatus('offline');
}
function cloudRealtimeEditorScope(target){
  if(!target?.closest)return '';
  const view=target.closest('#view-entry-act,#view-entry-lead,#view-entry-cust,#view-entry-rev,#view-entry-exp,#view-channels');
  if(!view)return '';
  if(target.closest('.listtools,.lead-summary-toolbar,.eventlib-toolbar,.event-task-toolbar'))return '';
  const firstCard=[...view.children].find(child=>child.classList?.contains('card'));
  const inEditor=view.id==='view-channels'?target.closest('#chan-editor'):(firstCard?.contains(target)&&target.closest('.formgrid'));
  return inEditor?view.id.replace(/^view-/,''):'';
}
function cloudRealtimeMarkEditorDirty(target){
  const scope=cloudRealtimeEditorScope(target);
  if(scope)cloudRealtimeDirtyEditors.add(scope);
}
function cloudRealtimeClearEditor(scope){
  if(!scope)return;
  cloudRealtimeDirtyEditors.delete(String(scope).replace(/^view-/,''));
  setTimeout(()=>cloudRealtimeMaybeApplyPending?.(),0);
}
function cloudRealtimeClearEditorForSave(view,label){
  const key=String(view||'').replace(/^view-/,'');
  const expected={
    'entry-act':['保存市场活动'],
    'entry-lead':['保存市场线索'],
    'entry-cust':['保存客户'],
    'entry-rev':['保存营业额'],
    'entry-exp':['保存品牌曝光记录']
  };
  if(key==='channels'&&label&&label!=='自动备份')cloudRealtimeClearEditor(key);
  else if(expected[key]?.includes(String(label||'')))cloudRealtimeClearEditor(key);
}
function cloudRealtimeShouldHold(){
  if(cloudSavePending>0||window.__dashboardCloudPending)return true;
  if(cloudRealtimeDirtyEditors.size)return true;
  const active=document.activeElement;
  if(active&&active!==document.body&&active!==document.documentElement&&active.matches?.('input,textarea,select,[contenteditable="true"]')){
    const editor=active.closest('form,.modal-mask.show,.modal.show,[role="dialog"],.event-quick-editor,[data-project-form],[data-pm-form],.pm-modal-backdrop,.project-editor');
    if(editor&&!active.readOnly&&!active.disabled)return true;
  }
  if(document.querySelector('.modal-mask.show,.modal.show,[role="dialog"].show,.event-quick-editor,[data-pm-modal-backdrop],[data-pm-form],.project-editor'))return true;
  const current=typeof state!=='undefined'?state:null;
  const activeView=document.querySelector('.view.active')?.id||'';
  return !!(current && (
    (activeView==='view-entry-act'&&current.editingActivity) ||
    (activeView==='view-entry-lead'&&current.editingLead) ||
    (activeView==='view-entry-cust'&&current.editingCustomer) ||
    (activeView==='view-entry-exp'&&current.editingExposure) ||
    (activeView==='view-eventlib'&&current.editingEvent)
  ));
}
function cloudRealtimeRecordUpdatedAt(record){
  const value=record?.updated_at;
  const parsed=Date.parse(value||'');
  return Number.isFinite(parsed)?parsed:0;
}
function cloudRealtimeIsStale(record){
  const incoming=cloudRealtimeRecordUpdatedAt(record),known=cloudRealtimeRecordUpdatedAt({updated_at:cloudLastUpdatedAt});
  return !!(incoming&&known&&incoming<=known);
}
function cloudRealtimeIsOwn(record){
  // 同一账号也可能同时打开多个设备/标签页，只忽略本页刚刚成功写入的精确版本。
  return !!(cloudRealtimeLastOwnUpdatedAt&&record?.updated_at&&String(record.updated_at)===String(cloudRealtimeLastOwnUpdatedAt));
}
function cloudRealtimeConflict(merge,remote){
  cloudSaveConflict=true;
  window.dashboardCloudConflictReport={
    at:new Date().toISOString(),source:'realtime',
    conflicts:merge?.conflicts||[],local:clone(state.data),remote:clone(remote)
  };
  const sample=(merge?.conflicts||[]).slice(0,3).map(item=>String(item.path||'').replace(/^data\./,'')).filter(Boolean).join('、');
  cloudRealtimeSetStatus('error',sample?`实时更新与当前编辑冲突：${sample}`:'实时更新与当前编辑冲突');
  toast(`其他成员的修改与当前编辑发生冲突${sample?`（${sample}）`:''}，系统已阻止覆盖，请刷新核对`);
}
async function cloudRealtimeApplyPending(record){
  if(cloudRealtimeApplying||cloudRealtimeShouldHold()||!record)return;
  cloudRealtimeApplying=true;
  try{
    const latest=await cloudFetchLatestState();
    if(!latest?.data||cloudRealtimeIsStale(latest))return;
    const remote=cloudEnsureDataShape(latest.data);
    const base=cloudBusinessSnapshot(cloudLastData||{});
    const local=cloudBusinessSnapshot(state.data||{});
    const remoteBusiness=cloudBusinessSnapshot(remote);
    const localChanged=dataSignature(local)!==dataSignature(base);
    let next=remote;
    if(localChanged){
      const merge=window.DashboardCollaboration?.mergeThreeWay(base,local,remoteBusiness);
      if(!merge){cloudRealtimeConflict(null,remote);return;}
      if(merge.conflicts.length){cloudRealtimeConflict(merge,remote);return;}
      const mergedMeta=clone(merge.merged?.meta||remote.meta||{}),remoteMeta=remote.meta||{};
      if(Array.isArray(remoteMeta.change_log))mergedMeta.change_log=clone(remoteMeta.change_log);
      if(remoteMeta.updated_at)mergedMeta.updated_at=remoteMeta.updated_at;
      next={...remote,...merge.merged,meta:mergedMeta};
    }
    state.data=cloudEnsureDataShape(next);
    normalizeData();
    cloudLastData=clone(remote);
    cloudLastLocalData=cloudBusinessSnapshot(remote);
    cloudLastUpdatedAt=latest.updated_at||cloudLastUpdatedAt;
    cloudRealtimePendingNotified=false;
    cloudRealtimeSetStatus('online','已收到其他成员的最新修改');
    window.__dashboardCloudRealtime={...(window.__dashboardCloudRealtime||{}),pending:false,updatedAt:new Date().toISOString()};
    requestAnimationFrame(()=>{
      renderAll();
      window.DashboardHealth?.render();
      window.DashboardProjects?.handleRealtimePatch?.({data:clone(state.data),updatedAt:cloudLastUpdatedAt,source:'realtime'});
    });
    window.dispatchEvent(new CustomEvent('dashboard:cloud-updated',{detail:{data:clone(state.data),remote:clone(remote),updatedAt:cloudLastUpdatedAt,source:'realtime'}}));
  }catch(error){
    console.warn('cloud realtime apply failed',error);
    cloudRealtimeSetStatus('error',error?.message||'实时更新读取失败');
    toast(`实时更新读取失败：${error?.message||error}`);
  }finally{
    cloudRealtimeApplying=false;
    if(cloudRealtimePendingRecord&&!cloudRealtimeShouldHold()){
      const queued=cloudRealtimePendingRecord;cloudRealtimePendingRecord=null;cloudRealtimeApplyPending(queued);
    }
  }
}
function cloudRealtimeReceive(record){
  if(!record||String(record.id||'')!=='main'||cloudRealtimeIsOwn(record)||cloudRealtimeIsStale(record))return;
  cloudRealtimePendingRecord=clone(record);
  cloudRealtimeSetStatus(cloudRealtimeShouldHold()?'pending':'online',cloudRealtimeShouldHold()?'其他成员已更新，当前编辑完成后同步':'收到云端更新');
  if(cloudRealtimeShouldHold()){
    if(!cloudRealtimePendingNotified){
      cloudRealtimePendingNotified=true;
      toast('其他成员已更新看板，当前编辑完成后将自动同步；保存时会校验冲突');
    }
    return;
  }
  const queued=cloudRealtimePendingRecord;cloudRealtimePendingRecord=null;cloudRealtimeApplyPending(queued);
}
function cloudRealtimeHandleMessage(raw){
  let message;
  try{message=JSON.parse(raw?.data??raw);}catch(_){return;}
  cloudRealtimeLastMessageAt=Date.now();
  const payload=message?.payload||{};
  if(message.event==='phx_reply'){
    if(message.ref===cloudRealtimeJoinRef&&payload.status==='ok'){
      cloudRealtimeReconnectAttempt=0;
      cloudRealtimeSetStatus('online','Realtime 已连接');
    }
    if(payload.status==='error'){
      cloudRealtimeSetStatus('error',JSON.stringify(payload.response||payload));
      try{cloudRealtimeSocket?.close(4003,'join rejected');}catch(_){/* noop */}
    }
    return;
  }
  if(message.event==='phx_error'||message.event==='phx_close'){
    cloudRealtimeSetStatus('error','Realtime 频道已关闭');
    try{cloudRealtimeSocket?.close(4004,'channel closed');}catch(_){/* noop */}
    return;
  }
  if(message.event!=='postgres_changes')return;
  const data=payload.data||payload;
  const record=data.record||data.new||payload.record||payload.new;
  const type=String(data.type||data.eventType||payload.eventType||'UPDATE').toUpperCase();
  if(record&&['UPDATE','INSERT'].includes(type))cloudRealtimeReceive(record);
}
function cloudRealtimeScheduleReconnect(){
  if(cloudRealtimeReconnectTimer||!window.DASHBOARD_CLOUD||!cloudSession)return;
  const attempt=Math.min(++cloudRealtimeReconnectAttempt,6);
  const delay=Math.min(30000,1000*(2**(attempt-1)))+Math.round(Math.random()*400);
  cloudRealtimeSetStatus('reconnecting',`将在 ${Math.ceil(delay/1000)} 秒后重连`);
  cloudRealtimeReconnectTimer=setTimeout(()=>{cloudRealtimeReconnectTimer=null;cloudRealtimeStart();},delay);
}
function cloudRealtimeStart(){
  if(!window.DASHBOARD_CLOUD||!cloudSession||!cloudConfigReady()||typeof WebSocket==='undefined'){
    cloudRealtimeSetStatus('offline',typeof WebSocket==='undefined'?'当前浏览器不支持 WebSocket':'等待云端登录');
    return;
  }
  if(cloudRealtimeSocket?.readyState===1||cloudRealtimeSocket?.readyState===0)return;
  if(cloudRealtimeReconnectTimer){clearTimeout(cloudRealtimeReconnectTimer);cloudRealtimeReconnectTimer=null;}
  cloudRealtimeClearTimers();
  cloudRealtimeSetStatus(cloudRealtimeReconnectAttempt?'reconnecting':'connecting');
  let socket;
  try{socket=new WebSocket(cloudRealtimeEndpoint());}catch(error){cloudRealtimeSetStatus('error',error?.message||'WebSocket 创建失败');cloudRealtimeScheduleReconnect();return;}
  cloudRealtimeSocket=socket;
  const topic='realtime:public:dashboard_state';
  socket.onopen=()=>{
    if(cloudRealtimeSocket!==socket)return;
    cloudRealtimeLastMessageAt=Date.now();
    const joinRef=String(++cloudRealtimeRef);cloudRealtimeJoinRef=joinRef;
    const joinMessage={topic,event:'phx_join',payload:{config:{broadcast:{ack:false,self:false},presence:{key:''},postgres_changes:[{event:'UPDATE',schema:'public',table:'dashboard_state',filter:'id=eq.main'}]},access_token:cloudSession?.access_token||''},ref:joinRef,join_ref:joinRef};
    try{socket.send(JSON.stringify(joinMessage));}catch(error){console.warn('cloud realtime join failed',error);try{socket.close(4000,'join failed');}catch(_){/* noop */}return;}
    cloudRealtimeHeartbeat=setInterval(()=>cloudRealtimeSend('heartbeat','phoenix',{},String(++cloudRealtimeRef)),25000);
    cloudRealtimeWatchdog=setInterval(()=>{if(Date.now()-cloudRealtimeLastMessageAt>70000){try{socket.close(4000,'heartbeat timeout');}catch(_){/* noop */}}},30000);
    cloudRealtimeFlushTimer=setInterval(()=>{if(cloudRealtimePendingRecord&&!cloudRealtimeShouldHold()){const queued=cloudRealtimePendingRecord;cloudRealtimePendingRecord=null;cloudRealtimeApplyPending(queued);}},1000);
  };
  socket.onmessage=message=>{if(cloudRealtimeSocket===socket)cloudRealtimeHandleMessage(message);};
  socket.onerror=()=>{if(cloudRealtimeSocket===socket)cloudRealtimeSetStatus('error','Realtime 网络连接异常');};
  socket.onclose=()=>{
    if(cloudRealtimeSocket!==socket)return;
    cloudRealtimeClearTimers();cloudRealtimeSocket=null;
    if(window.DASHBOARD_CLOUD&&cloudSession)cloudRealtimeScheduleReconnect();else cloudRealtimeSetStatus('offline');
  };
}
function cloudRealtimeBindLifecycle(){
  if(cloudRealtimeLifecycleBound)return;
  cloudRealtimeLifecycleBound=true;
  window.addEventListener('dashboard:cloud-logout',()=>cloudRealtimeStop());
  window.addEventListener('blur',()=>cloudRealtimeMaybeApplyPending?.());
  document.addEventListener('visibilitychange',()=>cloudRealtimeMaybeApplyPending?.());
  document.addEventListener('input',event=>cloudRealtimeMarkEditorDirty(event.target),true);
  document.addEventListener('change',event=>cloudRealtimeMarkEditorDirty(event.target),true);
  document.addEventListener('click',event=>{
    const button=event.target.closest?.('button');
    if(!button)return;
    const clearScope={
      'a-clear':'entry-act','l-clear':'entry-lead','c-clear':'entry-cust',
      'ex-clear-btn':'entry-exp'
    }[button.id];
    if(clearScope){cloudRealtimeClearEditor(clearScope);return;}
    cloudRealtimeMarkEditorDirty(button);
  });
}
async function cloudRealtimeMaybeApplyPending(){
  if(cloudRealtimePendingRecord&&!cloudRealtimeShouldHold()&&!cloudRealtimeApplying){
    const queued=cloudRealtimePendingRecord;cloudRealtimePendingRecord=null;await cloudRealtimeApplyPending(queued);
  }
}
function cloudReadSession(){
  try{
    const raw = localStorage.getItem(CLOUD_TOKEN_KEY);
    if(!raw) return null;
    const session = JSON.parse(raw);
    if(!session?.access_token || !session?.expires_at) return null;
    session.expired = Date.now() > (session.expires_at - 60) * 1000;
    if(session.expired && !session.refresh_token) return null;
    return session;
  }catch(_){
    return null;
  }
}
async function cloudRefreshSession(){
  if(cloudRefreshPromise) return cloudRefreshPromise;
  if(!cloudSession?.refresh_token) throw new Error('登录已过期');
  cloudRefreshPromise = (async()=>{
    const res = await fetch(cloudApiUrl('/auth/v1/token?grant_type=refresh_token'), {
      method:'POST',
      headers:{apikey:CLOUD_CONFIG.anonKey,'Content-Type':'application/json'},
      body:JSON.stringify({refresh_token:cloudSession.refresh_token})
    });
    const body = await res.json().catch(()=>({}));
    if(!res.ok) throw new Error(body.error_description || body.msg || body.message || '会话刷新失败');
    const expiresAt = Math.floor(Date.now()/1000) + Number(body.expires_in || 3600);
    cloudSession = {...body, expires_at:expiresAt, expired:false};
    localStorage.setItem(CLOUD_TOKEN_KEY, JSON.stringify(cloudSession));
    cloudSetUser();
    cloudRealtimePushAuth();
    return cloudSession;
  })();
  try{ return await cloudRefreshPromise; }
  finally{ cloudRefreshPromise = null; }
}
function cloudShowLogin(msg=''){
  const mask = $('cloud-auth');
  if(mask) mask.classList.add('show');
  if($('cloud-auth-error')) $('cloud-auth-error').textContent = msg;
}
function cloudHideLogin(){
  $('cloud-auth')?.classList.remove('show');
}
function cloudSetUser(){
  const email = cloudSession?.user?.email || '';
  if($('cloud-user')) $('cloud-user').style.display = email ? 'inline-flex' : 'none';
  if($('btn-cloud-logout')) $('btn-cloud-logout').style.display = email ? '' : 'none';
  if($('cloud-user-email')) $('cloud-user-email').textContent = email;
  if($('cloud-user-role')) $('cloud-user-role').textContent = email ? (CLOUD_ROLE_LABELS[cloudAccess?.role]||'权限待确认') : '';
  if($('btn-cloud-members')) $('btn-cloud-members').style.display = email&&cloudCan('manage_members') ? '' : 'none';
  if(!email) cloudRealtimeSetStatus('offline');
}
async function cloudLogin(email, password){
  if(!cloudConfigReady()) throw new Error('Supabase 配置未填写,请先配置 config.js');
  cloudRealtimeStop();
  const res = await fetch(cloudApiUrl('/auth/v1/token?grant_type=password'), {
    method:'POST',
    headers:{apikey:CLOUD_CONFIG.anonKey,'Content-Type':'application/json'},
    body:JSON.stringify({email, password})
  });
  const body = await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(body.error_description || body.msg || body.message || '登录失败');
  const expiresAt = Math.floor(Date.now()/1000) + Number(body.expires_in || 3600);
  cloudSession = {...body, expires_at: expiresAt};
  cloudSaveConflict = false;
  localStorage.setItem(CLOUD_TOKEN_KEY, JSON.stringify(cloudSession));
  cloudSetUser();
  cloudHideLogin();
}
async function cloudRequest(path, options={}){
  if(!cloudConfigReady()) throw new Error('Supabase 配置未填写,请先配置 config.js');
  if(!cloudSession) throw new Error('尚未登录');
  const {authRetried=false, ...fetchOptions} = options;
  const res = await fetch(cloudApiUrl(path), {
    ...fetchOptions,
    headers: cloudAuthHeaders(fetchOptions.headers || {})
  });
  if(res.status === 401){
    if(!authRetried && cloudSession?.refresh_token){
      try{
        await cloudRefreshSession();
        return cloudRequest(path, {...fetchOptions, authRetried:true});
      }catch(err){ console.warn('cloud session refresh failed', err); }
    }
    localStorage.removeItem(CLOUD_TOKEN_KEY);
    cloudSession = null;
    cloudRealtimeStop();
    cloudSetUser();
    cloudShowLogin('登录已过期,请重新登录');
    throw new Error('登录已过期');
  }
  const text = await res.text();
  let body = null;
  if(text){ try{ body=JSON.parse(text); }catch(_){ body={message:text}; } }
  if(!res.ok){
    const parts=[body?.message,body?.details,body?.hint].filter(Boolean),error=new Error(parts.join('；')||body?.error||`请求失败 ${res.status}`);
    error.status=res.status;error.code=body?.code||'';throw error;
  }
  return body;
}
function cloudNormalizeAccess(value,source='server'){
  const row=Array.isArray(value)?value[0]:value,role=['admin','editor','reviewer','viewer'].includes(row?.role)?row.role:'viewer';
  const defaults={admin:['view','edit_dashboard','review_design','create_design','delete_design','manage_members'],editor:['view','edit_dashboard','review_design','create_design'],reviewer:['view','review_design'],viewer:['view']};
  cloudAccess={role,display_name:String(row?.display_name||''),permissions:Array.isArray(row?.permissions)?row.permissions:defaults[role],source};
  cloudSetUser();document.body?.classList.toggle('cloud-readonly',!cloudCan('edit_dashboard'));document.body?.setAttribute('data-cloud-role',role);
  return cloudAccess;
}
async function cloudLoadAccess(){
  try{
    let access=await cloudRequest('/rest/v1/rpc/dashboard_current_access',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    if(!access?.role){
      await cloudRequest('/rest/v1/rpc/claim_first_dashboard_admin',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      access=await cloudRequest('/rest/v1/rpc/dashboard_current_access',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    }
    if(!access?.role)throw new Error('当前账号尚未加入经营看板，请联系管理员分配权限');
    return cloudNormalizeAccess(access,'server');
  }catch(error){
    if(['PGRST202','42883'].includes(error?.code)||error?.status===404){
      console.warn('dashboard role schema not installed; temporary editor compatibility mode');
      return cloudNormalizeAccess({role:'editor',permissions:['view','edit_dashboard','review_design','create_design']},'legacy');
    }
    throw error;
  }
}
async function cloudLoadData(){
  cloudSession = cloudReadSession();
  if(!cloudSession){
    cloudSetUser();
    cloudShowLogin();
    throw new Error('尚未登录');
  }
  if(cloudSession.expired) await cloudRefreshSession();
  cloudSetUser();
  await cloudLoadAccess();
  const rows = await cloudRequest('/rest/v1/dashboard_state?id=eq.main&select=data,updated_at', {
    headers:{Accept:'application/json'}
  });
  if(Array.isArray(rows) && rows[0]?.data){
    cloudLastData = clone(rows[0].data);
    cloudLastLocalData = cloudBusinessSnapshot(rows[0].data);
    cloudLastUpdatedAt = rows[0].updated_at || null;
    cloudSaveConflict = false;
    cloudRealtimeBindLifecycle();
    cloudRealtimeStart();
    return rows[0].data;
  }
  const initial = seedData();
  initial.meta = initial.meta || {};
  initial.meta.cloud_initialized_at = new Date().toISOString();
  const inserted = await cloudRequest('/rest/v1/dashboard_state?select=data,updated_at', {
    method:'POST',
    headers:{'Content-Type':'application/json','Prefer':'return=representation'},
    body:JSON.stringify({id:'main', data:initial})
  });
  cloudLastData = clone(inserted?.[0]?.data || initial);
  cloudLastLocalData = cloudBusinessSnapshot(cloudLastData);
  cloudLastUpdatedAt = inserted?.[0]?.updated_at || null;
  cloudSaveConflict = false;
  cloudRealtimeBindLifecycle();
  cloudRealtimeStart();
  return cloudLastData;
}
function cloudEnsureDataShape(value){
  if(!value || typeof value!=='object' || Array.isArray(value))throw new Error('云端看板数据格式无效：根节点必须是对象');
  const normalized={...value};
  const invalid=[];
  if(normalized.meta==null)normalized.meta={};
  else if(typeof normalized.meta!=='object' || Array.isArray(normalized.meta))invalid.push('meta');
  if(normalized.channels==null)normalized.channels={tier1:[],tier2:[],tier4:[]};
  else if(typeof normalized.channels!=='object' || Array.isArray(normalized.channels))invalid.push('channels');
  if(!invalid.includes('channels')){
    normalized.channels={...normalized.channels};
    ['tier1','tier2','tier4'].forEach(key=>{
      if(normalized.channels[key]==null)normalized.channels[key]=[];
      else if(!Array.isArray(normalized.channels[key]))invalid.push(`channels.${key}`);
    });
  }
  ['activities','ad_campaigns','ad_delivery_daily','event_library','projects','project_tasks','leads','customers','revenues','exposures','exposure_channels'].forEach(key=>{
    if(normalized[key]==null)normalized[key]=[];
    else if(!Array.isArray(normalized[key]))invalid.push(key);
  });
  if(invalid.length)throw new Error(`云端看板数据格式无效：${invalid.join('、')} 必须是${invalid.length===1?'数组或对象':'正确的集合类型'}，已停止自动迁移`);
  return normalized;
}
async function cloudFetchLatestState(){
  const rows=await cloudRequest('/rest/v1/dashboard_state?id=eq.main&select=data,updated_at',{headers:{Accept:'application/json'}});
  return Array.isArray(rows)&&rows[0]?.data?rows[0]:null;
}
async function cloudPatchState(data,updatedAt){
  const versionFilter=updatedAt?`&updated_at=eq.${encodeURIComponent(updatedAt)}`:'';
  return cloudRequest(`/rest/v1/dashboard_state?id=eq.main${versionFilter}&select=updated_at`,{
    method:'PATCH',
    headers:{'Content-Type':'application/json','Prefer':'return=representation'},
    body:JSON.stringify({data})
  });
}
function cloudMergeSuccessfulAudit(data){
  const output=clone(data);
  output.meta=output.meta||{};
  const current=Array.isArray(output.meta.change_log)?output.meta.change_log:[];
  const successful=Array.isArray(cloudLastData?.meta?.change_log)?cloudLastData.meta.change_log:[];
  const seen=new Set();
  output.meta.change_log=[...current,...successful].filter(item=>{
    const id=String(item?.id||'');
    if(!id||seen.has(id))return false;
    seen.add(id);return true;
  }).slice(0,120);
  return output;
}
function cloudPrepareQueuedSnapshot(snapshot){
  let prepared=clone(snapshot);
  if(cloudLastLocalData&&cloudLastData&&dataSignature(cloudBusinessSnapshot(cloudLastLocalData))!==dataSignature(cloudBusinessSnapshot(cloudLastData))){
    const localAudit=clone(prepared.meta?.change_log||[]),localUpdatedAt=prepared.meta?.updated_at||'';
    const merge=window.DashboardCollaboration?.mergeThreeWay(
      cloudBusinessSnapshot(cloudLastLocalData),
      cloudBusinessSnapshot(prepared),
      cloudBusinessSnapshot(cloudLastData)
    );
    if(!merge){cloudSaveConflict=true;throw new Error('无法合并排队期间的云端新修改，请刷新后重试');}
    if(merge.conflicts.length){
      cloudSaveConflict=true;
      window.dashboardCloudConflictReport={at:new Date().toISOString(),conflicts:merge.conflicts,local:prepared,remote:cloudLastData};
      const sample=merge.conflicts.slice(0,3).map(item=>item.path.replace(/^data\./,'')).join('、');
      throw new Error(`排队保存检测到 ${merge.conflicts.length} 处同字段冲突（${sample}），已停止覆盖`);
    }
    prepared=merge.merged;
    prepared.meta=prepared.meta||{};
    prepared.meta.change_log=localAudit;
    if(localUpdatedAt)prepared.meta.updated_at=localUpdatedAt;
  }
  return cloudMergeSuccessfulAudit(prepared);
}
function cloudBusinessSnapshot(data){
  const output=clone(data||{});
  if(output.meta&&typeof output.meta==='object'){
    delete output.meta.change_log;
    delete output.meta.updated_at;
  }
  return output;
}
function cloudSyncSuccessfulAudit(auditItem,updatedAt){
  if(!auditItem)return;
  state.data.meta=state.data.meta||{};
  const list=Array.isArray(state.data.meta.change_log)?state.data.meta.change_log:[];
  state.data.meta.change_log=[clone(auditItem),...list.filter(item=>item?.id!==auditItem.id)].slice(0,120);
  if(updatedAt&&(!state.data.meta.updated_at||String(state.data.meta.updated_at)<String(updatedAt)))state.data.meta.updated_at=updatedAt;
}
function cloudApplySaveResult(task,result){
  let appliedMergedBusiness=false;
  if(result.autoMerged){
    const merge=window.DashboardCollaboration?.mergeThreeWay(
      task.businessSnapshot,
      cloudBusinessSnapshot(state.data),
      cloudBusinessSnapshot(result.data)
    );
    if(merge&&!merge.conflicts.length){
      const liveChangeLog=clone(state.data.meta?.change_log||[]);
      const liveUpdatedAt=state.data.meta?.updated_at||'';
      state.data=merge.merged;
      state.data.meta=state.data.meta||{};
      state.data.meta.change_log=liveChangeLog;
      if(liveUpdatedAt)state.data.meta.updated_at=liveUpdatedAt;
      appliedMergedBusiness=true;
    }else if(merge?.conflicts?.length){
      cloudSaveConflict=true;
      window.dashboardCloudLiveMergeReport={at:new Date().toISOString(),conflicts:merge.conflicts};
      console.warn('cloud merged data kept for next queued save because live state changed',merge.conflicts);
    }
  }
  cloudSyncSuccessfulAudit(task.auditItem,task.updatedAt);
  if(appliedMergedBusiness){
    normalizeData();
    requestAnimationFrame(()=>{renderAll();window.DashboardHealth?.render();toast('已自动合并其他成员的修改并保存到云端');});
  }
}
async function cloudSaveData(data,label='保存数据',view=''){
  if(cloudSaveConflict) throw new Error('检测到云端版本冲突,请先导出当前数据备份并刷新页面');
  data=cloudPrepareQueuedSnapshot(data);
  const requestedData=clone(data);
  if(cloudLastData && dataSignature(cloudLastData) !== dataSignature(data)){
    await cloudRequest('/rest/v1/dashboard_backups', {
      method:'POST',
      headers:{'Content-Type':'application/json','Prefer':'return=minimal'},
      body:JSON.stringify({label:'自动备份', data:clone(cloudLastData)})
    }).catch(err=>console.warn('cloud backup skipped', err));
  }
  let savedData=data,autoMerged=false;
  let rows=await cloudPatchState(savedData,cloudLastUpdatedAt);
  if(!Array.isArray(rows) || !rows.length){
    const latest=await cloudFetchLatestState();
    const merge=latest?.data&&window.DashboardCollaboration?.mergeThreeWay(cloudLastData||{},data,latest.data);
    if(!latest||!merge){cloudSaveConflict=true;throw new Error('云端已有其他人的新修改，无法读取最新版本，请刷新后重试');}
    if(merge.conflicts.length){
      cloudSaveConflict=true;
      window.dashboardCloudConflictReport={at:new Date().toISOString(),conflicts:merge.conflicts,local:data,remote:latest.data};
      const sample=merge.conflicts.slice(0,3).map(item=>item.path.replace(/^data\./,'')).join('、');
      throw new Error(`检测到 ${merge.conflicts.length} 处同字段冲突（${sample}），系统已阻止覆盖。请导出备份后刷新核对`);
    }
    savedData=merge.merged;
    autoMerged=true;
    rows=await cloudPatchState(savedData,latest.updated_at);
    if(!Array.isArray(rows)||!rows.length){cloudSaveConflict=true;throw new Error('自动合并期间云端又发生了新修改，请刷新后重试');}
  }
  cloudLastData = clone(savedData);
  cloudLastLocalData = cloudBusinessSnapshot(requestedData);
  cloudLastUpdatedAt = rows[0].updated_at || cloudLastUpdatedAt;
  cloudRealtimeLastOwnUpdatedAt = cloudLastUpdatedAt;
  const changeLogPayload={label:String(label||'保存数据'),view:String(view||''),auto_merged:autoMerged,summary:backupStats(savedData)};
  await cloudRequest('/rest/v1/dashboard_change_log',{
    method:'POST',headers:{'Content-Type':'application/json','Prefer':'return=minimal'},
    body:JSON.stringify(changeLogPayload)
  }).catch(err=>console.warn('cloud change log skipped',err));
  return {data:clone(savedData),updatedAt:cloudLastUpdatedAt,autoMerged,label:changeLogPayload.label,view:changeLogPayload.view};
}
async function load(){
  try{
    if(window.DASHBOARD_SNAPSHOT){
      state.data = seedData();
    }else if(window.DASHBOARD_CLOUD){
      state.data = await cloudLoadData();
    }else{
      const saved = localStorage.getItem(STORE_KEY);
      state.data = saved ? JSON.parse(saved) : seedData();
    }
  }catch(e){
    console.warn(e);
    if(window.DASHBOARD_CLOUD && !window.DASHBOARD_SNAPSHOT) throw e;
    state.data = seedData();
  }
  state.data=cloudEnsureDataShape(state.data);
  normalizeData();
  try{
    if(!window.DASHBOARD_SNAPSHOT) state.columnUi = JSON.parse(localStorage.getItem(COLUMN_UI_KEY) || '{}') || {};
  }catch(e){ state.columnUi = {}; }
  migrateExposureChannelsFromSeed();
  if(state._needsPersist && !window.DASHBOARD_SNAPSHOT && (!window.DASHBOARD_CLOUD || cloudCan('edit_dashboard'))){
    await Promise.resolve(persist('自动迁移数据'));
  }
}
function persist(label='自动备份'){
  if(window.DASHBOARD_CLOUD && !cloudCan('edit_dashboard')){
    const error=new Error(`当前账号为${CLOUD_ROLE_LABELS[cloudAccess?.role]||'只读'}权限，不能修改经营数据`);
    if(cloudLastData){state.data=clone(cloudLastData);normalizeData();requestAnimationFrame(()=>renderAll());}
    toast(error.message);const denied=Promise.reject(error);denied.catch(()=>{});return denied;
  }
  const actor=cloudSession?.user?.email||'云端用户';
  const view=document.querySelector('.view.active')?.id?.replace(/^view-/,'')||'';
  clearAggCache();
  if(window.DASHBOARD_CLOUD){
    const businessSnapshot=cloudBusinessSnapshot(state.data);
    const snapshot=clone(state.data);
    const auditItem=window.DashboardCollaboration?.appendChange(snapshot,label,actor,view)||null;
    snapshot.meta=snapshot.meta||{};
    const updatedAt=auditItem?.at||new Date().toISOString();
    snapshot.meta.updated_at=updatedAt;
    const saveTask={snapshot,businessSnapshot,auditItem:clone(auditItem),updatedAt,label:String(label||'自动备份'),view:String(view||'')};
    cloudSavePending++;
    window.__dashboardCloudPending = true;
    const task = cloudSaveQueue.then(async()=>{
      const result=await cloudSaveData(saveTask.snapshot,saveTask.label,saveTask.view);
      cloudApplySaveResult(saveTask,result);
      return result;
    });
    cloudSaveQueue = task.catch(()=>{});
    task
      .then(()=>{
        cloudRealtimeClearEditorForSave(saveTask.view,saveTask.label);
        if(cloudSavePending === 1) toast('已保存到云端');
      })
      .catch(err=>{
        console.error('cloud persist failed', err);
        toast('云端保存失败: ' + err.message);
      })
      .finally(()=>{
        cloudSavePending = Math.max(0, cloudSavePending - 1);
        window.__dashboardCloudPending = cloudSavePending > 0;
      });
    return task;
  }
  return persistLocal(label);
}

function persistLocal(label='自动备份'){
  if(window.DashboardDataRuntime && DashboardDataRuntime.status.backend !== 'legacy' && !window.DASHBOARD_CLOUD && !window.DASHBOARD_SNAPSHOT){
    const actor='本地用户';window.DashboardCollaboration?.appendChange(state.data,label,actor,document.querySelector('.view.active')?.id||'');
    state.data.meta.updated_at=new Date().toISOString();clearAggCache();
    return DashboardDataRuntime.save(state.data,label);
  }
  const actor=(typeof cloudSession!=='undefined'&&cloudSession?.user?.email)||'本地用户';
  const view=document.querySelector('.view.active')?.id?.replace(/^view-/,'')||'';
  window.DashboardCollaboration?.appendChange(state.data,label,actor,view);
  state.data.meta.updated_at = new Date().toISOString();
  const prev = localStorage.getItem(STORE_KEY);
  // 序列化一次并复用: 既用于变更比对(去掉 updated_at 后签名), 也用于实际写入, 避免热路径上重复 stringify。
  const serialized = JSON.stringify(state.data);
  if(prev && dataSignature(prev) !== dataSignature(serialized)) createBackupFromJson(prev, label);
  clearAggCache();
  try{
    localStorage.setItem(STORE_KEY, serialized);
  }catch(err){
    // 配额溢出(通常 5MB): 先尝试清掉自动备份腾空间再存一次, 仍失败则提示导出。
    console.warn('persist failed', err);
    try{
      const keep = readBackups().filter(b=>b.starred);
      localStorage.setItem(BACKUP_KEY, JSON.stringify(keep));
      localStorage.setItem(STORE_KEY, serialized);
      toast('本地空间接近上限,已清理非星标备份后保存成功');
    }catch(err2){
      console.error('persist still failing', err2);
      try{
        state.data = prev ? JSON.parse(prev) : seedData();
        normalizeData();
        requestAnimationFrame(()=>renderAll());
      }catch(rollbackError){ console.error('persist rollback failed', rollbackError); }
      const failure = new Error('本地存储已满，数据未保存。请先导出 JSON 备份，再删除部分历史数据');
      failure.cause = err2;
      throw failure;
    }
  }
}
function setAsyncButtonState(button, busy, busyText='正在保存…'){
  if(!button) return;
  if(busy){
    if(!button.dataset.idleHtml) button.dataset.idleHtml = button.innerHTML;
    button.disabled = true;
    button.setAttribute('aria-busy','true');
    button.textContent = busyText;
    return;
  }
  button.disabled = false;
  button.removeAttribute('aria-busy');
  if(button.dataset.idleHtml){ button.innerHTML = button.dataset.idleHtml; delete button.dataset.idleHtml; }
}
async function persistStateChange(before, label, opts={}){
  const button = typeof opts.button === 'string' ? $(opts.button) : opts.button;
  setAsyncButtonState(button, true, opts.busyText || '正在保存…');
  try{
    await Promise.resolve(persist(label));
    try{window.DashboardUndo?.recordDeletion(before,label);}catch(error){console.warn('undo capture failed',error);}
    return true;
  }catch(error){
    state.data = before;
    normalizeData();
    if(typeof opts.onRollback === 'function'){
      try{ opts.onRollback(); }catch(rollbackError){ console.warn('state change UI rollback failed', rollbackError); }
    }
    renderAll();
    toast(`${opts.failurePrefix || '保存失败'}：${error?.message || error}`);
    return false;
  }finally{
    setAsyncButtonState(button, false);
  }
}
function toast(msg){
  const remotePending = (window.DASHBOARD_CLOUD && window.__dashboardCloudPending) || (window.DASHBOARD_ONLINE && window.__dashboardOnlinePending);
  if(remotePending && !/(云端|团队版)/.test(String(msg)) && /(已保存|保存成功)/.test(String(msg))){
    msg = String(msg).replace(/已保存|保存成功/, `已提交,正在同步${window.DASHBOARD_CLOUD ? '云端' : '团队版'}`);
  }
  const t = $('toast');
  const ok = /(已保存|保存成功|已提交|已新增|已更新|已删除|已恢复|已回滚|已备份|已重置|导入成功|已载入|已选中)/.test(String(msg));
  const error = !ok && /(失败|错误|异常|未保存|已满|无权限|不能|无法|未找到|不能为空)/.test(String(msg));
  t.textContent = (ok ? '\u2713 ' : error ? '\u26a0 ' : '') + msg;
  t.classList.toggle('ok', ok);
  t.classList.toggle('error', error);
  t.classList.add('show');
  clearTimeout(toast._timer);toast._timer=setTimeout(()=>t.classList.remove('show'),error?6000:ok?2800:3600);
}
function esc(v){
  return String(v ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
}
function normalizeWebsite(v){
  const s = String(v ?? '').trim().replace(/\s+/g, '');
  if(!s) return '';
  if(/^https?:\/\//i.test(s)) return s;
  if(/^www\./i.test(s) || /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/.*)?$/i.test(s)) return 'https://' + s;
  return s;
}
function websiteDisplay(v){ return String(v || '').replace(/^https?:\/\//i, ''); }
function websiteCellHtml(v){
  const url = normalizeWebsite(v);
  if(!url) return '-';
  const label = websiteDisplay(url);
  if(/^https?:\/\//i.test(url)) return `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`;
  return esc(label);
}
function n(v){
  if(v == null || (typeof v === 'string' && !v.trim())) return null;
  const value = Number(v);
  return Number.isFinite(value) ? value : null;
}
function round(v, d=2){ return v == null ? null : Math.round((Number(v) + Number.EPSILON) * 10**d) / 10**d; }
function fmtNum(v, d=0){
  if(v == null || Number.isNaN(Number(v))) return '-';
  return Number(v).toLocaleString('zh-CN', { maximumFractionDigits: d, minimumFractionDigits: d });
}
function fmtMoney(v){
  if(v == null || Number.isNaN(Number(v))) return '-';
  if((state.filters?.moneyUnit || 'wan') === 'full') return fmtNum(v, 0);
  const abs = Math.abs(v);
  if(abs >= 100000000) return (v/100000000).toFixed(2) + '亿';
  if(abs >= 10000) return (v/10000).toFixed(2) + '万';
  return fmtNum(v, 0);
}
function fmtMoneyFull(v){ return v == null ? '-' : Number(v).toLocaleString('zh-CN', {maximumFractionDigits:2}); }
function fmtCpl(v){ return v == null || !isFinite(v) ? '-' : '¥' + fmtNum(v, 0) + '/条'; }
function splitList(s){ return String(s || '').split(/[，,、/]/).map(x=>x.trim()).filter(Boolean); }
function uniqueList(arr){ return Array.from(new Set((arr || []).map(v=>String(v || '').trim()).filter(Boolean))); }
function safeId(prefix){ return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,6); }
function hasOwn(obj, key){ return Object.prototype.hasOwnProperty.call(obj || {}, key); }
function normalizeActivitySortUi(){
  const ui = state.listUi.activity;
  const legacy = {
    date_desc:['date','desc'], date_asc:['date','asc'], leads_desc:['leads','desc'],
    cost_desc:['cost','desc'], cpl_asc:['cpl','asc'], cpl_desc:['cpl','desc'],
    roi_desc:['roi','desc'], name_asc:['name','asc']
  };
  if(legacy[ui.sort]){
    [ui.sort, ui.sortDir] = legacy[ui.sort];
  }
  if(!['date','leads','cost','cpl','roi','name'].includes(ui.sort)) ui.sort = 'date';
  if(!['asc','desc'].includes(ui.sortDir)) ui.sortDir = 'desc';
}
function normalizeData(){
  const invalidRoot = !state.data || typeof state.data !== 'object' || Array.isArray(state.data);
  if(invalidRoot){
    console.warn('dashboard data root is invalid; restored seed data');
    state.data = seedData();
  }
  const d = state.data;
  if(window.DashboardDataRuntime&&d.meta?.schema_version>DashboardDataRuntime.version)throw new Error('数据来自更新版本，已停止结构修改');
  state._needsPersist = invalidRoot;
  const safeObject = (value, fallback={})=>{
    if(value && typeof value === 'object' && !Array.isArray(value)) return value;
    state._needsPersist = true;
    return fallback;
  };
  const safeArray = value=>{
    if(Array.isArray(value)) return value;
    state._needsPersist = true;
    return [];
  };
  const legacyFilters = state.filters || {};
  const hadGlobalRange = Object.prototype.hasOwnProperty.call(legacyFilters, 'rangeMode');
  const hadExposureRange = Object.prototype.hasOwnProperty.call(legacyFilters, 'expRangeMode');
  state.filters = Object.assign({rangeMode:'year',rangeStart:'',rangeEnd:'',period:'all',tier1:'all',tier2:'all',tier3:'all',costView:'total',revenueView:'all',partnerView:'revenue',attributionMode:'primary',attributionWindow:'period',cplCosts:COST_COMPONENT_KEYS.slice(),valueFreeze:2,pivotFreeze:2,pivotView:'table',moneyUnit:'wan',expRangeMode:'year',expRangeStart:'',expRangeEnd:''}, legacyFilters);
  if(state.filters.rangeMode==='all') state.filters.rangeMode='year';
  if(!hadGlobalRange) Object.assign(state.filters, legacyPeriodToRangeState(legacyFilters.period));
  normalizeRangeState(state.filters, false);
  state.filters.period = 'all';
  if(!hadExposureRange){
    const migrated = legacyFieldsToRangeState('all', legacyFilters.expQuarter, legacyFilters.expMonth, 'follow');
    state.filters.expRangeMode = migrated.rangeMode;
    state.filters.expRangeStart = migrated.rangeStart;
    state.filters.expRangeEnd = migrated.rangeEnd;
  }
  normalizeRangeState(state.filters, true, 'expRangeMode', 'expRangeStart', 'expRangeEnd');
  if(!['wan','full'].includes(state.filters.moneyUnit)) state.filters.moneyUnit = 'wan';
  if(!['total','exhibition','travel','labor',AD_SPEND_COST_KEY].includes(state.filters.costView)) state.filters.costView = 'total';
  if(!['all','new','existing'].includes(state.filters.revenueView)) state.filters.revenueView = 'all';
  if(!['new','revenue'].includes(state.filters.partnerView)) state.filters.partnerView = 'revenue';
  if(!['primary','split','full'].includes(state.filters.attributionMode)) state.filters.attributionMode = 'primary';
  if(!['period','30','60','90'].includes(String(state.filters.attributionWindow))) state.filters.attributionWindow = 'period';
  const validCplCosts = COST_COMPONENT_KEYS;
  state.filters.cplCosts = Array.isArray(state.filters.cplCosts) ? state.filters.cplCosts.filter(x=>validCplCosts.includes(x)) : validCplCosts.slice();
  // 旧版本默认的三项“全部成本”自动迁移，避免广告日报接入后仍被旧筛选状态排除。
  if(!state.filters.cplCosts.length || (state.filters.cplCosts.length === LEGACY_CPL_COST_KEYS.length && LEGACY_CPL_COST_KEYS.every(key=>state.filters.cplCosts.includes(key)))) state.filters.cplCosts = validCplCosts.slice();
  state.filters.valueFreeze = Math.max(0, Math.min(3, Number(state.filters.valueFreeze ?? 2)));
  state.filters.pivotFreeze = Math.max(0, Math.min(2, Number(state.filters.pivotFreeze ?? 2)));
  if(!['table','trend'].includes(state.filters.pivotView)) state.filters.pivotView = 'table';
  window.DashboardPromotion?.ensureData(state.data);
  state.columnUi = state.columnUi || {};
  if(!['all','国内','国外','外部曝光'].includes(state.filters.expRegion)) state.filters.expRegion = 'all';
  // 兼容旧版单选渠道；分析筛选统一使用 expChannels 集合。
  const legacyExpChannel = typeof state.filters.expChannel === 'string' ? state.filters.expChannel : 'all';
  state.filters.expChannels = Array.isArray(state.filters.expChannels)
    ? [...new Set(state.filters.expChannels.map(String).filter(id=>id && id !== 'all'))]
    : (legacyExpChannel && legacyExpChannel !== 'all' ? [legacyExpChannel] : []);
  state.filters.expChannel = state.filters.expChannels.length === 1 ? state.filters.expChannels[0] : 'all';
  if(typeof state.filters.expWeek !== 'string' || !state.filters.expWeek) state.filters.expWeek = 'all';
  if(state.filters.expFreeze == null) state.filters.expFreeze = 1;
  const legacyValueUi = state.valueUi || {};
  const hadValueRange = Object.prototype.hasOwnProperty.call(legacyValueUi, 'rangeMode');
  state.valueUi = Object.assign(defaultValueUi(), legacyValueUi);
  if(!hadValueRange) Object.assign(state.valueUi, legacyFieldsToRangeState(legacyValueUi.year, legacyValueUi.quarter, legacyValueUi.month, 'follow'));
  normalizeRangeState(state.valueUi, true);
  const legacyListUi = state.listUi || {};
  state.listUi = Object.assign(defaultListUi(), state.listUi || {});
  ['activity','lead','leadSummary','customer','revenue'].forEach(key=>{
    const legacy = legacyListUi[key] || {};
    const hadRange = Object.prototype.hasOwnProperty.call(legacy, 'rangeMode');
    state.listUi[key] = Object.assign(defaultListUi()[key], legacy);
    if(!hadRange) Object.assign(state.listUi[key], legacyFieldsToRangeState(legacy.year, legacy.quarter, legacy.month, 'follow'));
    normalizeRangeState(state.listUi[key], true);
  });
  normalizeActivitySortUi();
  if(state.listUi.revenue.top5 === true){
    state.listUi.revenue.trendMode = 'top';
    state.listUi.revenue.trendN = 5;
  }
  if(!['all','top','bottom'].includes(state.listUi.revenue.trendMode)) state.listUi.revenue.trendMode = 'all';
  state.listUi.revenue.trendN = Math.max(1, Math.min(99, Number(state.listUi.revenue.trendN || 5)));
  state.listUi.revenue.trendShowLegend = state.listUi.revenue.trendShowLegend === true;
  if(!['revenue','signed_customer'].includes(state.listUi.revenue.rangeDimension)) state.listUi.revenue.rangeDimension = 'revenue';
  ['tier1','tier2','tier3'].forEach(k=>{ if(typeof state.listUi.revenue[k] !== 'string' || !state.listUi.revenue[k]) state.listUi.revenue[k] = 'all'; });
  const legacyExposureUi = legacyListUi.exposure || {};
  const hadExposureListRange = Object.prototype.hasOwnProperty.call(legacyExposureUi, 'rangeMode');
  state.listUi.exposure = Object.assign({q:'',region:'all',channel:'all',rangeMode:'follow',rangeStart:'',rangeEnd:'',week:'all',sort:'date_desc',freeze:1,rows:6,showLegend:false,pivotMode:'week'}, legacyExposureUi);
  if(!hadExposureListRange) Object.assign(state.listUi.exposure, legacyFieldsToRangeState('all', legacyExposureUi.quarter, legacyExposureUi.month, 'follow'));
  normalizeRangeState(state.listUi.exposure, true);
  if(!['all','国内','国外','外部曝光'].includes(state.listUi.exposure.region)) state.listUi.exposure.region = 'all';
  if(!['week','month'].includes(state.listUi.exposure.pivotMode)) state.listUi.exposure.pivotMode = 'week';
  state.exposureRegionUi = Object.assign({dateMode:'year',dateStart:'',dateEnd:''}, state.exposureRegionUi || {});
  if(state.exposureRegionUi.dateMode==='follow'||state.exposureRegionUi.dateMode==='all'||state.exposureRegionUi.dateMode==='last30'||state.exposureRegionUi.dateMode==='last90') state.exposureRegionUi.dateMode='year';
  if(!['year','previous_year','custom'].includes(state.exposureRegionUi.dateMode)) state.exposureRegionUi.dateMode = 'year';
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(state.exposureRegionUi.dateStart || ''))) state.exposureRegionUi.dateStart = '';
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(state.exposureRegionUi.dateEnd || ''))) state.exposureRegionUi.dateEnd = '';
  state.eventUi = Object.assign({rangeMode:'year',rangeStart:'',rangeEnd:''}, state.eventUi || {});
  if(!['year','previous_year','custom'].includes(state.eventUi.rangeMode)){
    state.eventUi.rangeMode = 'year';
    state.eventUi.rangeStart = '';
    state.eventUi.rangeEnd = '';
  }
  d.meta = safeObject(d.meta);
  d.meta.activity_code_rule = ACTIVITY_CODE_RULE_LABEL;
  d.meta.design_wip_limit = Math.max(1, Math.min(999, Math.round(Number(d.meta.design_wip_limit) || 12)));
  d.channels = safeObject(d.channels,{tier1:[], tier2:[], tier4:[]});
  d.channels.tier1 = safeArray(d.channels.tier1);
  d.channels.tier2 = safeArray(d.channels.tier2);
  d.channels.tier4 = safeArray(d.channels.tier4);
  d.activities = safeArray(d.activities);
  d.ad_campaigns = safeArray(d.ad_campaigns);
  d.ad_delivery_daily = safeArray(d.ad_delivery_daily);
  d.event_library = safeArray(d.event_library);
  d.projects = safeArray(d.projects);
  d.project_tasks = safeArray(d.project_tasks);
  d.leads = safeArray(d.leads);
  d.customers = safeArray(d.customers);
  d.revenues = safeArray(d.revenues);
  d.exposures = safeArray(d.exposures);
  d.exposure_channels = safeArray(d.exposure_channels);
  d.meta.products = safeArray(d.meta.products);
  d.meta.lead_types = safeArray(d.meta.lead_types);
  d.meta.lead_demands = safeArray(d.meta.lead_demands);
  d.meta.lead_owners = safeArray(d.meta.lead_owners);
  d.meta.import_batches = safeArray(d.meta.import_batches).slice(-100);
  const revenueMeta = '收入统一来自客户营业额长表;活动历史GMV仅保留为迁移参考。默认主来源归因,可切换均分/全额。';
  if(d.meta.revenue_source !== 'revenues' || d.meta.attribution !== revenueMeta){
    d.meta.revenue_source = 'revenues';
    d.meta.attribution = revenueMeta;
    state._needsPersist = true;
  }
  d.channels.tier1.forEach((x,i)=>{ if(x.active === undefined) x.active = true; if(x.order == null) x.order = i+1; });
  d.channels.tier2.forEach((x,i)=>{ if(x.active === undefined) x.active = true; if(x.order == null) x.order = i+1; if(!x.code_prefix) x.code_prefix='GEN'; });
  d.channels.tier4.forEach((x,i)=>{ if(x.active === undefined) x.active = true; if(x.order == null) x.order = i+1; if(!x.id) x.id = safeId('T4'); });
  d.exposure_channels.forEach((c,i)=>{ if(c.active === undefined) c.active = true; if(c.order == null) c.order = i+1; if(!c.region) c.region='国内'; if(!c.type) c.type='图文'; });
  d.exposures.forEach(e=>{
    if(!e.id) e.id = safeId('EXP');
    ['posts','reads','images','interactions','follower_gain','visitors'].forEach(key=>{ e[key] = n(e[key]); });
    e.wow_pct = n(e.wow_pct);
    if(!e.month && e.date) e.month = String(e.date).slice(0,7);
    e.week = isoWeekKey(e.date);
  });
  d.activities.forEach(a=>{
    ['cost_exhibition','cost_travel','cost_labor','target','leads_actual','opportunities','signed','partners'].forEach(key=>{ a[key] = n(a[key]); });
    a.valid_customers = hasOwn(a, 'valid_customers') ? n(a.valid_customers) : n(a.opportunities);
    if(!['auto','manual','pool','sum'].includes(a.lead_count_mode)) a.lead_count_mode = 'auto';
    if(hasOwn(a, 'gmv')) a.gmv = n(a.gmv);
    if(!a.code) a.code = safeId('ACT');
  });
  d.ad_campaigns.forEach(c=>{
    if(!c.id){ c.id=safeId('AD-CMP'); state._needsPersist=true; }
    c.name=String(c.name||'').trim();
    c.activity_code=String(c.activity_code||'').trim()||null;
    c.platform=String(c.platform||'微信朋友圈广告').trim()||'微信朋友圈广告';
    c.budget=n(c.budget)||0;
    c.target_valid_leads=n(c.target_valid_leads)||0;
    c.target_cpql=c.budget>0&&c.target_valid_leads>0?c.budget/c.target_valid_leads:0;
    c.phases=Array.isArray(c.phases)?c.phases.filter(Boolean).map((phase,index)=>{
      const budget=Math.max(0,n(phase.budget)||0),target=Math.max(0,n(phase.target_valid_leads)||0);
      return {...phase,id:String(phase.id||safeId('AD-PH')),name:String(phase.name||`第${index+1}期`).trim(),start_date:String(phase.start_date||c.start_date||'').slice(0,10),end_date:String(phase.end_date||c.end_date||'').slice(0,10),budget,target_valid_leads:target,target_cpql:budget>0&&target>0?budget/target:0,status:['planned','running','paused','completed'].includes(phase.status)?phase.status:'planned',strategy:String(phase.strategy||'').trim(),success_criteria:String(phase.success_criteria||'').trim()};
    }):[];
    c.owner=String(c.owner||'').trim()||null;
    if(!['running','paused','completed'].includes(c.status))c.status='running';
  });
  d.ad_delivery_daily.forEach(r=>{
    if(!r.id){ r.id=safeId('AD-DAY'); state._needsPersist=true; }
    r.campaign_id=String(r.campaign_id||'').trim();
    r.phase_id=String(r.phase_id||'').trim()||null;
    r.date=String(r.date||'').slice(0,10);
    r.ad_group=String(r.ad_group||'').trim()||'未分组';
    ['impressions','clicks','landing_visits','leads','spend'].forEach(key=>{
      const value=n(r[key])||0;
      if(value<0) state._needsPersist=true;
      r[key]=Math.max(0,value);
    });
  });
  d.event_library.forEach(ev=>{
    if(!ev.id) ev.id = safeId('EVT');
    ev.starred = ev.starred===true || ev.starred===1 || ev.starred==='true';
    ev.schedule = Array.isArray(ev.schedule) ? ev.schedule : [];
    ev.history = Array.isArray(ev.history) ? ev.history : [];
    ev.tasks = Array.isArray(ev.tasks) ? ev.tasks : [];
    ev.files = Array.isArray(ev.files) ? ev.files.filter(file=>file&&file.name&&(file.data_url||file.storage_path)) : [];
    ev.tasks.forEach(task=>{ if(!task.id) task.id=safeId('EVT-TASK'); if(!['todo','doing','done'].includes(task.status)) task.status='todo'; if(!['high','medium','low'].includes(task.priority)) task.priority='medium'; });
    ev.channel_codes = Array.isArray(ev.channel_codes) ? ev.channel_codes : [];
    ev.scores = ev.scores && typeof ev.scores === 'object' ? ev.scores : {};
  });
  d.leads.forEach(l=>{
    if(!l.id) l.id = safeId('L');
    l.starred = l.starred===true || l.starred===1 || l.starred==='true';
    l.date = l.date || null;
    l.year = n(l.year) || (l.date ? Number(String(l.date).slice(0,4)) : null);
    l.activity_code = l.activity_code || l.code || null;
    l.customer_id = l.customer_id || l.customer || null;
    l.status = l.status || 'new';
    l.level = l.level || 'B';
    l.tier2_id = l.tier2_id || (l.activity_code ? d.activities.find(a=>a.code===l.activity_code)?.tier2_id : null);
    l.website = normalizeWebsite(l.website || l.url || l.site || '') || null;
    l.customer_profile = String(l.customer_profile || l.profile || l.main_category || '').trim() || null;
    l.demand_tags = Array.isArray(l.demand_tags) ? uniqueList(l.demand_tags) : splitList(l.demand);
    l.demand = l.demand_tags.length ? l.demand_tags.join('、') : (String(l.demand || '').trim() || null);
    const rawDemandCountries = [
      ...(Array.isArray(l.demand_countries) ? l.demand_countries : splitList(l.demand_countries || l.country || l.countries)),
      ...(Array.isArray(l.demand_countries_unmatched) ? l.demand_countries_unmatched : splitList(l.demand_countries_unmatched))
    ];
    const countryMatch = matchDemandCountryDetails(rawDemandCountries);
    l.demand_countries = countryMatch.matched;
    l.demand_countries_unmatched = countryMatch.unmatched;
    l.demand_continents = uniqueList([...(Array.isArray(l.demand_continents) ? l.demand_continents : splitList(l.demand_continents)), ...demandContinentsForCountries(l.demand_countries)]).filter(c=>COUNTRY_GROUPS.some(g=>g.name===c));
    l.is_opportunity = l.is_opportunity === true || l.opportunity === true || l.status === 'opportunity';
    if(l.is_opportunity && !['opportunity','converted'].includes(l.status)) l.status = 'opportunity';
    l.owner = String(l.owner || '').trim() || null;
    l.ad_group = String(l.ad_group || '').trim() || null;
    l.ad_campaign_id = String(l.ad_campaign_id || '').trim() || null;
    l.ad_phase_id = String(l.ad_phase_id || '').trim() || null;
  });
  d.customers.forEach(c=>{
    if(!c.id) c.id = c.seq || safeId('C');
    c.product = Array.isArray(c.product) ? c.product : splitList(c.product);
    c.product_continent = String(c.product_continent || '').trim() || null;
    c.product_country = String(c.product_country || '').trim() || null;
    c.channel_tags = Array.isArray(c.channel_tags) ? c.channel_tags : splitList(c.channel_tags);
    c.activity_codes = Array.isArray(c.activity_codes) ? c.activity_codes : [];
    c.owner = String(c.owner || '').trim() || null;
  });
  clearMapsCache();
  (d.leads || []).forEach(l=>{
    if(!l.customer_id && l.status !== 'converted') return;
    const candidate = leadLinkedCustomer(l, {auto:true});
    if(!candidate) return;
    const before = JSON.stringify({customer_id:l.customer_id, status:l.status, customer:candidate ? {tier2_id:candidate.tier2_id, tier4_id:candidate.tier4_id, activity_codes:candidate.activity_codes || []} : null});
    const linked = syncCustomerFromLead(l);
    if(linked){
      const after = JSON.stringify({customer_id:l.customer_id, status:l.status, customer:{tier2_id:linked.tier2_id, tier4_id:linked.tier4_id, activity_codes:linked.activity_codes || []}});
      if(after !== before) state._needsPersist = true;
    }
  });
  ensureProductCatalog();
  ensureLeadTypeCatalog();
  ensureLeadDemandCatalog();
  ensureLeadOwnerCatalog();
  migrateActivityCodesToNameRule();
  d.revenues.forEach(r=>{ r.amount = n(r.amount) || 0; });
}

function ensureProductCatalog(){
  const d = state.data;
  const defaults = ['清关T01','清关T11','尾程账号','海外仓','提派业务','卡派业务','FBA送仓','清转派','卡车转运','海运T01','美国海运','欧洲海运'];
  const seen = new Set();
  const products = [];
  for(const p of [...defaults, ...(d.meta.products || []), ...d.customers.flatMap(c=>c.product || [])]){
    const name = String(p || '').trim();
    if(!name || seen.has(name)) continue;
    seen.add(name); products.push(name);
  }
  if(JSON.stringify(products) !== JSON.stringify(d.meta.products || [])){
    d.meta.products = products;
    state._needsPersist = true;
  }
}
const DEFAULT_LEAD_TYPES = ['货代同行','出口品牌商','跨境卖家','平台客户','物流同行','其他'];
function leadTypeOptions(){
  const d = state.data || {};
  return uniqueList([
    ...DEFAULT_LEAD_TYPES,
    ...((d.meta || {}).lead_types || []),
    ...((d.leads || []).map(l=>l.type).filter(Boolean)),
    ...Object.values(LEAD_TYPE_MAP)
  ]);
}
function ensureLeadTypeCatalog(){
  const types = leadTypeOptions();
  if(JSON.stringify(types) !== JSON.stringify(state.data.meta.lead_types || [])){
    state.data.meta.lead_types = types;
    state._needsPersist = true;
  }
}
function migrateActivityCodesToNameRule(){
  const d = state.data;
  if(d.meta.activity_code_rule_version === ACTIVITY_CODE_RULE_VERSION) return;
  const actByOldCode = Object.fromEntries((d.activities || []).map(a=>[String(a.code || ''), a]));
  const t4ById = Object.fromEntries((d.channels.tier4 || []).map(t4=>[t4.id, t4]));
  const used = new Set();
  const planned = [];
  for(const a of d.activities || []){
    const oldCode = String(a.code || '');
    const month = activityMonthKeyForCode(a);
    const parts = activityCodePartsForRecord(a, {act:actByOldCode, t4:t4ById});
    const next = uniqueActivityCodeFromUsed(month, parts, used);
    used.add(next);
    planned.push({a, oldCode, next});
  }
  const oldToNew = {};
  for(const item of planned){
    if(item.oldCode && item.oldCode !== item.next){
      oldToNew[item.oldCode] = item.next;
      item.a.code = item.next;
      state._needsPersist = true;
    }
  }
  if(Object.keys(oldToNew).length){
    d.activities.forEach(a=>{
      if(a.tier3_parent_code && oldToNew[a.tier3_parent_code]){
        a.tier3_parent_code = oldToNew[a.tier3_parent_code];
      }
    });
    (d.channels.tier4 || []).forEach(t4=>{
      if(t4.tier3_code && oldToNew[t4.tier3_code]){
        t4.tier3_code = oldToNew[t4.tier3_code];
      }
    });
    d.customers.forEach(c=>{
      c.activity_codes = [...new Set((c.activity_codes || []).map(code=>oldToNew[code] || code))];
    });
    (d.leads || []).forEach(l=>{
      if(l.activity_code && oldToNew[l.activity_code]) l.activity_code = oldToNew[l.activity_code];
    });
    if(d.meta.tag_to_code_map){
      Object.keys(d.meta.tag_to_code_map).forEach(k=>{
        const old = d.meta.tag_to_code_map[k];
        if(oldToNew[old]) d.meta.tag_to_code_map[k] = oldToNew[old];
      });
    }
    (d.promotion_projects||[]).forEach(p=>{p.activity_codes=[...new Set((p.activity_codes||[]).map(code=>oldToNew[code]||code))];});
    (d.promotion_deliveries||[]).forEach(delivery=>{if(delivery.activity_code&&oldToNew[delivery.activity_code])delivery.activity_code=oldToNew[delivery.activity_code];});
    syncActivityCodeReferencesInUi(oldToNew);
    clearMapsCache();
  }
  d.meta.activity_code_rule_version = ACTIVITY_CODE_RULE_VERSION;
  d.meta.activity_code_rule = ACTIVITY_CODE_RULE_LABEL;
  state._needsPersist = true;
}
function activityMonthKeyForCode(a){
  const date = String(a?.date || '');
  if(/^\d{4}-\d{2}/.test(date)) return date.slice(0,7).replace('-', '');
  const year = n(a?.year) || new Date().getFullYear();
  return `${year}01`;
}
function activityCodePartsForRecord(a, lookup={}){
  const actLookup = lookup.act || maps().act;
  const t4Lookup = lookup.t4 || maps().t4;
  const parent = a?.tier3_parent_code ? actLookup[a.tier3_parent_code] : a;
  const t4 = a?.tier4_id ? t4Lookup[a.tier4_id] : null;
  const tier3Name = parent?.name || (!isActivityLeaf(a) ? a?.name : '');
  const tier4Name = t4?.name || a?.tier4_name || (isActivityLeaf(a) ? a?.name : '');
  return [tier3Name, tier4Name];
}
function uniqueActivityCodeFromUsed(month, parts, used){
  const cleanParts = (parts || []).map(channelNameForCode).filter(Boolean);
  if(cleanParts.length){
    const base = `${month}-${cleanParts.join('-')}`;
    if(!used.has(base)) return base;
    let i = 2;
    while(used.has(`${base}-${String(i).padStart(2,'0')}`)) i++;
    return `${base}-${String(i).padStart(2,'0')}`;
  }
  let i = 1;
  while(used.has(`${month}-${String(i).padStart(2,'0')}`)) i++;
  return `${month}-${String(i).padStart(2,'0')}`;
}
function syncActivityCodeReferencesInUi(oldToNew){
  const mapCode = v => oldToNew[v] || v;
  if(state.editingActivity) state.editingActivity = mapCode(state.editingActivity);
  if(state.filters?.tier3) state.filters.tier3 = mapCode(state.filters.tier3);
  if(state.valueUi?.tier3) state.valueUi.tier3 = mapCode(state.valueUi.tier3);
  if(state.listUi?.activity?.tier3) state.listUi.activity.tier3 = mapCode(state.listUi.activity.tier3);
  if(state.listUi?.lead?.activity) state.listUi.lead.activity = mapCode(state.listUi.lead.activity);
  if(state.listUi?.customer?.activity) state.listUi.customer.activity = mapCode(state.listUi.customer.activity);
  if(state.listUi?.revenue?.tier3) state.listUi.revenue.tier3 = mapCode(state.listUi.revenue.tier3);
  state.customerActivityDraft = (state.customerActivityDraft || []).map(mapCode);
  if(state.customerActivityUi?.activity) state.customerActivityUi.activity = mapCode(state.customerActivityUi.activity);
  if(state.channelUi?.selectedType === 'tier3') state.channelUi.selectedId = mapCode(state.channelUi.selectedId);
}

let _mapsCache = null;
function buildMaps(data={}){
  if(window.DashboardBusinessCore)return DashboardBusinessCore.index(data);
  const channels = data.channels || {};
  return {
    t1: Object.fromEntries((channels.tier1 || []).map(x=>[x.id,x])),
    t2: Object.fromEntries((channels.tier2 || []).map(x=>[x.id,x])),
    t4: Object.fromEntries((channels.tier4 || []).map(x=>[x.id,x])),
    act: Object.fromEntries((data.activities || []).map(x=>[x.code,x])),
    cust: Object.fromEntries((data.customers || []).map(x=>[x.id,x]))
  };
}
function clearMapsCache(){ _mapsCache = null; window.DashboardBusinessCore?.invalidate(state.data); }
function maps(data=state.data){
  if(data !== state.data) return buildMaps(data);
  // 渲染期复用同一份索引: 一次 renderAll 内 maps() 被调用上百次, 每次重建 4 张表很浪费。
  // 在 renderAll 入口与 persist 后失效, 保证数据变更后拿到的是最新索引。
  if(_mapsCache) return _mapsCache;
  _mapsCache = buildMaps(state.data);
  return _mapsCache;
}
function channelPalette(tier1Id){
  // 配色单一来源: 由一级渠道基准色相(channelBaseHue)派生, 与标签用的 channelTone 同源,
  // 新增一级渠道也能自动获得协调配色, 不再维护第二套静态色板。
  const h = channelBaseHue(tier1Id);
  return {
    strongBg:hsl(h,74,92), strongBorder:hsl(h,72,68), strongText:hsl(h,70,26),
    softBg:hsl(h,70,96), softBorder:hsl(h,68,82), softText:hsl(h,66,30),
    dot:hsl(h,78,42)
  };
}
function channelBaseHue(tier1Id){
  const t1Name = state?.data?.channels?.tier1?.find(x=>x.id === tier1Id)?.name || '';
  if(/媒体/.test(t1Name)) return 44;
  if(/推广|投放/.test(t1Name)) return 304;
  if(/市场活动|活动/.test(t1Name)) return 104;
  if(/市场资源|资源/.test(t1Name)) return 188;
  if(/市场收集|收集/.test(t1Name)) return 222;
  const hues = {'T1-01':44,'T1-02':304,'T1-03':104,'T1-04':188,'T1-05':222};
  if(hues[tier1Id] != null) return hues[tier1Id];
  const tier1s = state?.data?.channels?.tier1;
  if(Array.isArray(tier1s)){
    const ordered = tier1s.slice().sort((a,b)=>(a.order||0)-(b.order||0));
    const idx = ordered.findIndex(x=>x.id === tier1Id);
    const fallback = [44,304,104,188,222,16,266,146,338];
    if(idx >= 0) return fallback[idx % fallback.length];
  }
  return wrapHue(18 + (hashNumber(tier1Id || 'new-tier1') % 330));
}
function hashNumber(value){
  let hash = 2166136261;
  for(const ch of String(value || '')){
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
function hueShift(value, range){
  return ((hashNumber(value) % 2001) / 1000 - 1) * range;
}
function wrapHue(hue){
  return Math.round(((hue % 360) + 360) % 360);
}
function clampNum(v,min,max){ return Math.max(min, Math.min(max, v)); }
function toneVariant(value){
  const hash = hashNumber(value);
  return {sat:(hash % 7) - 3, light:(Math.floor(hash / 7) % 5) - 2};
}
function hsl(h,s,l){ return `hsl(${wrapHue(h)}, ${s}%, ${l}%)`; }
function toneFromHue(hue, kind, seed=''){
  const v = kind === 'tier1' ? {sat:0, light:0} : toneVariant(`${kind}|${seed}`);
  if(kind === 'tier1') return {bg:hsl(hue,78,92), border:hsl(hue,76,63), text:hsl(hue,74,24), dot:hsl(hue,82,40)};
  if(kind === 'tier2') return {bg:hsl(hue,clampNum(86+v.sat,78,92),clampNum(94+v.light,90,96)), border:hsl(hue,clampNum(82+v.sat,74,90),clampNum(70+v.light,64,76)), text:hsl(hue,78,24), dot:hsl(hue,clampNum(88+v.sat,78,94),36)};
  if(kind === 'tier3') return {bg:hsl(hue,clampNum(84+v.sat,76,90),clampNum(94+v.light,90,96)), border:hsl(hue,clampNum(80+v.sat,72,88),clampNum(66+v.light,60,72)), text:hsl(hue,76,23), dot:hsl(hue,clampNum(88+v.sat,78,94),34)};
  return {bg:hsl(hue,clampNum(90+v.sat,82,96),clampNum(93+v.light,89,96)), border:hsl(hue,clampNum(88+v.sat,80,96),clampNum(56+v.light,50,64)), text:hsl(hue,80,21), dot:hsl(hue,clampNum(92+v.sat,80,98),31)};
}
function namedChannelTone(kind, id, tier1Id, tier2Id=''){
  const m = maps();
  const t4 = kind === 'tier4' ? m.t4[id] : null;
  const parent = t4 ? m.act[t4.tier3_code] : ((kind === 'tier3' && m.act[id]) ? m.act[id] : null);
  const t2 = kind === 'tier2' ? m.t2[id] : (parent ? m.t2[parent.tier2_id] : null);
  const t1 = kind === 'tier1' ? m.t1[id] : (t2 ? m.t1[t2.tier1_id] : m.t1[tier1Id]);
  const names = [
    kind === 'tier1' ? t1?.name : '',
    kind === 'tier2' ? t2?.name : '',
    kind === 'tier3' ? parent?.name : '',
    kind === 'tier4' ? t4?.name : '',
    t4 ? parent?.name : '',
    id,
    tier2Id
  ].filter(Boolean).join(' ');
  const rules = [
    {re:/自媒体询盘|自媒体/, hue:142},
    {re:/国内媒体/, hue:204},
    {re:/国外媒体/, hue:24}
  ];
  const hit = rules.find(rule=>rule.re.test(names));
  if(!hit) return null;
  const childShift = kind === 'tier4' ? hueShift(`media-child|${id}`, 18) : 0;
  return toneFromHue(hit.hue + childShift, kind, `${id}|${tier2Id}|${names}`);
}
function channelTone(kind, id, tier1Id, tier2Id=''){
  const namedTone = namedChannelTone(kind, id, tier1Id, tier2Id);
  if(namedTone) return namedTone;
  const base = channelBaseHue(tier1Id);
  const tier2Shift = kind === 'tier1' ? 0 : hueShift(tier2Id || id, 34);
  const tier3Shift = (kind === 'tier3' || kind === 'tier4') ? hueShift(`${tier2Id || ''}|${id}`, 54) + 6 : 0;
  const tier4Shift = kind === 'tier4' ? hueShift(`tier4|${id}`, 132) : 0;
  const hue = base + tier2Shift + tier3Shift + tier4Shift;
  const v = kind === 'tier1' ? {sat:0, light:0} : toneVariant(`${kind}|${tier2Id}|${id}`);
  if(kind === 'tier1') return {bg:hsl(hue,78,92), border:hsl(hue,76,63), text:hsl(hue,74,24), dot:hsl(hue,82,40)};
  if(kind === 'tier2') return {bg:hsl(hue,clampNum(84+v.sat,76,90),clampNum(94+v.light,90,96)), border:hsl(hue,clampNum(78+v.sat,70,86),clampNum(72+v.light,67,77)), text:hsl(hue,74,27), dot:hsl(hue,clampNum(84+v.sat,74,90),39)};
  if(kind === 'tier3') return {bg:hsl(hue,clampNum(78+v.sat,70,86),clampNum(95+v.light,91,97)), border:hsl(hue,clampNum(72+v.sat,64,82),clampNum(70+v.light,64,76)), text:hsl(hue,70,25), dot:hsl(hue,clampNum(82+v.sat,72,90),36)};
  return {bg:hsl(hue,clampNum(88+v.sat,80,94),clampNum(93+v.light,89,96)), border:hsl(hue,clampNum(86+v.sat,78,94),clampNum(58+v.light,52,66)), text:hsl(hue,78,22), dot:hsl(hue,clampNum(90+v.sat,78,96),32)};
}
function channelInactive(kind, id){
  const m = maps();
  if(kind === 'tier1') return m.t1[id]?.active === false;
  if(kind === 'tier3') return !channelEntityActive('tier3', m.act[id], m);
  if(kind === 'tier4') return !channelEntityActive('tier4', m.t4[id], m);
  const t2 = m.t2[id];
  if(!t2) return false;
  return t2.active === false || m.t1[t2.tier1_id]?.active === false;
}
function isActivityLeaf(a){
  return !!(a && a.tier3_parent_code);
}
function activityTier3Parent(a, m=maps()){
  if(!a) return null;
  return a.tier3_parent_code ? (m.act[a.tier3_parent_code] || null) : a;
}
function activityTier4Node(a, m=maps()){
  if(!a?.tier4_id) return null;
  return m.t4[a.tier4_id] || null;
}
function channelLabelHtml(kind, id, fallback='-'){
  const m = maps();
  if(kind === 'tier1'){
    const t1 = m.t1[id];
    if(!t1) return `<span class="dim">${esc(fallback)}</span>`;
    const p = channelTone('tier1', t1.id, t1.id);
    const inactive = channelInactive('tier1', t1.id);
    return `<span class="channel-tag tier1 ${inactive?'inactive':''}" title="一级渠道${inactive?' · 已停用':''}" style="background:${p.bg};border-color:${p.border};color:${p.text}"><span class="channel-dot" style="background:${p.dot}"></span>${esc(t1.name)}${inactive?'<span class="dim">停用</span>':''}</span>`;
  }
  if(kind === 'tier2'){
    const t2 = m.t2[id];
    if(!t2) return `<span class="dim">${esc(fallback)}</span>`;
    const p = channelTone('tier2', t2.id, t2.tier1_id, t2.id);
    const inactive = channelInactive('tier2', t2.id);
    return `<span class="channel-tag tier2 ${inactive?'inactive':''}" title="二级渠道${inactive?' · 已停用':''}" style="background:${p.bg};border-color:${p.border};color:${p.text}"><span class="channel-dot" style="background:${p.dot}"></span>${esc(t2.name)}${inactive?'<span class="dim">停用</span>':''}</span>`;
  }
  if(kind === 'tier4'){
    const t4 = m.t4[id];
    return t4 ? tier4TagHtml(t4) : `<span class="dim">${esc(fallback)}</span>`;
  }
  return `<span class="dim">${esc(fallback)}</span>`;
}
function channelPairHtml(tier2Id, fallback='-'){
  const m = maps();
  const t2 = m.t2[tier2Id];
  if(!t2) return `<span class="dim">${esc(fallback)}</span>`;
  return `<span class="channel-badges">${channelLabelHtml('tier1', t2.tier1_id)}${channelLabelHtml('tier2', t2.id)}</span>`;
}
function customerHasCurrentChannelReference(c, m=maps()){
  if(!c) return false;
  const t2 = m.t2[c.tier2_id];
  if(t2 && m.t1[t2.tier1_id]) return true;
  const t4 = m.t4[c.tier4_id];
  if(t4 && m.act[t4.tier3_code]) return true;
  return (c.activity_codes || []).some(code=>{
    const activity = m.act[code];
    const parent = activityTier3Parent(activity, m);
    return !!(parent && m.t2[parent.tier2_id]);
  });
}
function customerChannelIssueDetails(c, m=maps()){
  if(!c) return [];
  const issues = [], seen = new Set();
  const add = (key, label, detail, kind='missing')=>{
    if(seen.has(key)) return;
    seen.add(key);
    issues.push({key,label,detail,kind});
  };
  const deleted = channelDeletedLabels();
  const deletedMatch = (type, id, name='')=>deleted.find(x=>x.type===type && (x.id===id || (name && channelLabelKey(x.name)===channelLabelKey(name))));
  const hasCurrentChannel = customerHasCurrentChannelReference(c, m);

  const t2 = m.t2[c.tier2_id];
  if(c.tier2_id && !t2){
    const del = deletedMatch('tier2', c.tier2_id);
    add(`tier2:${c.tier2_id}`, del ? `已删除:${del.name}` : `二级渠道:${c.tier2_id}`, del ? '客户仍引用已删除的二级渠道' : '客户引用的二级渠道不存在', del ? 'deleted' : 'missing');
  }else if(t2){
    const t1 = m.t1[t2.tier1_id];
    if(!t1) add(`tier1:${t2.tier1_id}`, `一级渠道:${t2.tier1_id || '未填写'}`, '二级渠道缺少归属一级渠道');
    else if(t2.active === false || t1.active === false) add(`stop-tier2:${t2.id}`, t2.name || t2.id, t2.active === false ? '客户来源二级渠道已停用' : '客户来源渠道随一级渠道停用', 'stop');
  }else if(c.channel_category && !hasCurrentChannel){
    add(`category-unclassified:${c.channel_category}`, c.channel_category, '客户仍在使用旧渠道标签，尚未归入当前渠道体系', 'legacy-active');
  }

  if(c.tier4_id){
    const t4 = m.t4[c.tier4_id];
    if(!t4){
      const del = deletedMatch('tier4', c.tier4_id);
      add(`tier4:${c.tier4_id}`, del ? `已删除:${del.name}` : `四级渠道:${c.tier4_id}`, del ? '客户仍引用已删除的四级渠道' : '客户引用的四级渠道不存在', del ? 'deleted' : 'missing');
    }else{
      const parent = m.act[t4.tier3_code];
      if(t2 && parent?.tier2_id && parent.tier2_id !== t2.id) add(`tier4-scope:${t4.id}`, t4.name || t4.id, `四级渠道归属「${m.t2[parent.tier2_id]?.name || parent.tier2_id}」，与客户二级渠道「${t2.name}」不一致`, 'mismatch');
      if(!channelEntityActive('tier4', t4, m)) add(`stop-tier4:${t4.id}`, t4.name || t4.id, '客户来源四级渠道或其上级已停用', 'stop');
    }
  }

  (c.activity_codes || []).forEach(code=>{
    const a = m.act[code];
    if(!a){
      const del = deletedMatch('tier3', code) || deletedMatch('tier4', code);
      add(`activity:${code}`, del ? `已删除:${del.name}` : `渠道编码:${code}`, del ? '客户仍引用已删除的市场渠道' : '客户引用的市场渠道编码不存在', del ? 'deleted' : 'missing');
      return;
    }
    const parent = activityTier3Parent(a, m);
    if(!parent || !m.t2[parent.tier2_id]) add(`activity-parent:${code}`, a.name || code, '关联市场渠道缺少二级归属');
    else{
      if(t2 && parent.tier2_id !== t2.id) add(`activity-scope:${code}`, a.name || code, `关联渠道归属「${m.t2[parent.tier2_id]?.name || parent.tier2_id}」，与客户二级渠道「${t2.name}」不一致`, 'mismatch');
      if(!channelEntityActive('tier3', parent, m)) add(`activity-stop:${code}`, a.name || code, '关联市场渠道或其上级已停用', 'stop');
    }
    const t4 = activityTier4Node(a, m);
    if(a.tier4_id && !t4) add(`activity-tier4:${code}`, a.name || code, `关联四级渠道 ${a.tier4_id} 不存在`);
    else if(t4 && !channelEntityActive('tier4', t4, m)) add(`activity-tier4-stop:${code}`, t4.name || t4.id, '关联四级渠道或其上级已停用', 'stop');
  });

  if(!hasCurrentChannel) (c.channel_tags || []).forEach(raw=>{
    const tag = String(raw || '').trim();
    if(!tag) return;
    const del = deleted.find(x=>channelLabelKey(x.name) === channelLabelKey(tag));
    add(`tag:${tag}`, tag, del ? '客户仍在使用已删除的旧渠道标签' : '客户仍在使用旧渠道标签，尚未归入当前渠道体系', del ? 'deleted' : 'legacy-active');
  });
  return issues;
}
function customerChannelIssueBadgesHtml(issues){
  return `<span class="customer-channel-issues">${issues.map(x=>`<span class="customer-channel-issue-pill" title="${esc(x.detail)}">异常 · ${esc(x.label)}</span>`).join('')}</span>`;
}
function customerChannelStatusHtml(c, m=maps()){
  const issues = customerChannelIssueDetails(c, m);
  if(!issues.length) return '<span class="customer-channel-status ok">正常</span>';
  return `<span class="customer-channel-status issue" title="${esc(issues.map(x=>x.detail).join('；'))}">异常 ${issues.length}</span>`;
}
function customerChannelBadgesHtml(c){
  const parts = [];
  const m = maps();
  const t2 = m.t2[c.tier2_id];
  if(t2){
    parts.push(channelLabelHtml('tier1', t2.tier1_id));
    parts.push(channelLabelHtml('tier2', t2.id));
  }else if(c.channel_category){
    parts.push(`<span class="dim">${esc(c.channel_category)}</span>`);
  }
  const seenTier3 = new Set();
  const seenTier4 = new Set();
  (c.activity_codes || []).forEach(code=>{
    const a = m.act[code];
    if(!a) return;
    const parent = activityTier3Parent(a, m);
    if(parent && !seenTier3.has(parent.code)){
      seenTier3.add(parent.code);
      parts.push(activityLevelTagHtml(parent, channelInactive('tier2', parent.tier2_id)));
    }
    const t4 = activityTier4Node(a, m);
    if(t4 && !seenTier4.has(t4.id)){
      seenTier4.add(t4.id);
      parts.push(tier4TagHtml(t4));
    }
  });
  if(c.tier4_id && m.t4[c.tier4_id] && !seenTier4.has(c.tier4_id)){
    parts.push(tier4TagHtml(m.t4[c.tier4_id]));
  }
  const issues = customerChannelIssueDetails(c, m);
  const normal = parts.length ? `<span class="channel-badges inline">${parts.join('')}</span>` : '<span class="dim">未归类</span>';
  return `<span class="customer-channel-stack">${normal}${issues.length ? customerChannelIssueBadgesHtml(issues) : ''}</span>`;
}
function activityLevelTagHtml(activity, inactive=false){
  if(!activity) return '<span class="dim">未选三级渠道</span>';
  const m = maps();
  const parent = activityTier3Parent(activity, m);
  const t4 = activityTier4Node(activity, m);
  const t2 = m.t2[(parent || activity).tier2_id];
  const p = channelTone(t4 ? 'tier4' : 'tier3', t4?.id || activity.code || activity.name, t2?.tier1_id, parent?.code || t2?.id);
  const label = t4 ? `${parent?.name || '未归属三级'} / ${t4.name || activity.name || activity.code}` : (activity.name || activity.code);
  const code = activity.code ? ` · ${esc(activity.code)}` : '';
  return `<span class="channel-tag ${t4?'tier4':'tier3'} ${inactive?'inactive':''}" title="${t4?'四级渠道':'三级渠道'}${code}${inactive?' · 渠道已停用':''}" style="background:${p.bg};border-color:${p.border};color:${p.text}"><span class="channel-dot" style="background:${p.dot}"></span>${esc(label)}${inactive?'<span class="dim">停用</span>':''}</span>`;
}
function tier4TagHtml(t4, inactive=null){
  if(!t4) return '<span class="dim">未选四级渠道</span>';
  const m = maps();
  const parent = m.act[t4.tier3_code];
  const t2 = parent ? m.t2[parent.tier2_id] : null;
  const p = channelTone('tier4', t4.id || t4.name, t2?.tier1_id, parent?.code || t2?.id);
  const off = inactive == null ? channelInactive('tier4', t4.id) : inactive;
  const code = t4.id ? ` · ${esc(t4.id)}` : '';
  return `<span class="channel-tag tier4 ${off?'inactive':''}" title="四级渠道${code}${off?' · 渠道已停用':''}" style="background:${p.bg};border-color:${p.border};color:${p.text}"><span class="channel-dot" style="background:${p.dot}"></span>${esc(t4.name || t4.id)}${off?'<span class="dim">停用</span>':''}</span>`;
}
function channelScopeHtml(tier1Id, tier2Id, tier3Id='all'){
  if(tier3Id && tier3Id !== 'all'){
    const act = maps().act[tier3Id];
    return act ? activityLevelTagHtml(act) : `<span class="dim">${esc(tier3Id)}</span>`;
  }
  if(tier2Id && tier2Id !== 'all') return channelPairHtml(tier2Id, '全部渠道');
  if(tier1Id && tier1Id !== 'all') return channelLabelHtml('tier1', tier1Id, '全部渠道');
  return '<span class="dim">全部渠道</span>';
}
function setPrimaryCustomerActivity(code){
  const list = (state.customerActivityDraft || []).slice();
  const i = list.indexOf(code);
  if(i <= 0) return;
  list.splice(i,1);
  list.unshift(code);
  setCustomerActivityDraft(list);
}
function productPalette(name){
  const palette = [
    {bg:'#eff6ff',border:'#bfdbfe',text:'#1e3a8a',dot:'#2563eb'},
    {bg:'#f0fdf4',border:'#bbf7d0',text:'#14532d',dot:'#16a34a'},
    {bg:'#fff7ed',border:'#fed7aa',text:'#7c2d12',dot:'#ea580c'},
    {bg:'#fef2f2',border:'#fecaca',text:'#7f1d1d',dot:'#dc2626'},
    {bg:'#f0fdfa',border:'#99f6e4',text:'#134e4a',dot:'#0f766e'},
    {bg:'#f5f3ff',border:'#ddd6fe',text:'#4c1d95',dot:'#7c3aed'},
    {bg:'#f8fafc',border:'#cbd5e1',text:'#334155',dot:'#64748b'},
  ];
  let hash = 0;
  for(const ch of String(name || '')) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[hash % palette.length];
}
function tagChipHtml(name, removableAttr=''){
  const p = productPalette(name);
  const remove = removableAttr ? `<button type="button" title="移除" ${removableAttr}="${esc(name)}">×</button>` : '';
  return `<span class="product-tag" style="background:${p.bg};border-color:${p.border};color:${p.text}"><span class="channel-dot" style="background:${p.dot}"></span>${esc(name)}${remove}</span>`;
}
function productTagHtml(name, removable=false){ return tagChipHtml(name, removable ? 'data-prod-remove' : ''); }
function addProductToCatalog(name){
  const clean = String(name || '').trim();
  if(!clean) return false;
  state.data.meta.products = state.data.meta.products || [];
  if(!state.data.meta.products.includes(clean)){
    state.data.meta.products.push(clean);
    state.data.meta.products.sort((a,b)=>String(a).localeCompare(String(b),'zh-CN'));
    state._needsPersist = true;
  }
  return true;
}
function setCustomerProducts(products){
  state.customerProductDraft = [...new Set((products || []).map(x=>String(x || '').trim()).filter(Boolean))];
  state.customerProductDraft.forEach(addProductToCatalog);
  renderProductPicker();
}
function customerProductCountries(continent){
  return COUNTRY_GROUPS.find(group=>group.name===continent)?.countries || [];
}
function customerProductMarketKey(continent,country){ return `${continent || ''}|${country || ''}`; }
function registerProductMarket(name,continent,country){
  const clean = String(name || '').trim();
  if(!clean || !continent || !country) return;
  const meta = state.data.meta;
  meta.product_market_map = meta.product_market_map && typeof meta.product_market_map === 'object' ? meta.product_market_map : {};
  const current = Array.isArray(meta.product_market_map[clean]) ? meta.product_market_map[clean] : [];
  const next = [...new Set([...current, customerProductMarketKey(continent,country)])];
  if(JSON.stringify(current) !== JSON.stringify(next)){
    meta.product_market_map[clean] = next;
    state._needsPersist = true;
  }
}
function customerProductsForMarket(continent,country){
  if(!continent || !country) return [];
  const preset = CUSTOMER_PRODUCT_MARKETS.countries[country] || CUSTOMER_PRODUCT_MARKETS.continents[continent] || [];
  const key = customerProductMarketKey(continent,country);
  const custom = (state.data.meta.products || []).filter(name=>{
    const markets = state.data.meta.product_market_map?.[name];
    return Array.isArray(markets) && markets.includes(key);
  });
  return [...new Set([...preset, ...custom])];
}
function inferCustomerProductMarket(customer){
  const explicitCountry = String(customer?.product_country || '').trim();
  const explicitContinent = String(customer?.product_continent || '').trim();
  if(explicitCountry){
    return {continent:explicitContinent || countryContinentMap()[explicitCountry] || '',country:explicitCountry};
  }
  if(explicitContinent) return {continent:explicitContinent,country:''};
  const products = customer?.product || [];
  if(products.includes('欧洲海运')) return {continent:'欧洲',country:''};
  if(products.some(product=>(CUSTOMER_PRODUCT_MARKETS.countries['美国'] || []).includes(product))) return {continent:'美洲',country:'美国'};
  return {continent:'',country:''};
}
function setCustomerProductMarket(continent='',country='',{render=true}={}){
  const validContinent = COUNTRY_GROUPS.some(group=>group.name===continent) ? continent : '';
  const validCountry = validContinent && customerProductCountries(validContinent).includes(country) ? country : '';
  state.customerProductMarketDraft = {continent:validContinent,country:validCountry};
  if(render) renderProductPicker();
}
function renderProductPicker(){
  const select = $('c-product-select');
  const selected = $('c-product-selected');
  if(!select || !selected) return;
  const continentSelect = $('c-product-continent');
  const countrySelect = $('c-product-country');
  const customInput = $('c-product-new');
  const customButton = $('c-product-add');
  const hint = $('c-product-market-hint');
  const market = state.customerProductMarketDraft || {continent:'',country:''};
  continentSelect.innerHTML = '<option value="">选择洲</option>' + COUNTRY_GROUPS.map(group=>`<option value="${esc(group.name)}">${esc(group.name)}</option>`).join('');
  continentSelect.value = market.continent || '';
  const countries = customerProductCountries(market.continent);
  countrySelect.innerHTML = `<option value="">${market.continent ? '选择国家' : '请先选择洲'}</option>` + countries.map(country=>`<option value="${esc(country)}">${esc(country)}</option>`).join('');
  countrySelect.value = market.country || '';
  countrySelect.disabled = !market.continent;
  const chosen = new Set(state.customerProductDraft || []);
  const marketProducts = customerProductsForMarket(market.continent,market.country);
  const options = marketProducts.filter(product=>!chosen.has(product));
  const placeholder = !market.country ? '请先选择国家' : (options.length ? '选择对应产品' : '暂无更多可选产品');
  select.innerHTML = `<option value="">${placeholder}</option>` + options.map(product=>`<option value="${esc(product)}">${esc(product)}</option>`).join('');
  select.disabled = !market.country || !options.length;
  if(customInput) customInput.disabled = !market.country;
  if(customButton) customButton.disabled = !market.country;
  selected.innerHTML = chosen.size ? [...chosen].map(p=>productTagHtml(p, true)).join('') : '<span class="tag-empty">请选择一个或多个产品类别</span>';
  if(hint){
    hint.className = 'customer-product-hint';
    if(!market.continent) hint.textContent = '先选择产品服务对应的洲和国家，再选择产品。';
    else if(!market.country) hint.textContent = `已选择${market.continent}，继续选择国家。`;
    else {
      const mismatched = [...chosen].filter(product=>!marketProducts.includes(product));
      if(mismatched.length){
        hint.classList.add('legacy');
        hint.textContent = `${market.continent} · ${market.country}；原有产品已保留，不适用的标签可手动移除。`;
      }else if(marketProducts.length){
        hint.classList.add('ready');
        hint.textContent = `${market.continent} · ${market.country}，当前可选 ${marketProducts.length} 项产品。`;
      }else{
        hint.classList.add('empty');
        hint.textContent = `${market.continent} · ${market.country} 暂无预设产品，可在下方新增该国家的产品。`;
      }
    }
  }
}
function countryOptions(){
  return COUNTRY_GROUPS.flatMap(g=>g.countries);
}
function countryContinentMap(){
  const map = {};
  COUNTRY_GROUPS.forEach(g=>g.countries.forEach(c=>{ map[c] = g.name; }));
  return map;
}
function matchDemandCountries(values){
  return matchDemandCountryDetails(values).matched;
}
function matchDemandCountryDetails(values){
  const all = countryOptions();
  const byLower = Object.fromEntries(all.map(c=>[c.toLowerCase(), c]));
  const alias = {'us':'美国','usa':'美国','u.s.':'美国','united states':'美国','united states of america':'美国','america':'美国','uk':'英国','u.k.':'英国','united kingdom':'英国','hong kong':'中国香港','香港':'中国香港','macau':'中国澳门','macao':'中国澳门','澳门':'中国澳门','taiwan':'中国台湾','台湾':'中国台湾','mainland china':'中国','china':'中国','uae':'阿拉伯联合酋长国','阿联酋':'阿拉伯联合酋长国','dominican republic':'多米尼加共和国','多米尼加':'多米尼加共和国'};
  const matched = [], unmatched = [];
  uniqueList(values || []).forEach(v=>{
    const clean = String(v || '').trim();
    if(!clean) return;
    const key = clean.toLowerCase();
    const hit = all.includes(clean) ? clean : (alias[key] || byLower[key] || '');
    if(hit) matched.push(hit); else unmatched.push(clean);
  });
  return {matched:uniqueList(matched), unmatched:uniqueList(unmatched)};
}
function demandContinentsForCountries(countries){
  const map = countryContinentMap();
  return uniqueList((countries || []).map(c=>map[c]).filter(Boolean));
}
function leadDemandOptions(){
  return DEFAULT_LEAD_DEMANDS.slice();
}
function ensureLeadDemandCatalog(){
  const d = state.data;
  const next = leadDemandOptions();
  if(JSON.stringify(next) !== JSON.stringify(d.meta.lead_demands || [])){
    d.meta.lead_demands = next;
    state._needsPersist = true;
  }
}
function leadOwnerOptions(){
  const d = state.data || {};
  return uniqueList([
    ...((d.meta || {}).lead_owners || []),
    ...((d.leads || []).map(l=>l.owner).filter(Boolean)),
    ...((d.customers || []).map(c=>c.owner).filter(Boolean))
  ]).sort((a,b)=>a.localeCompare(b, 'zh-CN'));
}
function ensureLeadOwnerCatalog(){
  const d = state.data;
  const next = leadOwnerOptions();
  if(JSON.stringify(next) !== JSON.stringify(d.meta.lead_owners || [])){
    d.meta.lead_owners = next;
    state._needsPersist = true;
  }
}
function addLeadDemandToCatalog(name){
  const clean = String(name || '').trim();
  if(!clean) return false;
  state.data.meta.lead_demands = state.data.meta.lead_demands || [];
  if(!state.data.meta.lead_demands.includes(clean)){
    state.data.meta.lead_demands.push(clean);
    state.data.meta.lead_demands.sort((a,b)=>a.localeCompare(b, 'zh-CN'));
    state._needsPersist = true;
  }
  return true;
}
function addLeadOwnerToCatalog(name){
  const clean = String(name || '').trim();
  if(!clean) return false;
  state.data.meta.lead_owners = state.data.meta.lead_owners || [];
  if(!state.data.meta.lead_owners.includes(clean)){
    state.data.meta.lead_owners.push(clean);
    state.data.meta.lead_owners.sort((a,b)=>a.localeCompare(b, 'zh-CN'));
    state._needsPersist = true;
  }
  return true;
}
function setLeadDemands(tags){
  state.leadDemandDraft = uniqueList(tags);
  state.leadDemandDraft.forEach(addLeadDemandToCatalog);
  renderLeadDemandPicker();
}
function renderLeadDemandPicker(){
  const select = $('l-demand-select');
  const selected = $('l-demand-selected');
  const hidden = $('l-demand');
  if(!select || !selected || !hidden) return;
  const chosen = new Set(state.leadDemandDraft || []);
  const options = leadDemandOptions().filter(p=>!chosen.has(p));
  select.innerHTML = '<option value="">选择历史需求标签</option>' + options.map(p=>`<option value="${esc(p)}">${esc(p)}</option>`).join('');
  selected.innerHTML = chosen.size ? [...chosen].map(p=>tagChipHtml(p, 'data-lead-demand-remove')).join('') : '<span class="tag-empty">请选择适配的公司产品</span>';
  hidden.value = [...chosen].join('、');
}
function setLeadOwner(name){
  const clean = String(name || '').trim();
  if(clean) addLeadOwnerToCatalog(clean);
  const hidden = $('l-owner');
  if(hidden) hidden.value = clean;
  renderLeadOwnerPicker(clean);
}
function renderLeadOwnerPicker(selected){
  const select = $('l-owner-select');
  const hidden = $('l-owner');
  if(!select || !hidden) return;
  const value = selected != null ? String(selected || '').trim() : String(hidden.value || '').trim();
  const owners = leadOwnerOptions();
  const extra = value && !owners.includes(value) ? [value] : [];
  select.innerHTML = '<option value="">不指定</option>' + [...extra, ...owners].map(o=>`<option value="${esc(o)}">${esc(o)}</option>`).join('');
  select.value = value;
  hidden.value = value;
}
function setLeadCountryDraft(countries=[], continents=[]){
  state.leadCountryDraft = matchDemandCountries(countries);
  const validContinents = new Set(COUNTRY_GROUPS.map(g=>g.name));
  state.leadContinentDraft = uniqueList([...(continents || []), ...demandContinentsForCountries(state.leadCountryDraft)]).filter(c=>validContinents.has(c));
  renderLeadCountryPicker();
}
function renderLeadCountryPicker(){
  const continentBox = $('l-continent-list');
  const countryBox = $('l-country-list');
  const selectedBox = $('l-country-selected');
  if(!continentBox || !countryBox || !selectedBox) return;
  const continents = new Set(state.leadContinentDraft || []);
  const countries = new Set(state.leadCountryDraft || []);
  continentBox.innerHTML = COUNTRY_GROUPS.map(g=>`<label><input type="checkbox" data-lead-continent="${esc(g.name)}" ${continents.has(g.name) ? 'checked' : ''}>${esc(g.name)}</label>`).join('');
  const visibleGroups = COUNTRY_GROUPS.filter(g=>continents.has(g.name));
  if(!visibleGroups.length){
    countryBox.classList.add('is-empty');
    countryBox.innerHTML = '先选择一个或多个需求大洲';
  }else{
    countryBox.classList.remove('is-empty');
    countryBox.innerHTML = visibleGroups.map(g=>`<label class="country-group-title"><input type="checkbox" data-lead-country-all="${esc(g.name)}" ${g.countries.every(c=>countries.has(c)) ? 'checked' : ''}>${esc(g.name)}全选</label>` +
      g.countries.map(c=>`<label><input type="checkbox" data-lead-country="${esc(c)}" ${countries.has(c) ? 'checked' : ''}>${esc(c)}</label>`).join('')).join('');
  }
  selectedBox.innerHTML = countries.size
    ? [...countries].map(c=>tagChipHtml(c, 'data-lead-country-remove')).join('')
    : '<span class="tag-empty">先选择需求大洲,再选择国家/地区</span>';
}
function leadDemandText(l){
  const tags = Array.isArray(l?.demand_tags) && l.demand_tags.length ? l.demand_tags : splitList(l?.demand);
  return tags.length ? tags.join('、') : (l?.demand || '');
}
function leadCountryText(l){
  const countries = Array.isArray(l?.demand_countries) ? l.demand_countries : splitList(l?.demand_countries);
  const unmatched = Array.isArray(l?.demand_countries_unmatched) ? l.demand_countries_unmatched : splitList(l?.demand_countries_unmatched);
  const continents = Array.isArray(l?.demand_continents) ? l.demand_continents : splitList(l?.demand_continents);
  const all = uniqueList([...countries, ...unmatched]);
  return all.length ? all.join('、') : continents.join('、');
}
function customerDisplay(c){ return c ? (c.short || c.name || c.id) : ''; }
function customerSearchBlob(c){
  return [c.id, c.seq, c.name, c.short, c.owner, (c.product || []).join(' '), c.sign_date, c.sign_year].join(' ').toLowerCase();
}
function customerSortBase(a,b){
  const da = String(a.sign_date || ''), db = String(b.sign_date || '');
  if(da !== db) return db.localeCompare(da);
  return String(a.seq || a.id).localeCompare(String(b.seq || b.id), 'zh-CN', {numeric:true});
}
function prevMonthKey(){
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
}
function customerPrevMonthRevenue(custId){
  const pm = prevMonthKey();
  let sum = 0;
  for(const r of state.data.revenues){ if(r.customer === custId && r.month === pm) sum += r.amount || 0; }
  return sum;
}
function revenueCustomerCandidates(query){
  const q = String(query || '').trim().toLowerCase();
  const rows = state.data.customers.slice();
  if(!q){
    // 无关键词时: 上个月有营业额的客户优先(金额高者靠前), 其余按签约时间倒序
    return rows.sort((a,b)=>{
      const ra = customerPrevMonthRevenue(a.id), rb = customerPrevMonthRevenue(b.id);
      if((ra > 0) !== (rb > 0)) return rb > 0 ? 1 : -1;
      if(ra !== rb) return rb - ra;
      return customerSortBase(a,b);
    });
  }
  return rows
    .map(c=>{
      const short = String(c.short || '').toLowerCase();
      const name = String(c.name || '').toLowerCase();
      const blob = customerSearchBlob(c);
      let score = 99;
      if(short === q || name === q || String(c.id).toLowerCase() === q) score = 0;
      else if(short.startsWith(q)) score = 1;
      else if(name.startsWith(q)) score = 2;
      else if(blob.includes(q)) score = 3;
      return {c, score};
    })
    .filter(x=>x.score < 99)
    .sort((a,b)=>a.score-b.score || customerSortBase(a.c,b.c))
    .map(x=>x.c);
}
function customerOptionHtml(c, attrName){
  const product = (c.product || []).join(' / ') || '未填产品';
  const date = c.sign_date || c.sign_year || '未填签约时间';
  return `<button type="button" class="cust-option" ${attrName}="${esc(c.id)}"><div class="name"><span class="short">${esc(customerDisplay(c))}</span><span class="full">${esc(c.name || '')}</span></div><div class="meta">${esc(date)} · ${esc(product)}</div></button>`;
}
function renderRevenueCustomerMenu(show=false){
  const input = $('r-cust-search'), menu = $('r-cust-menu');
  if(!input || !menu) return;
  const rows = revenueCustomerCandidates(input.value);
  menu.innerHTML = rows.length ? rows.map(c=>customerOptionHtml(c, 'data-rev-cust')).join('') : '<div class="cust-option empty">没有匹配客户</div>';
  if(show) menu.scrollTop = 0;
  menu.classList.toggle('show', show);
}
function renderRevenueFilterCustomerMenu(show=false){
  const input = $('rf-q'), menu = $('rf-cust-menu');
  if(!input || !menu) return;
  const ui = state.listUi.revenue || defaultListUi().revenue;
  const range = resolvedRangeState(ui, {allowFollow:true});
  const allowed = ui.rangeDimension === 'signed_customer'
    ? new Set(state.data.customers.filter(c=>customerSignedPeriodOK(c,{period:'all',rangeStart:range.start,rangeEnd:range.end})).map(c=>c.id))
    : new Set(state.data.revenues.filter(r=>revenuePeriodOK(r.month,{period:'all',rangeStart:range.start,rangeEnd:range.end})).map(r=>r.customer));
  const rows = revenueCustomerCandidates(input.value).filter(c=>allowed.has(c.id));
  menu.innerHTML = rows.length ? rows.map(c=>customerOptionHtml(c, 'data-filter-cust')).join('') : '<div class="cust-option empty">没有匹配客户</div>';
  if(show) menu.scrollTop = 0;
  menu.classList.toggle('show', show);
}
function setRevenueFilterCustomer(id){
  const c = state.data.customers.find(x=>x.id === id);
  if(!c) return false;
  $('rf-q').value = customerDisplay(c);
  state.listUi.revenue.q = customerDisplay(c);
  renderRevenueFilterCustomerMenu(false);
  renderLists();
  return true;
}
function setRevenueCustomer(id){
  const c = state.data.customers.find(x=>x.id === id);
  if(!c) return false;
  $('r-cust').value = c.id;
  $('r-cust-search').value = customerDisplay(c);
  $('r-cust-picked').textContent = `${c.name || customerDisplay(c)}${c.sign_date ? ' · ' + c.sign_date : ''}`;
  renderRevenueCustomerMenu(false);
  return true;
}
function resolveRevenueCustomer(){
  const current = $('r-cust').value;
  const selected = state.data.customers.find(c=>c.id === current);
  const q = $('r-cust-search').value.trim();
  if(selected && q === customerDisplay(selected)) return selected.id;
  const qLower = q.toLowerCase();
  const exact = state.data.customers.find(c=>[c.id, c.seq, c.short, c.name].some(v=>String(v || '').toLowerCase() === qLower));
  if(exact) return setRevenueCustomer(exact.id) ? exact.id : '';
  const candidates = revenueCustomerCandidates(q);
  if(candidates.length === 1) return setRevenueCustomer(candidates[0].id) ? candidates[0].id : '';
  return '';
}
function renderRevenueCustomerPicker(){
  const input = $('r-cust-search'), picked = $('r-cust-picked');
  if(!input || !picked) return;
  const selected = state.data.customers.find(c=>c.id === $('r-cust').value);
  if(selected && document.activeElement !== input){
    input.value = customerDisplay(selected);
    picked.textContent = `${selected.name || customerDisplay(selected)}${selected.sign_date ? ' · ' + selected.sign_date : ''}`;
  }else if(!$('r-cust').value && !input.value){
    picked.textContent = '下拉可滚动选择客户';
  }
  renderRevenueCustomerMenu(false);
}
function moveCustomerMenuActive(menu, dir){
  const options = [...menu.querySelectorAll('.cust-option:not(.empty)')];
  if(!options.length) return null;
  let idx = options.findIndex(x=>x.classList.contains('active'));
  if(idx >= 0) options[idx].classList.remove('active');
  idx = dir > 0 ? Math.min(options.length - 1, idx + 1) : Math.max(0, idx - 1);
  if(idx < 0) idx = 0;
  options[idx].classList.add('active');
  options[idx].scrollIntoView({block:'nearest'});
  return options[idx];
}
function tier1OfTier2(tier2Id){
  const m = maps(); return m.t2[tier2Id]?.tier1_id || null;
}
const AD_SPEND_COST_KEY = 'ad_spend';
const COST_COMPONENT_KEYS = ['exhibition','travel','labor',AD_SPEND_COST_KEY];
const LEGACY_CPL_COST_KEYS = ['exhibition','travel','labor'];
function activityCost(a){ return (n(a.cost_exhibition)||0) + (n(a.cost_travel)||0) + (n(a.cost_labor)||0); }
function cplCost(row){
  const selected = new Set(state.filters.cplCosts || COST_COMPONENT_KEYS);
  let total = 0;
  if(selected.has('exhibition')) total += row.cost_exhibition || 0;
  if(selected.has('travel')) total += row.cost_travel || 0;
  if(selected.has('labor')) total += row.cost_labor || 0;
  if(selected.has(AD_SPEND_COST_KEY)) total += row.cost_ad_spend || 0;
  return total;
}
function cplCostLabel(){
  const labels = {exhibition:'展会', travel:'差旅', labor:'人力', [AD_SPEND_COST_KEY]:'广告投放'};
  const selected = state.filters.cplCosts || COST_COMPONENT_KEYS;
  return selected.length === COST_COMPONENT_KEYS.length && COST_COMPONENT_KEYS.every(key=>selected.includes(key))
    ? '全部成本'
    : selected.map(x=>labels[x]).filter(Boolean).join('+');
}
function rate(a,b){ return b ? a / b : null; }
function roiCalc(rev, cost){ return cost ? (rev / cost) - 1 : null; }
function validMonthKey(value){ return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || '')); }
function monthSerial(value){
  if(!validMonthKey(value)) return null;
  const [y,m] = String(value).split('-').map(Number);
  return y * 12 + m - 1;
}
function moveMonthKey(value, offset){
  const serial = monthSerial(value);
  if(serial == null) return '';
  const next = serial + Number(offset || 0);
  const y = Math.floor(next / 12), m = (next % 12 + 12) % 12 + 1;
  return `${y}-${String(m).padStart(2,'0')}`;
}
function normalizeMonthRange(start='', end=''){
  let s = validMonthKey(start) ? String(start) : '';
  let e = validMonthKey(end) ? String(end) : '';
  if(s && e && s > e) [s,e] = [e,s];
  return {start:s, end:e};
}
function monthRangeOK(month, start='', end=''){
  const m = String(month || '').slice(0,7);
  if(!validMonthKey(m)) return false;
  const range = normalizeMonthRange(start, end);
  if(range.start && m < range.start) return false;
  if(range.end && m > range.end) return false;
  return true;
}
function dashboardMonthKeys({exposureOnly=false}={}){
  const d = state.data || {};
  const months = exposureOnly
    ? (d.exposures || []).map(e=>e.month || String(e.date || '').slice(0,7))
    : [
        ...(d.revenues || []).map(r=>r.month),
        ...(d.activities || []).map(a=>String(a.date || '').slice(0,7)),
        ...(d.leads || []).map(l=>String(l.date || '').slice(0,7)),
        ...(d.customers || []).map(customerSignMonth),
        ...(d.exposures || []).map(e=>e.month || String(e.date || '').slice(0,7)),
        ...(d.ad_delivery_daily || []).map(row=>String(row.date || '').slice(0,7))
      ];
  return [...new Set(months.filter(validMonthKey))].sort();
}
function rangeAnchorMonth(exposureOnly=false){
  const months = dashboardMonthKeys({exposureOnly});
  if(months.length) return months[months.length - 1];
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
}
const RANGE_MODES = ['year','previous_year','custom'];
function currentRangeYear(){ return new Date().getFullYear(); }
function presetMonthRange(mode='year'){
  if(mode !== 'year' && mode !== 'previous_year') return {start:'', end:''};
  const year = currentRangeYear() - (mode === 'previous_year' ? 1 : 0);
  return {start:`${year}-01`, end:`${year}-12`};
}
function legacyPeriodToRangeState(period='all'){
  const p = String(period || 'all');
  if(p === 'all') return {rangeMode:'all',rangeStart:'',rangeEnd:''};
  if(/^\d{4}$/.test(p)) return {rangeMode:'custom',rangeStart:`${p}-01`,rangeEnd:`${p}-12`};
  const q = p.match(/^(\d{4})-Q([1-4])$/);
  if(q){
    const first = (Number(q[2]) - 1) * 3 + 1;
    return {rangeMode:'custom',rangeStart:`${q[1]}-${String(first).padStart(2,'0')}`,rangeEnd:`${q[1]}-${String(first+2).padStart(2,'0')}`};
  }
  if(validMonthKey(p)) return {rangeMode:'custom',rangeStart:p,rangeEnd:p};
  return {rangeMode:'all',rangeStart:'',rangeEnd:''};
}
function legacyFieldsToRangeState(year='all', quarter='all', month='all', defaultMode='follow'){
  if(validMonthKey(month)) return {rangeMode:'custom',rangeStart:String(month),rangeEnd:String(month)};
  const anchorYear = rangeAnchorMonth().slice(0,4);
  const y = /^\d{4}$/.test(String(year || '')) ? String(year) : anchorYear;
  if(/^q[1-4]$/.test(String(quarter || ''))){
    const first = (Number(String(quarter).slice(1)) - 1) * 3 + 1;
    return {rangeMode:'custom',rangeStart:`${y}-${String(first).padStart(2,'0')}`,rangeEnd:`${y}-${String(first+2).padStart(2,'0')}`};
  }
  if(/^\d{4}$/.test(String(year || ''))) return {rangeMode:'custom',rangeStart:`${year}-01`,rangeEnd:`${year}-12`};
  return {rangeMode:defaultMode,rangeStart:'',rangeEnd:''};
}
function normalizeRangeState(obj, allowFollow=false, modeKey='rangeMode', startKey='rangeStart', endKey='rangeEnd'){
  if(!RANGE_MODES.includes(obj[modeKey])) obj[modeKey] = 'year';
  const range = normalizeMonthRange(obj[startKey], obj[endKey]);
  obj[startKey] = range.start;
  obj[endKey] = range.end;
}
function resolvedRangeState(obj=state.filters, {modeKey='rangeMode',startKey='rangeStart',endKey='rangeEnd'}={}){
  const mode = RANGE_MODES.includes(obj?.[modeKey]) ? obj[modeKey] : 'year';
  if(mode === 'custom') return normalizeMonthRange(obj?.[startKey], obj?.[endKey]);
  return presetMonthRange(mode);
}
function rangeFromOpts(opts={}){
  if(Object.prototype.hasOwnProperty.call(opts, 'rangeMode')) return resolvedRangeState(opts, {allowFollow:true});
  const explicit = Object.prototype.hasOwnProperty.call(opts, 'rangeStart') || Object.prototype.hasOwnProperty.call(opts, 'rangeEnd');
  return explicit ? normalizeMonthRange(opts.rangeStart, opts.rangeEnd) : resolvedRangeState(state.filters);
}
function rangeLabel(range){
  const r = normalizeMonthRange(range?.start, range?.end);
  if(!r.start && !r.end) return '累计';
  if(r.start && r.end && r.start === r.end) return r.start;
  if(r.start && r.end) return `${r.start} 至 ${r.end}`;
  if(r.start) return `${r.start} 起`;
  return `截至 ${r.end}`;
}
function previousMonthRange(range){
  const r = normalizeMonthRange(range?.start, range?.end);
  if(!r.start || !r.end) return null;
  const count = monthSerial(r.end) - monthSerial(r.start) + 1;
  if(count < 1) return null;
  const end = moveMonthKey(r.start, -1);
  return {start:moveMonthKey(end, -(count - 1)), end};
}
function monthKeysInRange(range, limit=120){
  const r = normalizeMonthRange(range?.start, range?.end);
  if(!r.start || !r.end) return [];
  const count = Math.min(limit, monthSerial(r.end) - monthSerial(r.start) + 1);
  return Array.from({length:Math.max(0,count)}, (_,i)=>moveMonthKey(r.start,i));
}
function rangePresetOptionsHtml(){
  const year = currentRangeYear();
  return `<option value="year">${year}年全年</option><option value="previous_year">${year-1}年全年</option><option value="custom">自定义</option>`;
}
function syncRangeControls(prefix, obj, {allowFollow=false,modeKey='rangeMode',startKey='rangeStart',endKey='rangeEnd'}={}){
  const modeEl = $(`${prefix}-range-mode`), startEl = $(`${prefix}-range-start`), endEl = $(`${prefix}-range-end`);
  if(!modeEl || !startEl || !endEl) return;
  normalizeRangeState(obj, allowFollow, modeKey, startKey, endKey);
  modeEl.innerHTML = rangePresetOptionsHtml();
  modeEl.value = obj[modeKey];
  const range = resolvedRangeState(obj, {modeKey,startKey,endKey});
  startEl.value = range.start;
  endEl.value = range.end;
  const editable = obj[modeKey] === 'custom';
  startEl.disabled = !editable;
  endEl.disabled = !editable;
  startEl.closest('.fld')?.classList.toggle('range-follow', !editable);
  endEl.closest('.fld')?.classList.toggle('range-follow', !editable);
}
function bindRangeControls(prefix, getObj, {allowFollow=false,modeKey='rangeMode',startKey='rangeStart',endKey='rangeEnd',onChange=renderAll}={}){
  const modeEl = $(`${prefix}-range-mode`), startEl = $(`${prefix}-range-start`), endEl = $(`${prefix}-range-end`);
  if(!modeEl || !startEl || !endEl) return;
  modeEl.addEventListener('change', e=>{
    const obj = getObj();
    const previous = resolvedRangeState(obj, {modeKey,startKey,endKey});
    obj[modeKey] = e.target.value;
    if(obj[modeKey] === 'custom' && !obj[startKey] && !obj[endKey]){
      obj[startKey] = previous.start;
      obj[endKey] = previous.end;
    }
    onChange();
  });
  const updateCustom = ()=>{
    const obj = getObj();
    obj[modeKey] = 'custom';
    obj[startKey] = startEl.value;
    obj[endKey] = endEl.value;
    normalizeRangeState(obj, allowFollow, modeKey, startKey, endKey);
    onChange();
  };
  startEl.addEventListener('change', updateCustom);
  endEl.addEventListener('change', updateCustom);
}
function monthQuarter(month){
  const mm = Number(String(month || '').slice(5,7));
  return mm >= 1 && mm <= 12 ? `q${Math.ceil(mm / 3)}` : 'all';
}
function quarterOK(month, opts={}){
  const q = opts.quarter || 'all';
  if(q === 'all') return true;
  if(monthQuarter(month) !== q) return false;
  const y = opts.year;
  if(y == null || y === 'all' || y === '') return true;
  return String(month || '').startsWith(String(y));
}
function periodMatchesMonth(month, period='all'){
  const m = String(month || '');
  const p = String(period || 'all');
  if(p === 'all') return true;
  if(/^\d{4}-\d{2}$/.test(p)) return m === p;
  const qm = p.match(/^(\d{4})-Q([1-4])$/);
  if(qm) return m.startsWith(qm[1]) && monthQuarter(m) === `q${qm[2]}`;
  if(/^\d{4}$/.test(p)) return m.startsWith(p);
  return m.startsWith(p);
}
function activityMonthValue(a){
  const dateMonth = String(a?.date || '').slice(0,7);
  if(/^\d{4}-\d{2}$/.test(dateMonth)) return dateMonth;
  return a?.year ? `${a.year}-01` : '';
}
function revenuePeriodOK(month, opts={}){
  const selectedMonth = opts.month || 'all';
  if(selectedMonth !== 'all') return String(month || '') === selectedMonth;
  if(!quarterOK(month, opts)) return false;
  const range = rangeFromOpts(opts);
  if(range.start || range.end) return monthRangeOK(month, range.start, range.end);
  if(Object.prototype.hasOwnProperty.call(opts, 'rangeStart') || Object.prototype.hasOwnProperty.call(opts, 'rangeEnd')) return true;
  const p = opts.period ?? state.filters.period;
  return periodMatchesMonth(month, p);
}
function activityPeriodOK(a, opts={}){
  const month = activityMonthValue(a);
  const selectedMonth = opts.month || 'all';
  if(selectedMonth !== 'all') return month === selectedMonth;
  if(!quarterOK(month, opts)) return false;
  const range = rangeFromOpts(opts);
  if(range.start || range.end) return monthRangeOK(month, range.start, range.end);
  if(Object.prototype.hasOwnProperty.call(opts, 'rangeStart') || Object.prototype.hasOwnProperty.call(opts, 'rangeEnd')) return true;
  const p = opts.period ?? state.filters.period;
  if(periodMatchesMonth(month, p)) return true;
  return /^\d{4}$/.test(String(p)) && String(a.year || '') === String(p);
}
function periodFilterActive(opts={}){
  const p = String(opts.period ?? 'all');
  const month = String(opts.month || 'all');
  const quarter = String(opts.quarter || 'all');
  const year = String(opts.year || 'all');
  const range = rangeFromOpts(opts);
  return p !== 'all' || month !== 'all' || quarter !== 'all' || year !== 'all' || !!range.start || !!range.end;
}
function activityHasOwnBusinessData(a){
  if(!a) return false;
  if(String(a.date || '').trim()) return true;
  if(String(a.note || '').trim()) return true;
  const keys = ['target','leads_actual','valid_customers','opportunities','partners','cost_exhibition','cost_travel','cost_labor','gmv'];
  return keys.some(k=>(n(a[k]) || 0) !== 0);
}
function leadPeriodOK(l, opts={}){
  const month = String(l.date || '').slice(0,7);
  const selectedMonth = opts.month || 'all';
  if(selectedMonth !== 'all') return month === selectedMonth;
  if(!quarterOK(month, opts)) return false;
  const range = rangeFromOpts(opts);
  if(range.start || range.end) return monthRangeOK(month, range.start, range.end);
  if(Object.prototype.hasOwnProperty.call(opts, 'rangeStart') || Object.prototype.hasOwnProperty.call(opts, 'rangeEnd')) return true;
  const p = opts.period ?? state.filters.period;
  if(periodMatchesMonth(month, p)) return true;
  return /^\d{4}$/.test(String(p)) && String(l.year || '').startsWith(String(p));
}
function channelOK(tier2Id, opts={}, m=maps()){
  const tier1 = opts.tier1 ?? state.filters.tier1;
  const tier2 = opts.tier2 ?? state.filters.tier2;
  if(tier2 !== 'all') return tier2Id === tier2;
  if(tier1 !== 'all') return m.t2[tier2Id]?.tier1_id === tier1;
  return true;
}
function tier3Value(opts={}){
  return opts.tier3 ?? state.filters.tier3 ?? 'all';
}
function activityTier3OK(a, opts={}){
  const tier3 = tier3Value(opts);
  return tier3 === 'all' || a?.code === tier3 || a?.tier3_parent_code === tier3;
}
function customerChannelFilterOK(c, opts={}, m=maps()){
  const tier1 = opts.tier1 ?? state.filters.tier1 ?? 'all';
  const tier2 = opts.tier2 ?? state.filters.tier2 ?? 'all';
  const tier3 = opts.tier3 ?? state.filters.tier3 ?? 'all';
  const codes = customerActivityCodes(c, m);
  if(tier3 !== 'all') return codes.includes(tier3);
  if(tier1 === 'all' && tier2 === 'all') return true;
  const tier2Matches = id=>{
    if(!id) return false;
    if(tier2 !== 'all') return id === tier2;
    return m.t2[id]?.tier1_id === tier1;
  };
  const activityTier2s = codes.map(code=>m.act[code]?.tier2_id).filter(Boolean);
  if(activityTier2s.length) return activityTier2s.some(tier2Matches);
  return tier2Matches(c.tier2_id);
}
function syncActivityTier2References(code, oldTier2Id, newTier2Id){
  if(!code || !newTier2Id || oldTier2Id === newTier2Id) return 0;
  const relatedCodes = new Set([code]);
  (state.data.activities || []).forEach(a=>{
    if(a.tier3_parent_code === code){
      relatedCodes.add(a.code);
      if(!a.tier2_id || a.tier2_id === oldTier2Id) a.tier2_id = newTier2Id;
    }
  });
  let changed = 0;
  (state.data.leads || []).forEach(l=>{
    if(!relatedCodes.has(l.activity_code)) return;
    if(!l.tier2_id || l.tier2_id === oldTier2Id){
      l.tier2_id = newTier2Id;
      changed++;
    }
  });
  (state.data.customers || []).forEach(c=>{
    const codes = Array.isArray(c.activity_codes) ? c.activity_codes : [];
    if(!codes.some(activityCode=>relatedCodes.has(activityCode))) return;
    const primaryCode = codes[0] || null;
    if((codes.length === 1 || relatedCodes.has(primaryCode)) && (!c.tier2_id || c.tier2_id === oldTier2Id)){
      c.tier2_id = newTier2Id;
      changed++;
    }
  });
  return changed;
}
function syncTier4ParentReferences(id, oldTier3Code, newTier3Code){
  if(!id || oldTier3Code === newTier3Code) return 0;
  const newParent = newTier3Code ? state.data.activities.find(a=>a.code===newTier3Code) : null;
  const newTier2Id = newParent?.tier2_id || '';
  const affectedActivityCodes = new Set();
  let changed = 0;
  (state.data.activities || []).forEach(a=>{
    if(a.tier4_id !== id) return;
    affectedActivityCodes.add(a.code);
    if(newTier3Code) a.tier3_parent_code = newTier3Code;
    if(newTier2Id) a.tier2_id = newTier2Id;
    changed++;
  });
  if(!newTier3Code) return changed;
  (state.data.customers || []).forEach(c=>{
    if(c.tier4_id !== id) return;
    const codes = Array.isArray(c.activity_codes) ? c.activity_codes : [];
    c.activity_codes = Array.from(new Set([...codes.map(code=>code===oldTier3Code?newTier3Code:code), newTier3Code].filter(Boolean)));
    if(newTier2Id) c.tier2_id = newTier2Id;
    changed++;
  });
  (state.data.leads || []).forEach(l=>{
    if(!affectedActivityCodes.has(l.activity_code)) return;
    if(newTier2Id) l.tier2_id = newTier2Id;
    changed++;
  });
  return changed;
}
function selectedActivities(){ return state.data.activities.filter(a => activityPeriodOK(a) && channelOK(a.tier2_id)); }
function channelTrackingSelfMode(item){
  return item?.tracking_mode === 'rolling' ? 'rolling' : 'event';
}
function channelTrackingLabelFromMode(mode){
  return mode === 'rolling' ? '滚动渠道' : '一次性';
}
function channelTrackingPath(type, id, m=maps()){
  const path = [];
  if(type === 'tier1'){
    if(m.t1[id]) path.push({type:'tier1', item:m.t1[id], label:m.t1[id].name || id});
    return path;
  }
  if(type === 'tier2'){
    const t2 = m.t2[id];
    if(t2){
      if(m.t1[t2.tier1_id]) path.push({type:'tier1', item:m.t1[t2.tier1_id], label:m.t1[t2.tier1_id].name || t2.tier1_id});
      path.push({type:'tier2', item:t2, label:t2.name || id});
    }
    return path;
  }
  if(type === 'tier3'){
    const a = m.act[id];
    if(a){
      const t2 = m.t2[a.tier2_id];
      if(t2 && m.t1[t2.tier1_id]) path.push({type:'tier1', item:m.t1[t2.tier1_id], label:m.t1[t2.tier1_id].name || t2.tier1_id});
      if(t2) path.push({type:'tier2', item:t2, label:t2.name || a.tier2_id});
      path.push({type:'tier3', item:a, label:a.name || id});
    }
    return path;
  }
  if(type === 'tier4'){
    const t4 = m.t4[id];
    const parent = t4 ? m.act[t4.tier3_code] : null;
    const t2 = parent ? m.t2[parent.tier2_id] : null;
    if(t2 && m.t1[t2.tier1_id]) path.push({type:'tier1', item:m.t1[t2.tier1_id], label:m.t1[t2.tier1_id].name || t2.tier1_id});
    if(t2) path.push({type:'tier2', item:t2, label:t2.name || parent?.tier2_id});
    if(parent) path.push({type:'tier3', item:parent, label:parent.name || parent.code});
    if(t4) path.push({type:'tier4', item:t4, label:t4.name || id});
  }
  return path;
}
function channelEffectiveTrackingMode(type, id, m=maps()){
  return channelTrackingPath(type, id, m).some(x=>channelTrackingSelfMode(x.item) === 'rolling') ? 'rolling' : 'event';
}
function channelTrackingInheritedFrom(type, id, m=maps()){
  const path = channelTrackingPath(type, id, m);
  if(!path.length) return null;
  const self = path[path.length - 1];
  if(channelTrackingSelfMode(self.item) === 'rolling') return null;
  return path.slice(0, -1).find(x=>channelTrackingSelfMode(x.item) === 'rolling') || null;
}
function channelTrackingControlHtml(type, id, item, m=maps()){
  const selfRolling = channelTrackingSelfMode(item) === 'rolling';
  const inherited = channelTrackingInheritedFrom(type, id, m);
  const effective = selfRolling || !!inherited;
  const note = inherited
    ? `当前继承「${inherited.label}」的滚动渠道设置;如需取消,请到对应上级关闭。`
    : (selfRolling ? '已设为滚动渠道,下级渠道会自动按滚动口径统计。' : '未设为滚动渠道,仅按本期发生数据统计。');
  return `<div class="fld"><label>渠道统计类型</label>
    <label class="channel-mode-toggle ${inherited?'inherited':''}" title="${esc(note)}">
      <input type="checkbox" data-ch-rolling-type="${esc(type)}" data-ch-rolling-id="${esc(id)}" ${selfRolling?'checked':''}>
      <span>${selfRolling ? '设为滚动渠道' : '设为滚动渠道'}</span>
      <span class="channel-mini-pill">${effective ? (inherited ? '继承滚动' : '滚动') : '一次性'}</span>
    </label>
    <span class="hint">${esc(note)}</span>
  </div>`;
}
function channelTrackingMiniPill(type, id, m=maps()){
  const mode = channelEffectiveTrackingMode(type, id, m);
  const inherited = channelTrackingInheritedFrom(type, id, m);
  const label = mode === 'rolling' ? (inherited ? '继承滚动' : '滚动') : '一次性';
  return `<span class="channel-mini-pill">${esc(label)}</span>`;
}
function setChannelTrackingMode(type, id, rolling){
  const d = state.data;
  let item = null;
  if(type === 'tier1') item = d.channels.tier1.find(x=>x.id===id);
  if(type === 'tier2') item = d.channels.tier2.find(x=>x.id===id);
  if(type === 'tier3') item = d.activities.find(x=>x.code===id);
  if(type === 'tier4') item = (d.channels.tier4 || []).find(x=>x.id===id);
  if(!item) return false;
  item.tracking_mode = rolling ? 'rolling' : 'event';
  return true;
}
function activityTrackingPath(a, m=maps()){
  if(!a) return [];
  const parent = activityTier3Parent(a, m) || a;
  const path = channelTrackingPath('tier3', parent.code, m);
  const t4 = a.tier4_id ? m.t4[a.tier4_id] : null;
  if(t4) path.push({type:'tier4', item:t4, label:t4.name || t4.id});
  return path;
}
function activityTrackingMode(a, m=maps()){
  return activityTrackingPath(a, m).some(x=>channelTrackingSelfMode(x.item) === 'rolling') ? 'rolling' : 'event';
}
function activityTrackingLabel(a, m=maps()){
  return channelTrackingLabelFromMode(activityTrackingMode(a, m));
}
function leadCountForActivity(code, opts={}){
  if(!code) return 0;
  return (state.data.leads || []).filter(l=>l.activity_code === code && leadPeriodOK(l, opts)).length;
}
function leadLifetimeStatsForActivity(code){
  const rows = (state.data.leads || []).filter(l=>l.activity_code === code);
  const dates = rows.map(l=>l.date).filter(Boolean).sort();
  return {total:rows.length, latest:dates[dates.length - 1] || ''};
}
function activityManualLeadCount(a, opts={}){
  if(!a) return 0;
  return activityPeriodOK(a, opts) ? (n(a?.leads_actual) || 0) : 0;
}
function activityMetricMode(a){
  return ['auto','manual','pool','sum'].includes(a?.lead_count_mode) ? a.lead_count_mode : 'auto';
}
function activityMetricModeLabel(mode){
  return ({auto:'自动防重',manual:'仅手填',pool:'仅明细',sum:'手填+明细'})[mode] || '自动防重';
}
function combineActivityMetric(manual, pool, mode='auto'){
  if(mode === 'manual') return manual;
  if(mode === 'pool') return pool;
  if(mode === 'sum') return manual + pool;
  return Math.max(manual, pool);
}
function activityLeadBreakdown(a, opts={}){
  const manual = activityManualLeadCount(a, opts);
  const pool = leadCountForActivity(a?.code, opts);
  const mode = activityMetricMode(a);
  return {manual, pool, mode, total:combineActivityMetric(manual, pool, mode)};
}
function activityHasPeriodSignal(a, opts={}){
  if(!a) return false;
  if(leadCountForActivity(a?.code, opts) > 0) return true;
  if(adSpendRowsForActivity(a.code, opts).length) return true;
  return activityHasOwnBusinessData(a) && activityPeriodOK(a, opts);
}
function activityTier3HasPeriodSignal(a, opts={}, m=maps()){
  if(activityHasPeriodSignal(a, opts)) return true;
  if(!a?.code || isActivityLeaf(a)) return false;
  return state.data.activities.some(x=>x.tier3_parent_code === a.code && activityHasPeriodSignal(x, opts));
}
function tier4HasPeriodSignal(t4, opts={}, m=maps()){
  if(!t4?.tier3_code) return false;
  const parent = m.act[t4.tier3_code];
  if(activityHasPeriodSignal(parent, opts)) return true;
  return state.data.activities.some(x=>x.tier3_parent_code === t4.tier3_code && x.tier4_id === t4.id && activityHasPeriodSignal(x, opts));
}
function activityListPeriodOpts(ui=state.listUi.activity || {}){
  const range = resolvedRangeState(ui, {allowFollow:true});
  return {
    period:'all', rangeStart:range.start, rangeEnd:range.end,
    tier1: ui.tier1 || 'all',
    tier2: ui.tier2 || 'all',
    tier3: ui.tier3 || 'all'
  };
}
function leadCountsAsValid(l){
  return ['valid','opportunity','converted'].includes(l?.status) || l?.is_opportunity === true || !!l?.customer_id;
}
function activityValidCustomerBreakdown(a, opts={}){
  const manual = activityPeriodOK(a, opts) ? (n(a?.valid_customers) || 0) : 0;
  const pool = activityLeadList(a, opts).filter(leadCountsAsValid).length;
  const mode = activityMetricMode(a);
  return {manual, pool, mode, total:combineActivityMetric(manual, pool, mode)};
}
function activityValidCustomers(a, opts={}){
  return activityValidCustomerBreakdown(a, opts).total;
}
function activityOpportunityBreakdown(a, opts={}){
  const manual = activityPeriodOK(a, opts) ? (n(a?.opportunities) || 0) : 0;
  const pool = activityLeadList(a, opts).filter(l=>l.is_opportunity === true || ['opportunity','converted'].includes(l.status)).length;
  const mode = activityMetricMode(a);
  return {manual, pool, mode, total:combineActivityMetric(manual, pool, mode)};
}
function activityLeadList(activity, opts={}){
  const m = maps();
  const a = typeof activity === 'string' ? m.act[activity] : activity;
  if(!a) return [];
  const limited = periodFilterActive(opts);
  return (state.data.leads || [])
    .filter(l=>l.activity_code === a.code && (!limited || leadPeriodOK(l, opts)))
    .slice()
    .sort((x,y)=>String(y.date || '').localeCompare(String(x.date || '')) || String(y.id || '').localeCompare(String(x.id || '')));
}
function activityLeadStats(a, opts={}){
  const limited = periodFilterActive(opts);
  const manual = opts.manual != null ? n(opts.manual) || 0 : (limited ? activityManualLeadCount(a, opts) : n(a?.leads_actual) || 0);
  const rows = activityLeadList(a, opts);
  const dates = rows.map(l=>l.date).filter(Boolean).sort();
  return {manual, linked:rows.length, display:combineActivityMetric(manual, rows.length, activityMetricMode(a)), latest:dates[dates.length - 1] || ''};
}
function renderActivityDerivedMetricHints(a, opts={}){
  const validEl = $('a-valid-hint'), oppEl = $('a-opp-hint');
  if(!validEl || !oppEl) return;
  if(!a){
    validEl.textContent = '有效率=有效客户 / 总线索；明细按状态自动派生';
    oppEl.textContent = '商机选择或商机状态会自动参与统计';
    return;
  }
  const valid = activityValidCustomerBreakdown(a, opts);
  const opp = activityOpportunityBreakdown(a, opts);
  const label = activityMetricModeLabel(activityMetricMode(a));
  validEl.textContent = `统计 ${fmtNum(valid.total,0)}（手填 ${fmtNum(valid.manual,0)} / 明细 ${fmtNum(valid.pool,0)} · ${label}）`;
  oppEl.textContent = `统计 ${fmtNum(opp.total,0)}（手填 ${fmtNum(opp.manual,0)} / 明细 ${fmtNum(opp.pool,0)} · ${label}）`;
}
function renderActivityLeadsHint(a, opts={}){
  const el = $('a-leads-hint');
  if(!el) return;
  renderActivityDerivedMetricHints(a, opts);
  if(!a){
    el.textContent = '默认自动防重:手填汇总与线索明细取较大值';
    el.classList.remove('signed-detail-ready');
    el.removeAttribute('tabindex');
    delete el.dataset.leadsActivity;
    el.title = '';
    return;
  }
  const s = activityLeadStats(a, opts);
  const limited = periodFilterActive(opts);
  const allLinked = limited ? activityLeadStats(a).linked : s.linked;
  const latest = s.latest ? `；最新线索 ${s.latest}` : '';
  el.textContent = `${limited ? '本期' : ''}线索池 ${fmtNum(s.linked,0)} 条${limited ? ` / 历史全部 ${fmtNum(allLinked,0)} 条` : ''}；统计 ${fmtNum(activityLeadBreakdown(a, opts).total,0)}（手填 ${fmtNum(s.manual,0)} / 明细 ${fmtNum(s.linked,0)} · ${activityMetricModeLabel(activityMetricMode(a))}）${latest}`;
  el.dataset.leadsActivity = a.code;
  el.classList.add('signed-detail-ready');
  el.tabIndex = 0;
  el.title = s.linked ? '点击查看关联线索明细' : '点击查看当前线索关联状态';
}
function activityCustomerSignedCount(activity, opts={}){
  return activityCustomerSignedList(activity, opts).length;
}
function activityCustomerSignedMatchReason(a, c, m=maps()){
  const codes = customerActivityCodes(c, m);
  const parentCode = a?.tier3_parent_code || a?.code;
  if((c.activity_codes || []).includes(a?.code)) return isActivityLeaf(a) ? '直接关联四级编码' : '直接关联三级渠道';
  if(a?.tier4_id && c.tier4_id === a.tier4_id) return '同四级渠道';
  if(!isActivityLeaf(a) && codes.includes(a?.code)) return '客户来源含该三级';
  if(a?.tier3_parent_code && codes.includes(parentCode) && a.tier4_id && c.tier4_id === a.tier4_id) return '父级三级 + 四级匹配';
  return '渠道关联';
}
function activityCustomerSignedList(activity, opts={}){
  const m = maps();
  const a = typeof activity === 'string' ? m.act[activity] : activity;
  if(!a) return [];
  const limited = periodFilterActive(opts);
  const parentCode = a.tier3_parent_code || a.code;
  return state.data.customers.filter(c=>{
    if(limited && !customerSignedPeriodOK(c, opts)) return false;
    const codes = customerActivityCodes(c, m);
    if((c.activity_codes || []).includes(a.code)) return true;
    if(a.tier4_id && c.tier4_id === a.tier4_id) return true;
    if(!isActivityLeaf(a) && codes.includes(a.code)) return true;
    return !!(a.tier3_parent_code && codes.includes(parentCode) && a.tier4_id && c.tier4_id === a.tier4_id);
  }).map(c=>({customer:c, reason:activityCustomerSignedMatchReason(a, c, m)}));
}
function activitySignedStats(a, opts={}){
  const linked = activityCustomerSignedCount(a, opts);
  return {manual:0, linked, display:linked};
}
function renderActivitySignedHint(a, opts={}){
  const el = $('a-signed-hint');
  if(!el) return;
  if(!a){
    el.textContent = '来源客户页关联当前渠道,不支持手填';
    el.classList.remove('signed-detail-ready');
    el.removeAttribute('tabindex');
    delete el.dataset.signedActivity;
    el.title = '';
    const input = $('a-signed');
    if(input) input.value = '';
    return;
  }
  const s = activitySignedStats(a);
  const viewStats = activitySignedStats(a, opts);
  const limited = periodFilterActive(opts);
  const input = $('a-signed');
  if(input) input.value = String(viewStats.linked || 0);
  el.textContent = `${limited ? '本期客户页关联' : '客户页已关联'} ${fmtNum(viewStats.linked,0)} 个${limited ? ` / 历史全部 ${fmtNum(s.linked,0)} 个` : ''}；签约客户数只来源客户页渠道关联`;
  el.dataset.signedActivity = a.code;
  el.classList.add('signed-detail-ready');
  el.tabIndex = 0;
  el.title = (limited ? viewStats.linked : s.linked) ? '点击查看关联的签约客户' : '点击查看当前关联客户明细';
}
function activityDraftForSignedStats(){
  const m = maps();
  const existing = state.editingActivity ? (m.act[state.editingActivity] || state.data.activities.find(x=>x.code === state.editingActivity)) : null;
  const tier2 = $('a-tier2')?.value || existing?.tier2_id || '';
  const tier3 = $('a-tier3')?.value || existing?.tier3_parent_code || existing?.code || '';
  const tier4 = $('a-tier4')?.value || existing?.tier4_id || '';
  const parent = tier3 ? (m.act[tier3] || activityTier3Parent(existing, m)) : activityTier3Parent(existing, m);
  const code = ($('a-code')?.value || '').trim() || existing?.code || parent?.code || '';
  if(!code && !tier3 && !tier4) return null;
  return Object.assign({}, existing || {}, {
    code,
    tier2_id: parent?.tier2_id || tier2,
    tier3_parent_code: tier4 ? tier3 : (existing?.tier3_parent_code || ''),
    tier4_id: tier4,
    name: m.t4[tier4]?.name || parent?.name || existing?.name || code
  });
}
function refreshActivitySignedField(){
  renderActivitySignedHint(activityDraftForSignedStats(), activityListPeriodOpts(state.listUi.activity));
}
function closeActivitySignedCustomers(){
  $('activity-customers-modal')?.classList.remove('show');
}
function showActivityLeads(code){
  const m = maps();
  const a = m.act[code] || state.data.activities.find(x=>x.code === code);
  if(!a){ toast('未找到当前市场活动'); return; }
  const opts = activityListPeriodOpts(state.listUi.activity);
  const stats = activityLeadStats(a, opts);
  const allStats = activityLeadStats(a);
  const rows = activityLeadList(a, opts);
  const limited = periodFilterActive(opts);
  const title = $('activity-customers-title');
  const body = $('activity-customers-body');
  if(title) title.textContent = `关联线索明细 · ${a.name || a.code}`;
  if(!body) return;
  const summary = `<div class="activity-customer-summary">
    <span class="pill">${limited ? '本期线索池' : '线索池关联'} ${fmtNum(stats.linked,0)} 条</span>
    ${limited ? `<span class="pill">历史全部 ${fmtNum(allStats.linked,0)} 条</span>` : ''}
    <span class="pill">手填线索 ${fmtNum(stats.manual,0)}</span>
    <span class="pill">列表/看板展示 ${fmtNum(stats.display,0)}</span>
    ${stats.latest ? `<span class="pill">最新线索 ${esc(stats.latest)}</span>` : ''}
  </div>`;
  if(!rows.length){
    body.innerHTML = summary + '<div class="activity-customer-empty">暂无线索池明细关联到该市场渠道。可以到「线索」页面录入线索并选择对应三级/四级渠道后自动计入。</div>';
    $('activity-customers-modal')?.classList.add('show');
    return;
  }
  const tableRows = rows.map(l=>{
    const contact = [l.phone,l.wechat,l.email].filter(Boolean).join(' / ') || '-';
    return `<tr>
      <td>${esc(l.date || '-')}</td>
      <td class="txt"><b>${esc(l.company || '-')}</b></td>
      <td>${esc(l.contact || '-')}</td>
      <td class="txt">${esc(contact)}</td>
      <td>${esc(l.type || '-')}</td>
      <td class="txt">${esc(l.customer_profile || '-')}</td>
      <td class="txt">${esc(leadCountryText(l) || '-')}</td>
      <td class="txt">${esc(leadDemandText(l) || '-')}</td>
      <td>${l.is_opportunity ? '<span class="pill">是</span>' : '<span class="dim">否</span>'}</td>
      <td><span class="pill">${esc(l.level || '-')}</span></td>
      <td>${esc(leadStatusLabel(l.status))}</td>
      <td>${esc(l.owner || '-')}</td>
      <td><button class="toolbtn small" data-activity-lead-edit="${esc(l.id)}">编辑线索</button></td>
    </tr>`;
  }).join('');
  body.innerHTML = `${summary}<div class="data-scroll-wrap" style="max-height:54vh"><table class="activity-lead-table"><thead><tr><th>日期</th><th class="txt">公司</th><th>联系人</th><th class="txt">联系方式</th><th>类型</th><th class="txt">客户画像</th><th class="txt">需求国家</th><th class="txt">产品需求</th><th>商机</th><th>等级</th><th>状态</th><th>跟进人</th><th>操作</th></tr></thead><tbody>${tableRows}</tbody></table></div>`;
  $('activity-customers-modal')?.classList.add('show');
}
function showActivitySignedCustomers(code){
  const m = maps();
  const a = m.act[code] || state.data.activities.find(x=>x.code === code);
  if(!a){ toast('未找到当前市场活动'); return; }
  const opts = activityListPeriodOpts(state.listUi.activity);
  const signed = activitySignedStats(a, opts);
  const allSigned = activitySignedStats(a);
  const rows = activityCustomerSignedList(a, opts);
  const limited = periodFilterActive(opts);
  const title = $('activity-customers-title');
  const body = $('activity-customers-body');
  if(title) title.textContent = `关联签约客户 · ${a.name || a.code}`;
  if(!body) return;
  const totalRevenue = rows.reduce((sum, item)=>sum + customerRevenueTotal(item.customer.id, false), 0);
  const summary = `<div class="activity-customer-summary">
    <span class="pill">${limited ? '本期客户页关联' : '客户页关联'} ${fmtNum(rows.length,0)} 个</span>
    ${limited ? `<span class="pill">历史全部 ${fmtNum(allSigned.linked,0)} 个</span>` : ''}
    <span class="pill">列表/看板展示 ${fmtNum(signed.display,0)}</span>
    <span class="pill">客户总营业额 ${fmtMoneyFull(totalRevenue)}</span>
  </div>`;
  if(!rows.length){
    body.innerHTML = summary + '<div class="activity-customer-empty">暂无客户在客户页关联到该市场渠道。可以到「客户」页面给客户选择对应三级/四级渠道后自动计入。</div>';
    $('activity-customers-modal')?.classList.add('show');
    return;
  }
  const tableRows = rows.map(({customer:c, reason})=>{
    const products = (c.product || []).map(p=>productTagHtml(p)).join('') || '<span class="dim">-</span>';
    return `<tr>
      <td class="txt"><b>${esc(c.name || '-')}</b></td>
      <td class="txt">${esc(c.short || '-')}</td>
      <td>${esc(c.sign_date || c.sign_year || '-')}</td>
      <td class="txt">${products}</td>
      <td class="txt"><div class="activity-customer-source">${customerChannelBadgesHtml(c) || '<span class="dim">-</span>'}</div></td>
      <td class="txt"><span class="pill">${esc(reason)}</span></td>
      <td>${fmtMoneyFull(customerRevenueTotal(c.id, false))}</td>
      <td><button class="toolbtn small" data-activity-customer-edit="${esc(c.id)}">编辑客户</button></td>
    </tr>`;
  }).join('');
  body.innerHTML = `${summary}<div class="data-scroll-wrap" style="max-height:54vh"><table class="activity-customer-table"><thead><tr><th class="txt">客户名称</th><th class="txt">简称</th><th>签约时间</th><th class="txt">产品</th><th class="txt">渠道</th><th class="txt">关联方式</th><th>总营业额</th><th>操作</th></tr></thead><tbody>${tableRows}</tbody></table></div>`;
  $('activity-customers-modal')?.classList.add('show');
}
function customerRevenueTotal(customerId, periodFilter=true, opts={}){
  return state.data.revenues.filter(r => r.customer === customerId && (!periodFilter || revenuePeriodOK(r.month, opts))).reduce((s,r)=>s+(n(r.amount)||0),0);
}
function attributionMode(opts={}){
  const mode = opts.attributionMode ?? state.filters.attributionMode ?? 'primary';
  return ['primary','split','full'].includes(mode) ? mode : 'primary';
}
function attributionModeLabel(mode=attributionMode()){
  return ({primary:'主来源归因', split:'均分归因', full:'全额归因'})[mode] || '主来源归因';
}
function attributionWindowValue(opts={}){
  const value=String(opts.attributionWindow??state.filters.attributionWindow??'period');
  return ['30','60','90'].includes(value)?value:'period';
}
function attributionWindowDays(opts={}){
  const value=attributionWindowValue(opts);
  return value==='period'?null:Number(value);
}
function attributionWindowLabel(opts={}){
  const days=attributionWindowDays(opts);
  return days?`签约后${days}天收入`:'所选月份收入';
}
function customerSignYear(c){
  const y = n(c?.sign_year);
  if(y && y > 1900) return y;
  const d = String(c?.sign_date || '');
  return /^\d{4}/.test(d) ? Number(d.slice(0,4)) : null;
}
function customerSignMonth(c){
  const d = String(c?.sign_date || '');
  if(/^\d{4}-\d{2}/.test(d)) return d.slice(0,7);
  const y = customerSignYear(c);
  return y ? `${y}-01` : '';
}
function customerSignedPeriodOK(c, opts={}){
  const month = customerSignMonth(c);
  const selectedMonth = opts.month || 'all';
  if(selectedMonth !== 'all') return month === selectedMonth;
  if(!quarterOK(month, opts)) return false;
  const range = rangeFromOpts(opts);
  if(range.start || range.end) return monthRangeOK(month, range.start, range.end);
  if(Object.prototype.hasOwnProperty.call(opts, 'rangeStart') || Object.prototype.hasOwnProperty.call(opts, 'rangeEnd')) return true;
  const p = opts.period ?? state.filters.period;
  if(periodMatchesMonth(month, p)) return true;
  const y = customerSignYear(c);
  return /^\d{4}$/.test(String(p)) && y === Number(p);
}
function customerListPeriodOK(c, ui=state.listUi.customer || {}){
  const range = resolvedRangeState(ui, {allowFollow:true});
  return customerSignedPeriodOK(c, {
    period:'all', rangeStart:range.start, rangeEnd:range.end
  });
}
function revenueRowMatchesView(r, c, opts={}){
  const view = opts.revenueView ?? state.filters.revenueView ?? 'all';
  if(view === 'all') return true;
  const revenueYear = Number(String(r.month || '').slice(0,4));
  if(!revenueYear) return false;
  const signYear = customerSignYear(c);
  if(view === 'new') return signYear === revenueYear;
  if(view === 'existing') return !signYear || signYear < revenueYear;
  return true;
}
function dashboardCustomerRevenue(c, opts={}){
  const days=attributionWindowDays(opts);
  if(days){
    if(!customerSignedPeriodOK(c,opts)||!window.DashboardMetrics?.revenueAttribution)return 0;
    return window.DashboardMetrics.revenueAttribution({customers:[c],revenues:state.data.revenues||[],days,revenueFilter:(row,customer)=>revenueRowMatchesView(row,customer,opts)}).amount;
  }
  return state.data.revenues
    .filter(r => r.customer === c.id && revenuePeriodOK(r.month, opts) && revenueRowMatchesView(r, c, opts))
    .reduce((s,r)=>s+(n(r.amount)||0),0);
}
function customerHasCooperationRevenue(c, opts={}){
  if(attributionWindowDays(opts))return dashboardCustomerRevenue(c,Object.assign({},opts,{revenueView:'all'}))>0;
  const revenueOpts = Object.assign({}, opts, {revenueView:'all'});
  return state.data.revenues.some(r =>
    r.customer === c.id &&
    revenuePeriodOK(r.month, revenueOpts) &&
    (n(r.amount) || 0) > 0
  );
}
function customerHasAnyCooperationRevenue(c){
  return state.data.revenues.some(r => r.customer === c.id && (n(r.amount) || 0) > 0);
}
function cooperationMode(opts={}){
  return opts.partnerView ?? state.filters.partnerView ?? 'revenue';
}
function customerCountsAsCooperation(c, opts={}){
  if(cooperationMode(opts) === 'new'){
    return customerSignedPeriodOK(c, opts) && customerHasAnyCooperationRevenue(c);
  }
  return customerHasCooperationRevenue(c, opts);
}
function cooperationCustomerIds(opts={}){
  const m = maps();
  const tier3 = tier3Value(opts);
  const selectedAct = tier3 !== 'all' ? m.act[tier3] : null;
  const tier1 = opts.tier1 ?? state.filters.tier1 ?? 'all';
  const tier2 = opts.tier2 ?? state.filters.tier2 ?? 'all';
  const hasChannelFilter = tier1 !== 'all' || tier2 !== 'all' || tier3 !== 'all';
  const tier2Visible = tier2Id => tier2Id && channelOK(tier2Id, opts) && (!selectedAct || selectedAct.tier2_id === tier2Id);
  const ids = new Set();
  for(const c of state.data.customers){
    if(!customerCountsAsCooperation(c, opts)) continue;
    const units = customerAttributionUnits(c, opts, m).filter(u=>tier2Visible(u.tier2_id));
    if(units.length || !hasChannelFilter) ids.add(c.id);
  }
  return ids;
}
function signedCustomerIds(opts={}){
  const m = maps();
  const ids = new Set();
  for(const c of state.data.customers || []){
    if(!customerSignedPeriodOK(c, opts)) continue;
    if(!customerChannelFilterOK(c, opts, m)) continue;
    ids.add(c.id);
  }
  return ids;
}
function attributionWindowSummary(opts={}){
  const days=attributionWindowDays(opts);
  if(!days||!window.DashboardMetrics?.revenueAttribution)return null;
  const m=maps(),customers=(state.data.customers||[]).filter(c=>customerSignedPeriodOK(c,opts)&&customerChannelFilterOK(c,opts,m));
  return window.DashboardMetrics.revenueAttribution({customers,revenues:state.data.revenues||[],days,revenueFilter:(row,customer)=>revenueRowMatchesView(row,customer,opts)});
}
function customerActivityCodes(c, m=maps()){
  if(window.DashboardBusinessCore)return DashboardBusinessCore.activityCodes(c,m);
  const codes = Array.isArray(c.activity_codes) ? c.activity_codes.slice() : [];
  const t4Parent = c.tier4_id ? m.t4[c.tier4_id]?.tier3_code : null;
  if(t4Parent) codes.push(t4Parent);
  return [...new Set(codes.filter(code=>m.act[code]))];
}
function customerAttributionUnits(c, opts={}, m=maps()){
  if(window.DashboardBusinessCore)return DashboardBusinessCore.attribution(c,{mode:attributionMode(opts),selected:tier3Value(opts)},m);
  const mode = attributionMode(opts);
  const codes = customerActivityCodes(c, m);
  const selectedCode = tier3Value(opts);
  const selectedAct = selectedCode !== 'all' ? m.act[selectedCode] : null;
  const fallbackTier2 = c.tier2_id || null;
  if(selectedAct){
    if(!codes.includes(selectedAct.code)) return [];
    if(mode === 'primary' && codes[0] !== selectedAct.code) return [];
    const weight = mode === 'split' ? 1 / Math.max(1, codes.length) : 1;
    return [{tier2_id:selectedAct.tier2_id, code:selectedAct.code, weight}];
  }
  if(mode === 'primary'){
    const primaryCode = codes[0] || null;
    const tier2Id = primaryCode ? m.act[primaryCode]?.tier2_id : fallbackTier2;
    return tier2Id ? [{tier2_id:tier2Id, code:primaryCode, weight:1}] : [];
  }
  if(codes.length){
    const byTier2 = new Map();
    codes.forEach(code=>{
      const tier2Id = m.act[code]?.tier2_id;
      if(!tier2Id) return;
      if(!byTier2.has(tier2Id)) byTier2.set(tier2Id, {tier2_id:tier2Id, code, weight:0});
      byTier2.get(tier2Id).weight += mode === 'split' ? 1 / codes.length : 1;
    });
    return [...byTier2.values()];
  }
  return fallbackTier2 ? [{tier2_id:fallbackTier2, code:null, weight:1}] : [];
}
function customerSignedAttributionUnits(c, opts={}, m=maps()){
  const codes = customerActivityCodes(c, m);
  const selectedCode = tier3Value(opts);
  const selectedAct = selectedCode !== 'all' ? m.act[selectedCode] : null;
  const fallbackTier2 = c.tier2_id || null;
  if(selectedAct){
    return codes.includes(selectedAct.code)
      ? [{tier2_id:selectedAct.tier2_id, code:selectedAct.code, weight:1}]
      : [];
  }
  const primaryCode = codes[0] || null;
  const tier2Id = primaryCode ? m.act[primaryCode]?.tier2_id : fallbackTier2;
  return tier2Id ? [{tier2_id:tier2Id, code:primaryCode, weight:1}] : [];
}
function activityRevenue(code, opts={}){
  const m = maps();
  if(!m.act[code]) return 0;
  const scoped = Object.assign({}, opts, {tier3:code});
  return state.data.customers.reduce((sum,c)=>{
    const rev = dashboardCustomerRevenue(c, scoped);
    if(!rev) return sum;
    return sum + customerAttributionUnits(c, scoped, m).reduce((s,u)=>s + rev * (u.weight || 0), 0);
  }, 0);
}
function adDeliveryPeriodOK(row, opts={}){
  const month = String(row?.date || '').slice(0,7);
  if(!validMonthKey(month)) return false;
  const selectedMonth = opts.month || 'all';
  if(selectedMonth !== 'all') return month === selectedMonth;
  if(!quarterOK(month, opts)) return false;
  const range = rangeFromOpts(opts);
  if(range.start || range.end) return monthRangeOK(month, range.start, range.end);
  if(Object.prototype.hasOwnProperty.call(opts, 'rangeStart') || Object.prototype.hasOwnProperty.call(opts, 'rangeEnd')) return true;
  return periodMatchesMonth(month, opts.period ?? state.filters.period);
}
function adDeliveryUniqueRows(data=state.data){
  const rows = new Map();
  (data?.ad_delivery_daily || []).forEach(row=>{
    if(!row || !String(row.campaign_id || '').trim() || !String(row.date || '').trim()) return;
    const key = `${row.campaign_id}|${String(row.date).slice(0,10)}|${String(row.ad_group || '未分组').trim() || '未分组'}`;
    const previous = rows.get(key);
    const stamp = String(row.updated_at || row.created_at || '');
    const previousStamp = String(previous?.updated_at || previous?.created_at || '');
    // 日报的业务唯一键是项目+日期+广告组；重复导入时保留最后一次更新。
    if(!previous || stamp >= previousStamp) rows.set(key, row);
  });
  return [...rows.values()];
}
function adSpendValue(row){ return Math.max(0, n(row?.spend) || 0); }
function adCampaignActivity(campaign, data=state.data, m=maps(data)){
  const code = String(campaign?.activity_code || '').trim();
  return code ? (m.act[code] || (data.activities || []).find(row=>row.code===code) || null) : null;
}
function adCampaignScopeOK(campaign, opts={}, m=null, data=state.data){
  m = m || maps(data);
  const activity = adCampaignActivity(campaign, data, m);
  if(!activity || !activity.tier2_id || !channelOK(activity.tier2_id, opts, m)) return false;
  const selectedCode = tier3Value(opts);
  if(selectedCode === 'all') return true;
  const selected = m.act[selectedCode];
  if(!selected) return false;
  // 选父级时汇总父级及其子级；选具体子级时只取该子级，避免父级项目重复计费。
  return isActivityLeaf(selected)
    ? activity.code === selectedCode
    : activity.code === selectedCode || activity.tier3_parent_code === selectedCode;
}
function adSpendRowsForActivity(activityCode, opts={}, data=state.data){
  const m = maps(data), target = m.act[activityCode];
  if(!target) return [];
  return adDeliveryUniqueRows(data).filter(row=>{
    if(!adDeliveryPeriodOK(row, opts)) return false;
    const campaign = (data.ad_campaigns || []).find(item=>item.id === row.campaign_id);
    const source = adCampaignActivity(campaign, data, m);
    if(!source || source.tier2_id !== target.tier2_id) return false;
    // 父级行汇总其子级项目；子级行只取自身项目，防止同一日报在多个行重复。
    return source.code === target.code || (!isActivityLeaf(target) && source.tier3_parent_code === target.code);
  });
}
function adSpendForActivity(activityCode, opts={}, data=state.data){
  return adSpendRowsForActivity(activityCode, opts, data).reduce((sum,row)=>sum + adSpendValue(row), 0);
}
let _adCostCache = null;
function adCostCacheKey(opts={}){
  const range = rangeFromOpts(opts);
  return JSON.stringify({period:opts.period ?? state.filters.period,month:opts.month ?? 'all',quarter:opts.quarter ?? 'all',year:opts.year ?? 'all',start:range.start,end:range.end,tier1:opts.tier1 ?? state.filters.tier1,tier2:opts.tier2 ?? state.filters.tier2,tier3:opts.tier3 ?? state.filters.tier3});
}
function adCostSummary(opts={}, data=state.data){
  if(data === state.data){
    if(!_adCostCache) _adCostCache = new Map();
    const key = adCostCacheKey(opts);
    if(_adCostCache.has(key)) return _adCostCache.get(key);
  }
  const m = maps(data), byTier2 = new Map(), unassignedRows = [], uniqueRows = adDeliveryUniqueRows(data);
  uniqueRows.forEach(row=>{
    if(!adDeliveryPeriodOK(row, opts)) return;
    const campaign = (data.ad_campaigns || []).find(item=>item.id === row.campaign_id);
    const activity = adCampaignActivity(campaign, data, m);
    if(!campaign || !activity || !activity.tier2_id || !m.t2[activity.tier2_id]){
      if(adSpendValue(row)) unassignedRows.push({row,campaign,activity});
      return;
    }
    if(!adCampaignScopeOK(campaign, opts, m, data)) return;
    byTier2.set(activity.tier2_id, (byTier2.get(activity.tier2_id) || 0) + adSpendValue(row));
  });
  const result = {byTier2,total:[...byTier2.values()].reduce((sum,value)=>sum + value, 0),unassigned_spend:unassignedRows.reduce((sum,item)=>sum + adSpendValue(item.row), 0),unassigned_rows:unassignedRows,unique_rows:uniqueRows};
  if(data === state.data) _adCostCache.set(adCostCacheKey(opts), result);
  return result;
}
function clearAdCostCache(){ _adCostCache = null; }
let _aggCache = null;
function clearAggCache(){ _aggCache = null; clearAdCostCache(); clearMapsCache(); }
function aggregateByTier2(opts={}){
  if(!_aggCache) _aggCache = new Map();
  const cacheRange = rangeFromOpts(opts);
  const sig = JSON.stringify([
    opts.period ?? state.filters.period, cacheRange.start, cacheRange.end, opts.quarter ?? 'all', opts.month ?? 'all',
    opts.tier1 ?? state.filters.tier1, opts.tier2 ?? state.filters.tier2,
    opts.tier3 ?? state.filters.tier3, opts.revenueView ?? state.filters.revenueView,
    opts.partnerView ?? state.filters.partnerView, opts.attributionMode ?? state.filters.attributionMode,
    opts.attributionWindow ?? state.filters.attributionWindow, state.filters.cplCosts
  ]);
  if(_aggCache.has(sig)) return _aggCache.get(sig);
  const result = computeAggregateByTier2(opts);
  _aggCache.set(sig, result);
  return result;
}
function computeAggregateByTier2(opts={}){
  const m = maps();
  const tier3 = tier3Value(opts);
  const selectedAct = tier3 !== 'all' ? m.act[tier3] : null;
  const tier2Visible = tier2Id => channelOK(tier2Id, opts) && (!selectedAct || selectedAct.tier2_id === tier2Id);
  const makeGroup = (tier1Id, tier2Id) => ({tier1_id:tier1Id, tier2_id:tier2Id, leads:0, valid_customers:0, opportunities:0, signed:0, partners:0,
    customer_signed:0, cost_exhibition:0, cost_travel:0, cost_labor:0, cost_ad_spend:0, revenue:0, _partnerIds:new Set()});
  const groups = new Map();
  for(const t2 of state.data.channels.tier2.filter(x=>x.active !== false)){
    if(!tier2Visible(t2.id)) continue;
    groups.set(t2.id, makeGroup(t2.tier1_id, t2.id));
  }
  const ensureGroup = tier2Id => {
    if(!groups.has(tier2Id)){
      groups.set(tier2Id, makeGroup(tier1OfTier2(tier2Id), tier2Id));
    }
    return groups.get(tier2Id);
  };
  for(const a of state.data.activities){
    const activityInPeriod = activityPeriodOK(a, opts);
    const poolLeads = leadCountForActivity(a.code, opts);
    if((!activityInPeriod && !poolLeads) || !tier2Visible(a.tier2_id) || !activityTier3OK(a, opts)) continue;
    const g = ensureGroup(a.tier2_id);
    g.leads += activityLeadBreakdown(a, opts).total;
    g.valid_customers += activityValidCustomerBreakdown(a, opts).total;
    g.opportunities += activityOpportunityBreakdown(a, opts).total;
    if(activityInPeriod){
      g.cost_exhibition += a.cost_exhibition || 0;
      g.cost_travel += a.cost_travel || 0;
      g.cost_labor += a.cost_labor || 0;
    }
  }
  const adCosts = adCostSummary(opts);
  adCosts.byTier2.forEach((spend, tier2Id)=>{
    if(!tier2Visible(tier2Id)) return;
    ensureGroup(tier2Id).cost_ad_spend += spend;
  });
  for(const c of state.data.customers){
    if(customerSignedPeriodOK(c, opts)){
      const signedUnits = customerSignedAttributionUnits(c, opts, m).filter(u=>u.tier2_id && tier2Visible(u.tier2_id));
      for(const u of signedUnits){
        ensureGroup(u.tier2_id).customer_signed += u.weight || 1;
      }
    }
    const rev = dashboardCustomerRevenue(c, opts);
    const countsAsCooperation = customerCountsAsCooperation(c, opts);
    if(!rev && !countsAsCooperation) continue;
    const units = customerAttributionUnits(c, opts, m).filter(u=>u.tier2_id && tier2Visible(u.tier2_id));
    for(const u of units){
      const g = ensureGroup(u.tier2_id);
      if(rev) g.revenue += rev * (u.weight || 0);
      if(countsAsCooperation) g._partnerIds.add(c.id);
    }
  }
  return [...groups.values()].map(g=>{
    g.signed = g.customer_signed || 0;
    g.partners = g._partnerIds ? g._partnerIds.size : 0;
    g.cost_total = g.cost_exhibition + g.cost_travel + g.cost_labor + g.cost_ad_spend;
    g.cpl_cost = cplCost(g);
    g.roi = roiCalc(g.revenue, g.cost_total);
    g.cpl = rate(g.cpl_cost, g.leads);
    g.valid_rate = rate(g.valid_customers, g.leads);
    return g;
  }).sort((a,b)=>{
    const a1 = m.t1[a.tier1_id]?.order || 999, b1 = m.t1[b.tier1_id]?.order || 999;
    if(a1 !== b1) return a1 - b1;
    return (m.t2[a.tier2_id]?.order || 999) - (m.t2[b.tier2_id]?.order || 999);
  });
}
function totalAgg(rows){
  const t = {leads:0,valid_customers:0,opportunities:0,signed:0,partners:0,cost_exhibition:0,cost_travel:0,cost_labor:0,cost_ad_spend:0,cost_total:0,revenue:0};
  const partnerIds = new Set();
  let partnerFallback = 0;
  for(const r of rows){
    t.leads += r.leads||0; t.valid_customers += r.valid_customers||0; t.opportunities += r.opportunities||0; t.signed += r.signed||0;
    if(r._partnerIds) r._partnerIds.forEach(id=>partnerIds.add(id));
    else partnerFallback += r.partners || 0;
    t.cost_exhibition += r.cost_exhibition||0; t.cost_travel += r.cost_travel||0; t.cost_labor += r.cost_labor||0; t.cost_ad_spend += r.cost_ad_spend||0; t.revenue += r.revenue||0;
  }
  t.partners = partnerIds.size + partnerFallback;
  t.cost_total = t.cost_exhibition + t.cost_travel + t.cost_labor + t.cost_ad_spend;
  t.cpl_cost = cplCost(t);
  t.roi = roiCalc(t.revenue, t.cost_total); t.cpl = rate(t.cpl_cost, t.leads); t.valid_rate = rate(t.valid_customers, t.leads);
  return t;
}

// ============ 媒体曝光 ============
function expChMap(){
  const m = {}; for(const c of (state.data.exposure_channels || [])) m[c.id] = c; return m;
}
const EXPOSURE_REGIONS = ['国内','国外','外部曝光'];
function exposureRegionClass(region){ return region === '国内' ? 'domestic' : region === '国外' ? 'overseas' : region === '外部曝光' ? 'external' : 'unclassified'; }
function exposureRegionOrder(region){ const i = EXPOSURE_REGIONS.indexOf(region); return i < 0 ? EXPOSURE_REGIONS.length : i; }
function exposureRegionColor(region){ return region === '国内' ? 'var(--c-chart-domestic)' : region === '国外' ? 'var(--c-chart-overseas)' : region === '外部曝光' ? 'var(--c-chart-external)' : '#d28b16'; }
function isoWeekKey(dateStr){
  if(!dateStr) return '';
  const d = new Date(String(dateStr) + 'T00:00:00');
  if(isNaN(d)) return '';
  const tmp = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((tmp - yearStart) / 86400000) + 1) / 7);
  return tmp.getUTCFullYear() + '-W' + String(weekNo).padStart(2, '0');
}
function expWeekOptions(scopeRows){
  // returns [{key, label, month}] sorted by key; label uses business week names like 6月第四周.
  const map = new Map();
  for(const e of scopeRows){
    if(!e.week) continue;
    if(!map.has(e.week)) map.set(e.week, {key:e.week, dates:new Set(), labels:new Set(), month:e.month});
    const g = map.get(e.week);
    if(e.date) g.dates.add(e.date);
    if(e.week_label) g.labels.add(e.week_label);
    if(e.month && (!g.month || e.month < g.month)) g.month = e.month;
  }
  return [...map.values()].map(g=>{
    const ds = [...g.dates].sort();
    const label = [...g.labels][0] || (ds.length ? expWeekLabel(ds[ds.length-1]) : g.key);
    return {key:g.key, label, month:g.month};
  }).sort((a,b)=>a.key.localeCompare(b.key));
}
function expWeekOrdinal(dateStr, excludeId){
  // 按当月采集次序推算第几周(1-5): 同月内不同采集日的排序位次
  if(!dateStr) return null;
  const m = String(dateStr).slice(0,7);
  const dates = new Set();
  for(const e of (state.data.exposures||[])){
    if(excludeId && e.id === excludeId) continue;
    if(String(e.date||'').slice(0,7) === m && e.date) dates.add(e.date);
  }
  dates.add(dateStr);
  const sorted = [...dates].sort();
  const idx = sorted.indexOf(dateStr);
  return Math.min(5, idx + 1);
}
function expWeekLabel(dateStr, weekNum){
  if(!dateStr) return '';
  const mo = Number(String(dateStr).slice(5,7));
  const cn = ['','一','二','三','四','五'];
  const n = weekNum || expWeekOrdinal(dateStr);
  if(!mo || !n) return '';
  return `${mo}月第${cn[n] || n}周`;
}
function computeExpWow(dateStr, channelId, curReads, excludeId){
  // 同渠道上一次采集的阅读·曝光对比
  if(!dateStr || !channelId) return null;
  let prev = null;
  for(const e of (state.data.exposures||[])){
    if(excludeId && e.id === excludeId) continue;
    if(e.channel_id !== channelId) continue;
    if(!e.date || e.date >= dateStr) continue;
    if(!prev || e.date > prev.date) prev = e;
  }
  if(!prev) return null;
  const base = Number(prev.reads || 0);
  if(!base) return null;
  return Math.round(((Number(curReads||0) - base) / base) * 1000) / 10;
}
function updateExpWowField(){
  const el = $('ex-wow'); if(!el) return;
  const date = $('ex-date').value;
  const ch = $('ex-channel').value;
  const reads = n($('ex-reads').value);
  const wow = reads == null ? null : computeExpWow(date, ch, reads, state.editingExposure);
  el.value = wow == null ? '' : wow;
  el.placeholder = wow == null ? '无上周数据' : '自动计算';
}
function selectedExposureChannelIds(){
  const ids = Array.isArray(state.filters.expChannels) ? state.filters.expChannels : [];
  return [...new Set(ids.map(String).filter(id=>id && id !== 'all'))];
}
function exposureChannelFilterOK(row){
  const ids = selectedExposureChannelIds();
  return !ids.length || ids.includes(String(row?.channel_id || ''));
}
function setExposureChannelIds(ids){
  const next = [...new Set((Array.isArray(ids) ? ids : []).map(String).filter(id=>id && id !== 'all'))];
  state.filters.expChannels = next;
  state.filters.expChannel = next.length === 1 ? next[0] : 'all';
}
function exposureChannelFilterLabel(){
  const ids = selectedExposureChannelIds();
  if(!ids.length) return '全部渠道';
  if(ids.length >= 3) return `已选 ${ids.length} 个渠道`;
  const map = expChMap();
  return ids.map(id=>(map[id] || {}).name || id).join('、');
}
function exposureChannelScopeLabel(){
  const region = state.filters.expRegion === 'all' ? '' : state.filters.expRegion;
  const channels = exposureChannelFilterLabel();
  return region ? `${region} · ${channels}` : channels;
}
function exposurePeriodOK(e){
  const f = state.filters;
  if(f.expRegion !== 'all' && e.region !== f.expRegion) return false;
  if(!exposureChannelFilterOK(e)) return false;
  const range = exposureDashboardRange();
  if(!monthRangeOK(e.month, range.start, range.end)) return false;
  if(f.expWeek !== 'all' && e.week !== f.expWeek) return false;
  return true;
}
function filteredExposures(){
  return state.data.exposures.filter(exposurePeriodOK);
}
function exposureKpis(rows){
  const t = {reads:0, posts:0, interactions:0, follower_gain:0};
  for(const e of rows){
    t.reads += e.reads || 0;
    t.posts += e.posts || 0;
    t.interactions += e.interactions || 0;
    t.follower_gain += e.follower_gain || 0;
  }
  return t;
}
function exposureBaseCompareRows(){
  const f = state.filters;
  return (state.data.exposures || []).filter(e=>{
    if(f.expRegion !== 'all' && e.region !== f.expRegion) return false;
    if(!exposureChannelFilterOK(e)) return false;
    return true;
  });
}
function exposureDashboardRange(){
  return resolvedRangeState(state.filters, {allowFollow:true,modeKey:'expRangeMode',startKey:'expRangeStart',endKey:'expRangeEnd'});
}
function exposureListRange(){
  return resolvedRangeState(state.listUi.exposure, {allowFollow:true});
}
function exposureCompareContext(){
  const f = state.filters;
  const base = exposureBaseCompareRows();
  const weekLabel = wk => {
    const hit = base.find(e=>e.week === wk && e.week_label);
    return hit ? hit.week_label : wk;
  };
  if(f.expWeek && f.expWeek !== 'all'){
    const weeks = [...new Set(base.filter(e=>e.week).map(e=>e.week))].sort();
    const idx = weeks.indexOf(f.expWeek);
    const prevWeek = idx > 0 ? weeks[idx - 1] : '';
    if(!prevWeek) return {mode:'week', label:'上周', prevLabel:'无上周数据', rows:[]};
    return {
      mode:'week',
      label:'上周',
      prevLabel:weekLabel(prevWeek),
      rows:base.filter(e=>e.week === prevWeek)
    };
  }
  const currentRange = exposureDashboardRange();
  const prevRange = previousMonthRange(currentRange);
  if(prevRange) return {
    mode:currentRange.start === currentRange.end ? 'month' : 'range',
    label:currentRange.start === currentRange.end ? '上月' : '上一期',
    prevLabel:rangeLabel(prevRange),
    rows:base.filter(e=>monthRangeOK(e.month, prevRange.start, prevRange.end))
  };
  return null;
}
function exposureKpiDelta(cur, prev, label){
  cur = Number(cur || 0); prev = Number(prev || 0);
  const diff = cur - prev;
  if(!diff && !prev) return `<span class="kpi-delta flat" title="对比${esc(label)}: 当前与上期均无数据"><span class="arw">━</span>无上期</span>`;
  const cls = diff > 0 ? 'up' : (diff < 0 ? 'down' : 'flat');
  const arw = diff > 0 ? '\u25B2' : (diff < 0 ? '\u25BC' : '━');
  const pct = prev ? `${diff >= 0 ? '+' : ''}${(diff / Math.abs(prev) * 100).toFixed(1)}%` : '无基数';
  const diffText = `${diff >= 0 ? '+' : ''}${fmtNum(diff, 0)}`;
  const title = `对比${label}: 当前 ${fmtNum(cur, 0)} / 上期 ${fmtNum(prev, 0)} / 差值 ${diffText}`;
  return `<span class="kpi-delta ${cls}" title="${esc(title)}"><span class="arw">${arw}</span>${esc(pct)} · ${esc(diffText)}</span>`;
}
function exposureLatestMonth(rows){
  const months = [...new Set((rows || []).map(e=>e.month).filter(Boolean))].sort();
  return months.length ? months[months.length - 1] : '';
}
function exposureChangePct(cur, prev){
  cur = Number(cur || 0); prev = Number(prev || 0);
  if(!prev) return null;
  return (cur - prev) / prev;
}
function fmtPct(v){
  return v == null || !isFinite(v) ? '-' : (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%';
}
function expPctSpan(v){
  if(v == null) return '<span class="dim">—</span>';
  const cls = v > 0 ? 'pct-up' : (v < 0 ? 'pct-down' : 'pct-flat');
  return `<span class="exp-pct ${cls}">${fmtPct(v)}</span>`;
}
function exposureScopeRows({useWeek=true, useMonth=true}={}){
  const f = state.filters;
  const range = exposureDashboardRange();
  return (state.data.exposures || []).filter(e=>{
    if(f.expRegion !== 'all' && e.region !== f.expRegion) return false;
    if(!exposureChannelFilterOK(e)) return false;
    if(useMonth && !monthRangeOK(e.month, range.start, range.end)) return false;
    if(useWeek && f.expWeek !== 'all' && e.week !== f.expWeek) return false;
    return true;
  });
}
function renderExposureKpis(){
  const el = $('exp-kpis'); if(!el) return;
  if(!el.classList.contains('kpis-4')) el.classList.add('kpis-4');
  const rows = filteredExposures();
  const t = exposureKpis(rows);
  const cmp = exposureCompareContext();
  const pt = cmp ? exposureKpis(cmp.rows) : null;
  const fw = state.filters.expWeek;
  const scope = fw !== 'all' ? fw : rangeLabel(exposureDashboardRange());
  $('exp-scope').textContent = `${exposureChannelScopeLabel()} · ${scope}`;
  const fmt = v => v == null ? '-' : Number(v).toLocaleString('zh-CN', {maximumFractionDigits:0});
  const compareLabel = cmp ? (cmp.prevLabel || cmp.label) : '';
  const cards = [
    {key:'reads', label:'总曝光', val:fmt(t.reads), desc:'阅读·曝光·覆盖', tip:`共 ${rows.length} 条记录`},
    {key:'posts', label:'总发布数', val:fmt(t.posts), desc:'本期累计', tip:'渠道发布数量'},
    {key:'interactions', label:'总互动量', val:fmt(t.interactions), desc:'点赞·评论·互动', tip:'含互动总数'},
    {key:'follower_gain', label:'总粉丝增长', val:fmt(t.follower_gain), desc:'粉丝净增长', tip:'粉丝增长合计'}
  ];
  el.innerHTML = cards.map(c => `<div class="kpi exp-kpi"><div class="lbl">${esc(c.label)}</div><div class="val">${esc(c.val)}</div><div class="sub">${esc(c.desc)}</div>${pt ? exposureKpiDelta(t[c.key], pt[c.key], compareLabel) : ''}</div>`).join('');
  const foot = $('exp-kpi-foot');
  if(foot){
    foot.textContent = cmp
      ? `已对比 ${compareLabel}：增减与差值会显示在每张卡片上。`
      : '选择时间范围或周时，自动对比等长的上一期；累计时不做对比。';
  }
}
function aggregateExposureByChannel(rows){
  const map = new Map();
  for(const e of rows){
    if(!map.has(e.channel_id)){
      map.set(e.channel_id, {channel_id:e.channel_id, region:e.region, type:e.type, posts:0, reads:0, images:0, interactions:0, follower_gain:0, visitors:0, weeks:0});
    }
    const g = map.get(e.channel_id);
    g.posts += e.posts || 0;
    g.reads += e.reads || 0;
    g.images += e.images || 0;
    g.interactions += e.interactions || 0;
    g.follower_gain += e.follower_gain || 0;
    g.visitors += e.visitors || 0;
    if((e.reads || 0) > 0 || (e.posts || 0) > 0) g.weeks++;
  }
  return [...map.values()];
}
function renderExposureValueTable(){
  const el = $('exp-value-table'); if(!el) return;
  const rows = aggregateExposureByChannel(filteredExposures());
  const chMap = expChMap();
  const allExps = state.data.exposures;
  const f = state.filters;
  // 环比口径: 选周对比上周; 月份范围对比等长上一期。
  let cmpMode = null, cmpLabel = '', prevPeriodLabel = '';
  const prevMap = new Map();
  const cmp = exposureCompareContext();
  if(cmp){
    cmpMode = cmp.mode;
    cmpLabel = cmp.mode === 'week' ? '对比上周%' : (cmp.mode === 'month' ? '对比上月%' : '对比上一期%');
    prevPeriodLabel = cmp.prevLabel || '';
    for(const e of cmp.rows || []) prevMap.set(e.channel_id, (prevMap.get(e.channel_id) || 0) + (e.reads || 0));
  }
  const totalReads = rows.reduce((s,r)=>s+r.reads,0) || 1;
  rows.sort((a,b)=>{
    const oa = chMap[a.channel_id]?.order ?? 999;
    const ob = chMap[b.channel_id]?.order ?? 999;
    return oa - ob;
  });
  const pct = v => v == null ? '-' : (v*100).toFixed(1) + '%';
  const max = (k) => Math.max(1, ...rows.map(r => r[k] || 0));
  const mp = max('posts'), mr = max('reads'), mi = max('interactions'), mf = max('follower_gain');
  const cmpHeader = cmpMode ? cmpLabel : "环比%";
  const head = `<thead><tr><th class="txt">渠道</th><th>区域</th><th>类型</th><th>发布数</th><th>阅读·曝光</th><th>互动量</th><th>粉丝增长</th><th title="${esc(cmpMode ? (`对比 ${prevPeriodLabel}`) : "选择时间范围或周后显示环比")}">${esc(cmpHeader)}</th><th>占总曝光比</th></tr></thead>`;
  const sumRow = rows.reduce((s,r)=>{ ['posts','reads','images','interactions','follower_gain','visitors'].forEach(k=>s[k]+=r[k]||0); return s; }, {posts:0,reads:0,images:0,interactions:0,follower_gain:0,visitors:0});
  const body = rows.map(r=>{
    const ch = chMap[r.channel_id] || {name:r.channel_id, region:r.region, type:r.type};
    const regionCls = exposureRegionClass(r.region);
    const wow = !cmpMode ? null : (()=>{
      const p = prevMap.get(r.channel_id) || 0;
      if(!p) return null;
      return (r.reads - p) / p;
    })();
    const barCell = (val, m, suffix='') => {
      if(!val) return '0';
      const w = Math.min(100, Math.round(val/m*100));
      return `<div class="barcell" style="min-width:80px"><div class="bar" style="width:${w}%"></div><span class="bartxt">${Number(val).toLocaleString('zh-CN', {maximumFractionDigits:0})}${esc(suffix)}</span></div>`;
    };
    return `<tr>
      <td class="txt"><span class="exp-ch-name">${esc(ch.name)}</span></td>
      <td><span class="region-pill ${regionCls}">${esc(r.region)}</span></td>
      <td><span class="type-pill">${esc(r.type)}</span></td>
      <td>${barCell(r.posts, mp)}</td>
      <td>${barCell(r.reads, mr)}</td>
      <td>${barCell(r.interactions, mi)}</td>
      <td>${barCell(r.follower_gain, mf)}</td>
      <td>${wow == null ? '<span class="dim">-</span>' : expPctSpan(wow)}</td>
      <td>${pct(r.reads/totalReads)}</td>
    </tr>`;
  }).join('');
  const prevTotalReads = cmpMode ? [...prevMap.values()].reduce((a,b)=>a+b,0) : 0;
  const totalWow = (cmpMode && prevTotalReads) ? (sumRow.reads - prevTotalReads) / prevTotalReads : null;
  const sum = `<tr class="sum">
    <td class="txt">合计</td><td></td><td></td>
    <td><b>${sumRow.posts.toLocaleString('zh-CN', {maximumFractionDigits:0})}</b></td>
    <td><b>${sumRow.reads.toLocaleString('zh-CN', {maximumFractionDigits:0})}</b></td>
    <td><b>${sumRow.interactions.toLocaleString('zh-CN', {maximumFractionDigits:0})}</b></td>
    <td><b>${sumRow.follower_gain.toLocaleString('zh-CN', {maximumFractionDigits:0})}</b></td>
    <td>${totalWow == null ? '<span class="dim">-</span>' : expPctSpan(totalWow)}</td><td>100.0%</td>
  </tr>`;
  el.innerHTML = head + `<tbody>${body}${sum}</tbody>`;
  $('expv-count').textContent = `${rows.length} 个渠道 · ${filteredExposures().length} 条记录`;
  finishTable('exp-value-table', (state.filters.expFreeze || 1));
}
function exposureRowDate(row){
  const date = String(row?.date || '');
  if(/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const month = String(row?.month || '');
  return /^\d{4}-\d{2}$/.test(month) ? `${month}-01` : '';
}
function moveDateKey(dateKey, offset){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ''))) return '';
  const [y,m,d] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(y,m-1,d));
  date.setUTCDate(date.getUTCDate() + Number(offset || 0));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}-${String(date.getUTCDate()).padStart(2,'0')}`;
}
function normalizeDateRange(start, end){
  start = /^\d{4}-\d{2}-\d{2}$/.test(String(start || '')) ? String(start) : '';
  end = /^\d{4}-\d{2}-\d{2}$/.test(String(end || '')) ? String(end) : '';
  if(start && end && start > end) [start,end] = [end,start];
  return {start,end};
}
function monthRangeToDateRange(range){
  const r = normalizeMonthRange(range?.start, range?.end);
  if(!r.start && !r.end) return {start:'',end:''};
  const start = r.start ? `${r.start}-01` : '';
  let end = '';
  if(r.end){
    const [y,m] = r.end.split('-').map(Number);
    const last = new Date(Date.UTC(y,m,0)).getUTCDate();
    end = `${r.end}-${String(last).padStart(2,'0')}`;
  }
  return normalizeDateRange(start,end);
}
function exposureRegionDateAnchor(){
  const dates = (state.data.exposures || []).map(exposureRowDate).filter(Boolean).sort();
  if(dates.length) return dates[dates.length-1];
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
}
function exposureRegionDateRange(){
  const ui = state.exposureRegionUi || {dateMode:'year',dateStart:'',dateEnd:''};
  const anchor = exposureRegionDateAnchor();
  if(ui.dateMode === 'custom') return normalizeDateRange(ui.dateStart, ui.dateEnd);
  const year=String(new Date().getFullYear()-(ui.dateMode==='previous_year'?1:0));
  if(ui.dateMode === 'year'||ui.dateMode === 'previous_year') return {start:`${year}-01-01`,end:`${year}-12-31`};
  return monthRangeToDateRange(exposureDashboardRange());
}
function previousDateRange(range){
  const r = normalizeDateRange(range?.start, range?.end);
  if(!r.start || !r.end) return null;
  const startMonth = r.start.slice(0,7), endMonth = r.end.slice(0,7);
  const fullMonthEnd = monthRangeToDateRange({start:endMonth,end:endMonth}).end;
  if(r.start.endsWith('-01') && r.end === fullMonthEnd){
    const prevMonths = previousMonthRange({start:startMonth,end:endMonth});
    if(prevMonths) return monthRangeToDateRange(prevMonths);
  }
  const startDate = new Date(`${r.start}T00:00:00Z`);
  const endDate = new Date(`${r.end}T00:00:00Z`);
  const days = Math.round((endDate - startDate) / 86400000) + 1;
  if(days < 1) return null;
  const end = moveDateKey(r.start,-1);
  return {start:moveDateKey(end,-(days-1)),end};
}
function exposureDateRangeLabel(range){
  const r = normalizeDateRange(range?.start, range?.end);
  if(!r.start && !r.end) return '累计';
  if(r.start === r.end) return r.start;
  if(r.start && r.end) return `${r.start} 至 ${r.end}`;
  if(r.start) return `${r.start} 起`;
  return `截至 ${r.end}`;
}
function exposureDateRangeOK(row, range){
  const date = exposureRowDate(row);
  if(!date) return false;
  if(range?.start && date < range.start) return false;
  if(range?.end && date > range.end) return false;
  return true;
}
function syncExposureRegionDateControls(){
  const ui = state.exposureRegionUi;
  const mode = $('expr-date-mode'), start = $('expr-date-start'), end = $('expr-date-end'), note = $('expr-range-note');
  if(!ui || !mode || !start || !end) return;
  mode.value = ui.dateMode;
  const range = exposureRegionDateRange();
  start.value = range.start;
  end.value = range.end;
  const editable = ui.dateMode === 'custom';
  start.disabled = !editable;
  end.disabled = !editable;
  const prev = previousDateRange(range);
  if(note) note.textContent = prev ? `当前 ${exposureDateRangeLabel(range)} · 对比 ${exposureDateRangeLabel(prev)}` : `${exposureDateRangeLabel(range)} · 累计口径不计算上一期`;
}
function aggregateExposureByRegion(rows){
  const groups = new Map();
  for(const e of rows){
    const region = e.region || '未分类';
    if(!groups.has(region)) groups.set(region,{region,posts:0,reads:0,interactions:0,follower_gain:0,channels:new Set(),records:0});
    const g = groups.get(region);
    g.posts += Number(e.posts || 0);
    g.reads += Number(e.reads || 0);
    g.interactions += Number(e.interactions || 0);
    g.follower_gain += Number(e.follower_gain || 0);
    if(e.channel_id) g.channels.add(e.channel_id);
    g.records += 1;
  }
  return groups;
}
function exposureRegionDeltaSpan(cur, prev, compareLabel){
  if(!compareLabel) return '<span class="dim">—</span>';
  cur = Number(cur || 0); prev = Number(prev || 0);
  const title = `当前 ${fmtNum(cur,0)} / 上期 ${fmtNum(prev,0)}`;
  if(!prev){
    if(!cur) return `<span class="exp-pct pct-flat" title="${esc(title)}">━ 0.0%</span>`;
    const cls = cur > 0 ? 'pct-up' : 'pct-down';
    const label = cur > 0 ? '▲ 新增' : '▼ 下降';
    return `<span class="exp-pct ${cls}" title="${esc(title)}；上期为0，无百分比基数">${label}</span>`;
  }
  const delta = (cur - prev) / Math.abs(prev);
  const cls = delta > 0 ? 'pct-up' : (delta < 0 ? 'pct-down' : 'pct-flat');
  const arrow = delta > 0 ? '▲' : (delta < 0 ? '▼' : '━');
  return `<span class="exp-pct ${cls}" title="${esc(title)}；对比${esc(compareLabel)}">${arrow} ${esc(fmtPct(delta))}</span>`;
}
function renderExposureRegionTable(){
  const el = $('exp-region-table'); if(!el) return;
  syncExposureRegionDateControls();
  const range = exposureRegionDateRange();
  const prevRange = previousDateRange(range);
  const base = (state.data.exposures || []).filter(e=>{
    if(state.filters.expRegion !== 'all' && e.region !== state.filters.expRegion) return false;
    if(!exposureChannelFilterOK(e)) return false;
    return true;
  });
  const rows = range.start || range.end ? base.filter(e=>exposureDateRangeOK(e,range)) : base;
  const prevRows = prevRange ? base.filter(e=>exposureDateRangeOK(e,prevRange)) : [];
  const groups = aggregateExposureByRegion(rows);
  const prevGroups = aggregateExposureByRegion(prevRows);
  const regions = [...new Set([...groups.keys(),...prevGroups.keys()])].sort((a,b)=>exposureRegionOrder(a)-exposureRegionOrder(b));
  const list = regions.map(region=>groups.get(region) || {region,posts:0,reads:0,interactions:0,follower_gain:0,channels:new Set(),records:0});
  const totalReads = list.reduce((s,r)=>s+r.reads,0) || 1;
  const max = (k) => Math.max(1, ...list.map(r => r[k] || 0));
  const mp = max('posts'), mr = max('reads'), mi = max('interactions'), mf = max('follower_gain');
  const bar = (v, m) => {
    if(!v) return '0';
    const w = Math.min(100, Math.round(v/m*100));
    return `<div class="barcell" style="min-width:80px"><div class="bar" style="width:${w}%"></div><span class="bartxt">${Number(v).toLocaleString('zh-CN', {maximumFractionDigits:0})}</span></div>`;
  };
  const compareLabel = prevRange ? exposureDateRangeLabel(prevRange) : '';
  const totals = list.reduce((acc,g)=>{acc.channels+=g.channels.size;acc.posts+=g.posts;acc.reads+=g.reads;acc.interactions+=g.interactions;acc.follower_gain+=g.follower_gain;return acc;},{channels:0,posts:0,reads:0,interactions:0,follower_gain:0});
  const prevTotals = [...prevGroups.values()].reduce((acc,g)=>{acc.posts+=g.posts;acc.reads+=g.reads;acc.interactions+=g.interactions;acc.follower_gain+=g.follower_gain;return acc;},{posts:0,reads:0,interactions:0,follower_gain:0});
  const head = `<thead><tr><th class="txt">区域</th><th>渠道数</th><th>发布数</th><th class="exp-region-delta-head">较上期</th><th>阅读·曝光</th><th class="exp-region-delta-head">较上期</th><th>互动量</th><th class="exp-region-delta-head">较上期</th><th>粉丝增长</th><th class="exp-region-delta-head">较上期</th><th>占总曝光比</th></tr></thead>`;
  const body = list.length ? list.map(g=>{
      const cls = exposureRegionClass(g.region);
      const pg = prevGroups.get(g.region) || {posts:0,reads:0,interactions:0,follower_gain:0};
      return `<tr data-exp-region-row="${esc(g.region)}"><td class="txt"><span class="region-pill ${cls}">${esc(g.region)}</span></td><td>${g.channels.size}</td><td>${bar(g.posts, mp)}</td><td class="exp-region-delta-cell">${exposureRegionDeltaSpan(g.posts,pg.posts,compareLabel)}</td><td>${bar(g.reads, mr)}</td><td class="exp-region-delta-cell">${exposureRegionDeltaSpan(g.reads,pg.reads,compareLabel)}</td><td>${bar(g.interactions, mi)}</td><td class="exp-region-delta-cell">${exposureRegionDeltaSpan(g.interactions,pg.interactions,compareLabel)}</td><td>${bar(g.follower_gain, mf)}</td><td class="exp-region-delta-cell">${exposureRegionDeltaSpan(g.follower_gain,pg.follower_gain,compareLabel)}</td><td>${(g.reads/totalReads*100).toFixed(1)}%</td></tr>`;
    }).join('') : '<tr><td colspan="11" class="exp-list-empty">当前日期范围暂无区域数据</td></tr>';
  const foot = list.length ? `<tfoot class="table-summary-foot" data-built-in-summary="true"><tr class="table-summary-row"><td class="txt"><span class="summary-label"><b>统计</b><span>${list.length} 个区域</span></span></td><td>${totals.channels}</td><td><b>${fmtNum(totals.posts,0)}</b></td><td class="exp-region-delta-cell">${exposureRegionDeltaSpan(totals.posts,prevTotals.posts,compareLabel)}</td><td><b>${fmtNum(totals.reads,0)}</b></td><td class="exp-region-delta-cell">${exposureRegionDeltaSpan(totals.reads,prevTotals.reads,compareLabel)}</td><td><b>${fmtNum(totals.interactions,0)}</b></td><td class="exp-region-delta-cell">${exposureRegionDeltaSpan(totals.interactions,prevTotals.interactions,compareLabel)}</td><td><b>${fmtNum(totals.follower_gain,0)}</b></td><td class="exp-region-delta-cell">${exposureRegionDeltaSpan(totals.follower_gain,prevTotals.follower_gain,compareLabel)}</td><td>100.0%</td></tr></tfoot>` : '';
  el.innerHTML = head + `<tbody>${body}</tbody>` + foot;
  $('expr-count').textContent = `${list.length} 个区域 · ${exposureDateRangeLabel(range)}`;
  finishTable('exp-region-table', 1);
}
function renderExposureTrend(){
  const wrap = $('exp-trend'); if(!wrap) return;
  const f = state.filters;
  const selectedRange = exposureDashboardRange();
  const pivotMode = state.listUi.exposure.pivotMode === 'month' ? 'month' : 'week';
  // 走势跟随上方筛选: 区域/渠道始终生效; 时间粒度跟随周/月上下文,
  // 选中具体周/月时下钻到周维度(展示所在月的各周), 否则按 周/月段控聚合。
  const base = state.data.exposures.filter(e=>{
    if(f.expRegion !== 'all' && e.region !== f.expRegion) return false;
    if(!exposureChannelFilterOK(e)) return false;
    if(!monthRangeOK(e.month, selectedRange.start, selectedRange.end)) return false;
    return true;
  });
  let weekly, rangeRows, scopeMonth = '';
  if(f.expWeek !== 'all'){
    scopeMonth = (base.find(e=>e.week === f.expWeek) || {}).month || '';
    weekly = true;
    rangeRows = base.filter(e=>e.week && (scopeMonth ? e.month === scopeMonth : true));
  } else if(selectedRange.start && selectedRange.start === selectedRange.end){
    weekly = true; scopeMonth = selectedRange.start;
    rangeRows = base.filter(e=>e.week && e.month === scopeMonth);
  } else if(pivotMode === 'week'){
    weekly = true;
    rangeRows = base.filter(e=>e.week);
  } else {
    weekly = false;
    rangeRows = base.filter(e=>e.month);
  }
  const byKey = new Map();
  for(const e of rangeRows){
    const key = weekly ? e.week : e.month;
    if(!key) continue;
    if(!byKey.has(key)) byKey.set(key, {key, label: weekly ? (e.week_label || '') : key, domestic:0, overseas:0, external:0});
    const row = byKey.get(key);
    if(weekly && e.week_label && !row.label) row.label = e.week_label;
    if(e.region === '国内') row.domestic += e.reads || 0;
    else if(e.region === '国外') row.overseas += e.reads || 0;
    else if(e.region === '外部曝光') row.external += e.reads || 0;
  }
  const months = [...byKey.values()].sort((a,b)=>String(a.key).localeCompare(String(b.key)));
  months.forEach(m=>{ m.month = m.label || m.key; });
  if(!months.length){
    wrap.innerHTML = '<div class="exp-trend-box"><div class="exp-list-empty">当前筛选条件下暂无曝光数据</div></div>';
    $('exp-trend-note').textContent = '—';
    return;
  }
  const ui = state.listUi.exposure;
  const showLegend = ui.showLegend === true;
  const width = Math.max(560, 80 + months.length * 90);
  const height = 280;
  const pad = {l:64,r:24,t:24,b:46};
  const plotW = width - pad.l - pad.r;
  const plotH = height - pad.t - pad.b;
  const maxVal = Math.max(1, ...months.flatMap(m => [m.domestic, m.overseas, m.external]));
  const niceMax = maxVal * 1.08;
  const x = i => pad.l + (months.length === 1 ? plotW / 2 : i * plotW / (months.length - 1));
  const y = v => pad.t + plotH - ((v || 0) / niceMax * plotH);
  const ticks = [0, .25, .5, .75, 1].map(p=>{
    const v = niceMax * p;
    const yy = y(v);
    return `<line class="exp-trend-grid" x1="${pad.l}" y1="${yy}" x2="${width-pad.r}" y2="${yy}"></line><text class="exp-trend-label" x="${pad.l-8}" y="${yy+4}" text-anchor="end">${Number(v).toLocaleString('zh-CN', {maximumFractionDigits:0})}</text>`;
  }).join('');
  const xLabels = months.map((m, i) => `<text class="exp-trend-label" x="${x(i)}" y="${height-22}" text-anchor="middle">${esc(m.month)}</text>`).join('');
  const series = [
    {key:'domestic', label:'国内', color:'var(--c-chart-domestic)'},
    {key:'overseas', label:'国外', color:'var(--c-chart-overseas)'},
    {key:'external', label:'外部曝光', color:'var(--c-chart-external)'}
  ];
  const lines = series.map(s => {
    const pts = months.map((m, i) => `${x(i)},${y(m[s.key] || 0)}`).join(' ');
    const dots = months.map((m, i) => {
      const v = m[s.key] || 0;
      const detail = `${s.label} · ${m.month} · 阅读·曝光 ${Number(v).toLocaleString('zh-CN', {maximumFractionDigits:0})}`;
      const dot = `<circle class="exp-trend-dot" cx="${x(i)}" cy="${y(v)}" r="${v?4:2.4}" fill="${s.color}" data-exp-series="${esc(s.key)}"></circle>`;
      const hit = `<circle class="exp-trend-hit" cx="${x(i)}" cy="${y(v)}" r="11" fill="transparent" data-exp-series="${esc(s.key)}" data-exp-detail="${esc(detail)}" data-exp-x="${x(i).toFixed(1)}" data-exp-y="${y(v).toFixed(1)}" data-exp-color="${s.color}"></circle>`;
      return dot + hit;
    }).join('');
    const total = months.reduce((sum, m) => sum + (m[s.key] || 0), 0);
    return `<polyline class="exp-trend-line" data-exp-series="${esc(s.key)}" points="${pts}" stroke="${s.color}"><title>${esc(s.label)} · 合计 ${Number(total).toLocaleString('zh-CN', {maximumFractionDigits:0})}</title></polyline>${dots}`;
  }).join('');
  const legend = showLegend ? `<div class="exp-trend-legend">${series.map(s=>{
    const total = months.reduce((sum, m) => sum + (m[s.key] || 0), 0);
    return `<span data-exp-series="${esc(s.key)}"><i class="legend-dot" style="background:${s.color};display:inline-block;width:9px;height:9px;border-radius:999px"></i>${esc(s.label)} ${Number(total).toLocaleString('zh-CN', {maximumFractionDigits:0})}</span>`;
  }).join('')}</div>` : '';
  const scope = `${state.filters.expRegion === 'all' ? '全部区域' : state.filters.expRegion} · ${months.length} ${weekly ? '周' : '月'}${scopeMonth ? ' · ' + scopeMonth : ''}`;
  wrap.innerHTML = `<div class="exp-trend-box">
    <svg class="exp-trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="媒体曝光月度走势">
      ${ticks}
      <line class="exp-trend-axis" x1="${pad.l}" y1="${pad.t}" x2="${pad.l}" y2="${height-pad.b}"></line>
      <line class="exp-trend-axis" x1="${pad.l}" y1="${height-pad.b}" x2="${width-pad.r}" y2="${height-pad.b}"></line>
      ${xLabels}${lines}
    </svg>
    <div style="display:flex;gap:8px;align-items:center;margin-top:8px">
      <span class="hint dim">${esc(scope)} · 鼠标悬停节点查看数据 · 点击折线高亮</span>
    </div>
    ${legend}
  </div>`;
  $('exp-trend-note').textContent = `${months[0].month} ~ ${months[months.length-1].month}`;
  // Bind interactions
  const svg = wrap.querySelector('svg');
  let active = null;
  const setActive = k => {
    active = (active === k) ? null : k;
    svg.classList.toggle('has-active', active != null);
    svg.querySelectorAll('[data-exp-series]').forEach(el=>{
      el.classList.toggle('is-active', el.getAttribute('data-exp-series') === active);
    });
    wrap.querySelectorAll('.exp-trend-legend span').forEach(el=>{
      el.classList.toggle('active', el.getAttribute('data-exp-series') === active);
    });
    let lbl = svg.querySelector('.exp-trend-active-label');
    if(lbl) lbl.remove();
    if(active){
      const s = series.find(x => x.key === active);
      if(!s) return;
      const lastIdx = months.length - 1;
      const lastVal = months[lastIdx][active] || 0;
      const px = x(lastIdx), py = y(lastVal);
      const total = months.reduce((sum, m) => sum + (m[active] || 0), 0);
      const txt = `${s.label} ${Number(total).toLocaleString('zh-CN', {maximumFractionDigits:0})}`;
      const wEst = 14 + txt.length * 7.6;
      const lx = Math.min(px + 8, width - pad.r - wEst);
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'exp-trend-active-label');
      g.innerHTML = `<rect x="${lx}" y="${py-26}" width="${wEst}" height="20" rx="5" fill="var(--c-surface)" stroke="var(--c-line)"></rect><text x="${lx+6}" y="${py-12}" font-size="12" font-weight="700" fill="var(--c-ink)">${esc(txt)}</text>`;
      svg.appendChild(g);
    }
  };
  svg.querySelectorAll('.exp-trend-line').forEach(el=>{
    el.addEventListener('click', () => setActive(el.getAttribute('data-exp-series')));
  });
  wrap.querySelectorAll('.exp-trend-legend span').forEach(el=>{
    el.addEventListener('click', () => setActive(el.getAttribute('data-exp-series')));
  });
  const showDotTip = el => {
    svg.querySelectorAll('.exp-trend-tip').forEach(o=>o.remove());
    const dx = Number(el.dataset.expX), dy = Number(el.dataset.expY);
    const txt = el.dataset.expDetail || '';
    const color = el.dataset.expColor || 'var(--c-ink)';
    const wEst = 16 + txt.length * 7.2;
    const lx = Math.max(pad.l, Math.min(dx - wEst/2, width - pad.r - wEst));
    const above = dy - 34 > pad.t;
    const ty = above ? dy - 34 : dy + 12;
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', 'exp-trend-tip');
    g.setAttribute('pointer-events', 'none');
    g.innerHTML = `<rect x="${lx}" y="${ty}" width="${wEst}" height="24" rx="6" fill="var(--c-surface)" stroke="${color}" stroke-width="1.2"></rect><circle cx="${lx+11}" cy="${ty+12}" r="3.4" fill="${color}"></circle><text x="${lx+20}" y="${ty+16}" font-size="12" font-weight="650" fill="var(--c-ink)">${esc(txt)}</text>`;
    svg.appendChild(g);
    const hl = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    hl.setAttribute('class', 'exp-trend-tip');
    hl.setAttribute('cx', dx); hl.setAttribute('cy', dy); hl.setAttribute('r', 5.5);
    hl.setAttribute('fill', 'none'); hl.setAttribute('stroke', color); hl.setAttribute('stroke-width', '2');
    hl.setAttribute('pointer-events', 'none');
    svg.appendChild(hl);
  };
  const hideDotTip = () => { svg.querySelectorAll('.exp-trend-tip').forEach(el=>el.remove()); };
  svg.querySelectorAll('.exp-trend-hit').forEach(el=>{
    el.style.cursor = 'pointer';
    el.addEventListener('mouseenter', () => showDotTip(el));
    el.addEventListener('mousemove', () => showDotTip(el));
    el.addEventListener('mouseleave', hideDotTip);
  });
  const tBtn = $('exp-trend-toggle');
  if(tBtn) tBtn.textContent = showLegend ? '隐藏图例' : '显示图例';
}
function renderExposureMonthlyPivot(){
  const el = $('exp-pivot-table'); if(!el) return;
  const chMap = expChMap();
  // 当期数据跟随时间范围; 对比值从同渠道全量记录中取上月。
  const sourceRows = exposureScopeRows({useMonth:false, useWeek:false});
  const selectedRange = exposureDashboardRange();
  const baseRows = sourceRows.filter(e=>monthRangeOK(e.month, selectedRange.start, selectedRange.end));
  const allMonths = [...new Set(baseRows.map(e => e.month).filter(Boolean))].sort();
  if(!allMonths.length){
    el.innerHTML = '<tbody><tr><td class="exp-list-empty">当前筛选条件下暂无可透视数据</td></tr></tbody>';
    $('exp-pivot-count').textContent = '—';
    return;
  }
  const rangeIsSingleMonth = selectedRange.start && selectedRange.start === selectedRange.end;
  // 多月范围下默认展示范围内最近月; 同比始终取自然上月。
  const singleMonth = rangeIsSingleMonth ? selectedRange.start : exposureLatestMonth(baseRows);
  const isDefault = !rangeIsSingleMonth;
  const prevMonth = moveMonthKey(singleMonth, -1);
  // 渠道 → {month: reads}
  const mtx = new Map();
  for(const e of sourceRows){
    if(!mtx.has(e.channel_id)) mtx.set(e.channel_id, {});
    const cell = mtx.get(e.channel_id);
    cell[e.month] = (cell[e.month] || 0) + (e.reads || 0);
  }
  // 只显示当月有数据(或历史出现过)的渠道, 按 order 排序
  const chIds = [...mtx.keys()]
    .filter(id => (mtx.get(id)[singleMonth] || 0) > 0 || (prevMonth && (mtx.get(id)[prevMonth] || 0) > 0))
    .sort((a,b) => (chMap[a]?.order ?? 999) - (chMap[b]?.order ?? 999));
  const showList = chIds.length ? chIds : [...mtx.keys()].sort((a,b) => (chMap[a]?.order ?? 999) - (chMap[b]?.order ?? 999));
  const max = Math.max(1, ...showList.map(id => mtx.get(id)[singleMonth] || 0));
  const head = `<thead><tr><th class="txt">渠道</th><th>${esc(singleMonth)} 阅读·曝光</th><th>同比上月</th></tr></thead>`;
  let curTotal = 0, prevTotal = 0;
  const body = showList.map(id => {
    const ch = chMap[id] || {name:id, region:'国内'};
    const cellMap = mtx.get(id);
    const v = cellMap[singleMonth] || 0;
    const pv = prevMonth ? (cellMap[prevMonth] || 0) : 0;
    curTotal += v; prevTotal += pv;
    const pct = prevMonth ? exposureChangePct(v, pv) : null;
    const w = v ? Math.min(100, Math.round(v / max * 100)) : 0;
    const valCell = v
      ? `<div class="barcell" style="min-width:60px"><div class="bar" style="width:${w}%"></div><span class="bartxt">${Number(v).toLocaleString('zh-CN', {maximumFractionDigits:0})}</span></div>`
      : '—';
    const pctTxt = prevMonth ? expPctSpan(pct) : '<span class="dim">—</span>';
    const detail = `${ch.name} · ${singleMonth} 阅读·曝光 ${Number(v).toLocaleString('zh-CN',{maximumFractionDigits:0})}${prevMonth ? ` · 同比${prevMonth} ${fmtPct(pct)}` : ''}`;
    const cls = exposureRegionClass(ch.region);
    return `<tr><td class="txt"><span class="region-pill ${cls}">${esc(ch.name)}</span></td><td class="exp-click-cell" data-exp-detail="${esc(detail)}">${valCell}</td><td>${pctTxt}</td></tr>`;
  }).join('');
  const totalPct = prevMonth ? exposureChangePct(curTotal, prevTotal) : null;
  const sumRow = `<tr class="sum"><td class="txt">合计</td><td><b>${Number(curTotal).toLocaleString('zh-CN',{maximumFractionDigits:0})}</b></td><td>${prevMonth ? expPctSpan(totalPct) : '<span class="dim">—</span>'}</td></tr>`;
  el.innerHTML = head + `<tbody>${body}${sumRow}</tbody>`;
  $('exp-pivot-count').textContent = `月度 · ${showList.length} 个渠道 · ${esc(singleMonth)}${isDefault ? '（默认最近月）' : ''}${prevMonth ? ` · 同比 ${esc(prevMonth)}` : ''}`;
  finishTable('exp-pivot-table', Number(($('ewf-freeze')||{}).value || 1));
}
function renderExposureWeeklyPivot(){
  const el = $('exp-pivot-table'); if(!el) return;
  const chMap = expChMap();
  const f = state.filters;
  const selectedRange = exposureDashboardRange();
  // scope respects region/channel/month range, spans all included weeks.
  const scope = state.data.exposures.filter(e=>{
    if(f.expRegion !== 'all' && e.region !== f.expRegion) return false;
    if(!exposureChannelFilterOK(e)) return false;
    if(!monthRangeOK(e.month, selectedRange.start, selectedRange.end)) return false;
    return !!e.week;
  });
  const weekOpts = expWeekOptions(scope);
  const weeks = weekOpts.map(w=>w.key);
  const weekLabel = {}; weekOpts.forEach(w=>{ weekLabel[w.key] = w.label || w.key; });
  if(!weeks.length){
    el.innerHTML = '<tbody><tr><td class="exp-list-empty">当前筛选条件下暂无可透视数据</td></tr></tbody>';
    $('exp-pivot-count').textContent = '—';
    finishTable('exp-pivot-table', Number(($('ewf-freeze')||{}).value || 1));
    return;
  }
  const mtx = new Map();
  for(const e of scope){
    if(!mtx.has(e.channel_id)) mtx.set(e.channel_id, {});
    const cell = mtx.get(e.channel_id);
    cell[e.week] = (cell[e.week] || 0) + (e.reads || 0);
  }
  // 单周口径(默认最近周或所选单周) → 显示该周 + 同比上周%, 与月度透视对称。
  const singleWeek = f.expWeek !== 'all' ? f.expWeek : weeks[weeks.length - 1];
  const isDefaultWeek = f.expWeek === 'all';
  const wIdx = weeks.indexOf(singleWeek);
  const prevWeek = wIdx > 0 ? weeks[wIdx - 1] : '';
  const chIds = [...mtx.keys()]
    .filter(id => (mtx.get(id)[singleWeek] || 0) > 0 || (prevWeek && (mtx.get(id)[prevWeek] || 0) > 0))
    .sort((a,b) => (chMap[a]?.order ?? 999) - (chMap[b]?.order ?? 999));
  const showList = chIds.length ? chIds : [...mtx.keys()].sort((a,b) => (chMap[a]?.order ?? 999) - (chMap[b]?.order ?? 999));
  const max = Math.max(1, ...showList.map(id => mtx.get(id)[singleWeek] || 0));
  const head = `<thead><tr><th class="txt">渠道</th><th>${esc(weekLabel[singleWeek] || singleWeek)} 阅读·曝光</th><th>同比上周</th></tr></thead>`;
  let curTotal = 0, prevTotal = 0;
  const body = showList.map(id => {
    const ch = chMap[id] || {name:id, region:'国内'};
    const cellMap = mtx.get(id);
    const v = cellMap[singleWeek] || 0;
    const pv = prevWeek ? (cellMap[prevWeek] || 0) : 0;
    curTotal += v; prevTotal += pv;
    const pct = prevWeek ? exposureChangePct(v, pv) : null;
    const w = v ? Math.min(100, Math.round(v / max * 100)) : 0;
    const valCell = v
      ? `<div class="barcell" style="min-width:60px"><div class="bar" style="width:${w}%"></div><span class="bartxt">${Number(v).toLocaleString('zh-CN', {maximumFractionDigits:0})}</span></div>`
      : '—';
    const pctTxt = prevWeek ? expPctSpan(pct) : '<span class="dim">—</span>';
    const detail = `${ch.name} · ${weekLabel[singleWeek] || singleWeek} 阅读·曝光 ${Number(v).toLocaleString('zh-CN',{maximumFractionDigits:0})}${prevWeek ? ` · 同比${weekLabel[prevWeek] || prevWeek} ${fmtPct(pct)}` : ''}`;
    const cls = exposureRegionClass(ch.region);
    return `<tr><td class="txt"><span class="region-pill ${cls}">${esc(ch.name)}</span></td><td class="exp-click-cell" data-exp-detail="${esc(detail)}">${valCell}</td><td>${pctTxt}</td></tr>`;
  }).join('');
  const totalPct = prevWeek ? exposureChangePct(curTotal, prevTotal) : null;
  const sumRow = `<tr class="sum"><td class="txt">合计</td><td><b>${Number(curTotal).toLocaleString('zh-CN',{maximumFractionDigits:0})}</b></td><td>${prevWeek ? expPctSpan(totalPct) : '<span class="dim">—</span>'}</td></tr>`;
  el.innerHTML = head + `<tbody>${body}${sumRow}</tbody>`;
  $('exp-pivot-count').textContent = `周度 · ${showList.length} 个渠道 · ${esc(weekLabel[singleWeek] || singleWeek)}${isDefaultWeek ? '（默认最近周）' : ''}${prevWeek ? ` · 同比 ${esc(weekLabel[prevWeek] || prevWeek)}` : ''}`;
  finishTable('exp-pivot-table', Number(($('ewf-freeze')||{}).value || 1));
}
function renderExposurePivot(){
  const mode = state.listUi.exposure.pivotMode === 'month' ? 'month' : 'week';
  const seg = $('exp-pivot-mode');
  if(seg) seg.querySelectorAll('button').forEach(b=>b.classList.toggle('active', b.dataset.mode === mode));
  if(mode === 'month') renderExposureMonthlyPivot();
  else renderExposureWeeklyPivot();
}
function renderExposureDash(){
  renderExposureKpis();
  renderExposureValueTable();
  renderExposureRegionTable();
  renderExposureTrend();
  renderExposurePivot();
  window.DashboardExposureOperations?.render();
}

function renderExposureChannelMulti(){
  const options = $('ef-channel-options');
  const summary = $('ef-channel-summary');
  const legacy = $('ef-channel');
  const allButton = document.querySelector('[data-exposure-channel-all]');
  if(!options || !summary || !legacy || !allButton) return;
  const selected = new Set(selectedExposureChannelIds());
  const channels = (state.data.exposure_channels || []).slice().sort((a,b)=>(a.order ?? 999)-(b.order ?? 999));
  options.innerHTML = channels.map(channel=>{
    const active = selected.has(String(channel.id));
    return `<button type="button" data-exposure-channel="${esc(channel.id)}" role="option" aria-selected="${active}"><span class="exposure-channel-check" aria-hidden="true"></span><span>${esc(channel.name || channel.id)}</span></button>`;
  }).join('');
  allButton.setAttribute('aria-selected', String(selected.size === 0));
  summary.textContent = exposureChannelFilterLabel();
  summary.title = selected.size ? selectedExposureChannelIds().map(id=>(expChMap()[id] || {}).name || id).join('、') : '全部渠道';
  legacy.value = selected.size === 0 ? 'all' : (selected.size === 1 ? [...selected][0] : 'multi');
}
function setExposureChannelMenuOpen(open){
  const trigger = $('ef-channel-trigger');
  const menu = $('ef-channel-menu');
  if(!trigger || !menu) return;
  trigger.setAttribute('aria-expanded', String(!!open));
  menu.hidden = !open;
}

function renderExposureEntryControls(){
  const sel = $('ex-channel'); if(!sel) return;
  if($('exf-q')) $('exf-q').value = state.listUi.exposure.q || '';
  const region = $('ex-region').value;
  const opts = (state.data.exposure_channels || []).filter(c => c.active !== false && (region === 'all' || c.region === region))
    .sort((a,b)=>a.order-b.order);
  const cur = sel.value;
  sel.innerHTML = opts.length
    ? '<option value="">请选择</option>' + opts.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')
    : '<option value="">暂无渠道,请先在「渠道」中开启</option>';
  if(cur && opts.some(c=>c.id === cur)) sel.value = cur;
  // auto-fill type from channel
  if(sel.value){
    const ch = expChMap()[sel.value];
    if(ch && ch.type) $('ex-type').value = ch.type;
  }
  // list-toolbar channel filter
  const flt = $('exf-channel');
  if(flt){
    const cur2 = flt.value;
    const all = (state.data.exposure_channels || []).slice().sort((a,b)=>a.order-b.order);
    flt.innerHTML = '<option value="all">全部</option>' + all.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    if(cur2) flt.value = cur2;
  }
  // 列表时间范围与周筛选
  syncRangeControls('exf', state.listUi.exposure, {allowFollow:true});
  if($('exf-week')){
    const listRange = exposureListRange();
    const scope = state.data.exposures.filter(e=>{
      if(!monthRangeOK(e.month, listRange.start, listRange.end)) return false;
      return true;
    });
    const weeks = expWeekOptions(scope);
    if(state.listUi.exposure.week !== 'all' && !weeks.some(w=>w.key === state.listUi.exposure.week)) state.listUi.exposure.week = 'all';
    $('exf-week').innerHTML = '<option value="all">全部周</option>' + weeks.map(w=>`<option value="${esc(w.key)}">${esc(w.label)}</option>`).join('');
    $('exf-week').value = state.listUi.exposure.week;
  }
  syncRangeControls('ef', state.filters, {allowFollow:true,modeKey:'expRangeMode',startKey:'expRangeStart',endKey:'expRangeEnd'});
  // 分析周选项跟随当前月份范围
  if($('ef-week')){
    const scope = exposureScopeRows({useWeek:false});
    const weeks = expWeekOptions(scope);
    if(state.filters.expWeek !== 'all' && !weeks.some(w=>w.key === state.filters.expWeek)) state.filters.expWeek = 'all';
    $('ef-week').innerHTML = '<option value="all">全部周</option>' + weeks.map(w=>`<option value="${esc(w.key)}">${esc(w.label)}</option>`).join('');
    $('ef-week').value = state.filters.expWeek;
  }
  renderExposureChannelMulti();
}

function clearExposureForm(){
  resetEntryFormTab('exposure');
  state.editingExposure = null;
  $('exp-editing').textContent = '';
  $('ex-date').value = '';
  $('ex-region').value = '国内';
  $('ex-channel').value = '';
  $('ex-type').value = '图文';
  if($('ex-week')) $('ex-week').value = '';
  ['ex-posts','ex-reads','ex-images','ex-interactions','ex-follower','ex-visitors','ex-wow'].forEach(id => $(id).value = '');
  ['ex-growth','ex-title','ex-owner','ex-note'].forEach(id => $(id).value = '');
  $('ex-detail').classList.remove('open');
  $('ex-detail-toggle').textContent = '+ 详情(标题 / 归属 / 备注)';
  $('ex-delete').style.display = 'none';
  renderExposureEntryControls();
}
async function saveExposure(){
  const date = $('ex-date').value;
  const channel_id = $('ex-channel').value;
  if(!date){ toast('请选择日期'); revealFormField('ex-date',{focus:true}); return; }
  if(!channel_id){ toast('请选择渠道'); revealFormField('ex-channel',{focus:true}); return; }
  const ch = expChMap()[channel_id];
  if(!ch){ toast('渠道不存在'); return; }
  const originalEditId = state.editingExposure || '';
  const sameNaturalRecord = state.data.exposures.find(x=>x.date === date && x.channel_id === channel_id && x.id !== originalEditId);
  const id = originalEditId || sameNaturalRecord?.id || safeId('EXP');
  const reads = n($('ex-reads').value);
  const weekSel = $('ex-week') ? $('ex-week').value : '';
  const weekNum = weekSel ? Number(weekSel) : expWeekOrdinal(date, id);
  const ex = {
    id,
    date,
    month: String(date).slice(0,7),
    week: isoWeekKey(date),
    week_label: expWeekLabel(date, weekNum),
    channel_id,
    region: $('ex-region').value || ch.region,
    type: $('ex-type').value || ch.type,
    posts: n($('ex-posts').value),
    reads,
    images: n($('ex-images').value),
    interactions: n($('ex-interactions').value),
    follower_gain: n($('ex-follower').value),
    visitors: n($('ex-visitors').value),
    wow_pct: computeExpWow(date, channel_id, reads, id),
    growth_channel: $('ex-growth').value.trim() || null,
    title: $('ex-title').value.trim() || null,
    owner: $('ex-owner').value.trim() || null,
    note: $('ex-note').value.trim() || null
  };
  const before = clone(state.data);
  let updatedNaturalKey = false;
  if(sameNaturalRecord){
    if(originalEditId && originalEditId !== sameNaturalRecord.id){
      state.data.exposures = state.data.exposures.filter(x=>x.id !== originalEditId);
    }
    const i = state.data.exposures.findIndex(x=>x.id === sameNaturalRecord.id);
    if(i >= 0) state.data.exposures[i] = mergeExposureImportRecord(sameNaturalRecord, ex);
    updatedNaturalKey = true;
  }else{
    const i = state.data.exposures.findIndex(x => x.id === id);
    if(i >= 0) state.data.exposures[i] = ex; else state.data.exposures.push(ex);
  }
  if(!await persistStateChange(before, '保存品牌曝光记录', {button:'ex-save',failurePrefix:'曝光记录保存失败'})) return;
  clearExposureForm();
  renderExposureList();
  renderExposureDash();
  toast(updatedNaturalKey ? '同日期同渠道记录已更新' : '曝光记录已保存');
}
function editExposure(id){
  const e = state.data.exposures.find(x => x.id === id); if(!e) return;
  window.setEntryWorkspaceMode?.('entry-exp','editor');
  state.editingExposure = id;
  resetEntryFormTab('exposure');
  $('exp-editing').textContent = `正在编辑 ${e.channel_id} · ${e.date}`;
  $('ex-date').value = e.date || '';
  $('ex-region').value = e.region || '国内';
  renderExposureEntryControls();
  $('ex-channel').value = e.channel_id || '';
  $('ex-type').value = e.type || '图文';
  if($('ex-week')){
    const m = String(e.week_label || '').match(/第([一二三四五12345])/);
    const map = {'一':'1','二':'2','三':'3','四':'4','五':'5'};
    $('ex-week').value = m ? (map[m[1]] || m[1]) : '';
  }
  const exFieldMap = {'ex-posts':'posts','ex-reads':'reads','ex-images':'images','ex-interactions':'interactions','ex-follower':'follower_gain','ex-visitors':'visitors','ex-wow':'wow_pct'};
  Object.keys(exFieldMap).forEach(k => { $(k).value = (e[exFieldMap[k]] ?? ''); });
  updateExpWowField();
  $('ex-growth').value = e.growth_channel || '';
  $('ex-title').value = e.title || '';
  $('ex-owner').value = e.owner || '';
  $('ex-note').value = e.note || '';
  if(e.title || e.owner || e.note){
    $('ex-detail').classList.add('open');
    $('ex-detail-toggle').textContent = '− 收起详情';
  }
  $('ex-delete').style.display = '';
  showView('entry-exp');
  window.scrollTo({top:0, behavior:'smooth'});
}
async function deleteExposure(id){
  const e = state.data.exposures.find(x => x.id === id); if(!e) return;
  if(!confirm(`确定删除该条曝光记录吗?\n渠道: ${expChMap()[e.channel_id]?.name || e.channel_id}\n日期: ${e.date}\n阅读·曝光: ${e.reads || 0}\n\n删除成功后 30 秒内可撤销。`)) return;
  const before = clone(state.data);
  state.data.exposures = state.data.exposures.filter(x => x.id !== id);
  if(!await persistStateChange(before, '删除品牌曝光记录', {button:'ex-delete',busyText:'正在删除…',failurePrefix:'曝光记录删除失败'})) return;
  if(state.editingExposure === id) clearExposureForm();
  renderExposureList();
  renderExposureDash();
  toast('曝光记录已删除');
}

function renderExposureList(){
  const el = $('exp-list'); if(!el) return;
  const ui = state.listUi.exposure;
  const q = String(ui.q || '').trim().toLowerCase();
  const region = ui.region || 'all';
  const channel = ui.channel || 'all';
  const week = ui.week || 'all';
  const range = exposureListRange();
  let rows = state.data.exposures.slice();
  if(region !== 'all') rows = rows.filter(r => r.region === region);
  if(channel !== 'all') rows = rows.filter(r => r.channel_id === channel);
  rows = rows.filter(r=>monthRangeOK(r.month, range.start, range.end));
  if(week !== 'all') rows = rows.filter(r => r.week === week);
  if(q){
    rows = rows.filter(r => {
      const ch = expChMap()[r.channel_id]?.name || '';
      return [ch, r.title, r.note, r.growth_channel, r.owner, r.week_label].some(v => String(v||'').toLowerCase().includes(q));
    });
  }
  rows.sort((a, b) => {
    const [field, dir] = (ui.sort || 'date_desc').split('_');
    const sign = dir === 'asc' ? 1 : -1;
    if(field === 'reads') return sign * ((a.reads || 0) - (b.reads || 0));
    return sign * String(a.date || '').localeCompare(String(b.date || ''));
  });
  if(!rows.length){
    el.innerHTML = '<tbody><tr><td colspan="13" class="exp-list-empty">无符合条件的曝光记录</td></tr></tbody>';
    $('exp-list-count').textContent = '0 条';
    renderBulkToolbar('exposure', 'exp-list-count', []);
    return;
  }
  const chMap = expChMap();
  const head = `<thead><tr>
    <th class="bulk-th freeze-col">${bulkCheckHtml({label:'全选当前媒体曝光记录',kind:'exposure',all:true,checked:rows.length&&rows.every(r=>bulkSelection.exposure.has(r.id))})}</th>
    <th class="txt">日期</th>
    <th class="txt">周次</th>
    <th>区域</th>
    <th>渠道</th>
    <th>类型</th>
    <th>发布</th>
    <th>阅读·曝光</th>
    <th>互动</th>
    <th>粉丝增长</th>
    <th>增长渠道</th>
    <th class="txt">标题</th>
    <th class="txt">操作</th>
  </tr></thead>`;
  const body = rows.slice(0, 500).map(r => {
    const ch = chMap[r.channel_id] || {name:r.channel_name_raw || r.channel_id || '-', region:r.region};
    const cls = exposureRegionClass(r.region);
    const checked = bulkSelection.exposure.has(r.id) ? ' checked' : '';
    return `<tr class="clickable-row" tabindex="0" data-exp-row="${esc(r.id)}" title="点击编辑曝光记录">
      <td class="bulk-td freeze-col">${bulkCheckHtml({label:`选择 ${r.date||'未填写日期'} ${ch.name} 曝光记录`,kind:'exposure',value:r.id,checked:!!checked})}</td>
      <td class="txt">${esc(r.date || '-')}</td>
      <td class="txt dim">${esc(r.week_label || '-')}</td>
      <td><span class="region-pill ${cls}">${esc(r.region)}</span></td>
      <td>${esc(ch.name)}</td>
      <td><span class="type-pill">${esc(r.type)}</span></td>
      <td>${fmtNum(r.posts,0)}</td>
      <td><b>${fmtNum(r.reads,0)}</b></td>
      <td>${fmtNum(r.interactions,0)}</td>
      <td>${fmtNum(r.follower_gain,0)}</td>
      <td class="dim">${esc(r.growth_channel || '-')}</td>
      <td class="txt dim" style="max-width:200px;overflow:hidden;text-overflow:ellipsis">${esc(r.title || '-')}</td>
      <td class="txt">
        <button class="toolbtn small" data-edit-exp="${esc(r.id)}">编辑</button>
        <button class="toolbtn small danger" data-del-exp="${esc(r.id)}">删除</button>
      </td>
    </tr>`;
  }).join('');
  el.innerHTML = head + `<tbody>${body}</tbody>`;
  $('exp-list-count').textContent = `${rows.length} / ${state.data.exposures.length} 条`;
  renderBulkToolbar('exposure', 'exp-list-count', rows.map(r=>r.id));
  finishTable('exp-list', Number(ui.freeze || 1));
}

// ============ 曝光导入 ============
function exposureChannelKey(text){
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[\s　_\-—–·•.。/／\\|:：()（）\[\]【】]+/g, '');
}
const EXPOSURE_CHANNEL_ALIASES = {
  '公众号':'CH-CN-WX','微信公众号':'CH-CN-WX','微信':'CH-CN-WX','wechat':'CH-CN-WX','weixin':'CH-CN-WX',
  '百家号':'CH-CN-BH','百度百家':'CH-CN-BH','baijiahao':'CH-CN-BH',
  '视频号':'CH-CN-SPH','微信视频号':'CH-CN-SPH','channels':'CH-CN-SPH',
  '抖音':'CH-CN-DY','douyin':'CH-CN-DY',
  '小红书':'CH-CN-XHS','xiaohongshu':'CH-CN-XHS','red':'CH-CN-XHS',
  '官网':'CH-CN-WEB','网站':'CH-CN-WEB','website':'CH-CN-WEB','web':'CH-CN-WEB',
  '头条':'CH-CN-TT','今日头条':'CH-CN-TT','toutiao':'CH-CN-TT',
  'quora':'CH-EN-QR',
  'youtube':'CH-EN-YT','yt':'CH-EN-YT',
  'facebook':'CH-EN-FB','fb':'CH-EN-FB',
  'twitterx':'CH-EN-X','twitter':'CH-EN-X','x':'CH-EN-X',
  'tiktok':'CH-EN-TT','tik tok':'CH-EN-TT','tt':'CH-EN-TT',
  'linkedin':'CH-EN-LE','领英':'CH-EN-LE',
  'lemon8':'CH-EN-L8'
};
function matchExposureChannel(text, region){
  if(!text) return null;
  const channels = state.data.exposure_channels || [];
  const chs = channels.filter(c => region === 'all' || c.region === region);
  const t = String(text).trim();
  const key = exposureChannelKey(t);
  for(const c of chs) if(c.name === t) return c.id;
  for(const c of chs) if(exposureChannelKey(c.name) === key) return c.id;
  const aliasId = EXPOSURE_CHANNEL_ALIASES[key];
  if(aliasId){
    const hit = channels.find(c => c.id === aliasId && (region === 'all' || c.region === region));
    if(hit) return hit.id;
  }
  for(const c of chs){
    const ck = exposureChannelKey(c.name);
    if(key.includes(ck) || ck.includes(key)) return c.id;
  }
  return null;
}
function downloadExposureTemplate(){
  // 表头完全照搬《2026年度新媒体数据跟踪表》的 18 列
  const headers = ['月度','统计时间','运营周期','区域分类','媒体渠道','发布数量','阅读/曝光/覆盖数量','同比%上周阅读/覆盖/曝光','图素数量','点赞量&评论&互动','本周粉丝增长量','主页访客','类型','增长渠道','本周文章标题','归属人','备注','图片'];
  const today = new Date();
  const mm = today.getMonth()+1;
  const d = `${today.getFullYear()}年${mm}月${Math.min(today.getDate(),5)}日`;
  const sample = [`${mm}月`, d, `${mm}月第一周`, '国内', '公众号', '3', '500', '', '0', '20', '5', '', '图文', '搜一搜', '示例标题', '小菊', '', ''];
  const cell = v => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g,'""') + '"' : String(v);
  download('媒体曝光导入模板.csv', '\uFEFF' + headers.map(cell).join(',') + '\n' + sample.map(cell).join(',') + '\n', 'text/csv;charset=utf-8');
}

function exposureChannelIssueItems(channels=(state.data.exposure_channels || [])){
  const items = [];
  const channelMap = Object.fromEntries(channels.map(c=>[c.id, c]));
  const exposureCounts = {};
  (state.data.exposures || []).forEach(e=>{
    const id = e.channel_id || '未填写';
    exposureCounts[id] = (exposureCounts[id] || 0) + 1;
  });
  channels.forEach(c=>{
    const refs = exposureCounts[c.id] || 0;
    if(!String(c.name || '').trim()) items.push({kind:'missing', id:c.id, name:c.id, reason:'缺少媒体渠道名称', meta:`${refs} 条曝光`, focusId:c.id});
    if(!EXPOSURE_REGIONS.includes(c.region)) items.push({kind:'missing', id:c.id, name:c.name || c.id, reason:'区域未分类', meta:`${refs} 条曝光`, focusId:c.id});
    if(c.active === false) items.push({kind:'stop', id:c.id, name:c.name || c.id, reason:'已停用', meta:`${refs} 条曝光`, focusId:c.id});
  });
  Object.entries(exposureCounts).forEach(([id, count])=>{
    if(id !== '未填写' && channelMap[id]) return;
    items.push({kind:'missing', id:`missing-${id}`, name:id === '未填写' ? '曝光记录未填写媒体渠道' : id, reason:'曝光记录未匹配媒体渠道', meta:`${count} 条曝光`, focusId:''});
  });
  return items;
}

function exposureMediaManagerUi(){
  const channelUi = channelManagerUi();
  channelUi.media = Object.assign({selectedId:null,collapsed:{},q:'',status:'all',focusRegion:''}, channelUi.media || {});
  channelUi.media.collapsed = channelUi.media.collapsed || {};
  if(!['all','active','inactive'].includes(channelUi.media.status)) channelUi.media.status = 'all';
  if(!['','domestic','overseas','external'].includes(channelUi.media.focusRegion)) channelUi.media.focusRegion = '';
  return channelUi.media;
}

function renderExposureChannelManager(){
  const root = $('chan-editor');
  if(!root) return;
  root.querySelector('#exp-channel-mgr')?.remove();
  const sec = document.createElement('section');
  const mediaActive = channelManagerUi().section === 'media';
  const mediaUi = exposureMediaManagerUi();
  sec.className = `media-channel-panel channel-media-pane ${mediaActive ? 'active' : ''}`;
  sec.id = 'exp-channel-mgr';
  sec.setAttribute('role','tabpanel');

  const channels = (state.data.exposure_channels || []).slice().sort((a,b)=>(a.order||0)-(b.order||0));
  const refCounts = (state.data.exposures || []).reduce((acc,item)=>{ acc[item.channel_id]=(acc[item.channel_id]||0)+1; return acc; },{});
  const q = String(mediaUi.q || '').trim().toLowerCase();
  const status = mediaUi.status || 'all';
  const matches = channel => !q || [channel.name,channel.id,channel.region,channel.type].some(value=>String(value||'').toLowerCase().includes(q));
  const statusMatches = channel => status === 'all' || (status === 'active' ? channel.active !== false : channel.active === false || !EXPOSURE_REGIONS.includes(channel.region));
  const visible = channels.filter(channel=>matches(channel) && statusMatches(channel));
  const focusRegionValue = mediaUi.focusRegion === 'domestic' ? '国内' : mediaUi.focusRegion === 'overseas' ? '国外' : mediaUi.focusRegion === 'external' ? '外部曝光' : '';
  const focusRows = focusRegionValue ? visible.filter(channel=>channel.region===focusRegionValue) : visible;
  if(focusRegionValue){
    if(!focusRows.some(channel=>channel.id===mediaUi.selectedId)) mediaUi.selectedId = focusRows[0]?.id || null;
  }else{
    if(!channels.some(channel=>channel.id===mediaUi.selectedId)) mediaUi.selectedId = channels[0]?.id || null;
    if(visible.length && !visible.some(channel=>channel.id===mediaUi.selectedId)) mediaUi.selectedId = visible[0].id;
  }
  const selected = focusRegionValue && !focusRows.length ? null : ((visible.length || (!q && status==='all')) ? (channels.find(channel=>channel.id===mediaUi.selectedId) || null) : null);
  const activeCount = channels.filter(channel=>channel.active!==false).length;
  const domesticCount = channels.filter(channel=>channel.region==='国内').length;
  const overseasCount = channels.filter(channel=>channel.region==='国外').length;
  const externalCount = channels.filter(channel=>channel.region==='外部曝光').length;
  const mediaIssues = exposureChannelIssueItems(channels);
  const regionInfo = [
    {key:'domestic',value:'国内',label:'国内媒体',cls:'domestic'},
    {key:'overseas',value:'国外',label:'国外媒体',cls:'overseas'},
    {key:'external',value:'外部曝光',label:'外部曝光',cls:'external'},
    {key:'unclassified',value:'',label:'未分类媒体',cls:'unclassified'}
  ];
  const rowsForRegion = info => visible.filter(channel=>info.value ? channel.region===info.value : !EXPOSURE_REGIONS.includes(channel.region));
  const regionTree = regionInfo.map(info=>{
    const allRows = channels.filter(channel=>info.value ? channel.region===info.value : !EXPOSURE_REGIONS.includes(channel.region));
    const rows = rowsForRegion(info);
    if(!allRows.length && info.key==='unclassified') return '';
    if((q || status!=='all') && !rows.length) return '';
    const collapsed = q ? false : mediaUi.collapsed[info.key] !== false;
    const activeRows = allRows.filter(channel=>channel.active!==false).length;
    const rowHtml = rows.map(channel=>{
      const inactive = channel.active===false;
      return `<button type="button" class="channel-tree-row media-channel-tree-row ${channel.id===mediaUi.selectedId?'selected':''} ${inactive?'inactive':''}" data-exp-select="${esc(channel.id)}">
        <div class="channel-tree-main"><div class="channel-tree-name"><span class="channel-dot" style="background:${inactive?'#9aa3ad':exposureRegionColor(channel.region)}"></span><span class="txt" data-exp-tree-name="${esc(channel.id)}">${esc(channel.name||channel.id)}</span></div><div class="channel-tree-sub"><span>${esc(channel.type||'未分类')}</span><span>${refCounts[channel.id]||0} 条曝光</span><span>${inactive?'已停用':'启用'}</span></div></div>
        <span class="channel-tree-row-arrow">›</span>
      </button>`;
    }).join('');
    return `<section class="channel-tree-group media-tree-group ${collapsed?'collapsed':''} ${mediaUi.focusRegion===info.key?'region-focus':''}" data-exp-region-section="${info.key}">
      <div class="channel-tree-head ${selected && (info.value ? selected.region===info.value : !EXPOSURE_REGIONS.includes(selected.region))?'selected-region':''}">
        <button type="button" class="channel-tree-toggle" data-exp-region-toggle="${info.key}" aria-label="展开或收起${info.label}">▾</button>
        <div class="channel-tree-main" data-exp-region-toggle="${info.key}"><div class="channel-tree-name"><span class="region-dot ${info.cls}"></span><span class="txt">${info.label}</span></div><div class="channel-tree-sub"><span>${activeRows} 个启用</span><span>${allRows.length} 个渠道</span><span>${allRows.reduce((sum,channel)=>sum+(refCounts[channel.id]||0),0)} 条曝光</span></div></div>
      </div>
      <div class="channel-tree-body">${rowHtml || '<div class="channel-empty-state compact">当前筛选下暂无渠道</div>'}</div>
    </section>`;
  }).join('') || '<div class="channel-empty-state">没有符合筛选条件的媒体渠道</div>';

  const selectedRegion = selected?.region || '未分类';
  const selectedRefs = selected ? (refCounts[selected.id]||0) : 0;
  const typeOptions = selected ? ['图文','视频','直播','其他'].map(type=>`<option value="${type}" ${selected.type===type?'selected':''}>${type}</option>`).join('') : '';
  const detailHtml = selected ? `<div class="channel-detail-kicker">媒体曝光渠道</div>
    <div class="channel-detail-title"><span class="channel-dot" style="background:${selected.active===false?'#9aa3ad':exposureRegionColor(selected.region)}"></span><b data-exp-detail-title>${esc(selected.name||selected.id)}</b><span class="channel-mini-pill">${selected.active===false?'已停用':'启用'}</span></div>
    <div class="channel-detail-actions" style="padding:0 0 12px;border-top:0">
      <button type="button" class="btn small primary" data-exp-add-content="${esc(selected.id)}">新增曝光内容</button>
    </div>
    <div class="channel-detail-grid">
      <div class="channel-detail-metric"><b>${selectedRefs}</b><span>曝光记录</span></div>
      <div class="channel-detail-metric"><b>${esc(selected.type||'-')}</b><span>内容类型</span></div>
      <div class="channel-detail-metric"><b>${esc(selectedRegion)}</b><span>所属区域</span></div>
      <div class="channel-detail-metric"><b>${esc(selected.id)}</b><span>渠道编码</span></div>
    </div>
    <div class="channel-detail-form channel-basic-settings" style="margin-top:12px">
      <div class="channel-form-heading"><b>基础设置</b><span>名称、区域与录入口径</span></div>
      <div class="fld"><label>媒体渠道名称</label><input class="exp-ch-name" data-exp-ch-name="${esc(selected.id)}" value="${esc(selected.name||'')}" placeholder="渠道名称"></div>
      <div class="channel-detail-grid"><div class="fld"><label>所属区域</label><select class="exp-ch-region" data-exp-ch-region="${esc(selected.id)}"><option value="" ${!EXPOSURE_REGIONS.includes(selected.region)?'selected':''}>未分类</option><option value="国内" ${selected.region==='国内'?'selected':''}>国内</option><option value="国外" ${selected.region==='国外'?'selected':''}>国外</option><option value="外部曝光" ${selected.region==='外部曝光'?'selected':''}>外部曝光</option></select></div><div class="fld"><label>默认内容类型</label><select class="exp-ch-type" data-exp-ch-type="${esc(selected.id)}">${typeOptions}</select></div><div class="fld"><label>岗位归属</label><select class="exp-ch-role" data-exp-ch-role="${esc(selected.id)}">${window.DashboardExposureOperations?.roleOptions(selected.ops_role)||'<option value="">暂不纳入岗位分析</option>'}</select></div></div>
      <div class="channel-soft-note">岗位归属用于月度经营分析；调整名称或岗位不会影响已有曝光记录。</div>
    </div>
    ${channelDetailDisclosure('更多操作','启用状态与删除',`<div class="channel-soft-note">${selectedRefs ? `已有 ${selectedRefs} 条曝光记录，不可删除；可以停用并保留历史数据。` : '暂无曝光引用，可以直接删除。'}</div><div class="channel-detail-actions"><button class="toolbtn small" data-toggle-exp-ch="${esc(selected.id)}">${selected.active===false?'恢复启用':'停用'}</button><button class="btn danger small" data-del-exp-ch="${esc(selected.id)}">删除</button></div>`,{tone:'danger-zone'})}` : '<div class="channel-empty-state">请选择一个媒体渠道</div>';
  const breadcrumb = selected ? `<span>${esc(selectedRegion)}</span><span class="channel-breadcrumb-sep">›</span><span class="current" data-exp-breadcrumb-name>${esc(selected.name||selected.id)}</span>` : (focusRegionValue ? `<span>${esc(focusRegionValue)}</span><span class="channel-breadcrumb-sep">›</span><span class="current">暂无渠道</span>` : '<span class="current">请选择媒体渠道</span>');
  const issueHtml = status==='inactive' && mediaIssues.length ? `<div class="channel-orphan-panel media-issue-panel"><div class="channel-orphan-head">异常 / 停用 / 未分类媒体<span class="channel-mini-pill">${mediaIssues.length} 项</span></div><div class="channel-orphan-list">${mediaIssues.map(item=>`<button type="button" class="channel-orphan-item issue-${esc(item.kind)}" ${item.focusId?`data-exp-ch-focus="${esc(item.focusId)}"`:''}><span><span class="main">${esc(item.name)}</span><span class="meta">${esc(item.reason)} · ${esc(item.meta||'')}</span></span><span class="channel-mini-pill">${item.focusId?'查看':'需核对曝光明细'}</span></button>`).join('')}</div></div>` : '';

  sec.innerHTML = `<div class="media-channel-head media-hierarchy-head"><div><div class="media-channel-kicker">区域 → 媒体渠道</div><div class="media-channel-title"><span class="channel-dot" style="background:#0a84ff"></span><span>媒体曝光渠道</span><span class="channel-mini-pill">${activeCount} 个启用</span></div><div class="media-channel-sub">按区域浏览媒体渠道，右侧统一维护名称、类型、状态与曝光引用。</div></div><div class="media-channel-actions"><button class="btn small" data-add-exp-ch="domestic">+ 国内媒体</button><button class="btn ghost small" data-add-exp-ch="overseas">+ 国外媒体</button><button class="btn ghost small" data-add-exp-ch="external">+ 外部曝光</button></div></div>
  <div class="channel-dashboard media-hierarchy-dashboard">
    <div class="channel-overview media-channel-stats">
      <button type="button" class="channel-stat ${status==='all'&&!mediaUi.focusRegion?'active':''}" data-exp-media-stat="all"><b>${channels.length}</b><span>全部媒体</span><em>${status==='all'&&!mediaUi.focusRegion?'正在浏览':'点击查看'}</em></button>
      <button type="button" class="channel-stat ${mediaUi.focusRegion==='domestic'?'active':''}" data-exp-media-stat="domestic"><b>${domesticCount}</b><span>国内媒体</span><em>点击定位</em></button>
      <button type="button" class="channel-stat ${mediaUi.focusRegion==='overseas'?'active':''}" data-exp-media-stat="overseas"><b>${overseasCount}</b><span>国外媒体</span><em>点击定位</em></button>
      <button type="button" class="channel-stat ${mediaUi.focusRegion==='external'?'active':''}" data-exp-media-stat="external"><b>${externalCount}</b><span>外部曝光</span><em>点击定位</em></button>
      <button type="button" class="channel-stat ${status==='inactive'?'active':''}" data-exp-media-stat="inactive"><b>${mediaIssues.length}</b><span>异常/停用媒体</span><em>${status==='inactive'?'正在筛选':'点击查看'}</em></button>
    </div>
    <div class="channel-toolbar"><div class="fld"><label>搜索媒体渠道</label><input id="exp-media-search" value="${esc(mediaUi.q)}" placeholder="输入区域、名称、编码或类型"></div><div class="fld"><label>状态</label><select id="exp-media-status"><option value="all" ${status==='all'?'selected':''}>全部状态</option><option value="active" ${status==='active'?'selected':''}>只看启用</option><option value="inactive" ${status==='inactive'?'selected':''}>只看异常/停用</option></select></div><button type="button" class="toolbtn" data-exp-media-clear>清除筛选</button></div>
    <div class="channel-context-bar"><div><span class="channel-context-label">当前路径</span><div class="channel-breadcrumb">${breadcrumb}</div></div><span class="channel-context-help">选择左侧区域和渠道，右侧完成编辑与引用检查</span></div>
    ${issueHtml}
    <div class="channel-manager media-channel-manager"><div class="channel-tree-panel"><div class="channel-panel-head"><span class="title">层级浏览</span><span class="meta">区域 → 媒体渠道</span><span class="grow"></span><span class="channel-mini-pill">${visible.length} 项</span></div><div class="channel-tree media-channel-tree">${regionTree}</div></div><div class="channel-detail-panel"><div class="channel-panel-head"><span class="title">渠道详情</span><span class="meta">设置、状态与曝光引用</span></div><div class="channel-detail-body">${detailHtml}</div></div></div>
  </div>`;
  root.appendChild(sec);
  bindExposureChannelManager();
}

function bindExposureChannelManager(){
  const root = $('exp-channel-mgr');
  if(!root || root.dataset.bound === '1') return;
  root.dataset.bound = '1';
  // 名称/区域/类型 变更: 输入防抖后持久化
  const debounced = (fn, ms=200) => { let t=null; return (...a)=>{ clearTimeout(t); t=setTimeout(()=>fn(...a), ms); }; };
  const commitField = debounced(async(id, field, value)=>{
    const c = (state.data.exposure_channels||[]).find(x=>x.id===id);
    if(!c) return;
    if(c[field] === value) return;
    const before = clone(state.data);
    c[field] = value;
    if(field === 'region'){
      // 区域变了, 重新排 order 让国内在前
      state.data.exposure_channels.sort((a,b)=>(a.order||0)-(b.order||0));
      const ordered = EXPOSURE_REGIONS.flatMap(region=>state.data.exposure_channels.filter(x=>x.region===region).sort((a,b)=>(a.order||0)-(b.order||0)));
      const unclassified = state.data.exposure_channels.filter(x=>!EXPOSURE_REGIONS.includes(x.region)).sort((a,b)=>(a.order||0)-(b.order||0));
      let i=1; for(const x of [...ordered,...unclassified]) x.order=i++;
    }
    if(!await persistStateChange(before, '更新媒体曝光渠道', {failurePrefix:'媒体渠道保存失败'})) return;
    if(field === 'region') renderExposureChannelManager();
    renderExposureEntryControls();
    renderExposureDash();
    renderExposureList();
    renderFilters();
    renderSelects();
    toast('已保存');
  }, 200);
  root.addEventListener('input', e=>{
    const t = e.target;
    if(t.id === 'exp-media-search'){
      const caret = t.selectionStart || 0;
      const mediaUi = exposureMediaManagerUi();
      mediaUi.q = t.value;
      mediaUi.focusRegion = '';
      renderExposureChannelManager();
      requestAnimationFrame(()=>{ const input=$('exp-media-search'); if(input){ input.focus(); input.setSelectionRange(caret,caret); } });
    } else if(t.matches('[data-exp-ch-name]')){
      const id = t.dataset.expChName;
      const v = t.value.trim();
      if(!v){ toast('渠道名不能为空'); return; }
      root.querySelectorAll(`[data-exp-tree-name="${CSS.escape(id)}"]`).forEach(node=>{ node.textContent=v; });
      root.querySelector('[data-exp-detail-title]')?.replaceChildren(v);
      root.querySelector('[data-exp-breadcrumb-name]')?.replaceChildren(v);
      commitField(id, 'name', v);
    } else if(t.matches('[data-exp-ch-region]')){
      commitField(t.dataset.expChRegion, 'region', t.value);
    } else if(t.matches('[data-exp-ch-type]')){
      commitField(t.dataset.expChType, 'type', t.value);
    } else if(t.matches('[data-exp-ch-role]')){
      commitField(t.dataset.expChRole, 'ops_role', t.value);
    }
  });
  root.addEventListener('change', e=>{
    const t = e.target;
    if(t.id === 'exp-media-status'){
      exposureMediaManagerUi().status = t.value;
      exposureMediaManagerUi().focusRegion = '';
      renderExposureChannelManager();
    } else if(t.matches('[data-exp-ch-region]')){
      commitField(t.dataset.expChRegion, 'region', t.value);
    } else if(t.matches('[data-exp-ch-type]')){
      commitField(t.dataset.expChType, 'type', t.value);
    } else if(t.matches('[data-exp-ch-role]')){
      commitField(t.dataset.expChRole, 'ops_role', t.value);
    }
  });
  root.addEventListener('click', async e=>{
    const mediaStat = e.target.closest('[data-exp-media-stat]');
    if(mediaStat){
      const mediaUi = exposureMediaManagerUi();
      const mode = mediaStat.dataset.expMediaStat;
      mediaUi.q = '';
      if(mode === 'inactive'){
        mediaUi.status = 'inactive';
        mediaUi.focusRegion = '';
      }else{
        mediaUi.status = 'all';
        mediaUi.focusRegion = mode === 'domestic' || mode === 'overseas' || mode === 'external' ? mode : '';
        if(mode === 'domestic' || mode === 'overseas' || mode === 'external'){
          const region = mode === 'domestic' ? '国内' : mode === 'overseas' ? '国外' : '外部曝光';
          const first = (state.data.exposure_channels||[]).find(channel=>channel.region===region);
          mediaUi.collapsed[mode] = false;
          mediaUi.selectedId = first?.id || null;
        }
      }
      renderExposureChannelManager();
      if(mediaUi.focusRegion){
        requestAnimationFrame(()=>document.querySelector(`[data-exp-region-section="${CSS.escape(mediaUi.focusRegion)}"]`)?.scrollIntoView({behavior:'smooth',block:'center'}));
        const label = mode === 'domestic' ? '国内媒体' : mode === 'overseas' ? '国外媒体' : '外部曝光';
        const region = mode === 'domestic' ? '国内' : mode === 'overseas' ? '国外' : '外部曝光';
        const hasChannel = (state.data.exposure_channels||[]).some(channel=>channel.region===region);
        toast(hasChannel ? `已定位到${label}` : `${label}暂无渠道,可点击上方新增`);
      }
      return;
    }
    const regionToggle = e.target.closest('[data-exp-region-toggle]');
    if(regionToggle){
      const mediaUi = exposureMediaManagerUi();
      const key = regionToggle.dataset.expRegionToggle;
      mediaUi.collapsed[key] = mediaUi.collapsed[key] !== false ? false : true;
      renderExposureChannelManager();
      return;
    }
    const mediaSelect = e.target.closest('[data-exp-select]');
    if(mediaSelect){
      const mediaUi = exposureMediaManagerUi();
      mediaUi.selectedId = mediaSelect.dataset.expSelect;
      renderExposureChannelManager();
      return;
    }
    if(e.target.closest('[data-exp-media-clear]')){
      const mediaUi = exposureMediaManagerUi();
      mediaUi.q = '';
      mediaUi.status = 'all';
      mediaUi.focusRegion = '';
      renderExposureChannelManager();
      return;
    }
    const focus = e.target.closest('[data-exp-ch-focus]');
    if(focus){
      const channel = (state.data.exposure_channels||[]).find(item=>item.id===focus.dataset.expChFocus);
      if(channel){
        const mediaUi = exposureMediaManagerUi();
        mediaUi.selectedId = channel.id;
        mediaUi.collapsed[exposureRegionClass(channel.region)] = false;
        renderExposureChannelManager();
      }
      return;
    }
    // 新增
    const add = e.target.closest('[data-add-exp-ch]');
    if(add){
      const before = clone(state.data), beforeUi = clone(exposureMediaManagerUi());
      const region = add.dataset.addExpCh === 'overseas' ? '国外' : add.dataset.addExpCh === 'external' ? '外部曝光' : '国内';
      const baseId = region === '国外' ? 'CH-EN' : region === '外部曝光' ? 'CH-EXT' : 'CH-CN';
      const usedIds = new Set((state.data.exposure_channels||[]).map(c=>c.id));
      const slug = region==='国外' ? 'NEW-EN' : region==='外部曝光' ? 'NEW-EXT' : 'NEW-CN';
      let i=1, id=''; do { id = `${baseId}-${slug}${String(i).padStart(2,'0')}`; i++; } while(usedIds.has(id));
      const cur = state.data.exposure_channels = Array.isArray(state.data.exposure_channels) ? state.data.exposure_channels : [];
      const baseName = region==='国外' ? '新国外媒体' : region==='外部曝光' ? '新外部曝光渠道' : '新国内媒体';
      const usedNames = new Set(cur.map(c=>String(c.name || '').trim()));
      let name = baseName, nameIndex = 2;
      while(usedNames.has(name)) name = `${baseName}${nameIndex++}`;
      const order = (cur.reduce((m,c)=>Math.max(m, c.order||0), 0)) + 1;
      cur.push({ id, name, region, type: '图文', ops_role: region==='国外'?'overseas':'', active: true, order });
      cur.sort((a,b)=>(a.order||0)-(b.order||0));
      const mediaUi = exposureMediaManagerUi();
      mediaUi.selectedId = id;
      mediaUi.q = '';
      mediaUi.status = 'all';
      mediaUi.focusRegion = exposureRegionClass(region);
      mediaUi.collapsed[exposureRegionClass(region)] = false;
      if(!await persistStateChange(before, '新增媒体曝光渠道', {failurePrefix:'媒体渠道新增失败',onRollback:()=>{channelManagerUi().media=beforeUi;}})) return;
      renderExposureChannelManager();
      renderExposureEntryControls();
      renderExposureDash();
      renderExposureList();
      renderFilters();
      renderSelects();
      requestAnimationFrame(()=>{
        const input = document.querySelector(`[data-exp-ch-name="${CSS.escape(id)}"]`);
        if(input){ input.focus(); input.select(); }
      });
      toast(`已新增「${name}」,请在右侧修改名称与类型`);
      return;
    }
    const addContent = e.target.closest('[data-exp-add-content]');
    if(addContent){
      const channel = (state.data.exposure_channels||[]).find(c=>c.id===addContent.dataset.expAddContent);
      if(!channel){ toast('未找到该媒体渠道'); return; }
      showView('entry-exp');
      window.setEntryWorkspaceMode?.('entry-exp','editor');
      $('ex-region').value = EXPOSURE_REGIONS.includes(channel.region) ? channel.region : '国内';
      renderExposureEntryControls();
      $('ex-channel').value = channel.id;
      if(channel.type && [...$('ex-type').options].some(option=>option.value===channel.type)) $('ex-type').value = channel.type;
      requestAnimationFrame(()=>$('ex-date')?.focus());
      toast(`已带入「${channel.name}」,请填写曝光内容`);
      return;
    }
    // 启停
    const t = e.target.closest('[data-toggle-exp-ch]');
    if(t){
      const c = (state.data.exposure_channels||[]).find(x=>x.id===t.dataset.toggleExpCh); if(!c) return;
      const refCount = state.data.exposures.filter(x=>x.channel_id===c.id).length;
      if(c.active !== false && refCount > 0 && !confirm(`「${c.name}」 仍有 ${refCount} 条曝光记录, 停用后新数据无法录入, 历史数据保留。继续?`)) return;
      const before = clone(state.data);
      c.active = c.active === false ? true : false;
      if(!await persistStateChange(before, c.active?'启用媒体曝光渠道':'停用媒体曝光渠道', {failurePrefix:'媒体渠道状态保存失败'})) return;
      renderExposureChannelManager();
      renderExposureEntryControls();
      renderExposureDash();
      renderExposureList();
      toast(c.active ? `已启用 ${c.name}` : `已停用 ${c.name}`);
      return;
    }
    // 删除
    const d = e.target.closest('[data-del-exp-ch]');
    if(d){
      const c = (state.data.exposure_channels||[]).find(x=>x.id===d.dataset.delExpCh); if(!c) return;
      const refCount = state.data.exposures.filter(x=>x.channel_id===c.id).length;
      if(refCount > 0){
        toast(`「${c.name}」仍有 ${refCount} 条曝光记录,不能删除;如暂不使用请点停用`);
        return;
      }
      if(!confirm(`确定删除渠道「${c.name}」? 该渠道无任何曝光数据, 删除后不可恢复。`)) return;
      const before = clone(state.data), beforeUi = clone(exposureMediaManagerUi());
      state.data.exposure_channels = state.data.exposure_channels.filter(x=>x.id !== c.id);
      if(exposureMediaManagerUi().selectedId === c.id) exposureMediaManagerUi().selectedId = null;
      if(!await persistStateChange(before, '删除媒体曝光渠道', {failurePrefix:'媒体渠道删除失败',onRollback:()=>{channelManagerUi().media=beforeUi;}})) return;
      renderExposureChannelManager();
      renderExposureEntryControls();
      renderExposureDash();
      renderExposureList();
      renderFilters();
      renderSelects();
      toast('已更新');
      return;
    }
  });
}


const EVENT_STATUSES = ['已收集','待评估','建议参与','待审批','已立项','已报名','筹备中','执行中','待复盘','已完成','不参与','已取消'];
const EVENT_TYPES = ['展会','峰会','沙龙','论坛','直播','对接会','联合营销','其他'];
const EVENT_PARTICIPATION_OPTIONS = ['不参与','参会','办展','赞助','线索收集','合展','线上'];
function eventToday(){ return new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}); }
function eventScore(ev){
  const s=ev?.scores||{}, vals=['match','lead','brand','resource','cost'].map(k=>n(s[k]));
  if(vals.every(v=>v==null)) return null;
  return Math.round((vals[0]||0)*.35+(vals[1]||0)*.25+(vals[2]||0)*.15+(vals[3]||0)*.15+(vals[4]||0)*.1);
}
function eventStatusClass(s){ if(['已立项','已报名','筹备中','执行中','已完成'].includes(s)) return 'active'; if(['待评估','建议参与','待审批','待复盘'].includes(s)) return 'pending'; if(['不参与','已取消'].includes(s)) return 'rejected'; return ''; }
function eventChannelLabel(code){ const a=state.data.activities.find(x=>x.code===code), m=maps(); if(!a) return code; return [m.t1[m.t2[a.tier2_id]?.tier1_id]?.name,m.t2[a.tier2_id]?.name,a.name].filter(Boolean).join(' › '); }
function eventTaskRows(){
  const rows=[];
  (state.data.event_library||[]).forEach(ev=>{
    (ev.tasks||[]).forEach(task=>rows.push({id:task.id,eventId:ev.id,eventName:ev.name,title:task.title||'未命名任务',due_date:task.due_date||'',owner:task.owner||ev.owner||'',priority:task.priority||'medium',status:task.status||'todo',note:task.note||'',kind:'task',manual:true}));
    const closed=['已完成','不参与','已取消'].includes(ev.status);
    if(!closed&&ev.registration_deadline) rows.push({id:`deadline-${ev.id}`,eventId:ev.id,eventName:ev.name,title:'完成活动报名/参展确认',due_date:ev.registration_deadline,owner:ev.owner||'',priority:'high',status:'todo',note:'由报名截止日期自动生成',kind:'deadline',manual:false});
    const taskTitles=new Set((ev.tasks||[]).map(x=>String(x.title||'').trim()));
    if(!closed&&ev.next_action&&!taskTitles.has(String(ev.next_action).trim())) rows.push({id:`next-${ev.id}`,eventId:ev.id,eventName:ev.name,title:ev.next_action,due_date:ev.registration_deadline||ev.start_date||'',owner:ev.owner||'',priority:'medium',status:'todo',note:'由活动下一步动作自动生成',kind:'next',manual:false});
  });
  return rows;
}
function eventTaskIsOverdue(task){ return task.status!=='done'&&task.due_date&&task.due_date<eventToday(); }
function setEventLibrarySection(section){
  state.eventUi.section=['overview','list','calendar','tasks'].includes(section)?section:'overview';
  document.querySelectorAll('[data-event-section]').forEach(x=>x.classList.toggle('active',x.dataset.eventSection===state.eventUi.section));
  document.querySelectorAll('[data-event-section-panel]').forEach(x=>x.classList.toggle('active',x.dataset.eventSectionPanel===state.eventUi.section));
}
function eventStarButtonHtml(ev,context='list'){
  const active=ev?.starred===true, label=active?'取消星标':'设为星标';
  return `<button type="button" class="event-star-btn ${active?'active':''}" data-event-star="${esc(ev.id)}" aria-label="${label}：${esc(ev.name||'活动')}" aria-pressed="${active?'true':'false'}" title="${label}">${active?'★':'☆'}</button>`;
}
async function toggleEventStar(id){
  const ev=(state.data.event_library||[]).find(x=>x.id===id); if(!ev)return;
  const activeTab=$('event-detail-body')?.querySelector('[data-event-tab].active')?.dataset.eventTab||'overview';
  const before=clone(state.data);ev.starred=!ev.starred; ev.updated_at=new Date().toISOString();
  if(!await persistStateChange(before,ev.starred?'星标活动':'取消活动星标',{failurePrefix:'活动星标保存失败'}))return;
  renderEventLibrary();
  if($('event-detail-modal')?.classList.contains('show')&&state.eventUi.openId===id){openEventDetail(id);requestAnimationFrame(()=>$('event-detail-body')?.querySelector(`[data-event-tab="${activeTab}"]`)?.click());}
  toast(ev.starred?'星标活动已保存':'取消星标已保存');
}
async function deleteEventLibraryItem(id){
  const events=state.data.event_library||[], index=events.findIndex(x=>x.id===id); if(index<0)return;
  const ev=events[index], taskCount=(ev.tasks||[]).length, channelCount=(ev.channel_codes||[]).length;
  const detail=[taskCount?`将同时移除 ${taskCount} 条活动筹备任务`:'没有关联的筹备任务',channelCount?`已关联 ${channelCount} 个市场渠道，但渠道执行数据不会删除`:'没有关联市场渠道'].join('\n');
  if(!confirm(`确认删除活动档案「${ev.name||'未命名活动'}」？\n\n${detail}\n\n删除后将从活动库和活动日历中移除；保存时会自动生成系统备份。`)) return;
  const before=clone(state.data);events.splice(index,1);
  if(!await persistStateChange(before,'删除活动档案',{failurePrefix:'活动档案删除失败'}))return;
  if(state.eventUi.taskEvent===id)state.eventUi.taskEvent='all'; state.eventUi.openId=null;
  $('event-detail-modal').classList.remove('show'); renderAll(); toast('活动档案已删除');
}
function renderEventOverview(all,tasks){
  const today=eventToday(), upcoming=all.filter(ev=>(ev.end_date||ev.start_date||'')>=today).sort((a,b)=>String(a.start_date||'9999').localeCompare(String(b.start_date||'9999'))).slice(0,6);
  $('event-overview-upcoming').innerHTML=upcoming.map(ev=>`<div class="event-overview-item" data-event-open="${esc(ev.id)}"><div class="event-overview-date">${esc((ev.start_date||'').slice(5).replace('-','/'))}</div><div><div class="event-overview-titleline">${eventStarButtonHtml(ev,'overview')}<b>${esc(ev.name)}</b></div><small>${esc(ev.city||ev.format||'未填写地点')} · ${esc(ev.organizer||'未填写主办方')}</small></div><span class="event-status ${eventStatusClass(ev.status)}">${esc(ev.status||'已收集')}</span></div>`).join('')||'<div class="event-overview-empty">暂无即将开始的活动</div>';
  const urgent=tasks.filter(x=>x.status!=='done').sort((a,b)=>String(a.due_date||'9999').localeCompare(String(b.due_date||'9999'))).slice(0,6);
  $('event-overview-tasks').innerHTML=urgent.map(task=>`<div class="event-overview-item" data-event-task-open="${esc(task.eventId)}"><div class="event-overview-date" style="color:${eventTaskIsOverdue(task)?'var(--c-bad)':'var(--c-primary)'}">${esc(task.due_date?task.due_date.slice(5).replace('-','/'):'待定')}</div><div><b>${esc(task.title)}</b><small>${esc(task.eventName)} · ${esc(task.owner||'未分配')}</small></div><span class="event-priority ${esc(task.priority)}">${task.priority==='high'?'高':task.priority==='low'?'低':'中'}</span></div>`).join('')||'<div class="event-overview-empty">暂无未完成事项</div>';
  const flow=[['收集评估',['已收集','待评估']],['推荐审批',['建议参与','待审批']],['立项筹备',['已立项','已报名','筹备中']],['执行复盘',['执行中','待复盘']],['完成归档',['已完成']]];
  $('event-workflow').innerHTML=flow.map(([label,statuses])=>`<button class="event-workflow-step" data-event-flow="${esc(statuses.join('|'))}"><b>${all.filter(ev=>statuses.includes(ev.status)).length}</b><span>${label}</span></button>`).join('');
}
function renderEventCalendar(all){
  const ui=state.eventUi, today=eventToday();
  if(!/^\d{4}-\d{2}$/.test(ui.calendarMonth||'')) ui.calendarMonth=today.slice(0,7);
  const [year,month]=ui.calendarMonth.split('-').map(Number), first=new Date(Date.UTC(year,month-1,1)), gridStart=new Date(first); gridStart.setUTCDate(1-first.getUTCDay());
  $('event-calendar-title').textContent=`${year}年${month}月`;
  const items={}; const add=(date,item)=>{ if(date) (items[date]||(items[date]=[])).push(item); };
  all.forEach(ev=>{ add(ev.start_date,{label:ev.name,type:'start',eventId:ev.id,starred:!!ev.starred}); if(ev.end_date&&ev.end_date!==ev.start_date)add(ev.end_date,{label:`结束 · ${ev.name}`,type:'end',eventId:ev.id,starred:!!ev.starred}); if(ev.registration_deadline)add(ev.registration_deadline,{label:`报名截止 · ${ev.name}`,type:'deadline',eventId:ev.id,starred:!!ev.starred}); (ev.tasks||[]).filter(t=>t.status!=='done').forEach(t=>add(t.due_date,{label:`任务 · ${t.title||'未命名'}`,type:'task',eventId:ev.id,taskId:t.id,starred:!!ev.starred})); });
  Object.values(items).forEach(dayItems=>dayItems.sort((a,b)=>({start:0,end:1,deadline:2,task:3}[a.type]??9)-({start:0,end:1,deadline:2,task:3}[b.type]??9)||String(a.label).localeCompare(String(b.label),'zh')));
  const monthItems=Object.entries(items).filter(([date])=>date.slice(0,7)===ui.calendarMonth).flatMap(([,rows])=>rows), monthEvents=new Set(monthItems.map(x=>x.eventId)).size, monthAlerts=monthItems.filter(x=>x.type==='deadline'||x.type==='task').length;
  const summary=$('event-calendar-summary');if(summary)summary.innerHTML=`<strong>${monthEvents}</strong> 场活动 <i></i> <strong>${monthAlerts}</strong> 个截止提醒`;
  let html=['日','一','二','三','四','五','六'].map((x,index)=>`<div class="event-calendar-weekday ${index===0||index===6?'weekend':''}" role="columnheader">周${x}</div>`).join('');
  for(let i=0;i<42;i++){
    const d=new Date(gridStart);d.setUTCDate(gridStart.getUTCDate()+i);
    const key=d.toISOString().slice(0,10),dayItems=items[key]||[],outside=d.getUTCMonth()!==month-1,weekend=d.getUTCDay()===0||d.getUTCDay()===6;
    const classes=['event-calendar-day',outside?'outside':'',key===today?'today':'',weekend?'weekend':'',dayItems.length?'has-items':''].filter(Boolean).join(' ');
    const chips=dayItems.slice(0,4).map(x=>`<button class="event-calendar-chip ${x.type}" data-event-calendar-open="${esc(x.eventId)}" title="${esc(x.label)}" aria-label="${esc(key+' '+x.label)}"><span class="event-calendar-chip-dot"></span>${x.starred?'<span class="event-calendar-star" aria-hidden="true">★</span>':''}<span class="event-calendar-chip-label">${esc(x.label)}</span></button>`).join('');
    html+=`<div class="${classes}" role="gridcell" aria-label="${esc(`${year}年${d.getUTCMonth()+1}月${d.getUTCDate()}日，${dayItems.length}项安排`)}" data-calendar-date="${key}"><div class="event-calendar-number"><span>${d.getUTCDate()}</span>${key===today?'<small>今天</small>':''}</div>${chips}${dayItems.length>4?`<div class="event-calendar-more">+${dayItems.length-4} 项安排</div>`:''}</div>`;
  }
  $('event-calendar-grid').innerHTML=html;
}
function renderEventTasks(tasks,all){
  const ui=state.eventUi, today=eventToday(), in7=new Date(today+'T00:00:00Z'); in7.setUTCDate(in7.getUTCDate()+7); const end7=in7.toISOString().slice(0,10);
  const open=tasks.filter(x=>x.status!=='done'), metrics=[['未完成',open.length],['已逾期',open.filter(eventTaskIsOverdue).length],['未来7天',open.filter(x=>x.due_date>=today&&x.due_date<=end7).length],['已完成',tasks.filter(x=>x.status==='done').length]];
  $('event-task-kpis').innerHTML=metrics.map(([label,val])=>`<div class="event-task-kpi"><b>${val}</b><span>${label}</span></div>`).join(''); $('event-task-nav-count').textContent=open.length;
  const owners=[...new Set(tasks.map(x=>x.owner).filter(Boolean))].sort(), owner=$('event-task-owner'), event=$('event-task-event');
  owner.innerHTML='<option value="all">全部负责人</option>'+owners.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join(''); owner.value=owners.includes(ui.taskOwner)?ui.taskOwner:'all';
  event.innerHTML='<option value="all">全部活动</option>'+all.slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'zh')).map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join(''); event.value=all.some(x=>x.id===ui.taskEvent)?ui.taskEvent:'all';
  let rows=tasks.filter(task=>{ const hay=`${task.title} ${task.eventName}`.toLowerCase(); if(ui.taskQ&&!hay.includes(ui.taskQ.toLowerCase()))return false; if(ui.taskOwner!=='all'&&task.owner!==ui.taskOwner)return false; if(ui.taskEvent!=='all'&&task.eventId!==ui.taskEvent)return false; if(ui.taskStatus==='open'&&task.status==='done')return false; if(ui.taskStatus==='done'&&task.status!=='done')return false; if(ui.taskStatus==='overdue'&&!eventTaskIsOverdue(task))return false; return true; }).sort((a,b)=>(a.status==='done')-(b.status==='done')||String(a.due_date||'9999').localeCompare(String(b.due_date||'9999')));
  $('event-task-count').textContent=`${rows.length} / ${tasks.length} 条`;
  $('event-task-list').innerHTML=`<thead><tr><th>完成</th><th>任务</th><th>活动</th><th>截止日期</th><th>负责人</th><th>优先级</th><th>状态</th><th>操作</th></tr></thead><tbody>${rows.map(task=>`<tr class="${task.status==='done'?'is-done':''} ${eventTaskIsOverdue(task)?'is-overdue':''}"><td>${task.manual?`<input class="event-task-check" type="checkbox" data-event-task-toggle="${esc(task.id)}" data-event-id="${esc(task.eventId)}" ${task.status==='done'?'checked':''}>`:'—'}</td><td><div class="event-task-title">${esc(task.title)}<span class="event-task-kind">${task.kind==='deadline'?'自动提醒':task.kind==='next'?'下一步':'任务'}</span></div><div class="event-meta">${esc(task.note||'')}</div></td><td>${esc(task.eventName)}</td><td>${esc(task.due_date||'待定')}${eventTaskIsOverdue(task)?'<div class="event-meta" style="color:var(--c-bad)">已逾期</div>':''}</td><td>${esc(task.owner||'-')}</td><td><span class="event-priority ${esc(task.priority)}">${task.priority==='high'?'高':task.priority==='low'?'低':'中'}</span></td><td>${task.status==='done'?'已完成':task.status==='doing'?'进行中':'待处理'}</td><td><button class="toolbtn small" data-event-task-open="${esc(task.eventId)}">查看活动</button></td></tr>`).join('')}</tbody>`;
  if(!rows.length) $('event-task-list').innerHTML='<tbody><tr><td><div class="eventlib-empty"><b>当前没有符合条件的待办</b>可在活动编辑页新增筹备任务。</div></td></tr></tbody>';
}
function eventRangeAnchorMonth(){
  return eventToday().slice(0,7);
}
function eventLibraryYears(){
  const year = new Date().getFullYear();
  return [String(year), String(year - 1)];
}
function eventLibrarySelectedYear(ui=state.eventUi){
  if(ui.rangeMode==='year')return String(new Date().getFullYear());
  const start=String(ui.rangeStart||''),end=String(ui.rangeEnd||''),match=start.match(/^(\d{4})-01$/);
  return ui.rangeMode==='custom'&&match&&end===`${match[1]}-12`?match[1]:'';
}
function syncEventLibraryYearControl(){
  const ui=state.eventUi,select=$('evl-range-mode');if(!select)return;
  const years=eventLibraryYears(),selected=eventLibrarySelectedYear(ui);
  if(!selected && !['year','previous_year','custom'].includes(ui.rangeMode)){ui.rangeMode='year';ui.rangeStart='';ui.rangeEnd='';}
  select.innerHTML=years.map((year,index)=>`<option value="${index?'previous_year':'year'}">${year}年全年</option>`).join('')+'<option value="custom">自定义</option>';
  select.value=ui.rangeMode==='custom'?'custom':(ui.rangeMode==='previous_year'?'previous_year':'year');
}
function bindEventLibraryYearControl(){
  const select=$('evl-range-mode');if(!select)return;
  select.addEventListener('change',()=>{const mode=select.value;if(mode==='custom'){const previous=resolvedRangeState(state.eventUi);Object.assign(state.eventUi,{rangeMode:'custom',rangeStart:previous.start,rangeEnd:previous.end});}else Object.assign(state.eventUi,{rangeMode:mode,rangeStart:'',rangeEnd:''});state.eventUi.quick='all';state.eventUi.flowStatuses=[];renderEventLibrary();});
}
function eventMonthRangeOK(ev, ui=state.eventUi){
  const range=resolvedRangeState(ui), rawStart=String(ev?.start_date||ev?.end_date||'').slice(0,7), rawEnd=String(ev?.end_date||ev?.start_date||'').slice(0,7);
  if(!range.start&&!range.end) return true;
  if(!validMonthKey(rawStart)&&!validMonthKey(rawEnd)) return false;
  const first=validMonthKey(rawStart)?rawStart:rawEnd, last=validMonthKey(rawEnd)?rawEnd:rawStart, eventStart=first<=last?first:last, eventEnd=first<=last?last:first;
  return (!range.start||eventEnd>=range.start)&&(!range.end||eventStart<=range.end);
}
function renderEventLibrary(){
  if(!$('event-list')) return;
  const all=state.data.event_library||[], ui=state.eventUi||{}, today=eventToday(), until30=new Date(today+'T00:00:00'); until30.setDate(until30.getDate()+30); const end30=until30.toISOString().slice(0,10), tasks=eventTaskRows(), starredCount=all.filter(ev=>ev.starred).length;
  syncEventLibraryYearControl();
  const metrics=[['all','活动库总数',all.length],['30','未来30天',all.filter(e=>e.start_date>=today&&e.start_date<=end30).length],['evaluate','待评估',all.filter(e=>['已收集','待评估'].includes(e.status)).length],['approved','已立项',all.filter(e=>['已立项','已报名'].includes(e.status)).length],['preparing','筹备中',all.filter(e=>e.status==='筹备中').length],['review','待复盘',all.filter(e=>e.status==='待复盘').length]];
  $('eventlib-kpis').innerHTML=metrics.map(([key,label,val])=>`<button class="eventlib-kpi ${ui.quick===key?'active':''}" data-event-quick="${key}"><b>${val}</b><span>${label}</span></button>`).join('');
  const syncSel=(id,items,current)=>{ const el=$(id); if(!el)return; const prev=current||el.value||'all'; el.innerHTML='<option value="all">全部</option>'+items.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join(''); el.value=items.includes(prev)?prev:'all'; };
  syncSel('ef-type',EVENT_TYPES,ui.type); syncSel('ef-status',EVENT_STATUSES,ui.status);
  const starFilter=$('event-star-filter'); if(starFilter){starFilter.classList.toggle('active',!!ui.starredOnly);starFilter.textContent=ui.starredOnly?'★':'☆';starFilter.setAttribute('aria-pressed',ui.starredOnly?'true':'false');starFilter.setAttribute('aria-label',ui.starredOnly?'显示全部活动':`仅显示星标活动，共${starredCount}条`);starFilter.title=ui.starredOnly?'显示全部活动':`仅显示星标活动（${starredCount}）`;}
  ui.sortDir=ui.sortDir==='asc'?'asc':'desc';
  const eventDateCompare=(a,b)=>{ const ad=String(a.start_date||''),bd=String(b.start_date||''); if(!ad&&!bd)return String(b.updated_at||'').localeCompare(String(a.updated_at||'')); if(!ad)return 1;if(!bd)return -1;const order=ad.localeCompare(bd);return (ui.sortDir==='asc'?order:-order)||String(b.updated_at||'').localeCompare(String(a.updated_at||'')); };
  let rows=all.filter(ev=>{ const hay=[ev.name,ev.brand,ev.organizer,ev.city,ev.venue].join(' ').toLowerCase(); if(ui.q&&!hay.includes(ui.q.toLowerCase()))return false; if(ui.starredOnly&&!ev.starred)return false; if(!eventMonthRangeOK(ev,ui))return false; if(ui.type!=='all'&&ev.type!==ui.type)return false; if(ui.status!=='all'&&ev.status!==ui.status)return false; if(ui.grade!=='all'&&ev.grade!==ui.grade)return false; if(ui.flowStatuses?.length&&!ui.flowStatuses.includes(ev.status))return false; if(ui.quick==='30'&&!(ev.start_date>=today&&ev.start_date<=end30))return false; if(ui.quick==='evaluate'&&!['已收集','待评估'].includes(ev.status))return false; if(ui.quick==='approved'&&!['已立项','已报名'].includes(ev.status))return false; if(ui.quick==='preparing'&&ev.status!=='筹备中')return false; if(ui.quick==='review'&&ev.status!=='待复盘')return false; return true; }).sort(eventDateCompare);
  const allowedLimits=['5','10','20','50','all'];ui.listLimit=allowedLimits.includes(String(ui.listLimit))?String(ui.listLimit):'5';
  const limitEl=$('event-list-limit');if(limitEl)limitEl.value=ui.listLimit;
  const visibleRows=ui.listLimit==='all'?rows:rows.slice(0,Number(ui.listLimit));
  $('event-count').textContent=`显示 ${visibleRows.length} / 筛选 ${rows.length} / 全部 ${all.length}`;
  $('event-list').innerHTML=`<thead><tr><th class="event-star-col" aria-label="星标">★</th><th>活动名称</th><th aria-sort="${ui.sortDir==='asc'?'ascending':'descending'}"><button class="event-sort-button" type="button" data-event-sort="date" data-sort-dir="${ui.sortDir}" aria-label="日期，当前${ui.sortDir==='asc'?'正序':'倒序'}，点击切换为${ui.sortDir==='asc'?'倒序':'正序'}"><span>日期</span><span class="event-sort-arrow" aria-hidden="true">${ui.sortDir==='asc'?'↑':'↓'}</span></button></th><th>城市/平台</th><th>类型</th><th>主办方</th><th>综合评分</th><th>预估费用</th><th>内部状态</th><th>负责人</th><th>关联渠道</th><th>操作</th></tr></thead><tbody>${visibleRows.map(ev=>`<tr class="${ev.starred?'event-row-starred':''}" data-event-row="${esc(ev.id)}"><td class="event-star-col">${eventStarButtonHtml(ev)}</td><td><div class="event-name">${esc(ev.name)}</div><div class="event-meta">${esc(ev.edition||ev.brand||'未填写届次')}</div></td><td>${esc(ev.start_date||'-')}${ev.end_date&&ev.end_date!==ev.start_date?`<div class="event-meta">至 ${esc(ev.end_date)}</div>`:''}</td><td>${esc(ev.city||'-')}<div class="event-meta">${esc(ev.venue||'')}</div></td><td>${esc(ev.type||'-')}<div class="event-meta">${esc(ev.format||'')}</div></td><td>${esc(ev.organizer||'-')}</td><td>${eventScore(ev)==null?'-':`<span class="event-score">${eventScore(ev)} <small>/100</small></span>`}<div class="event-meta">${esc(ev.grade?ev.grade+'级':'未评级')} ${esc(ev.recommend||'')}</div></td><td>${ev.estimated_budget!=null?'¥'+fmtMoneyFull(ev.estimated_budget):'-'}</td><td><span class="event-status ${eventStatusClass(ev.status)}">${esc(ev.status||'已收集')}</span></td><td>${esc(ev.owner||'-')}</td><td>${(ev.channel_codes||[]).length}<div class="event-meta">${esc((ev.channel_codes||[]).slice(0,1).map(eventChannelLabel).join(''))}</div></td><td><button class="toolbtn small" data-event-open="${esc(ev.id)}">查看</button></td></tr>`).join('')}</tbody>`;
  if(!rows.length) $('event-list').innerHTML=`<tbody><tr><td><div class="eventlib-empty"><b>${all.length?'没有符合筛选的活动':'活动库还是空的'}</b>${all.length?'调整筛选条件后再看':'点击“新增活动”建立第一份活动档案，不会影响现有市场渠道数据。'}</div></td></tr></tbody>`;
  renderEventOverview(all,tasks); renderEventCalendar(all); renderEventTasks(tasks,all); setEventLibrarySection(ui.section);
}
function eventEditorValue(id,v){ if($(id)) $(id).value=v==null?'':v; }
function renderEventChannelChecks(selected=[]){ const m=maps(), list=state.data.activities.filter(a=>!isActivityLeaf(a)).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))); $('ev-channel-checks').innerHTML=list.map(a=>`<label class="event-channel-check"><input type="checkbox" value="${esc(a.code)}" ${selected.includes(a.code)?'checked':''}>${esc(eventChannelLabel(a.code))}</label>`).join('')||'<span class="dim">暂无可关联的三级市场渠道</span>'; }
function eventHistoryChannelOptions(selected=''){
  const drafts=window.eventChannelPicker?.draftChannels?.()||[];
  const tier3=[...state.data.activities.filter(a=>!isActivityLeaf(a)),...drafts];
  const choices=[...tier3.map(a=>a.code),...(state.data.channels.tier4||[]).map(x=>`T4:${x.id}`)];
  const unique=[...new Set(choices.filter(Boolean))].sort((a,b)=>eventChannelLabel(a).localeCompare(eventChannelLabel(b),'zh-CN'));
  return '<option value="">暂不关联</option>'+unique.map(code=>`<option value="${esc(code)}" ${code===selected?'selected':''}>${esc(eventChannelLabel(code))}</option>`).join('');
}
const EVENT_FILE_MAX_BYTES=3*1024*1024;
function eventFilesTotalMaxBytes(){ return window.DASHBOARD_CLOUD?8*1024*1024:3*1024*1024; }
function eventFileExtension(name){ return String(name||'').split('.').pop().toLowerCase(); }
function eventFileSize(bytes){ const value=Number(bytes)||0; return value>=1024*1024?`${(value/1024/1024).toFixed(value>=10*1024*1024?0:1)} MB`:`${Math.max(1,Math.round(value/1024))} KB`; }
function eventFileAllowed(file){ return ['pdf','jpg','jpeg','png','webp','docx','xlsx','csv','zip'].includes(eventFileExtension(file?.name)); }
function renderEventFileDraft(){
  const list=$('ev-file-list'), status=$('ev-file-status'); if(!list||!status)return;
  const files=state.eventFileDraft||[], total=files.reduce((sum,file)=>sum+(Number(file.size)||0),0);
  status.textContent=files.length?`${files.length} 个附件 · ${eventFileSize(total)} / ${eventFileSize(eventFilesTotalMaxBytes())}`:'尚未上传附件';
  list.innerHTML=files.length?files.map(file=>`<div class="event-file-item"><span class="event-file-icon">${esc(eventFileExtension(file.name)||'FILE')}</span><div class="event-file-meta"><b title="${esc(file.name)}">${esc(file.name)}</b><span>${eventFileSize(file.size)} · ${file.storage_path?'云端文件':esc(file.uploaded_at?String(file.uploaded_at).slice(0,10):'待保存')}</span></div><div class="event-file-actions">${eventFileDownloadAction(file)}<button class="toolbtn danger small" type="button" data-ev-file-delete="${esc(file.id)}">删除</button></div></div>`).join(''):'<div class="event-file-empty">本地附件随档案保存；云端附件将存入独立私有空间。</div>';
}
function eventFileDownloadAction(file){ return file?.data_url?`<a class="toolbtn small" href="${esc(file.data_url)}" download="${esc(file.name)}">下载</a>`:`<button class="toolbtn small" type="button" data-event-file-download="${esc(file.id)}">下载</button>`; }
async function downloadEventFileById(id){
  const files=[...(state.eventFileDraft||[]),...((state.data.event_library||[]).flatMap(ev=>ev.files||[]))], file=files.find(x=>x.id===id);
  if(!file)return toast('未找到附件');
  try{ if(file.data_url){const a=document.createElement('a');a.href=file.data_url;a.download=file.name||'附件';a.click();return;} await window.DashboardCloudFiles?.download(file); }
  catch(error){toast(`附件下载失败：${error.message||error}`);}
}
function readEventFile(file){ return new Promise((resolve,reject)=>{ const reader=new FileReader(); reader.onload=()=>resolve(reader.result); reader.onerror=()=>reject(reader.error||new Error('文件读取失败')); reader.readAsDataURL(file); }); }
async function addEventFiles(fileList){
  const incoming=[...(fileList||[])]; if(!incoming.length)return;
  const accepted=[], rejected=[]; let total=(state.eventFileDraft||[]).reduce((sum,file)=>sum+(Number(file.size)||0),0);
  for(const file of incoming){
    if(!eventFileAllowed(file)){rejected.push(`${file.name}：格式不支持`);continue;}
    if(file.size>EVENT_FILE_MAX_BYTES){rejected.push(`${file.name}：超过 3MB`);continue;}
    if((state.eventFileDraft||[]).some(x=>x.name===file.name&&Number(x.size)===file.size)){rejected.push(`${file.name}：已存在`);continue;}
    if(total+file.size>eventFilesTotalMaxBytes()){rejected.push(`${file.name}：加入后超过${window.DASHBOARD_CLOUD?'云端 8MB':'本地 3MB'}`);continue;}
    accepted.push(file); total+=file.size;
  }
  if(accepted.length){
    $('ev-file-status').textContent=`正在读取 ${accepted.length} 个附件…`;
    try{
      for(const file of accepted){ state.eventFileDraft.push({id:safeId('EVF'),name:file.name,type:file.type||'application/octet-stream',size:file.size,uploaded_at:new Date().toISOString(),data_url:await readEventFile(file)}); }
      renderEventFileDraft(); toast(`已加入 ${accepted.length} 个附件，保存活动后生效`);
    }catch(error){ renderEventFileDraft(); toast(`附件读取失败：${error.message||error}`); }
  }
  if(rejected.length) toast(rejected.length===1?rejected[0]:`${rejected.length} 个文件未加入，请检查格式或容量`);
  if($('ev-file-input'))$('ev-file-input').value='';
}
function renderEventDraftTables(){
  $('ev-task-editor').innerHTML='<thead><tr><th>任务</th><th>截止日期</th><th>负责人</th><th>优先级</th><th>状态</th><th>备注</th><th></th></tr></thead><tbody>'+state.eventTaskDraft.map((r,i)=>`<tr><td><input type="text" data-ev-task="${i}" data-key="title" value="${esc(r.title||'')}"></td><td><input type="date" data-ev-task="${i}" data-key="due_date" value="${esc(r.due_date||'')}"></td><td><input type="text" data-ev-task="${i}" data-key="owner" value="${esc(r.owner||'')}"></td><td><select data-ev-task="${i}" data-key="priority"><option value="high" ${r.priority==='high'?'selected':''}>高</option><option value="medium" ${r.priority==='medium'?'selected':''}>中</option><option value="low" ${r.priority==='low'?'selected':''}>低</option></select></td><td><select data-ev-task="${i}" data-key="status"><option value="todo" ${r.status==='todo'?'selected':''}>待处理</option><option value="doing" ${r.status==='doing'?'selected':''}>进行中</option><option value="done" ${r.status==='done'?'selected':''}>已完成</option></select></td><td><input type="text" data-ev-task="${i}" data-key="note" value="${esc(r.note||'')}"></td><td><button class="toolbtn small" data-ev-del-task="${i}">删除</button></td></tr>`).join('')+'</tbody>';
  $('ev-schedule-editor').innerHTML='<thead><tr><th>日期</th><th>时间</th><th>环节</th><th>主题</th><th>嘉宾/机构</th><th>地点</th><th>相关性</th><th></th></tr></thead><tbody>'+state.eventScheduleDraft.map((r,i)=>`<tr>${[['date','date'],['time','time'],['stage','text'],['topic','text'],['speaker','text'],['location','text']].map(([k,t])=>`<td><input type="${t}" data-ev-schedule="${i}" data-key="${k}" value="${esc(r[k]||'')}"></td>`).join('')}<td><select data-ev-schedule="${i}" data-key="relevance"><option ${r.relevance==='高'?'selected':''}>高</option><option ${r.relevance==='中'?'selected':''}>中</option><option ${r.relevance==='低'?'selected':''}>低</option></select></td><td><button class="toolbtn small" data-ev-del-schedule="${i}">删除</button></td></tr>`).join('')+'</tbody>';
  $('ev-history-editor').innerHTML='<thead><tr><th>届次/年份</th><th>关联市场渠道</th><th>展览面积㎡</th><th>展商数</th><th>观众数</th><th>我方投入</th><th>我方线索</th><th>签约</th><th>归因收入</th><th>来源</th><th></th></tr></thead><tbody>'+state.eventHistoryDraft.map((r,i)=>`<tr><td><input type="text" data-ev-history="${i}" data-key="edition" value="${esc(r.edition||'')}"></td><td><select class="event-history-channel" data-ev-history="${i}" data-key="channel_code">${eventHistoryChannelOptions(r.channel_code||'')}</select></td>${[['area','number'],['exhibitors','number'],['visitors','number'],['our_cost','number'],['our_leads','number'],['our_signed','number'],['our_revenue','number'],['source','text']].map(([k,t])=>`<td><input type="${t}" data-ev-history="${i}" data-key="${k}" value="${esc(r[k]??'')}"></td>`).join('')}<td><button class="toolbtn small" data-ev-del-history="${i}">删除</button></td></tr>`).join('')+'</tbody>';
}
function openEventEditor(id=null){ const ev=id?(state.data.event_library||[]).find(x=>x.id===id):null; state.editingEvent=ev?.id||null; state.eventScheduleDraft=clone(ev?.schedule||[]); state.eventHistoryDraft=clone(ev?.history||[]); state.eventTaskDraft=clone(ev?.tasks||[]); $('event-editor-title').textContent=ev?'编辑活动档案':'新增活动'; const fields={name:'ev-name',brand:'ev-brand',start_date:'ev-start',end_date:'ev-end',registration_deadline:'ev-deadline',type:'ev-type',format:'ev-format',edition:'ev-edition',cycle:'ev-cycle',organizer:'ev-organizer',coorganizer:'ev-coorganizer',country:'ev-country',province:'ev-province',city:'ev-city',venue:'ev-venue',website:'ev-website',register_url:'ev-register-url',source:'ev-source',owner:'ev-owner',status:'ev-status',grade:'ev-grade',recommend:'ev-recommend',estimated_budget:'ev-budget',industries:'ev-industries',audience:'ev-audience',description:'ev-description',scale_source:'ev-scale-source',next_action:'ev-next-action'}; Object.entries(fields).forEach(([k,v])=>eventEditorValue(v,ev?.[k]??'')); [['match','ev-score-match'],['lead','ev-score-lead'],['brand','ev-score-brand'],['resource','ev-score-resource'],['cost','ev-score-cost']].forEach(([k,id2])=>eventEditorValue(id2,ev?.scores?.[k]??'')); [['area','ev-area'],['exhibitors','ev-exhibitors'],['visitors','ev-visitors'],['professional_pct','ev-professional'],['countries','ev-countries']].forEach(([k,id2])=>eventEditorValue(id2,ev?.scale?.[k]??'')); renderEventChannelChecks(ev?.channel_codes||[]); renderEventDraftTables(); $('event-editor-modal').classList.add('show'); }
const _openEventEditorCore = openEventEditor;
openEventEditor = function(id=null){
  _openEventEditorCore(id);
  resetEntryFormTab('event-editor');
  const ev=id?(state.data.event_library||[]).find(x=>x.id===id):null;
  [['ev-district','district'],['ev-participation','participation'],['ev-target-leads','target_leads'],['ev-target-signed','target_signed'],['ev-review','review'],['ev-attachments','attachments']].forEach(([field,key])=>eventEditorValue(field,ev?.[key]??''));
  state.eventFileDraft=clone(ev?.files||[]);
  renderEventFileDraft();
  syncEventParticipationState();
  requestAnimationFrame(()=>$('ev-name')?.focus());
};
function closeEventEditor(){ $('event-editor-modal').classList.remove('show'); state.editingEvent=null; state.eventFileDraft=[]; }
function eventParticipationRequired(status=$('ev-status')?.value){ return String(status||'已收集')!=='已收集'; }
function syncEventParticipationState(){
  const status=$('ev-status')?.value||'已收集', select=$('ev-participation'), field=$('ev-participation-field'), required=eventParticipationRequired(status);
  if(!select||!field)return;
  if(status==='不参与'&&!select.value)select.value='不参与';
  select.required=required; select.setAttribute('aria-required',required?'true':'false'); field.classList.toggle('is-required',required); field.classList.remove('has-error');
  if($('ev-participation-required'))$('ev-participation-required').hidden=!required;
  if($('ev-participation-hint'))$('ev-participation-hint').textContent=required?`当前状态为“${status}”，保存前必须选择参与方式`:'已收集阶段可暂不选择，已有选择会继续保留';
}
function focusEventEditorField(id){ revealFormField(id,{focus:true}); }
async function saveEvent(){
  const val=id=>String($(id)?.value??'').trim(), num=id=>n($(id)?.value), name=val('ev-name'), start=val('ev-start'), status=val('ev-status')||'已收集', participation=val('ev-participation');
  if(!name){toast('请填写活动名称');focusEventEditorField('ev-name');return;}
  if(!start){toast('请选择开始日期');focusEventEditorField('ev-start');return;}
  if(eventParticipationRequired(status)&&!participation){$('ev-participation-field')?.classList.add('has-error');if($('ev-participation-hint'))$('ev-participation-hint').textContent=`当前状态为“${status}”，请选择参与方式后再保存`;toast('进入下一阶段前，请选择我方参与方式');focusEventEditorField('ev-participation');return;}
  const existing=(state.data.event_library||[]).find(x=>x.id===state.editingEvent), id=existing?.id||safeId('EVT'), before=clone(state.data), saveButton=$('event-save');
  saveButton.disabled=true;saveButton.textContent='正在保存…';
  let uploadedFiles=null;
  try{
    uploadedFiles=window.DashboardCloudFiles?.enabled()?await window.DashboardCloudFiles.uploadPending(id,state.eventFileDraft||[]):clone(state.eventFileDraft||[]);
  const channelCodes=[...$('ev-channel-checks').querySelectorAll('input:checked')].map(x=>x.value);
  window.eventChannelPicker?.commitPending?.(channelCodes);
  const eventLocation={country:val('ev-country'),province:val('ev-province'),city:val('ev-city'),district:val('ev-district'),venue:val('ev-venue')},keepEventGeo=!!existing&&Object.keys(eventLocation).every(key=>String(existing[key]||'')===String(eventLocation[key]||''));
  const obj=Object.assign({},existing||{}, {id,name,brand:val('ev-brand'),start_date:start,end_date:val('ev-end')||start,registration_deadline:val('ev-deadline'),type:val('ev-type'),format:val('ev-format'),edition:val('ev-edition'),cycle:val('ev-cycle'),organizer:val('ev-organizer'),coorganizer:val('ev-coorganizer'),country:eventLocation.country,province:eventLocation.province,city:eventLocation.city,district:eventLocation.district,venue:eventLocation.venue,geo_lng:keepEventGeo?existing.geo_lng||null:null,geo_lat:keepEventGeo?existing.geo_lat||null:null,geo_precision:keepEventGeo?existing.geo_precision||null:null,geo_provider:keepEventGeo?existing.geo_provider||null:null,geo_display_name:keepEventGeo?existing.geo_display_name||'':'',geo_lookup_address:keepEventGeo?existing.geo_lookup_address||'':'',geo_lookup_query:keepEventGeo?existing.geo_lookup_query||'':'',geo_lookup_strategy:keepEventGeo?existing.geo_lookup_strategy||'':'',geo_lookup_error:keepEventGeo?existing.geo_lookup_error||'':'',geo_lookup_error_code:keepEventGeo?existing.geo_lookup_error_code||'':'',geo_updated_at:keepEventGeo?existing.geo_updated_at||null:null,website:val('ev-website'),register_url:val('ev-register-url'),source:val('ev-source'),owner:val('ev-owner'),status,grade:val('ev-grade'),recommend:val('ev-recommend'),scores:{match:num('ev-score-match'),lead:num('ev-score-lead'),brand:num('ev-score-brand'),resource:num('ev-score-resource'),cost:num('ev-score-cost')},estimated_budget:num('ev-budget'),scale:{area:num('ev-area'),exhibitors:num('ev-exhibitors'),visitors:num('ev-visitors'),professional_pct:num('ev-professional'),countries:num('ev-countries')},participation,target_leads:num('ev-target-leads'),target_signed:num('ev-target-signed'),industries:val('ev-industries'),audience:val('ev-audience'),description:val('ev-description'),scale_source:val('ev-scale-source'),next_action:val('ev-next-action'),review:val('ev-review'),attachments:val('ev-attachments'),files:clone(uploadedFiles||[]),channel_codes:channelCodes,tasks:clone(state.eventTaskDraft).filter(x=>String(x.title||'').trim()).map(x=>Object.assign({id:safeId('EVT-TASK'),priority:'medium',status:'todo'},x)),schedule:clone(state.eventScheduleDraft),history:clone(state.eventHistoryDraft),updated_at:new Date().toISOString()});
  const index=state.data.event_library.findIndex(x=>x.id===id); if(index>=0)state.data.event_library[index]=obj;else state.data.event_library.push(obj);
  await Promise.resolve(persist('保存活动档案'));
  const kept=new Set((obj.files||[]).map(file=>file.id)), removed=(existing?.files||[]).filter(file=>!kept.has(file.id)&&file.storage_path);
  if(removed.length)window.DashboardCloudFiles?.remove(removed).catch(error=>console.warn('cloud attachment cleanup failed',error));
  closeEventEditor(); renderAll(); openEventDetail(obj.id); toast('活动档案已保存');
  }catch(error){
    const newUploads=(uploadedFiles||[]).filter(file=>file.storage_path&&!(existing?.files||[]).some(old=>old.id===file.id));
    if(newUploads.length)window.DashboardCloudFiles?.remove(newUploads).catch(()=>{});
    state.data=before;normalizeData();renderAll();toast(`活动保存失败：${error.message||error}`);
  }finally{saveButton.disabled=false;saveButton.textContent='保存活动';}
}
function eventHistoryRoi(r){ const cost=n(r.our_cost), rev=n(r.our_revenue); return cost>0&&rev!=null?(rev/cost-1)*100:null; }
function openEventDetail(id){ const ev=(state.data.event_library||[]).find(x=>x.id===id); if(!ev)return; state.eventUi.openId=id; const score=eventScore(ev), sc=ev.scores||{}, scale=ev.scale||{}, channels=(ev.channel_codes||[]).map(eventChannelLabel); const info=(label,value)=>`<div class="event-info-item"><span>${label}</span><b>${esc(value||'-')}</b></div>`; const schedule=(ev.schedule||[]).map(r=>`<tr><td>${esc(r.date||'-')}</td><td>${esc(r.time||'-')}</td><td>${esc(r.stage||'-')}</td><td>${esc(r.topic||'-')}</td><td>${esc(r.speaker||'-')}</td><td>${esc(r.location||'-')}</td><td>${esc(r.relevance||'-')}</td></tr>`).join(''); const history=(ev.history||[]).map(r=>`<tr><td>${esc(r.edition||'-')}</td><td>${esc(r.channel_code?eventChannelLabel(r.channel_code):'-')}</td><td>${r.area==null?'-':fmtNum(r.area)}</td><td>${r.exhibitors==null?'-':fmtNum(r.exhibitors)}</td><td>${r.visitors==null?'-':fmtNum(r.visitors)}</td><td>${r.our_cost==null?'-':'¥'+fmtMoneyFull(r.our_cost)}</td><td>${r.our_leads==null?'-':fmtNum(r.our_leads)}</td><td>${r.our_signed==null?'-':fmtNum(r.our_signed)}</td><td>${r.our_revenue==null?'-':'¥'+fmtMoneyFull(r.our_revenue)}</td><td>${eventHistoryRoi(r)==null?'-':fmtNum(eventHistoryRoi(r),1)+'%'}</td><td>${esc(r.source||'-')}</td></tr>`).join(''); $('event-detail-body').innerHTML=`<div class="event-detail-hero"><div><h2>${esc(ev.name)} <span class="event-status ${eventStatusClass(ev.status)}">${esc(ev.grade?ev.grade+'级 · ':'')}${esc(ev.recommend||ev.status||'')}</span></h2><div class="event-detail-sub">${esc(ev.start_date||'-')}${ev.end_date&&ev.end_date!==ev.start_date?' 至 '+esc(ev.end_date):''} · ${esc(ev.city||'未填写城市')} · ${esc(ev.venue||'未填写场馆')}<br>主办方：${esc(ev.organizer||'-')} · 报名截止：${esc(ev.registration_deadline||'-')} · 负责人：${esc(ev.owner||'-')}</div></div><div class="event-scorebox"><div class="event-score-total">${score==null?'-':score}<small>/100</small></div><div class="event-score-parts"><span>客户匹配 <b>${sc.match??'-'}</b></span><span>获客潜力 <b>${sc.lead??'-'}</b></span><span>品牌价值 <b>${sc.brand??'-'}</b></span><span>成本合理 <b>${sc.cost??'-'}</b></span></div></div></div><div class="event-tabs"><button class="active" data-event-tab="overview">活动概览</button><button data-event-tab="schedule">日程安排</button><button data-event-tab="history">历届数据</button><button data-event-tab="channels">关联渠道</button></div><div class="event-tabpanel active" data-event-panel="overview"><div class="event-detail-grid"><div><div class="event-section"><h3>活动基本信息</h3><div class="event-section-body"><div class="event-info-grid">${info('活动品牌',ev.brand)}${info('活动类型',ev.type)}${info('活动形式',ev.format)}${info('届数',ev.edition)}${info('举办周期',ev.cycle)}${info('承办/协办',ev.coorganizer)}${info('目标行业',ev.industries)}${info('目标观众',ev.audience)}${info('官方网站',ev.website)}${info('信息来源',ev.source)}</div>${ev.description?`<p style="font-size:12px;line-height:1.75;margin:12px 0 0">${esc(ev.description)}</p>`:''}</div></div></div><aside><div class="event-section"><h3>规模快照</h3><div class="event-section-body">${[['展览面积',scale.area==null?'-':fmtNum(scale.area)+'㎡'],['展商数',scale.exhibitors==null?'-':fmtNum(scale.exhibitors)+'家'],['观众数',scale.visitors==null?'-':fmtNum(scale.visitors)+'人次'],['专业观众占比',scale.professional_pct==null?'-':scale.professional_pct+'%'],['覆盖国家/地区',scale.countries??'-']].map(x=>`<div class="event-stat-row"><span>${x[0]}</span><b>${x[1]}</b></div>`).join('')}<span class="event-data-source">来源：${esc(ev.scale_source||'未填写，请核实后补充')}</span></div></div><div class="event-section"><h3>内部决策</h3><div class="event-section-body"><div class="event-stat-row"><span>状态</span><b>${esc(ev.status||'-')}</b></div><div class="event-stat-row"><span>预估费用</span><b>${ev.estimated_budget==null?'-':'¥'+fmtMoneyFull(ev.estimated_budget)}</b></div>${ev.next_action?`<div class="event-alert">下一步：${esc(ev.next_action)}</div>`:''}</div></div></aside></div></div><div class="event-tabpanel" data-event-panel="schedule"><div class="event-section"><h3>本届日程</h3><div class="scroll"><table class="event-mini-table"><thead><tr><th>日期</th><th>时间</th><th>环节</th><th>主题</th><th>嘉宾/机构</th><th>地点</th><th>相关性</th></tr></thead><tbody>${schedule||'<tr><td colspan="7">暂无日程</td></tr>'}</tbody></table></div></div></div><div class="event-tabpanel" data-event-panel="history"><div class="event-section"><h3>历届规模与我方效果</h3><div class="scroll"><table class="event-mini-table"><thead><tr><th>届次</th><th>关联市场渠道</th><th>展览面积㎡</th><th>展商数</th><th>观众数</th><th>我方投入</th><th>我方线索</th><th>签约</th><th>归因收入</th><th>ROI</th><th>来源</th></tr></thead><tbody>${history||'<tr><td colspan="11">暂无历届数据</td></tr>'}</tbody></table></div></div></div><div class="event-tabpanel" data-event-panel="channels"><div class="event-section"><h3>关联市场渠道</h3><div class="event-section-body">${channels.length?channels.map((x,i)=>`<div class="event-stat-row"><span>${i?'协同渠道':'主执行渠道'}</span><b>${esc(x)}</b></div>`).join(''):'尚未关联市场渠道'}</div></div></div>`; $('event-detail-modal').classList.add('show'); }

const _openEventDetailCore = openEventDetail;
const EVENT_DETAIL_QUICK_FIELDS = {
  brand:{label:'活动品牌'}, type:{label:'活动类型',type:'select',options:EVENT_TYPES}, format:{label:'活动形式'}, edition:{label:'届数'}, cycle:{label:'举办周期'},
  coorganizer:{label:'承办/协办'}, industries:{label:'目标行业'}, audience:{label:'目标观众'}, website:{label:'官方网站',type:'url'}, source:{label:'信息来源'}, description:{label:'活动简介',type:'textarea'},
  city:{label:'城市'}, venue:{label:'场馆'}, organizer:{label:'主办方'}, registration_deadline:{label:'报名截止',type:'date'}, owner:{label:'负责人'}, start_date:{label:'开始日期',type:'date'}, end_date:{label:'结束日期',type:'date'},
  'scale.area':{label:'展览面积',type:'number'}, 'scale.exhibitors':{label:'展商数',type:'number'}, 'scale.visitors':{label:'观众数',type:'number'}, 'scale.professional_pct':{label:'专业观众占比',type:'number'}, 'scale.countries':{label:'覆盖国家/地区',type:'number'}, scale_source:{label:'数据来源'},
  status:{label:'状态',type:'select',options:EVENT_STATUSES}, estimated_budget:{label:'预估预算',type:'number'}, next_action:{label:'下一步'}, participation:{label:'参与方式',type:'select',options:EVENT_PARTICIPATION_OPTIONS}, target_leads:{label:'目标线索',type:'number'}, target_signed:{label:'目标签约',type:'number'},
  review:{label:'执行复盘',type:'textarea'}, attachments:{label:'资料附件',type:'textarea'}
};
function eventQuickGet(ev,path){ return String(path).split('.').reduce((v,key)=>v==null?undefined:v[key],ev); }
function eventQuickSet(ev,path,value){ const keys=String(path).split('.'); let target=ev; keys.slice(0,-1).forEach(key=>{ if(!target[key]||typeof target[key]!=='object') target[key]={}; target=target[key]; }); target[keys[keys.length-1]]=value; }
function eventQuickIsEmpty(value){ return value==null||String(value).trim()===''; }
function eventQuickButtonHtml(ev,path,displayValue,extraClass=''){
  const field=EVENT_DETAIL_QUICK_FIELDS[path]; if(!field) return esc(displayValue||'-');
  const empty=eventQuickIsEmpty(eventQuickGet(ev,path)), text=empty?'+ 添加':String(displayValue||eventQuickGet(ev,path));
  return `<button type="button" class="event-inline-value ${empty?'empty':''} ${extraClass}" data-event-quick-path="${esc(path)}" aria-label="${esc(empty?'添加'+field.label:'修改'+field.label)}" title="点击${empty?'添加':'修改'}${esc(field.label)}"><span>${esc(text)}</span><small class="event-inline-edit-mark">修改</small></button>`;
}
function eventQuickInputHtml(path,value){
  const field=EVENT_DETAIL_QUICK_FIELDS[path]||{}, safe=esc(value??'');
  if(field.type==='select') return `<select data-event-quick-input aria-label="${esc(field.label||'字段')}"><option value="">请选择</option>${(field.options||[]).map(x=>`<option value="${esc(x)}" ${String(x)===String(value)?'selected':''}>${esc(x)}</option>`).join('')}</select>`;
  if(field.type==='textarea') return `<textarea data-event-quick-input aria-label="${esc(field.label||'字段')}">${safe}</textarea>`;
  const min=field.type==='number'?' min="0" step="1"':'';
  return `<input data-event-quick-input type="${field.type||'text'}" value="${safe}"${min} aria-label="${esc(field.label||'字段')}">`;
}
function openEventQuickEditor(button){
  const path=button?.dataset.eventQuickPath, field=EVENT_DETAIL_QUICK_FIELDS[path], ev=(state.data.event_library||[]).find(x=>x.id===state.eventUi.openId); if(!path||!field||!ev)return;
  $('event-detail-body').querySelectorAll('.event-quick-editor').forEach(x=>{x.previousElementSibling?.classList.remove('is-editing');x.remove();});
  const host=button.closest('.event-info-item,.event-stat-row,.event-detail-quick-item')||button.parentElement; host.classList.add('event-quick-host'); button.classList.add('is-editing');
  const editor=document.createElement('div'); editor.className='event-quick-editor'; editor.dataset.eventQuickEditor=path;
  editor.innerHTML=`${eventQuickInputHtml(path,eventQuickGet(ev,path))}<div class="event-quick-actions"><button type="button" class="toolbtn small" data-event-quick-save="${esc(path)}">保存</button><button type="button" class="toolbtn small" data-event-quick-cancel>取消</button></div>`;
  button.insertAdjacentElement('afterend',editor); const input=editor.querySelector('[data-event-quick-input]'); input?.focus(); if(input?.select&&field.type!=='select')input.select();
}
function cancelEventQuickEditor(button){ const editor=button.closest('.event-quick-editor'); editor?.previousElementSibling?.classList.remove('is-editing'); editor?.remove(); }
async function saveEventQuickField(button){
  const path=button?.dataset.eventQuickSave, field=EVENT_DETAIL_QUICK_FIELDS[path], editor=button?.closest('.event-quick-editor'), input=editor?.querySelector('[data-event-quick-input]'), ev=(state.data.event_library||[]).find(x=>x.id===state.eventUi.openId); if(!path||!field||!input||!ev)return;
  let value=input.value.trim(); if(field.type==='number') value=value===''?null:n(value); if(path==='website')value=normalizeWebsite(value); if(path==='status'&&!value){toast('请选择活动状态');input.focus();return;}
  if(path==='status'&&value==='不参与'&&!String(ev.participation||'').trim())ev.participation='不参与';
  if(path==='status'&&eventParticipationRequired(value)&&!String(ev.participation||'').trim()){toast('请先补充参与方式，再进入下一阶段');input.focus();return;}
  if(path==='participation'&&eventParticipationRequired(ev.status)&&!value){toast('当前状态必须选择参与方式');input.focus();return;}
  const before=clone(state.data),activeTab=$('event-detail-body')?.querySelector('[data-event-tab].active')?.dataset.eventTab||'overview'; eventQuickSet(ev,path,value); if(['city','venue'].includes(path))['geo_lng','geo_lat','geo_precision','geo_provider','geo_display_name','geo_lookup_address','geo_lookup_query','geo_lookup_strategy','geo_lookup_error','geo_lookup_error_code','geo_updated_at'].forEach(key=>{ev[key]=null;}); ev.updated_at=new Date().toISOString();
  if(!await persistStateChange(before,`快速更新${field.label}`,{button,failurePrefix:`${field.label}保存失败`}))return;
  renderEventLibrary(); openEventDetail(ev.id); requestAnimationFrame(()=>$('event-detail-body')?.querySelector(`[data-event-tab="${activeTab}"]`)?.click()); toast(`${field.label}已保存`);
}
function openEventEditorAt(targetId){
  const id=state.eventUi.openId; $('event-detail-modal').classList.remove('show'); openEventEditor(id);
  requestAnimationFrame(()=>{ const target=$(targetId); if(!target)return; if(/^ev-add-/.test(targetId))target.click(); target.scrollIntoView({behavior:'smooth',block:'center'}); requestAnimationFrame(()=>{ const focus=/^ev-add-/.test(targetId)?target.parentElement?.querySelector('tbody tr:last-child input,tbody tr:last-child select'):target; focus?.focus?.(); }); });
}
function enhanceEventDetailEditing(ev){
  const body=$('event-detail-body'); if(!body)return;
  const labelPaths={'活动品牌':'brand','活动类型':'type','活动形式':'format','届数':'edition','举办周期':'cycle','承办/协办':'coorganizer','目标行业':'industries','目标观众':'audience','官方网站':'website','信息来源':'source','展览面积':'scale.area','展商数':'scale.exhibitors','观众数':'scale.visitors','专业观众占比':'scale.professional_pct','覆盖国家/地区':'scale.countries','状态':'status','预估费用':'estimated_budget','参与方式':'participation','预估预算':'estimated_budget','目标线索':'target_leads','目标签约':'target_signed'};
  body.querySelectorAll('.event-info-item,.event-stat-row').forEach(row=>{ const label=row.querySelector(':scope > span')?.textContent.trim(), path=labelPaths[label], value=row.querySelector(':scope > b'); if(!path||!value)return; value.outerHTML=eventQuickButtonHtml(ev,path,value.textContent.trim()); });
  const overviewInfo=body.querySelector('[data-event-panel="overview"] .event-info-grid'); if(overviewInfo){ const oldDescription=overviewInfo.parentElement.querySelector(':scope > p'); oldDescription?.remove(); overviewInfo.insertAdjacentHTML('beforeend',`<div class="event-info-item event-info-wide"><span>活动简介</span>${eventQuickButtonHtml(ev,'description',ev.description||'')}</div>`); }
  const sections=[...body.querySelectorAll('[data-event-panel="overview"] .event-section')];
  const scaleSection=sections.find(x=>x.querySelector('h3')?.textContent.trim()==='规模快照'); if(scaleSection){ scaleSection.querySelector('.event-data-source')?.remove(); scaleSection.querySelector('.event-section-body')?.insertAdjacentHTML('beforeend',`<div class="event-stat-row"><span>数据来源</span>${eventQuickButtonHtml(ev,'scale_source',ev.scale_source||'')}</div>`); }
  const decisionSection=sections.find(x=>x.querySelector('h3')?.textContent.trim()==='内部决策'); if(decisionSection){ decisionSection.querySelector('.event-alert')?.remove(); decisionSection.querySelector('.event-section-body')?.insertAdjacentHTML('beforeend',`<div class="event-stat-row"><span>下一步</span>${eventQuickButtonHtml(ev,'next_action',ev.next_action||'')}</div>`); }
  const sub=body.querySelector('.event-detail-sub'); if(sub) sub.innerHTML=`<div class="event-detail-quickline"><div class="event-detail-quick-item"><span>开始日期</span>${eventQuickButtonHtml(ev,'start_date',ev.start_date||'')}</div><div class="event-detail-quick-item"><span>结束日期</span>${eventQuickButtonHtml(ev,'end_date',ev.end_date||'')}</div><div class="event-detail-quick-item"><span>城市</span>${eventQuickButtonHtml(ev,'city',ev.city||'')}</div><div class="event-detail-quick-item"><span>场馆</span>${eventQuickButtonHtml(ev,'venue',ev.venue||'')}</div><div class="event-detail-quick-item"><span>主办方</span>${eventQuickButtonHtml(ev,'organizer',ev.organizer||'')}</div><div class="event-detail-quick-item"><span>报名截止</span>${eventQuickButtonHtml(ev,'registration_deadline',ev.registration_deadline||'')}</div><div class="event-detail-quick-item"><span>负责人</span>${eventQuickButtonHtml(ev,'owner',ev.owner||'')}</div></div>`;
  const emptyTable=(panel,target,label,note)=>{ const tbody=body.querySelector(`[data-event-panel="${panel}"] tbody`); if(tbody&&!tbody.querySelector('tr td:not([colspan])'))tbody.innerHTML=`<tr><td class="event-detail-empty-cell" colspan="12"><button type="button" class="event-detail-empty-action" data-event-editor-target="${target}">+ ${label}</button><small class="event-detail-empty-note">${note}</small></td></tr>`; };
  emptyTable('schedule','ev-add-schedule','添加日程','录入日期、主题、嘉宾与地点'); emptyTable('history','ev-add-history','添加历届数据','补充往届规模和我方转化效果'); emptyTable('tasks','ev-add-task','添加筹备任务','设置负责人、截止日期与优先级');
  if(!(ev.channel_codes||[]).length){ const pane=body.querySelector('[data-event-panel="channels"] .event-section-body'); if(pane)pane.innerHTML='<div class="event-detail-empty-wrap"><button type="button" class="event-detail-empty-action" data-event-editor-target="ev-channel-checks">+ 关联市场渠道</button><small class="event-detail-empty-note">建立活动库与执行渠道的关联</small></div>'; }
  if(!(ev.history||[]).some(x=>x.our_cost!=null||x.our_leads!=null||x.our_signed!=null||x.our_revenue!=null)){ const pane=body.querySelector('[data-event-panel="review"] .event-section-body'); if(pane)pane.insertAdjacentHTML('afterbegin','<div class="event-detail-empty-wrap"><button type="button" class="event-detail-empty-action" data-event-editor-target="ev-add-history">+ 添加我方效果</button><small class="event-detail-empty-note">补充投入、线索、签约和归因收入</small></div>'); }
  if(!String(ev.attachments||'').trim()&&!(ev.files||[]).length){ const pane=body.querySelector('[data-event-panel="files"] .event-section-body'); if(pane)pane.innerHTML=`<div class="event-detail-empty-wrap"><button type="button" class="event-detail-empty-action" data-event-editor-target="ev-file-drop">+ 上传复盘附件</button><small class="event-detail-empty-note">支持常用文档、图片和压缩包，保存后可下载</small></div>${ev.source?`<div class="event-data-source" style="margin-top:12px">信息来源：${esc(ev.source)}</div>`:''}`; }
}
openEventDetail = function(id){
  _openEventDetailCore(id);
  const ev=(state.data.event_library||[]).find(x=>x.id===id), tabs=$('event-detail-body')?.querySelector('.event-tabs');
  if(!ev||!tabs) return;
  const detailStar=$('event-detail-star'); if(detailStar){detailStar.textContent=ev.starred?'★':'☆';detailStar.classList.toggle('active',!!ev.starred);detailStar.setAttribute('aria-pressed',ev.starred?'true':'false');detailStar.setAttribute('aria-label',ev.starred?'取消星标活动':'设为星标活动');detailStar.title=ev.starred?'取消星标活动':'设为星标活动';}
  const aiComplete=$('event-detail-ai-complete'), missing=window.eventAiImportTest?.enrichmentMissingCount?.(ev);
  if(aiComplete) aiComplete.textContent=Number.isFinite(missing)?`AI补齐资料 · 缺${missing}项`:'AI补齐资料';
  const addTab=(key,label,html)=>{ const b=document.createElement('button'); b.dataset.eventTab=key; b.textContent=label; tabs.appendChild(b); const panel=document.createElement('div'); panel.className='event-tabpanel'; panel.dataset.eventPanel=key; panel.innerHTML=html; $('event-detail-body').appendChild(panel); };
  const taskRows=(ev.tasks||[]).map(task=>`<tr><td>${task.status==='done'?'✓':'○'}</td><td>${esc(task.title||'-')}</td><td>${esc(task.due_date||'-')}</td><td>${esc(task.owner||ev.owner||'-')}</td><td>${task.priority==='high'?'高':task.priority==='low'?'低':'中'}</td><td>${task.status==='done'?'已完成':task.status==='doing'?'进行中':'待处理'}</td><td>${esc(task.note||'-')}</td></tr>`).join('');
  addTab('tasks','筹备任务',`<div class="event-section"><h3>活动筹备任务</h3><div class="scroll"><table class="event-mini-table"><thead><tr><th></th><th>任务</th><th>截止日期</th><th>负责人</th><th>优先级</th><th>状态</th><th>备注</th></tr></thead><tbody>${taskRows||'<tr><td colspan="7">暂无筹备任务，可点击右上角“编辑”新增。</td></tr>'}</tbody></table></div></div>`);
  addTab('plan','我方方案',`<div class="event-section"><h3>我方参与方案</h3><div class="event-section-body"><div class="event-info-grid"><div class="event-info-item"><span>参与方式</span><b>${esc(ev.participation||'-')}</b></div><div class="event-info-item"><span>预估预算</span><b>${ev.estimated_budget==null?'-':'¥'+fmtMoneyFull(ev.estimated_budget)}</b></div><div class="event-info-item"><span>目标线索</span><b>${ev.target_leads??'-'}</b></div><div class="event-info-item"><span>目标签约</span><b>${ev.target_signed??'-'}</b></div></div>${ev.next_action?`<div class="event-alert" style="margin-top:12px">下一步：${esc(ev.next_action)}</div>`:''}</div></div>`);
  const latest=(ev.history||[]).slice().reverse().find(x=>x.our_cost!=null||x.our_leads!=null||x.our_signed!=null||x.our_revenue!=null);
  addTab('review','效果复盘',`<div class="event-section"><h3>我方参与效果</h3><div class="event-section-body">${latest?`<div class="event-info-grid"><div class="event-info-item"><span>统计届次</span><b>${esc(latest.edition||'-')}</b></div><div class="event-info-item"><span>投入</span><b>${latest.our_cost==null?'-':'¥'+fmtMoneyFull(latest.our_cost)}</b></div><div class="event-info-item"><span>线索</span><b>${latest.our_leads??'-'}</b></div><div class="event-info-item"><span>签约</span><b>${latest.our_signed??'-'}</b></div><div class="event-info-item"><span>归因收入</span><b>${latest.our_revenue==null?'-':'¥'+fmtMoneyFull(latest.our_revenue)}</b></div><div class="event-info-item"><span>ROI</span><b>${eventHistoryRoi(latest)==null?'-':fmtNum(eventHistoryRoi(latest),1)+'%'}</b></div></div>`:'尚未录入我方历史效果'}${ev.review?`<p style="font-size:12px;line-height:1.75;margin:12px 0 0">${esc(ev.review)}</p>`:''}</div></div>`);
  const uploadedFiles=(ev.files||[]).map(file=>`<div class="event-detail-file"><span class="event-file-icon">${esc(eventFileExtension(file.name)||'FILE')}</span><div class="event-file-meta"><b title="${esc(file.name)}">${esc(file.name)}</b><span>${eventFileSize(file.size)} · ${file.storage_path?'云端私有文件':esc(file.uploaded_at?String(file.uploaded_at).slice(0,10):'已保存')}</span></div>${eventFileDownloadAction(file)}</div>`).join('');
  const attachmentLinks=(ev.attachments||'').split(/\n+/).map(x=>x.trim()).filter(Boolean).map(x=>/^https?:\/\//i.test(x)?`<div class="event-stat-row"><span>资料链接</span><b><a class="event-detail-link" href="${esc(x)}" target="_blank" rel="noopener">${esc(x)}</a></b></div>`:`<div class="event-stat-row"><span>资料说明</span><b>${esc(x)}</b></div>`).join('');
  addTab('files','资料附件',`<div class="event-section"><h3>资料附件与来源</h3><div class="event-section-body">${uploadedFiles?`<div class="event-detail-file-list">${uploadedFiles}</div>`:''}${attachmentLinks||(!uploadedFiles?'暂无资料附件':'')}${ev.source?`<div class="event-data-source" style="margin-top:12px">信息来源：${esc(ev.source)}</div>`:''}</div></div>`);
  enhanceEventDetailEditing(ev);
};

function renderAll(){
  const run=()=>{
    clearAggCache();renderFilters();renderSelects();
    const active=document.querySelector('.view.active')?.id?.replace(/^view-/,'')||'dash',full=!window.__dashboardFirstRender;
    window.__dashboardFirstRender=true;
    if(full||active==='dash'){renderKpis();renderValueTable();renderPivot();renderExposureDash();window.DashboardActions?.render();window.DashboardTargets?.render();window.DashboardReviews?.render();}
    if(full)renderLists();else if(active==='entry-act')renderActivityList();else if(active==='entry-lead'){renderLeadSummary();renderLeadList();}else if(active==='entry-cust')renderCustomerList();else if(active==='entry-rev')renderRevenueList();
    if(full||active==='eventlib')renderEventLibrary();
    if(full||active==='channels')renderChannelEditor();
    if(full||active==='entry-exp'){renderExposureDash();renderExposureEntryControls();renderExposureList();}
    if(full||active==='projects')window.DashboardProjects?.render();
    if(full||active==='promotion')window.DashboardPromotion?.render();
    if(full||active==='entry-act'||active==='ad-monitor')window.DashboardAdMonitor?.render();
    if(full||active==='design-requests')window.DashboardDesignRequests?.render();
  };
  return window.DashboardDiagnostics?DashboardDiagnostics.measure('renderAll',run):run();
}
function valueFilterContext(){
  const ui = state.valueUi || defaultValueUi();
  const range = resolvedRangeState(ui, {allowFollow:true});
  const tier1 = ui.tier1 === 'follow' ? state.filters.tier1 : ui.tier1;
  const tier2 = ui.tier2 === 'follow' ? state.filters.tier2 : ui.tier2;
  const tier3 = ui.tier3 === 'follow' ? state.filters.tier3 : ui.tier3;
  return {period:'all', rangeStart:range.start, rangeEnd:range.end, tier1, tier2, tier3, revenueView:state.filters.revenueView, attributionMode:state.filters.attributionMode};
}
function leadFilterOK(row){
  const v = state.valueUi?.leads || 'all';
  const leads = row.leads || 0;
  if(v === 'gt0') return leads > 0;
  if(v === 'eq0') return leads === 0;
  if(v === 'gte100') return leads >= 100;
  if(v === 'gte500') return leads >= 500;
  if(v === 'gte1000') return leads >= 1000;
  return true;
}
function renderValueFilterControls(){
  const d = state.data, ui = state.valueUi;
  const m = maps();
  syncRangeControls('vv', ui, {allowFollow:true});

  $('vv-tier1').innerHTML = '<option value="follow">跟随顶部一级</option><option value="all">全部一级渠道</option>' + d.channels.tier1.filter(x=>x.active!==false).sort((a,b)=>a.order-b.order).map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  if(!['follow','all',...d.channels.tier1.map(x=>x.id)].includes(ui.tier1)) ui.tier1 = 'follow';
  $('vv-tier1').value = ui.tier1;
  const effectiveTier1 = ui.tier1 === 'follow' ? state.filters.tier1 : ui.tier1;
  const t2Enabled = isConcreteChannelValue(effectiveTier1);
  const t2s = t2Enabled ? d.channels.tier2.filter(x=>x.active!==false && x.tier1_id === effectiveTier1).sort((a,b)=>a.order-b.order) : [];
  $('vv-tier2').innerHTML = `<option value="follow">跟随顶部二级</option><option value="all">${t2Enabled ? '全部二级渠道' : '先选一级渠道'}</option>` + t2s.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  if(!['follow','all',...t2s.map(x=>x.id)].includes(ui.tier2)) ui.tier2 = 'follow';
  $('vv-tier2').value = ui.tier2;
  setControlDisabled('vv-tier2', !t2Enabled);
  const effectiveTier2 = ui.tier2 === 'follow' ? state.filters.tier2 : ui.tier2;
  const t3Enabled = isConcreteChannelValue(effectiveTier2);
  const rangeCtx = valueFilterContext();
  const tier3s = t3Enabled
    ? d.activities.filter(a=>!isActivityLeaf(a) && activityTier3HasPeriodSignal(a, rangeCtx, m) && a.tier2_id === effectiveTier2)
      .sort((a,b)=>String(b.date || '').localeCompare(String(a.date || '')) || String(a.name || a.code).localeCompare(String(b.name || b.code), 'zh-CN'))
    : [];
  $('vv-tier3').innerHTML = `<option value="follow">跟随顶部三级</option><option value="all">${t3Enabled ? '全部三级渠道' : '先选二级渠道'}</option>` + tier3s.map(a=>`<option value="${esc(a.code)}">${esc(a.name || a.code)}</option>`).join('');
  if(!['follow','all',...tier3s.map(a=>a.code)].includes(ui.tier3)) ui.tier3 = 'follow';
  $('vv-tier3').value = ui.tier3;
  setControlDisabled('vv-tier3', !t3Enabled);
  $('vv-leads').innerHTML = '<option value="all">全部线索量</option><option value="gt0">有线索</option><option value="eq0">0线索</option><option value="gte100">≥100</option><option value="gte500">≥500</option><option value="gte1000">≥1000</option>';
  $('vv-leads').value = ui.leads || 'all';
}
function renderFilters(){
  const d = state.data;
  syncRangeControls('f', state.filters);
  if($('seg-money')) $('seg-money').querySelectorAll('button').forEach(b=>b.classList.toggle('active', b.dataset.money === (state.filters.moneyUnit||'wan')));
  const t1Sel = $('f-tier1');
  t1Sel.innerHTML = '<option value="all">全部一级渠道</option>' + d.channels.tier1.filter(x=>x.active!==false).sort((a,b)=>a.order-b.order).map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  t1Sel.value = state.filters.tier1;
  const tier2Enabled = isConcreteChannelValue(state.filters.tier1);
  const t2s = tier2Enabled ? d.channels.tier2.filter(x=>x.active!==false && x.tier1_id === state.filters.tier1).sort((a,b)=>a.order-b.order) : [];
  $('f-tier2').innerHTML = `<option value="all">${tier2Enabled ? '全部二级渠道' : '先选一级渠道'}</option>` + t2s.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  if(state.filters.tier2 !== 'all' && !t2s.some(x=>x.id === state.filters.tier2)) state.filters.tier2 = 'all';
  $('f-tier2').value = state.filters.tier2;
  setControlDisabled('f-tier2', !tier2Enabled);
  const tier3Enabled = isConcreteChannelValue(state.filters.tier2);
  const tier3s = tier3Enabled
    ? d.activities.filter(a=>!isActivityLeaf(a) && activityTier3HasPeriodSignal(a, state.filters, maps()) && a.tier2_id === state.filters.tier2)
      .sort((a,b)=>String(b.date || '').localeCompare(String(a.date || '')) || String(a.name || a.code).localeCompare(String(b.name || b.code), 'zh-CN'))
    : [];
  $('f-tier3').innerHTML = `<option value="all">${tier3Enabled ? '全部三级渠道' : '先选二级渠道'}</option>` + tier3s.map(a=>`<option value="${esc(a.code)}">${esc(a.name || a.code)}</option>`).join('');
  if(state.filters.tier3 !== 'all' && !tier3s.some(a=>a.code === state.filters.tier3)) state.filters.tier3 = 'all';
  $('f-tier3').value = state.filters.tier3;
  setControlDisabled('f-tier3', !tier3Enabled);
  $('f-revenue-view').value = state.filters.revenueView;
  $('f-attribution').value = state.filters.attributionMode;
  $('f-attribution-window').value = attributionWindowValue();
  renderValueFilterControls();
  const valueScope = valueFilterContext();
  const revenueScope = state.filters.revenueView === 'new' ? '新客户收入' : (state.filters.revenueView === 'existing' ? '老客户收入' : '全部收入');
  $('value-scope').innerHTML = `<span>${esc(rangeLabel(rangeFromOpts(valueScope)))}</span>${channelScopeHtml(valueScope.tier1, valueScope.tier2, valueScope.tier3)}<span>${esc(revenueScope)}</span><span>${esc(attributionModeLabel())}</span><span>${esc(attributionWindowLabel())}</span>`;
  if($('vf-freeze')) $('vf-freeze').value = String(state.filters.valueFreeze);
  if($('pf-freeze')) $('pf-freeze').value = String(state.filters.pivotFreeze);
}
function kpiDelta(cur, prev, opts={}){
  // 同比变化标签: 相对变化(%)或百分点(pp)。invert=true 时"下降"为好(费用/CPL)。
  const invert = !!opts.invert, pp = !!opts.pp;
  if(prev == null || cur == null || !isFinite(cur) || !isFinite(prev)) return '';
  let val, txt;
  if(pp){
    val = cur - prev;
    if(Math.abs(val) < 1e-9) return '';
    txt = (val >= 0 ? '+' : '') + (val * 100).toFixed(1) + 'pp';
  }else{
    if(prev === 0) return '';
    val = (cur - prev) / Math.abs(prev);
    if(!isFinite(val) || Math.abs(val) < 1e-9) return '';
    txt = (val >= 0 ? '+' : '') + (val * 100).toFixed(1) + '%';
  }
  const rising = val > 0;
  const good = invert ? !rising : rising;
  const cls = good ? 'up' : 'down';
  const arw = rising ? '\u25B2' : '\u25BC';
  const label = opts.label ? esc(opts.label) : '';
  return `<span class="kpi-delta ${cls}"${label?` title="同比${label}"`:''}><span class="arw">${arw}</span>${txt}</span>`;
}
function renderKpis(){
  const t = totalAgg(aggregateByTier2());
  t.signed = signedCustomerIds().size;
  t.partners = cooperationCustomerIds().size;
  const currentRange = resolvedRangeState(state.filters);
  const prevRange = previousMonthRange(currentRange);
  const pt = prevRange ? totalAgg(aggregateByTier2({period:'all',rangeStart:prevRange.start,rangeEnd:prevRange.end})) : null;
  if(pt){
    pt.signed = signedCustomerIds({period:'all',rangeStart:prevRange.start,rangeEnd:prevRange.end}).size;
    pt.partners = cooperationCustomerIds({period:'all',rangeStart:prevRange.start,rangeEnd:prevRange.end, partnerView:state.filters.partnerView}).size;
  }
  const prevLabel = prevRange ? rangeLabel(prevRange) : '';
  const pLabel = rangeLabel(currentRange);
  const rangeActive = !!currentRange.start || !!currentRange.end;
  const exposureRows = (state.data.exposures || []).filter(row=>monthRangeOK(row.month||String(row.date||'').slice(0,7),currentRange.start,currentRange.end));
  const exposureKnown = row=>row.reads!=null&&String(row.reads).trim()!==''&&Number.isFinite(Number(row.reads));
  const exposureReadCount = exposureRows.filter(exposureKnown).length;
  const totalExposure = exposureReadCount ? exposureRows.reduce((sum,row)=>sum+(exposureKnown(row)?Number(row.reads):0),0) : null;
  const exposureReadCoverage = exposureRows.length ? exposureReadCount/exposureRows.length : null;
  const exposureCoverageLabel = exposureReadCoverage==null ? '暂无曝光记录' : `阅读字段覆盖 ${(exposureReadCoverage*100).toFixed(1)}%`;
  const prevExposureRows = prevRange ? (state.data.exposures || []).filter(row=>monthRangeOK(row.month||String(row.date||'').slice(0,7),prevRange.start,prevRange.end)) : [];
  const prevExposure = prevExposureRows.some(exposureKnown) ? prevExposureRows.reduce((sum,row)=>sum+(exposureKnown(row)?Number(row.reads):0),0) : null;
  const attributionDays=attributionWindowDays(),attributionSummary=attributionWindowSummary(),attributionCoverage=attributionSummary?.sign_date_coverage;
  const attributionCoverageLabel=attributionCoverage==null?'签约日期覆盖率未知':`签约日期覆盖 ${(attributionCoverage*100).toFixed(1)}%`;
  const periodLabel = attributionDays?`当前范围签约客户的后续${attributionDays}天`:(rangeActive ? `${pLabel}收入月份` : '全部收入月份');
  const signPeriodLabel = rangeActive ? pLabel : '各收入年份';
  // 只展示当前选中的收入口径, 另两种切换 tab 时再算(配合渲染期缓存, 不重复计算)。
  const revAll = state.filters.revenueView === 'all' ? t.revenue : null;
  const revNew = state.filters.revenueView === 'new' ? t.revenue : null;
  const revExisting = state.filters.revenueView === 'existing' ? t.revenue : null;
  const adCostSummaryForKpi = adCostSummary();
  const adCostWarning = adCostSummaryForKpi.unassigned_rows.length
    ? `${adCostSummaryForKpi.unassigned_rows.length} 条广告日报（¥${fmtMoneyFull(adCostSummaryForKpi.unassigned_spend)}）未关联有效渠道，未计入总投入、CPL 与 ROI`
    : '';
  const adCostWarningHtml = adCostWarning
    ? `<div class="kpi-data-warning" role="status" title="${esc(adCostWarning)}"><span class="kpi-warning-icon" aria-hidden="true">!</span><span>${adCostSummaryForKpi.unassigned_rows.length} 条未归属 · ¥${fmtMoneyFull(adCostSummaryForKpi.unassigned_spend)} 未计入成本</span></div>`
    : '';
  const costDefs = {
    total:{label:'总投入', value:t.cost_total, sub:'展会 + 差旅 + 人力 + 广告投放', tip:adCostWarning},
    exhibition:{label:'展会', value:t.cost_exhibition, sub:'展会/付出成本'},
    travel:{label:'差旅', value:t.cost_travel, sub:'差旅成本'},
    labor:{label:'人力', value:t.cost_labor, sub:'人力成本'},
    [AD_SPEND_COST_KEY]:{label:'广告投放', value:t.cost_ad_spend, sub:'日报实际消耗', tip:'来源：广告投放日报 spend；项目预算不计入实际成本'}
  };
  const selectedCost = costDefs[state.filters.costView] || costDefs.total;
  const selectedCostTip = [...new Set([selectedCost.tip, adCostWarning].filter(Boolean))].join('；');
  const costTabs = Object.entries(costDefs).map(([key, def])=>`<button type="button" data-cost-view="${key}" class="${state.filters.costView===key?'active':''}">${def.label}</button>`).join('');
  const costControl = `<details class="kpi-option-menu"><summary><span>切换费用项</span><i data-lucide="chevron-down" aria-hidden="true"></i></summary><div class="kpi-cost-tabs kpi-option-menu-popover">${costTabs}</div></details>`;
  const windowTip=attributionDays?`以客户签约日为起点统计后续${attributionDays}天收入；当前收入按月记录，因此边界月份按整月近似纳入；${attributionCoverageLabel}`:'';
  const revenueDefs = {
    all:{label:attributionDays?`${attributionDays}天归因收入`:'全部收入', value:revAll, sub:attributionDays?`${periodLabel} · ${attributionCoverageLabel}`:`所有客户在${periodLabel}产生的营业额`, tip:windowTip||'按营业额明细的月份归入当前年份/月,不是按客户签约年份累计'},
    new:{label:attributionDays?`${attributionDays}天新客收入`:'新客户收入', value:revNew, sub:`签约年=${signPeriodLabel}且在${periodLabel}产生的营业额`, tip:windowTip||'新客户按签约年份判断,收入仍按营业额月份归属'},
    existing:{label:attributionDays?`${attributionDays}天跨年收入`:'老客户收入', value:revExisting, sub:attributionDays?`签约年早于收入年份且落在${periodLabel}`:`签约年早于${signPeriodLabel}或未知客户在${periodLabel}产生的营业额`, tip:windowTip||'老客户收入按收入月份统计,不是历史累计收入'}
  };
  const selectedRevenue = revenueDefs[state.filters.revenueView] || revenueDefs.all;
  const revenueTabs = [
    ['all','全部'],
    ['new','新客户'],
    ['existing','老客户']
  ].map(([key,label])=>`<button type="button" data-revenue-view="${key}" class="${state.filters.revenueView===key?'active':''}">${label}</button>`).join('');
  const partnerDefs = {
    revenue:{sub:'有营业额客户', tip:'按当前时间窗统计: 只要客户在当前窗口内产生过正向营业额,就计为合作客户'},
    new:{sub:'新增合作客户', tip:'按当前时间窗和渠道筛选统计: 签约/新增发生在当前窗口,且客户产生过正向营业额,才计为新增合作客户'}
  };
  const selectedPartner = partnerDefs[state.filters.partnerView] || partnerDefs.revenue;
  const partnerTabs = [
    ['revenue','收入客户'],
    ['new','新增合作']
  ].map(([key,label])=>`<button type="button" data-partner-view="${key}" class="${state.filters.partnerView===key?'active':''}">${label}</button>`).join('');
  const cplSelected = new Set(state.filters.cplCosts || COST_COMPONENT_KEYS);
  const cplTabs = [
    `<button type="button" data-cpl-cost="all" class="${cplSelected.size===COST_COMPONENT_KEYS.length&&COST_COMPONENT_KEYS.every(key=>cplSelected.has(key))?'active':''}">全部</button>`,
    `<button type="button" data-cpl-cost="exhibition" class="${cplSelected.has('exhibition')?'active':''}">展会</button>`,
    `<button type="button" data-cpl-cost="travel" class="${cplSelected.has('travel')?'active':''}">差旅</button>`,
    `<button type="button" data-cpl-cost="labor" class="${cplSelected.has('labor')?'active':''}">人力</button>`,
    `<button type="button" data-cpl-cost="${AD_SPEND_COST_KEY}" class="${cplSelected.has(AD_SPEND_COST_KEY)?'active':''}">广告投放</button>`
  ].join('');
  const cplControl = `<details class="kpi-option-menu"><summary><span>选择成本范围</span><i data-lucide="chevron-down" aria-hidden="true"></i></summary><div class="kpi-cost-tabs kpi-option-menu-popover">${cplTabs}</div></details>`;
  const costKeyMap = {total:'cost_total', exhibition:'cost_exhibition', travel:'cost_travel', labor:'cost_labor', [AD_SPEND_COST_KEY]:'cost_ad_spend'};
  const prevCost = pt ? pt[costKeyMap[state.filters.costView] || 'cost_total'] : null;
  const dOpt = {label:prevLabel};
  const validRate=t.leads?t.valid_customers/t.leads:null,oppRate=t.leads?t.opportunities/t.leads:null,signRate=t.leads?t.signed/t.leads:null,kpiRate=value=>value==null?'—':`${(value*100).toFixed(1)}%`;
  const prevValidRate=pt&&pt.leads?pt.valid_customers/pt.leads:null,prevOppRate=pt&&pt.leads?pt.opportunities/pt.leads:null,prevSignRate=pt&&pt.leads?pt.signed/pt.leads:null;
  const targetSummary=window.DashboardTargets?.summary?.((typeof eventToday==='function'?eventToday():new Date().toISOString().slice(0,10)).slice(0,7),state.filters),targetAttainment=targetSummary?.primary_attainment;
  const designRows=window.DashboardDesignRequests?.rows?.()||state.data.design_requests||[],openDesign=designRows.filter(row=>!['completed','cancelled','paused','legacy_unrecorded'].includes(String(row.status||''))).length;
  const groups=[
    {key:'outcome',icon:'badge-dollar-sign',label:'经营结果',hint:'收入、签约与目标兑现',cards:[
      [selectedRevenue.label,'¥'+fmtMoney(selectedRevenue.value),selectedRevenue.sub,`<div class="kpi-cost-tabs">${revenueTabs}</div>`,'revenue-kpi',selectedRevenue.tip,kpiDelta(selectedRevenue.value,pt&&pt.revenue,dOpt),'','revenue'],
      ['签约',fmtNum(t.signed,0),'客户页签约客户数','','','按客户签约时间和当前渠道筛选去重统计',kpiDelta(t.signed,pt&&pt.signed,dOpt),'','customers'],
      ['总ROI',fmtPct(t.roi),`${attributionModeLabel()}收入 / 投入 − 1`,'','','',kpiDelta(t.roi,pt&&pt.roi,{label:prevLabel,pp:true})],
      ['核心目标达成',kpiRate(targetAttainment),targetSummary?.primary_count?`本月签约与收入目标 · ${targetSummary.primary_count}项`:'本月尚未设置签约/收入目标','','target-kpi','只汇总本月已设置的签约和营业额目标；不平均未设置目标的指标','']
    ]},
    {key:'funnel',icon:'funnel',label:'漏斗质量',hint:'从获客到签约的转化效率',cards:[
      ['总线索',fmtNum(t.leads,0),'手填 + 线索池','','','',kpiDelta(t.leads,pt&&pt.leads,dOpt)],
      ['有效线索率',kpiRate(validRate),'有效线索 / 总线索','','','',kpiDelta(validRate,prevValidRate,{label:prevLabel,pp:true})],
      ['商机转化率',kpiRate(oppRate),'商机 / 总线索','','','',kpiDelta(oppRate,prevOppRate,{label:prevLabel,pp:true})],
      ['线索签约率',kpiRate(signRate),'签约客户 / 总线索','','','',kpiDelta(signRate,prevSignRate,{label:prevLabel,pp:true})]
    ]},
    {key:'resource',icon:'shield-alert',label:'资源与风险',hint:'投入、品牌与交付负荷',cards:[
      [selectedCost.label,'¥'+fmtMoney(selectedCost.value),selectedCost.sub,costControl,'cost-kpi',selectedCostTip,kpiDelta(selectedCost.value,prevCost,{label:prevLabel,invert:true}),adCostWarningHtml],
      ['CPL',fmtCpl(t.cpl),`${cplCostLabel()} / 线索`,cplControl,'cpl-kpi','',kpiDelta(t.cpl,pt&&pt.cpl,{label:prevLabel,invert:true})],
      ['总曝光',totalExposure==null?'未采集':fmtNum(totalExposure,0),`仅跟随时间 · ${exposureCoverageLabel}`,'','exposure-kpi','品牌曝光记录中阅读·曝光字段合计；不参与市场渠道筛选；缺失值不按0计入',kpiDelta(totalExposure,prevExposure,dOpt)],
      ['设计待交付',fmtNum(openDesign,0),'未完成、未暂停的设计需求','','design-kpi','来自设计需求池当前业务状态；历史未补录不计入','']
    ]}
  ];
  const cardHtml=c=>{
    const value=c[8]
      ? `<button type="button" class="val kpi-drilldown-value" data-kpi-drilldown="${esc(c[8])}" aria-label="查看${esc(c[0])}客户明细，当前为 ${esc(c[1])}"><span>${c[1]}</span><i data-lucide="chevron-right" aria-hidden="true"></i></button>`
      : `<div class="val">${c[1]}</div>`;
    return `<div class="kpi ${c[4]||''}"${c[5]?` title="${esc(c[5])}"`:''}><div class="kpi-head"><div class="lbl">${c[0]}</div>${c[6]||''}</div>${value}<div class="sub">${c[2]}</div>${c[7]||''}${c[3]||''}</div>`;
  };
  $('kpis').innerHTML=groups.map(group=>`<section class="dashboard-kpi-tier" data-kpi-tier="${group.key}"><div class="dashboard-kpi-tier-head"><span class="dashboard-kpi-tier-icon"><i data-lucide="${group.icon}" aria-hidden="true"></i></span><div><b>${group.label}</b><span>${group.hint}</span></div></div><div class="dashboard-kpi-tier-grid">${group.cards.map(cardHtml).join('')}</div></section>`).join('');
}
function roiStyle(v){
  if(v == null || !isFinite(v)) return 'background:var(--c-surface2);color:var(--c-muted)';
  // 净 ROI: 负值偏红, 0 偏黄, 高正值偏绿。区间按 [-1, 50] 归一。
  const cap = Math.max(-1, Math.min(v, 50));
  const t = (cap + 1) / 51;
  const hue = t * 130;
  const dark=document.documentElement.dataset.theme==='dark';
  return `background:hsl(${hue} 45% ${dark?19:92}%);color:hsl(${hue} 70% ${dark?78:28}%)`;
}
function rankBadge(rank, prefix='TOP'){
  return rank ? `<span class="rank-badge r${rank}">${prefix}${rank}</span>` : '';
}
function topRankMap(rows, key, direction='desc', includeZero=false){
  const vals = rows
    .map(r=>({id:valueRowKey(r), raw:r[key], value:Number(r[key])}))
    .filter(x=>x.raw != null && Number.isFinite(x.value) && (includeZero ? x.value >= 0 : x.value > 0));
  vals.sort((a,b)=> direction === 'asc' ? a.value - b.value : b.value - a.value);
  const map = {};
  vals.slice(0,3).forEach((x,i)=>{ map[x.id] = i + 1; });
  return map;
}
function metricValue(text, rank, prefix='TOP'){
  return rank ? `<span class="rank-wrap">${text}${rankBadge(rank, prefix)}</span>` : text;
}
function renderBar(value, max, text, rank){
  const w = max ? Math.max(0, Math.min(100, value / max * 100)) : 0;
  return `<td class="barcell"><div class="bar" style="width:${w}%"></div><span class="bartxt">${metricValue(text, rank)}</span></td>`;
}
function renderSummaryValueCell(label, valueHtml, exportValue, cls=''){
  return `<td${cls ? ` class="${cls}"` : ''}><span class="summary-cell" data-summary-export="${esc(exportValue || '')}"><span class="summary-col">${esc(label)}</span><b>${valueHtml || '<span class="summary-muted">—</span>'}</b></span></td>`;
}
function valueRowKey(row){ return row.group_id || row.tier3_id || row.tier2_id || row.tier1_id || ''; }
function valueHierarchyMode(ctx){
  if(isConcreteChannelValue(ctx.tier3) || isConcreteChannelValue(ctx.tier2)) return 'tier3';
  if(isConcreteChannelValue(ctx.tier1)) return 'tier2';
  return 'tier1';
}
function aggregateValueRows(rows, identity={}){
  const total=totalAgg(rows), partnerIds=new Set();
  rows.forEach(row=>row._partnerIds?.forEach(id=>partnerIds.add(id)));
  return Object.assign(total, identity, {_partnerIds:partnerIds});
}
function valueRowsByHierarchy(ctx){
  const d=state.data,m=maps(),mode=valueHierarchyMode(ctx);
  if(mode==='tier1'){
    const base=aggregateByTier2({...ctx,tier1:'all',tier2:'all',tier3:'all'});
    return d.channels.tier1.filter(x=>x.active!==false).sort((a,b)=>a.order-b.order).map(t1=>{
      const childRows=base.filter(row=>row.tier1_id===t1.id);
      return aggregateValueRows(childRows,{group_id:t1.id,tier1_id:t1.id,child_count:d.channels.tier2.filter(t2=>t2.active!==false&&t2.tier1_id===t1.id).length,display_level:'tier1'});
    });
  }
  if(mode==='tier2'){
    return aggregateByTier2({...ctx,tier2:'all',tier3:'all'}).map(row=>Object.assign({},row,{group_id:row.tier2_id,display_level:'tier2'}));
  }
  const tier3List=isConcreteChannelValue(ctx.tier3)
    ? [m.act[ctx.tier3]].filter(Boolean)
    : d.activities.filter(a=>!isActivityLeaf(a)&&a.tier2_id===ctx.tier2&&channelEntityActive('tier3',a,m));
  return tier3List.sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||String(a.name||a.code).localeCompare(String(b.name||b.code),'zh-CN')).map(a=>{
    const scoped=aggregateByTier2({...ctx,tier3:a.code});
    return aggregateValueRows(scoped,{group_id:a.code,tier1_id:tier1OfTier2(a.tier2_id),tier2_id:a.tier2_id,tier3_id:a.code,display_level:'tier3'});
  });
}
function valueDimensionCells(row,mode,m){
  if(mode==='tier1') return `<td class="txt">${channelLabelHtml('tier1',row.tier1_id)}</td><td class="txt"><span class="dim">包含 ${row.child_count||0} 个二级渠道</span></td>`;
  if(mode==='tier2') return `<td class="txt">${channelLabelHtml('tier1',row.tier1_id)}</td><td class="txt">${channelLabelHtml('tier2',row.tier2_id,row.tier2_id||'-')}</td>`;
  const activity=m.act[row.tier3_id];
  return `<td class="txt">${channelLabelHtml('tier2',row.tier2_id,row.tier2_id||'-')}</td><td class="txt">${activity?activityLevelTagHtml(activity):esc(row.tier3_id||'-')}</td>`;
}
function renderValueTable(){
  const m = maps();
  const ctx=valueFilterContext(), mode=valueHierarchyMode(ctx);
  const rows = valueRowsByHierarchy(ctx).filter(leadFilterOK);
  const total = totalAgg(rows);
  const maxLead = Math.max(1, ...rows.map(r=>r.leads));
  const maxSigned = Math.max(1, ...rows.map(r=>r.signed));
  const maxPartners = Math.max(1, ...rows.map(r=>r.partners));
  const ranks = {
    leads: topRankMap(rows, 'leads'),
    signed: topRankMap(rows, 'signed'),
    partners: topRankMap(rows, 'partners'),
    cost_exhibition: topRankMap(rows, 'cost_exhibition'),
    cost_travel: topRankMap(rows, 'cost_travel'),
    cost_labor: topRankMap(rows, 'cost_labor'),
    cost_ad_spend: topRankMap(rows, 'cost_ad_spend'),
    cost_total: topRankMap(rows, 'cost_total'),
    revenue: topRankMap(rows, 'revenue'),
    roi: topRankMap(rows, 'roi'),
    valid_rate: topRankMap(rows, 'valid_rate'),
    cpl: topRankMap(rows, 'cpl', 'asc', true)
  };
  const htmlRows = rows.map(r=>{
    const key=valueRowKey(r);
    return `<tr>${valueDimensionCells(r,mode,m)}`+
      renderBar(r.leads,maxLead,fmtNum(r.leads,0),ranks.leads[key]) + `<td>${metricValue(fmtPct(r.valid_rate),ranks.valid_rate[key])}</td>` + renderBar(r.signed,maxSigned,fmtNum(r.signed,0),ranks.signed[key]) + renderBar(r.partners,maxPartners,fmtNum(r.partners,0),ranks.partners[key]) +
      `<td class="num-dim">${metricValue(fmtMoneyFull(r.cost_exhibition),ranks.cost_exhibition[key])}</td><td class="num-dim">${metricValue(fmtMoneyFull(r.cost_travel),ranks.cost_travel[key])}</td><td class="num-dim">${metricValue(fmtMoneyFull(r.cost_labor),ranks.cost_labor[key])}</td><td>${metricValue(fmtMoneyFull(r.cost_total),ranks.cost_total[key])}</td><td>${metricValue(fmtMoneyFull(r.revenue),ranks.revenue[key])}</td><td>${metricValue(`<span class="roi" style="${roiStyle(r.roi)}">${fmtPct(r.roi)}</span>`,ranks.roi[key])}</td><td>${metricValue(fmtCpl(r.cpl),ranks.cpl[key],'低')}</td><td class="num-dim">${metricValue(fmtMoneyFull(r.cost_ad_spend),ranks.cost_ad_spend[key])}</td></tr>`;
  }).join('');
  const totalLeads = fmtNum(total.leads,0), totalValidRate = fmtPct(total.valid_rate), totalSigned = fmtNum(total.signed,0), totalPartners = fmtNum(total.partners,0);
  const totalCostExhibition = fmtMoneyFull(total.cost_exhibition), totalCostTravel = fmtMoneyFull(total.cost_travel), totalCostLabor = fmtMoneyFull(total.cost_labor);
  const totalCostAdSpend = fmtMoneyFull(total.cost_ad_spend);
  const totalCost = fmtMoneyFull(total.cost_total), totalRevenue = fmtMoneyFull(total.revenue), totalRoi = fmtPct(total.roi), totalCpl = fmtCpl(total.cpl);
  const headers=mode==='tier1'?['一级渠道','汇总范围']:mode==='tier2'?['一级渠道','二级渠道']:['二级渠道','三级渠道'];
  const sum = `<tr class="table-summary-row"><td class="txt"><span class="summary-label"><b>汇总</b><span>当前${headers[1]} ${rows.length} 行</span></span></td>`+
    renderSummaryValueCell(headers[1], '<span class="summary-muted">—</span>', '-', 'txt')+
    renderSummaryValueCell('线索量', totalLeads, totalLeads)+
    renderSummaryValueCell('有效率', totalValidRate, totalValidRate)+
    renderSummaryValueCell('签约客户数', totalSigned, totalSigned)+
    renderSummaryValueCell('合作客户', totalPartners, totalPartners)+
    renderSummaryValueCell('费用投入', totalCostExhibition, totalCostExhibition, 'num-dim')+
    renderSummaryValueCell('差旅成本', totalCostTravel, totalCostTravel, 'num-dim')+
    renderSummaryValueCell('人员成本', totalCostLabor, totalCostLabor, 'num-dim')+
    renderSummaryValueCell('总投入', totalCost, totalCost)+
    renderSummaryValueCell('总收入', totalRevenue, totalRevenue)+
    renderSummaryValueCell('ROI', `<span class="roi" style="${roiStyle(total.roi)}">${totalRoi}</span>`, totalRoi)+
    renderSummaryValueCell('CPL', totalCpl, totalCpl)+
    renderSummaryValueCell('广告投放', totalCostAdSpend, totalCostAdSpend, 'num-dim')+
    `</tr>`;
  $('value-table').innerHTML = `<thead><tr><th class="txt">${headers[0]}</th><th class="txt">${headers[1]}</th><th>线索量</th><th>有效率</th><th>签约客户数</th><th>合作客户</th><th class="num-dim">费用投入</th><th class="num-dim">差旅成本</th><th class="num-dim">人员成本</th><th>总投入</th><th>总收入</th><th>ROI</th><th>CPL</th><th class="num-dim">广告投放</th></tr></thead><tbody>${htmlRows}</tbody><tfoot class="table-summary-foot" data-built-in-summary="true">${sum}</tfoot>`;
  finishTable('value-table', state.filters.valueFreeze);
}
function allMonths(){
  const months = new Set(state.data.revenues.map(r=>r.month));
  return [...months].sort((a,b)=>b.localeCompare(a));
}
function renderPivot(){
  const m = maps();
  const ctx = valueFilterContext();
  const valueRows = aggregateByTier2(ctx).filter(leadFilterOK);
  const visibleTier2 = new Set(valueRows.map(r=>r.tier2_id));
  const restrictByLead = (state.valueUi?.leads || 'all') !== 'all';
  const selectedTier3 = tier3Value(ctx);
  const months = allMonths().filter(mon=>revenuePeriodOK(mon, ctx));
  const monthSet = new Set(months);
  const customerVisible = c=>{
    const units = customerAttributionUnits(c, ctx, m).filter(u=>u.tier2_id && channelOK(u.tier2_id, ctx));
    if(!units.length) return false;
    if(!restrictByLead) return true;
    return units.some(u=>visibleTier2.has(u.tier2_id));
  };
  const revMap = new Map();
  state.data.revenues.forEach(r=>{
    if(!monthSet.has(r.month)) return;
    const c = m.cust[r.customer];
    if(!c || !customerVisible(c) || !revenueRowMatchesView(r, c, ctx)) return;
    const key = r.customer + '|' + r.month;
    revMap.set(key, (revMap.get(key) || 0) + (n(r.amount) || 0));
  });
  const custs = state.data.customers
    .filter(customerVisible)
    .map(c=>({customer:c, total:months.reduce((sum, mon)=>sum + (n(revMap.get(c.id+'|'+mon)) || 0), 0)}))
    .filter(x=>x.total > 0)
    .sort((a,b)=>(a.customer.seq||a.customer.id).localeCompare(b.customer.seq||b.customer.id, 'zh-CN', {numeric:true}));
  const head = `<thead><tr><th class="txt">客户简称</th><th class="txt">渠道</th>${months.map(m=>`<th>${m}</th>`).join('')}<th>总计</th></tr></thead>`;
  const rows = custs.map(({customer:c,total})=>{
    return `<tr><td class="txt">${esc(c.short || c.name || c.id)}</td><td class="txt">${customerChannelBadgesHtml(c)}</td>`+
      months.map(mon=>`<td>${revMap.has(c.id+'|'+mon) ? fmtMoneyFull(revMap.get(c.id+'|'+mon)) : '-'}</td>`).join('')+
      `<td>${fmtMoneyFull(total)}</td></tr>`;
  }).join('');
  $('pivot-table').innerHTML = head + `<tbody>${rows}</tbody>`;
  $('pivot-count').textContent = `${custs.length} 个有收入客户 · ${months.length} 个月 · 跟随上方筛选`;
  finishTable('pivot-table', state.filters.pivotFreeze);
  // 走势视图: 复用客户营业额走势的渲染, 但数据跟随顶部渠道筛选(本透视的客户与月份)
  const trendRows = custs.map(({customer:c})=>{
    const name = c.short || c.name || c.id;
    const monthsMap = {};
    let total = 0;
    months.forEach(mon=>{ const v = n(revMap.get(c.id+'|'+mon)) || 0; if(v){ monthsMap[mon] = v; total += v; } });
    return {id:c.id, name, fullName:c.name || name, months:monthsMap, total};
  }).filter(r=>r.total > 0);
  renderPivotTrend(months, trendRows);
  applyPivotView();
}
function applyPivotView(){
  const mode = state.filters.pivotView === 'trend' ? 'trend' : 'table';
  const seg = $('pivot-view-mode');
  if(seg) seg.querySelectorAll('button').forEach(b=>b.classList.toggle('active', b.dataset.pv === mode));
  const tableWrap = $('pivot-table-wrap'), trendWrap = $('pivot-trend');
  const freezeWrap = $('pivot-freeze-wrap'), rowsWrap = $('pivot-rows-wrap'), scrollActs = $('pivot-scroll-actions');
  if(tableWrap) tableWrap.style.display = mode === 'trend' ? 'none' : '';
  if(trendWrap) trendWrap.style.display = mode === 'trend' ? '' : 'none';
  if(freezeWrap) freezeWrap.style.display = mode === 'trend' ? 'none' : '';
  if(rowsWrap) rowsWrap.style.display = mode === 'trend' ? 'none' : '';
  if(scrollActs) scrollActs.style.display = mode === 'trend' ? 'none' : '';
}
function renderPivotTrend(months, rows){
  const wrap = $('pivot-trend');
  if(!wrap) return;
  const scope = '跟随上方筛选';
  if(!months.length || !rows.length){
    wrap.innerHTML = `<div class="trend-head"><div class="trend-title">客户营业额走势</div><span class="trend-note">${scope}</span></div><div class="trend-box"><div class="trend-empty">当前筛选条件下暂无可展示的营业额走势</div></div>`;
    return;
  }
  const sorted = rows.slice().sort((a,b)=>b.total-a.total);
  const width = Math.max(760, 120 + months.length * 70);
  const height = 360;
  const pad = {l:72,r:28,t:28,b:58};
  const plotW = width - pad.l - pad.r;
  const plotH = height - pad.t - pad.b;
  const maxVal = Math.max(1, ...sorted.flatMap(row=>months.map(mon=>row.months[mon] || 0)));
  const niceMax = maxVal <= 0 ? 1 : maxVal * 1.08;
  const x = i => pad.l + (months.length === 1 ? plotW / 2 : i * plotW / (months.length - 1));
  const y = v => pad.t + plotH - ((v || 0) / niceMax * plotH);
  const ticks = [0,.25,.5,.75,1].map(pp=>{
    const val = niceMax * pp; const yy = y(val);
    return `<line class="trend-grid" x1="${pad.l}" y1="${yy}" x2="${width-pad.r}" y2="${yy}"></line><text class="trend-label" x="${pad.l-10}" y="${yy+4}" text-anchor="end">${esc(fmtMoney(val))}</text>`;
  }).join('');
  const xLabels = months.map((mon,i)=>`<text class="trend-label" x="${x(i)}" y="${height-24}" text-anchor="middle">${esc(mon)}</text>`).join('');
  const lines = sorted.map((row,idx)=>{
    const color = trendColor(idx);
    const pts = months.map((mon,i)=>`${x(i)},${y(row.months[mon] || 0)}`).join(' ');
    const dots = months.map((mon,i)=>{
      const v = row.months[mon] || 0;
      return `<circle class="trend-dot" cx="${x(i)}" cy="${y(v)}" r="${v ? 3.5 : 2.2}" fill="${color}"><title>${esc(row.name)} · ${esc(mon)} · ¥${esc(fmtMoneyFull(v))}</title></circle>`;
    }).join('');
    return `<polyline class="trend-line" data-trend-idx="${idx}" points="${pts}" stroke="${color}"><title>${esc(row.name)} · 合计 ¥${esc(fmtMoneyFull(row.total))}</title></polyline>${dots}`;
  }).join('');
  const showLegend = state.filters.pivotTrendLegend === true;
  const legend = sorted.map((row,idx)=>`<span data-trend-idx="${idx}" title="${esc(row.fullName)}"><i class="legend-dot" style="background:${trendColor(idx)}"></i>${esc(row.name)} ¥${esc(fmtMoney(row.total))}</span>`).join('');
  const legendBlock = `<div class="trend-legend-toggle"><button class="toolbtn small" id="pivot-trend-legend">${showLegend ? '隐藏图例' : '显示全部图例'}</button><span class="trend-note">点击折线高亮并显示客户简称</span></div>` +
    (showLegend ? `<div class="trend-legend">${legend}</div>` : '');
  wrap.innerHTML = `<div class="trend-head"><div class="trend-title">客户营业额走势</div><span class="trend-note">${scope} · ${sorted.length} 个客户 · ${months[0]} 至 ${months[months.length-1]}</span></div>
    <div class="trend-box"><svg class="trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="客户营业额走势图">
      ${ticks}
      <line class="trend-axis" x1="${pad.l}" y1="${pad.t}" x2="${pad.l}" y2="${height-pad.b}"></line>
      <line class="trend-axis" x1="${pad.l}" y1="${height-pad.b}" x2="${width-pad.r}" y2="${height-pad.b}"></line>
      ${xLabels}${lines}
    </svg>${legendBlock}</div>`;
  bindTrendInteractions(wrap, sorted, {width, pad, x, y, months});
  const toggle = wrap.querySelector('#pivot-trend-legend');
  if(toggle) toggle.addEventListener('click', ()=>{ state.filters.pivotTrendLegend = !state.filters.pivotTrendLegend; persist(); renderPivot(); });
}
function renderSelects(){
  const d = state.data, m = maps();
  renderCustomerChannelInputs(d, m);
  renderProductPicker();
  renderActivityChannelInputs(d, m);
  renderLeadChannelInputs();
  renderLeadTypeOptions($('l-type')?.value || '货代同行');
  renderLeadDemandPicker();
  renderLeadOwnerPicker();
  renderLeadCountryPicker();
  renderLeadCustomerOptions($('l-customer')?.value || '');
  syncActivityCodePreview();
  renderRevenueCustomerPicker();
  const acts = d.activities.slice().sort((a,b)=>(b.year||0)-(a.year||0) || String(a.code).localeCompare(String(b.code)));
  renderCustomerActivityPicker();
  renderListFilterControls(d, m, acts);
}
function renderActivityChannelInputs(d, m){
  const tier1El = $('a-tier1');
  const tier2El = $('a-tier2');
  const tier3El = $('a-tier3');
  const tier4El = $('a-tier4');
  const selectedTier2 = tier2El?.value || '';
  const selectedTier4 = tier4El?.value || '';
  const selectedTier3 = tier3El?.value || (selectedTier4 ? m.t4[selectedTier4]?.tier3_code || '' : '');
  const t3 = selectedTier3 ? m.act[selectedTier3] : null;
  const derivedTier2 = t3?.tier2_id || selectedTier2;
  const derivedTier1 = derivedTier2 ? tier1OfTier2(derivedTier2) : '';
  const currentTier1 = tier1El?.value || derivedTier1 || '';
  const tier1List = d.channels.tier1.filter(x=>x.active!==false);
  if(currentTier1 && m.t1[currentTier1] && !tier1List.some(x=>x.id===currentTier1)) tier1List.push(m.t1[currentTier1]);
  const tier1Opts = tier1List.sort((a,b)=>(a.order||0)-(b.order||0)).map(t1=>`<option value="${esc(t1.id)}">${esc(t1.name)}</option>`).join('');
  tier1El.innerHTML = '<option value="">请选择</option>' + tier1Opts;
  tier1El.value = currentTier1;

  const tier2List = tier1El.value ? d.channels.tier2.filter(x=>x.active!==false && x.tier1_id === tier1El.value) : [];
  if(derivedTier2 && m.t2[derivedTier2] && m.t2[derivedTier2].tier1_id === tier1El.value && !tier2List.some(x=>x.id===derivedTier2)) tier2List.push(m.t2[derivedTier2]);
  tier2List.sort((a,b)=>(a.order||0)-(b.order||0));
  const emptyLabel = tier1El.value ? '请选择' : '先选择一级渠道';
  tier2El.innerHTML = `<option value="">${emptyLabel}</option>` + tier2List.map(t2=>`<option value="${esc(t2.id)}">${esc(t2.name)}</option>`).join('');
  if(derivedTier2 && tier2List.some(t2=>t2.id === derivedTier2)) tier2El.value = derivedTier2;
  setControlDisabled(tier2El, !tier1El.value);

  const tier3List = tier2El.value
    ? d.activities.filter(a=>!isActivityLeaf(a) && a.tier2_id === tier2El.value && (channelEntityActive('tier3', a, m) || a.code === selectedTier3))
      .sort((a,b)=>String(b.date || '').localeCompare(String(a.date || '')) || String(a.name || a.code).localeCompare(String(b.name || b.code), 'zh-CN'))
    : [];
  tier3El.innerHTML = `<option value="">${tier2El.value ? '请选择三级渠道' : '先选二级渠道'}</option>` + tier3List.map(a=>`<option value="${esc(a.code)}">${esc(a.name || a.code)}</option>`).join('');
  if(selectedTier3 && tier3List.some(a=>a.code === selectedTier3)) tier3El.value = selectedTier3;
  setControlDisabled(tier3El, !tier2El.value);

  const tier4List = tier3El.value
    ? (d.channels.tier4 || []).filter(t4=>(t4.active!==false || t4.id === selectedTier4) && t4.tier3_code === tier3El.value)
      .sort((a,b)=>(a.order||0)-(b.order||0) || String(a.name || a.id).localeCompare(String(b.name || b.id), 'zh-CN'))
    : [];
  tier4El.innerHTML = `<option value="">${tier3El.value ? '请选择四级渠道' : '先选三级渠道'}</option>` + tier4List.map(t4=>`<option value="${esc(t4.id)}">${esc(t4.name || t4.id)}</option>`).join('');
  if(selectedTier4 && tier4List.some(t4=>t4.id === selectedTier4)) tier4El.value = selectedTier4;
  setControlDisabled(tier4El, !tier3El.value);
  setControlDisabled('a-add-tier3', !tier2El.value);
  setControlDisabled('a-add-tier4', !tier3El.value);
  renderActivityChannelTags(m);
}
function renderActivityChannelTags(m){
  const t1Id = $('a-tier1').value || '';
  const t2Id = $('a-tier2').value || '';
  const t3Id = $('a-tier3')?.value || '';
  const t4Id = $('a-tier4')?.value || '';
  const t1 = m.t1[t1Id];
  const t2 = m.t2[t2Id];
  const t3 = m.act[t3Id];
  const t4 = m.t4[t4Id];
  const palette = channelPalette(t1Id || t2?.tier1_id);
  $('a-tier1-tag').innerHTML = t1 ? channelLabelHtml('tier1', t1.id) : '';
  $('a-tier2-tag').innerHTML = t2 ? channelLabelHtml('tier2', t2.id) : '';
  if($('a-tier3-tag')) $('a-tier3-tag').innerHTML = t3 ? activityLevelTagHtml(t3) : '';
  if($('a-tier4-tag')) $('a-tier4-tag').innerHTML = t4 ? tier4TagHtml(t4) : '';
  if($('a-tier3-name')) {
    $('a-tier3-name').value = t3?.name || '';
    $('a-tier3-name').disabled = !t3;
  }
  if($('a-tier4-name')) {
    $('a-tier4-name').value = t4?.name || '';
    $('a-tier4-name').disabled = !t4;
  }
  if($('a-name')) $('a-name').value = t4?.name || '';
  $('a-tier1').style.background = t1 ? palette.softBg : 'var(--c-surface)';
  $('a-tier1').style.borderColor = t1 ? palette.strongBorder : 'var(--line)';
  $('a-tier2').style.background = t2 ? palette.softBg : 'var(--c-surface)';
  $('a-tier2').style.borderColor = t2 ? palette.softBorder : 'var(--line)';
  if($('a-tier3')){
    $('a-tier3').style.background = t3 ? palette.softBg : 'var(--c-surface)';
    $('a-tier3').style.borderColor = t3 ? palette.softBorder : 'var(--line)';
  }
  if($('a-tier4')){
    $('a-tier4').style.background = t4 ? palette.softBg : 'var(--c-surface)';
    $('a-tier4').style.borderColor = t4 ? palette.softBorder : 'var(--line)';
  }
}
function renderCustomerChannelTag(){
  const m = maps();
  const t1Id = $('c-tier1')?.value || '';
  const t2Id = $('c-tier2')?.value || '';
  const t1 = m.t1[t1Id];
  const t2 = m.t2[t2Id];
  const palette = channelPalette(t1Id || t2?.tier1_id);
  if($('c-tier1-tag')) $('c-tier1-tag').innerHTML = t1 ? channelLabelHtml('tier1', t1.id) : '';
  if($('c-tier2-tag')) $('c-tier2-tag').innerHTML = t2 ? channelLabelHtml('tier2', t2.id) : '';
  if($('c-tier1')){
    $('c-tier1').style.background = t1 ? palette.softBg : 'var(--c-surface)';
    $('c-tier1').style.borderColor = t1 ? palette.strongBorder : 'var(--line)';
  }
  if($('c-tier2')){
    $('c-tier2').style.background = t2 ? palette.softBg : 'var(--c-surface)';
    $('c-tier2').style.borderColor = t2 ? palette.softBorder : 'var(--line)';
  }
}
function renderCustomerChannelInputs(d, m){
  if(!$('c-tier1') || !$('c-tier2')) return;
  const tier1El = $('c-tier1');
  const tier2El = $('c-tier2');
  const selectedTier2 = tier2El.value || '';
  const derivedTier1 = selectedTier2 ? tier1OfTier2(selectedTier2) : '';
  const currentTier1 = tier1El.value || derivedTier1 || '';
  tier1El.innerHTML = '<option value="">请选择</option>' + d.channels.tier1.filter(x=>x.active!==false).sort((a,b)=>a.order-b.order).map(t1=>`<option value="${esc(t1.id)}">${esc(t1.name)}</option>`).join('');
  tier1El.value = currentTier1;
  const tier2List = tier1El.value ? d.channels.tier2.filter(x=>x.active!==false && x.tier1_id === tier1El.value).sort((a,b)=>a.order-b.order) : [];
  const emptyLabel = tier1El.value ? '请选择' : '先选择一级渠道';
  tier2El.innerHTML = `<option value="">${emptyLabel}</option>` + tier2List.map(t2=>`<option value="${esc(t2.id)}">${esc(t2.name)}</option>`).join('');
  if(selectedTier2 && tier2List.some(t2=>t2.id === selectedTier2)) tier2El.value = selectedTier2;
  setControlDisabled(tier2El, !tier1El.value);
  renderCustomerChannelTag();
}
function setCustomerActivityDraft(codes){
  const seen = new Set();
  state.customerActivityDraft = (codes || []).filter(code=>{
    if(!code || seen.has(code)) return false;
    seen.add(code); return true;
  });
  renderCustomerActivityPicker();
  renderCustomerFormChannelIssues();
}
function addCustomerActivity(code){
  if(!code || code === 'all') return;
  const a = maps().act[code];
  if(!a){
    toast('未找到这个三级渠道');
    return;
  }
  const currentTier2 = $('c-tier2')?.value || '';
  if(!currentTier2){
    toast('请先选择二级渠道');
    renderCustomerActivityPicker();
    return;
  }
  if(a.tier2_id !== currentTier2){
    toast('该三级渠道不属于当前二级渠道,请先切换二级渠道');
    renderCustomerActivityPicker();
    return;
  }
  state.customerActivityUi.activity = code;
  setCustomerActivityDraft([...(state.customerActivityDraft || []), code]);
}
function removeCustomerActivity(code){
  setCustomerActivityDraft((state.customerActivityDraft || []).filter(x=>x !== code));
}
async function addTier3FromCustomer(opts={}){
  const ui = state.customerActivityUi || {tier1:'all',tier2:'all',activity:'all'};
  let tier2 = $('c-tier2')?.value || (ui.tier2 !== 'all' ? ui.tier2 : '');
  if(!tier2){
    toast('请先选择二级渠道');
    return null;
  }
  const name = prompt('三级渠道名称,如 宁波展、物博会、官网询盘');
  if(!name) return null;
  const year = n($('c-year')?.value) || ($('c-date')?.value ? Number($('c-date').value.slice(0,4)) : new Date().getFullYear());
  const code = generateTier3Code(year, name);
  const before=clone(state.data),beforeUi=cloneChannelUi();
  state.data.activities.push({code, seq:null, tier2_id:tier2, tier2_raw:null, date:$('c-date')?.value || null, name:name.trim(), year,
    target:0, leads_actual:0, valid_customers:0, opportunities:0, signed:0, partners:0, cost_exhibition:0, cost_travel:0, cost_labor:0});
  if(!await persistChannelChange(before,beforeUi,'从客户表单新增三级渠道','三级渠道新增失败',opts.button || null)) return null;
  state.customerActivityUi.tier1 = tier1OfTier2(tier2) || 'all';
  state.customerActivityUi.tier2 = tier2;
  state.customerActivityUi.activity = code;
  addCustomerActivity(code);
  renderAll();
  toast('三级渠道已新增并选中');
  return code;
}
async function addTier3FromLead(opts={}){
  const tier2 = $('l-tier2')?.value || '';
  if(!tier2){ toast('请先选择二级渠道'); return null; }
  const name = prompt('三级渠道名称,如 宁波展、物博会、官网询盘');
  if(!name || !name.trim()) return null;
  const year = $('l-date')?.value ? Number($('l-date').value.slice(0,4)) : new Date().getFullYear();
  const code = generateTier3Code(year, name);
  const before=clone(state.data),beforeUi=cloneChannelUi();
  state.data.activities.push({code, seq:null, tier2_id:tier2, tier2_raw:null, date:$('l-date')?.value || null, name:name.trim(), year,
    target:0, leads_actual:0, valid_customers:0, opportunities:0, signed:0, partners:0, cost_exhibition:0, cost_travel:0, cost_labor:0});
  if(!await persistChannelChange(before,beforeUi,'从线索表单新增三级渠道','三级渠道新增失败',opts.button || null)) return null;
  renderAll();
  renderLeadChannelInputs(tier2, code);
  toast('三级渠道已新增并选中');
  return code;
}
function renderCustomerActivityPicker(){
  if(!$('c-act-code')) return;
  const d = state.data;
  const ui = state.customerActivityUi || {tier1:'all',tier2:'all',activity:'all',tier4:'all'};
  const tier1 = $('c-tier1')?.value || '';
  const tier2 = $('c-tier2')?.value || '';
  const tier4El = $('c-tier4');
  ui.tier1 = tier1 || 'all';
  ui.tier2 = tier2 || 'all';

  if(!tier2){
    $('c-act-code').innerHTML = '<option value="all">先选择二级渠道</option>';
    $('c-act-code').value = 'all';
    $('c-act-code').disabled = true;
    $('c-act-add-tier3').disabled = true;
    if(tier4El){
      tier4El.innerHTML = '<option value="all">先选择三级渠道</option>';
      tier4El.value = 'all';
      tier4El.disabled = true;
    }
    if($('c-act-add-tier4')) $('c-act-add-tier4').disabled = true;
    ui.activity = 'all';
    ui.tier4 = 'all';
    state.customerActivityUi = ui;
    return;
  }

  $('c-act-code').disabled = false;
  $('c-act-add-tier3').disabled = false;
  const filteredActs = d.activities.slice().filter(a=>!isActivityLeaf(a) && a.tier2_id === tier2)
    .sort((a,b)=>String(b.date || '').localeCompare(String(a.date || '')) || String(a.name || a.code).localeCompare(String(b.name || b.code), 'zh-CN'));
  $('c-act-code').innerHTML = '<option value="all">选择三级渠道</option>' + filteredActs.map(a=>`<option value="${esc(a.code)}">${esc(a.name || a.code)}</option>`).join('');
  if(ui.activity === 'all' && state.customerActivityDraft?.length){
    const first = state.customerActivityDraft[0];
    const firstAct = maps().act[first];
    ui.activity = firstAct?.tier3_parent_code || first;
    if(firstAct?.tier4_id) ui.tier4 = firstAct.tier4_id;
  }
  if(!['all',...filteredActs.map(a=>a.code)].includes(ui.activity)) ui.activity = 'all';
  $('c-act-code').value = ui.activity;

  if(tier4El){
    const t4List = (d.channels.tier4 || []).filter(t4=>t4.active!==false && t4.tier3_code === ui.activity)
      .sort((a,b)=>(a.order||0)-(b.order||0) || String(a.name || a.id).localeCompare(String(b.name || b.id), 'zh-CN'));
    tier4El.disabled = ui.activity === 'all';
    tier4El.innerHTML = `<option value="all">${ui.activity === 'all' ? '先选择三级渠道' : '选择四级渠道'}</option>` + t4List.map(t4=>`<option value="${esc(t4.id)}">${esc(t4.name || t4.id)}</option>`).join('');
    if(!['all',...t4List.map(t4=>t4.id)].includes(ui.tier4)) ui.tier4 = 'all';
    tier4El.value = ui.tier4;
  }
  const selectedT4 = maps().t4[ui.tier4];
  if($('c-tier4-name')){
    $('c-tier4-name').value = selectedT4?.name || '';
    $('c-tier4-name').disabled = !selectedT4;
  }
  if($('c-act-add-tier4')) $('c-act-add-tier4').disabled = ui.activity === 'all';
  const selected = ui.activity !== 'all' ? ui.activity : '';
  state.customerActivityDraft = selected ? [selected] : [];
  state.customerActivityUi = ui;
}
// table-workspaces.js: classic-script API loaded by index.html.
// channel-management.js: classic-script API loaded by index.html.
function slugActivityName(name){
  return String(name || '').trim().replace(/\s+/g, '').replace(/[\\/:*?"<>|#%&{}$!@`=+]/g, '');
}
function channelNameForCode(name){
  const text = String(name || '').trim();
  if(!text) return '';
  if(/^新[三四]级渠道(?:[-_ ]?\d+)?$/.test(text)) return '';
  if(/^未命名/.test(text)) return '';
  return slugActivityName(text);
}
function activityCodeMonth(year){
  const date = $('a-date')?.value || '';
  if(date && /^\d{4}-\d{2}/.test(date)) return date.slice(0,7).replace('-', '');
  return `${year || new Date().getFullYear()}01`;
}
function uniqueActivityCodeByParts(month, parts){
  const currentCode = state.editingActivity || '';
  const used = new Set(state.data.activities.map(a=>String(a.code||'')).filter(c=>c && c !== currentCode));
  return uniqueActivityCodeFromUsed(month, parts, used);
}
function activityCodeParts(){
  const m = maps();
  const tier3 = m.act[$('a-tier3')?.value || ''];
  const tier4 = m.t4[$('a-tier4')?.value || ''];
  return [$('a-tier3-name')?.value.trim() || tier3?.name, $('a-tier4-name')?.value.trim() || tier4?.name];
}
function generateActivityCode(year, tier2Id){
  const month = activityCodeMonth(year);
  return uniqueActivityCodeByParts(month, activityCodeParts());
}
function uniqueActivityCode(month, namePart){
  return uniqueActivityCodeByParts(month, [namePart]);
}
function generateTier3Code(year, name){
  const month = `${year || new Date().getFullYear()}01`;
  return uniqueActivityCodeByParts(month, [name]);
}
async function renameTier3(code, rawName, opts={}){
  const a = state.data.activities.find(x=>x.code===code);
  const name = String(rawName || '').trim();
  if(!a || isActivityLeaf(a) || !name) return false;
  if(a.name === name && !opts.beforeData) return true;
  const before = opts.beforeData || clone(state.data), beforeUi = opts.beforeUi || cloneChannelUi();
  a.name = name;
  clearMapsCache();
  if(opts.persist !== false && !await persistChannelChange(before,beforeUi,'重命名三级渠道','三级渠道名称保存失败',opts.button || null)) return false;
  if(opts.render) renderAll();
  return true;
}
async function renameTier4(id, rawName, opts={}){
  const t4 = state.data.channels.tier4.find(x=>x.id===id);
  const name = String(rawName || '').trim();
  if(!t4 || !name) return false;
  if(t4.name === name && !opts.beforeData) return true;
  const before = opts.beforeData || clone(state.data), beforeUi = opts.beforeUi || cloneChannelUi();
  t4.name = name;
  state.data.activities.forEach(a=>{
    if(a.tier4_id !== id) return;
    a.tier4_name = name;
    if(isActivityLeaf(a)) a.name = name;
  });
  clearMapsCache();
  if(opts.persist !== false && !await persistChannelChange(before,beforeUi,'重命名四级渠道','四级渠道名称保存失败',opts.button || null)) return false;
  if(opts.render) renderAll();
  return true;
}
function syncActivityCodePreview(){
  const codeEl = $('a-code');
  if(!codeEl) return;
  const year = n($('a-year').value) || ($('a-date').value ? Number($('a-date').value.slice(0,4)) : null);
  const canAuto = !!year;
  const isManual = codeEl.dataset.manual === 'true';
  if(canAuto && !isManual){
    const next = generateActivityCode(year, $('a-tier4').value);
    codeEl.value = next;
    codeEl.dataset.auto = 'true';
    codeEl.dataset.lastAuto = next;
  } else if(!canAuto && codeEl.dataset.auto === 'true' && !isManual){
    codeEl.value = '';
    codeEl.dataset.auto = 'false';
    codeEl.dataset.lastAuto = '';
  }
}
function clearActivityForm(){
  resetEntryFormTab('activity');
  state.editingActivity = null; $('act-editing').textContent='';
  ['a-code','a-name','a-date','a-year','a-target','a-leads','a-valid','a-opp','a-signed','a-partners','a-cexh','a-ctrv','a-clab','a-note'].forEach(id=>$(id).value='');
  $('a-year').value = '2026';
  $('a-lead-mode').value = 'auto';
  $('a-code').dataset.manual='false'; $('a-code').dataset.auto='false'; $('a-code').dataset.lastAuto='';
  $('a-tier1').value=''; $('a-tier2').value=''; $('a-tier3').value=''; $('a-tier4').value=''; renderActivityChannelInputs(state.data, maps());
  renderActivityLeadsHint(null);
  renderActivitySignedHint(null);
}
async function saveActivity(){
  const year = n($('a-year').value) || ($('a-date').value ? Number($('a-date').value.slice(0,4)) : new Date().getFullYear());
  const tier2 = $('a-tier2').value;
  const tier3 = $('a-tier3').value;
  const tier4 = $('a-tier4').value;
  const m = maps();
  const parent = m.act[tier3];
  const t4 = m.t4[tier4];
  const name = (t4?.name || '').trim();
  if(!tier2 || !tier3 || !tier4 || !name){ toast('市场活动需要选择二级、三级和四级渠道'); revealFormField(!tier2?'a-tier2':!tier3?'a-tier3':'a-tier4',{focus:true}); return; }
  if(parent?.tier2_id !== tier2){ toast('三级渠道与二级渠道不匹配,请重新选择'); revealFormField('a-tier3',{focus:true}); return; }
  if(t4?.tier3_code !== tier3){ toast('四级渠道与三级渠道不匹配,请重新选择'); revealFormField('a-tier4',{focus:true}); return; }
  $('a-name').value = name;
  const code = $('a-code').value.trim() || generateActivityCode(year, tier4);
  const oldActivity = state.editingActivity ? state.data.activities.find(a=>a.code===state.editingActivity) : null;
  const keepAsTier3Node = oldActivity && !isActivityLeaf(oldActivity) && oldActivity.code === tier3;
  const recordName = keepAsTier3Node ? (parent?.name || oldActivity.name || name) : name;
  const obj = {code, seq:null, tier2_id:tier2, tier2_raw:null, tier4_id:tier4, tier4_name:name, date:$('a-date').value||null, name:recordName, year, lead_count_mode:$('a-lead-mode').value || 'auto',
    target:n($('a-target').value), leads_actual:n($('a-leads').value), valid_customers:n($('a-valid').value), opportunities:n($('a-opp').value), signed:0, partners:n($('a-partners').value),
    cost_exhibition:n($('a-cexh').value), cost_travel:n($('a-ctrv').value), cost_labor:n($('a-clab').value),
    note:$('a-note').value.trim() || null};
  if(oldActivity?.active === false) obj.active = false;
  if(!keepAsTier3Node) obj.tier3_parent_code = tier3;
  const before = clone(state.data);
  const i = state.data.activities.findIndex(a=>a.code === (state.editingActivity || code));
  if(i >= 0){
    const old = state.data.activities[i];
    if(old?.tier2_id && old.tier2_id !== tier2) syncActivityTier2References(old.code, old.tier2_id, tier2);
    state.data.activities[i] = obj;
    if(state.editingActivity && state.editingActivity !== code){
      state.data.customers.forEach(c=>{ c.activity_codes=(c.activity_codes||[]).map(x=>x===state.editingActivity?code:x); });
      (state.data.leads || []).forEach(l=>{ if(l.activity_code===state.editingActivity) l.activity_code=code; });
      (state.data.ad_campaigns || []).forEach(c=>{ if(c.activity_code===state.editingActivity) c.activity_code=code; });
      (state.data.channels.tier4 || []).forEach(t=>{ if(t.tier3_code===state.editingActivity) t.tier3_code=code; });
      state.data.activities.forEach(a=>{ if(a.tier3_parent_code===state.editingActivity) a.tier3_parent_code=code; });
    }
  }
  else if(state.data.activities.some(a=>a.code===code)){ toast('市场活动编码已存在'); return; }
  else state.data.activities.push(obj);
  if(!await persistStateChange(before, '保存市场活动', {button:'a-save',failurePrefix:'市场活动保存失败'})) return;
  clearActivityForm(); renderAll(); toast('市场活动已保存');
}
function editActivity(code){
  const a = state.data.activities.find(x=>x.code===code); if(!a) return;
  window.setEntryWorkspaceMode?.('entry-act','editor');
  const m = maps();
  state.editingActivity=code; $('act-editing').textContent = `正在编辑 ${code}`;
  resetEntryFormTab('activity');
  const t4Id = a.tier4_id || '';
  const parentCode = a.tier3_parent_code || (t4Id ? m.t4[t4Id]?.tier3_code : '') || a.code;
  const parent = m.act[parentCode];
  const tier2Id = parent?.tier2_id || a.tier2_id || '';
  $('a-code').value=a.code; $('a-tier1').value=tier1OfTier2(tier2Id)||''; $('a-tier2').value=tier2Id; $('a-tier3').value=parentCode; $('a-tier4').value=t4Id; renderActivityChannelInputs(state.data, m); $('a-tier3').value=parentCode; renderActivityChannelInputs(state.data, m); $('a-tier4').value=t4Id; renderActivityChannelTags(m); $('a-name').value=(m.t4[t4Id]?.name || a.name || ''); $('a-date').value=a.date||''; $('a-year').value=a.year||'';
  renderActivityChannelTags(m);
  $('a-code').dataset.manual='false'; $('a-code').dataset.auto='true'; $('a-code').dataset.lastAuto=a.code || '';
  syncActivityCodePreview();
  const formPeriodOpts = activityListPeriodOpts(state.listUi.activity);
  $('a-lead-mode').value=activityMetricMode(a);
  $('a-target').value=a.target||''; $('a-leads').value=a.leads_actual||''; $('a-valid').value=activityValidCustomers(a)||''; $('a-opp').value=a.opportunities||''; $('a-partners').value=a.partners||'';
  renderActivityLeadsHint(a, formPeriodOpts);
  renderActivitySignedHint(a, formPeriodOpts);
  $('a-cexh').value=a.cost_exhibition||''; $('a-ctrv').value=a.cost_travel||''; $('a-clab').value=a.cost_labor||'';
  $('a-note').value=a.note||'';
  showView('entry-act'); window.scrollTo({top:0,behavior:'smooth'});
}
async function toggleTier3Active(code, opts={}){
  const a = state.data.activities.find(x=>x.code===code);
  if(!a) return false;
  if(a.active === false){
    const before=clone(state.data),beforeUi=cloneChannelUi();
    a.active = true;
    if(!await persistChannelChange(before,beforeUi,'恢复启用三级渠道','三级渠道状态保存失败',opts.button || null)) return false;
    renderAll(); toast('三级渠道已恢复启用');
    return true;
  }
  if(channelRefsTier3(code) && !confirm(`「${a.name || a.code}」已有下级或业务引用。停用后新数据无法录入,历史数据保留。继续?`)) return false;
  const before=clone(state.data),beforeUi=cloneChannelUi();
  a.active = false;
  if(!await persistChannelChange(before,beforeUi,'停用三级渠道','三级渠道状态保存失败',opts.button || null)) return false;
  renderAll(); toast('三级渠道已停用');
  return true;
}
async function deleteActivity(code, opts={}){
  const a = state.data.activities.find(x=>x.code===code);
  if(!a) return false;
  const channelNode = !isActivityLeaf(a);
  const hasTier4 = channelNode && (state.data.channels.tier4 || []).some(t4=>t4.tier3_code===code);
  const hasLeaf = channelNode && state.data.activities.some(x=>x.tier3_parent_code===code);
  if(hasTier4 || hasLeaf){ toast('该三级下还有四级渠道或活动记录,请先迁移下级;如暂不使用可点停用'); return false; }
  const used = state.data.customers.some(c=>(c.activity_codes||[]).includes(code)) || (state.data.leads || []).some(l=>l.activity_code===code) || (state.data.ad_campaigns || []).some(c=>c.activity_code===code);
  if(used){ toast(channelNode?'已有客户、线索或投放项目使用该渠道,不能删除;如暂不使用可点停用':'已有客户、线索或投放项目使用该市场活动,请先处理关联记录'); return false; }
  const kindLabel = channelNode ? '三级渠道' : '市场活动';
  if(!confirm(`确认删除${kindLabel}「${a.name || a.code}」? 删除后不可恢复。`)) return false;
  const before=clone(state.data),beforeUi=cloneChannelUi();
  if(channelNode) rememberDeletedChannelLabel('tier3', a, '删除三级渠道');
  state.data.activities = state.data.activities.filter(x=>x.code!==code);
  const ui = channelManagerUi();
  ui.selectedType = 'tier2';
  ui.selectedId = a.tier2_id || null;
  if(!await persistChannelChange(before,beforeUi,`删除${kindLabel}`,`${kindLabel}删除失败`,opts.button || null)) return false;
  renderAll(); toast(`${kindLabel}已删除`);
  return true;
}

function clearLeadForm(){
  resetEntryFormTab('lead');
  state.editingLead = null;
  state.leadDemandDraft = [];
  state.leadContinentDraft = [];
  state.leadCountryDraft = [];
  $('lead-editing').textContent = '';
  if($('l-save')) $('l-save').textContent = '保存线索';
  ['l-date','l-company','l-location-country','l-location-province','l-location-city','l-location-district','l-location-address','l-contact','l-phone','l-wechat','l-email','l-website','l-customer-profile','l-demand','l-owner','l-note','l-ad-group','l-ad-campaign','l-ad-phase'].forEach(id=>{ if($(id)) $(id).value=''; });
  $('l-location-country').value = '中国';
  renderLeadTypeOptions('货代同行');
  renderLeadDemandPicker();
  renderLeadOwnerPicker('');
  renderLeadCountryPicker();
  renderLeadCustomerOptions('');
  $('l-opportunity').value = 'no';
  $('l-level').value = 'B';
  $('l-status').value = 'new';
  $('l-tier1').value = '';
  renderLeadChannelInputs();
  window.DashboardAdMonitor?.syncLeadField();
}
async function saveLead(){
  const date = $('l-date').value;
  const activityCode = $('l-act').value;
  if(!date || !activityCode){ toast('线索日期和三级渠道必填'); revealFormField(!date?'l-date':'l-act',{focus:true}); return; }
  const act = maps().act[activityCode];
  if(!act){ toast('未找到对应三级渠道'); return; }
  const id = state.editingLead || safeId('L');
  const customerId = resolveLeadCustomer() || null;
  const demandTags = uniqueList(state.leadDemandDraft || []);
  const demandCountries = matchDemandCountries(state.leadCountryDraft || []);
  const demandContinents = uniqueList([...(state.leadContinentDraft || []), ...demandContinentsForCountries(demandCountries)]);
  const owner = $('l-owner').value.trim() || null;
  const previousLead = state.editingLead ? state.data.leads.find(l=>l.id===state.editingLead) : null;
  const leadLocation={country:$('l-location-country').value.trim()||null,province:$('l-location-province').value.trim()||null,city:$('l-location-city').value.trim()||null,district:$('l-location-district').value.trim()||null,address:$('l-location-address').value.trim()||null};
  const keepLeadGeo=!!previousLead&&['country','province','city','district','address'].every(key=>String(previousLead[`location_${key}`]||'')===String(leadLocation[key]||''));
  const linkedCampaigns = (state.data.ad_campaigns || []).filter(c=>window.DashboardAdMonitor?.activityMatches(activityCode,c.activity_code)&&(!c.start_date||date>=c.start_date)&&(!c.end_date||date<=c.end_date));
  const adCampaignId = $('l-ad-campaign')?.value || null;
  const adPhaseId = $('l-ad-phase')?.value || null;
  if(linkedCampaigns.length>1 && !adCampaignId){ toast('当前渠道关联多个投放项目，请先选择所属投放项目'); revealFormField('l-ad-campaign',{focus:true}); return; }
  if(adCampaignId && !linkedCampaigns.some(c=>c.id===adCampaignId)){ toast('所选投放项目不在当前渠道或日期范围内，请重新选择'); revealFormField('l-ad-campaign',{focus:true}); return; }
  const selectedAdCampaign = linkedCampaigns.find(c=>c.id===adCampaignId);
  const selectedAdCampaignPhases = selectedAdCampaign ? (window.DashboardAdMonitor?.campaignPhases(selectedAdCampaign) || []) : [];
  if(selectedAdCampaignPhases.length && !adPhaseId){ toast('请确认线索所属的投放阶段'); revealFormField('l-ad-phase',{focus:true}); return; }
  if(selectedAdCampaign && adPhaseId && window.DashboardAdMonitor?.phaseForDate(selectedAdCampaign,date,adPhaseId)?.id!==adPhaseId){ toast('所选投放阶段与线索日期不匹配'); revealFormField('l-ad-phase',{focus:true}); return; }
  let status = customerId ? 'converted' : ($('l-status').value || 'new');
  const isOpportunity = $('l-opportunity').value === 'yes' || status === 'opportunity';
  if(isOpportunity && status !== 'converted') status = 'opportunity';
  const before = clone(state.data);
  demandTags.forEach(addLeadDemandToCatalog);
  if(owner) addLeadOwnerToCatalog(owner);
  const obj = {
    id,
    starred:previousLead?.starred===true,
    starred_at:previousLead?.starred_at || null,
    date,
    year:Number(date.slice(0,4)),
    activity_code:activityCode,
    tier2_id:act.tier2_id || $('l-tier2').value || null,
    ad_campaign_id:adCampaignId,
    ad_phase_id:adPhaseId,
    ad_group:$('l-ad-group')?.value.trim() || null,
    company:$('l-company').value.trim() || null,
    location_country:leadLocation.country,
    location_province:leadLocation.province,
    location_city:leadLocation.city,
    location_district:leadLocation.district,
    location_address:leadLocation.address,
    geo_lng:keepLeadGeo?previousLead.geo_lng||null:null,
    geo_lat:keepLeadGeo?previousLead.geo_lat||null:null,
    geo_precision:keepLeadGeo?previousLead.geo_precision||null:null,
    geo_provider:keepLeadGeo?previousLead.geo_provider||null:null,
    geo_display_name:keepLeadGeo?previousLead.geo_display_name||'':'',
    geo_lookup_address:keepLeadGeo?previousLead.geo_lookup_address||'':'',
    geo_lookup_query:keepLeadGeo?previousLead.geo_lookup_query||'':'',
    geo_lookup_strategy:keepLeadGeo?previousLead.geo_lookup_strategy||'':'',
    geo_lookup_error:keepLeadGeo?previousLead.geo_lookup_error||'':'',
    geo_lookup_error_code:keepLeadGeo?previousLead.geo_lookup_error_code||'':'',
    geo_updated_at:keepLeadGeo?previousLead.geo_updated_at||null:null,
    contact:$('l-contact').value.trim() || null,
    phone:$('l-phone').value.trim() || null,
    wechat:$('l-wechat').value.trim() || null,
    email:$('l-email').value.trim() || null,
    website:normalizeWebsite($('l-website').value) || null,
    type:$('l-type').value || null,
    customer_profile:$('l-customer-profile').value.trim() || null,
    demand:demandTags.join('、') || null,
    demand_tags:demandTags,
    demand_continents:demandContinents,
    demand_countries:demandCountries,
    demand_countries_unmatched:Array.isArray(previousLead?.demand_countries_unmatched) ? previousLead.demand_countries_unmatched.slice() : [],
    is_opportunity:isOpportunity,
    level:$('l-level').value || 'B',
    status,
    customer_id:customerId,
    owner,
    note:$('l-note').value.trim() || null
  };
  const i = state.data.leads.findIndex(l=>l.id===id);
  if(i >= 0) state.data.leads[i] = obj; else state.data.leads.push(obj);
  const linked = syncCustomerFromLead(obj);
  if(!await persistStateChange(before, '保存市场线索', {button:'l-save',failurePrefix:'线索保存失败'})) return;
  clearLeadForm();
  renderAll();
  toast(linked ? '线索已保存,已关联到客户来源' : '线索已保存');
}
function editLead(id){
  const l = state.data.leads.find(x=>x.id===id); if(!l) return;
  window.setEntryWorkspaceMode?.('entry-lead','editor');
  const a = maps().act[l.activity_code];
  state.editingLead = id;
  resetEntryFormTab('lead');
  $('lead-editing').textContent = `正在编辑 ${l.company || l.contact || id}`;
  if($('l-save')) $('l-save').textContent = '保存修改';
  $('l-date').value = l.date || '';
  $('l-tier1').value = tier1OfTier2(a?.tier2_id || l.tier2_id) || '';
  renderLeadChannelInputs(a?.tier2_id || l.tier2_id || '', l.activity_code || '');
  window.DashboardAdMonitor?.syncLeadField(l.activity_code || '', l.ad_campaign_id || '', l.ad_phase_id || '');
  if($('l-ad-group')) $('l-ad-group').value = l.ad_group || '';
  renderLeadCustomerOptions(l.customer_id || leadLinkedCustomer(l, {auto:true})?.id || '');
  $('l-company').value = l.company || '';
  $('l-location-country').value = l.location_country || '';
  $('l-location-province').value = l.location_province || '';
  $('l-location-city').value = l.location_city || '';
  $('l-location-district').value = l.location_district || '';
  $('l-location-address').value = l.location_address || '';
  $('l-contact').value = l.contact || '';
  $('l-phone').value = l.phone || '';
  $('l-wechat').value = l.wechat || '';
  $('l-email').value = l.email || '';
  $('l-website').value = l.website || '';
  $('l-customer-profile').value = l.customer_profile || '';
  renderLeadTypeOptions(l.type || '货代同行');
  setLeadDemands(Array.isArray(l.demand_tags) ? l.demand_tags : splitList(l.demand));
  setLeadCountryDraft(Array.isArray(l.demand_countries) ? l.demand_countries : splitList(l.demand_countries), Array.isArray(l.demand_continents) ? l.demand_continents : splitList(l.demand_continents));
  $('l-opportunity').value = l.is_opportunity ? 'yes' : 'no';
  $('l-level').value = l.level || 'B';
  $('l-status').value = l.status || 'new';
  setLeadOwner(l.owner || '');
  $('l-note').value = l.note || '';
  showView('entry-lead');
  window.scrollTo({top:0,behavior:'smooth'});
}
function leadStarButtonHtml(lead){
  const active=lead?.starred===true, label=active?'取消星标':'设为星标', name=lead?.company||lead?.contact||lead?.id||'线索';
  return `<button type="button" class="lead-star-btn ${active?'active':''}" data-lead-star="${esc(lead.id)}" aria-label="${label}：${esc(name)}" aria-pressed="${active?'true':'false'}" title="${label}">${active?'★':'☆'}</button>`;
}
async function toggleLeadStar(id){
  const lead=(state.data.leads||[]).find(item=>item.id===id); if(!lead) return;
  const before=clone(state.data);
  lead.starred=!lead.starred;
  lead.starred_at=lead.starred ? new Date().toISOString() : null;
  if(!await persistStateChange(before,lead.starred?'星标重点线索':'取消线索星标',{failurePrefix:'线索星标保存失败'}))return;
  renderLeadList();
  toast(lead.starred?'已设为重点线索':'已取消重点线索标记');
}
async function deleteLead(id){
  const l = state.data.leads.find(x=>x.id===id);
  if(!l) return;
  if(!confirm(`确认删除这条线索「${l.company || l.contact || id}」?`)) return;
  const before=clone(state.data);
  state.data.leads = state.data.leads.filter(x=>x.id!==id);
  if(!await persistStateChange(before,'删除市场线索',{failurePrefix:'线索删除失败'}))return;
  renderAll();
  toast('线索已删除');
}

// ============================================================
// 批量导入(Excel / CSV) — 通用框架 + 4 个 importer
// ============================================================

// ---- Common parser (xlsx + csv) ----
function parseCSV(text){
  if(text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const rows = []; let row = []; let cell = ''; let inQuotes = false;
  for(let i=0; i<text.length; i++){
    const ch = text[i];
    if(inQuotes){
      if(ch === '"'){
        if(text[i+1] === '"'){ cell += '"'; i++; }
        else inQuotes = false;
      } else cell += ch;
    } else {
      if(ch === '"') inQuotes = true;
      else if(ch === ','){ row.push(cell); cell=''; }
      else if(ch === '\n' || ch === '\r'){ if(ch==='\r' && text[i+1]==='\n') i++; row.push(cell); rows.push(row); row=[]; cell=''; }
      else cell += ch;
    }
  }
  if(cell.length || row.length){ row.push(cell); rows.push(row); }
  rows.forEach((row,index)=>Object.defineProperty(row,'sourceRow',{value:index+1}));
  return rows.filter(r => !(r.length === 1 && r[0] === ''));
}

function colRefToIndex(ref){
  // "C3" -> 2 ; "AA1" -> 26
  const m = String(ref || '').match(/^([A-Z]+)/);
  if(!m) return -1;
  let n = 0;
  for(const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
function resolveSheetPaths(entries){
  // 通过 workbook.xml + rels 读取全部可见工作表，不写死 sheet1。
  const wb = entries['xl/workbook.xml'];
  const rels = entries['xl/_rels/workbook.xml.rels'];
  const result = [];
  if(wb && rels){
    const wbx = new DOMParser().parseFromString(wb, 'text/xml');
    const relx = new DOMParser().parseFromString(rels, 'text/xml');
    const relMap = {};
    Array.from(relx.getElementsByTagName('Relationship')).forEach(r => { relMap[r.getAttribute('Id')] = r.getAttribute('Target'); });
    Array.from(wbx.getElementsByTagName('sheet')).forEach((sheetEl,index)=>{
      const state = sheetEl.getAttribute('state') || 'visible';
      if(state === 'hidden' || state === 'veryHidden') return;
      let rid = sheetEl.getAttribute('r:id') || sheetEl.getAttributeNS && sheetEl.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      if(!rid){
        for(const a of Array.from(sheetEl.attributes)) if(a.name.endsWith(':id')) { rid = a.value; break; }
      }
      let target = rid ? relMap[rid] : null;
      if(!target) return;
      target = target.replace(/\\/g, '/').replace(/^\//, '').replace(/^xl\//, '').replace(/^\.\//, '');
      const path = `xl/${target}`;
      if(entries[path]) result.push({name:sheetEl.getAttribute('name') || `工作表${index+1}`,path});
    });
  }
  if(result.length) return result;
  // 兜底: 读取全部 worksheets/*.xml
  const ws = Object.keys(entries).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort();
  return ws.map((path,index)=>({name:`工作表${index+1}`,path}));
}
function parseXLSXSheetRows(sheet,sharedStrings){
  const xml = new DOMParser().parseFromString(sheet, 'text/xml');
  const rows = Array.from(xml.getElementsByTagName('row'));
  return rows.map(row => {
    const arr = [];
    Array.from(row.getElementsByTagName('c')).forEach(cell => {
      const t = cell.getAttribute('t');
      const ref = cell.getAttribute('r');
      const v = cell.getElementsByTagName('v')[0];
      const is = cell.getElementsByTagName('is')[0];
      let val = '';
      if(is){ val = Array.from(is.getElementsByTagName('t')).map(t => t.textContent || '').join(''); }
      else if(v){
        const raw = v.textContent || '';
        if(t === 's') val = sharedStrings[parseInt(raw, 10)] || '';
        else if(t === 'b') val = raw === '1' ? 'TRUE' : 'FALSE';
        else val = raw;
      }
      // 用 r 引用定位列, 补齐被省略的空单元格, 避免列错位
      const idx = colRefToIndex(ref);
      if(idx >= 0){ while(arr.length <= idx) arr.push(''); arr[idx] = val; }
      else arr.push(val);
    });
    const sourceRow=Number(row.getAttribute('r'));
    if(Number.isInteger(sourceRow)&&sourceRow>0)Object.defineProperty(arr,'sourceRow',{value:sourceRow});
    return arr;
  });
}
async function parseXLSXSheets(buffer){
  const textDecoder = new TextDecoder('utf-8');
  if(typeof DecompressionStream === 'undefined'){
    throw new Error('当前浏览器不支持 Excel 解析,请改用 CSV 导入');
  }
  const entries = await readZipFromBuffer(buffer, textDecoder);
  const shared = entries['xl/sharedStrings.xml'];
  let sharedStrings = [];
  if(shared){
    const xml = new DOMParser().parseFromString(shared, 'text/xml');
    sharedStrings = Array.from(xml.getElementsByTagName('si')).map(si => siToText(si, textDecoder));
  }
  const sheets = resolveSheetPaths(entries).map(item=>({
    name:item.name,
    rows:parseXLSXSheetRows(entries[item.path],sharedStrings)
  })).filter(item=>item.rows.some(row=>row.some(cell=>String(cell??'').trim())));
  if(!sheets.length) throw new Error('Excel 文件中未找到可识别的工作表');
  return sheets;
}
async function parseXLSX(buffer){
  const sheets = await parseXLSXSheets(buffer);
  return sheets[0].rows;
}
function siToText(si, textDecoder){ return Array.from(si.getElementsByTagName('t')).map(t => t.textContent || '').join(''); }

async function readZipFromBuffer(buffer, textDecoder){
  const view = new DataView(buffer);
  function readU32(off){ return view.getUint32(off, true); }
  function readU16(off){ return view.getUint16(off, true); }
  const entries = {};
  const total = buffer.byteLength;
  let eocd = -1;
  for(let i = total - 22; i >= Math.max(0, total - 65557); i--){
    if(readU32(i) === 0x06054b50){ eocd = i; break; }
  }
  if(eocd < 0) throw new Error('不是有效的 xlsx 文件');
  const cdCount = readU16(eocd + 10);
  const cdOffset = readU32(eocd + 16);
  let off = cdOffset;
  for(let i = 0; i < cdCount; i++){
    if(readU32(off) !== 0x02014b50) break;
    const compMethod = readU16(off + 10);
    const compSize = readU32(off + 20);
    const uncompSize = readU32(off + 24);
    const nameLen = readU16(off + 28);
    const extraLen = readU16(off + 30);
    const commentLen = readU16(off + 32);
    const localOff = readU32(off + 42);
    const name = textDecoder.decode(new Uint8Array(buffer, off + 46, nameLen));
    const localNameLen = readU16(localOff + 26);
    const localExtraLen = readU16(localOff + 28);
    const dataStart = localOff + 30 + localNameLen + localExtraLen;
    const compBuf = new Uint8Array(buffer, dataStart, compSize);
    let data;
    if(compMethod === 0) data = compBuf;
    else if(compMethod === 8) data = await inflateRaw(compBuf);
    else throw new Error('不支持的压缩方式: ' + compMethod);
    entries[name] = textDecoder.decode(data);
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}
async function inflateRaw(compBuf){
  const stream = new Response(new Blob([compBuf]).stream().pipeThrough(new DecompressionStream('deflate-raw')));
  const buf = await stream.arrayBuffer();
  return new Uint8Array(buf);
}

// ---- Helpers ----
function cellNumber(v){
  if(v == null) return null;
  return n(String(v).replace(/,/g,'').trim());
}
function cellDate(v){
  if(v == null) return null;
  const s = String(v).trim();
  if(!s) return null;
  if(/^\d{4}-\d{1,2}-\d{1,2}/.test(s)) return s.slice(0,10);
  if(/^\d+(\.\d+)?$/.test(s)){
    const serial = Number(s);
    if(serial > 20000 && serial < 80000){
      const ms = (serial - 25569) * 86400000;
      const d = new Date(ms);
      return d.toISOString().slice(0,10);
    }
  }
  const m1 = s.match(/^(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})/);
  if(m1) return `${m1[1]}-${m1[2].padStart(2,'0')}-${m1[3].padStart(2,'0')}`;
  const d = new Date(s);
  if(!isNaN(d.getTime())) return d.toISOString().slice(0,10);
  return null;
}
function validImportMonth(v){
  return validMonthKey(v) ? String(v) : '';
}
function importMonthParts(month){
  const m = validImportMonth(month);
  if(!m) return null;
  const year = Number(m.slice(0,4));
  const mon = Number(m.slice(5,7));
  if(!year || mon < 1 || mon > 12) return null;
  return {year, mon, key:m};
}
function lastDayOfMonth(year, mon){
  return new Date(year, mon, 0).getDate();
}
function applyImportMonthToDate(dateStr, overrideMonth, fallbackDay=1){
  const p = importMonthParts(overrideMonth);
  if(!p) return dateStr || '';
  const dayRaw = Number(String(dateStr || '').slice(8,10)) || fallbackDay || 1;
  const day = Math.max(1, Math.min(lastDayOfMonth(p.year, p.mon), dayRaw));
  return `${p.key}-${String(day).padStart(2,'0')}`;
}
function normalizeImportMonth(rawMonth){
  const raw = String(rawMonth || '').trim();
  const monthParts=raw.match(/^(\d{4})[-\/.年](\d{1,2})(?:$|[-\/.月])/);
  if(monthParts)return validImportMonth(`${monthParts[1]}-${monthParts[2].padStart(2,'0')}`);
  const d = cellDate(raw);
  return d ? validImportMonth(d.slice(0,7)) : '';
}
function applyImportMonthToMonth(month, overrideMonth){
  return validImportMonth(overrideMonth) || normalizeImportMonth(month);
}
function matchTier1ByName(name){
  if(!name) return null;
  const t = String(name).trim();
  return state.data.channels.tier1.find(x => (x.name||'').trim() === t || x.id === t) || null;
}
function matchTier2ByName(name){
  if(!name) return null;
  const target = String(name).trim().replace(/\s+/g,'');
  const list = state.data.channels.tier2.filter(t => t.active !== false);
  let hit = list.find(t => t.name === name || t.name.replace(/\s+/g,'') === target);
  if(hit) return hit;
  hit = list.find(t => target.includes(t.name.replace(/\s+/g,'')) || t.name.replace(/\s+/g,'').includes(target));
  return hit || null;
}
function matchActivityByText(text, dateStr, tier2Id){
  if(!text) return null;
  const target = String(text).trim();
  const list = state.data.activities.filter(a => !tier2Id || a.tier2_id === tier2Id);
  let hit = list.find(a => a.name === target || a.code === target);
  if(hit) return hit;
  if(dateStr){
    const y = dateStr.slice(0,4);
    hit = list.find(a => a.year == y && a.name && a.name.includes(target));
    if(hit) return hit;
  }
  hit = list.find(a => a.name && (a.name.includes(target) || target.includes(a.name)));
  return hit || null;
}
function findCustomerByText(text){
  if(!text) return null;
  const t = String(text).trim();
  return state.data.customers.find(c =>
    c.id === t || c.short === t || c.name === t ||
    (c.short && t.toLowerCase() === String(c.short).toLowerCase()) ||
    (c.name && t === c.name)
  ) || null;
}
function linkKey(v){
  return String(v || '').trim().toLowerCase().replace(/[\s()（）【】\[\]{}·.\-_\/\\]/g, '');
}
function customerLinkKeys(c){
  return uniqueList([c?.id, c?.name, c?.short].map(linkKey));
}
function leadLinkedCustomer(l, opts={}){
  const m = maps();
  if(l?.customer_id && m.cust[l.customer_id]) return m.cust[l.customer_id];
  if(opts.auto !== true || l?.status !== 'converted') return null;
  const key = linkKey(l?.company);
  if(!key) return null;
  return (state.data.customers || []).find(c=>customerLinkKeys(c).includes(key)) || null;
}
function syncCustomerFromLead(lead){
  if(!lead) return null;
  const m = maps();
  const customer = leadLinkedCustomer(lead, {auto:true}) || null;
  if(!customer) return null;
  lead.customer_id = customer.id;
  if(lead.status !== 'converted') lead.status = 'converted';
  const act = m.act[lead.activity_code];
  if(lead.activity_code){
    customer.activity_codes = Array.from(new Set([...(customer.activity_codes || []), lead.activity_code]));
  }
  const tier2Id = act?.tier2_id || lead.tier2_id || '';
  if(!customer.tier2_id && tier2Id) customer.tier2_id = tier2Id;
  if(!customer.location_country && lead.location_country) customer.location_country = lead.location_country;
  if(!customer.location_province && lead.location_province) customer.location_province = lead.location_province;
  if(!customer.location_city && lead.location_city) customer.location_city = lead.location_city;
  if(!customer.location_district && lead.location_district) customer.location_district = lead.location_district;
  if(!customer.contact && lead.contact) customer.contact = lead.contact;
  if(!customer.contact_info) customer.contact_info = [lead.phone,lead.wechat,lead.email].filter(Boolean).join(' / ') || null;
  const t4 = act ? activityTier4Node(act, m) : null;
  if(!customer.tier4_id && t4?.id) customer.tier4_id = t4.id;
  return customer;
}
function syncCustomerWithConvertedLeads(customer){
  if(!customer) return [];
  const keys = customerLinkKeys(customer);
  const matched = [];
  for(const l of state.data.leads || []){
    const explicit = l.customer_id === customer.id;
    const nameMatch = keys.includes(linkKey(l.company)) && (l.status === 'converted' || explicit);
    if(!explicit && !nameMatch) continue;
    l.customer_id = customer.id;
    l.status = 'converted';
    if(l.activity_code){
      customer.activity_codes = Array.from(new Set([...(customer.activity_codes || []), l.activity_code]));
    }
    const act = maps().act[l.activity_code];
    const tier2Id = act?.tier2_id || l.tier2_id || '';
    if(!customer.tier2_id && tier2Id) customer.tier2_id = tier2Id;
    if(!customer.location_country && l.location_country) customer.location_country = l.location_country;
    if(!customer.location_province && l.location_province) customer.location_province = l.location_province;
    if(!customer.location_city && l.location_city) customer.location_city = l.location_city;
    if(!customer.location_district && l.location_district) customer.location_district = l.location_district;
    if(!customer.contact && l.contact) customer.contact = l.contact;
    if(!customer.contact_info) customer.contact_info = [l.phone,l.wechat,l.email].filter(Boolean).join(' / ') || null;
    const t4 = act ? activityTier4Node(act, maps()) : null;
    if(!customer.tier4_id && t4?.id) customer.tier4_id = t4.id;
    matched.push(l);
  }
  return matched;
}
function renderLeadCustomerOptions(selected=''){
  const el = $('l-customer'), input = $('l-customer-search');
  if(!el || !input) return;
  const list = (state.data.customers || []).slice().sort((a,b)=>String(a.short || a.name || '').localeCompare(String(b.short || b.name || ''), 'zh-CN'));
  const c = selected ? list.find(x=>x.id === selected) : null;
  el.value = c ? c.id : '';
  input.value = c ? customerDisplay(c) : '';
  renderLeadCustomerMenu(false);
  renderLeadCustomerHint();
}
function renderLeadCustomerMenu(show=false){
  const input = $('l-customer-search'), menu = $('l-customer-menu');
  if(!input || !menu) return;
  const rows = revenueCustomerCandidates(input.value).slice(0, 80);
  const none = '<button type="button" class="cust-option" data-lead-cust=""><div class="name"><span class="short">不关联客户</span><span class="full">默认选项</span></div><div class="meta">匹配不到或暂不确定时保持不关联</div></button>';
  const matched = rows.length ? rows.map(c=>customerOptionHtml(c, 'data-lead-cust')).join('') : '<div class="cust-option empty">没有匹配客户,将保持不关联</div>';
  menu.innerHTML = none + matched;
  if(show) menu.scrollTop = 0;
  menu.classList.toggle('show', show);
}
function setLeadCustomer(id){
  const hidden = $('l-customer'), input = $('l-customer-search');
  if(!hidden || !input) return false;
  const c = id ? state.data.customers.find(x=>x.id === id) : null;
  hidden.value = c ? c.id : '';
  input.value = c ? customerDisplay(c) : '';
  if(c) $('l-status').value = 'converted';
  renderLeadCustomerMenu(false);
  renderLeadCustomerHint();
  return true;
}
function resolveLeadCustomer(){
  const hidden = $('l-customer'), input = $('l-customer-search');
  if(!hidden || !input) return '';
  const q = input.value.trim();
  const selected = state.data.customers.find(c=>c.id === hidden.value);
  if(!q){ setLeadCustomer(''); return ''; }
  if(selected && q === customerDisplay(selected)) return selected.id;
  const qLower = q.toLowerCase();
  const exact = state.data.customers.find(c=>[c.id, c.seq, c.short, c.name].some(v=>String(v || '').toLowerCase() === qLower));
  if(exact) return setLeadCustomer(exact.id) ? exact.id : '';
  const candidates = revenueCustomerCandidates(q);
  if(candidates.length === 1) return setLeadCustomer(candidates[0].id) ? candidates[0].id : '';
  setLeadCustomer('');
  return '';
}
function renderLeadCustomerHint(){
  const hint = $('l-customer-hint');
  if(!hint) return;
  const c = maps().cust[$('l-customer')?.value || ''];
  hint.textContent = c ? `已关联客户: ${c.short || c.name}; 保存后该客户会继承此线索渠道` : '默认不关联客户;匹配不到会保持不关联';
}
function renderLeadTypeOptions(selected=''){
  const el = $('l-type');
  if(!el) return;
  const types = leadTypeOptions();
  el.innerHTML = types.map(t=>`<option value="${esc(t)}">${esc(t)}</option>`).join('');
  el.value = types.includes(selected) ? selected : (types[0] || '货代同行');
}
async function addLeadType(raw,button=null){
  const name = String(raw || '').trim();
  if(!name) return false;
  const before = clone(state.data), beforeSelected = $('l-type')?.value || '';
  state.data.meta.lead_types = uniqueList([...(state.data.meta.lead_types || []), name]);
  if(!await persistStateChange(before,'新增客户类型',{button,failurePrefix:'客户类型新增失败'})){
    renderLeadTypeOptions(beforeSelected);
    return false;
  }
  renderLeadTypeOptions(name);
  return true;
}

// ---- Importer registry ----
const IMPORT_REGISTRY = { lead:null, activity:null, customer:null, revenue:null };

const EXPOSURE_IMPORT_NUMBER_FIELDS = ['posts','reads','images','interactions','follower_gain','visitors','wow_pct'];
const EXPOSURE_IMPORT_OPTIONAL_FIELDS = ['title','owner','note','growth_channel'];
function exposureNaturalKey(row){
  return row?.date && row?.channel_id ? `${row.date}|${row.channel_id}` : '';
}
function mergeExposureImportRecord(existing, incoming){
  const merged = {...existing, ...incoming, id:existing?.id || incoming?.id || safeId('EXP')};
  EXPOSURE_IMPORT_NUMBER_FIELDS.forEach(k=>{ merged[k] = n(incoming?.[k]); });
  EXPOSURE_IMPORT_OPTIONAL_FIELDS.forEach(k=>{
    if(incoming?.[k] == null || incoming[k] === '') merged[k] = existing?.[k] ?? null;
  });
  return merged;
}
function commitExposureImport(objs){
  const channels = state.data.exposure_channels = Array.isArray(state.data.exposure_channels) ? state.data.exposure_channels : [];
  const knownIds = new Set(channels.map(c=>c.id));
  for(const o of objs){
    const nc = o._new_channel;
    if(nc && !knownIds.has(nc.id)){
      const order = channels.reduce((m,c)=>Math.max(m, c.order||0), 0) + 1;
      channels.push({...nc, order});
      knownIds.add(nc.id);
    }
    delete o._new_channel;
  }

  // 文件内相同日期和渠道以最后一行覆盖，跨文件也按同一业务主键更新。
  const keyed = new Map(), unkeyed = [];
  for(const o of objs){
    const key = exposureNaturalKey(o);
    if(!key) unkeyed.push(o);
    else keyed.set(key, keyed.has(key) ? mergeExposureImportRecord(keyed.get(key), o) : o);
  }
  const rows = [...keyed.values(), ...unkeyed];
  const seenMissing = new Set((state.data.exposures || []).filter(x=>!x.channel_id).map(x=>[x.date || '', x.region || '', x.channel_name_raw || '', x.title || '', x.note || ''].join('|')));
  let written = 0;
  for(const o of rows){
    const key = exposureNaturalKey(o);
    const i = key ? state.data.exposures.findIndex(x=>exposureNaturalKey(x) === key) : -1;
    if(i >= 0){
      state.data.exposures[i] = mergeExposureImportRecord(state.data.exposures[i], o);
      written++;
      continue;
    }
    if(!o.channel_id){
      const missingKey = [o.date || '', o.region || '', o.channel_name_raw || '', o.title || '', o.note || ''].join('|');
      if(seenMissing.has(missingKey)) continue;
      seenMissing.add(missingKey);
    }
    state.data.exposures.push(o);
    written++;
  }
  return written;
}

IMPORT_REGISTRY.exposure = {
  title: '批量导入媒体曝光',
  hint: '请按《2026年度新媒体数据跟踪表》的格式导入(.xlsx / .csv)。表头需含: 月度 / 统计时间 / 运营周期 / 区域分类 / 媒体渠道 / 发布数量 / 阅读·曝光·覆盖 / 同比% / 图素数量 / 点赞评论互动 / 本周粉丝增长 / 主页访客 / 类型 / 增长渠道 / 本周文章标题 / 归属人 / 备注 / 图片。点「⬇ 模板」可下载标准模板。同日期同渠道采用覆盖更新,重复导入不会叠加。',
  backupLabel: '曝光批量导入前自动备份',
  aliases: {
    month:['月度','月份','month'],
    date:['统计时间','日期','曝光日期','date'],
    week:['运营周期','周期','周次','week'],
    region:['区域分类','区域','地区','国内/国外','region'],
    channel:['媒体渠道','渠道','曝光渠道','channel'],
    posts:['发布数量','发布数','posts'],
    reads:['阅读/曝光/覆盖数量','阅读·曝光·覆盖','阅读·曝光','阅读','曝光','覆盖','reads'],
    wow:['同比%上周阅读/覆盖/曝光','同比%上周','同比上周','wow'],
    images:['图素数量','图素','images'],
    interactions:['点赞量&评论&互动','互动量','点赞','互动','点赞评论','interactions'],
    follower:['本周粉丝增长量','粉丝增长','本周粉丝增长','followers','follower_gain'],
    visitors:['主页访客','访客','visitors'],
    type:['类型','内容类型','图文/视频'],
    growth:['增长渠道','growth'],
    title:['本周文章标题','标题','title'],
    owner:['归属人','负责人','owner'],
    note:['备注','note'],
    image:['图片','配图','image']
  },
  requiredFields: ['date','channel'],
  columns: ['#','状态','日期','周次','区域','渠道','类型','发布','阅读·曝光','互动','粉丝增长','说明'],
  build(row, map, rowIdx, opts={}){
    const get = f => map[f] !== undefined ? String(row[map[f]] ?? '').trim() : '';
    const rawDate = get('date');
    let d = '';
    const iso = rawDate.match(/^(\d{4})[\-\/年.](\d{1,2})[\-\/月.](\d{1,2})/);
    if(iso){
      d = `${iso[1]}-${String(iso[2]).padStart(2,'0')}-${String(iso[3]).padStart(2,'0')}`;
    } else {
      const cd = cellDate(rawDate);
      if(cd) d = cd;
    }
    d = applyImportMonthToDate(d, opts.monthOverride, 1);
    if(!d) return { ok:false, reason:'日期格式无法识别', row:rowIdx+1, ref:rawDate };
    const region = get('region') || '国内';
    const channelName = get('channel');
    const channelIssues = [];
    const normalizedRegion = EXPOSURE_REGIONS.includes(region) ? region : 'all';
    let cid = channelName ? matchExposureChannel(channelName, normalizedRegion) : null;
    if(!channelName) channelIssues.push('媒体渠道为空');
    else if(!cid) channelIssues.push(`媒体渠道未匹配「${channelName}」`);
    const ch = cid ? expChMap()[cid] : null;
    const noteText = (function(){
      const nt = get('note');
      const img = get('image');
      const base = nt && img ? nt + ' / 图:' + img : (nt || (img ? '图:' + img : ''));
      return importNoteWithChannelIssue(base, channelIssues, [region, channelName]);
    })();
    return {
      ok:true, row:rowIdx+1, warning:channelIssues.length > 0, reason:channelIssues.join('; '),
      obj:{
        _new_channel: null,
        channel_name_raw: channelName,
        id: safeId('EXP'),
        date: d,
        month: d.slice(0,7),
        week: isoWeekKey(d),
        week_label: opts.monthOverride ? expWeekLabel(d) : (get('week') || ''),
        channel_id: cid || null,
        region: region || ch?.region || null,
        type: get('type') || ch?.type || null,
        posts: cellNumber(get('posts')),
        reads: cellNumber(get('reads')),
        images: cellNumber(get('images')),
        interactions: cellNumber(get('interactions')),
        follower_gain: cellNumber(get('follower')),
        visitors: cellNumber(get('visitors')),
        wow_pct: cellNumber(get('wow')),
        growth_channel: get('growth') || null,
        title: get('title') || null,
        owner: get('owner') || null,
        note: noteText
      }
    };
  },
  renderRow(r){
    const o = r.obj || {};
    const ch = o.channel_id ? expChMap()[o.channel_id] : null;
    if(r.status === 'ok' || r.status === 'warning'){
      const channelLabel = ch?.name || o.channel_name_raw || '—';
      return `<tr${importRowStyle(r.status)}><td>${r.row}</td><td>${importStatusBadge(r.status,r.reason)}</td><td>${esc(o.date||'')}</td><td class="dim">${esc(o.week_label||'')}</td><td>${esc(o.region||'')}</td><td>${esc(channelLabel)}</td><td>${esc(o.type||'')}</td><td>${o.posts||0}</td><td><b>${(o.reads||0).toLocaleString('zh-CN')}</b></td><td>${o.interactions||0}</td><td>${o.follower_gain||0}</td><td class="dim">${esc(r.reason || '—')}</td></tr>`;
    }
    return `<tr${importRowStyle(r.status)}><td>${r.row}</td><td>${importStatusBadge(r.status)}</td><td>${esc(r.ref||'')}</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td class="dim">${esc(r.reason||'')}</td></tr>`;
  },
  commit:commitExposureImport,
  successMsg: n => `已写入 ${n} 条曝光(同日期同渠道已覆盖更新)`
};

function detectHeaderMap(headers, aliases){
  const map = {};
  headers.forEach((h, idx)=>{
    const key = String(h || '').trim().toLowerCase();
    if(!key) return;
    for(const field in aliases){
      if(aliases[field].some(alias => alias.toLowerCase() === key)){
        if(map[field] === undefined) map[field] = idx;
      }
    }
  });
  return map;
}

async function importFileDigest(file){
  const buffer = await file.arrayBuffer();
  if(globalThis.crypto?.subtle){
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
  }
  let hash = 2166136261;
  for(const b of new Uint8Array(buffer)) hash = Math.imul(hash ^ b, 16777619);
  return `fnv-${(hash >>> 0).toString(16)}`;
}
function importBatchKey(s){
  return [s?.kind || '', s?.fileHash || '', validImportMonth(s?.monthOverride) || 'file-month'].join('|');
}

async function runImporter(kind, file){
  const def = IMPORT_REGISTRY[kind];
  if(!def){ toast('未注册的导入类型: ' + kind); return; }
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  let rows, fileHash='';
  try{
    fileHash = await importFileDigest(file);
    if(ext === 'csv' || file.type === 'text/csv') rows = parseCSV(await file.text());
    else rows = await parseXLSX(await file.arrayBuffer());
  }catch(e){ alert('解析文件失败: ' + e.message); return; }
  if(!rows.length){ alert('文件内容为空'); return; }
  const headers = rows[0];
  const map = detectHeaderMap(headers, def.aliases);
  for(const required of def.requiredFields || []){
    if(map[required] === undefined){
      alert(`未找到必填列「${def.aliases[required][0]}」,请参考模板`);
      return;
    }
  }
  const rawRows = [];
  for(let i = 1; i < rows.length; i++){
    const r = rows[i];
    if(!r || r.every(c => String(c ?? '').trim() === '')) continue;
    rawRows.push({raw:r, rowIdx:i});
  }
  state.importState = { kind, file:file.name, fileHash, rawRows, rows:[], okCount:0, warningCount:0, failCount:0, map, headers, def, monthOverride:'' };
  rebuildImportRows();
  renderImportPreview();
  $('import-title').textContent = def.title;
  if($('import-hint')){
    $('import-hint').textContent = def.hint || '支持 .xlsx / .csv(逗号分隔,UTF-8)。表头大小写不敏感,常见同义词可自动识别。导入前会在此预览,确认无误再写入。渠道或国家未匹配会标记为「需确认」并保留原始信息,不影响确认导入;真正校验未通过的行可一键导出待修正CSV。重复导入同一文件时会二次确认。营业额按日/多行明细会自动按客户月份累加。';
  }
  $('import-modal').classList.add('show');
}

function rebuildImportRows(){
  const s = state.importState;
  if(!s) return;
  const previewRows = []; let okCount = 0, failCount = 0, warningCount = 0;
  const batchSeen = new Set();
  const opts = {monthOverride:validImportMonth(s.monthOverride)};
  for(const [sourceIndex,item] of (s.rawRows || []).entries()){
    const res = s.def.build(item.raw, s.map, item.rowIdx, {...opts, edits:item.edits || {}});
    const fingerprint = res.ok && s.def.batchFingerprint ? s.def.batchFingerprint(res.obj) : '';
    if(fingerprint && batchSeen.has(fingerprint)){
      failCount++;
      previewRows.push({status:'fail', ok:false, raw:item.raw, row:item.rowIdx+1, sourceIndex, reason:'上传文件内存在重复数据'});
      continue;
    }
    if(fingerprint) batchSeen.add(fingerprint);
    if(res.ok){ okCount++; if(res.warning) warningCount++; previewRows.push({ status:res.warning ? 'warning' : 'ok', raw:item.raw, sourceIndex, ...res }); }
    else { failCount++; previewRows.push({ status:'fail', raw:item.raw, sourceIndex, ...res }); }
  }
  Object.assign(s, {rows:previewRows, okCount, warningCount, failCount, openRows:s.openRows || new Set()});
}

function importDraftValue(row, field){
  const s = state.importState;
  const item = s?.rawRows?.[row?.sourceIndex];
  if(!item) return '';
  if(Object.prototype.hasOwnProperty.call(item.edits || {}, field)) return item.edits[field] ?? '';
  const idx = s.map?.[field];
  return idx === undefined ? '' : (item.raw?.[idx] ?? '');
}
function importEditorInput(row, field, label, type='text', extra=''){
  const value = importDraftValue(row, field);
  return `<label class="import-edit-field"><span>${esc(label)}</span><input data-import-edit="${esc(field)}" data-import-source="${row.sourceIndex}" type="${type}" value="${esc(value)}" ${extra}></label>`;
}
function importEditorSelect(row, field, label, options){
  const value = String(importDraftValue(row, field) || '');
  const opts = Array.from(new Set(['', ...options.map(v=>String(v || '').trim()).filter(Boolean), value])).map(v=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(v || '请选择')}</option>`).join('');
  return `<label class="import-edit-field"><span>${esc(label)}</span><select data-import-edit="${esc(field)}" data-import-source="${row.sourceIndex}">${opts}</select></label>`;
}
function leadImportEditor(row){
  const d = state.data || {};
  const tier1 = (d.channels?.tier1 || []).filter(x=>x.active !== false).map(x=>x.name);
  const tier2 = (d.channels?.tier2 || []).filter(x=>x.active !== false).map(x=>x.name);
  const activities = (d.activities || []).filter(x=>x.active !== false).map(x=>x.name || x.code);
  return `<div class="import-row-editor" data-import-editor="${row.sourceIndex}">
    <div class="import-edit-grid">
      ${importEditorInput(row,'date','日期','date','required')}
      ${importEditorSelect(row,'tier1','一级渠道',tier1)}
      ${importEditorSelect(row,'tier2','二级渠道',tier2)}
      ${importEditorSelect(row,'activity','三级/活动',activities)}
      ${importEditorInput(row,'company','公司')}
      ${importEditorInput(row,'contact','联系人')}
      ${importEditorInput(row,'phone','电话','tel')}
      ${importEditorInput(row,'location_country','公司国家')}
      ${importEditorInput(row,'demand_countries','需求国家')}
      ${importEditorSelect(row,'opportunity','商机',['否','是'])}
      ${importEditorSelect(row,'level','线索等级',['A','B','C','D'])}
      ${importEditorSelect(row,'status','线索状态',['新线索','已联系','有效线索','商机','已转客户','无效','暂缓'])}
      ${importEditorInput(row,'owner','跟进人')}
      ${importEditorInput(row,'demand','产品需求')}
      ${importEditorInput(row,'customer_profile','客户画像')}
      ${importEditorInput(row,'note','备注')}
    </div>
    <small class="import-edit-hint">修改后离开输入框会重新校验；日期、渠道和国家会按系统规则重新匹配。</small>
  </div>`;
}
function updateImportDraft(sourceIndex, field, value){
  const s = state.importState;
  const item = s?.rawRows?.[Number(sourceIndex)];
  if(!item || !field) return;
  item.edits = item.edits || {};
  const next = String(value ?? '');
  if(importDraftValue({sourceIndex:Number(sourceIndex)}, field) === next) return;
  item.edits[field] = next;
  rebuildImportRows();
  renderImportPreview();
}

function importMonthControlLabel(kind){
  return ({
    revenue:'统一营业额月份',
    exposure:'统一曝光月份',
    lead:'统一线索月份',
    activity:'统一活动月份',
    customer:'统一签约月份'
  })[kind] || '统一月份';
}

function importMonthControlHint(kind, month){
  const target = ({
    revenue:'营业额月份',
    exposure:'曝光日期/月度',
    lead:'线索日期',
    activity:'活动日期与年份',
    customer:'签约日期与签约年份'
  })[kind] || '日期月份';
  return month
    ? `已覆盖为 ${month}；确认导入时会按该年月写入${target}，日期类数据保留原日号，无法识别日号时默认 01。`
    : `留空时按上传文件自动识别；选择年月后会覆盖本次预览和最终导入的${target}。`;
}

function renderImportPreview(){
  const s = state.importState;
  if(!s) return;
  const monthInput = $('import-month-override');
  if(monthInput && monthInput.value !== (s.monthOverride || '')) monthInput.value = s.monthOverride || '';
  if($('import-month-label')) $('import-month-label').textContent = importMonthControlLabel(s.kind);
  if($('import-month-hint')) $('import-month-hint').textContent = importMonthControlHint(s.kind, s.monthOverride);
  const cols = s.headers.map((h,i)=>`${esc(h||'(空)')}${Object.entries(s.map).find(([k,v])=>v===i)?'✓':''}`).join(' · ');
  $('import-columns').textContent = cols || '—';
  const warningText = s.warningCount ? `,需确认 <b style="color:var(--warn)">${s.warningCount}</b> 条` : '';
  const monthText = s.monthOverride ? ` · 已统一月份 <b>${esc(s.monthOverride)}</b>` : '';
  $('import-summary').innerHTML = `共解析 <b>${s.rows.length}</b> 行,可导入 <b style="color:var(--good)">${s.okCount}</b> 条${warningText},需修正 <b style="color:var(--bad)">${s.failCount}</b> 条${monthText}`;
  const thead = document.querySelector('#import-preview thead tr');
  thead.innerHTML = s.def.columns.map(c=>`<th>${esc(c)}</th>`).join('');
  const tbody = document.querySelector('#import-preview tbody');
  tbody.innerHTML = s.rows.slice(0, 200).map(r => s.def.renderRow(r)).join('');
  const failBtn = $('import-export-fail');
  if(failBtn) failBtn.style.display = s.failCount ? '' : 'none';
}

function downloadFailedRows(){
  const s = state.importState;
  if(!s){ return; }
  const fails = s.rows.filter(r => r.status === 'fail');
  if(!fails.length){ toast('没有需要修正的行'); return; }
  const header = ['原表行号', ...s.headers.map(h => String(h || '')), '失败原因'];
  const lines = [header.map(csvCell).join(',')];
  fails.forEach(r => {
    const raw = r.raw || [];
    const cells = s.headers.map((_, i) => raw[i] ?? '');
    lines.push([r.row, ...cells, r.reason || ''].map(csvCell).join(','));
  });
  download('待修正-' + (s.file || '导入') + '.csv', '\uFEFF' + lines.join('\n') + '\n', 'text/csv;charset=utf-8');
}
function importStatusBadge(status, reason=''){
  if(status === 'warning'){
    const hasChannel = /渠道/.test(reason), hasCountry = /国家/.test(reason);
    const label = hasChannel && !hasCountry ? '缺失渠道' : (!hasChannel && hasCountry ? '国家待确认' : '需确认');
    return `<span class="pill" style="background:#fff7ed;color:#c2410c">${label}</span>`;
  }
  if(status === 'ok') return '<span class="pill" style="background:#dcfce7;color:#166534">可导入</span>';
  return '<span class="pill" style="background:#fee2e2;color:#b91c1c">失败</span>';
}
function importRowStyle(status){
  if(status === 'warning') return ' style="background:#fff7ed"';
  if(status === 'fail') return ' style="background:#fef2f2"';
  return '';
}
function importNoteWithChannelIssue(note, issues, rawParts){
  const raw = (rawParts || []).filter(Boolean).join(' / ') || '空';
  const channelNote = issues?.length ? `导入提示: 渠道缺失/未匹配,原始渠道=${raw}` : '';
  return [note || '', channelNote].filter(Boolean).join('\n') || null;
}

async function commitImport(){
  const s = state.importState;
  if(!s || !s.okCount){ alert('没有可导入的数据'); return; }
  if(s.failCount && !confirm(`仍有 ${s.failCount} 行未通过校验,是否只导入通过校验的 ${s.okCount} 条?`)) return;
  const batchKey = importBatchKey(s);
  const previous = (state.data.meta.import_batches || []).find(x=>x.key === batchKey);
  if(previous && s.kind !== 'exposure' && !confirm(`同一文件已于 ${String(previous.imported_at || '').replace('T',' ').slice(0,16)} 导入过 ${previous.count || 0} 条。为避免重复，建议取消；确认仍要再次导入吗？`)) return;
  const before = clone(state.data);
  let added;
  try{
    if(!window.DASHBOARD_CLOUD) await createBackupFromData(state.data, s.def.backupLabel || '批量导入前自动备份');
    added = s.def.commit(s.rows.filter(r=>r.ok).map(r=>r.obj));
    state.data.meta.import_batches = [...(state.data.meta.import_batches || []).filter(x=>x.key !== batchKey), {key:batchKey, kind:s.kind, file:s.file, month:s.monthOverride || null, count:added, imported_at:new Date().toISOString()}].slice(-100);
  }catch(error){
    state.data=before;normalizeData();renderAll();
    toast(`批量导入失败：${error?.message || error}`);
    return;
  }
  if(!await persistStateChange(before, s.def.backupLabel || '批量导入', {button:'import-confirm',busyText:'正在导入…',failurePrefix:'批量导入失败'})) return;
  state.importState = null;
  renderAll();
  $('import-modal').classList.remove('show');
  toast(s.def.successMsg(added));
}

function closeImport(){
  $('import-modal').classList.remove('show');
  state.importState = null;
}

function openImporter(fileInputId){
  const input = $(fileInputId);
  if(!input) return;
  input.value = '';
  input.click();
}

// ---- 线索 importer ----
function leadImportFingerprint(l){
  const norm = v => String(v || '').trim().toLowerCase().replace(/\s+/g, '').replace(/^https?:\/\//, '').replace(/\/$/, '');
  const phone = String(l.phone || '').trim().replace(/[^\dA-Za-z+]/g, '');
  return [
    l.date || '',
    norm(l.company),
    norm(l.contact),
    phone,
    norm(l.website),
    l.activity_code || '',
    l.tier2_id || '',
    norm(l.ad_group)
  ].join('|');
}
IMPORT_REGISTRY.lead = {
  title: '批量导入线索',
  hint: '支持 .xlsx / .csv(逗号分隔,UTF-8)。上传后可在预览区逐行展开修改并重新校验。渠道未匹配会显示为「缺失渠道」并保留原始渠道信息到备注;缺日期或缺基础联系信息的失败行也可直接修正。',
  backupLabel: '线索批量导入前自动备份',
  aliases: {
    date:['日期','线索日期','登记日期','创建日期','录入日期','时间','date'],
    tier1:['一级渠道','一级','渠道一级','一级类别','tier1','渠道大类'],
    tier2:['二级渠道','二级','渠道二级','二级类别','tier2','渠道细分'],
    activity:['三级渠道/市场活动','三级渠道 / 市场活动','三级渠道','市场活动','活动','三级','活动名称','activity','市场活动名称'],
    ad_group:['广告组','广告组/创意','广告组 / 创意','创意名称','广告计划','ad_group','creative'],
    company:['公司名称','公司','客户公司','企业','company','线索来源','来源'],
    location_country:['公司所在国家/地区','公司国家','公司所在地国家','location_country'],
    location_province:['公司所在省份/州','公司省份','州','省份','location_province'],
    location_city:['公司所在城市','公司城市','城市','location_city'],
    location_district:['公司所在区/县','公司区县','区县','location_district'],
    contact:['联系人','联系人姓名','姓名','contact','对接人'],
    phone:['电话','手机','联系电话','phone','联系方式'],
    wechat:['微信','微信号','wechat','weixin'],
    email:['邮箱','email','邮件','电子邮箱'],
    website:['官网','网站','网址','官网地址','公司官网','website','url','site','domain'],
    type:['客户类型','类型','线索类型','type','客户分类'],
    customer_profile:['客户画像','主营品类','主营产品','产品品类','经营品类','客户业务','客户简介','customer_profile','profile'],
    demand:['产品需求','物流需求','服务需求','适配产品','意向服务','demand'],
    demand_countries:['需求国家','需求国家/地区','国家','国家/地区','需求地区','country','countries'],
    opportunity:['商机选择','是否商机','商机','opportunity','is_opportunity'],
    level:['线索等级','等级','级别','level','priority'],
    status:['线索状态','状态','status','跟进状态'],
    owner:['跟进人','负责人','owner','销售','对接销售'],
    note:['备注','说明','note','remarks','描述']
  },
  requiredFields: ['date'],
  columns: ['#','状态','日期','一级','二级','三级','公司','需求国家','商机','联系人','电话','说明'],
  build(row, headerMap, rowIdx, opts={}){
    const get = field => Object.prototype.hasOwnProperty.call(opts.edits || {}, field)
      ? String(opts.edits[field] ?? '').trim()
      : (headerMap[field] !== undefined ? String(row[headerMap[field]] ?? '').trim() : '');
    const rawDate = get('date');
    const rawTier1 = get('tier1');
    const rawTier2 = get('tier2');
    const rawActivity = get('activity');
    const company = get('company');
    const contact = get('contact');
    const phone = get('phone');
    const website = normalizeWebsite(get('website'));
    const date = applyImportMonthToDate(cellDate(rawDate), opts.monthOverride, 1);
    if(!date) return { ok:false, reason:'日期缺失或无法识别', row:rowIdx+1 };
    if(!company && !contact && !phone && !website) return { ok:false, reason:'公司/联系人/电话/官网至少填一个', row:rowIdx+1 };
    const channelIssues = [];
    const tier1 = rawTier1 ? matchTier1ByName(rawTier1) : null;
    let tier2 = matchTier2ByName(rawTier2);
    if(rawTier1 && !tier1) channelIssues.push(`一级渠道未匹配「${rawTier1}」`);
    if(rawTier2 && !tier2) channelIssues.push(`二级渠道未匹配「${rawTier2}」`);
    if(tier1 && tier2 && tier2.tier1_id !== tier1.id){
      channelIssues.push(`一二级渠道不一致「${rawTier1} / ${rawTier2}」`);
      tier2 = null;
    }
    let act = matchActivityByText(rawActivity, date, tier2?.id);
    let newActivity = null;
    if(rawActivity && !act) channelIssues.push(`三级渠道未匹配「${rawActivity}」`);
    const rawType = get('type');
    const type = LEAD_TYPE_MAP[rawType] || rawType || '其他';
    const rawStatus = get('status');
    let status = LEAD_STATUS_MAP[rawStatus] || 'new';
    const rawLevel = get('level');
    const level = LEAD_LEVEL_MAP[rawLevel] || 'B';
    const classifiedDemand = classifyLeadDemandValues(get('demand'),get('customer_profile'));
    const demandTags = classifiedDemand.demands;
    const countryMatch = matchDemandCountryDetails(splitList(get('demand_countries')));
    const demandCountries = countryMatch.matched;
    const demandContinents = demandContinentsForCountries(demandCountries);
    const rawOpportunity = get('opportunity');
    const isOpportunity = /^(是|yes|y|true|1|商机)$/i.test(rawOpportunity) || status === 'opportunity';
    if(isOpportunity && status !== 'converted') status = 'opportunity';
    const rawNote = get('note') || '';
    const channelNote = channelIssues.length
      ? `导入提示: 渠道缺失/未匹配,原始渠道=${[rawTier1, rawTier2, rawActivity].filter(Boolean).join(' / ') || '空'}`
      : '';
    const countryNote = countryMatch.unmatched.length ? `导入提示: 需求国家未匹配=${countryMatch.unmatched.join(' / ')}` : '';
    const reviewIssues=[...(countryMatch.unmatched.length ? [`需求国家未匹配「${countryMatch.unmatched.join('、')}」`] : []), ...(classifiedDemand.unresolved.length ? [`产品需求无法匹配公司服务「${classifiedDemand.unresolved.join('、')}」`] : [])];
    return {
      ok:true, row:rowIdx+1, warning:reviewIssues.length > 0, reason:[...channelIssues,...reviewIssues].join('; '),
      obj:{
        id:safeId('L'),
        date, year:Number(date.slice(0,4)),
        activity_code:act?.code || null, tier2_id:act?.tier2_id || tier2?.id || null, _new_activity:newActivity,
        ad_group:get('ad_group')||null,
        company:company||null,
        location_country:get('location_country')||null,
        location_province:get('location_province')||null,
        location_city:get('location_city')||null,
        location_district:get('location_district')||null,
        contact:contact||null, phone:phone||null, website:website||null,
        wechat:get('wechat')||null, email:get('email')||null,
        type, customer_profile:classifiedDemand.profiles.join('、')||null, demand:demandTags.join('、') || null, demand_tags:demandTags, demand_unmatched:classifiedDemand.unresolved, demand_continents:demandContinents, demand_countries:demandCountries, demand_countries_unmatched:countryMatch.unmatched,
        is_opportunity:isOpportunity, level, status,
        owner:get('owner')||null,
        note:[rawNote, channelNote, countryNote].filter(Boolean).join('\n') || null
      }
    };
  },
  renderRow(r){
    const o = r.obj || {};
    const t1 = o.tier2_id ? state.data.channels.tier2.find(t=>t.id===o.tier2_id)?.tier1_id : null;
    const t1Name = t1 ? (state.data.channels.tier1.find(t=>t.id===t1)?.name || '—') : '—';
    const t2Name = o.tier2_id ? (state.data.channels.tier2.find(t=>t.id===o.tier2_id)?.name || '—') : '—';
    const actName = o._new_activity ? o._new_activity.name : (o.activity_code ? (state.data.activities.find(a=>a.code===o.activity_code)?.name || o.activity_code) : '—');
    const newFlag = o._new_activity ? ' <span class="pill" style="background:#dbeafe;color:#1d4ed8">新建</span>' : '';
    const editor = state.importState?.kind === 'lead' ? leadImportEditor(r) : '';
    const toggle = `<button type="button" class="import-edit-toggle" data-import-toggle="${r.sourceIndex}" aria-expanded="${state.importState?.openRows?.has(r.sourceIndex) ? 'true' : 'false'}">${state.importState?.openRows?.has(r.sourceIndex) ? '收起修改' : '修改本行'}</button>`;
    if(r.status === 'ok' || r.status === 'warning'){
      const badge = importStatusBadge(r.status, r.reason);
      const rowStyle = r.status === 'warning' ? ' style="background:#fff7ed"' : '';
      return `<tr${rowStyle}><td>${r.row}</td><td>${badge}</td><td>${esc(o.date||'')}</td><td>${esc(t1Name)}</td><td>${esc(t2Name)}</td><td>${esc(actName)}${newFlag}</td><td>${esc(o.company||'')}</td><td>${esc(leadCountryText(o) || '—')}</td><td>${o.is_opportunity ? '是' : '否'}</td><td>${esc(o.contact||'')}</td><td>${esc(o.phone||'')}</td><td class="dim">${esc(r.reason || '—')} ${toggle}</td></tr>${state.importState?.openRows?.has(r.sourceIndex) ? `<tr class="import-editor-row"><td colspan="12">${editor}</td></tr>` : ''}`;
    }
    const failToggle = `<button type="button" class="import-edit-toggle" data-import-toggle="${r.sourceIndex}" aria-expanded="${state.importState?.openRows?.has(r.sourceIndex) ? 'true' : 'false'}">${state.importState?.openRows?.has(r.sourceIndex) ? '收起修改' : '修改本行'}</button>`;
    return `<tr style="background:#fef2f2"><td>${r.row}</td><td><span class="pill" style="background:#fee2e2;color:#b91c1c">失败</span></td><td>${esc(r.date||'')}</td><td>${esc(r.rawTier1||'')}</td><td>${esc(r.rawTier2||'')}</td><td>${esc(r.rawActivity||'')}</td><td>${esc(r.company||'')}</td><td>—</td><td>—</td><td>${esc(r.contact||'')}</td><td>${esc(r.phone||'')}</td><td class="dim">${esc(r.reason||'')} ${failToggle}</td></tr>${state.importState?.openRows?.has(r.sourceIndex) ? `<tr class="import-editor-row"><td colspan="12">${editor}</td></tr>` : ''}`;
  },
  commit(objs){
    const created = new Map();
    const seen = new Set((state.data.leads || []).map(leadImportFingerprint));
    let added = 0;
    objs.forEach(o => {
      const pending = o._new_activity;
      if(pending){
        const existing = matchActivityByText(pending.name, pending.date, pending.tier2_id);
        if(existing){
          o.activity_code = existing.code;
          o.tier2_id = existing.tier2_id;
        }else if(!created.has(pending.code)){
          state.data.activities.push({...pending});
          created.set(pending.code, pending);
        }
      }
      delete o._new_activity;
      const key = leadImportFingerprint(o);
      if(seen.has(key)) return;
      seen.add(key);
      (o.demand_tags || []).forEach(addLeadDemandToCatalog);
      if(o.owner) addLeadOwnerToCatalog(o.owner);
      state.data.leads.push(o);
      syncCustomerFromLead(o);
      added++;
    });
    return added;
  },
  successMsg: n => `已导入 ${n} 条线索(重复线索已自动跳过)`
};

function downloadLeadTemplate(){
  const headers = ['日期','一级渠道','二级渠道','三级渠道/市场活动','广告组/创意','公司名称','官网','联系人','电话','客户类型','客户画像/主营品类','需求国家','产品需求','商机选择','线索等级','线索状态','跟进人','备注'];
  const sample = ['2026-03-15','广告投放','朋友圈广告','夏季获客计划','目标人群A版','示例物流公司','https://www.example.com','张三','13800000000','出口品牌商','数码配件品牌商','美国','清关T11','否','A','新线索','吴涛','首次接触'];
  const unique = arr => Array.from(new Set(arr.map(v => String(v || '').trim()).filter(Boolean)));
  const tier1 = unique((state.data.channels?.tier1 || []).filter(t => t.active !== false).map(t => t.name));
  const tier2 = unique((state.data.channels?.tier2 || []).filter(t => t.active !== false).map(t => t.name));
  const tier3 = unique((state.data.activities || []).filter(a => a.active !== false).map(a => a.name || a.code));
  const leadTypes = leadTypeOptions();
  const demandCountries = countryOptions();
  const leadDemands = leadDemandOptions();
  const opportunities = ['否','是'];
  const leadLevels = ['A','B','C','D'];
  const leadStatuses = ['新线索','已联系','有效线索','商机','已转客户','无效','暂缓'];
  const leadOwners = leadOwnerOptions();
  const maxLen = Math.max(tier1.length, tier2.length, tier3.length, leadTypes.length, demandCountries.length, leadDemands.length, opportunities.length, leadLevels.length, leadStatuses.length, leadOwners.length, 1);
  const optionHeaders = ['一级渠道','二级渠道','三级渠道/市场活动','客户类型','需求国家','产品需求','商机选择','线索等级','线索状态','跟进人'];
  const optionRows = [optionHeaders];
  for(let i = 0; i < maxLen; i++){
    optionRows.push([tier1[i] || '', tier2[i] || '', tier3[i] || '', leadTypes[i] || '', demandCountries[i] || '', leadDemands[i] || '', opportunities[i] || '', leadLevels[i] || '', leadStatuses[i] || '', leadOwners[i] || '']);
  }
  const sheetRows = [headers, sample];
  const validations = [
    {sqref:'B2:B500', formula:xlsxRangeFormula('渠道选项', 'A', 2, Math.max(tier1.length + 1, 2))},
    {sqref:'C2:C500', formula:xlsxRangeFormula('渠道选项', 'B', 2, Math.max(tier2.length + 1, 2))},
    {sqref:'D2:D500', formula:xlsxRangeFormula('渠道选项', 'C', 2, Math.max(tier3.length + 1, 2))},
    {sqref:'J2:J500', formula:xlsxRangeFormula('渠道选项', 'D', 2, Math.max(leadTypes.length + 1, 2))},
    {sqref:'L2:L500', formula:xlsxRangeFormula('渠道选项', 'E', 2, Math.max(demandCountries.length + 1, 2))},
    {sqref:'M2:M500', formula:xlsxRangeFormula('渠道选项', 'F', 2, Math.max(leadDemands.length + 1, 2))},
    {sqref:'N2:N500', formula:xlsxRangeFormula('渠道选项', 'G', 2, Math.max(opportunities.length + 1, 2))},
    {sqref:'O2:O500', formula:xlsxRangeFormula('渠道选项', 'H', 2, Math.max(leadLevels.length + 1, 2))},
    {sqref:'P2:P500', formula:xlsxRangeFormula('渠道选项', 'I', 2, Math.max(leadStatuses.length + 1, 2))},
    {sqref:'Q2:Q500', formula:xlsxRangeFormula('渠道选项', 'J', 2, Math.max(leadOwners.length + 1, 2))}
  ];
  const bytes = buildSimpleXLSX([
    {name:'线索导入模板', rows:sheetRows, validations},
    {name:'渠道选项', rows:optionRows}
  ]);
  downloadBinary('线索导入模板.xlsx', bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  toast('已生成带渠道下拉选项的线索模板');
}

// ---- 活动 importer ----
function activityImportFingerprint(a){
  const norm = v => String(v || '').trim().toLowerCase().replace(/\s+/g, '');
  return [a.date || '', norm(a.name), a.tier2_id || '', norm(a.tier2_raw)].join('|');
}
IMPORT_REGISTRY.activity = {
  title: '批量导入市场活动',
  backupLabel: '活动批量导入前自动备份',
  aliases: {
    code:['活动编码','三级渠道编码','市场活动编码','编码','code'],
    name:['活动名称','三级渠道名称','市场活动','活动','name'],
    tier1:['一级渠道','一级','tier1','渠道大类'],
    tier2:['二级渠道','二级','tier2','渠道细分'],
    date:['日期','活动日期','时间','date'],
    year:['年份','year'],
    target:['目标线索','目标','线索目标','target'],
    leads:['实际线索','线索','leads_actual'],
    valid:['有效客户','有效客户数','有效线索','有效','valid_customers'],
    opp:['商机','opportunities'],
    partners:['合作','partners'],
    cost_exh:['展会付出','展会','成本-展会','cost_exhibition'],
    cost_trv:['差旅','差旅付出','成本-差旅','cost_travel'],
    cost_lab:['人力','人力付出','成本-人力','cost_labor'],
    note:['活动复盘备注','复盘备注','备注','说明','note']
  },
  requiredFields: ['name'],
  columns: ['#','状态','编码','名称','一级','二级','日期','目标线索','有效客户','商机','说明'],
  build(row, headerMap, rowIdx, opts={}){
    const get = field => headerMap[field] !== undefined ? String(row[headerMap[field]] ?? '').trim() : '';
    const rawName = get('name');
    const rawTier2 = get('tier2');
    const rawTier1 = get('tier1');
    const rawDate = get('date');
    const rawYear = get('year');
    const date = applyImportMonthToDate(cellDate(rawDate), opts.monthOverride, 1);
    let year = cellNumber(rawYear);
    if(opts.monthOverride) year = Number(opts.monthOverride.slice(0,4));
    if(!year && date) year = Number(date.slice(0,4));
    if(!year) year = new Date().getFullYear();
    if(!rawName) return { ok:false, reason:'活动名称必填', row:rowIdx+1, rawName, rawTier1, rawTier2, rawDate };
    const channelIssues = [];
    const tier1 = rawTier1 ? matchTier1ByName(rawTier1) : null;
    let tier2 = matchTier2ByName(rawTier2);
    if(rawTier1 && !tier1) channelIssues.push(`一级渠道未匹配「${rawTier1}」`);
    if(rawTier2 && !tier2) channelIssues.push(`二级渠道未匹配「${rawTier2}」`);
    if(tier1 && tier2 && tier2.tier1_id !== tier1.id){
      channelIssues.push(`一二级渠道不一致「${rawTier1} / ${rawTier2}」`);
      tier2 = null;
    }
    if(!tier2) channelIssues.push(`二级渠道缺失「${rawTier2 || '空'}」`);
    if(!date) return { ok:false, reason:'日期缺失或无法识别', row:rowIdx+1, rawName, rawTier1, rawTier2, rawDate };
    const month = date ? date.slice(0,7).replace('-', '') : `${year}01`;
    const slug = (rawName || '活动').replace(/\s+/g,'').replace(/[\\/:*?"<>|#%&{}$!@`=+]/g,'');
    let code = headerMap.code !== undefined ? get('code') : '';
    if(!code) code = uniqueActivityCode(month, slug);
    if(state.data.activities.some(a => a.code === code)){
      return { ok:false, reason:`编码已存在「${code}」`, row:rowIdx+1, rawName, rawTier1, rawTier2, rawDate };
    }
    return {
      ok:true, row:rowIdx+1, warning:channelIssues.length > 0, reason:channelIssues.join('; '),
      obj:{
        code, seq:null, tier2_id:tier2?.id || null, tier2_raw:tier2 ? null : (rawTier2 || null),
        date, year, name:rawName, lead_count_mode:'auto',
        target:cellNumber(get('target'))||0,
        leads_actual:cellNumber(get('leads'))||0,
        valid_customers:cellNumber(get('valid'))||0,
        opportunities:cellNumber(get('opp'))||0,
        signed:0,
        partners:cellNumber(get('partners'))||0,
        cost_exhibition:cellNumber(get('cost_exh'))||0,
        cost_travel:cellNumber(get('cost_trv'))||0,
        cost_labor:cellNumber(get('cost_lab'))||0,
        note:importNoteWithChannelIssue(get('note'), channelIssues, [rawTier1, rawTier2])
      }
    };
  },
  renderRow(r){
    const o = r.obj || {};
    const t1 = o.tier2_id ? state.data.channels.tier2.find(t=>t.id===o.tier2_id)?.tier1_id : null;
    const t1Name = t1 ? (state.data.channels.tier1.find(t=>t.id===t1)?.name || '—') : '—';
    const t2Name = o.tier2_id ? (state.data.channels.tier2.find(t=>t.id===o.tier2_id)?.name || '—') : '—';
    if(r.status === 'ok' || r.status === 'warning'){
      return `<tr${importRowStyle(r.status)}><td>${r.row}</td><td>${importStatusBadge(r.status,r.reason)}</td><td>${esc(o.code||'')}</td><td>${esc(o.name||'')}</td><td>${esc(t1Name)}</td><td>${esc(t2Name)}</td><td>${esc(o.date||'')}</td><td>${esc(o.target)}</td><td>${esc(o.valid_customers)}</td><td>${esc(o.opportunities)}</td><td class="dim">${esc(r.reason || '—')}</td></tr>`;
    }
    return `<tr${importRowStyle(r.status)}><td>${r.row}</td><td>${importStatusBadge(r.status)}</td><td>—</td><td>${esc(r.rawName||'')}</td><td>${esc(r.rawTier1||'')}</td><td>${esc(r.rawTier2||'')}</td><td>${esc(r.rawDate||'')}</td><td>—</td><td>—</td><td>—</td><td class="dim">${esc(r.reason||'')}</td></tr>`;
  },
  commit(objs){
    const seen = new Set((state.data.activities || []).map(activityImportFingerprint));
    let added = 0;
    objs.forEach(o=>{
      const key = activityImportFingerprint(o);
      if(seen.has(key)) return;
      seen.add(key);
      state.data.activities.push(o);
      added++;
    });
    return added;
  },
  successMsg: n => `已导入 ${n} 个市场活动(重复活动已自动跳过)`
};

function downloadActivityTemplate(){
  const headers = ['活动编码','活动名称','二级渠道','日期','目标线索','实际线索','有效客户数','商机','合作','展会付出','差旅','人力','活动复盘备注'];
  const sample = ['','示例线下峰会','线下峰会','2026-07-12','100','80','45','20','1','20000','3000','2000','示例复盘备注'];
  download('市场活动导入模板.csv', '\uFEFF' + headers.join(',') + '\n' + sample.join(',') + '\n', 'text/csv;charset=utf-8');
}

// ---- 客户 importer ----
IMPORT_REGISTRY.customer = {
  title: '批量导入客户',
  backupLabel: '客户批量导入前自动备份',
  aliases: {
    name:['客户名称','客户全称','公司','企业','name','company'],
    short:['客户简称','简称','short'],
    contact:['联系人','联系人姓名','对接人','contact'],
    contact_info:['联系方式','联系电话','电话','手机','微信','邮箱','contact_info','phone'],
    sign_year:['签约年份','年份','year'],
    sign_date:['签约日期','签约时间','签约日','date'],
    owner:['跟进人','客户跟进人','负责人','owner','销售','对接销售'],
    product:['产品类别','产品','类目','product'],
    product_continent:['产品洲','产品所属洲','服务洲','product_continent'],
    product_country:['产品国家','产品所属国家','服务国家','product_country'],
    tier1:['一级渠道','一级','tier1'],
    tier2:['二级渠道','二级','tier2'],
    activities:['关联活动','关联三级渠道','市场活动','活动','activity_codes'],
    tags:['渠道标签','原标签','标签','tags'],
    note:['备注','说明','note']
  },
  requiredFields: ['name'],
  batchFingerprint(o){
    const norm = v=>String(v || '').trim().toLowerCase().replace(/[\s()（）【】\[\]{}·.\-_\/\\]/g,'');
    return norm(o?.name) || norm(o?.short);
  },
  columns: ['#','状态','客户简称','名称','联系人','联系方式','签约日期','跟进人','一级','二级','关联活动','说明'],
  build(row, headerMap, rowIdx, opts={}){
    const get = field => headerMap[field] !== undefined ? String(row[headerMap[field]] ?? '').trim() : '';
    const rawName = get('name');
    if(!rawName) return { ok:false, reason:'客户名称必填', row:rowIdx+1 };
    const dup = state.data.customers.find(c => c.name === rawName || (get('short') && c.short === get('short')));
    if(dup) return { ok:false, reason:`客户已存在「${dup.name}」`, row:rowIdx+1, name:rawName };
    const rawTier1 = get('tier1');
    const rawTier2 = get('tier2');
    const rawActs = get('activities');
    const channelIssues = [];
    const tier1 = rawTier1 ? matchTier1ByName(rawTier1) : null;
    let tier2 = matchTier2ByName(rawTier2);
    if(rawTier1 && !tier1) channelIssues.push(`一级渠道未匹配「${rawTier1}」`);
    if(rawTier2 && !tier2) channelIssues.push(`二级渠道未匹配「${rawTier2}」`);
    if(tier1 && tier2 && tier2.tier1_id !== tier1.id){
      channelIssues.push(`一二级渠道不一致「${rawTier1} / ${rawTier2}」`);
      tier2 = null;
    }
    const sign_date = applyImportMonthToDate(cellDate(get('sign_date')), opts.monthOverride, 1) || null;
    let sign_year = cellNumber(get('sign_year'));
    if(opts.monthOverride) sign_year = Number(opts.monthOverride.slice(0,4));
    if(!sign_year && sign_date) sign_year = Number(sign_date.slice(0,4));
    const product = get('product') ? get('product').split(/[、,;；]/).map(s=>s.trim()).filter(Boolean) : [];
    const rawProductContinent = get('product_continent');
    const rawProductCountry = get('product_country');
    const countryMatch = matchDemandCountryDetails(rawProductCountry ? [rawProductCountry] : []);
    const productCountry = countryMatch.matched[0] || '';
    let productContinent = COUNTRY_GROUPS.some(group=>group.name===rawProductContinent) ? rawProductContinent : (countryContinentMap()[productCountry] || '');
    if(rawProductContinent && !productContinent) channelIssues.push(`产品洲未匹配「${rawProductContinent}」`);
    if(rawProductCountry && !productCountry) channelIssues.push(`产品国家未匹配「${rawProductCountry}」`);
    if(productCountry && rawProductContinent && countryContinentMap()[productCountry] !== rawProductContinent){
      channelIssues.push(`产品洲与国家不一致「${rawProductContinent} / ${rawProductCountry}」`);
      productContinent = countryContinentMap()[productCountry] || '';
    }
    const inferredProductMarket = inferCustomerProductMarket({product,product_continent:productContinent,product_country:productCountry});
    const tags = get('tags') ? get('tags').split(/[、,;；]/).map(s=>s.trim()).filter(Boolean) : [];
    const activityCodes = [];
    if(headerMap.activities !== undefined){
      const raw = String(row[headerMap.activities] || '');
      raw.split(/[、,;；\/|]/).forEach(part => {
        const t = part.trim();
        if(!t) return;
        const act = state.data.activities.find(a => a.code === t || a.name === t);
        if(act) activityCodes.push(act.code);
        else channelIssues.push(`关联活动未匹配「${t}」`);
      });
    }
    return {
      ok:true, row:rowIdx+1, warning:channelIssues.length > 0, reason:channelIssues.join('; '),
      obj:{
        id:safeId('C'), seq:null,
        name:rawName,
        short:get('short')||null,
        contact:get('contact')||null,
        contact_info:get('contact_info')||null,
        sign_year, sign_date,
        owner:get('owner') || null,
        product, product_continent:inferredProductMarket.continent||null, product_country:inferredProductMarket.country||null, channel_category:null, channel_tags:tags,
        activity_codes:activityCodes,
        tier2_id:tier2?tier2.id:null,
        note:importNoteWithChannelIssue(get('note'), channelIssues, [rawTier1, rawTier2, rawActs])
      }
    };
  },
  renderRow(r){
    const o = r.obj || {};
    const t1 = o.tier2_id ? state.data.channels.tier2.find(t=>t.id===o.tier2_id)?.tier1_id : null;
    const t1Name = t1 ? (state.data.channels.tier1.find(t=>t.id===t1)?.name || '—') : '—';
    const t2Name = o.tier2_id ? (state.data.channels.tier2.find(t=>t.id===o.tier2_id)?.name || '—') : '—';
    const actNames = (o.activity_codes||[]).map(code => state.data.activities.find(a=>a.code===code)?.name || code).join('、');
    if(r.status === 'ok' || r.status === 'warning'){
      return `<tr${importRowStyle(r.status)}><td>${r.row}</td><td>${importStatusBadge(r.status,r.reason)}</td><td>${esc(o.short||'')}</td><td>${esc(o.name||'')}</td><td>${esc(o.contact||'')}</td><td>${esc(o.contact_info||'')}</td><td>${esc(o.sign_date||'')}</td><td>${esc(o.owner||'')}</td><td>${esc(t1Name)}</td><td>${esc(t2Name)}</td><td>${esc(actNames||'')}</td><td class="dim">${esc(r.reason || '—')}</td></tr>`;
    }
    return `<tr${importRowStyle(r.status)}><td>${r.row}</td><td>${importStatusBadge(r.status)}</td><td>—</td><td>${esc(r.name||'')}</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td class="dim">${esc(r.reason||'')}</td></tr>`;
  },
  commit(objs){
    const norm = v=>String(v || '').trim().toLowerCase().replace(/[\s()（）【】\[\]{}·.\-_\/\\]/g,'');
    const seen = new Set((state.data.customers || []).flatMap(c=>[norm(c.name), norm(c.short)]).filter(Boolean));
    let added = 0;
    objs.forEach(o=>{
      const keys = [norm(o.name), norm(o.short)].filter(Boolean);
      if(keys.some(k=>seen.has(k))) return;
      state.data.customers.push(o);
      keys.forEach(k=>seen.add(k));
      added++;
    });
    return added;
  },
  successMsg: n => `已导入 ${n} 个客户`
};

function downloadCustomerTemplate(){
  const headers = ['客户名称','客户简称','联系人','联系方式','签约年份','签约日期','跟进人','产品洲','产品国家','产品类别','二级渠道','关联活动','渠道标签','备注'];
  const sample = ['示例物流有限公司','示例物流','张先生','13800000000 / 微信同号','2026','2026-03-01','吴涛','美洲','美国','清关T11,卡派','线下办展','20260318福州展','原表标签','示例备注'];
  const csv = [headers, sample].map(row=>row.map(csvCell).join(',')).join('\n');
  download('客户导入模板.csv', '\uFEFF' + csv + '\n', 'text/csv;charset=utf-8');
}

// ---- 营业额 importer ----
IMPORT_REGISTRY.revenue = {
  title: '批量导入营业额',
  backupLabel: '营业额批量导入前自动备份',
  aliases: {
    customer:['客户','客户名称','客户简称','公司','customer'],
    month:['月份','年-月','年/月','月','month','date'],
    amount:['金额','营业额','数值','amount']
  },
  requiredFields: ['customer','month','amount'],
  columns: ['#','状态','客户','月份','金额','说明'],
  build(row, headerMap, rowIdx, opts={}){
    const get = field => headerMap[field] !== undefined ? String(row[headerMap[field]] ?? '').trim() : '';
    const cust = findCustomerByText(get('customer'));
    if(!cust) return { ok:false, reason:`客户未找到「${get('customer')}」`, row:rowIdx+1, customer:get('customer') };
    const rawMonth = get('month');
    const month = applyImportMonthToMonth(rawMonth, opts.monthOverride);
    if(!validMonthKey(month)) return { ok:false, reason:'月份需为有效的 YYYY-MM', row:rowIdx+1, customer:get('customer') };
    const amount = cellNumber(get('amount'));
    if(amount == null) return { ok:false, reason:'金额缺失或非数字', row:rowIdx+1, customer:get('customer') };
    const roundedAmount=round(amount,2);
    if(!Number.isFinite(roundedAmount)) return { ok:false, reason:'金额超出可处理范围', row:rowIdx+1, customer:get('customer') };
    return {
      ok:true, row:rowIdx+1,
      obj:{ customer:cust.id, month, amount:roundedAmount }
    };
  },
  renderRow(r){
    const o = r.obj || {};
    const cust = state.data.customers.find(c => c.id === o.customer);
    const custName = cust ? (cust.short || cust.name) : '—';
    if(r.status === 'ok'){
      return `<tr><td>${r.row}</td><td><span class="pill" style="background:#dcfce7;color:#166534">可导入</span></td><td>${esc(custName)}</td><td>${esc(o.month||'')}</td><td>${esc(fmtMoneyFull(o.amount))}</td><td class="dim">—</td></tr>`;
    }
    return `<tr style="background:#fef2f2"><td>${r.row}</td><td><span class="pill" style="background:#fee2e2;color:#b91c1c">失败</span></td><td>${esc(r.customer||'')}</td><td>—</td><td>—</td><td class="dim">${esc(r.reason||'')}</td></tr>`;
  },
  commit(objs){
    // 先把同一(客户, 月份)的多行(例如按日明细)在批次内累加成单月,
    // 这样日级源数据会自动汇总到月度模型, 不会互相覆盖.
    const merged = new Map();
    objs.forEach(o => {
      const amount=n(o.amount);
      if(!validMonthKey(o.month)||amount==null)throw new Error('营业额月份或金额无效，请重新校验');
      const key = o.customer + '|' + o.month;
      const total=round((merged.get(key)?.amount || 0)+amount,2);
      if(!Number.isFinite(total))throw new Error('营业额合计超出可处理范围，请核对金额');
      merged.set(key, {customer:o.customer,month:o.month,amount:total});
    });
    let added = 0;
    merged.forEach(o => {
      const i = state.data.revenues.findIndex(r => r.customer === o.customer && r.month === o.month);
      if(i >= 0){ state.data.revenues[i] = o; }
      else { state.data.revenues.push(o); added++; }
    });
    return added;
  },
  successMsg: n => `已导入 ${n} 个客户月营业额(同月多行已累加, 已有同月数据覆盖)`
};

function downloadRevenueTemplate(){
  const headers = ['客户简称','月份','金额'];
  const now = new Date();
  const curMonth = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
  // 罗列全部客户, 月份默认当月(系统时间), 金额留空待填
  const custs = (state.data.customers || []).slice().sort((a,b)=>(a.seq||0)-(b.seq||0));
  const rows = custs.length
    ? custs.map(c => [c.short || c.name || '', curMonth, ''])
    : [['示例物流', curMonth, '']];
  const esc = v => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g,'""') + '"' : String(v);
  const body = rows.map(r => r.map(esc).join(',')).join('\n');
  download('营业额导入模板.csv', '\uFEFF' + headers.join(',') + '\n' + body + '\n', 'text/csv;charset=utf-8');
}
let customerAddressTimer = null;
let customerAddressController = null;
let customerAddressLookupSeq = 0;
let customerLocationGeoDraft = null;
const CUSTOMER_GEOCODE_STRATEGY = 'building-v1';
const CUSTOMER_COUNTRY_CODE_ZH = {cn:'中国',us:'美国',gb:'英国',de:'德国',fr:'法国',nl:'荷兰',ca:'加拿大',mx:'墨西哥',au:'澳大利亚',jp:'日本',kr:'韩国',sg:'新加坡',my:'马来西亚',th:'泰国',vn:'越南',ae:'阿联酋'};
const CUSTOMER_BUILDING_PLACE_RE = /(?:国际会展中心|会展中心|国际博览中心|博览中心|展览中心|采购中心|物流园|产业园|工业园|科技园|创意园|园区|大厦|广场|写字楼|商务楼|办公楼|酒店|宾馆|仓库|基地|市场|场馆|展馆|博物馆|体育馆|中心)/i;
function cleanCustomerBuildingAddress(value){
  const raw=String(value||'').trim().replace(/\s+/g,' '),parts=raw.split(/\s*(?:&|＆|、|\||\/|；|;)\s*/).map(x=>x.trim()).filter(Boolean);let result=parts.find(x=>CUSTOMER_BUILDING_PLACE_RE.test(x))||parts[0]||raw;
  result=result
    .replace(/\([^)]*(?:楼|层|室|房间?|办公室|单元|铺位|展位|摊位|档口|room|suite|floor)[^)]*\)/gi,' ')
    .replace(/(?:第\s*)?\d{1,3}\s*(?:楼|层)(?:以上|以下)?/gi,' ')
    .replace(/\b(?:B\d{1,2}|\d{1,3})\s*(?:F|FL|Floor)\b/gi,' ')
    .replace(/(?:Room|Suite)\s*[A-Z0-9-]+/gi,' ')
    .replace(/[A-Z]?\d+(?:[-－—]\d+)?\s*(?:室|房间?|办公室|单元|铺位|展位|摊位|档口)/gi,' ')
    .replace(/(?:室|房间?|办公室|单元|铺位|展位|摊位|档口)\s*[A-Z0-9一二三四五六七八九十-]*/gi,' ')
    .replace(/\s+/g,' ').replace(/^[,，·\-—\s]+|[,，·\-—\s]+$/g,'');
  if(CUSTOMER_BUILDING_PLACE_RE.test(result))result=result.replace(/((?:国际会展中心|会展中心|国际博览中心|博览中心|展览中心|采购中心|物流园|产业园|工业园|科技园|创意园|园区|大厦|广场|写字楼|商务楼|办公楼|酒店|宾馆|仓库|基地|市场|场馆|展馆|博物馆|体育馆|中心)(?:[A-Z一二三四五六七八九十甲乙丙丁0-9]+(?:座|栋|幢))?)\s*[#＃]?\d+(?:[-－–—]\d+)?(?:号馆|馆)?$/i,'$1');
  return result.trim();
}
function customerBuildingGeocodeHit(hit){
  if(!hit||typeof hit!=='object')return false;const a=hit.address||{},type=String(hit.addresstype||hit.type||'').trim().toLowerCase(),category=String(hit.class||hit.category||'').trim().toLowerCase();
  return ['building','house','amenity','office','shop','tourism','commercial','industrial','warehouse'].includes(type)||['building','amenity','office','shop','tourism'].includes(category)||['building','house_number','amenity','office','shop','tourism','commercial','industrial','warehouse'].some(key=>String(a[key]||'').trim())||CUSTOMER_BUILDING_PLACE_RE.test(String(hit.display_name||''));
}
function customerLocationValues(){return{country:$('c-location-country')?.value.trim()||'',province:$('c-location-province')?.value.trim()||'',city:$('c-location-city')?.value.trim()||'',district:$('c-location-district')?.value.trim()||''};}
function renderCustomerLocationResult(mode='idle',message=''){
  const box=document.querySelector('#view-entry-cust .customer-location-autofill'),status=$('c-location-status'),path=$('c-location-path'),badge=$('c-location-badge');if(!box||!status||!path||!badge)return;
  box.classList.remove('resolving','resolved','partial');if(mode!=='idle')box.classList.add(mode);
  const v=customerLocationValues(),parts=[v.province,v.city,v.district].filter(Boolean);
  if(mode==='resolving'){status.textContent='正在识别固定建筑';path.textContent='正在匹配大厦、园区或场馆并补齐所在地';badge.textContent='识别中';return;}
  if(mode==='resolved'){status.textContent=message||'所在地已自动补齐';path.textContent=parts.join(' / ')||'已识别国家/地区';badge.textContent='已补齐';return;}
  if(mode==='partial'){status.textContent=message||'已完成部分识别';path.textContent=parts.join(' / ')||'可展开调整识别结果';badge.textContent='待核对';return;}
  status.textContent='填写国家和详细地址后自动补齐';path.textContent='省份/州、城市、区/县将自动识别';badge.textContent='待识别';
}
function applyCustomerLocation(result,{overwrite=true}={}){
  if(!result)return;const ids={country:'c-location-country',province:'c-location-province',city:'c-location-city',district:'c-location-district'};
  Object.entries(ids).forEach(([key,id])=>{const el=$(id),value=String(result[key]||'').trim();if(el&&value&&(overwrite||!el.value.trim()))el.value=value;});
}
function resolveCustomerLocationLocal(){
  const country=$('c-location-country')?.value.trim()||'',address=$('c-location-address')?.value.trim()||'';
  const resolver=window.regionDashboardTest?.resolveAddress;if(!country&&!address)return null;
  const result=typeof resolver==='function'?resolver(country,address):{country};applyCustomerLocation(result);return result;
}
async function lookupCustomerLocationRemote(country,address,signal){
  const cleaned=cleanCustomerBuildingAddress(address),queries=[cleaned,address].map(value=>[value,country].filter(Boolean).join(' ')).filter((value,index,all)=>value&&all.indexOf(value)===index).slice(0,2);
  for(let index=0;index<queries.length;index++){
    if(index)await new Promise(resolve=>setTimeout(resolve,1100));
    const query=queries[index],url=`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&accept-language=zh-CN&q=${encodeURIComponent(query)}`;
    const response=await fetch(url,{signal,headers:{Accept:'application/json','Accept-Language':'zh-CN'}});if(!response.ok)throw new Error(`地理编码 ${response.status}`);
    const hits=await response.json(),hit=Array.isArray(hits)?hits.find(customerBuildingGeocodeHit):null,a=hit?.address;if(!a)continue;
    const lng=Number(hit.lon),lat=Number(hit.lat);if(!Number.isFinite(lng)||!Number.isFinite(lat))continue;
    return{country:CUSTOMER_COUNTRY_CODE_ZH[String(a.country_code||'').toLowerCase()]||a.country||country,province:a.state||a.province||a.region||'',city:a.city||a.town||a.municipality||a.village||'',district:a.city_district||a.suburb||a.borough||a.county||'',lng,lat,displayName:String(hit.display_name||'').trim(),precision:'building',strategy:CUSTOMER_GEOCODE_STRATEGY};
  }
  return null;
}
async function syncCustomerLocation({remote=true}={}){
  const country=$('c-location-country')?.value.trim()||'',address=$('c-location-address')?.value.trim()||'';
  if(!country||!address){renderCustomerLocationResult();return;}
  customerAddressController?.abort();const seq=++customerAddressLookupSeq;
  ['c-location-province','c-location-city','c-location-district'].forEach(id=>{$(id).value='';});
  const local=resolveCustomerLocationLocal(),localValues=customerLocationValues(),complete=localValues.province&&localValues.city&&localValues.district;
  if(complete||!remote){renderCustomerLocationResult(complete?'resolved':'partial',complete?'已根据详细地址自动补齐':'已完成本地识别，可展开核对');return;}
  renderCustomerLocationResult('resolving');customerAddressController=new AbortController();
  try{
    const result=await lookupCustomerLocationRemote(country,address,customerAddressController.signal);if(seq!==customerAddressLookupSeq)return;
    if(result){applyCustomerLocation(result);customerLocationGeoDraft={country,address,lng:result.lng,lat:result.lat,displayName:result.displayName,precision:result.precision,strategy:result.strategy,updatedAt:new Date().toISOString()};}const v=customerLocationValues(),resolved=v.province&&v.city;
    renderCustomerLocationResult(resolved?'resolved':'partial',resolved?'已根据固定建筑自动补齐':'暂未识别到固定大厦/园区，可展开调整');
  }catch(error){if(error?.name==='AbortError')return;const reason=/429/.test(error?.message)?'请求频率受限，请稍后再试':/403/.test(error?.message)?'定位服务拒绝当前页面请求':'网络或跨域限制导致地址识别失败';renderCustomerLocationResult(Object.values(local||{}).some(Boolean)?'partial':'idle',reason);}
}
function scheduleCustomerLocationSync(){clearTimeout(customerAddressTimer);customerAddressTimer=setTimeout(()=>syncCustomerLocation({remote:false}),450);}
function clearCustomerForm(){
  resetEntryFormTab('customer');
  state.editingCustomer=null; $('cust-editing').textContent='';
  state.customerChannelIssueSource = null;
  customerAddressController?.abort();clearTimeout(customerAddressTimer);customerLocationGeoDraft=null;
  ['c-name','c-short','c-contact','c-contact-info','c-location-country','c-location-address','c-location-province','c-location-city','c-location-district','c-year','c-date','c-owner','c-tags','c-product-new','c-note'].forEach(id=>$(id).value=''); $('c-location-country').value='中国'; $('c-tier1').value=''; $('c-tier2').value=''; if($('c-act-code')) $('c-act-code').value='all'; if($('c-tier4')) $('c-tier4').value='all';
  renderCustomerLocationResult();
  renderCustomerChannelInputs(state.data, maps());
  setCustomerProductMarket('','',{render:false});
  setCustomerProducts([]);
  state.customerActivityUi = {tier1:'all',tier2:'all',activity:'all',tier4:'all'};
  setCustomerActivityDraft([]);
  renderCustomerFormChannelIssues();
}
function renderCustomerFormChannelIssues(customer=null){
  const box = $('c-channel-issues');
  if(!box) return;
  const source = customer || state.customerChannelIssueSource || {};
  const selectedTier4 = $('c-tier4')?.value || '';
  const draft = {
    tier2_id:$('c-tier2')?.value || source.tier2_id || null,
    tier4_id:selectedTier4 && selectedTier4 !== 'all' ? selectedTier4 : (source.tier4_id || null),
    activity_codes:(customer ? (customer.activity_codes || []) : (state.customerActivityDraft || source.activity_codes || [])).slice(),
    channel_tags:splitList($('c-tags')?.value || ''),
    channel_category:source.channel_category || null
  };
  const issues = customerChannelIssueDetails(draft, maps());
  box.hidden = !issues.length;
  box.innerHTML = issues.length
    ? `<b>渠道异常，请核对</b><span class="dim">：${esc(issues.map(x=>x.detail).join('；'))}</span><div class="issue-list">${customerChannelIssueBadgesHtml(issues)}</div>`
    : '';
}
function syncCustomerYearFromDate({clearEmpty=true}={}){
  const date = $('c-date')?.value || '';
  const yearInput = $('c-year');
  if(!yearInput) return;
  if(/^\d{4}/.test(date)) yearInput.value = date.slice(0, 4);
  else if(clearEmpty) yearInput.value = '';
}
async function saveCustomer(){
  const name = $('c-name').value.trim(); if(!name){ toast('客户名称必填'); revealFormField('c-name',{focus:true}); return; }
  const before = clone(state.data);
  resolveCustomerLocationLocal();
  syncCustomerYearFromDate();
  const id = state.editingCustomer || safeId('C');
  const previousCustomer=state.editingCustomer?state.data.customers.find(customer=>customer.id===id):null;
  const customerLocation={country:$('c-location-country').value.trim()||null,address:$('c-location-address').value.trim()||null,province:$('c-location-province').value.trim()||null,city:$('c-location-city').value.trim()||null,district:$('c-location-district').value.trim()||null};
  const keepCustomerGeo=!!previousCustomer&&['country','address','province','city','district'].every(key=>String(previousCustomer[`location_${key}`]||'')===String(customerLocation[key]||''));
  const useDraftGeo=!keepCustomerGeo&&customerLocationGeoDraft&&String(customerLocationGeoDraft.country||'')===String(customerLocation.country||'')&&String(customerLocationGeoDraft.address||'')===String(customerLocation.address||'')&&Number.isFinite(customerLocationGeoDraft.lng)&&Number.isFinite(customerLocationGeoDraft.lat);
  setCustomerProducts(state.customerProductDraft);
  const activityCode = $('c-act-code')?.value || 'all';
  const tier4Id = $('c-tier4')?.value || 'all';
  const selectedActivityCodes = [...new Set([...(state.customerActivityDraft || []), activityCode].filter(code=>code && code !== 'all'))];
  const obj = {id, seq:state.editingCustomer ? state.data.customers.find(c=>c.id===id)?.seq || null : null,
    name, short:$('c-short').value.trim()||null, contact:$('c-contact').value.trim()||null, contact_info:$('c-contact-info').value.trim()||null, location_country:customerLocation.country, location_address:customerLocation.address, location_province:customerLocation.province, location_city:customerLocation.city, location_district:customerLocation.district, geo_lng:keepCustomerGeo?previousCustomer.geo_lng||null:useDraftGeo?Number(customerLocationGeoDraft.lng.toFixed(7)):null, geo_lat:keepCustomerGeo?previousCustomer.geo_lat||null:useDraftGeo?Number(customerLocationGeoDraft.lat.toFixed(7)):null, geo_precision:keepCustomerGeo?previousCustomer.geo_precision||null:useDraftGeo?(customerLocationGeoDraft.precision||'building'):null, geo_provider:keepCustomerGeo?previousCustomer.geo_provider||null:useDraftGeo?'nominatim':null, geo_display_name:keepCustomerGeo?previousCustomer.geo_display_name||'':useDraftGeo?customerLocationGeoDraft.displayName||'':'', geo_lookup_address:keepCustomerGeo?previousCustomer.geo_lookup_address||'':useDraftGeo?[customerLocation.country,customerLocation.address].filter(Boolean).join(' '):'', geo_lookup_query:keepCustomerGeo?previousCustomer.geo_lookup_query||'':'', geo_lookup_strategy:keepCustomerGeo?previousCustomer.geo_lookup_strategy||'':useDraftGeo?(customerLocationGeoDraft.strategy||CUSTOMER_GEOCODE_STRATEGY):'', geo_lookup_error:keepCustomerGeo?previousCustomer.geo_lookup_error||'':'', geo_lookup_error_code:keepCustomerGeo?previousCustomer.geo_lookup_error_code||'':'', geo_updated_at:keepCustomerGeo?previousCustomer.geo_updated_at||null:useDraftGeo?customerLocationGeoDraft.updatedAt:null, sign_year:n($('c-year').value)||null, sign_date:$('c-date').value||null,
    owner:$('c-owner').value.trim() || null,
    product:state.customerProductDraft.slice(), product_continent:state.customerProductMarketDraft?.continent||null, product_country:state.customerProductMarketDraft?.country||null, channel_category:null, channel_tags:splitList($('c-tags').value),
    activity_codes:selectedActivityCodes,
    tier2_id:$('c-tier2').value||null,
    tier4_id:tier4Id && tier4Id !== 'all' ? tier4Id : null,
    note:$('c-note').value.trim() || null};
  const linkedLeads = syncCustomerWithConvertedLeads(obj);
  const i=state.data.customers.findIndex(c=>c.id===id); if(i>=0) state.data.customers[i]=obj; else state.data.customers.push(obj);
  if(!await persistStateChange(before, '保存客户', {button:'c-save',failurePrefix:'客户保存失败'})) return;
  clearCustomerForm(); renderAll(); setRevenueCustomer(id); toast(linkedLeads.length ? `客户已保存,已关联 ${linkedLeads.length} 条转化线索` : '客户已保存,已同步到营业额录入');
}
function editCustomer(id){
  const c=state.data.customers.find(x=>x.id===id); if(!c) return;
  window.setEntryWorkspaceMode?.('entry-cust','editor');
  state.customerChannelIssueSource = {
    tier2_id:c.tier2_id || null,
    tier4_id:c.tier4_id || null,
    activity_codes:(c.activity_codes || []).slice(),
    channel_category:c.channel_category || null
  };
  state.editingCustomer=id; customerLocationGeoDraft=Number.isFinite(Number(c.geo_lng))&&Number.isFinite(Number(c.geo_lat))?{country:c.location_country||'',address:c.location_address||'',lng:Number(c.geo_lng),lat:Number(c.geo_lat),displayName:c.geo_display_name||'',precision:c.geo_precision||'building',strategy:c.geo_lookup_strategy||CUSTOMER_GEOCODE_STRATEGY,updatedAt:c.geo_updated_at||new Date().toISOString()}:null; $('cust-editing').textContent=`正在编辑 ${c.short||c.name}`;
  resetEntryFormTab('customer');
  $('c-name').value=c.name||''; $('c-short').value=c.short||''; $('c-contact').value=c.contact||''; $('c-contact-info').value=c.contact_info||''; $('c-location-country').value=c.location_country||''; $('c-location-address').value=c.location_address||[c.location_province,c.location_city,c.location_district].filter(Boolean).join(''); $('c-location-province').value=c.location_province||''; $('c-location-city').value=c.location_city||''; $('c-location-district').value=c.location_district||''; $('c-year').value=c.sign_year||''; $('c-date').value=c.sign_date||''; $('c-owner').value=c.owner||'';
  const productMarket = inferCustomerProductMarket(c); setCustomerProductMarket(productMarket.continent,productMarket.country,{render:false}); setCustomerProducts(c.product||[]);
  syncCustomerYearFromDate({clearEmpty:false});renderCustomerLocationResult((c.location_province||c.location_city)?'resolved':'partial','已载入客户所在地');
  $('c-tier1').value=tier1OfTier2(c.tier2_id)||''; renderCustomerChannelInputs(state.data, maps()); $('c-tier2').value=c.tier2_id||''; $('c-tags').value=(c.channel_tags||[]).join(',');
  $('c-note').value=c.note||'';
  renderCustomerChannelTag();
  const firstCode = (c.activity_codes || [])[0] || '';
  const firstAct = maps().act[firstCode];
  state.customerActivityUi = {
    tier1:tier1OfTier2(c.tier2_id) || 'all',
    tier2:c.tier2_id || 'all',
    activity:firstAct?.tier3_parent_code || firstCode || 'all',
    tier4:c.tier4_id || firstAct?.tier4_id || 'all'
  };
  setCustomerActivityDraft(c.activity_codes || []);
  renderCustomerFormChannelIssues(c);
  showView('entry-cust'); window.scrollTo({top:0,behavior:'smooth'});
}
async function deleteCustomer(id){
  if(state.data.revenues.some(r=>r.customer===id)){ toast('该客户已有营业额,不能删除'); return; }
  if(!confirm('确认删除客户?')) return;
  const before=clone(state.data);state.data.customers=state.data.customers.filter(c=>c.id!==id);
  if(!await persistStateChange(before,'删除客户',{failurePrefix:'客户删除失败'}))return;
  renderAll(); toast('客户已删除');
}
async function saveRevenue(){
  const customer=resolveRevenueCustomer(), month=$('r-month').value, amount=n($('r-amount').value);
  if(!customer || !month){ toast('客户、月份都要填'); return; }
  if(!validMonthKey(month)){toast('请选择有效月份');return;}
  if(amount==null){toast('金额不能为空，且必须是有效数字');return;}
  const roundedAmount=round(amount,2);
  if(!Number.isFinite(roundedAmount)){toast('金额超出可处理范围，请核对后再保存');return;}
  const before=clone(state.data);
  const i=state.data.revenues.findIndex(r=>r.customer===customer && r.month===month);
  const row={customer,month,amount:roundedAmount}; if(i>=0) state.data.revenues[i]=row; else state.data.revenues.push(row);
  if(!await persistStateChange(before, '保存营业额', {button:'r-save',failurePrefix:'营业额保存失败'})) return;
  $('r-amount').value=''; renderAll(); toast('营业额已保存');
}
function revenueMatchesCurrentFilter(r){
  const c = maps().cust[r.customer];
  const ui = state.listUi.revenue;
  const q = ui.q.trim().toLowerCase();
  const searchable = [r.customer, c?.seq, c?.short, c?.name, (c?.product || []).join(' ')].join(' ').toLowerCase();
  if(q && !searchable.includes(q)) return false;
  const range = resolvedRangeState(ui, {allowFollow:true});
  if(ui.rangeDimension === 'signed_customer'){
    return !!c && customerSignedPeriodOK(c, {period:'all', rangeStart:range.start, rangeEnd:range.end});
  }
  return revenuePeriodOK(r.month, {period:'all', rangeStart:range.start, rangeEnd:range.end});
}
function editRevenueCustomer(id){
  const c = state.data.customers.find(x=>x.id===id);
  if(!c) return;
  window.setEntryWorkspaceMode?.('entry-rev','editor');
  setRevenueCustomer(id);
  const rows = state.data.revenues.filter(r=>r.customer===id && revenueMatchesCurrentFilter(r)).sort((a,b)=>String(b.month).localeCompare(String(a.month)));
  if(rows.length === 1){
    $('r-month').value = rows[0].month || '';
    $('r-amount').value = rows[0].amount ?? '';
    toast('已载入该月营业额,修改后保存会覆盖原值');
  }else{
    const revenueRange = resolvedRangeState(state.listUi.revenue, {allowFollow:true});
    $('r-month').value = revenueRange.start && revenueRange.start === revenueRange.end ? revenueRange.end : '';
    $('r-amount').value = '';
    toast('已选择客户,请选择月份后录入/覆盖金额');
  }
  $('r-month').focus();
  window.scrollTo({top:0,behavior:'smooth'});
}
async function deleteRevenueCustomer(id){
  const c = state.data.customers.find(x=>x.id===id);
  const rows = state.data.revenues.filter(r=>r.customer===id && revenueMatchesCurrentFilter(r));
  if(!rows.length){ toast('当前筛选范围内没有可删除营业额'); return; }
  const total = rows.reduce((s,r)=>s+(n(r.amount)||0),0);
  const months = [...new Set(rows.map(r=>r.month))].sort();
  const monthScope = months.length === 1 ? months[0] : `${months[0]} 至 ${months[months.length-1]}`;
  const name = c?.short || c?.name || id;
  const msg = `确认删除「${name}」在当前筛选范围内的营业额?\n\n范围: ${monthScope}\n明细: ${rows.length} 条\n金额: ¥${fmtMoneyFull(total)}\n\n删除成功后 30 秒内可撤销；超时请从备份或原始资料恢复。`;
  if(!confirm(msg)) return;
  const before=clone(state.data);
  const keys = new Set(rows.map(r=>`${r.customer}|${r.month}`));
  state.data.revenues = state.data.revenues.filter(r=>!keys.has(`${r.customer}|${r.month}`));
  if(!await persistStateChange(before,'删除营业额',{failurePrefix:'营业额删除失败'}))return;
  renderAll(); toast('营业额已删除');
}

function channelRefsTier2(id){
  return state.data.activities.some(a=>a.tier2_id===id) || state.data.customers.some(c=>c.tier2_id===id) || (state.data.leads || []).some(l=>l.tier2_id===id);
}
function channelRefsTier1(id){
  return state.data.channels.tier2.some(t2=>t2.tier1_id===id && channelRefsTier2(t2.id));
}
function channelRefsTier3(code, opts={}){
  const m = maps();
  const external = state.data.customers.some(c=>customerActivityCodes(c, m).includes(code)) || (state.data.leads || []).some(l=>l.activity_code===code) || (state.data.ad_campaigns || []).some(c=>c.activity_code===code);
  if(opts.externalOnly) return external;
  return external || state.data.activities.some(a=>a.tier3_parent_code===code) || (state.data.channels.tier4 || []).some(t4=>t4.tier3_code===code);
}
function channelRefsTier4(id){
  return state.data.activities.some(a=>a.tier4_id===id) || state.data.customers.some(c=>c.tier4_id===id);
}
function channelReferenceScope(type, id, m=maps()){
  const tier2Ids = new Set();
  const activityCodes = new Set();
  const tier4Ids = new Set();
  if(type === 'tier1'){
    state.data.channels.tier2.filter(t2=>t2.tier1_id===id).forEach(t2=>tier2Ids.add(t2.id));
  }else if(type === 'tier2'){
    tier2Ids.add(id);
  }
  if(type === 'tier1' || type === 'tier2'){
    state.data.activities.filter(a=>tier2Ids.has(a.tier2_id)).forEach(a=>activityCodes.add(a.code));
  }else if(type === 'tier3'){
    activityCodes.add(id);
    state.data.activities.filter(a=>a.tier3_parent_code===id).forEach(a=>activityCodes.add(a.code));
  }else if(type === 'tier4'){
    tier4Ids.add(id);
    state.data.activities.filter(a=>a.tier4_id===id).forEach(a=>activityCodes.add(a.code));
  }
  (state.data.channels.tier4 || []).forEach(t4=>{
    if(activityCodes.has(t4.tier3_code)) tier4Ids.add(t4.id);
  });
  return {tier2Ids, activityCodes, tier4Ids};
}
function channelReferenceDetails(type, id){
  const m = maps();
  const scope = channelReferenceScope(type, id, m);
  const customerMatches = c=>{
    const codes = new Set(customerActivityCodes(c, m));
    if([...scope.activityCodes].some(code=>codes.has(code))) return true;
    if(c.tier4_id && scope.tier4Ids.has(c.tier4_id)) return true;
    return (type === 'tier1' || type === 'tier2') && c.tier2_id && scope.tier2Ids.has(c.tier2_id);
  };
  const leadMatches = l=>{
    if(l.activity_code && scope.activityCodes.has(l.activity_code)) return true;
    return (type === 'tier1' || type === 'tier2') && l.tier2_id && scope.tier2Ids.has(l.tier2_id);
  };
  const activityMatches = a=>{
    if(scope.activityCodes.has(a.code)) return true;
    if(a.tier3_parent_code && scope.activityCodes.has(a.tier3_parent_code)) return true;
    return (type === 'tier1' || type === 'tier2') && a.tier2_id && scope.tier2Ids.has(a.tier2_id);
  };
  const customers = state.data.customers.filter(customerMatches);
  const customerIds = new Set(customers.map(c=>c.id));
  const revenues = state.data.revenues.filter(r=>customerIds.has(r.customer));
  const adCampaigns = (state.data.ad_campaigns || []).filter(c=>scope.activityCodes.has(c.activity_code));
  return {
    customers,
    leads:(state.data.leads || []).filter(leadMatches),
    activities:state.data.activities.filter(activityMatches),
    tier4:(state.data.channels.tier4 || []).filter(t4=>scope.tier4Ids.has(t4.id)),
    adCampaigns,
    revenues,
    revenueTotal:revenues.reduce((s,r)=>s+(n(r.amount)||0),0)
  };
}
function channelReferenceCount(type, id){
  const refs = channelReferenceDetails(type, id);
  return refs.customers.length + refs.leads.length + refs.activities.length + refs.tier4.length + refs.adCampaigns.length + refs.revenues.length;
}
function channelMetricKey(type, id, metric){ return `${type}::${id || ''}::${metric}`; }
function channelMetricButtonHtml(type, id, metric, value, label){
  const key = channelMetricKey(type, id, metric);
  const open = channelManagerUi().metricOpenKey === key;
  const disabled = !Number(value || 0);
  return `<button type="button" class="channel-detail-metric action ${open?'open':''}" data-channel-metric-toggle="${esc(key)}" ${disabled?'disabled':''} title="${disabled?'暂无明细':'点击查看明细'}"><b>${esc(value)}</b><span>${esc(label)}${open?' · 已展开':''}</span></button>`;
}
function channelJumpMetricHtml(type, id, value, label){
  const disabled = !id;
  return `<button type="button" class="channel-detail-metric action" ${disabled?'disabled':''} data-ch-jump-type="${esc(type)}" data-ch-jump-id="${esc(id || '')}" title="${disabled?'暂无归属':'点击跳转到该渠道'}"><b>${esc(value || '-')}</b><span>${esc(label)}</span></button>`;
}
function channelRefMetricHtml(type, id, hasRefs){
  const key = channelKey(type, id);
  const open = channelManagerUi().refOpenKey === key;
  return `<button type="button" class="channel-detail-metric channel-ref-metric ${open?'open':''}" data-channel-ref-toggle="${esc(key)}" ${hasRefs?'':'disabled'} title="${hasRefs?'点击查看业务引用明细':'暂无业务引用'}"><b>${hasRefs?'有':'无'}</b><span>业务引用${open?' · 已展开':''}</span></button>`;
}
function channelMetricActionItem(type, id, main, meta=''){
  return `<button type="button" class="channel-ref-item channel-ref-action" data-ch-select="${esc(type)}" data-ch-id="${esc(id)}"><span class="main">${esc(main || id)}</span><span class="meta">${esc(meta || '')}</span></button>`;
}
function channelPlainMetricItem(main, meta=''){
  return `<div class="channel-ref-item"><span class="main">${esc(main || '-')}</span><span class="meta">${esc(meta || '')}</span></div>`;
}
function channelMetricPanelHtml(type, id, tier2Of, tier3Of, tier4Of){
  const key = channelManagerUi().metricOpenKey || '';
  const [openType, openId, metric] = key.split('::');
  if(openType !== type || openId !== String(id || '')) return '';
  const d = state.data, m = maps();
  const limit = 12;
  const section = (title, items, render)=>{
    const shown = items.slice(0, limit).map(render).join('');
    const more = items.length > limit ? `<div class="channel-ref-more">还有 ${items.length - limit} 项未显示,可在渠道树继续查看。</div>` : '';
    return `<div class="channel-ref-section"><div class="channel-ref-section-title">${esc(title)}<span class="channel-mini-pill">${items.length}</span></div><div class="channel-ref-list">${shown || '<div class="channel-ref-more">暂无明细</div>'}${more}</div></div>`;
  };
  if(type === 'tier1'){
    const t2s = tier2Of(id);
    const t3s = t2s.flatMap(t2=>tier3Of(t2.id));
    const t4s = t3s.flatMap(a=>tier4Of(a.code));
    if(metric === 'tier2') return `<div class="channel-ref-panel"><div class="channel-ref-panel-head">二级渠道明细<span class="channel-mini-pill">${t2s.length} 项</span></div><div class="channel-ref-panel-body">${section('二级渠道', t2s, t2=>channelMetricActionItem('tier2', t2.id, t2.name, channelStatusText(channelEntityActive('tier2', t2, m))))}</div></div>`;
    if(metric === 'tier3') return `<div class="channel-ref-panel"><div class="channel-ref-panel-head">三级渠道明细<span class="channel-mini-pill">${t3s.length} 项</span></div><div class="channel-ref-panel-body">${section('三级渠道', t3s, a=>channelMetricActionItem('tier3', a.code, a.name || a.code, m.t2[a.tier2_id]?.name || '未归属二级'))}</div></div>`;
    if(metric === 'tier4') return `<div class="channel-ref-panel"><div class="channel-ref-panel-head">四级渠道明细<span class="channel-mini-pill">${t4s.length} 项</span></div><div class="channel-ref-panel-body">${section('四级渠道', t4s, t4=>channelMetricActionItem('tier4', t4.id, t4.name || t4.id, m.act[t4.tier3_code]?.name || '未归属三级'))}</div></div>`;
  }
  if(type === 'tier2'){
    const t3s = tier3Of(id);
    const t4s = t3s.flatMap(a=>tier4Of(a.code));
    if(metric === 'tier3') return `<div class="channel-ref-panel"><div class="channel-ref-panel-head">三级渠道明细<span class="channel-mini-pill">${t3s.length} 项</span></div><div class="channel-ref-panel-body">${section('三级渠道', t3s, a=>channelMetricActionItem('tier3', a.code, a.name || a.code, a.date || a.code))}</div></div>`;
    if(metric === 'tier4') return `<div class="channel-ref-panel"><div class="channel-ref-panel-head">四级渠道明细<span class="channel-mini-pill">${t4s.length} 项</span></div><div class="channel-ref-panel-body">${section('四级渠道', t4s, t4=>channelMetricActionItem('tier4', t4.id, t4.name || t4.id, m.act[t4.tier3_code]?.name || '未归属三级'))}</div></div>`;
  }
  if(type === 'tier3'){
    const a = m.act[id];
    const customers = d.customers.filter(c=>customerActivityCodes(c, m).includes(id));
    const leads = (d.leads || []).filter(l=>l.activity_code === id);
    const t4s = a ? tier4Of(a.code) : [];
    if(metric === 'customers') return `<div class="channel-ref-panel"><div class="channel-ref-panel-head">关联客户明细<span class="channel-mini-pill">${customers.length} 项</span></div><div class="channel-ref-panel-body">${section('客户', customers, c=>channelPlainMetricItem(c.short || c.name || c.id, c.sign_date || c.sign_year || ''))}</div></div>`;
    if(metric === 'leads') return `<div class="channel-ref-panel"><div class="channel-ref-panel-head">关联线索明细<span class="channel-mini-pill">${leads.length} 项</span></div><div class="channel-ref-panel-body">${section('线索', leads, l=>channelPlainMetricItem(l.company || l.contact || l.id, l.date || leadStatusLabel(l.status)))}</div></div>`;
    if(metric === 'tier4') return `<div class="channel-ref-panel"><div class="channel-ref-panel-head">四级渠道明细<span class="channel-mini-pill">${t4s.length} 项</span></div><div class="channel-ref-panel-body">${section('四级渠道', t4s, t4=>channelMetricActionItem('tier4', t4.id, t4.name || t4.id, channelStatusText(channelEntityActive('tier4', t4, m))))}</div></div>`;
  }
  return '';
}
function channelReferencePanelHtml(type, id){
  if(channelManagerUi().refOpenKey !== channelKey(type, id)) return '';
  const m = maps();
  const refs = channelReferenceDetails(type, id);
  const total = channelReferenceCount(type, id);
  if(!total) return '';
  const limit = 8;
  const section = (title, items, render, meta='')=>{
    if(!items.length) return '';
    const shown = items.slice(0, limit).map(render).join('');
    const more = items.length > limit ? `<div class="channel-ref-more">还有 ${items.length - limit} 条未显示,可到对应列表继续筛选查看。</div>` : '';
    return `<div class="channel-ref-section"><div class="channel-ref-section-title">${esc(title)}<span class="channel-mini-pill">${items.length}</span>${meta ? `<span class="dim">${esc(meta)}</span>` : ''}</div><div class="channel-ref-list">${shown}${more}</div></div>`;
  };
  return `<div class="channel-ref-panel">
    <div class="channel-ref-panel-head">业务引用明细<span class="channel-mini-pill">${total} 项</span></div>
    <div class="channel-ref-panel-body">
      ${section('客户', refs.customers, c=>`<div class="channel-ref-item"><span class="main">${esc(c.short || c.name || c.id)}</span><span class="meta">${esc(c.sign_date || c.sign_year || '')}</span></div>`)}
      ${section('线索', refs.leads, l=>`<div class="channel-ref-item"><span class="main">${esc(l.company || l.contact || l.id)}</span><span class="meta">${esc(l.date || leadStatusLabel(l.status))}</span></div>`)}
      ${section('市场活动/三级记录', refs.activities, a=>`<div class="channel-ref-item"><span class="main">${esc(a.name || a.code)}</span><span class="meta">${esc(a.date || a.code)}</span></div>`)}
      ${section('四级渠道', refs.tier4, t4=>`<div class="channel-ref-item"><span class="main">${esc(t4.name || t4.id)}</span><span class="meta">${esc(m.act[t4.tier3_code]?.name || t4.tier3_code || '')}</span></div>`)}
      ${section('投放项目', refs.adCampaigns, c=>`<div class="channel-ref-item"><span class="main">${esc(c.name || c.id)}</span><span class="meta">${esc(c.status === 'running' ? '投放中' : c.status === 'paused' ? '已暂停' : '已结束')}</span></div>`)}
      ${section('营业额记录', refs.revenues, r=>`<div class="channel-ref-item"><span class="main">${esc(m.cust[r.customer]?.short || m.cust[r.customer]?.name || r.customer)}</span><span class="meta">${esc(r.month || '')} · ¥${esc(fmtMoneyFull(r.amount))}</span></div>`, `合计 ¥${fmtMoneyFull(refs.revenueTotal)}`)}
    </div>
  </div>`;
}
function uniqueTier4Name(tier3Code, base='新四级渠道'){
  const names = new Set((state.data.channels.tier4 || []).filter(x=>x.tier3_code===tier3Code).map(x=>String(x.name || '')));
  if(!names.has(base)) return base;
  let i = 2;
  while(names.has(`${base}${i}`)) i++;
  return `${base}${i}`;
}
async function addTier4(tier3Code, opts={}){
  const parent = state.data.activities.find(a=>a.code===tier3Code);
  if(!parent){ toast('请先选择三级渠道'); return null; }
  const name = opts.inline ? uniqueTier4Name(tier3Code) : prompt('四级渠道名称,如 官网表单、电话咨询、展会扫码');
  if(!name) return null;
  const list = state.data.channels.tier4 = state.data.channels.tier4 || [];
  const order = Math.max(0,...list.filter(x=>x.tier3_code===tier3Code).map(x=>x.order||0)) + 1;
  const id = safeId('T4');
  const before=clone(state.data),beforeUi=cloneChannelUi();
  list.push({id, tier3_code:tier3Code, name:name.trim(), order, active:true});
  const ui = channelManagerUi(); ui.selectedType = 'tier4'; ui.selectedId = id;
  const t2 = state.data.channels.tier2.find(x=>x.id===parent.tier2_id);
  if(t2) ui.collapsed[t2.tier1_id] = false;
  if(!await persistChannelChange(before,beforeUi,'新增四级渠道','四级渠道新增失败',opts.button || null)) return null;
  renderAll();
  requestAnimationFrame(()=>{
    const input = document.querySelector(`[data-ch-t4-name="${CSS.escape(id)}"]`);
    if(input){ input.focus(); input.select(); }
  });
  toast(opts.inline ? '已新增四级渠道,请修改名称' : '四级渠道已新增');
  return id;
}
async function toggleTier4Active(id, opts={}){
  const t4 = state.data.channels.tier4.find(x=>x.id===id);
  if(!t4) return false;
  if(t4.active===false){
    const before=clone(state.data),beforeUi=cloneChannelUi();
    t4.active=true;
    if(!await persistChannelChange(before,beforeUi,'恢复启用四级渠道','四级渠道状态保存失败',opts.button || null)) return false;
    renderAll(); toast('四级渠道已恢复启用'); return true;
  }
  if(channelRefsTier4(id) && !confirm(`「${t4.name || t4.id}」已有业务引用。停用后新数据无法录入,历史数据保留。继续?`)) return false;
  const before=clone(state.data),beforeUi=cloneChannelUi();
  t4.active = false;
  if(!await persistChannelChange(before,beforeUi,'停用四级渠道','四级渠道状态保存失败',opts.button || null)) return false;
  renderAll(); toast('四级渠道已停用');
  return true;
}
async function deleteTier4(id, opts={}){
  const t4 = state.data.channels.tier4.find(x=>x.id===id);
  if(!t4) return false;
  if(channelRefsTier4(id)){ toast('该四级已有活动或客户引用,不能删除;如暂不使用可点停用'); return false; }
  if(!confirm(`确认删除四级渠道「${t4.name || t4.id}」? 删除后不可恢复。`)) return false;
  const before=clone(state.data),beforeUi=cloneChannelUi();
  rememberDeletedChannelLabel('tier4', t4, '删除四级渠道');
  state.data.channels.tier4 = state.data.channels.tier4.filter(x=>x.id!==id);
  const ui = channelManagerUi(); ui.selectedType = 'tier3'; ui.selectedId = t4.tier3_code;
  if(!await persistChannelChange(before,beforeUi,'删除四级渠道','四级渠道删除失败',opts.button || null)) return false;
  renderAll(); toast('四级渠道已删除');
  return true;
}
function chooseChannelFromPrompt(list, title, labelFn){
  if(!list.length){ toast('没有可选的目标渠道'); return null; }
  const lines = list.map((x,i)=>`${i+1}. ${labelFn(x)}`).join('\n');
  const raw = prompt(`${title}\n\n${lines}\n\n请输入序号或名称`);
  if(!raw) return null;
  const text = raw.trim();
  const idx = Number(text);
  if(Number.isInteger(idx) && idx >= 1 && idx <= list.length) return list[idx-1];
  return list.find(x=>[x.id,x.code,x.name].some(v=>String(v || '').trim() === text)) || null;
}
function tier3PathLabel(a, m=maps()){
  if(!a) return '-';
  const t2 = m.t2[a.tier2_id] || null;
  const t1 = t2 ? m.t1[t2.tier1_id] : null;
  return `${t1?.name || '未归属一级'} / ${t2?.name || '未归属二级'} / ${a.name || a.code || '-'}`;
}
function tier3DemoteCandidates(source){
  const m = maps();
  return (state.data.activities || [])
    .filter(x=>x && x.code !== source?.code && channelEntityActive('tier3', x, m))
    .sort((a,b)=>{
      const sameA = a.tier2_id === source?.tier2_id ? 0 : 1;
      const sameB = b.tier2_id === source?.tier2_id ? 0 : 1;
      return sameA - sameB || tier3PathLabel(a, m).localeCompare(tier3PathLabel(b, m), 'zh-CN');
    });
}
async function promoteTier2(id, opts={}){
  const t2 = state.data.channels.tier2.find(x=>x.id===id);
  if(!t2) return false;
  if(!confirm(`将「${t2.name}」升级为新的一级渠道?\n\n为保留现有线索/客户引用,系统会新建同名一级,并把这个二级整体移入该一级下。`)) return false;
  const before=clone(state.data),beforeUi=cloneChannelUi();
  const order = Math.max(0,...state.data.channels.tier1.map(x=>x.order||0))+1;
  const t1id = safeId('T1');
  state.data.channels.tier1.push({id:t1id,name:t2.name,order,active:t2.active!==false,tracking_mode:t2.tracking_mode || 'event'});
  t2.tier1_id = t1id;
  t2.order = 1;
  const ui = channelManagerUi(); ui.selectedType = 'tier1'; ui.selectedId = t1id; ui.collapsed[t1id] = false;
  if(!await persistChannelChange(before,beforeUi,'二级渠道升级','渠道升级失败',opts.button || null)) return false;
  renderAll(); toast('二级渠道已升级为一级');
  return true;
}
async function demoteTier1(id, opts={}){
  const t1 = state.data.channels.tier1.find(x=>x.id===id);
  if(!t1) return false;
  const children = state.data.channels.tier2.filter(x=>x.tier1_id===id);
  if(children.length){ toast('该一级下还有二级渠道,为避免打散层级,请先迁移或删除下级后再降级'); return false; }
  const target = chooseChannelFromPrompt(state.data.channels.tier1.filter(x=>x.id!==id), `选择「${t1.name}」降级后归属的一级渠道`, x=>x.name);
  if(!target) return false;
  const before=clone(state.data),beforeUi=cloneChannelUi();
  const order = Math.max(0,...state.data.channels.tier2.filter(x=>x.tier1_id===target.id).map(x=>x.order||0))+1;
  const t2id = safeId('T2');
  state.data.channels.tier2.push({id:t2id,tier1_id:target.id,name:t1.name,order,active:t1.active!==false,code_prefix:'GEN',tracking_mode:t1.tracking_mode || 'event'});
  state.data.channels.tier1 = state.data.channels.tier1.filter(x=>x.id!==id);
  const ui = channelManagerUi(); ui.selectedType = 'tier2'; ui.selectedId = t2id; ui.collapsed[target.id] = false;
  if(!await persistChannelChange(before,beforeUi,'一级渠道降级','渠道降级失败',opts.button || null)) return false;
  renderAll(); toast('一级渠道已降级为二级');
  return true;
}
async function demoteTier2(id, opts={}){
  const d = state.data;
  const t2 = d.channels.tier2.find(x=>x.id===id);
  if(!t2) return false;
  const childTier3 = d.activities.filter(a=>!isActivityLeaf(a) && a.tier2_id===id);
  const directCustomers = (d.customers || []).filter(c=>c.tier2_id===id);
  const directLeads = (d.leads || []).filter(l=>l.tier2_id===id);
  const candidates = d.channels.tier2.filter(x=>x.id!==id && x.active!==false);
  const target = chooseChannelFromPrompt(candidates, `选择「${t2.name}」降级后归属的二级渠道`, x=>`${maps().t1[x.tier1_id]?.name || '-'} / ${x.name}`);
  if(!target) return false;
  const summary = childTier3.length
    ? `

该二级下的 ${childTier3.length} 个三级渠道会自动降为新三级下的四级渠道;相关线索/客户/活动引用会同步改到新层级。`
    : `

该二级暂无下属三级,会直接降为三级渠道。`;
  if(!confirm(`将「${t2.name}」降级为「${target.name}」下的三级渠道?${summary}`)) return false;
  const before=clone(state.data),beforeUi=cloneChannelUi();
  const year = new Date().getFullYear();
  const code = generateTier3Code(year, t2.name);
  d.activities.push({code, seq:null, tier2_id:target.id, tier2_raw:null, date:null, name:t2.name, year,
    target:0, leads_actual:0, valid_customers:0, opportunities:0, signed:0, partners:0, cost_exhibition:0, cost_travel:0, cost_labor:0, active:t2.active!==false});
  const newTier3 = d.activities.find(a=>a.code===code);
  if(newTier3) newTier3.tracking_mode = t2.tracking_mode || 'event';

  const childToTier4 = new Map();
  let nextOrder = Math.max(0,...(d.channels.tier4 || []).filter(x=>x.tier3_code===code).map(x=>x.order||0));
  childTier3.forEach(child=>{
    const tier4Id = safeId('T4');
    nextOrder += 1;
    const tier4 = {id:tier4Id, tier3_code:code, name:child.name || child.code, order:nextOrder, active:child.active!==false, tracking_mode:child.tracking_mode || 'event'};
    d.channels.tier4 = d.channels.tier4 || [];
    d.channels.tier4.push(tier4);
    childToTier4.set(child.code, tier4);
    // 原三级下面如果已经有四级,无法再下沉到五级,统一改挂到新的三级下面,避免成为异常引用。
    (d.channels.tier4 || []).forEach(t4=>{
      if(t4.id !== tier4Id && t4.tier3_code === child.code) t4.tier3_code = code;
    });
  });

  d.activities.forEach(a=>{
    const selfTier4 = childToTier4.get(a.code);
    if(selfTier4){
      a.tier3_parent_code = code;
      a.tier2_id = target.id;
      a.tier2_raw = null;
      a.tier4_id = selfTier4.id;
      a.tier4_name = selfTier4.name;
      a.name = selfTier4.name || a.name;
      return;
    }
    const tier4 = childToTier4.get(a.tier3_parent_code);
    if(tier4){
      a.tier3_parent_code = code;
      a.tier2_id = target.id;
      a.tier4_id = tier4.id;
      a.tier4_name = tier4.name;
    }else if(a.tier2_id === id){
      a.tier2_id = target.id;
    }
  });

  (d.customers || []).forEach(c=>{
    const codes = Array.isArray(c.activity_codes) ? c.activity_codes : [];
    let matchedTier4 = null;
    const mapped = codes.map(oldCode=>{
      const tier4 = childToTier4.get(oldCode);
      if(tier4){ matchedTier4 = matchedTier4 || tier4; return oldCode; }
      return oldCode;
    });
    if(matchedTier4){
      c.activity_codes = Array.from(new Set(mapped));
      c.tier4_id = matchedTier4.id;
      c.tier2_id = target.id;
    }else if(c.tier2_id === id){
      c.tier2_id = target.id;
      if(!codes.includes(code)) c.activity_codes = Array.from(new Set([...codes, code]));
    }
  });

  (d.leads || []).forEach(l=>{
    const tier4 = childToTier4.get(l.activity_code);
    if(tier4){
      l.tier2_id = target.id;
    }else if(l.tier2_id === id){
      l.tier2_id = target.id;
      if(!l.activity_code) l.activity_code = code;
    }
  });

  d.channels.tier2 = d.channels.tier2.filter(x=>x.id!==id);
  const ui = channelManagerUi(); ui.selectedType = 'tier3'; ui.selectedId = code; ui.collapsed[target.tier1_id] = false;
  if(!await persistChannelChange(before,beforeUi,'二级渠道降级','渠道降级失败',opts.button || null)) return false;
  renderAll(); toast(childTier3.length ? `二级渠道已降级,${childTier3.length} 个三级已转为四级` : '二级渠道已降级为三级');
  return true;
}
async function promoteTier3(code, opts={}){
  const a = state.data.activities.find(x=>x.code===code);
  if(!a) return false;
  const t1id = tier1OfTier2(a.tier2_id);
  if(!t1id){ toast('该三级缺少上级二级,无法升级'); return false; }
  if(!confirm(`将「${a.name || a.code}」升级为二级渠道?\n\n为保留活动编码、线索和客户引用,系统会新建同名二级,并把该三级移入新二级下。`)) return false;
  const before=clone(state.data),beforeUi=cloneChannelUi();
  const order = Math.max(0,...state.data.channels.tier2.filter(x=>x.tier1_id===t1id).map(x=>x.order||0))+1;
  const t2id = safeId('T2');
  state.data.channels.tier2.push({id:t2id,tier1_id:t1id,name:a.name || a.code,order,active:true,code_prefix:'GEN',tracking_mode:a.tracking_mode || 'event'});
  const oldTier2 = a.tier2_id;
  a.tier2_id = t2id;
  syncActivityTier2References(a.code, oldTier2, t2id);
  const ui = channelManagerUi(); ui.selectedType = 'tier2'; ui.selectedId = t2id; ui.collapsed[t1id] = false;
  if(!await persistChannelChange(before,beforeUi,'三级渠道升级','渠道升级失败',opts.button || null)) return false;
  renderAll(); toast('三级渠道已升级为二级');
  return true;
}
async function demoteTier3(code, opts={}){
  const a = state.data.activities.find(x=>x.code===code);
  if(!a) return false;
  if(channelRefsTier3(code)){ toast('该三级已有线索/客户引用或下属四级,不能直接降级,请先迁移后再调整'); return false; }
  const select = document.querySelector(`[data-ch-t3-demote-target="${CSS.escape(code)}"]`);
  const targetCode = select?.value || '';
  if(!targetCode){ toast('请先选择降级后归属的三级渠道'); return false; }
  const target = tier3DemoteCandidates(a).find(x=>x.code===targetCode);
  if(!target){ toast('降级目标无效,请重新选择'); return false; }
  const before=clone(state.data),beforeUi=cloneChannelUi();
  const id = safeId('T4');
  const order = Math.max(0,...(state.data.channels.tier4 || []).filter(x=>x.tier3_code===target.code).map(x=>x.order||0))+1;
  state.data.channels.tier4.push({id,tier3_code:target.code,name:a.name || a.code,order,active:true,tracking_mode:a.tracking_mode || 'event'});
  state.data.activities = state.data.activities.filter(x=>x.code!==code);
  const ui = channelManagerUi(); ui.selectedType = 'tier4'; ui.selectedId = id;
  if(!await persistChannelChange(before,beforeUi,'三级渠道降级','渠道降级失败',opts.button || null)) return false;
  renderAll(); toast('三级渠道已降级为四级');
  return true;
}
async function promoteTier4(id, opts={}){
  const t4 = state.data.channels.tier4.find(x=>x.id===id);
  if(!t4) return false;
  const parent = state.data.activities.find(a=>a.code===t4.tier3_code);
  if(!parent){ toast('该四级缺少上级三级,无法升级'); return false; }
  const before=clone(state.data),beforeUi=cloneChannelUi();
  const year = parent.year || (parent.date ? Number(String(parent.date).slice(0,4)) : new Date().getFullYear());
  const code = generateTier3Code(year, t4.name || '新三级渠道');
  state.data.activities.push({code, seq:null, tier2_id:parent.tier2_id, tier2_raw:null, date:parent.date || null, name:t4.name || '新三级渠道', year,
    target:0, leads_actual:0, valid_customers:0, opportunities:0, signed:0, partners:0, cost_exhibition:0, cost_travel:0, cost_labor:0,tracking_mode:t4.tracking_mode || 'event'});
  const affectedActivityCodes = new Set();
  state.data.activities.forEach(a=>{
    if(a.code === code || a.tier4_id !== id) return;
    affectedActivityCodes.add(a.code);
    a.tier3_parent_code = code;
    a.tier2_id = parent.tier2_id;
    a.tier4_id = null;
    a.tier4_name = null;
  });
  state.data.customers.forEach(c=>{
    if(c.tier4_id !== id) return;
    const codes = Array.isArray(c.activity_codes) ? c.activity_codes : [];
    c.activity_codes = Array.from(new Set([...codes.filter(x=>x!==parent.code), code]));
    c.tier2_id = parent.tier2_id;
    c.tier4_id = null;
  });
  (state.data.leads || []).forEach(l=>{
    if(affectedActivityCodes.has(l.activity_code)) l.tier2_id = parent.tier2_id;
  });
  state.data.channels.tier4 = state.data.channels.tier4.filter(x=>x.id!==id);
  const ui = channelManagerUi(); ui.selectedType = 'tier3'; ui.selectedId = code;
  if(!await persistChannelChange(before,beforeUi,'四级渠道升级','渠道升级失败',opts.button || null)) return false;
  renderAll(); toast('四级渠道已升级为三级');
  return true;
}
function uniqueTier1Name(base='新一级渠道'){
  const names = new Set(state.data.channels.tier1.map(x=>String(x.name || '')));
  if(!names.has(base)) return base;
  let i = 2;
  while(names.has(`${base}${i}`)) i++;
  return `${base}${i}`;
}
async function addTier1(opts={}){
  const name = opts.inline ? uniqueTier1Name() : prompt('一级渠道名称');
  if(!name) return null;
  const order=Math.max(0,...state.data.channels.tier1.map(x=>x.order||0))+1;
  const id = safeId('T1');
  const before=clone(state.data),beforeUi=cloneChannelUi();
  state.data.channels.tier1.push({id,name:name.trim(),order,active:true});
  const ui = channelManagerUi(); ui.selectedType = 'tier1'; ui.selectedId = id;
  if(!await persistChannelChange(before,beforeUi,'新增一级渠道','一级渠道新增失败',opts.button || null)) return null;
  renderAll();
  if(opts.inline){
    requestAnimationFrame(()=>{
      const input = document.querySelector(`[data-ch-t1-name="${CSS.escape(id)}"]`);
      if(input){ input.focus(); input.select(); }
    });
    toast('已新增一级渠道,请在右侧修改名称');
  }else{
    toast('一级渠道已新增');
  }
  return id;
}
function uniqueTier2Name(t1id, base='新二级渠道'){
  const names = new Set(state.data.channels.tier2.filter(x=>x.tier1_id===t1id).map(x=>String(x.name || '')));
  if(!names.has(base)) return base;
  let i = 2;
  while(names.has(`${base}${i}`)) i++;
  return `${base}${i}`;
}
async function addTier2(t1id, opts={}){
  if(!t1id){ toast('请先选择一级渠道'); return null; }
  const name = opts.inline ? uniqueTier2Name(t1id) : prompt('二级渠道名称');
  if(!name) return null;
  const order=Math.max(0,...state.data.channels.tier2.filter(x=>x.tier1_id===t1id).map(x=>x.order||0))+1;
  const id = safeId('T2');
  const before=clone(state.data),beforeUi=cloneChannelUi();
  state.data.channels.tier2.push({id,tier1_id:t1id,name:name.trim(),order,active:true,code_prefix:'GEN'});
  const ui = channelManagerUi(); ui.selectedType = 'tier2'; ui.selectedId = id; ui.collapsed[t1id] = false;
  if(!await persistChannelChange(before,beforeUi,'新增二级渠道','二级渠道新增失败',opts.button || null)) return null;
  renderAll();
  if(opts.inline){
    requestAnimationFrame(()=>{
      const input = document.querySelector(`[data-ch-t2-name="${CSS.escape(id)}"]`);
      if(input){ input.focus(); input.select(); }
    });
    toast('已新增二级渠道,请修改名称');
  }else{
    toast('二级渠道已新增');
  }
  return id;
}
function uniqueTier3Name(tier2id, base='新三级渠道'){
  const names = new Set(state.data.activities.filter(x=>x.tier2_id===tier2id).map(x=>String(x.name || '')));
  if(!names.has(base)) return base;
  let i = 2;
  while(names.has(`${base}${i}`)) i++;
  return `${base}${i}`;
}
async function addTier3(tier2id, opts={}){
  if(!tier2id){ toast('请先选择二级渠道'); return null; }
  const name = opts.inline ? uniqueTier3Name(tier2id) : prompt('三级渠道名称,如 宁波展、物博会、官网询盘');
  if(!name) return null;
  const year = 2026;
  const code = generateTier3Code(year, name);
  const before=clone(state.data),beforeUi=cloneChannelUi();
  state.data.activities.push({code, seq:null, tier2_id:tier2id, tier2_raw:null, date:null, name:name.trim(), year,
    target:0, leads_actual:0, valid_customers:0, opportunities:0, signed:0, partners:0, cost_exhibition:0, cost_travel:0, cost_labor:0});
  const ui = channelManagerUi(); ui.selectedType = 'tier3'; ui.selectedId = code;
  const t2 = state.data.channels.tier2.find(x=>x.id===tier2id);
  if(t2) ui.collapsed[t2.tier1_id] = false;
  if(!await persistChannelChange(before,beforeUi,'新增三级渠道','三级渠道新增失败',opts.button || null)) return null;
  renderAll();
  requestAnimationFrame(()=>{
    const input = document.querySelector(`[data-ch-t3-name="${CSS.escape(code)}"]`);
    if(input){ input.focus(); input.select(); }
  });
  toast(opts.inline ? '已新增三级渠道,请修改名称' : '三级渠道已新增');
  return code;
}
async function toggleTier1Active(id, opts={}){
  const t=state.data.channels.tier1.find(x=>x.id===id); if(!t) return;
  if(t.active===false){
    const before=clone(state.data),beforeUi=cloneChannelUi(); t.active=true;
    if(!await persistChannelChange(before,beforeUi,'恢复启用一级渠道','一级渠道状态保存失败',opts.button || null)) return false;
    renderAll(); toast('一级渠道已恢复启用'); return true;
  }
  if(channelRefsTier1(id) && !confirm(`「${t.name}」已有业务引用。停用后新数据无法录入,历史数据保留。继续?`)) return false;
  const before=clone(state.data),beforeUi=cloneChannelUi();
  t.active = false;
  if(!await persistChannelChange(before,beforeUi,'停用一级渠道','一级渠道状态保存失败',opts.button || null)) return false;
  renderAll(); toast('一级渠道已停用'); return true;
}
async function deleteTier1(id, opts={}){
  const t=state.data.channels.tier1.find(x=>x.id===id); if(!t) return;
  const children = state.data.channels.tier2.filter(x=>x.tier1_id===id);
  if(children.length){ toast('该一级下还有二级渠道,请先迁移或删除下级;如暂不使用可点停用'); return false; }
  if(channelRefsTier1(id)){ toast('该一级已有业务引用,不能删除;如暂不使用可点停用'); return false; }
  if(!confirm(`确认删除一级渠道「${t.name}」? 删除后不可恢复。`)) return false;
  const before=clone(state.data),beforeUi=cloneChannelUi();
  rememberDeletedChannelLabel('tier1', t, '删除一级渠道');
  state.data.channels.tier1=state.data.channels.tier1.filter(x=>x.id!==id);
  const first = state.data.channels.tier1.slice().sort((a,b)=>a.order-b.order)[0];
  const ui = channelManagerUi(); ui.selectedType = first ? 'tier1' : null; ui.selectedId = first?.id || null;
  if(!await persistChannelChange(before,beforeUi,'删除一级渠道','一级渠道删除失败',opts.button || null)) return false;
  renderAll(); toast('一级渠道已删除'); return true;
}
async function toggleTier2Active(id, opts={}){
  const t=state.data.channels.tier2.find(x=>x.id===id); if(!t) return;
  if(t.active===false){
    const before=clone(state.data),beforeUi=cloneChannelUi(); t.active=true;
    if(!await persistChannelChange(before,beforeUi,'恢复启用二级渠道','二级渠道状态保存失败',opts.button || null)) return false;
    renderAll(); toast('二级渠道已恢复启用'); return true;
  }
  if(channelRefsTier2(id) && !confirm(`「${t.name}」已有下级或业务引用。停用后新数据无法录入,历史数据保留。继续?`)) return false;
  const before=clone(state.data),beforeUi=cloneChannelUi();
  t.active = false;
  if(!await persistChannelChange(before,beforeUi,'停用二级渠道','二级渠道状态保存失败',opts.button || null)) return false;
  renderAll(); toast('二级渠道已停用'); return true;
}
async function deleteTier2(id, opts={}){
  const t=state.data.channels.tier2.find(x=>x.id===id); if(!t) return;
  const children = state.data.activities.filter(a=>!isActivityLeaf(a) && a.tier2_id===id);
  if(children.length){ toast('该二级下还有三级渠道,请先迁移或删除下级;如暂不使用可点停用'); return false; }
  if(channelRefsTier2(id)){ toast('该二级已有业务引用,不能删除;如暂不使用可点停用'); return false; }
  if(!confirm(`确认删除二级渠道「${t.name}」? 删除后不可恢复。`)) return false;
  const before=clone(state.data),beforeUi=cloneChannelUi();
  rememberDeletedChannelLabel('tier2', t, '删除二级渠道');
  state.data.channels.tier2=state.data.channels.tier2.filter(x=>x.id!==id);
  const ui = channelManagerUi(); ui.selectedType = 'tier1'; ui.selectedId = t.tier1_id;
  if(!await persistChannelChange(before,beforeUi,'删除二级渠道','二级渠道删除失败',opts.button || null)) return false;
  renderAll(); toast('二级渠道已删除'); return true;
}

function showView(name){
  if(name==='ad-monitor'&&$('view-ad-monitor')?.dataset.entryWorkspacePanel==='monitor'){
    if(!showView('entry-act'))return false;
    window.setEntryWorkspaceMode?.('entry-act','monitor');
    return true;
  }
  if(!$('view-'+name)?.classList.contains('view')) return false;
  const previous=document.querySelector('.view.active')?.id?.replace(/^view-/,'')||'';
  const resetPageScroll=()=>{if(document.scrollingElement)document.scrollingElement.scrollTop=0;document.documentElement.scrollTop=0;document.body.scrollTop=0;};
  document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active', v.id === 'view-'+name));
  const navView=name==='ad-monitor'?'entry-act':name;
  $('tabbar').querySelectorAll('button').forEach(b=>{
    const active=b.dataset.view===navView;
    b.classList.toggle('active',active);
    if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
  });
  if($('btn-import')) $('btn-import').textContent=name==='eventlib'?'导入活动库':'导入JSON';
  if($('btn-export')) $('btn-export').textContent=name==='eventlib'?'导出活动库':'导出JSON';
  if(name==='entry-exp'){ renderExposureEntryControls(); renderExposureList(); renderExposureDash(); }
  if(name==='design-requests') window.DashboardDesignRequests?.render();
  if(name==='promotion') window.DashboardPromotion?.render();
  if(name==='projects') window.DashboardProjects?.render();
  if(name==='ad-monitor') window.DashboardAdMonitor?.render();
  if(name==='eventlib'){
    const view=$('view-eventlib');view?.classList.add('resource-loading');
    window.DashboardResources?.loadNotionLibrary().then(()=>{view?.classList.remove('resource-loading');if(view?.classList.contains('active'))renderEventLibrary();}).catch(error=>{view?.classList.remove('resource-loading');toast(error.message||'活动历史数据加载失败');});
  }
  if(name==='region'){
    const view=$('view-region');view?.classList.add('resource-loading');
    window.DashboardResources?.loadRegion().then(()=>{view?.classList.remove('resource-loading');window.regionDashboardTest?.render();}).catch(error=>{view?.classList.remove('resource-loading');toast(error.message||'区域看板加载失败');});
  }
  if(previous!==name)resetPageScroll();
  requestAnimationFrame(()=>{if(previous!==name)resetPageScroll();applyTableFreezes();});
  if(previous!==name){setTimeout(resetPageScroll,60);setTimeout(resetPageScroll,160);}
  document.dispatchEvent(new CustomEvent('dashboard:view-change',{detail:{view:name,previous}}));
  if(previous!==name&&state.data)renderAll();
  return true;
}
function tableExportTitle(table){
  const shell = table.closest('.sub-card') || table.closest('.card');
  const hd = shell?.querySelector('.hd');
  if(!hd) return table.id || '表格';
  return [...hd.childNodes].map(node=>{
    if(node.nodeType === Node.TEXT_NODE) return node.textContent;
    if(node.nodeType !== Node.ELEMENT_NODE) return '';
    if(node.matches('.grow,.pill,.hint,.scroll-actions,.hd-freeze,.seg,button,label,select')) return '';
    return node.textContent || '';
  }).join(' ').replace(/\s+/g,' ').trim() || table.id || '表格';
}
function tableCellExportText(cell){
  if(!cell) return '';
  const summaryValue = cell.querySelector?.('[data-summary-export]');
  if(summaryValue) return summaryValue.dataset.summaryExport || '';
  const clone = cell.cloneNode(true);
  clone.querySelectorAll('button,input,select,textarea,script,style,.col-menu,.col-menu-pop,.bar,.summary-col,[data-export-ignore]').forEach(el=>el.remove());
  return String(clone.textContent || '').replace(/[👁]/g,'').replace(/\s+/g,' ').trim();
}
function tableCellVisibleForExport(cell){
  if(!cell) return false;
  if(cell.classList.contains('col-menu-th') || cell.classList.contains('col-menu-td') || cell.classList.contains('bulk-th') || cell.classList.contains('bulk-td')) return false;
  const style = getComputedStyle(cell);
  return style.display !== 'none' && style.visibility !== 'hidden';
}
function tableExportColumns(table){
  const headRow = table.querySelector('thead tr') || table.querySelector('tr');
  if(!headRow) return [];
  return [...headRow.children].map((cell, idx)=>({idx, label:cleanHeaderLabel(cell), cell}))
    .filter(col=>{
      if(!tableCellVisibleForExport(col.cell)) return false;
      const label = String(col.label || '').trim();
      return label && label !== '操作' && label !== '未命名列';
    });
}
function csvCell(v){
  const text = String(v ?? '').replace(/\r?\n/g, ' ').trim();
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g,'""')}"` : text;
}
function buildTableCsv(tableId,opts={}){
  const table = $(tableId);
  if(!table) throw new Error('表格不存在');
  const cols = tableExportColumns(table);
  if(!cols.length) throw new Error('没有可导出的可见列');
  const bodyRows = [...table.querySelectorAll('tbody tr')].filter(row=>opts.selectedKind ? bulkSelection[opts.selectedKind]?.has(row.querySelector('[data-bulk-row]')?.value) : (tableId==='lead-list'&&row.dataset.leadPageHidden!==undefined)||(['cust-list','act-list','rev-list'].includes(tableId)&&row.dataset.listPageHidden!==undefined)||getComputedStyle(row).display !== 'none');
  const footRows = opts.selectedKind ? [] : [...table.querySelectorAll('tfoot tr')].filter(row=>getComputedStyle(row).display !== 'none');
  const header = cols.map(col=>col.label);
  const rows = [...bodyRows, ...footRows].map(row=>cols.map(col=>tableCellExportText(row.children[col.idx]) || '-'));
  const title = tableExportTitle(table);
  const lines = [header, ...rows].map(row=>row.map(csvCell).join(','));
  return {csv:'\uFEFF' + lines.join('\n') + '\n', title, rowCount:rows.length};
}
function exportTableCsv(tableId){
  try{
    const {csv, title} = buildTableCsv(tableId);
    const stamp = new Date().toISOString().slice(0,16).replace(/[-:T]/g,'');
    const safe = String(title || tableId).replace(/[\\/:*?"<>|\s]+/g,'-').replace(/^-+|-+$/g,'').slice(0,48) || tableId;
    download(`${safe}-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
    toast('已导出当前表格 CSV');
  }catch(err){
    console.warn('export csv failed', err);
    toast(err.message || '导出失败');
  }
}
function download(name, text, type='application/json'){
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([text],{type})); a.download=name; document.body.appendChild(a); a.click(); setTimeout(()=>{URL.revokeObjectURL(a.href); a.remove();},500);
}
function downloadBinary(name, bytes, type='application/octet-stream'){
  const a=document.createElement('a');
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], {type});
  a.href=URL.createObjectURL(blob);
  a.download=name;
  document.body.appendChild(a);
  a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href); a.remove();},500);
}
function xlsxXmlEsc(v){
  return String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function xlsxColName(n){
  let s = '';
  while(n > 0){
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
function xlsxRangeFormula(sheetName, col, start, end){
  const safeSheet = String(sheetName || '').replace(/'/g, "''");
  return `'${safeSheet}'!$${col}$${start}:$${col}$${Math.max(start, end)}`;
}
function xlsxSheetXml(rows, validations=[]){
  const rowXml = rows.map((row, rIdx) => {
    const cells = row.map((cell, cIdx) => {
      const ref = `${xlsxColName(cIdx + 1)}${rIdx + 1}`;
      return `<c r="${ref}" t="inlineStr"><is><t>${xlsxXmlEsc(cell)}</t></is></c>`;
    }).join('');
    return `<row r="${rIdx + 1}">${cells}</row>`;
  }).join('');
  const validationXml = validations.length ? `<dataValidations count="${validations.length}">${validations.map(v => `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${xlsxXmlEsc(v.sqref)}"><formula1>${xlsxXmlEsc(v.formula)}</formula1></dataValidation>`).join('')}</dataValidations>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData>${validationXml}</worksheet>`;
}
function buildSimpleXLSX(sheets){
  const workbookSheets = sheets.map((s, i) => `<sheet name="${xlsxXmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('');
  const rels = sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('');
  const overrides = sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
  const files = [
    {name:'[Content_Types].xml', text:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${overrides}</Types>`},
    {name:'_rels/.rels', text:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`},
    {name:'xl/workbook.xml', text:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${workbookSheets}</sheets></workbook>`},
    {name:'xl/_rels/workbook.xml.rels', text:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`},
    ...sheets.map((s, i) => ({name:`xl/worksheets/sheet${i + 1}.xml`, text:xlsxSheetXml(s.rows || [], s.validations || [])}))
  ];
  return zipStored(files);
}
function zipStored(files){
  const enc = new TextEncoder();
  const chunks = [];
  const central = [];
  let offset = 0;
  const putU16 = (arr, v) => { arr.push(v & 255, (v >>> 8) & 255); };
  const putU32 = (arr, v) => { arr.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255); };
  files.forEach(file => {
    const nameBytes = enc.encode(file.name);
    const data = enc.encode(file.text || '');
    const crc = crc32Bytes(data);
    const local = [];
    putU32(local, 0x04034b50); putU16(local, 20); putU16(local, 0x0800); putU16(local, 0); putU16(local, 0); putU16(local, 0);
    putU32(local, crc); putU32(local, data.length); putU32(local, data.length); putU16(local, nameBytes.length); putU16(local, 0);
    chunks.push(new Uint8Array(local), nameBytes, data);
    const head = [];
    putU32(head, 0x02014b50); putU16(head, 20); putU16(head, 20); putU16(head, 0x0800); putU16(head, 0); putU16(head, 0); putU16(head, 0);
    putU32(head, crc); putU32(head, data.length); putU32(head, data.length); putU16(head, nameBytes.length); putU16(head, 0); putU16(head, 0); putU16(head, 0); putU16(head, 0); putU32(head, 0); putU32(head, offset);
    central.push(new Uint8Array(head), nameBytes);
    offset += local.length + nameBytes.length + data.length;
  });
  const centralSize = central.reduce((sum, a) => sum + a.length, 0);
  const end = [];
  putU32(end, 0x06054b50); putU16(end, 0); putU16(end, 0); putU16(end, files.length); putU16(end, files.length); putU32(end, centralSize); putU32(end, offset); putU16(end, 0);
  return concatUint8([...chunks, ...central, new Uint8Array(end)]);
}
function concatUint8(parts){
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  parts.forEach(p => { out.set(p, off); off += p.length; });
  return out;
}
function crc32Bytes(bytes){
  if(!crc32Bytes.table){
    crc32Bytes.table = Array.from({length:256}, (_, n) => {
      let c = n;
      for(let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
  }
  let c = 0xffffffff;
  for(let i = 0; i < bytes.length; i++) c = crc32Bytes.table[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const DATA_MODULE_GROUPS={core:'经营数据',collaboration:'业务协同',management:'经营管理',system:'系统配置'};
const META_MODULE_KEYS={
  action_center:['exposure_actions','action_snoozes','health_actions'],
  performance_management:['performance_targets','performance_reviews','exposure_targets'],
  ai_insights:['dashboard_ai_analyses','exposure_ai_analyses']
};
const META_NONPORTABLE_KEYS=new Set(['updated_at','change_log','import_batches','external_imports']);
const META_VIRTUAL_KEYS=new Set(Object.values(META_MODULE_KEYS).flat());
function moduleValueCount(value){
  if(Array.isArray(value))return value.length;
  if(value&&typeof value==='object')return Object.values(value).reduce((sum,item)=>sum+(Array.isArray(item)?item.length:item&&typeof item==='object'?Object.keys(item).length:item==null||item===''?0:1),0);
  return value==null||value===''?0:1;
}
function metaModuleValue(data,id){
  if(data?.[id]&&typeof data[id]==='object')return clone(data[id]);
  const meta=data?.meta&&typeof data.meta==='object'?data.meta:{};
  if(id==='system_settings')return Object.fromEntries(Object.entries(meta).filter(([key])=>!META_VIRTUAL_KEYS.has(key)&&!META_NONPORTABLE_KEYS.has(key)).map(([key,value])=>[key,clone(value)]));
  const keys=META_MODULE_KEYS[id]||[];
  return Object.fromEntries(keys.filter(key=>Object.prototype.hasOwnProperty.call(meta,key)).map(key=>[key,clone(meta[key])]));
}
function designModuleRows(data){
  if(Array.isArray(data?.design_requests))return data.design_requests;
  if(data===state.data&&window.DashboardDesignRequests?.rows)return window.DashboardDesignRequests.rows()||[];
  return [];
}
function dataModules(data=state.data){
  const actionCenter=metaModuleValue(data,'action_center'),performance=metaModuleValue(data,'performance_management'),ai=metaModuleValue(data,'ai_insights'),settings=metaModuleValue(data,'system_settings');
  return [
    {id:'channels',group:'core',label:'渠道结构',count:(data.channels?.tier1?.length||0)+(data.channels?.tier2?.length||0)+(data.channels?.tier4?.length||0)},
    {id:'activities',group:'core',label:'市场渠道/活动',count:data.activities?.length||0},
    {id:'ad_campaigns',group:'core',label:'投放项目',count:data.ad_campaigns?.length||0},
    {id:'ad_delivery_daily',group:'core',label:'广告投放日报',count:data.ad_delivery_daily?.length||0},
    {id:'leads',group:'core',label:'线索数据',count:data.leads?.length||0},
    {id:'customers',group:'core',label:'客户数据',count:data.customers?.length||0},
    {id:'revenues',group:'core',label:'营业额数据',count:data.revenues?.length||0},
    {id:'exposures',group:'core',label:'曝光数据',count:data.exposures?.length||0},
    {id:'exposure_channels',group:'core',label:'媒体数据渠道',count:data.exposure_channels?.length||0},
    {id:'event_library',group:'collaboration',label:'活动库档案',count:data.event_library?.length||0,description:'包含日历、待办和日程'},
    {id:'promotion',group:'collaboration',label:'渠道宣发',count:data.promotion_projects?.length||0,description:'包含项目、内容、多渠道执行和复盘跟踪'},
    {id:'projects',group:'collaboration',label:'展会项目管理',count:(data.projects?.length||0)+(data.project_tasks?.length||0),description:'包含项目、甘特任务和项目任务；活动任务仍与活动库关联'},
    {id:'design_requests',group:'collaboration',label:'设计需求池',count:designModuleRows(data).length,description:'附件仅导出名称与云端引用，不包含文件本体'},
    {id:'action_center',group:'collaboration',label:'行动中心状态',count:moduleValueCount(actionCenter),unit:'项',description:'包含曝光行动、暂缓状态和数据健康处理状态'},
    {id:'performance_management',group:'management',label:'经营目标与月度复盘',count:moduleValueCount(performance),unit:'项'},
    {id:'ai_insights',group:'management',label:'AI经营分析结果',count:moduleValueCount(ai),unit:'项',description:'仅包含已保存的结构化分析结果'},
    {id:'system_settings',group:'system',label:'系统配置与字段映射',count:moduleValueCount(settings),unit:'项',description:'不包含成员权限、操作日志和备份记录'}
  ];
}
function moduleExportPayload(source, selected){
  if(selected.length===1&&selected[0]==='event_library'){
    return {package_type:'marketing-event-library',version:'v1',exported_at:new Date().toISOString(),event_library:clone(source.event_library||[])};
  }
  const payload = {version:'v2-modular',schema_version:2,exported_at:new Date().toISOString(),modules:selected,attachment_policy:'metadata-only',data:{}};
  selected.forEach(id=>{
    if(id === 'channels') payload.data.channels = clone(source.channels || {tier1:[],tier2:[],tier4:[]});
    else if(id === 'promotion'){
      ['promotion_projects','promotion_contents','promotion_deliveries','promotion_followups'].forEach(key=>payload.data[key]=clone(source[key]||[]));payload.data.meta={...(payload.data.meta||{}),promotion_categories:clone(source.meta?.promotion_categories||[])};
    }
    else if(id === 'projects'){
      payload.data.projects = clone(source.projects || []);
      payload.data.project_tasks = clone(source.project_tasks || []);
    }
    else if(id==='action_center'||id==='performance_management'||id==='ai_insights'||id==='system_settings')payload.data[id]=metaModuleValue(source,id);
    else payload.data[id] = clone(source[id] ?? (id === 'meta' ? {} : []));
  });
  return payload;
}
function importPayloadData(imported){
  if(imported?.package_type==='marketing-event-library'&&Array.isArray(imported.event_library)) return {event_library:imported.event_library};
  if(imported?.data && typeof imported.data === 'object') return imported.data;
  return imported || {};
}
function moduleImportValue(incoming,id){
  if(id==='action_center'||id==='performance_management'||id==='ai_insights'||id==='system_settings')return metaModuleValue(incoming,id);
  return incoming?.[id];
}
function moduleAvailable(incoming,module){
  const value=moduleImportValue(incoming,module.id);
  if(module.id==='channels')return !!value&&typeof value==='object';
  if(module.id==='promotion')return Array.isArray(incoming?.promotion_projects);
  if(module.id==='projects')return Array.isArray(value) || Array.isArray(incoming?.project_tasks);
  if(['action_center','performance_management','ai_insights','system_settings'].includes(module.id))return !!value&&Object.keys(value).length>0;
  return Array.isArray(value);
}
function applyMetaModuleImport(incoming,id){
  const value=moduleImportValue(incoming,id);
  if(!value||typeof value!=='object')return false;
  state.data.meta=state.data.meta||{};
  Object.entries(value).forEach(([key,item])=>{state.data.meta[key]=clone(item);});
  return true;
}
async function exportSourceData(){
  const source=clone(state.data||{});
  if(window.DashboardDesignRequests?.exportRows)source.design_requests=await window.DashboardDesignRequests.exportRows({refresh:true});
  else source.design_requests=Array.isArray(state.data?.design_requests)?clone(state.data.design_requests):[];
  return source;
}
function eventLibraryImportKeys(event){
  const keys=[];
  if(event?.source_record_id) keys.push(`source:${String(event.source_record_id).toLowerCase()}`);
  const name=String(event?.name||'').toLowerCase().replace(/[\s·•\-_（）()]/g,'');
  if(name&&event?.start_date) keys.push(`event:${name}|${event.start_date}`);
  return keys;
}
function mergeEventLibrary(current=[], incoming=[]){
  const merged=clone(current||[]), index=new Map();
  merged.forEach((event,i)=>eventLibraryImportKeys(event).forEach(key=>index.set(key,i)));
  const stats={added:0,updated:0,unchanged:0};
  const empty=value=>value==null||value===''||(Array.isArray(value)&&!value.length);
  const fillBlank=(target,source)=>{
    let changed=false;
    Object.entries(source||{}).forEach(([field,value])=>{
      if(empty(value))return;
      const nested=value&&typeof value==='object'&&!Array.isArray(value);
      if(nested&&target[field]&&typeof target[field]==='object'&&!Array.isArray(target[field])){
        if(fillBlank(target[field],value))changed=true;
      }else if(empty(target[field])){target[field]=clone(value);changed=true;}
    });
    return changed;
  };
  incoming.forEach(sourceEvent=>{
    const event=clone(sourceEvent), keys=eventLibraryImportKeys(event), pos=keys.map(key=>index.get(key)).find(value=>value!=null);
    if(pos==null){ merged.push(event); keys.forEach(key=>index.set(key,merged.length-1)); stats.added++; return; }
    const target=merged[pos], mergeable=Object.fromEntries(Object.entries(event).filter(([field])=>!['id','updated_at'].includes(field)));
    let changed=fillBlank(target,mergeable);
    if(!target.source_record_id&&event.source_record_id){target.source_record_id=event.source_record_id;changed=true;}
    if(!target.source_system&&event.source_system){target.source_system=event.source_system;changed=true;}
    if(!target.source_updated_at&&event.source_updated_at){target.source_updated_at=event.source_updated_at;changed=true;}
    eventLibraryImportKeys(target).forEach(key=>index.set(key,pos));
    changed?stats.updated++:stats.unchanged++;
  });
  return {events:merged,stats};
}
async function exportJSON(){
  const eventContext=$('view-eventlib')?.classList.contains('active');
  let source;
  try{toast('正在核对云端设计需求和可导出模块…');source=await exportSourceData();}
  catch(error){toast(`准备导出失败：${error.message||error}`);return;}
  const modules=dataModules(source),defaults=eventContext?['event_library']:true;
  showModuleSelector(eventContext?'导出活动库数据包':'导出数据',eventContext?'默认仅导出活动库；如需完整看板，可继续勾选其他模块。':'按业务分组选择模块；“完整导出”已包含独立云端设计需求池。',modules,defaults,async selected=>{
    if(!selected.length){toast('未选择任何模块');return;}
    try{
      const payload=moduleExportPayload(source,selected),eventOnly=selected.length===1&&selected[0]==='event_library',stamp=eventToday();
      download(eventOnly?`marketing-event-library-${stamp}.json`:'marketing-dashboard-data.json',JSON.stringify(payload,null,2));
      toast(eventOnly?`已导出活动库 ${source.event_library?.length||0} 条`:`已导出 ${selected.length} 个模块`);
    }catch(error){toast(`导出失败：${error.message||error}`);}
  });
}
function fmtDateTime(iso){
  if(!iso) return '-';
  const d = new Date(iso);
  if(Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-CN', {hour12:false});
}
function openBackups(){
  $('backup-modal').classList.add('show');
  renderBackups();
}
function closeBackups(){
  $('backup-modal').classList.remove('show');
}
function renderBackups(){
  const list = readBackups();
  const box = $('backup-list');
  if(!box) return;
  if(!list.length){
    box.innerHTML = '<div class="backup-empty">还没有备份。下一次保存、导入、重置前会自动生成，也可以点击上方立即备份。</div>';
    return;
  }
  box.innerHTML = list.map(b=>{
    const stats = b.stats || backupStats(b.data);
    const title = b.label || '自动备份';
    const starCls = b.starred ? ' active' : '';
    const rowCls = b.starred ? ' starred' : '';
    return `<div class="backup-row${rowCls}">
      <button class="backup-star${starCls}" title="${b.starred?'取消星标':'设为星标'}" data-backup-star="${esc(b.id)}">${b.starred?'★':'☆'}</button>
      <div class="backup-main">
        <div class="backup-title">${esc(title)}${b.starred?' · 星标':''}</div>
        <div class="backup-meta">${esc(fmtDateTime(b.created_at))} · 三级渠道 ${stats.activities || 0} · 线索 ${stats.leads || 0} · 客户 ${stats.customers || 0} · 营业额 ${stats.revenues || 0}${stats.projects != null ? ` · 项目 ${stats.projects} · 项目任务 ${stats.project_tasks || 0}` : ''}</div>
      </div>
      <span class="pill">${b.starred?'永久保留':'自动保留'}</span>
      <div class="backup-actions">
        <button class="toolbtn small" data-backup-export="${esc(b.id)}">导出</button>
        <button class="toolbtn small" data-backup-restore="${esc(b.id)}">回滚</button>
        <button class="toolbtn danger small" data-backup-delete="${esc(b.id)}">删除</button>
      </div>
    </div>`;
  }).join('');
}
async function manualBackup(){
  let ok;try{ok = await createBackupFromData(state.data, '手动备份');}catch(error){toast('备份失败：'+error.message);return;}
  renderBackups();
  toast(ok ? '已备份当前数据' : '当前数据与已有备份一致,未重复备份');
}
async function toggleBackupStar(id){
  const list = readBackups();
  const item = list.find(x=>x.id === id);
  if(!item) return;
  item.starred = !item.starred;
  try{await writeBackups(list);}catch(error){toast('备份星标未保存：'+error.message);return;}
  renderBackups();
  toast(item.starred ? '已设为星标备份' : '已取消星标');
}
async function restoreBackup(id){
  const item = readBackups().find(x=>x.id === id);
  if(!item) return;
  const msg = `确认回滚到这个备份?\n\n备份时间: ${fmtDateTime(item.created_at)}\n备份说明: ${item.label || '自动备份'}\n\n当前数据会先自动备份,然后再回滚。`;
  if(!confirm(msg)) return;
  const before=clone(state.data);try{state.data = window.DashboardDataRuntime ? DashboardDataRuntime.migrate(item.data) : clone(item.data);}catch(error){toast('备份无法恢复：'+error.message);return;}
  normalizeData();
  if(!await persistStateChange(before,'回滚到历史备份',{failurePrefix:'备份回滚失败'}))return;
  renderAll();
  renderBackups();
  toast('已回滚到所选备份');
}
function exportBackup(id){
  const item = readBackups().find(x=>x.id === id);
  if(!item) return;
  const stamp = String(item.created_at || '').replace(/[:T]/g,'-').slice(0,16) || 'backup';
  download(`marketing-dashboard-backup-${stamp}.json`, JSON.stringify(item.data,null,2));
}
async function deleteBackup(id){
  const list = readBackups();
  const item = list.find(x=>x.id === id);
  if(!item) return;
  if(!confirm(`确认删除备份「${item.label || '自动备份'}」?\n\n时间: ${fmtDateTime(item.created_at)}`)) return;
  try{await writeBackups(list.filter(x=>x.id !== id));}catch(error){toast('备份删除失败：'+error.message);return;}
  renderBackups();
  toast('备份已删除');
}
function importJSON(file){
  const reader = new FileReader();
  reader.onload = async () => {
    try{
      const imported = JSON.parse(reader.result);
      const incoming = importPayloadData(imported);
      const inputVersion=incoming?.meta?.schema_version;
      if(inputVersion!=null && (!Number.isSafeInteger(inputVersion)||inputVersion<0||inputVersion>(window.DashboardDataRuntime?.version||1)))throw new Error('备份数据版本不兼容，未导入');
      const available=dataModules(incoming).filter(module=>moduleAvailable(incoming,module));
      if(!available.length){ alert('文件中没有可导入的数据模块'); return; }
      const eventOnly=available.length===1&&available[0].id==='event_library', mergeMode=eventOnly&&String(imported?.merge_mode||'').startsWith('upsert');
      showModuleSelector(eventOnly?'导入活动库数据包':'导入数据',eventOnly?(mergeMode?'将按来源记录和活动日期安全合并：新增活动、只补充现有空字段，不覆盖已填写内容；导入前会自动备份完整看板。':'只更新活动库档案，不影响渠道、线索、客户、营业额和曝光数据；导入前会自动备份完整看板。'):'文件包含以下业务模块；设计需求将按需求编号安全合并。',available,true,async selected=>{
        if(!selected.length){ toast('未选择任何模块'); return; }
        const before=clone(state.data);await createBackupFromData(state.data,'导入前自动备份');
        let eventMergeStats=null,designStats=null,stateChanged=false;
        try{
          for(const id of selected){
            const value=moduleImportValue(incoming,id);
            if(id==='design_requests'){
              if(!window.DashboardDesignRequests?.importRows)throw new Error('当前版本未加载设计需求导入能力');
              designStats=await window.DashboardDesignRequests.importRows(value,{persistLocal:false});stateChanged=stateChanged||designStats.stateChanged;
            }else if(id==='promotion'){
              window.DashboardPromotion.importBundle(incoming);stateChanged=true;
            }else if(id==='channels'&&value){state.data.channels=clone(value);stateChanged=true;}
            else if(id==='projects'){
              if(Array.isArray(value)){state.data.projects=clone(value);stateChanged=true;}
              if(Array.isArray(incoming?.project_tasks)){state.data.project_tasks=clone(incoming.project_tasks);stateChanged=true;}
            }
            else if(['action_center','performance_management','ai_insights','system_settings'].includes(id)){stateChanged=applyMetaModuleImport(incoming,id)||stateChanged;}
            else if(id==='event_library'&&mergeMode){const result=mergeEventLibrary(state.data.event_library,value);state.data.event_library=result.events;eventMergeStats=result.stats;stateChanged=true;}
            else if(Array.isArray(value)){state.data[id]=clone(value);stateChanged=true;}
          }
          if(stateChanged){normalizeData();await Promise.resolve(persist('导入数据'));}
          renderAll();window.DashboardDesignRequests?.render?.();window.DashboardActions?.render?.();
          const designNote=designStats?`；设计需求新增 ${designStats.added}、更新 ${designStats.updated}`:'';
          toast(eventOnly?(eventMergeStats?`活动库合并完成：新增 ${eventMergeStats.added}，补充 ${eventMergeStats.updated}，跳过 ${eventMergeStats.unchanged}`:`已导入活动库 ${moduleImportValue(incoming,'event_library')?.length||0} 条，其他数据未改变`):`已导入 ${selected.length} 个模块${designNote}`);
        }catch(error){state.data=before;normalizeData();renderAll();toast(`导入失败，请刷新核对数据：${error.message||error}`);}
      });
    }catch(e){
      alert('JSON 解析失败: '+e.message);
    }
  };
  reader.readAsText(file,'utf-8');
}
function snapshotHTML(){
  const safeJson = JSON.stringify(state.data).replace(/</g, '\\u003c');
  const inlineSeed=`<script id="seed-data" type="application/json">${safeJson}<\/script>`;
  let doc = document.documentElement.outerHTML;
  if(/<script id="seed-data" type="application\/json">[\s\S]*?<\/script>/.test(doc))doc=doc.replace(/<script id="seed-data" type="application\/json">[\s\S]*?<\/script>/,inlineSeed);
  else doc=doc.replace('<script src="./dashboard-seed.js"><\/script>',inlineSeed);
  doc = doc.replace("const STORE_KEY = 'marketing-dashboard-v1';", "window.DASHBOARD_SNAPSHOT = true;\nconst STORE_KEY = 'marketing-dashboard-v1';");
  download('marketing-dashboard-snapshot.html', '<!DOCTYPE html>\n'+doc, 'text/html');
}
async function resetSeed(){
  // 本地单文件工具, 不做密码门(明文密码等于没防护)。改为两步确认 + 重置前自动备份,
  // 误操作可在"备份回滚"里恢复。
  if(!confirm('确认重置为初始迁移数据? 浏览器本地录入会被覆盖。\n重置前会自动生成一份备份,可在"备份回滚"里恢复。')) return;
  const word = prompt('此操作不可直接撤销。请输入「重置」二字确认:');
  if(word === null) return;
  if(word.trim() !== '重置'){ toast('未输入「重置」,已取消'); return; }
  const before=clone(state.data);try{await createBackupFromData(state.data, '重置前自动备份', {starred:true});}catch(error){toast('重置前备份失败，已取消重置：'+error.message);return;}
  state.data=seedData(); normalizeData();
  if(!await persistStateChange(before,'重置为初始数据',{button:'btn-reset',busyText:'正在重置…',failurePrefix:'重置失败'}))return;
  renderAll(); toast('已重置');
}


// 通用模块选择器对话框
function showModuleSelector(title, message, modules, defaultAll, callback){
  const create=(tag,className,text='')=>{const node=document.createElement(tag);if(className)node.className=className;if(text)node.textContent=text;return node;};
  const overlay=create('div','modal-overlay module-selector-overlay');
  const dialog=create('div','module-selector-dialog');
  const headingId=`module-selector-${Date.now()}`;
  dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby',headingId);
  const header=create('h3','module-selector-title',title);header.id=headingId;
  const desc=create('p','module-selector-desc',message);
  const toolbar=create('div','module-selector-toolbar');
  const selectionLabel=create('span','module-selector-selection');
  const selectionActions=create('div','module-selector-quick-actions');
  const moduleList=create('div','module-selector-list');
  const makeSelectionButton=(label,checked)=>{const button=create('button','module-selector-quick',label);button.type='button';button.onclick=()=>{moduleList.querySelectorAll('input[type="checkbox"]:not(:disabled)').forEach(box=>box.checked=checked);updateSelection();};return button;};
  selectionActions.append(makeSelectionButton('全选',true),makeSelectionButton('清空',false));toolbar.append(selectionLabel,selectionActions);

  let lastGroup='';
  modules.forEach(module => {
    if(module.group!==lastGroup){lastGroup=module.group;moduleList.appendChild(create('div','module-selector-group',DATA_MODULE_GROUPS[module.group]||'其他数据'));}
    const disabled=Number(module.count||0)===0;
    const label=create('label',`module-selector-row${disabled?' is-empty':''}`);
    const checkbox=create('input','module-selector-check');
    checkbox.type = 'checkbox';
    checkbox.checked = !disabled&&(Array.isArray(defaultAll) ? defaultAll.includes(module.id) : !!defaultAll);
    checkbox.disabled=disabled;
    checkbox.dataset.moduleId = module.id;
    const text=create('span','module-selector-copy');
    const titleLine=create('span','module-selector-name-line');
    titleLine.append(create('b','module-selector-name',module.label),create('em','module-selector-count',disabled?'暂无数据':`${module.count} ${module.unit||'条'}`));text.appendChild(titleLine);
    if(module.description)text.appendChild(create('small','module-selector-note',module.description));
    label.append(checkbox,text);
    moduleList.appendChild(label);
  });

  const actions=create('div','module-selector-actions');
  const cancelBtn=create('button','module-selector-cancel','取消');cancelBtn.type='button';
  const confirmBtn=create('button','module-selector-confirm','确认');confirmBtn.type='button';
  const close=()=>{document.removeEventListener('keydown',onKeydown);overlay.remove();};
  const onKeydown=event=>{if(event.key==='Escape')close();};
  cancelBtn.onclick=close;
  const updateSelection=()=>{const boxes=[...moduleList.querySelectorAll('input[type="checkbox"]:not(:disabled)')],selected=boxes.filter(box=>box.checked).length;selectionLabel.textContent=`已选择 ${selected} / ${boxes.length} 个有数据模块`;confirmBtn.textContent=selected?`确认 · ${selected}项`:'请先选择';confirmBtn.disabled=!selected;};
  moduleList.addEventListener('change',updateSelection);
  confirmBtn.onclick = () => {
    const checkboxes = moduleList.querySelectorAll('input[type="checkbox"]');
    const selected = Array.from(checkboxes).filter(cb => cb.checked).map(cb => cb.dataset.moduleId);
    if(!selected.length)return;
    close();
    callback(selected);
  };

  actions.append(cancelBtn,confirmBtn);
  dialog.append(header,desc,toolbar,moduleList,actions);overlay.appendChild(dialog);document.body.appendChild(overlay);
  updateSelection();
  overlay.onclick=e=>{if(e.target===overlay)close();};
  document.addEventListener('keydown',onKeydown);
  (confirmBtn.disabled?cancelBtn:confirmBtn).focus();
}

const EDITABLE_TABLE_ROW_SELECTOR = '[data-act-row],[data-lead-row],[data-cust-row],[data-rev-row],[data-exp-row]';
function isTableRowClickBlocked(e){
  return !!e.target.closest('button,a,input,select,textarea,label,summary,details,[data-col-toggle],[data-bulk-all],[data-bulk-row],.col-menu,.col-menu-pop,.row-actions,.bulk-th,.bulk-td,.bulk-check');
}
function editTableRow(row){
  if(!row) return false;
  if(row.dataset.actRow){ if(window.DashboardDataLists)DashboardDataLists.open('activity',row.dataset.actRow,row);else editActivity(row.dataset.actRow); return true; }
  if(row.dataset.leadRow){ if(window.DashboardLeadList)DashboardLeadList.open(row.dataset.leadRow,row);else editLead(row.dataset.leadRow); return true; }
  if(row.dataset.custRow){ if(window.DashboardDataLists)DashboardDataLists.open('customer',row.dataset.custRow,row);else editCustomer(row.dataset.custRow); return true; }
  if(row.dataset.revRow){ if(window.DashboardDataLists)DashboardDataLists.open('revenue',row.dataset.revRow,row);else editRevenueCustomer(row.dataset.revRow); return true; }
  if(row.dataset.expRow){ editExposure(row.dataset.expRow); return true; }
  return false;
}

function renderProfileAvatar(){
  const img = $('profile-avatar-image');
  const fallback = $('profile-avatar')?.querySelector('.apple-avatar-fallback');
  const src = state.data?.meta?.profile_avatar || '';
  if(img){
    if(src){ img.src = src; img.hidden = false; }
    else { img.removeAttribute('src'); img.hidden = true; }
  }
  if(fallback) fallback.hidden = Boolean(src);
}
function cropAvatarFile(file){
  return new Promise((resolve,reject)=>{
    if(!file || !['image/jpeg','image/png','image/webp'].includes(file.type)) return reject(new Error('请选择 JPG、PNG 或 WebP 图片'));
    if(file.size > 10 * 1024 * 1024) return reject(new Error('头像图片不能超过 10MB'));
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = ()=>{
      try{
        const size = Math.min(image.naturalWidth, image.naturalHeight);
        if(!size) throw new Error('无法读取这张图片');
        const sx = Math.max(0, (image.naturalWidth - size) / 2);
        const sy = Math.max(0, (image.naturalHeight - size) / 2);
        const canvas = document.createElement('canvas');
        canvas.width = 320; canvas.height = 320;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(image, sx, sy, size, size, 0, 0, 320, 320);
        resolve(canvas.toDataURL('image/jpeg', .86));
      }catch(err){ reject(err); }
      finally{ URL.revokeObjectURL(url); }
    };
    image.onerror = ()=>{ URL.revokeObjectURL(url); reject(new Error('无法读取这张图片')); };
    image.src = url;
  });
}
function bindProfileAvatar(){
  const button = $('profile-avatar'), input = $('profile-avatar-input');
  if(!button || !input) return;
  button.onclick = ()=>input.click();
  input.addEventListener('change', async()=>{
    const file = input.files?.[0];
    input.value = '';
    if(!file) return;
    button.disabled = true;
    try{
      const avatar = await cropAvatarFile(file);
      const before = clone(state.data);
      state.data.meta = state.data.meta || {};
      state.data.meta.profile_avatar = avatar;
      if(!await persistStateChange(before, '更新个人头像', {failurePrefix:'头像保存失败'})) return;
      renderProfileAvatar();
      toast('头像已保存');
    }catch(err){ toast(err?.message || '头像上传失败'); }
    finally{ button.disabled = false; }
  });
}

const ENTRY_FORM_TAB_CONFIG = [
  {key:'activity', selector:'#view-entry-act > .card > .formgrid', tabs:[
    {id:'channel',label:'渠道归属',note:'层级与发生时间',icon:'waypoints',fields:['a-code','a-tier1','a-tier2','a-tier3','a-tier4','a-name','a-date','a-year']},
    {id:'metrics',label:'效果数据',note:'线索与转化',icon:'chart-no-axes-combined',fields:['a-target','a-lead-mode','a-leads','a-valid','a-opp','a-signed','a-partners']},
    {id:'review',label:'成本复盘',note:'投入与备注',icon:'notebook-tabs',fields:['a-cexh','a-ctrv','a-clab','a-note']}
  ]},
  {key:'lead', selector:'#view-entry-lead > .card > .formgrid', tabs:[
    {id:'source',label:'来源归属',note:'日期与渠道',icon:'route',fields:['l-date','l-tier1','l-tier2','l-act']},
    {id:'profile',label:'客户资料',note:'公司与画像',icon:'contact-round',fields:['l-company','l-location-country','l-location-province','l-location-city','l-location-district','l-location-address','l-customer','l-contact','l-phone','l-wechat','l-email','l-website','l-type','l-customer-profile']},
    {id:'followup',label:'需求跟进',note:'产品与状态',icon:'list-checks',fields:['l-country-picker','l-demand-picker','l-opportunity','l-level','l-status','l-owner','l-note']}
  ]},
  {key:'customer', selector:'#view-entry-cust > .card > .formgrid', tabs:[
    {id:'profile',label:'客户档案',note:'联系人与签约',icon:'building-2',fields:['c-name','c-short','c-contact','c-contact-info','c-location-country','c-location-address','c-location-status','c-date','c-year','c-owner']},
    {id:'products',label:'产品服务',note:'市场与产品',icon:'package-search',fields:['c-product-picker']},
    {id:'channel',label:'来源渠道',note:'归属与备注',icon:'git-branch',fields:['c-tier1','c-channel-issues','c-tags','c-note']}
  ]},
  {key:'exposure', selector:'#view-entry-exp > .card > .formgrid', tabs:[
    {id:'publish',label:'发布信息',note:'日期与平台',icon:'send',fields:['ex-date','ex-week','ex-region','ex-channel','ex-type']},
    {id:'performance',label:'数据表现',note:'曝光与互动',icon:'chart-spline',fields:['ex-posts','ex-reads','ex-images','ex-interactions','ex-follower','ex-visitors','ex-wow','ex-growth']},
    {id:'detail',label:'内容备注',note:'标题与归属',icon:'file-text',fields:['ex-detail-toggle','ex-detail']}
  ]}
];
const entryFormTabState = new Map();
function entryFormDirectItem(form, element){
  let item=element;
  while(item?.parentElement && item.parentElement!==form) item=item.parentElement;
  return item?.parentElement===form ? item : null;
}
function registerEntryFormTabs(key, nav, panels){
  entryFormTabState.set(key,{nav,panels});
  nav.addEventListener('click',e=>{const button=e.target.closest('[data-entry-form-tab]');if(button)activateEntryFormTab(key,button.dataset.entryFormTab,{focus:true});});
  nav.addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    const buttons=[...nav.querySelectorAll('[data-entry-form-tab]')], current=Math.max(0,buttons.indexOf(document.activeElement));
    let next=e.key==='Home'?0:e.key==='End'?buttons.length-1:(current+(e.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;
    e.preventDefault(); activateEntryFormTab(key,buttons[next].dataset.entryFormTab,{focus:true});
  });
}
function activateEntryFormTab(key, tabId, {focus=false}={}){
  const group=entryFormTabState.get(key);if(!group)return;
  const buttons=[...group.nav.querySelectorAll('[data-entry-form-tab]')];
  buttons.forEach(button=>{const active=button.dataset.entryFormTab===tabId;button.classList.toggle('active',active);button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;if(active&&focus)button.focus({preventScroll:true});});
  group.panels.forEach(panel=>{const active=panel.dataset.entryFormPanel===tabId;panel.classList.toggle('active',active);panel.hidden=!active;});
}
function resetEntryFormTab(key){const group=entryFormTabState.get(key), first=group?.nav.querySelector('[data-entry-form-tab]');if(first)activateEntryFormTab(key,first.dataset.entryFormTab);}
function revealFormField(id,{focus=false}={}){
  const field=$(id);if(!field)return;
  const panel=field.closest('[data-entry-form-panel]');
  if(panel)activateEntryFormTab(panel.dataset.entryFormKey,panel.dataset.entryFormPanel);
  if(focus)requestAnimationFrame(()=>{field.scrollIntoView({behavior:'smooth',block:'center'});field.focus({preventScroll:true});});
}
function createEntryFormNav(key,tabs,label){
  const nav=document.createElement('div');nav.className='entry-form-tabs';nav.setAttribute('role','tablist');nav.setAttribute('aria-label',label);
  tabs.forEach((tab,index)=>{const button=document.createElement('button');button.type='button';button.id=`entry-tab-${key}-${tab.id}`;button.dataset.entryFormTab=tab.id;button.setAttribute('role','tab');button.setAttribute('aria-controls',`entry-panel-${key}-${tab.id}`);button.innerHTML=`<span class="entry-form-tab-icon"><i data-lucide="${tab.icon}" aria-hidden="true"></i></span><span class="entry-form-tab-label">${tab.label}</span><small class="entry-form-tab-note">${tab.note}</small>`;if(index===0)button.classList.add('active');nav.appendChild(button);});
  return nav;
}
function initConfiguredEntryFormTabs(spec){
  const form=document.querySelector(spec.selector);if(!form||form.dataset.entryTabsReady)return;
  form.dataset.entryTabsReady='true';form.classList.add('entry-form-workspace');
  const originalChildren=[...form.children], assigned=new Set(), panels=[];
  const nav=createEntryFormNav(spec.key,spec.tabs,`${spec.tabs[0].label}填写分区`);form.before(nav);
  spec.tabs.forEach((tab,index)=>{
    const panel=document.createElement('section');panel.id=`entry-panel-${spec.key}-${tab.id}`;panel.className='entry-form-panel';panel.dataset.entryFormKey=spec.key;panel.dataset.entryFormPanel=tab.id;panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',`entry-tab-${spec.key}-${tab.id}`);
    tab.fields.forEach(id=>{const item=entryFormDirectItem(form,$(id));if(item&&!assigned.has(item)){assigned.add(item);panel.appendChild(item);}});
    if(index===spec.tabs.length-1)originalChildren.filter(item=>!assigned.has(item)).forEach(item=>{assigned.add(item);panel.appendChild(item);});
    form.appendChild(panel);panels.push(panel);
  });
  registerEntryFormTabs(spec.key,nav,panels);activateEntryFormTab(spec.key,spec.tabs[0].id);
}
function initEventEditorTabs(){
  const form=document.querySelector('#event-editor-modal .event-editor-form');if(!form||form.dataset.entryTabsReady)return;
  form.dataset.entryTabsReady='true';form.classList.add('entry-form-workspace');
  const children=[...form.children], groups=[];let current=null;
  children.forEach(item=>{if(item.classList.contains('event-editor-step')){current={step:item,items:[]};groups.push(current);}if(current)current.items.push(item);});
  if(!groups.length)return;
  const tabs=groups.map((group,index)=>({id:`step-${index+1}`,label:group.step.querySelector('h3')?.textContent?.trim()||`第${index+1}部分`,note:group.step.querySelector('p')?.textContent?.trim()||'分步填写',icon:['calendar-days','badge-check','target','paperclip','clipboard-list'][index]||'circle'}));
  const nav=createEntryFormNav('event-editor',tabs,'活动档案填写分区');form.before(nav);const panels=[];
  groups.forEach((group,index)=>{const tab=tabs[index], panel=document.createElement('section');panel.id=`entry-panel-event-editor-${tab.id}`;panel.className='entry-form-panel';panel.dataset.entryFormKey='event-editor';panel.dataset.entryFormPanel=tab.id;panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',`entry-tab-event-editor-${tab.id}`);group.items.forEach(item=>panel.appendChild(item));form.appendChild(panel);panels.push(panel);});
  const last=panels[panels.length-1], modalBody=form.parentElement;[...modalBody.children].filter(item=>item.classList?.contains('event-editor-section')).forEach(item=>last.appendChild(item));
  registerEntryFormTabs('event-editor',nav,panels);activateEntryFormTab('event-editor',tabs[0].id);
}
function initEntryFormTabs(){ENTRY_FORM_TAB_CONFIG.forEach(initConfiguredEntryFormTabs);initEventEditorTabs();}

function activateDashboardDetail(mode,{focus=false}={}){
  const selected=mode==='pivot'?'pivot':'value';
  document.querySelectorAll('[data-dashboard-detail]').forEach(button=>{
    const active=button.dataset.dashboardDetail===selected;
    button.classList.toggle('active',active);button.setAttribute('aria-selected',String(active));
    if(active&&focus)button.focus({preventScroll:true});
  });
  document.querySelectorAll('[data-dashboard-detail-panel]').forEach(panel=>{
    const active=panel.dataset.dashboardDetailPanel===selected;
    panel.classList.toggle('active',active);panel.hidden=!active;
  });
  requestAnimationFrame(()=>{
    applyTableFreezes();initHorizontalScrollers();
    if(selected==='value')finishTable('value-table',state.filters.valueFreeze);
    else if(state.filters.pivotView!=='trend')finishTable('pivot-table',state.filters.pivotFreeze);
  });
}
function initDashboardSimplification(){
  const filterToggle=$('dashboard-filter-more-toggle'),filterPanel=$('dashboard-filter-more-panel');
  const setFilterPanel=open=>{if(!filterToggle||!filterPanel)return;filterToggle.setAttribute('aria-expanded',String(!!open));filterPanel.hidden=!open;};
  filterToggle?.addEventListener('click',()=>setFilterPanel(filterToggle.getAttribute('aria-expanded')!=='true'));
  $('f-range-mode')?.addEventListener('change',event=>{if(event.target.value==='custom')setFilterPanel(true);});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&filterToggle?.getAttribute('aria-expanded')==='true'){setFilterPanel(false);filterToggle.focus();}});
  const tabs=document.querySelector('.dashboard-detail-tabs');
  tabs?.addEventListener('click',event=>{const button=event.target.closest('[data-dashboard-detail]');if(button)activateDashboardDetail(button.dataset.dashboardDetail,{focus:true});});
  tabs?.addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    const buttons=[...tabs.querySelectorAll('[data-dashboard-detail]')],current=Math.max(0,buttons.indexOf(document.activeElement));
    const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(current+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;
    event.preventDefault();activateDashboardDetail(buttons[next].dataset.dashboardDetail,{focus:true});
  });
  document.querySelector('.operations-status-strip')?.addEventListener('click',event=>{
    const trigger=event.target.closest('[data-operations-open]');
    if(trigger)document.getElementById(trigger.dataset.operationsOpen)?.click();
  });
  activateDashboardDetail('value');
}

function cloudCloseMembers(){const modal=$('cloud-members-modal');modal?.classList.remove('show');modal?.setAttribute('aria-hidden','true');}
function cloudMemberRowsHtml(rows){
  if(!rows.length)return '<div class="cloud-member-row"><div><b>尚无成员</b><small>请添加已注册账号</small></div></div>';
  return rows.map(row=>`<div class="cloud-member-row"><div><b>${esc(row.display_name||row.email||'未命名成员')}</b><small>${esc(row.email||'')}</small></div><span>${esc(CLOUD_ROLE_LABELS[row.role]||row.role)}</span><span>${row.active?'已启用':'已停用'}</span><button type="button" data-cloud-member-edit data-email="${esc(row.email||'')}" data-name="${esc(row.display_name||'')}" data-role="${esc(row.role||'viewer')}" data-active="${row.active?'1':'0'}">编辑</button></div>`).join('');
}
async function cloudOpenMembers(){
  if(!cloudCan('manage_members'))return toast('只有管理员可以维护成员权限');
  const modal=$('cloud-members-modal'),list=$('cloud-members-list');modal?.classList.add('show');modal?.setAttribute('aria-hidden','false');if(list)list.innerHTML='<div class="cloud-member-row"><div><b>正在读取成员…</b></div></div>';
  try{const rows=await cloudRequest('/rest/v1/dashboard_members?select=user_id,email,display_name,role,active,created_at&order=created_at.asc',{headers:{Accept:'application/json'}});if(list)list.innerHTML=cloudMemberRowsHtml(Array.isArray(rows)?rows:[]);}catch(error){if(list)list.innerHTML=`<div class="cloud-member-row"><div><b>成员读取失败</b><small>${esc(error.message||error)}</small></div></div>`;}
}
async function cloudSaveMember(event){
  event.preventDefault();if(!cloudCan('manage_members'))return;
  const button=$('cloud-member-save'),payload={target_email:$('cloud-member-email')?.value.trim(),target_role:$('cloud-member-role')?.value||'viewer',target_name:$('cloud-member-name')?.value.trim()||null,target_active:!!$('cloud-member-active')?.checked};
  if(!payload.target_email)return toast('请填写成员邮箱');if(button)button.disabled=true;
  try{await cloudRequest('/rest/v1/rpc/set_dashboard_member',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});toast('成员权限已保存');$('cloud-member-form')?.reset();if($('cloud-member-active'))$('cloud-member-active').checked=true;await cloudOpenMembers();}catch(error){toast(`成员权限保存失败：${error.message||error}`);}finally{if(button)button.disabled=false;}
}
function cloudLoginErrorMessage(error){
  const message=String(error?.message || '登录失败');
  if(/failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(message))return '无法连接云端服务。请检查网络，或请管理员确认云端项目是否已暂停后重试。';
  if(/invalid login credentials/i.test(message))return '邮箱或密码不正确，请核对后重试。';
  if(/email not confirmed/i.test(message))return '邮箱尚未验证，请先完成邮箱验证再登录。';
  if(/rate limit|too many requests/i.test(message))return '登录请求过于频繁，请稍后重试。';
  if(/Supabase 配置|config\.js/i.test(message))return '云端连接尚未配置，请联系管理员。';
  return `${message.replace(/[。\s]+$/,'')}。如持续出现，请联系管理员。`;
}
function cloudBindAuth(){
  if(cloudAuthBound) return;
  cloudAuthBound = true;
  $('cloud-login-form')?.addEventListener('submit', async e=>{
    e.preventDefault();
    const btn = $('cloud-login-btn');
    const email = $('cloud-email').value.trim();
    const password = $('cloud-password').value;
    if(btn) btn.disabled = true;
    if($('cloud-auth-error')) $('cloud-auth-error').textContent = '正在登录…';
    try{
      await cloudLogin(email, password);
      await boot();
    }catch(err){
      if($('cloud-auth-error')) $('cloud-auth-error').textContent = cloudLoginErrorMessage(err);
    }finally{
      if(btn) btn.disabled = false;
    }
  });
  $('btn-cloud-logout')?.addEventListener('click', ()=>{
    window.dispatchEvent(new CustomEvent('dashboard:cloud-logout'));
    localStorage.removeItem(CLOUD_TOKEN_KEY);
    cloudSession = null;
    cloudLastData = null;
    cloudLastLocalData = null;
    cloudLastUpdatedAt = null;
    cloudSaveConflict = false;
    cloudSavePending = 0;
    cloudAccess = {role:'viewer',display_name:'',permissions:['view'],source:'pending'};
    window.__dashboardCloudPending = false;
    cloudSetUser();
    cloudShowLogin('已退出登录');
  });
  $('btn-cloud-members')?.addEventListener('click', cloudOpenMembers);
  $('cloud-members-close')?.addEventListener('click', cloudCloseMembers);
  $('cloud-members-modal')?.addEventListener('click',event=>{if(event.target.id==='cloud-members-modal')cloudCloseMembers();const edit=event.target.closest('[data-cloud-member-edit]');if(!edit)return;$('cloud-member-email').value=edit.dataset.email||'';$('cloud-member-name').value=edit.dataset.name||'';$('cloud-member-role').value=edit.dataset.role||'viewer';$('cloud-member-active').checked=edit.dataset.active==='1';});
  $('cloud-member-form')?.addEventListener('submit',cloudSaveMember);
}
function bind(){
  if(bind._bound)return;
  bind._bound=true;
  bindProfileAvatar();
  initEntryFormTabs();
  initDashboardSimplification();
  window.DashboardHealth?.init();
  window.DashboardTargets?.init();
  window.DashboardReviews?.init();
  window.DashboardExecutiveReport?.init();
  window.DashboardAdMonitor?.init();
  window.DashboardActions?.init();
  window.DashboardFunnel?.init();
  window.DashboardDesignRequests?.init();
  $('tabbar').addEventListener('click', e=>{
    const b=e.target.closest('button[data-view]');if(b)showView(b.dataset.view);
  });
  $('event-add').onclick=()=>openEventEditor();
  $('event-star-filter').onclick=()=>{state.eventUi.starredOnly=!state.eventUi.starredOnly;state.eventUi.section='list';renderEventLibrary();};
  ['ef-q','ef-type','ef-status','ef-grade'].forEach(id=>$(id).addEventListener(id==='ef-q'?'input':'change',()=>{ const key={"ef-q":'q',"ef-type":'type',"ef-status":'status',"ef-grade":'grade'}[id]; state.eventUi[key]=$(id).value; state.eventUi.quick='all'; state.eventUi.flowStatuses=[]; renderEventLibrary(); }));
  $('event-list-limit').addEventListener('change',()=>{state.eventUi.listLimit=$('event-list-limit').value;renderEventLibrary();});
  bindEventLibraryYearControl();
  $('eventf-clear').onclick=()=>{ const keep={section:state.eventUi.section,calendarMonth:state.eventUi.calendarMonth,listLimit:state.eventUi.listLimit||'5',sortDir:state.eventUi.sortDir||'desc',taskQ:state.eventUi.taskQ,taskStatus:state.eventUi.taskStatus,taskOwner:state.eventUi.taskOwner,taskEvent:state.eventUi.taskEvent}; state.eventUi=Object.assign({q:'',rangeMode:'year',rangeStart:'',rangeEnd:'',type:'all',status:'all',grade:'all',quick:'all',starredOnly:false,detailTab:'overview',flowStatuses:[]},keep); ['ef-q','ef-type','ef-status','ef-grade'].forEach(id=>{ if($(id)) $(id).value=id==='ef-q'?'':'all'; }); renderEventLibrary(); };
  $('eventlib-kpis').addEventListener('click',e=>{ const b=e.target.closest('[data-event-quick]'); if(!b)return; state.eventUi.quick=state.eventUi.quick===b.dataset.eventQuick?'all':b.dataset.eventQuick; state.eventUi.flowStatuses=[]; state.eventUi.section='list'; renderEventLibrary(); });
  $('eventlib-sections').addEventListener('click',e=>{ const b=e.target.closest('[data-event-section]'); if(!b)return; setEventLibrarySection(b.dataset.eventSection); });
  $('view-eventlib').addEventListener('click',e=>{
    const star=e.target.closest('[data-event-star]'); if(star){toggleEventStar(star.dataset.eventStar);return;}
    const jump=e.target.closest('[data-event-section-jump]'); if(jump){setEventLibrarySection(jump.dataset.eventSectionJump);return;}
    const flow=e.target.closest('[data-event-flow]'); if(flow){state.eventUi.flowStatuses=flow.dataset.eventFlow.split('|');state.eventUi.quick='all';state.eventUi.status='all';state.eventUi.section='list';renderEventLibrary();return;}
    const open=e.target.closest('[data-event-task-open]'); if(open){openEventDetail(open.dataset.eventTaskOpen);requestAnimationFrame(()=>$('event-detail-body')?.querySelector('[data-event-tab="tasks"]')?.click());return;}
    const cal=e.target.closest('[data-event-calendar-open]'); if(cal){openEventDetail(cal.dataset.eventCalendarOpen);return;}
    const overview=e.target.closest('#event-overview-upcoming [data-event-open]'); if(overview){openEventDetail(overview.dataset.eventOpen);return;}
  });
  const shiftEventCalendar=delta=>{ const [y,m]=(state.eventUi.calendarMonth||eventToday().slice(0,7)).split('-').map(Number), d=new Date(Date.UTC(y,m-1+delta,1)); state.eventUi.calendarMonth=d.toISOString().slice(0,7); renderEventCalendar(state.data.event_library||[]); };
  $('event-calendar-prev').onclick=()=>shiftEventCalendar(-1); $('event-calendar-next').onclick=()=>shiftEventCalendar(1); $('event-calendar-today').onclick=()=>{state.eventUi.calendarMonth=eventToday().slice(0,7);renderEventCalendar(state.data.event_library||[]);}; $('event-calendar-add').onclick=()=>openEventEditor();
  $('event-task-q').addEventListener('input',()=>{state.eventUi.taskQ=$('event-task-q').value;renderEventTasks(eventTaskRows(),state.data.event_library||[]);});
  ['event-task-status','event-task-owner','event-task-event'].forEach(id=>$(id).addEventListener('change',()=>{state.eventUi[{"event-task-status":'taskStatus',"event-task-owner":'taskOwner',"event-task-event":'taskEvent'}[id]]=$(id).value;renderEventTasks(eventTaskRows(),state.data.event_library||[]);}));
  $('event-task-clear').onclick=()=>{Object.assign(state.eventUi,{taskQ:'',taskStatus:'open',taskOwner:'all',taskEvent:'all'});$('event-task-q').value='';$('event-task-status').value='open';renderEventTasks(eventTaskRows(),state.data.event_library||[]);};
  $('event-task-list').addEventListener('change',async e=>{ const box=e.target.closest('[data-event-task-toggle]'); if(!box)return; const ev=(state.data.event_library||[]).find(x=>x.id===box.dataset.eventId), task=(ev?.tasks||[]).find(x=>x.id===box.dataset.eventTaskToggle); if(!task)return; const completing=box.checked,before=clone(state.data);box.disabled=true;task.status=completing?'done':'todo';task.completed_at=completing?new Date().toISOString():null;if(!await persistStateChange(before,completing?'完成活动任务':'恢复活动任务',{failurePrefix:'活动任务状态保存失败'}))return;renderEventLibrary();toast(completing?'活动任务已完成':'活动任务已恢复'); });
  $('event-list').addEventListener('click',e=>{ const sort=e.target.closest('[data-event-sort="date"]'); if(sort){state.eventUi.sortDir=state.eventUi.sortDir==='asc'?'desc':'asc';renderEventLibrary();return;} const star=e.target.closest('[data-event-star]'); if(star){e.stopPropagation();toggleEventStar(star.dataset.eventStar);return;} const b=e.target.closest('[data-event-open]'), row=e.target.closest('[data-event-row]'); if(b||row) openEventDetail((b||row).dataset.eventOpen||(b||row).dataset.eventRow); });
  $('event-detail-close').onclick=()=>$('event-detail-modal').classList.remove('show');
  $('event-detail-star').onclick=()=>toggleEventStar(state.eventUi.openId);
  $('event-detail-delete').onclick=()=>deleteEventLibraryItem(state.eventUi.openId);
  $('event-detail-edit').onclick=()=>{ const id=state.eventUi.openId; $('event-detail-modal').classList.remove('show'); openEventEditor(id); };
  $('event-detail-modal').addEventListener('click',e=>{ if(e.target.id==='event-detail-modal') $('event-detail-modal').classList.remove('show'); const file=e.target.closest('[data-event-file-download]');if(file){downloadEventFileById(file.dataset.eventFileDownload);return;} const save=e.target.closest('[data-event-quick-save]'); if(save){saveEventQuickField(save);return;} const cancel=e.target.closest('[data-event-quick-cancel]'); if(cancel){cancelEventQuickEditor(cancel);return;} const quick=e.target.closest('[data-event-quick-path]'); if(quick){openEventQuickEditor(quick);return;} const editorTarget=e.target.closest('[data-event-editor-target]'); if(editorTarget){openEventEditorAt(editorTarget.dataset.eventEditorTarget);return;} const tab=e.target.closest('[data-event-tab]'); if(tab){ $('event-detail-body').querySelectorAll('[data-event-tab]').forEach(x=>x.classList.toggle('active',x===tab)); $('event-detail-body').querySelectorAll('[data-event-panel]').forEach(x=>x.classList.toggle('active',x.dataset.eventPanel===tab.dataset.eventTab)); } });
  $('event-detail-modal').addEventListener('keydown',e=>{ if(e.key==='Escape'&&e.target.closest('.event-quick-editor')){e.preventDefault();cancelEventQuickEditor(e.target);} if(e.key==='Enter'&&!e.shiftKey&&e.target.matches('[data-event-quick-input]:not(textarea)')){e.preventDefault();e.target.closest('.event-quick-editor')?.querySelector('[data-event-quick-save]')?.click();} });
  $('event-editor-close').onclick=closeEventEditor; $('event-cancel').onclick=closeEventEditor; $('event-save').onclick=saveEvent; $('ev-status').addEventListener('change',syncEventParticipationState); $('ev-participation').addEventListener('change',()=>{$('ev-participation-field')?.classList.remove('has-error');syncEventParticipationState();}); $('event-editor-modal').addEventListener('click',e=>{ if(e.target.id==='event-editor-modal') closeEventEditor(); });
  $('ev-file-choose').onclick=e=>{e.stopPropagation();$('ev-file-input').click();};
  $('ev-file-drop').addEventListener('click',e=>{if(!e.target.closest('button,a'))$('ev-file-input').click();});
  $('ev-file-drop').addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&!e.target.closest('button,a')){e.preventDefault();$('ev-file-input').click();}});
  $('ev-file-input').addEventListener('change',e=>addEventFiles(e.target.files));
  ['dragenter','dragover'].forEach(type=>$('ev-file-drop').addEventListener(type,e=>{e.preventDefault();e.stopPropagation();$('ev-file-drop').classList.add('is-dragover');}));
  ['dragleave','drop'].forEach(type=>$('ev-file-drop').addEventListener(type,e=>{e.preventDefault();e.stopPropagation();$('ev-file-drop').classList.remove('is-dragover');if(type==='drop')addEventFiles(e.dataTransfer?.files);}));
  $('ev-file-list').addEventListener('click',e=>{const downloadButton=e.target.closest('[data-event-file-download]');if(downloadButton){downloadEventFileById(downloadButton.dataset.eventFileDownload);return;}const button=e.target.closest('[data-ev-file-delete]');if(!button)return;state.eventFileDraft=(state.eventFileDraft||[]).filter(file=>file.id!==button.dataset.evFileDelete);renderEventFileDraft();toast('附件已从本次编辑中移除，保存活动后生效');});
  $('ev-add-task').onclick=()=>{ state.eventTaskDraft.push({id:safeId('EVT-TASK'),title:'',due_date:$('ev-deadline').value||$('ev-start').value||'',owner:$('ev-owner').value||'',priority:'medium',status:'todo',note:''}); renderEventDraftTables(); };
  $('ev-add-schedule').onclick=()=>{ state.eventScheduleDraft.push({date:$('ev-start').value||'',time:'',stage:'',topic:'',speaker:'',location:'',relevance:'中'}); renderEventDraftTables(); };
  $('ev-add-history').onclick=()=>{ state.eventHistoryDraft.push({edition:'',channel_code:'',area:null,exhibitors:null,visitors:null,our_cost:null,our_leads:null,our_signed:null,our_revenue:null,source:''}); renderEventDraftTables(); };
  $('ev-schedule-editor').addEventListener('input',e=>{ const i=Number(e.target.dataset.evSchedule); if(Number.isInteger(i)&&state.eventScheduleDraft[i]) state.eventScheduleDraft[i][e.target.dataset.key]=e.target.value; });
  $('ev-history-editor').addEventListener('input',e=>{ const i=Number(e.target.dataset.evHistory); if(Number.isInteger(i)&&state.eventHistoryDraft[i]) state.eventHistoryDraft[i][e.target.dataset.key]=e.target.type==='number'?n(e.target.value):e.target.value; });
  $('ev-history-editor').addEventListener('change',e=>{ const i=Number(e.target.dataset.evHistory); if(Number.isInteger(i)&&state.eventHistoryDraft[i]) state.eventHistoryDraft[i][e.target.dataset.key]=e.target.type==='number'?n(e.target.value):e.target.value; });
  $('ev-task-editor').addEventListener('input',e=>{ const i=Number(e.target.dataset.evTask); if(Number.isInteger(i)&&state.eventTaskDraft[i]) state.eventTaskDraft[i][e.target.dataset.key]=e.target.value; });
  $('ev-task-editor').addEventListener('change',e=>{ const i=Number(e.target.dataset.evTask); if(Number.isInteger(i)&&state.eventTaskDraft[i]) state.eventTaskDraft[i][e.target.dataset.key]=e.target.value; });
  $('ev-schedule-editor').addEventListener('click',e=>{ const b=e.target.closest('[data-ev-del-schedule]'); if(b){state.eventScheduleDraft.splice(Number(b.dataset.evDelSchedule),1);renderEventDraftTables();} });
  $('ev-history-editor').addEventListener('click',e=>{ const b=e.target.closest('[data-ev-del-history]'); if(b){state.eventHistoryDraft.splice(Number(b.dataset.evDelHistory),1);renderEventDraftTables();} });
  $('ev-task-editor').addEventListener('click',e=>{ const b=e.target.closest('[data-ev-del-task]'); if(b){state.eventTaskDraft.splice(Number(b.dataset.evDelTask),1);renderEventDraftTables();} });
  document.body.addEventListener('click', e=>{
    const colMenuBtn = e.target.closest('[data-col-menu]');
    if(colMenuBtn){
      e.preventDefault();
      e.stopPropagation();
      const menu = colMenuBtn.closest('.col-menu');
      const willOpen = !menu.classList.contains('open');
      closeColumnMenus();
      if(willOpen){
        const pop = menu.querySelector('.col-menu-pop');
        menu.classList.add('open');
        colMenuBtn.setAttribute('aria-expanded','true');
        pop.dataset.colOwner = colMenuBtn.dataset.colMenu;
        document.body.appendChild(pop);
        pop.classList.add('portal-open');
        positionColumnMenu(menu);
        requestAnimationFrame(()=>positionColumnMenu(menu));
      }
      return;
    }
    if(!e.target.closest('.col-menu,.col-menu-pop')) closeColumnMenus();
    const exportBtn = e.target.closest('[data-export-table]');
    if(exportBtn){
      e.preventDefault();
      exportTableCsv(exportBtn.dataset.exportTable);
      return;
    }
    const leadSummaryOpen=e.target.closest('[data-lead-summary-open],[data-lead-summary-drilldown]');
    if(leadSummaryOpen){
      e.preventDefault();
      openLeadSummaryDetail(leadSummaryOpen.dataset.leadSummaryOpen || leadSummaryOpen.dataset.leadSummaryDrilldown);
      return;
    }
    const kpiDrilldown = e.target.closest('[data-kpi-drilldown]');
    if(kpiDrilldown){
      e.preventDefault();
      window.DashboardFunnel?.openStage?.(kpiDrilldown.dataset.kpiDrilldown);
      return;
    }
    const cost = e.target.closest('[data-cost-view]');
    if(cost){ state.filters.costView = cost.dataset.costView; renderKpis(); return; }
    const rev = e.target.closest('[data-revenue-view]');
    if(rev){ state.filters.revenueView = rev.dataset.revenueView; renderAll(); return; }
    const partner = e.target.closest('[data-partner-view]');
    if(partner){ state.filters.partnerView = partner.dataset.partnerView; renderAll(); return; }
    const cpl = e.target.closest('[data-cpl-cost]');
    if(cpl){
      const key = cpl.dataset.cplCost;
      if(key === 'all'){
        state.filters.cplCosts = COST_COMPONENT_KEYS.slice();
      }else{
        const selected = new Set(state.filters.cplCosts || COST_COMPONENT_KEYS);
        selected.has(key) ? selected.delete(key) : selected.add(key);
        if(!selected.size){ toast('CPL 至少保留一个成本项'); return; }
        state.filters.cplCosts = [...selected];
      }
      renderAll();
      return;
    }
    const colToggle = e.target.closest('[data-col-toggle]');
    if(colToggle){
      const tableId = colToggle.dataset.colToggle;
      const idx = Number(colToggle.dataset.colIndex);
      const hidden = columnHiddenMap(tableId);
      const table = $(tableId);
      const headerCount = [...(table?.querySelectorAll('thead tr:first-child > th:not(.col-menu-th)') || [])].length;
      const order = columnOrder(tableId, headerCount);
      const visibleCount = order.filter(originalIndex=>hidden[originalIndex] !== true).length;
      if(hidden[idx] !== true && visibleCount <= 1){ toast('至少保留一列'); return; }
      hidden[idx] = hidden[idx] !== true;
      applyColumnVisibility(tableId);
      applyTableFreeze(tableId, Number($(tableId)?.dataset.freezeCount || 0));
      const menu = [...document.querySelectorAll('.col-menu')].find(item=>item.querySelector('.col-menu-btn')?.dataset.colMenu === tableId);
      if(menu) requestAnimationFrame(()=>positionColumnMenu(menu));
      saveColumnUi();
      return;
    }
    const showAllColumns = e.target.closest('[data-col-show-all]');
    if(showAllColumns){
      const tableId = showAllColumns.dataset.colShowAll;
      const hidden = columnHiddenMap(tableId);
      Object.keys(hidden).forEach(key=>delete hidden[key]);
      applyColumnVisibility(tableId);
      applyTableFreeze(tableId, Number($(tableId)?.dataset.freezeCount || 0));
      const menu = [...document.querySelectorAll('.col-menu')].find(item=>item.querySelector('.col-menu-btn')?.dataset.colMenu === tableId);
      if(menu) requestAnimationFrame(()=>positionColumnMenu(menu));
      saveColumnUi();
      toast('已显示全部列');
      return;
    }
    const actDateSort = e.target.closest('[data-act-date-sort]');
    if(actDateSort){
      state.listUi.activity.sort = 'date';
      state.listUi.activity.sortDir = actDateSort.dataset.actDateSort;
      renderListFilterControls(state.data, maps(), state.data.activities);
      renderActivityList();
      return;
    }
    const b = e.target.closest('[data-scroll-table]');
    if(b) return scrollTableX(b.dataset.scrollTable, b.dataset.scrollDir);
  });
  let activeColumnDrag = null;
  const clearColumnDragState = ()=>document.querySelectorAll('[data-col-drag].dragging,[data-col-drag].drag-over,[data-col-header][aria-grabbed="true"]').forEach(el=>{el.classList.remove('dragging','drag-over');el.setAttribute('aria-grabbed','false');});
  document.body.addEventListener('dragstart', e=>{
    const item = e.target.closest('[data-col-drag]');
    if(!item) return;
    activeColumnDrag = {tableId:item.dataset.colDrag,index:Number(item.dataset.colIndex)};
    item.classList.add('dragging');
    item.setAttribute('aria-grabbed','true');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', JSON.stringify(activeColumnDrag));
  });
  document.body.addEventListener('dragover', e=>{
    const item = e.target.closest('[data-col-drag]');
    if(!item || !activeColumnDrag || item.dataset.colDrag !== activeColumnDrag.tableId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    document.querySelectorAll('[data-col-drag].drag-over').forEach(el=>el.classList.remove('drag-over'));
    if(Number(item.dataset.colIndex)!==activeColumnDrag.index) item.classList.add('drag-over');
  });
  document.body.addEventListener('drop', e=>{
    const target = e.target.closest('[data-col-drag]');
    if(!target) return;
    e.preventDefault();
    try{
      const source = activeColumnDrag || JSON.parse(e.dataTransfer.getData('text/plain') || '{}');
      if(source.tableId === target.dataset.colDrag) finishColumnReorder(source.tableId, source.index, Number(target.dataset.colIndex));
    }catch(_){ /* ignore malformed browser drag payload */ }
    activeColumnDrag = null;
    clearColumnDragState();
  });
  document.body.addEventListener('dragend', ()=>{activeColumnDrag=null;clearColumnDragState();});
  window.addEventListener('resize', ()=>closeColumnMenus());
  window.addEventListener('scroll', e=>{
    if(e.target?.closest?.('.col-menu-pop')) return;
    if(columnMenuScrollFrame) cancelAnimationFrame(columnMenuScrollFrame);
    columnMenuScrollFrame = requestAnimationFrame(()=>{
      columnMenuScrollFrame = 0;
      document.querySelectorAll('.col-menu.open').forEach(menu=>positionColumnMenu(menu));
    });
  }, true);
  document.addEventListener('keydown', e=>{ if(e.key === 'Escape') closeColumnMenus(); });
  document.addEventListener('keydown', e=>{
    const row=e.target.closest?.('[data-lead-summary-drilldown]');
    if(!row || !['Enter',' '].includes(e.key)) return;
    e.preventDefault();
    openLeadSummaryDetail(row.dataset.leadSummaryDrilldown);
  });
  bindRangeControls('f', ()=>state.filters, {onChange:()=>{ state.filters.tier3='all'; renderAll(); }});
  $('seg-money').addEventListener('click', e=>{ const b=e.target.closest('button[data-money]'); if(!b) return; state.filters.moneyUnit=b.dataset.money; renderAll(); });
  $('f-tier1').addEventListener('change', e=>{ state.filters.tier1=e.target.value; state.filters.tier2='all'; state.filters.tier3='all'; renderAll(); });
  $('f-tier2').addEventListener('change', e=>{ state.filters.tier2=e.target.value; state.filters.tier3='all'; renderAll(); });
  $('f-tier3').addEventListener('change', e=>{ state.filters.tier3=e.target.value; renderAll(); });
  $('f-revenue-view').addEventListener('change', e=>{ state.filters.revenueView=e.target.value; renderAll(); });
  $('f-attribution').addEventListener('change', e=>{ state.filters.attributionMode=e.target.value; renderAll(); });
  $('f-attribution-window').addEventListener('change', e=>{ state.filters.attributionWindow=e.target.value; clearAggCache(); renderAll(); });
  $('vf-freeze').addEventListener('change', e=>{ state.filters.valueFreeze=Number(e.target.value); applyTableFreezes(); });
  $('pf-freeze').addEventListener('change', e=>{ state.filters.pivotFreeze=Number(e.target.value); applyTableFreezes(); });
  $('vv-rows').addEventListener('change', e=>{ state.valueUi.rows=e.target.value; finishTable('value-table', state.filters.valueFreeze); });
  $('pv-rows').addEventListener('change', e=>{ state.valueUi.pivotRows=e.target.value; finishTable('pivot-table', state.filters.pivotFreeze); });
  {
    const seg = $('pivot-view-mode');
    if(seg) seg.querySelectorAll('button').forEach(b=>b.addEventListener('click', ()=>{ state.filters.pivotView = b.dataset.pv === 'trend' ? 'trend' : 'table'; persist(); renderPivot(); }));
  }
  bindRangeControls('vv', ()=>state.valueUi, {allowFollow:true});
  bindRangeControls('af', ()=>state.listUi.activity, {allowFollow:true,onChange:()=>{state.listUi.activity.tier3='all';state.listUi.activity.tier4='all';renderAll();}});
  bindRangeControls('lf', ()=>state.listUi.lead, {allowFollow:true,onChange:()=>{renderLeadFilterControls();renderLeadList();}});
  bindRangeControls('ls', ()=>state.listUi.leadSummary, {allowFollow:true,onChange:renderLeadSummary});
  bindRangeControls('cf', ()=>state.listUi.customer, {allowFollow:true});
  bindRangeControls('rf', ()=>state.listUi.revenue, {allowFollow:true});
  [
    ['vv-tier1', e=>{state.valueUi.tier1=e.target.value; state.valueUi.tier2=e.target.value==='follow'?'follow':'all'; state.valueUi.tier3=e.target.value==='follow'?'follow':'all'; renderAll();}],
    ['vv-tier2', e=>{state.valueUi.tier2=e.target.value; state.valueUi.tier3=e.target.value==='follow'?'follow':'all'; renderAll();}],
    ['vv-tier3', e=>{state.valueUi.tier3=e.target.value; renderAll();}],
    ['vv-leads', e=>{state.valueUi.leads=e.target.value; renderValueTable();}],
  ].forEach(([id, handler])=>$(id).addEventListener('change', handler));
  $('vv-clear').onclick=()=>{ state.valueUi = defaultValueUi(); renderAll(); };
  $('btn-clearfilter').onclick=()=>{ state.filters={rangeMode:'year',rangeStart:'',rangeEnd:'',period:'all',tier1:'all',tier2:'all',tier3:'all',costView:state.filters.costView || 'total',revenueView:'all',partnerView:state.filters.partnerView || 'revenue',attributionMode:'primary',attributionWindow:'period',cplCosts:state.filters.cplCosts || COST_COMPONENT_KEYS.slice(),valueFreeze:state.filters.valueFreeze ?? 2,pivotFreeze:state.filters.pivotFreeze ?? 2,expRegion:state.filters.expRegion || 'all',expChannels:selectedExposureChannelIds(),expChannel:state.filters.expChannel || 'all',expRangeMode:'year',expRangeStart:'',expRangeEnd:'',expWeek:'all',expFreeze:state.filters.expFreeze || 1}; renderAll(); };
  // 媒体曝光筛选
  $('ef-region').addEventListener('change', e=>{ state.filters.expRegion=e.target.value; renderExposureEntryControls(); renderExposureDash(); });
  $('ef-channel-trigger').addEventListener('click', ()=>{
    const open = $('ef-channel-trigger').getAttribute('aria-expanded') !== 'true';
    setExposureChannelMenuOpen(open);
    if(open) requestAnimationFrame(()=>$('ef-channel-menu').querySelector('button[aria-selected="true"]')?.focus());
  });
  $('ef-channel-trigger').addEventListener('keydown', e=>{
    if(!['ArrowDown','ArrowUp'].includes(e.key)) return;
    e.preventDefault(); setExposureChannelMenuOpen(true);
    const buttons = [...$('ef-channel-menu').querySelectorAll('button')];
    (e.key === 'ArrowUp' ? buttons.at(-1) : buttons[0])?.focus();
  });
  $('ef-channel-menu').addEventListener('click', e=>{
    e.stopPropagation();
    const all = e.target.closest('[data-exposure-channel-all]');
    if(all){
      setExposureChannelIds([]); renderExposureEntryControls(); renderExposureDash(); setExposureChannelMenuOpen(false); $('ef-channel-trigger').focus(); return;
    }
    const option = e.target.closest('[data-exposure-channel]');
    if(!option) return;
    const id = option.dataset.exposureChannel;
    const selected = selectedExposureChannelIds();
    setExposureChannelIds(selected.includes(id) ? selected.filter(value=>value !== id) : [...selected,id]);
    renderExposureEntryControls(); renderExposureDash();
    requestAnimationFrame(()=>[...$('ef-channel-menu').querySelectorAll('[data-exposure-channel]')].find(button=>button.dataset.exposureChannel===id)?.focus());
  });
  $('ef-channel-menu').addEventListener('keydown', e=>{
    const buttons = [...$('ef-channel-menu').querySelectorAll('button')];
    const index = buttons.indexOf(document.activeElement);
    let next = -1;
    if(e.key === 'ArrowDown') next = (index + 1) % buttons.length;
    else if(e.key === 'ArrowUp') next = (index - 1 + buttons.length) % buttons.length;
    else if(e.key === 'Home') next = 0;
    else if(e.key === 'End') next = buttons.length - 1;
    else if(e.key === 'Escape'){ e.preventDefault(); setExposureChannelMenuOpen(false); $('ef-channel-trigger').focus(); return; }
    if(next >= 0){ e.preventDefault(); buttons[next]?.focus(); }
  });
  document.addEventListener('click', e=>{ if(!e.target.closest('#ef-channel-multi')) setExposureChannelMenuOpen(false); });
  bindRangeControls('ef', ()=>state.filters, {allowFollow:true,modeKey:'expRangeMode',startKey:'expRangeStart',endKey:'expRangeEnd',onChange:()=>{state.filters.expWeek='all';renderExposureEntryControls();renderExposureDash();}});
  $('ef-week').addEventListener('change', e=>{ state.filters.expWeek=e.target.value; renderExposureDash(); });
  $('evf-freeze').addEventListener('change', e=>{ state.filters.expFreeze=Number(e.target.value); renderExposureDash(); });
  $('expr-date-mode').addEventListener('change', e=>{
    const previous = exposureRegionDateRange();
    state.exposureRegionUi.dateMode = e.target.value;
    if(e.target.value === 'custom' && !state.exposureRegionUi.dateStart && !state.exposureRegionUi.dateEnd){
      const fallbackEnd = previous.end || exposureRegionDateAnchor();
      state.exposureRegionUi.dateStart = previous.start || moveDateKey(fallbackEnd,-29);
      state.exposureRegionUi.dateEnd = fallbackEnd;
    }
    persist(); renderExposureRegionTable();
  });
  $('expr-date-start').addEventListener('change', e=>{
    state.exposureRegionUi.dateStart = e.target.value;
    const range = normalizeDateRange(state.exposureRegionUi.dateStart,state.exposureRegionUi.dateEnd);
    state.exposureRegionUi.dateStart = range.start; state.exposureRegionUi.dateEnd = range.end;
    persist(); renderExposureRegionTable();
  });
  $('expr-date-end').addEventListener('change', e=>{
    state.exposureRegionUi.dateEnd = e.target.value;
    const range = normalizeDateRange(state.exposureRegionUi.dateStart,state.exposureRegionUi.dateEnd);
    state.exposureRegionUi.dateStart = range.start; state.exposureRegionUi.dateEnd = range.end;
    persist(); renderExposureRegionTable();
  });
  $('expr-date-reset').onclick=()=>{
    state.exposureRegionUi = {dateMode:'year',dateStart:'',dateEnd:''};
    persist(); renderExposureRegionTable(); toast('区域对比已恢复当前年份');
  };
  if($('ewf-freeze')) $('ewf-freeze').addEventListener('change', ()=>{ renderExposurePivot(); });
  if($('exp-pivot-mode')) $('exp-pivot-mode').querySelectorAll('button').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      state.listUi.exposure.pivotMode = btn.dataset.mode;
      $('exp-pivot-mode').querySelectorAll('button').forEach(b=>b.classList.toggle('active', b===btn));
      persist(); renderExposurePivot(); renderExposureTrend();
    });
  });
  $('ef-clear').onclick=()=>{ state.filters.expRegion='all'; setExposureChannelIds([]); state.filters.expRangeMode='follow'; state.filters.expRangeStart=''; state.filters.expRangeEnd=''; state.filters.expWeek='all'; setExposureChannelMenuOpen(false); renderExposureEntryControls(); renderExposureDash(); };
  $('exp-trend-toggle').onclick=()=>{ state.listUi.exposure.showLegend = !state.listUi.exposure.showLegend; persist(); renderExposureTrend(); };
  {
    const tb = $('exp-pivot-table');
    if(tb) tb.addEventListener('click', e=>{ const cell = e.target.closest('[data-exp-detail]'); if(cell) toast(cell.dataset.expDetail || ''); });
  }
  // 曝光录入面
  $('ex-region').addEventListener('change', ()=>{ renderExposureEntryControls(); updateExpWowField(); });
  $('ex-channel').addEventListener('change', ()=>{ const ch = expChMap()[$('ex-channel').value]; if(ch && ch.type) $('ex-type').value = ch.type; updateExpWowField(); });
  $('ex-date').addEventListener('change', ()=>{ updateExpWowField(); });
  $('ex-reads').addEventListener('input', ()=>{ updateExpWowField(); });
  $('ex-save').onclick=saveExposure;
  $('ex-clear-btn').onclick=clearExposureForm;
  $('ex-delete').onclick=()=>{ if(state.editingExposure) deleteExposure(state.editingExposure); };
  $('ex-detail-toggle').onclick=()=>{ const d = $('ex-detail'); d.classList.toggle('open'); $('ex-detail-toggle').textContent = d.classList.contains('open') ? '− 收起详情' : '+ 详情(标题 / 归属 / 备注)'; };
  $('exf-q').addEventListener('input', e=>{ state.listUi.exposure.q=e.target.value; renderExposureList(); });
  $('exf-region').addEventListener('change', e=>{ state.listUi.exposure.region=e.target.value; renderExposureList(); });
  $('exf-channel').addEventListener('change', e=>{ state.listUi.exposure.channel=e.target.value; renderExposureList(); });
  bindRangeControls('exf', ()=>state.listUi.exposure, {allowFollow:true,onChange:()=>{state.listUi.exposure.week='all';renderExposureEntryControls();renderExposureList();}});
  if($('exf-week')) $('exf-week').addEventListener('change', e=>{ state.listUi.exposure.week=e.target.value; renderExposureList(); });
  $('exf-sort').addEventListener('change', e=>{ state.listUi.exposure.sort=e.target.value; renderExposureList(); });
  $('exf-freeze').addEventListener('change', e=>{ state.listUi.exposure.freeze=Number(e.target.value); renderExposureList(); });
  $('exf-rows').addEventListener('change', e=>{ state.listUi.exposure.rows=e.target.value; finishTable('exp-list', state.listUi.exposure.freeze || 1); });
  $('exf-clear').onclick=()=>{ const pm = state.listUi.exposure.pivotMode || 'week', sl = state.listUi.exposure.showLegend===true; state.listUi.exposure = {q:'',region:'all',channel:'all',rangeMode:'year',rangeStart:'',rangeEnd:'',week:'all',sort:'date_desc',freeze:1,rows:6,showLegend:sl,pivotMode:pm}; renderExposureEntryControls(); renderExposureList(); };
  // 行内编辑/删除按钮(事件委托)
  $('exp-list').addEventListener('click', e=>{
    const eb = e.target.closest('[data-edit-exp]'); if(eb){ editExposure(eb.dataset.editExp); return; }
    const db = e.target.closest('[data-del-exp]'); if(db){ deleteExposure(db.dataset.delExp); return; }
  });
  // 批量导入
  $('exp-import').onclick=()=>openImporter('exp-file');
  $('exp-template').onclick=downloadExposureTemplate;
  $('exp-file').addEventListener('change', e=>{ const f=e.target.files&&e.target.files[0]; if(f) runImporter('exposure', f); e.target.value=''; });
  // 渠道管理面:树形选择、筛选、折叠
  $('chan-editor').addEventListener('click', e=>{
    const workspace = e.target.closest('[data-channel-workspace]');
    if(workspace){
      const ui = channelManagerUi();
      ui.section = workspace.dataset.channelWorkspace === 'media' ? 'media' : 'hierarchy';
      renderChannelEditor();
      return;
    }
    const stat = e.target.closest('[data-ch-stat]');
    if(stat){
      const ui = channelManagerUi();
      const type = stat.dataset.chStat;
      const inactiveOnly = type === 'inactive';
      const target = channelFirstOfType(type, inactiveOnly);
      if(!target){
        if(type === 'inactive' && channelIssueItems().length){
          ui.q = '';
          ui.status = 'inactive';
          ui.refOpenKey = null;
          ui.metricOpenKey = null;
          ui.t4ParentDraft = null;
          renderChannelEditor();
          toast('已显示历史标签/渠道异常');
          return;
        }
        toast(inactiveOnly ? '暂无停用渠道' : '暂无可编辑渠道');
        return;
      }
      ui.q = '';
      ui.status = inactiveOnly ? 'inactive' : 'all';
      ui.selectedType = target.type;
      ui.selectedId = target.id;
      ui.selectedIssueKey = null;
      ui.refOpenKey = null;
      ui.metricOpenKey = null;
      ui.t4ParentDraft = null;
      if(target.tier1) ui.collapsed[target.tier1] = false;
      renderChannelEditor();
      return;
    }
    const toggle = e.target.closest('[data-ch-toggle]');
    if(toggle){
      const ui = channelManagerUi();
      const id = toggle.dataset.chToggle;
      ui.collapsed[id] = !toggle.closest('.channel-tree-group')?.classList.contains('collapsed');
      renderChannelEditor();
      return;
    }
    const clear = e.target.closest('[data-ch-clear-filters]');
    if(clear){
      const ui = channelManagerUi();
      ui.q = '';
      ui.status = 'all';
      ui.selectedIssueKey = null;
      ui.refOpenKey = null;
      ui.metricOpenKey = null;
      ui.t4ParentDraft = null;
      renderChannelEditor();
      return;
    }
    const metricToggle = e.target.closest('[data-channel-metric-toggle]');
    if(metricToggle){
      const ui = channelManagerUi();
      const key = metricToggle.dataset.channelMetricToggle;
      ui.metricOpenKey = ui.metricOpenKey === key ? null : key;
      ui.refOpenKey = null;
      ui.selectedIssueKey = null;
      renderChannelEditor();
      return;
    }
    const refToggle = e.target.closest('[data-channel-ref-toggle]');
    if(refToggle){
      const ui = channelManagerUi();
      const key = refToggle.dataset.channelRefToggle;
      ui.refOpenKey = ui.refOpenKey === key ? null : key;
      ui.metricOpenKey = null;
      ui.selectedIssueKey = null;
      renderChannelEditor();
      return;
    }
    const jump = e.target.closest('[data-ch-jump-type][data-ch-jump-id]');
    if(jump && jump.dataset.chJumpId){
      const ui = channelManagerUi();
      ui.q = '';
      ui.status = 'all';
      ui.selectedType = jump.dataset.chJumpType;
      ui.selectedId = jump.dataset.chJumpId;
      ui.selectedIssueKey = null;
      ui.refOpenKey = null;
      ui.metricOpenKey = null;
      ui.t4ParentDraft = null;
      const m = maps();
      const t1Id = ui.selectedType === 'tier1'
        ? ui.selectedId
        : (ui.selectedType === 'tier2'
          ? m.t2[ui.selectedId]?.tier1_id
          : (ui.selectedType === 'tier3'
            ? m.t2[m.act[ui.selectedId]?.tier2_id]?.tier1_id
            : m.t2[m.act[m.t4[ui.selectedId]?.tier3_code]?.tier2_id]?.tier1_id));
      if(t1Id) ui.collapsed[t1Id] = false;
      renderChannelEditor();
      return;
    }
    const issueRestore = e.target.closest('[data-issue-restore]');
    if(issueRestore){ restoreDeletedChannel(issueRestore.dataset.issueRestore); return; }
    const issuePurge = e.target.closest('[data-issue-purge]');
    if(issuePurge){ purgeDeletedChannel(issuePurge.dataset.issuePurge); return; }
    const issueMap = e.target.closest('[data-issue-map]');
    if(issueMap){ const sel=$('issue-map-target'); applyChannelIssueMapping(issueMap.dataset.issueMap, sel?sel.value:''); return; }
    const issueClear = e.target.closest('[data-issue-clear]');
    if(issueClear){ clearChannelIssueLabel(issueClear.dataset.issueClear); return; }
    const issue = e.target.closest('[data-ch-issue-key]');
    if(issue){
      const ui = channelManagerUi();
      ui.selectedIssueKey = issue.dataset.chIssueKey;
      if(['tier1','tier2','tier3','tier4'].includes(issue.dataset.chIssueType)){
        ui.selectedType = issue.dataset.chIssueType;
        ui.selectedId = issue.dataset.chIssueId;
      }
      ui.refOpenKey = null;
      ui.metricOpenKey = null;
      ui.t4ParentDraft = null;
      renderChannelEditor();
      return;
    }
    const selected = e.target.closest('[data-ch-select]');
    if(selected && !e.target.closest('[data-add-t2],[data-add-t3],[data-add-t4],[data-toggle-t1-active],[data-toggle-t2-active],[data-toggle-t3-active],[data-toggle-t4-active],[data-del-t1],[data-del-t2],[data-del-t3],[data-del-t4],input,select,textarea,details,.channel-parent-edit')){
      const ui = channelManagerUi();
      ui.selectedType = selected.dataset.chSelect;
      ui.selectedId = selected.dataset.chId;
      ui.selectedIssueKey = null;
      ui.refOpenKey = null;
      ui.metricOpenKey = null;
      ui.t4ParentDraft = null;
      renderChannelEditor();
      return;
    }
    const head = e.target.closest('.channel-toggle');
    if(head && !e.target.closest('input,select,textarea,button,details,.channel-parent-edit')){
      const group = head.closest('.channel-group');
      if(group){ group.classList.toggle('collapsed'); return; }
    }
  });
  $('chan-editor').addEventListener('input', e=>{
    if(e.target.id === 'ch-search'){
      const caret = e.target.selectionStart || 0;
      const ui = channelManagerUi();
      ui.q = e.target.value;
      renderChannelEditor();
      requestAnimationFrame(()=>{
        const input = $('ch-search');
        if(input){ input.focus(); input.setSelectionRange(caret, caret); }
      });
    }
  });
  // 渠道管理面:媒体渠道的启停/改名/新增/删除/字段编辑, 全部在 bindExposureChannelManager() 内统一处理
  $('btn-export').onclick=exportJSON; $('btn-import').onclick=()=>$('file-input').click(); $('file-input').onchange=e=>{ if(e.target.files[0]) importJSON(e.target.files[0]); e.target.value=''; };
  $('btn-snapshot').onclick=snapshotHTML; if($('btn-reset')) $('btn-reset').onclick=resetSeed;
  $('btn-backups').onclick=openBackups; $('backup-close').onclick=closeBackups; $('backup-now').onclick=manualBackup; $('backup-refresh').onclick=renderBackups;
  $('backup-modal').addEventListener('click', e=>{ if(e.target.id === 'backup-modal') closeBackups(); });
  $('activity-customers-close').onclick=closeActivitySignedCustomers;
  $('activity-customers-modal').addEventListener('click', e=>{ if(e.target.id === 'activity-customers-modal') closeActivitySignedCustomers(); });
  $('a-leads-hint').addEventListener('click', e=>showActivityLeads(e.currentTarget.dataset.leadsActivity || state.editingActivity));
  $('a-leads-hint').addEventListener('keydown', e=>{ if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); showActivityLeads(e.currentTarget.dataset.leadsActivity || state.editingActivity); } });
  $('a-signed-hint').addEventListener('click', e=>showActivitySignedCustomers(e.currentTarget.dataset.signedActivity || state.editingActivity));
  $('a-signed-hint').addEventListener('keydown', e=>{ if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); showActivitySignedCustomers(e.currentTarget.dataset.signedActivity || state.editingActivity); } });
  $('a-lead-mode').addEventListener('change', e=>{
    const current = state.editingActivity ? state.data.activities.find(a=>a.code===state.editingActivity) : null;
    renderActivityLeadsHint(current ? {...current, lead_count_mode:e.target.value} : null, activityListPeriodOpts(state.listUi.activity));
  });
  $('a-save').onclick=saveActivity; $('a-clear').onclick=clearActivityForm;
  $('l-save').onclick=saveLead; $('l-clear').onclick=clearLeadForm;
  $('l-opportunity').addEventListener('change', e=>{
    if(e.target.value === 'yes') $('l-status').value = 'opportunity';
    else if($('l-status').value === 'opportunity') $('l-status').value = 'valid';
  });
  $('l-status').addEventListener('change', e=>{
    if(e.target.value === 'opportunity') $('l-opportunity').value = 'yes';
    else if(e.target.value !== 'converted') $('l-opportunity').value = 'no';
  });
  $('l-customer-search').addEventListener('focus', ()=>renderLeadCustomerMenu(true));
  $('l-customer-search').addEventListener('input', e=>{
    const selected = maps().cust[$('l-customer')?.value || ''];
    if(!selected || e.target.value !== customerDisplay(selected)){
      $('l-customer').value = '';
      renderLeadCustomerHint();
    }
    renderLeadCustomerMenu(true);
  });
  $('l-customer-search').addEventListener('keydown', e=>{
    const menu = $('l-customer-menu');
    if(e.key === 'ArrowDown' || e.key === 'ArrowUp'){
      e.preventDefault();
      moveCustomerMenuActive(menu, e.key === 'ArrowDown' ? 1 : -1);
    }else if(e.key === 'Enter'){
      const active = menu.querySelector('.cust-option.active[data-lead-cust]');
      if(!active) return;
      e.preventDefault();
      setLeadCustomer(active.dataset.leadCust || '');
    }else if(e.key === 'Escape'){
      renderLeadCustomerMenu(false);
    }
  });
  $('l-type-add').onclick=async event=>{
    const value = prompt('新增客户类型名称');
    if(!value) return;
    if(await addLeadType(value,event.currentTarget)) toast('客户类型已新增');
  };
  $('l-demand-select').addEventListener('change', e=>{
    const value = e.target.value;
    if(!value) return;
    setLeadDemands([...(state.leadDemandDraft || []), value]);
    e.target.value = '';
  });
  $('l-owner-select').addEventListener('change', e=>setLeadOwner(e.target.value));
  $('l-owner-add').onclick=()=>{
    const value = prompt('新增跟进人名称');
    if(!value) return;
    setLeadOwner(value);
    toast('跟进人已新增');
  };
  $('lead-import').onclick=()=>openImporter('lead-file');
  $('lead-template').onclick=downloadLeadTemplate;
  $('lead-file').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; if(f) runImporter('lead', f); e.target.value=''; });
  $('act-import').onclick=()=>openImporter('act-file');
  $('act-template').onclick=downloadActivityTemplate;
  $('act-file').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; if(f) runImporter('activity', f); e.target.value=''; });
  $('cust-import').onclick=()=>openImporter('cust-file');
  $('cust-template').onclick=downloadCustomerTemplate;
  $('cust-file').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; if(f) runImporter('customer', f); e.target.value=''; });
  $('rev-import').onclick=()=>openImporter('rev-file');
  $('rev-template').onclick=downloadRevenueTemplate;
  $('rev-file').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; if(f) runImporter('revenue', f); e.target.value=''; });
  $('import-confirm').onclick=commitImport;
  $('import-export-fail').onclick=downloadFailedRows;
  $('import-cancel').onclick=closeImport;
  $('import-close').onclick=closeImport;
  $('import-month-override').addEventListener('change', e=>{
    if(!state.importState) return;
    state.importState.monthOverride = validImportMonth(e.target.value);
    rebuildImportRows();
    renderImportPreview();
  });
  $('import-month-clear').onclick=()=>{
    if(!state.importState) return;
    state.importState.monthOverride = '';
    rebuildImportRows();
    renderImportPreview();
  };
  $('import-preview').addEventListener('click', e=>{
    const toggle = e.target.closest('[data-import-toggle]');
    if(!toggle || !state.importState) return;
    const sourceIndex = Number(toggle.dataset.importToggle);
    state.importState.openRows = state.importState.openRows || new Set();
    if(state.importState.openRows.has(sourceIndex)) state.importState.openRows.delete(sourceIndex);
    else state.importState.openRows.add(sourceIndex);
    renderImportPreview();
  });
  $('import-preview').addEventListener('change', e=>{
    const input = e.target.closest('[data-import-edit]');
    if(!input) return;
    updateImportDraft(input.dataset.importSource, input.dataset.importEdit, input.value);
  });
  $('import-preview').addEventListener('focusout', e=>{
    const input = e.target.closest('[data-import-edit]');
    if(!input || input.tagName === 'SELECT') return;
    updateImportDraft(input.dataset.importSource, input.dataset.importEdit, input.value);
  });
  $('import-modal').addEventListener('click', e => { if(e.target.id === 'import-modal') closeImport(); });
  $('c-save').onclick=saveCustomer; $('c-clear').onclick=clearCustomerForm; $('r-save').onclick=saveRevenue;
  ['input','change'].forEach(evt => $('c-date').addEventListener(evt, syncCustomerYearFromDate));
  ['c-location-country','c-location-address'].forEach(id=>{
    $(id).addEventListener('input',scheduleCustomerLocationSync);
    $(id).addEventListener('change',()=>syncCustomerLocation());
  });
  ['c-location-province','c-location-city','c-location-district'].forEach(id=>$(id).addEventListener('input',()=>renderCustomerLocationResult('partial','已手动调整识别结果')));
  $('r-cust-search').addEventListener('focus', ()=>renderRevenueCustomerMenu(true));
  $('r-cust-search').addEventListener('input', e=>{
    const selected = state.data.customers.find(c=>c.id === $('r-cust').value);
    if(!selected || e.target.value.trim() !== customerDisplay(selected)) $('r-cust').value = '';
    $('r-cust-picked').textContent = '下拉可滚动选择客户';
    renderRevenueCustomerMenu(true);
  });
  $('r-cust-search').addEventListener('keydown', e=>{
    const menu = $('r-cust-menu');
    if(e.key === 'ArrowDown' || e.key === 'ArrowUp'){
      e.preventDefault();
      moveCustomerMenuActive(menu, e.key === 'ArrowDown' ? 1 : -1);
    }else if(e.key === 'Enter'){
      const active = menu.querySelector('.cust-option.active[data-rev-cust]');
      if(!active) return;
      e.preventDefault();
      setRevenueCustomer(active.dataset.revCust);
      $('r-month').focus();
    }else if(e.key === 'Escape'){
      renderRevenueCustomerMenu(false);
    }
  });
  $('rf-q').addEventListener('focus', ()=>renderRevenueFilterCustomerMenu(true));
  $('rf-q').addEventListener('input', e=>{ state.listUi.revenue.q=e.target.value; renderRevenueFilterCustomerMenu(true); renderLists(); });
  $('rf-range-dimension')?.addEventListener('change', e=>{ state.listUi.revenue.rangeDimension=e.target.value==='signed_customer'?'signed_customer':'revenue'; renderAll(); });
  $('rf-q').addEventListener('keydown', e=>{
    const menu = $('rf-cust-menu');
    if(e.key === 'ArrowDown' || e.key === 'ArrowUp'){
      e.preventDefault();
      moveCustomerMenuActive(menu, e.key === 'ArrowDown' ? 1 : -1);
    }else if(e.key === 'Enter'){
      const active = menu.querySelector('.cust-option.active[data-filter-cust]');
      if(!active) return;
      e.preventDefault();
      setRevenueFilterCustomer(active.dataset.filterCust);
    }else if(e.key === 'Escape'){
      renderRevenueFilterCustomerMenu(false);
    }
  });
  document.addEventListener('click', e=>{
    if(e.target.closest('#l-customer-combo') || e.target.closest('#r-cust-combo') || e.target.closest('#rf-cust-combo')) return;
    renderLeadCustomerMenu(false);
    renderRevenueCustomerMenu(false);
    renderRevenueFilterCustomerMenu(false);
  });
  $('c-product-select').addEventListener('change',e=>{
    const value=e.target.value;
    const market=state.customerProductMarketDraft || {};
    if(!value || e.target.disabled || !customerProductsForMarket(market.continent,market.country).includes(value)) return renderProductPicker();
    setCustomerProducts([...(state.customerProductDraft || []),value]);
    toast(`已添加产品：${value}`);
  });
  $('c-product-continent').addEventListener('change',e=>{
    setCustomerProductMarket(e.target.value,'');
  });
  $('c-product-country').addEventListener('change',e=>{
    setCustomerProductMarket(state.customerProductMarketDraft?.continent||'',e.target.value);
  });
  $('c-product-add').onclick=async event=>{
    const input=$('c-product-new'),inputValue=input.value,value=inputValue.trim();
    const market = state.customerProductMarketDraft || {};
    if(!market.continent || !market.country){ toast('请先选择洲和国家'); return; }
    if(!value){ toast('先输入产品名称'); return; }
    const before=clone(state.data),beforeDraft=(state.customerProductDraft||[]).slice(),beforeMarket=clone(state.customerProductMarketDraft||{}),beforeNeedsPersist=state._needsPersist;
    registerProductMarket(value,market.continent,market.country);
    setCustomerProducts([...(state.customerProductDraft || []), value]);
    if(!await persistStateChange(before,'新增客户产品',{button:event.currentTarget,failurePrefix:'产品新增失败',onRollback:()=>{state.customerProductDraft=beforeDraft;state.customerProductMarketDraft=beforeMarket;state._needsPersist=beforeNeedsPersist;}})){
      $('c-product-new').value=inputValue;
      renderProductPicker();
      return;
    }
    $('c-product-new').value = '';
    renderAll();
    toast('产品已新增');
  };
  $('a-tier1').addEventListener('change', e=>{ $('a-tier2').value=''; $('a-tier3').value=''; $('a-tier4').value=''; $('a-name').value=''; renderActivityChannelInputs(state.data, maps()); syncActivityCodePreview(); refreshActivitySignedField(); });
  $('a-tier2').addEventListener('change', ()=>{ $('a-tier3').value=''; $('a-tier4').value=''; $('a-name').value=''; renderActivityChannelInputs(state.data, maps()); syncActivityCodePreview(); refreshActivitySignedField(); });
  $('a-tier3').addEventListener('change', ()=>{ $('a-tier4').value=''; $('a-name').value=''; renderActivityChannelInputs(state.data, maps()); syncActivityCodePreview(); refreshActivitySignedField(); });
  $('a-tier4').addEventListener('change', ()=>{ renderActivityChannelTags(maps()); syncActivityCodePreview(); refreshActivitySignedField(); });
  $('a-tier3-name').addEventListener('input', e=>{
    const code = $('a-tier3').value;
    if(!code) return;
    const a = maps().act[code];
    if($('a-tier3-tag')) $('a-tier3-tag').innerHTML = a ? activityLevelTagHtml({...a,name:e.target.value.trim() || a.name}) : '';
    syncActivityCodePreview();
  });
  $('a-tier3-name').addEventListener('change', async e=>{
    const code = $('a-tier3').value;
    if(!code) return;
    if(await renameTier3(code, e.target.value, {persist:true,button:e.target})){ renderAll(); toast('三级渠道已同步更新'); }
  });
  $('a-tier4-name').addEventListener('input', e=>{
    const id = $('a-tier4').value;
    if(!id) return;
    $('a-name').value = e.target.value.trim();
    const t4 = maps().t4[id];
    if($('a-tier4-tag')) $('a-tier4-tag').innerHTML = t4 ? tier4TagHtml({...t4,name:e.target.value.trim() || t4.name}) : '';
    syncActivityCodePreview();
  });
  $('a-tier4-name').addEventListener('change', async e=>{
    const id = $('a-tier4').value;
    if(!id) return;
    if(await renameTier4(id, e.target.value, {persist:true,button:e.target})){ renderAll(); toast('四级渠道已同步更新'); }
  });
  $('l-tier1').addEventListener('change', ()=>{ $('l-tier2').value=''; renderLeadChannelInputs(); });
  $('l-tier2').addEventListener('change', ()=>{ renderLeadChannelInputs($('l-tier2').value); });
  $('l-act').addEventListener('change', e=>{
    const a = maps().act[e.target.value];
    if(!a) return;
    $('l-tier1').value = tier1OfTier2(a.tier2_id) || '';
    renderLeadChannelInputs(a.tier2_id, a.code);
  });
  $('l-act-add-tier3').addEventListener('click', e=>addTier3FromLead({button:e.currentTarget}));
  $('c-tier1').addEventListener('change', ()=>{
    if(state.customerChannelIssueSource) state.customerChannelIssueSource.tier2_id = null;
    $('c-tier2').value='';
    state.customerActivityDraft = [];
    renderCustomerChannelInputs(state.data, maps());
    state.customerActivityUi.tier1 = $('c-tier1').value || 'all';
    state.customerActivityUi.tier2 = 'all';
    state.customerActivityUi.activity = 'all';
    state.customerActivityUi.tier4 = 'all';
    renderCustomerActivityPicker();
    renderCustomerFormChannelIssues();
  });
  $('c-tier2').addEventListener('change', ()=>{
    if(state.customerChannelIssueSource) state.customerChannelIssueSource.tier2_id = null;
    renderCustomerChannelTag();
    const tier2 = $('c-tier2').value;
    state.customerActivityUi.tier1 = tier2 ? (tier1OfTier2(tier2) || 'all') : ($('c-tier1').value || 'all');
    state.customerActivityUi.tier2 = tier2 || 'all';
    state.customerActivityUi.activity = 'all';
    state.customerActivityUi.tier4 = 'all';
    renderCustomerActivityPicker();
    renderCustomerFormChannelIssues();
  });
  $('c-act-code').addEventListener('change', e=>{
    state.customerActivityUi.activity=e.target.value;
    state.customerActivityUi.tier4 = 'all';
    renderCustomerActivityPicker();
    renderCustomerFormChannelIssues();
  });
  $('c-act-add-tier3').onclick=e=>addTier3FromCustomer({button:e.currentTarget});
  $('c-tier4').addEventListener('change', e=>{
    state.customerActivityUi.tier4=e.target.value;
    if(state.customerChannelIssueSource) state.customerChannelIssueSource.tier4_id = null;
    renderCustomerFormChannelIssues();
  });
  $('c-tags').addEventListener('input', renderCustomerFormChannelIssues);
  $('c-tier4-name').addEventListener('input', e=>{
    const id = $('c-tier4').value;
    if(!id || id === 'all') return;
    const t4 = maps().t4[id];
    if(t4 && $('c-tier4-tag')) $('c-tier4-tag').innerHTML = tier4TagHtml({...t4,name:e.target.value.trim() || t4.name});
  });
  $('c-tier4-name').addEventListener('change', async e=>{
    const id = $('c-tier4').value;
    if(!id || id === 'all') return;
    if(await renameTier4(id, e.target.value, {persist:true,button:e.target})){ renderAll(); toast('四级渠道已同步更新'); }
  });
  $('c-act-add-tier4').onclick=async()=>{
    const id = await addTier4($('c-act-code').value, {inline:true,button:$('c-act-add-tier4')});
    if(!id) return;
    state.customerActivityUi.activity = $('c-act-code').value;
    state.customerActivityUi.tier4 = id;
    renderCustomerActivityPicker();
    renderCustomerFormChannelIssues();
    requestAnimationFrame(()=>{ const input=$('c-tier4-name'); if(input){ input.focus(); input.select(); } });
  };
  $('a-name').addEventListener('input', ()=>{ syncActivityCodePreview(); refreshActivitySignedField(); });
  $('a-year').addEventListener('input', ()=>{ syncActivityCodePreview(); refreshActivitySignedField(); });
  $('a-leads').addEventListener('input', ()=>{
    const a = state.editingActivity ? state.data.activities.find(x=>x.code===state.editingActivity) : null;
    if(a) renderActivityLeadsHint(a, Object.assign({}, activityListPeriodOpts(state.listUi.activity), {manual:$('a-leads').value}));
  });
  $('a-code').addEventListener('input', e=>{
    const el = e.target;
    const lastAuto = el.dataset.lastAuto || '';
    if(!el.value.trim()){
      el.dataset.manual = 'false';
      el.dataset.auto = 'false';
      el.dataset.lastAuto = '';
      syncActivityCodePreview();
      refreshActivitySignedField();
      return;
    }
    if(el.value.trim() !== lastAuto){
      el.dataset.manual = 'true';
      el.dataset.auto = 'false';
    }
    refreshActivitySignedField();
  });
  $('a-add-tier3').onclick=async()=>{
    const id = await addTier3($('a-tier2').value, {inline:true,button:$('a-add-tier3')});
    if(!id) return;
    $('a-tier3').value = id;
    $('a-tier4').value = '';
    renderActivityChannelInputs(state.data, maps());
    syncActivityCodePreview();
    refreshActivitySignedField();
    requestAnimationFrame(()=>{ const input=$('a-tier3-name'); if(input){ input.focus(); input.select(); } });
  };
  $('a-add-tier4').onclick=async()=>{
    const id = await addTier4($('a-tier3').value, {inline:true,button:$('a-add-tier4')});
    if(!id) return;
    $('a-tier4').value = id;
    renderActivityChannelInputs(state.data, maps());
    syncActivityCodePreview();
    refreshActivitySignedField();
    requestAnimationFrame(()=>{ const input=$('a-tier4-name'); if(input){ input.focus(); input.select(); } });
  };
  [
    ['af-q','input',e=>{state.listUi.activity.q=e.target.value; renderLists();}],
    ['af-tier1','change',e=>{state.listUi.activity.tier1=e.target.value; state.listUi.activity.tier2='all'; state.listUi.activity.tier3='all'; state.listUi.activity.tier4='all'; renderAll();}],
    ['af-tier2','change',e=>{state.listUi.activity.tier2=e.target.value; state.listUi.activity.tier3='all'; state.listUi.activity.tier4='all'; renderAll();}],
    ['af-tier3','change',e=>{state.listUi.activity.tier3=e.target.value; state.listUi.activity.tier4='all'; renderAll();}],
    ['af-tier4','change',e=>{state.listUi.activity.tier4=e.target.value; renderLists();}],
    ['af-sort','change',e=>{state.listUi.activity.sort=e.target.value; renderLists();}],
    ['af-freeze','change',e=>{state.listUi.activity.freeze=Number(e.target.value); applyTableFreezes();}],
    ['af-rows','change',e=>{state.listUi.activity.rows=e.target.value; finishTable('act-list', state.listUi.activity.freeze);}],
    ['lf-q','input',e=>{state.listUi.lead.q=e.target.value; renderLeadList();}],
    ['lf-tier1','change',e=>{state.listUi.lead.tier1=e.target.value; state.listUi.lead.tier2='all'; state.listUi.lead.activity='all'; renderLeadFilterControls(); renderLeadList();}],
    ['lf-tier2','change',e=>{state.listUi.lead.tier2=e.target.value; state.listUi.lead.activity='all'; renderLeadFilterControls(); renderLeadList();}],
    ['lf-act','change',e=>{state.listUi.lead.activity=e.target.value; renderLeadList();}],
    ['lf-status','change',e=>{state.listUi.lead.status=e.target.value; renderLeadList();}],
    ['lf-level','change',e=>{state.listUi.lead.level=e.target.value; renderLeadList();}],
    ['lf-starred','change',e=>{state.listUi.lead.starred=e.target.value; renderLeadList();}],
    ['lf-owner','change',e=>{state.listUi.lead.owner=e.target.value; renderLeadList();}],
    ['lf-sort','change',e=>{state.listUi.lead.sort=e.target.value; renderLeadList();}],
    ['lf-freeze','change',e=>{state.listUi.lead.freeze=Number(e.target.value); applyTableFreezes();}],
    ['lf-rows','change',e=>{state.listUi.lead.rows=e.target.value; finishTable('lead-list', state.listUi.lead.freeze);}],
    ['ls-owner','change',e=>{state.listUi.leadSummary.owner=e.target.value; renderLeadSummary();}],
    ['cf-q','input',e=>{state.listUi.customer.q=e.target.value; renderLists();}],
    ['cf-tier1','change',e=>{state.listUi.customer.tier1=e.target.value; state.listUi.customer.tier2='all'; renderAll();}],
    ['cf-tier2','change',e=>{state.listUi.customer.tier2=e.target.value; state.listUi.customer.activity='all'; renderAll();}],
    ['cf-product','change',e=>{state.listUi.customer.product=e.target.value; renderLists();}],
    ['cf-activity','change',e=>{state.listUi.customer.activity=e.target.value; renderLists();}],
    ['cf-owner','change',e=>{state.listUi.customer.owner=e.target.value; renderLists();}],
    ['cf-channel-status','change',e=>{state.listUi.customer.channelStatus=e.target.value; renderLists();}],
    ['cf-sort','change',e=>{state.listUi.customer.sort=e.target.value; renderLists();}],
    ['cf-freeze','change',e=>{state.listUi.customer.freeze=Number(e.target.value); applyTableFreezes();}],
    ['cf-rows','change',e=>{state.listUi.customer.rows=e.target.value; finishTable('cust-list', state.listUi.customer.freeze);}],
    ['rf-tier1','change',e=>{state.listUi.revenue.tier1=e.target.value; state.listUi.revenue.tier2='all'; state.listUi.revenue.tier3='all'; renderAll();}],
    ['rf-tier2','change',e=>{state.listUi.revenue.tier2=e.target.value; state.listUi.revenue.tier3='all'; renderAll();}],
    ['rf-tier3','change',e=>{state.listUi.revenue.tier3=e.target.value; renderLists();}],
    ['rf-sort','change',e=>{state.listUi.revenue.sort=e.target.value; renderLists();}],
    ['rf-freeze','change',e=>{state.listUi.revenue.freeze=Number(e.target.value); applyTableFreezes();}],
    ['rf-rows','change',e=>{state.listUi.revenue.rows=e.target.value; finishTable('rev-list', state.listUi.revenue.freeze);}],
    ['rf-trend-mode','change',e=>{state.listUi.revenue.trendMode=e.target.value; renderRevenueList();}],
    ['rf-trend-n','input',e=>{state.listUi.revenue.trendN=Math.max(1, Math.min(99, Number(e.target.value || 1))); renderRevenueList();}],
  ].forEach(([id, evt, handler])=>$(id).addEventListener(evt, handler));
  $('af-sort-dir').addEventListener('click', e=>{
    const btn = e.target.closest('button[data-dir]');
    if(!btn) return;
    state.listUi.activity.sortDir = btn.dataset.dir;
    renderListFilterControls(state.data, maps(), state.data.activities);
    renderActivityList();
  });
  $('af-clear').onclick=()=>{ state.listUi.activity = defaultListUi().activity; renderAll(); };
  $('lf-clear').onclick=()=>{ state.listUi.lead = defaultListUi().lead; renderAll(); };
  $('cf-clear').onclick=()=>{ state.listUi.customer = defaultListUi().customer; renderAll(); };
  $('rf-clear').onclick=()=>{ state.listUi.revenue = defaultListUi().revenue; renderAll(); };
  $('a-date').addEventListener('change', e=>{ if(e.target.value) $('a-year').value=e.target.value.slice(0,4); syncActivityCodePreview(); });
  document.body.addEventListener('change', e=>{
    const continent = e.target.closest('[data-lead-continent]');
    if(continent){
      const name = continent.dataset.leadContinent;
      const next = new Set(state.leadContinentDraft || []);
      if(continent.checked) next.add(name); else{
        next.delete(name);
        const group = COUNTRY_GROUPS.find(g=>g.name===name);
        if(group) state.leadCountryDraft = (state.leadCountryDraft || []).filter(c=>!group.countries.includes(c));
      }
      state.leadContinentDraft = [...next];
      renderLeadCountryPicker();
      return;
    }
    const countryAll = e.target.closest('[data-lead-country-all]');
    if(countryAll){
      const group = COUNTRY_GROUPS.find(g=>g.name===countryAll.dataset.leadCountryAll);
      if(group){
        const next = new Set(state.leadCountryDraft || []);
        group.countries.forEach(c=>countryAll.checked ? next.add(c) : next.delete(c));
        state.leadCountryDraft = [...next];
        renderLeadCountryPicker();
      }
      return;
    }
    const country = e.target.closest('[data-lead-country]');
    if(country){
      const name = country.dataset.leadCountry;
      const next = new Set(state.leadCountryDraft || []);
      if(country.checked) next.add(name); else next.delete(name);
      state.leadCountryDraft = [...next];
      renderLeadCountryPicker();
      return;
    }
    if(handleBulkChange(e.target)) return;
  });
  document.body.addEventListener('click', e=>{
    const bulkClear=e.target.closest('[data-bulk-clear]');if(bulkClear){bulkSelection[bulkClear.dataset.bulkClear]?.clear();refreshBulkKind(bulkClear.dataset.bulkClear);return;}
    const bulkExport=e.target.closest('[data-bulk-export]');if(bulkExport){const kind=bulkExport.dataset.bulkExport,tableId={activity:'act-list',lead:'lead-list',customer:'cust-list',revenue:'rev-list',exposure:'exp-list'}[kind];try{const out=buildTableCsv(tableId,{selectedKind:kind});if(!out.rowCount){toast('请先选择记录');return;}download(`${tableId}-selected.csv`,out.csv,'text/csv;charset=utf-8');toast(`已导出 ${out.rowCount} 条所选记录`);}catch(error){toast(`导出失败：${error.message}`);}return;}
    const bulkDel = e.target.closest('[data-bulk-delete]'); if(bulkDel) return bulkDelete(bulkDel.dataset.bulkDelete);
    const lc=e.target.closest('[data-lead-cust]'); if(lc) return setLeadCustomer(lc.dataset.leadCust || '');
    const rc=e.target.closest('[data-rev-cust]'); if(rc) return setRevenueCustomer(rc.dataset.revCust);
    const fc=e.target.closest('[data-filter-cust]'); if(fc) return setRevenueFilterCustomer(fc.dataset.filterCust);
    const a=e.target.closest('[data-edit-act]'); if(a) return editActivity(a.dataset.editAct);
    const da=e.target.closest('[data-del-act]'); if(da) return deleteActivity(da.dataset.delAct);
    const leadStar=e.target.closest('[data-lead-star]'); if(leadStar) return toggleLeadStar(leadStar.dataset.leadStar);
    const el=e.target.closest('[data-edit-lead]'); if(el) return editLead(el.dataset.editLead);
    const dl=e.target.closest('[data-del-lead]'); if(dl) return deleteLead(dl.dataset.delLead);
    const al=e.target.closest('[data-activity-lead-edit]'); if(al){ closeActivitySignedCustomers(); return editLead(al.dataset.activityLeadEdit); }
    const ac=e.target.closest('[data-activity-customer-edit]'); if(ac){ closeActivitySignedCustomers(); return editCustomer(ac.dataset.activityCustomerEdit); }
    const c=e.target.closest('[data-edit-cust]'); if(c) return editCustomer(c.dataset.editCust);
    const dc=e.target.closest('[data-del-cust]'); if(dc) return deleteCustomer(dc.dataset.delCust);
    const er=e.target.closest('[data-edit-rev-cust]'); if(er) return editRevenueCustomer(er.dataset.editRevCust);
    const dr=e.target.closest('[data-del-rev-cust]'); if(dr) return deleteRevenueCustomer(dr.dataset.delRevCust);
    const row=e.target.closest(EDITABLE_TABLE_ROW_SELECTOR);
    if(row && !isTableRowClickBlocked(e)) return editTableRow(row);
    const bs=e.target.closest('[data-backup-star]'); if(bs) return toggleBackupStar(bs.dataset.backupStar);
    const br=e.target.closest('[data-backup-restore]'); if(br) return restoreBackup(br.dataset.backupRestore);
    const be=e.target.closest('[data-backup-export]'); if(be) return exportBackup(be.dataset.backupExport);
    const bd=e.target.closest('[data-backup-delete]'); if(bd) return deleteBackup(bd.dataset.backupDelete);
    const apr=e.target.closest('[data-act-primary]'); if(apr) return setPrimaryCustomerActivity(apr.dataset.actPrimary);
    const ar=e.target.closest('[data-act-remove]'); if(ar) return removeCustomerActivity(ar.dataset.actRemove);
    const ldr=e.target.closest('[data-lead-demand-remove]'); if(ldr) return setLeadDemands((state.leadDemandDraft || []).filter(p=>p !== ldr.dataset.leadDemandRemove));
    const lcr=e.target.closest('[data-lead-country-remove]'); if(lcr) return setLeadCountryDraft((state.leadCountryDraft || []).filter(c=>c !== lcr.dataset.leadCountryRemove), state.leadContinentDraft || []);
    const pr=e.target.closest('[data-prod-remove]'); if(pr) return setCustomerProducts((state.customerProductDraft || []).filter(p=>p !== pr.dataset.prodRemove));
	    const add=e.target.closest('[data-add-t2]'); if(add) return addTier2(add.dataset.addT2, {inline:true,button:add});
	    const add3=e.target.closest('[data-add-t3]'); if(add3) return addTier3(add3.dataset.addT3, {inline:true,button:add3});
	    const add4=e.target.closest('[data-add-t4]'); if(add4) return addTier4(add4.dataset.addT4, {inline:true,button:add4});
	    const st1=e.target.closest('[data-toggle-t1-active]'); if(st1) return toggleTier1Active(st1.dataset.toggleT1Active,{button:st1});
	    const st2=e.target.closest('[data-toggle-t2-active]'); if(st2) return toggleTier2Active(st2.dataset.toggleT2Active,{button:st2});
	    const st3=e.target.closest('[data-toggle-t3-active]'); if(st3) return toggleTier3Active(st3.dataset.toggleT3Active,{button:st3});
	    const st4=e.target.closest('[data-toggle-t4-active]'); if(st4) return toggleTier4Active(st4.dataset.toggleT4Active,{button:st4});
	    const dt1=e.target.closest('[data-del-t1]'); if(dt1) return deleteTier1(dt1.dataset.delT1,{button:dt1});
	    const dt2=e.target.closest('[data-del-t2]'); if(dt2) return deleteTier2(dt2.dataset.delT2,{button:dt2});
	    const dt3=e.target.closest('[data-del-t3]'); if(dt3) return deleteActivity(dt3.dataset.delT3,{button:dt3});
	    const dt4=e.target.closest('[data-del-t4]'); if(dt4) return deleteTier4(dt4.dataset.delT4,{button:dt4});
	    const up2=e.target.closest('[data-promote-t2]'); if(up2) return promoteTier2(up2.dataset.promoteT2,{button:up2});
	    const down1=e.target.closest('[data-demote-t1]'); if(down1) return demoteTier1(down1.dataset.demoteT1,{button:down1});
	    const down2=e.target.closest('[data-demote-t2]'); if(down2) return demoteTier2(down2.dataset.demoteT2,{button:down2});
	    const up3=e.target.closest('[data-promote-t3]'); if(up3) return promoteTier3(up3.dataset.promoteT3,{button:up3});
	    const down3=e.target.closest('[data-demote-t3]'); if(down3) return demoteTier3(down3.dataset.demoteT3,{button:down3});
	    const up4=e.target.closest('[data-promote-t4]'); if(up4) return promoteTier4(up4.dataset.promoteT4,{button:up4});
	  });
  document.body.addEventListener('keydown', e=>{
    if(e.key !== 'Enter' && e.key !== ' ') return;
    const row = e.target.closest?.(EDITABLE_TABLE_ROW_SELECTOR);
    if(!row || isTableRowClickBlocked(e)) return;
    e.preventDefault();
    editTableRow(row);
  });
  $('ch-add-t1').onclick=e=>addTier1({inline:true,button:e.currentTarget});
  $('chan-editor').addEventListener('change', async e=>{
	    if(e.target.id === 'ch-status-filter'){
	      const ui = channelManagerUi();
	      ui.status = e.target.value;
	      ui.selectedIssueKey = null;
	      renderChannelEditor();
	      return;
	    }
	    const rollingType = e.target.dataset.chRollingType;
	    const rollingId = e.target.dataset.chRollingId;
	    if(rollingType && rollingId){
	      const before=clone(state.data),beforeUi=cloneChannelUi();
	      if(setChannelTrackingMode(rollingType, rollingId, e.target.checked) && await persistChannelChange(before,beforeUi,'更新渠道统计口径','渠道口径保存失败')){
	        renderAll();
        toast(e.target.checked ? '已设为滚动渠道,下级自动继承' : '已设为一次性渠道');
	      }
	      return;
	    }
	    const id1=e.target.dataset.chT1Name; if(id1){ const x=state.data.channels.tier1.find(v=>v.id===id1); if(x){ const before=clone(state.data),beforeUi=cloneChannelUi(),next=e.target.value.trim()||x.name; x.name=next; if(await persistChannelChange(before,beforeUi,'重命名一级渠道','一级渠道名称保存失败')){renderAll();toast('渠道已更新');}} return; }
	    const id2=e.target.dataset.chT2Name; if(id2){ const x=state.data.channels.tier2.find(v=>v.id===id2); if(x){ const before=clone(state.data),beforeUi=cloneChannelUi(),next=e.target.value.trim()||x.name; x.name=next; if(await persistChannelChange(before,beforeUi,'重命名二级渠道','二级渠道名称保存失败')){renderAll();toast('渠道已更新');}} return; }
	    const id3=e.target.dataset.chT3Name; if(id3){ if(await renameTier3(id3, e.target.value, {persist:true, render:true})) toast('三级渠道已同步更新'); return; }
	    const id4=e.target.dataset.chT4Name; if(id4){ if(await renameTier4(id4, e.target.value, {persist:true, render:true})) toast('四级渠道已同步更新'); return; }
	    const d3=e.target.dataset.chT3Date; if(d3){ const x=state.data.activities.find(v=>v.code===d3); if(x){ const before=clone(state.data),beforeUi=cloneChannelUi(); x.date=e.target.value||null; if(e.target.value) x.year=Number(e.target.value.slice(0,4)); if(await persistChannelChange(before,beforeUi,'更新三级渠道日期','三级渠道日期保存失败')){renderAll();toast('三级渠道日期已更新');}} return; }
	    const p3=e.target.dataset.chT3Parent; if(p3){ if(!e.target.value){ toast('请选择归属二级'); return; } const x=state.data.activities.find(v=>v.code===p3),target=state.data.channels.tier2.find(v=>v.id===e.target.value); if(x && target){ const before=clone(state.data),beforeUi=cloneChannelUi(),oldTier2=x.tier2_id; x.tier2_id=e.target.value; syncActivityTier2References(x.code, oldTier2, x.tier2_id); if(await persistChannelChange(before,beforeUi,'调整三级渠道归属','三级渠道归属保存失败')){renderAll();toast('三级渠道归属已更新');}} return; }
	    const t4t1=e.target.dataset.chT4Tier1; if(t4t1){ const ui=channelManagerUi(); if(!e.target.value){ const x=state.data.channels.tier4.find(v=>v.id===t4t1); if(x){ const before=clone(state.data),beforeUi=cloneChannelUi(),oldParent=x.tier3_code; x.tier3_code=''; ui.t4ParentDraft=null; syncTier4ParentReferences(x.id,oldParent,''); if(await persistChannelChange(before,beforeUi,'清空四级渠道归属','四级渠道归属保存失败')){renderAll();toast('四级渠道已设为未启用、未分类');}} return; } ui.t4ParentDraft={id:t4t1, tier1:e.target.value, tier2:'', tier3:''}; renderChannelEditor(); return; }
	    const t4t2=e.target.dataset.chT4Tier2; if(t4t2){ const ui=channelManagerUi(); const prev=ui.t4ParentDraft?.id===t4t2 ? ui.t4ParentDraft : {}; const t2=state.data.channels.tier2.find(v=>v.id===e.target.value); ui.t4ParentDraft={id:t4t2, tier1:prev.tier1 || t2?.tier1_id || '', tier2:e.target.value, tier3:''}; renderChannelEditor(); return; }
	    const p4=e.target.dataset.chT4Parent; if(p4){ const x=state.data.channels.tier4.find(v=>v.id===p4); if(x){ const before=clone(state.data),beforeUi=cloneChannelUi(),oldParent=x.tier3_code,next=e.target.value || ''; x.tier3_code=next; channelManagerUi().t4ParentDraft=null; syncTier4ParentReferences(x.id,oldParent,next); if(await persistChannelChange(before,beforeUi,'调整四级渠道归属','四级渠道归属保存失败')){renderAll();toast(next ? '四级渠道归属已更新' : '四级渠道已设为未启用、未分类');}} return; }
	    const par=e.target.dataset.chT2Parent; if(par){ if(!e.target.value){ toast('请选择归属一级'); return; } const x=state.data.channels.tier2.find(v=>v.id===par); if(x){ const before=clone(state.data),beforeUi=cloneChannelUi(); x.tier1_id=e.target.value; if(await persistChannelChange(before,beforeUi,'调整二级渠道归属','二级渠道归属保存失败')){renderAll();toast('归属已更新');}} }
  });
}

function renderMeta(){
  const sf = state.data.meta?.source_file || '市场部经营分析表格.xlsx';
  const el = $('source-file'); if(el) el.textContent = sf;
  renderProfileAvatar();
}
function applySnapshotMode(){
  if(!window.DASHBOARD_SNAPSHOT) return;
  document.querySelectorAll('#tabbar button:not([data-view="dash"]), #btn-import, #btn-export, #btn-snapshot, #btn-backups, #btn-reset').forEach(el=>el.style.display='none');
}
function applyCloudMode(){
  if(!window.DASHBOARD_CLOUD) return;
  document.querySelectorAll('#btn-snapshot, #btn-backups').forEach(el=>el.style.display='none');
  const canEdit=cloudCan('edit_dashboard'),canReview=cloudCan('review_design'),canCreateDesign=cloudCan('create_design');
  document.querySelectorAll('.formactions .btn, [id$="-save"], [id^="save-"], [data-action-state], #review-save, #target-save, #exposure-ops-sync-actions').forEach(el=>{if(el.id==='dr-save-edit')el.disabled=!canReview;else el.disabled=!canEdit;});
  document.querySelectorAll('#dr-add-request,#dr-import-source').forEach(el=>{el.style.display=canCreateDesign?'':'none';});
}
const _renderAll = renderAll;
renderAll = function(){ _renderAll(); renderMeta(); applySnapshotMode(); applyCloudMode(); enhanceAllDataTableHeaders(); initHorizontalScrollers(); if($('backup-modal')?.classList.contains('show')) renderBackups(); };

async function boot(){
  cloudBindAuth();
  try{
    await load();
    if(!appBound){
      bind();
      appBound = true;
    }
    renderAll();
    window.dispatchEvent(new CustomEvent('dashboard:cloud-ready',{detail:{userId:cloudSession?.user?.id||'',role:cloudAccess?.role||'viewer'}}));
    if($('a-year') && !$('a-year').value) $('a-year').value = '2026';
  }catch(err){
    console.warn(err);
    if(window.DASHBOARD_CLOUD){
      if(!cloudConfigReady()) cloudShowLogin('Supabase 配置未填写,请先配置 config.js');
      else if(!cloudSession) cloudShowLogin();
      else cloudShowLogin(err.message || '云端数据读取失败');
      return;
    }
    state.data = seedData();
    if(!appBound){ bind(); appBound = true; }
    renderAll();
  }
}
boot();
