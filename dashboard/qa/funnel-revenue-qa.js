const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const nodes = new Map();
function node(id) {
  if (!nodes.has(id)) nodes.set(id, {innerHTML:'', textContent:'', value:'', dataset:{},
    classList:{add(){},remove(){},contains(){return true;}}, handlers:{},
    addEventListener(event,handler){this.handlers[event]=handler;}});
  return nodes.get(id);
}
const customer = {id:'C1',short:'客户甲',owner:'',tier2_id:'T1'};
const second = {id:'C2',short:'客户乙',owner:'负责人',tier2_id:'T1'};
const data = {activities:[],customers:[customer,second],revenues:[
  {customer:'C1',month:'2025-01',amount:100},
  {customer:'C1',month:'2025-02',amount:-20},
  {customer:'C1',month:'2025-04',amount:0},
  {customer:'C1',month:'2026-01',amount:60},
  {customer:'C2',month:'2025-01',amount:200}
]};
const context = vm.createContext({window:{},document:{getElementById:node,querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}},
  requestAnimationFrame:callback=>callback(),state:{data,filters:{tier1:'all',tier2:'all',tier3:'all'}},
  maps:()=>({t1:{},t2:{T1:{name:'渠道一'},T2:{name:'渠道二'}},act:{},cust:{C1:customer,C2:second}}),
  totalAgg:()=>({revenue:340}),aggregateByTier2:()=>[],signedCustomerIds:()=>new Set(['C1','C2']),
  rangeLabel:()=> '2025-01 至 2026-12',resolvedRangeState:()=>({}),rangeFromOpts:opts=>({start:opts.month||'2025-01',end:opts.month||'2026-12'}),
  customerSignMonth:customer=>customer.sign_date?.slice(0,7)||'',attributionModeLabel:()=> '线性归因',
  customerActivityCodes:()=>[],
  revenuePeriodOK:(month,opts)=>!opts.month||month===opts.month,revenueRowMatchesView:()=>true,
  channelOK:(tier2,opts)=>opts.tier2==='all'||opts.tier2===tier2,
  customerAttributionUnits:()=>[{tier2_id:'T1',weight:.4},{tier2_id:'T2',weight:.6}]
});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../funnel-drilldown.js'),'utf8'),context);
const funnel = context.window.DashboardFunnel;
const list = () => node('funnel-drilldown-list').innerHTML;
function filter(id,value,event='change') { node(id).handlers[event]({target:{value}}); }
funnel.init();funnel.openStage('revenue');
assert.equal((list().match(/class="funnel-record /g)||[]).length,4,'补列没有收入记录的客户年度');
filter('funnel-drilldown-status','recorded');
assert.equal((list().match(/class="funnel-record /g)||[]).length,3,'有记录客户年度合并');
assert.match(node('funnel-drilldown-count').textContent,/2 个客户 · 3 条年度记录/);
assert.equal(funnel.collect().stages.revenue.metric.traceable,340,'所有年度归因金额守恒');
funnel.openRecord(JSON.stringify(['C1','2025']));
assert.match(list(),/¥80/,'年度合计');
assert.match(list(),/¥-20/,'保留负数');
assert.match(list(),/2025-04<\/th><td>¥0<\/td><td>已录入/,'零与缺失区分');
assert.match(list(),/2025-03<\/th><td>—<\/td><td>无匹配记录/);
assert.equal((list().match(/<th scope="row">2025-/g)||[]).length,12);
assert.match(list(),/<path d="M[^\"]+L[^\"]+ M/,'缺失月份断开折线');
assert.doesNotMatch(list(),/客户乙|2026-01/,'单客户单年度详情');
node('funnel-drilldown-list').handlers.click({target:{closest:selector=>selector==='[data-funnel-back]'?{}:null}});
assert.match(list(),/客户乙/,'返回列表');
filter('funnel-drilldown-tier2','T1');
funnel.openRecord(JSON.stringify(['C1','2025']));
assert.match(list(),/¥32/,'筛选渠道后按权重合计');
filter('funnel-drilldown-owner','__unassigned');
funnel.render();
assert.equal(node('funnel-drilldown-owner').value,'__unassigned','刷新保留未分配筛选');
assert.doesNotMatch(list(),/客户乙/);
funnel.openStage('revenue');
filter('funnel-drilldown-query','2025-02','input');
assert.match(list(),/¥80/,'月份搜索匹配整条年度汇总');
assert.doesNotMatch(list(),/客户乙/);
context.state.filters.month='2025-02';funnel.openStage('revenue');
funnel.openRecord(JSON.stringify(['C1','2025']));
assert.match(list(),/2025-01<\/th><td>—<\/td><td>不在筛选范围/);
assert.match(list(),/合计<\/th><td>¥-20/,'部分年度汇总不混入其他月份');
funnel.openStage('leads');assert.match(list(),/没有可追溯明细/);
assert.equal(node('funnel-drilldown-status-field').hidden,true);

context.state.filters.month='2025-01';
funnel.openStage('customers');
assert.match(list(),/客户甲/,'签约客户明细包含客户');
assert.match(list(),/筛选期营业额.*¥100/,'客户显示当前筛选期营业额总和');
assert.match(list(),/筛选期营业额.*¥200/,'多个客户分别显示营业额总和');
filter('funnel-drilldown-tier2','T1');
context.state.filters.tier2='T1';
funnel.openStage('customers');
assert.match(list(),/客户甲[\s\S]*筛选期营业额.*¥40/,'渠道筛选后营业额按归因权重同步变化');
context.state.filters.tier2='all';

context.state.filters.month='2025-04';funnel.openStage('revenue');
assert.equal(node('funnel-drilldown-status-field').hidden,false);
filter('funnel-drilldown-status','recorded');
assert.match(list(),/客户甲/,'零金额属于有记录');
assert.doesNotMatch(list(),/客户乙/);
filter('funnel-drilldown-status','missing');
assert.match(list(),/客户乙/,'其他月份有记录也可以当期未录入');
assert.doesNotMatch(list(),/客户甲|¥0/,'未录入不显示为零收入');
filter('funnel-drilldown-owner','负责人');filter('funnel-drilldown-tier2','T1');
filter('funnel-drilldown-query','客户乙','input');funnel.render();
assert.equal(node('funnel-drilldown-status').value,'missing','刷新保留状态');
assert.equal(node('funnel-drilldown-owner').value,'负责人','保留仅未录入客户的负责人');
assert.match(list(),/客户乙/,'状态和其他筛选组合生效');
funnel.openRecord(JSON.stringify(['C2','2025']));
assert.match(list(),/2025-04<\/th><td>—<\/td><td>无匹配记录/);
assert.match(list(),/合计<\/th><td>—/);
node('funnel-drilldown-list').handlers.click({target:{closest:selector=>selector==='[data-funnel-back]'?{}:null}});
assert.match(list(),/客户乙/);assert.doesNotMatch(list(),/客户甲/);
second.sign_date='2026-01-01';funnel.render();
assert.match(list(),/没有可追溯明细/,'签约前不补列缺失记录');
delete second.sign_date;
context.state.filters.month='2025-02';funnel.openStage('revenue');
filter('funnel-drilldown-status','recorded');assert.match(list(),/¥-20/,'负金额也是有记录');
funnel.openStage('revenue');assert.equal(node('funnel-drilldown-status').value,'all','重新打开重置状态');
delete context.state.filters.month;
data.revenues=[];
context.rangeFromOpts=()=>({start:'2025-01',end:'2026-12'});
funnel.openStage('revenue');filter('funnel-drilldown-status','missing');
assert.match(node('funnel-drilldown-count').textContent,/2 个客户 · 4 条年度记录/,'没有收入数据也能列出跨年的客户');
assert.equal(funnel.collect().stages.revenue.metric.recordCount,0,'候选客户不计入来源记录数');
assert.equal(funnel.collect().stages.revenue.metric.traceable,0,'候选客户不改变收入合计');
context.revenueRowMatchesView=(row,c)=>c.id==='C2';
funnel.render();assert.match(list(),/客户乙/);assert.doesNotMatch(list(),/客户甲/,'补列客户遵循收入口径');
context.channelOK=()=>false;
funnel.render();assert.match(list(),/没有可追溯明细/,'补列客户遵循顶部渠道范围');
context.channelOK=()=>true;context.revenueRowMatchesView=()=>true;
context.rangeFromOpts=()=>({start:'2030-01',end:''});
context.revenuePeriodOK=month=>month>='2030-01';
funnel.render();assert.match(list(),/2030 年/,'只有开始月份时仍能补列客户');
console.log('PASS: annual grouping, attribution, monthly detail, gaps, recorded/missing filters, zero/negative amounts, combined filters, refresh and back navigation');
