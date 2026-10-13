const assert=require('assert');
const fs=require('fs');
const path=require('path');
const vm=require('vm');
const metrics=require('../metrics-core.js');

function almost(actual,expected,message){assert(Math.abs(actual-expected)<1e-9,`${message}: ${actual} !== ${expected}`);}

assert.strictEqual(metrics.ratio(1,0),null,'分母为0必须返回缺失，而不是0');
assert.strictEqual(metrics.ratio(1,null),null,'分母缺失必须返回缺失');
assert.strictEqual(metrics.median([9,1,5]),5,'奇数中位数错误');
assert.strictEqual(metrics.median([8,11]),9.5,'偶数中位数错误');

const customers=[{id:'c1',sign_date:'2026-01-15'},{id:'c2',sign_date:null}];
const revenues=[
  {customer:'c1',month:'2025-12',amount:50},
  {customer:'c1',month:'2026-01',amount:100},
  {customer:'c1',month:'2026-02',amount:200},
  {customer:'c1',month:'2026-03',amount:300},
  {customer:'c1',month:'2026-04',amount:400}
];
const revenue30=metrics.revenueAttribution({customers,revenues,days:30});
const revenue60=metrics.revenueAttribution({customers,revenues,days:60});
const revenue90=metrics.revenueAttribution({customers,revenues,days:90});
assert.strictEqual(revenue30.amount,300,'签约后30天月桶归因错误');
assert.strictEqual(revenue60.amount,600,'签约后60天月桶归因错误');
assert.strictEqual(revenue90.amount,1000,'签约后90天月桶归因错误');
assert.strictEqual(revenue30.missing_sign_date,1,'缺少签约日期客户计数错误');
almost(revenue30.sign_date_coverage,.5,'签约日期覆盖率错误');
assert.strictEqual(revenue30.precision,'monthly_bucket','收入归因精度说明缺失');
assert.strictEqual(metrics.revenueRowInWindow({month:'2025-12'},'2026-01-15',30),false,'签约前收入被错误纳入');

const designRows=[
  {status:'completed',planned_start:'2026-01-01',due_date:'2026-01-10',completed_at:'2026-01-09',rework_rounds:0},
  {status:'completed',planned_start:'2026-01-01',due_date:'2026-01-10',completed_at:'2026-01-12',rework_rounds:2},
  {status:'completed',completed_at:'2026-01-20',rework_rounds:0},
  {status:'in_progress',planned_start:'2026-02-01',due_date:'2026-03-15'},
  {status:'revision',planned_start:'2026-03-25',due_date:'2026-04-05'},
  {status:'scheduled',planned_start:'2026-03-20',due_date:'2026-04-02'},
  {status:'pending_review',created_at:'2026-01-01'},
  {status:'legacy_unrecorded',created_at:'2025-01-01'}
];
const delivery=metrics.designDelivery(designRows,{asOf:'2026-04-01',wipLimit:1});
assert.strictEqual(delivery.active,4,'未关闭设计需求计数错误');
assert.strictEqual(delivery.wip,2,'在制需求计数错误');
assert.strictEqual(delivery.wip_over_limit,1,'在制超限错误');
assert.strictEqual(delivery.overdue,1,'设计超期计数错误');
almost(delivery.on_time_rate,.5,'准时交付率错误');
almost(delivery.on_time_coverage,2/3,'准时交付日期覆盖率错误');
assert.strictEqual(delivery.median_cycle_days,9.5,'中位交付周期错误');
almost(delivery.cycle_coverage,2/3,'交付周期覆盖率错误');
almost(delivery.rework_rate,1/3,'返工率错误');
assert.strictEqual(delivery.rework_coverage,1,'新流程返工字段覆盖率错误');
assert.strictEqual(delivery.rework_rounds,2,'返工轮次错误');
assert.strictEqual(delivery.median_backlog_age_days,35.5,'积压中位时长错误');
assert.strictEqual(delivery.backlog_over_30_days,2,'超过30天积压计数错误');
const legacyRework=metrics.designDelivery([{status:'completed',source:'history_pool',rework_rounds:0,completed_at:'2026-01-03'}],{asOf:'2026-04-01'});
assert.strictEqual(legacyRework.rework_rate,null,'历史导入默认0被错误解释为零返工');
assert.strictEqual(legacyRework.rework_coverage,0,'历史导入返工覆盖率应为0');

const dashboardDir=path.resolve(__dirname,'..');
const context={};context.window=context;
vm.runInNewContext(fs.readFileSync(path.join(dashboardDir,'dashboard-seed.js'),'utf8'),context);
const seed=context.DASHBOARD_SEED;
assert(seed&&typeof seed==='object','外置种子未能加载');
for(const key of ['activities','customers','revenues','exposures'])assert(Array.isArray(seed[key])&&seed[key].length>0,`种子模块 ${key} 为空`);
const html=fs.readFileSync(path.join(dashboardDir,'index.html'),'utf8');
assert(html.includes('<script src="./dashboard-seed.js"></script>'),'主页面未加载外置种子');
assert(html.indexOf('./dashboard-seed.js')<html.indexOf('./metrics-core.js'),'种子与指标脚本加载顺序错误');
assert(!/<header class="dashboard-kpi-tier/.test(html),'KPI分层标题再次污染页面级header');
const app=fs.readFileSync(path.join(dashboardDir,'dashboard-app.js'),'utf8');
assert(/<div class="dashboard-kpi-tier-head">/.test(app),'动态KPI分层标题缺失');

console.log(JSON.stringify({ok:true,revenue:{day30:revenue30.amount,day60:revenue60.amount,day90:revenue90.amount,coverage:revenue30.sign_date_coverage},design:delivery,seed:{activities:seed.activities.length,customers:seed.customers.length,revenues:seed.revenues.length,exposures:seed.exposures.length}},null,2));
