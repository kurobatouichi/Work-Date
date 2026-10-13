const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const nodes = new Map();
function node(id) {
  if (!nodes.has(id)) nodes.set(id, {id, innerHTML: '', value: '', disabled: false,
    classList: {toggle() {}}, closest: () => null, querySelectorAll: () => []});
  return nodes.get(id);
}
const context = vm.createContext({window: {}, document: {getElementById: node},
  localStorage: {getItem: () => null}, console, setTimeout() {}, clearTimeout() {}});
const source = require('./source-loader').readApp();
vm.runInContext(source.slice(0, source.lastIndexOf('\nload(); bind();')), context);
const run = script => vm.runInContext(script, context);
run(`state.data={meta:{},channels:{tier1:[{id:'P',name:'媒体',order:1}],tier2:[],tier4:[]},
  activities:[],leads:[],customers:[],revenues:[],exposures:[],ad_delivery_daily:[]};
  Object.assign(state.filters,{rangeMode:'custom',rangeStart:'2026-05',rangeEnd:'2026-06',tier1:'P'});
  Object.assign(state.valueUi,{rangeMode:'custom',rangeStart:'2025-01',rangeEnd:'2025-12',tier1:'all'});
  clearAggCache();renderFilters();`);
assert.match(node('value-scope').innerHTML, /2025-01 至 2025-12/, '范围标签使用价值表独立范围');
assert.doesNotMatch(node('value-scope').innerHTML, /2026-05 至 2026-06|媒体/, '不冒用顶部的范围和渠道');
assert.match(node('value-scope').innerHTML, /全部渠道/);
assert.deepEqual(Array.from(run("[...rangePresetOptionsHtml().matchAll(/value=\"([^\"]+)\"/g)].map(match=>match[1])")),
  ['year', 'previous_year', 'custom'], '保持用户要求的三个时间选项');
assert.equal(run("resolvedRangeState({rangeMode:'previous_year'}).start"), `${new Date().getFullYear()-1}-01`);
assert.equal(run("resolvedRangeState({rangeMode:'custom',rangeStart:'2026-12',rangeEnd:'2026-01'}).start"), '2026-01');
assert.equal(run("resolvedRangeState({rangeMode:'custom',rangeStart:'2026-13',rangeEnd:''}).start"), '');
run('var rangeScans=0;const originalRangeAnchor=rangeAnchorMonth;rangeAnchorMonth=(...args)=>{rangeScans++;return originalRangeAnchor(...args);};');
for (let i = 0; i < 20; i++) run('resolvedRangeState(state.filters)');
assert.equal(run('rangeScans'), 0, '解析范围不再扫描整个数据集');
console.log('PASS: independent scope label, channel scope, three presets, month boundaries and constant-cost range resolution');
