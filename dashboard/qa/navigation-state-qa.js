const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const app = require('./source-loader').readApp();
const ui = fs.readFileSync(path.join(__dirname, '../apple-ui.js'), 'utf8');
const handlers = new Map();
const element = (id, active = false) => ({
  id, dataset: {}, textContent: '', isView: true,
  attributes: {},
  setAttribute(name, value) { this.attributes[name] = value; },
  removeAttribute(name) { delete this.attributes[name]; },
  classList: {
    contains: name => (name === 'view' && nodes.get(id)?.isView !== false) || (name === 'active' && active),
    toggle(name, value) { if (name === 'active') active = value; }
  }
});
const views = ['dash', 'entry-lead', 'entry-act', 'ad-monitor'].map(name => element('view-' + name, name === 'dash'));
const buttons = ['dash', 'entry-lead', 'entry-act'].map(name => Object.assign(element('', name === 'dash'), {dataset: {view: name, baseUiLabel: name === 'dash' ? '市场看板' : name === 'entry-act' ? '市场渠道' : '市场线索'}}));
const nodes = new Map(views.map(view => [view.id, view]));
nodes.set('tabbar', {dataset: {}, querySelectorAll: () => buttons, addEventListener() {}});
nodes.set('apple-global-search', {value: '', placeholder: ''});
const document = {
  scrollingElement: {scrollTop: 100}, documentElement: {scrollTop: 100}, body: {scrollTop: 100},
  getElementById: id => nodes.get(id),
  querySelector: selector => selector === '.view.active' ? views.find(view => view.isView && view.classList.contains('active')) : null,
  querySelectorAll: selector => selector === '.view' ? views.filter(view=>view.isView) : [],
  addEventListener(name, handler) { handlers.set('document:' + name, handler); },
  dispatchEvent(event) { handlers.get('document:' + event.type)?.(event); }
};
const location = {hash: '#view=dash', pathname: '/index.html', search: ''};
const transitions = [];
const history = Object.fromEntries(['replaceState', 'pushState'].map(method => [method, (_state, _title, url) => {
  transitions.push({method, url}); location.hash = url.slice(url.indexOf('#'));
}]));
const window = {addEventListener(name, handler) { handlers.set('window:' + name, handler); }, setTimeout(callback) { callback(); }};
const context = vm.createContext({window, document, location, history, URLSearchParams,
  console, localStorage: {getItem() { return null; }}, setTimeout() {}, clearTimeout() {},
  requestAnimationFrame: callback => callback(), CustomEvent: class {constructor(type, options) {this.type = type; this.detail = options.detail;}}
});
vm.runInContext(app.slice(0, app.lastIndexOf('\nload(); bind();')), context);
context.byId = id => nodes.get(id);
context.activeView = () => document.querySelector('.view.active')?.id.replace('view-', '') || 'dash';
context.showView = vm.runInContext('showView', context);
window.showView = context.showView;
for (const name of ['applyTableFreezes', 'renderLeadList']) context[name] = () => {};
window.DashboardAdMonitor = {render() {}};
vm.runInContext(ui.slice(ui.indexOf('  function installViewDeepLinks(){'), ui.indexOf('  function renderAppleUI(){')), context);
vm.runInContext('installViewDeepLinks()', context);

context.showView('entry-lead');
assert.equal(location.hash, '#view=entry-lead', '程序化跳转也同步网址');
assert.equal(nodes.get('apple-global-search').placeholder, '搜索市场线索数据', '搜索提示跟随当前页面');
context.showView('ad-monitor');
assert.equal(location.hash, '#view=ad-monitor', '没有一级导航按钮的广告监测也能深链接');
assert.equal(context.activeView(), 'ad-monitor');
assert.equal(buttons.find(button=>button.dataset.view==='entry-act').attributes['aria-current'], 'page', '广告监测保留所属导航上下文');
assert.equal(buttons.find(button=>button.dataset.view==='entry-lead').attributes['aria-current'], undefined, '离开的导航不再被标记为当前页');
assert.equal(context.showView('missing-view'), false, '非法页面不会清空当前页面');
assert.equal(context.activeView(), 'ad-monitor');
location.hash = '#view=entry-lead';
handlers.get('window:popstate')();
assert.equal(context.activeView(), 'entry-lead', '浏览器返回恢复正确页面');
const count = transitions.length;
handlers.get('window:hashchange')();
assert.equal(transitions.length, count, '重复历史事件不新增导航记录');
location.hash = '#view=missing-view';
handlers.get('window:hashchange')();
assert.equal(location.hash, '#view=entry-lead', '非法深链接回到当前有效页面');
const monitor=nodes.get('view-ad-monitor');
monitor.isView=false;monitor.dataset.entryWorkspacePanel='monitor';
window.setEntryWorkspaceMode=(view,mode)=>{nodes.get('view-'+view).dataset.entryWorkspaceMode=mode;};
assert.equal(context.showView('ad-monitor'),true,'运行时变成内嵌标签页后仍可跳转');
assert.equal(context.activeView(),'entry-act','内嵌监控的父页面保持显示');
assert.equal(location.hash,'#view=entry-act');
assert.equal(nodes.get('view-entry-act').dataset.entryWorkspaceMode,'monitor');
context.showView('dash');
location.hash='#view=ad-monitor';
handlers.get('window:popstate')();
assert.equal(context.activeView(),'entry-act','旧监控网址恢复到父页面');
assert.equal(location.hash,'#view=entry-act','旧监控网址归一化');
assert.equal(transitions.at(-1).method,'replaceState','归一化旧监控网址不增加返回循环');
assert.equal(nodes.get('view-entry-act').dataset.entryWorkspaceMode,'monitor');
assert.equal(vm.runInContext("n('Infinity')", context), null, '非有限数不进入经营数据');
assert.equal(vm.runInContext("n('  ')", context), null, '空白金额保持缺失');
assert.equal(vm.runInContext("n('0')", context), 0, '零金额仍是有效记录');
console.log('PASS: programmatic navigation, standalone and nested monitor, search context, back/forward, invalid routes and numeric boundaries');
