const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const nodes=new Map();
const node=id=>{
  if(!nodes.has(id))nodes.set(id,{innerHTML:'',textContent:'',setAttribute(){}});
  return nodes.get(id);
};
const context=vm.createContext({window:{addEventListener(){}},document:{getElementById:node,addEventListener(){},querySelectorAll:()=>[]},
  console,localStorage:{getItem:()=>null},setTimeout(){},clearTimeout(){},URL,URLSearchParams});
const app=require('./source-loader').readApp();
vm.runInContext(app.slice(0,app.lastIndexOf('\nload(); bind();')),context);
const ui=fs.readFileSync(path.join(__dirname,'../apple-ui.js'),'utf8');
vm.runInContext(ui.slice(0,ui.indexOf('  window.DashboardFreshness='))+
  'window.trendTest={trendMonths,monthTrend,renderTrend,insightSnapshot};})();',context);
const run=script=>vm.runInContext(script,context);
run(`state.data={meta:{},channels:{tier1:[{id:'P'}],tier2:[{id:'T1',tier1_id:'P'},{id:'T2',tier1_id:'P'}],tier4:[]},
  activities:[{code:'A',tier2_id:'T1',date:'2026-01-10',leads_actual:10,lead_count_mode:'auto'},
    {code:'B',tier2_id:'T2',date:'2026-02-10',leads_actual:4,lead_count_mode:'sum'}],
  leads:[{id:'L1',activity_code:'A',date:'2026-01-10'}, {id:'L2',activity_code:'A',date:'2026-03-10'},
    {id:'L3',activity_code:'B',date:'2026-02-10'}],customers:[],revenues:[],ad_campaigns:[],ad_delivery_daily:[]};
  Object.assign(state.filters,{rangeMode:'custom',rangeStart:'2026-01',rangeEnd:'2026-12'});clearAggCache();`);
const api=context.window.trendTest;
const months=()=>Array.from(api.trendMonths());
const values=()=>Array.from(api.monthTrend(api.trendMonths()));
const chart=()=>node('apple-trend-chart').innerHTML;
assert.equal(months().length,12,'全年不能只剩后六个月');
assert.equal(months()[0],'2026-01');
assert.deepEqual(values(),[10,5,1,0,0,0,0,0,0,0,0,0],'含明细、跨月明细、自动防重和手填加明细');
api.renderTrend();assert.equal(node('apple-chart-scope').textContent,'2026-01 至 2026-12');
assert.match(chart(),/2026-03 1条/);assert.match(chart(),/>12月<\/text>/);
assert.deepEqual(Array.from(api.insightSnapshot().monthly_leads,row=>row.leads),values(),'AI月度数据和趋势一致');

run(`state.filters.tier2='T1';clearAggCache();`);
assert.deepEqual(values().slice(0,3),[10,0,1],'渠道过滤');
run(`state.filters.tier2='all';state.filters.tier3='B';clearAggCache();`);
assert.deepEqual(values().slice(0,3),[0,5,0],'三级渠道过滤');
run(`state.filters.tier3='all';state.data.activities[0].lead_count_mode='pool';clearAggCache();`);
assert.deepEqual(values().slice(0,3),[1,5,1],'仅明细不取手填');
run(`state.data.activities[0].lead_count_mode='manual';clearAggCache();`);
assert.deepEqual(values().slice(0,3),[10,5,0],'仅手填不取明细');
run(`state.data.activities[0].lead_count_mode='auto';state.data.leads.push({id:'L4',activity_code:'A',date:'2026-03-20'});clearAggCache();`);
assert.equal(values()[2],2,'录入线索后趋势更新');

run(`Object.assign(state.filters,{rangeStart:'2026-03',rangeEnd:'2026-03'});clearAggCache();`);
assert.deepEqual(months(),['2026-03']);assert.deepEqual(values(),[2]);
api.renderTrend();assert.match(chart(),/cx="310"/,'单月点居中');assert.doesNotMatch(chart(),/NaN|Infinity/);
run(`Object.assign(state.filters,{rangeStart:'2025-12',rangeEnd:'2026-02'});clearAggCache();`);
assert.deepEqual(months(),['2025-12','2026-01','2026-02']);
api.renderTrend();assert.match(chart(),/>2025\/12<\/text>/,'跨年刻度标明年份');
run(`Object.assign(state.filters,{rangeStart:'2026-07',rangeEnd:'2026-12'});clearAggCache();`);
api.renderTrend();assert.match(chart(),/当前范围暂无线索/);assert.doesNotMatch(chart(),/apple-chart-line/);
run(`Object.assign(state.filters,{rangeStart:'2026-03',rangeEnd:''});clearAggCache();`);
assert.deepEqual(months(),['2026-03'],'开放范围不带入起始之前的月份');
vm.runInContext(fs.readFileSync(path.join(__dirname,'./fixtures/lead-trend-seed.js'),'utf8'),context);
run(`state.data=window.DASHBOARD_SEED;Object.assign(state.filters,{rangeStart:'2026-01',rangeEnd:'2026-12'});clearAggCache();`);
const seedValues=values();
assert(seedValues.slice(0,6).some(value=>value>0),'项目初始数据上半年应显示线索');
api.renderTrend();assert.match(chart(),/2026-01/);
console.log(JSON.stringify({seedMonthlyLeads:seedValues,seedAnnualLeads:run('totalAgg(aggregateByTier2()).leads')}));
console.log('PASS: complete ranges, monthly aggregation modes, detail imports, channel filters, chart rendering and AI consistency');
