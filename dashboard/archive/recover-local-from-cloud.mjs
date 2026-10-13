import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const here=dirname(fileURLToPath(import.meta.url));
const root=join(here,'..','..');
const cloudDir=join(root,'market-cloud');
const parts=join(cloudDir,'cloud-parts');
const cloud=readFileSync(join(cloudDir,'index.html'),'utf8');
const part=name=>readFileSync(join(parts,name),'utf8');
const cssPart=part('css.part'),headerPart=part('header.part'),loginPart=part('loginmask.part'),constsPart=part('consts.part'),loadPart=part('loadpersist.part'),bindPart=part('bindauth.part'),renderPart=part('renderall.part'),bootPart=part('boot.part'),localLoadPersist=part('local-loadpersist.search');
const localRender="const _renderAll = renderAll;\nrenderAll = function(){ _renderAll(); renderMeta(); applySnapshotMode(); initHorizontalScrollers(); if($('backup-modal')?.classList.contains('show')) renderBackups(); };";
const localBoot="load(); bind(); renderAll(); if($('a-year') && !$('a-year').value) $('a-year').value = '2026';";

function replaceExact(source,label,find,replace){
  const count=source.split(find).length-1;
  if(count!==1)throw new Error(`${label}: 命中 ${count} 次`);
  return source.replace(find,replace);
}

let local=cloud;
local=replaceExact(local,'reverse-boot',bootPart.replace(/\n$/,''),localBoot);
local=replaceExact(local,'reverse-render',renderPart.replace(/\n$/,''),localRender);
local=replaceExact(local,'reverse-bind','\n'+bindPart+'function bind(){','\nfunction bind(){');
local=replaceExact(local,'reverse-load',loadPart,localLoadPersist);
local=replaceExact(local,'reverse-guard-create','if(window.DASHBOARD_SNAPSHOT || window.DASHBOARD_CLOUD || !data) return false;','if(window.DASHBOARD_SNAPSHOT || !data) return false;');
local=replaceExact(local,'reverse-guard-write','function writeBackups(list){\n  if(window.DASHBOARD_SNAPSHOT || window.DASHBOARD_CLOUD) return;','function writeBackups(list){\n  if(window.DASHBOARD_SNAPSHOT) return;');
local=replaceExact(local,'reverse-guard-read','if(window.DASHBOARD_SNAPSHOT || window.DASHBOARD_CLOUD) return [];','if(window.DASHBOARD_SNAPSHOT) return [];');
local=replaceExact(local,'reverse-consts',constsPart+"const $ = (id) => document.getElementById(id);","const $ = (id) => document.getElementById(id);");
local=replaceExact(local,'reverse-login','</header>\n\n'+loginPart+'<main>','</header>\n\n<main>');
local=replaceExact(local,'reverse-header',headerPart.replace(/\n$/,''),'  <button class="toolbtn danger" id="btn-reset">重置初始数据</button>');
local=replaceExact(local,'reverse-css','.toast.show{opacity:1;transform:translateX(-50%) translateY(-4px);}\n'+cssPart,'.toast.show{opacity:1;transform:translateX(-50%) translateY(-4px);}\n');
local=replaceExact(local,'reverse-config','</style>\n<script src="./config.js"></script>\n</head>','</style>\n</head>');

let rebuilt=local;
rebuilt=replaceExact(rebuilt,'forward-config','</style>\n</head>','</style>\n<script src="./config.js"></script>\n</head>');
rebuilt=replaceExact(rebuilt,'forward-css','.toast.show{opacity:1;transform:translateX(-50%) translateY(-4px);}\n','.toast.show{opacity:1;transform:translateX(-50%) translateY(-4px);}\n'+cssPart);
rebuilt=replaceExact(rebuilt,'forward-header','  <button class="toolbtn danger" id="btn-reset">重置初始数据</button>',headerPart.replace(/\n$/,''));
rebuilt=replaceExact(rebuilt,'forward-login','</header>\n\n<main>','</header>\n\n'+loginPart+'<main>');
rebuilt=replaceExact(rebuilt,'forward-consts',"const $ = (id) => document.getElementById(id);",constsPart+"const $ = (id) => document.getElementById(id);");
rebuilt=replaceExact(rebuilt,'forward-guard-read','if(window.DASHBOARD_SNAPSHOT) return [];','if(window.DASHBOARD_SNAPSHOT || window.DASHBOARD_CLOUD) return [];');
rebuilt=replaceExact(rebuilt,'forward-guard-write','function writeBackups(list){\n  if(window.DASHBOARD_SNAPSHOT) return;','function writeBackups(list){\n  if(window.DASHBOARD_SNAPSHOT || window.DASHBOARD_CLOUD) return;');
rebuilt=replaceExact(rebuilt,'forward-guard-create','if(window.DASHBOARD_SNAPSHOT || !data) return false;','if(window.DASHBOARD_SNAPSHOT || window.DASHBOARD_CLOUD || !data) return false;');
rebuilt=replaceExact(rebuilt,'forward-load',localLoadPersist,loadPart);
rebuilt=replaceExact(rebuilt,'forward-bind','\nfunction bind(){','\n'+bindPart+'function bind(){');
rebuilt=replaceExact(rebuilt,'forward-render',localRender,renderPart.replace(/\n$/,''));
rebuilt=replaceExact(rebuilt,'forward-boot',localBoot,bootPart.replace(/\n$/,''));
if(rebuilt!==cloud)throw new Error('正向重建与完整云端文件不一致');

const output='/private/tmp/dashboard-index-recovered.html';
writeFileSync(output,local);
const sha=value=>createHash('sha256').update(value).digest('hex');
console.log(JSON.stringify({ok:true,output,localBytes:Buffer.byteLength(local),cloudBytes:Buffer.byteLength(cloud),localSha256:sha(local),cloudSha256:sha(cloud),version:(local.match(/version-badge">([^<]+)/)||[])[1]||''},null,2));
