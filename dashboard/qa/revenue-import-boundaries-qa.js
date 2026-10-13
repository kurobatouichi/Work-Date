const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const nodes = new Map();
function node(id) {
  if (!nodes.has(id)) nodes.set(id, {value:'', innerHTML:'保存', textContent:'', dataset:{},
    disabled:false, classList:{add(){},remove(){},toggle(){},contains(){return false;}},
    setAttribute(){}, removeAttribute(){}});
  return nodes.get(id);
}
const context = vm.createContext({window:{}, document:{getElementById:node,querySelector:()=>null},
  console, localStorage:{getItem:()=>null,setItem(){}}, setTimeout(){},clearTimeout(){},
  requestAnimationFrame:callback=>callback(), confirm:()=>true, alert(){}});
const source=require('./source-loader').readApp();
vm.runInContext(source.slice(0,source.lastIndexOf('\nload(); bind();')),context);
const run=script=>vm.runInContext(script,context);
run(`window.fixture={meta:{},channels:{tier1:[],tier2:[],tier4:[]},activities:[],leads:[],
  customers:[{id:'C1',name:'测试客户一'},{id:'C2',name:'测试客户二'}],
  revenues:[{customer:'C1',month:'2026-01',amount:99}],exposures:[],exposure_channels:[]};
  toast=message=>window.notice=message;renderAll=()=>{};createBackupFromData=()=>{};
  resolveRevenueCustomer=()=> 'C1';persist=async()=>{};`);
function reset() {run('state.data=clone(window.fixture);normalizeData();clearAggCache();window.notice="";persist=async()=>{};');}
function build(month,amount) {
  context.inputRow=['测试客户一',month,amount];
  return run('IMPORT_REGISTRY.revenue.build(inputRow,{customer:0,month:1,amount:2},0)');
}

(async()=>{
  reset();
  for (const blank of ['', '   ', '\t']) {
    assert.equal(build('2026-01',blank).ok,false,'空白金额不得变成可导入的零金额');
  }
  assert.equal(build('2026-01','0').obj.amount,0,'明确填写的零可导入');
  assert.equal(build('2026-01','-25.5').obj.amount,-25.5,'保留负数调整');
  assert.equal(build('2026/1','1,234.50').obj.amount,1234.5,'保留日期与千分位兼容');
  for(const month of ['2026-1','2026.1','2026年1月','2026/1']){
    assert.equal(build(month,'100').obj.month,'2026-01','月份字符串不经过时区换算');
  }
  for (const month of ['2026-00','2026-13','2026/13','2026年13月']) {
    assert.equal(build(month,'100').ok,false,'非法月份不得入库');
  }
  for (const amount of ['Infinity','1e309','1e308']) {
    assert.equal(build('2026-01',amount).ok,false,'非有限或舍入后溢出的金额不得入库');
  }
  const before=run('JSON.stringify(state.data.revenues)');
  assert.throws(()=>run(`IMPORT_REGISTRY.revenue.commit([
    {customer:'C1',month:'2026-01',amount:1e306},
    {customer:'C1',month:'2026-01',amount:1e306}])`),/金额|范围/,'批次累加溢出必须拒绝');
  assert.equal(run('JSON.stringify(state.data.revenues)'),before,'合并校验失败不改变旧营业额');

  reset();
  run(`state.importState={kind:'revenue',file:'fixture.csv',fileHash:'fixture',monthOverride:'',
    okCount:1,failCount:0,rows:[{ok:true,obj:{customer:'C1',month:'2026-01',amount:4}}],
    def:{commit:()=>{state.data.revenues[0].amount=4;throw new Error('模拟写入失败');},successMsg:()=>''}};`);
  await run('commitImport()');
  assert.equal(run('state.data.revenues[0].amount'),99,'提交过程异常要撤销部分改动');
  assert.equal(run('state.importState!=null'),true,'失败保留校对上下文');
  assert.match(context.window.notice,/模拟写入失败/);

  reset();node('r-month').value='2026-13';node('r-amount').value='10';
  await run('saveRevenue()');
  assert.equal(run('state.data.revenues.length'),1,'录入非法月份不新建记录');
  node('r-month').value='2026-01';node('r-amount').value='1e308';
  await run('saveRevenue()');
  assert.equal(run('state.data.revenues[0].amount'),99,'舍入溢出不能覆盖旧金额');
  node('r-amount').value='42';run('persist=async()=>{throw new Error("模拟保存失败");};');
  await run('saveRevenue()');
  assert.equal(run('state.data.revenues[0].amount'),99,'保存失败回滚旧金额');
  assert.equal(node('r-amount').value,'42','保存失败保留输入');
  assert.equal(node('r-save').disabled,false,'保存失败后按钮可重试');
  run('persist=async()=>{};');node('r-amount').value='0';
  await run('saveRevenue()');
  assert.equal(run('state.data.revenues[0].amount'),0,'明确的零可保存');
  assert.equal(node('r-amount').value,'','成功保存清空金额输入');
  console.log('PASS: blank amounts, valid zero/negative, month boundaries, rounding/merge overflow, atomic import and revenue-save rollback');
})().catch(error=>{console.error(error);process.exitCode=1;});
