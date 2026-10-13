const assert=require('assert');
const fs=require('fs');
const path=require('path');

const root=path.resolve(__dirname,'..');
const reminder=require(path.join(root,'event-reminder.js'));
const today='2026-08-27';
const events=[
  {id:'today',name:'今天开始',start_date:'2026-08-27',status:'筹备中'},
  {id:'boundary',name:'第七天开始',start_date:'2026-09-03',status:'已收集'},
  {id:'after',name:'第八天开始',start_date:'2026-09-04',status:'待评估'},
  {id:'past',name:'已经开始',start_date:'2026-08-26',status:'执行中'},
  {id:'cancelled',name:'已取消',start_date:'2026-08-30',status:'已取消'},
  {id:'declined',name:'不参与',start_date:'2026-08-31',status:'不参与'},
  {id:'completed',name:'已完成',start_date:'2026-09-01',status:'已完成'},
  {id:'archived',name:'已归档',start_date:'2026-09-02',status:'已收集',archived:true},
  {id:'invalid',name:'日期无效',start_date:'2026-02-30',status:'已收集'}
];

const summary=reminder.snapshot(events,{today,days:7});
assert.strictEqual(summary.endDate,'2026-09-03','七天窗口结束日期错误');
assert.deepStrictEqual(summary.items.map(item=>item.id),['today','boundary'],'临期活动边界或状态排除错误');
assert.strictEqual(summary.count,2,'临期活动数量错误');
assert.strictEqual(summary.nearestDate,today,'最近活动日期错误');
assert.strictEqual(reminder.addDays('2026-12-29',7),'2027-01-05','跨年日期计算错误');
assert.strictEqual(reminder.dateKey('2026-02-30'),'','无效日期未被排除');

const appleUi=fs.readFileSync(path.join(root,'apple-ui.js'),'utf8');
const css=fs.readFileSync(path.join(root,'styles/layout/apple-shell.css'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert(appleUi.includes('renderEventReminderBadge()'),'导航提醒未接入界面刷新');
assert(appleUi.includes('data.event_library'),'导航提醒未读取活动库数据');
assert(css.includes('.apple-nav-reminder[hidden]'),'无提醒时缺少隐藏样式');
assert(html.includes('<script src="./event-reminder.js"></script>'),'提醒模块未加载');

console.log(JSON.stringify({count:summary.count,range:[summary.today,summary.endDate],ids:summary.items.map(item=>item.id),checks:'passed'},null,2));
