#!/usr/bin/env node
// 构建脚本:把本地版 dashboard/index.html + dashboard-app.js
// 注入云端登录/读写逻辑,生成 market-cloud 交付文件。
// 设计原则:锚点替换(不依赖行号)+ 每处命中断言 + 自检。任何一处不匹配立即报错,绝不产出坏文件。
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dir, '..');
const SRC = join(ROOT, 'dashboard', 'index.html');
const SRC_APP = join(ROOT, 'dashboard', 'dashboard-app.js');
const OUT = process.env.CLOUD_OUT || join(__dir, 'index.html');
const OUT_APP = process.env.CLOUD_APP_OUT || join(__dir, 'dashboard-app.js');
const PARTS = join(__dir, 'cloud-parts');

const part = (name) => readFileSync(join(PARTS, name), 'utf8');

let html = readFileSync(SRC, 'utf8');
let app = readFileSync(SRC_APP, 'utf8');
const steps = [];

// 工具:分别在 HTML 和主应用脚本中替换，并断言命中 exactly n 次。
function subIn(target, label, find, replace, expect = 1) {
  const source = target === 'html' ? html : app;
  const count = source.split(find).length - 1;
  if (count !== expect) {
    throw new Error(`[${label}] ${target} 锚点命中 ${count} 次,期望 ${expect}。本地版可能改动了该处,请同步更新 build-cloud.mjs。`);
  }
  const next = source.split(find).join(replace);
  if (target === 'html') html = next;
  else app = next;
  steps.push(`${label}: OK (${target}, ${count})`);
}
const sub = (label, find, replace, expect = 1) => subIn('html', label, find, replace, expect);
const subApp = (label, find, replace, expect = 1) => subIn('app', label, find, replace, expect);

// 云端必须固定走同源代理；本地版仍保留自定义渠道能力。
sub('cloud-ai-proxy', "window.MARKET_AI_PROXY_CONFIG = {enabled:true,force:false,baseUrl:'/api/opencode/v1'};",
    "window.MARKET_AI_PROXY_CONFIG = {enabled:true,force:true,baseUrl:'/api/opencode/v1'};");

// 读取片段
const cssPart = part('css.part');          // .cloud-user / .auth-mask 等样式
const headerPart = part('header.part');    // 云端账号折叠菜单
const loginPart = part('loginmask.part');  // 登录遮罩
const constsPart = part('consts.part');    // 云端常量
const loadPart = part('loadpersist.part'); // 云端函数 + load + persist
const bindPart = part('bindauth.part');    // cloudBindAuth
const renderPart = part('renderall.part'); // applyCloudMode + renderAll 包装
const bootPart = part('boot.part');        // boot() 启动入口

// 1. config.js 引入。以唯一的 </head> 为锚点，避免新增主题样式块时构建失效。
sub('config-script', '</head>', '<script src="./config.js"></script>\n</head>');

// 2. 登录/云端用户样式。本地核心样式已外置，云端专用部分保持小型内嵌，不污染本地样式文件。
sub('css', '</head>', `<style>\n${cssPart}</style>\n</head>`);

// 3. 系统工具:用云端账号折叠菜单替换本地重置按钮
sub('header', '  <button class="toolbtn danger" id="btn-reset">重置初始数据</button>',
    headerPart.replace(/\n$/, ''));

// 云端不提供“重置初始数据”，本地事件绑定需允许该按钮不存在。
subApp('guard-reset-bind', "$('btn-snapshot').onclick=snapshotHTML; $('btn-reset').onclick=resetSeed;",
    "$('btn-snapshot').onclick=snapshotHTML; if($('btn-reset')) $('btn-reset').onclick=resetSeed;");

// 4. 登录遮罩(header 与 main 之间)，保留主内容锚点供 Skip Link 使用。
sub('login-mask', '</header>\n\n<main id="main-content" tabindex="-1">', '</header>\n\n' + loginPart + '<main id="main-content" tabindex="-1">');

// 5. 云端常量
subApp('consts', "const $ = (id) => document.getElementById(id);",
    constsPart + "const $ = (id) => document.getElementById(id);");

// 6. seed/备份守卫:云端模式禁用本地 seed/备份分支
const backupSource=readFileSync(join(ROOT,'dashboard','backup-storage.js'),'utf8');
if(!backupSource.includes('if(window.DASHBOARD_SNAPSHOT || window.DASHBOARD_CLOUD) return [];')||!backupSource.includes('if(window.DASHBOARD_SNAPSHOT || window.DASHBOARD_CLOUD || !data) return false;'))throw new Error('备份模块缺少云端隔离守卫');
steps.push('backup-module-cloud-guards: OK');

// 7. load + persist 整块替换为 云端函数 + 云端版 load + persist
const storageStart = '// CLOUD_STORAGE_START';
const storageEnd = '// CLOUD_STORAGE_END';
for (const marker of [storageStart, storageEnd]) {
  if (app.split(marker).length !== 2) throw new Error(`存储构建标记必须唯一: ${marker}`);
}
const start = app.indexOf(storageStart), end = app.indexOf(storageEnd);
if (end <= start) throw new Error('存储构建标记顺序错误');
subApp('load-persist', app.slice(start, end + storageEnd.length), loadPart);

// 8. cloudBindAuth(插在 bind() 之前)
subApp('bind-auth', '\nfunction bind(){', '\n' + bindPart + 'function bind(){');

// 9. applyCloudMode + renderAll 包装
subApp('render-all',
  "const _renderAll = renderAll;\nrenderAll = function(){ _renderAll(); renderMeta(); applySnapshotMode(); enhanceAllDataTableHeaders(); initHorizontalScrollers(); if($('backup-modal')?.classList.contains('show')) renderBackups(); };",
  renderPart.replace(/\n$/, ''));

// 10. 启动入口 -> boot()
subApp('boot',
  "load(); bind(); renderAll();\n// Dynamic event, exposure and design tables are replaced by their renderers;\n// observe only for new tables and attach the same direct-header interaction.\nconst tableHeaderObserver = new MutationObserver(()=>{\n  if(tableHeaderObserver._queued) return;\n  tableHeaderObserver._queued = true;\n  requestAnimationFrame(()=>{ tableHeaderObserver._queued=false; enhanceAllDataTableHeaders(); });\n});\ntableHeaderObserver.observe(document.getElementById('main-content') || document.body,{childList:true,subtree:true});\nif($('a-year') && !$('a-year').value) $('a-year').value = '2026';",
  bootPart.replace(/\n$/, ''));

writeFileSync(OUT, html);
writeFileSync(OUT_APP, app);
console.log('注入完成:');
steps.forEach(s => console.log('  - ' + s));
console.log('已写出: ' + OUT);
console.log('已写出: ' + OUT_APP);
