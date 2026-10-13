const assert=require('assert');
const fs=require('fs');
const path=require('path');
const {assertSourcesShareVersion}=require('./qa-contract');

const root=path.resolve(__dirname,'../..');
const dashboard=path.join(root,'dashboard');
const cloud=path.join(root,'market-cloud');
const read=file=>fs.readFileSync(file,'utf8');
const schema=read(path.join(cloud,'supabase-schema.sql'));
const localHtml=read(path.join(dashboard,'index.html'));
const cloudHtml=read(path.join(cloud,'index.html'));
const localCss=read(path.join(dashboard,'styles/views/core-workspaces.css'))+read(path.join(dashboard,'styles/tokens/theme.css'));
const cloudApp=read(path.join(cloud,'dashboard-app.js'));
const designJs=read(path.join(dashboard,'design-requests.js'));
const designCss=read(path.join(dashboard,'styles/views/design-requests.css'));
const actionCenter=read(path.join(dashboard,'action-center.js'));
const cloudConsts=read(path.join(cloud,'cloud-parts/consts.part'));
const cloudLoad=read(path.join(cloud,'cloud-parts/loadpersist.part'));
const cloudHeader=read(path.join(cloud,'cloud-parts/header.part'));

assert(schema.includes("role in ('admin','editor','reviewer','viewer')"),'云端四类角色未进入数据库约束');
assert(schema.includes('dashboard_current_access()'),'缺少当前账号权限RPC');
assert(schema.includes('claim_first_dashboard_admin()'),'缺少首位管理员安全初始化');
assert(schema.includes('set_dashboard_member(target_email text,target_role text'),'缺少成员权限管理RPC');
assert(schema.includes('至少保留一名启用中的管理员'),'未保护最后一名管理员');
assert(schema.includes("array['admin','editor','reviewer']"),'审核角色没有设计需求更新权限');
assert(schema.includes("array['admin','editor']"),'经营数据写入未限制到管理员或编辑');
assert(schema.includes('grant execute on function public.submit_design_request(jsonb) to anon, authenticated'),'公开设计下单RPC被权限改造破坏');
assert(schema.includes("'P2',\n    v_department"),'公开下单仍应由后台默认P2优先级');

assert(cloudConsts.includes('window.DashboardAccess'),'云端未暴露统一权限能力');
assert(cloudLoad.includes("!cloudCan('edit_dashboard')"),'云端保存未做前端写入拦截');
assert(cloudLoad.includes('temporary editor compatibility mode'),'旧数据库未提供兼容迁移提示');
assert(cloudHeader.includes('成员与权限')&&cloudHeader.includes('cloud-member-role'),'管理员成员界面缺失');
assert(cloudApp.includes('dashboard_current_access')&&cloudHtml.includes('cloud-members-modal'),'云端构建未注入角色逻辑');

assert(designJs.includes("accessCan('review_design')"),'设计审核没有绑定角色权限');
assert(designJs.includes("accessCan('create_design')"),'设计新增和导入没有绑定角色权限');
assert(designJs.includes("accessCan('delete_design')")&&schema.includes("for delete to authenticated using (public.dashboard_has_role(array['admin']))"),'设计需求删除未限制到管理员');
assert(designJs.includes("method:'DELETE'")&&designJs.includes("'Prefer':'return=representation'"),'设计需求云端删除未校验真实返回');
assert(designJs.includes('median_cycle_days')&&designJs.includes('on_time_rate')&&designJs.includes('rework_rate'),'设计交付指标未进入需求池');
assert(designJs.includes('dr-wip-limit')&&designCss.includes('.dr-wip-limit'),'WIP上限交互缺失');
assert((designJs.match(/class="dr-kpi/g)||[]).length>=8,'设计需求池未形成8项交付记分卡');
assert(actionCenter.includes('ACT-design-wip-overload')&&actionCenter.includes('designDelivery'),'WIP超限未进入经营行动中心');

const version=assertSourcesShareVersion([path.join(dashboard,'index.html'),path.join(cloud,'index.html')]);
assert(/--text-body:\s*14px/.test(localCss)&&/--control-height:\s*(40|42)px/.test(localCss),'全站字体或控件规范覆盖缺失');
assert(!/<header class="dashboard-kpi-tier/.test(localHtml),'首页功能栏回归风险仍存在');
assert(localHtml.includes('<script src="./dashboard-seed.js"></script>')&&localHtml.includes('<script src="./metrics-core.js"></script>'),'数据种子或指标层仍嵌在主页面');

const dollarBlocks=(schema.match(/\$\$/g)||[]).length;
assert(dollarBlocks%2===0&&dollarBlocks>=12,'SQL函数块边界不完整');

console.log(JSON.stringify({ok:true,version,roles:['admin','editor','reviewer','viewer'],designKpis:8,sqlDollarBlocks:dollarBlocks,cloudAccessInjected:true,sidebarRegressionGuard:true,designDeleteRole:'admin'},null,2));
