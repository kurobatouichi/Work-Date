#!/usr/bin/env node
const fs=require('fs');
const path=require('path');
const assert=require('assert');
if(process.env.NODE_PATH)require('module').Module._initPaths();
const {chromium}=require('./qa-browser');

const cloudPage=path.resolve(__dirname,'..','..','market-cloud','index.html');
const schema=fs.readFileSync(path.resolve(__dirname,'..','..','market-cloud','supabase-schema.sql'),'utf8');
const USER_A='00000000-0000-4000-8000-0000000000a1';
const USER_B='00000000-0000-4000-8000-0000000000b2';

assert(schema.includes('create table if not exists public.dashboard_ai_configs'),'缺少 AI 配置表');
assert(schema.includes('using (user_id=auth.uid())'),'AI 配置缺少按账号隔离的 RLS');

(async()=>{
  const browser=await chromium.launch(),errors=[],requests=[];
  let cloudState=null,updatedAt='2026-08-11T01:00:00.000Z';
  const configs=new Map();
  const attach=async(page,userId)=>{
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.route(/https:\/\/[^/]+\.supabase\.co\/.*/,async route=>{
      const request=route.request(),url=new URL(request.url()),pathname=url.pathname,method=request.method(),headers=request.headers();
      const json=(status,body)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
      if(pathname==='/rest/v1/rpc/dashboard_current_access'&&method==='POST')return json(200,{role:'viewer',display_name:'QA Viewer',permissions:['view']});
      if(pathname==='/rest/v1/dashboard_state'&&method==='GET')return json(200,cloudState?[{data:cloudState,updated_at:updatedAt}]:[]);
      if(pathname==='/rest/v1/dashboard_state'&&method==='POST'){cloudState=JSON.parse(request.postData()||'{}').data||{};return json(201,[{data:cloudState,updated_at:updatedAt}]);}
      if(pathname==='/rest/v1/dashboard_state'&&method==='PATCH'){cloudState=JSON.parse(request.postData()||'{}').data||cloudState;updatedAt='2026-08-11T01:01:00.000Z';return json(200,[{updated_at:updatedAt}]);}
      if(pathname==='/rest/v1/dashboard_ai_configs'&&method==='GET'){
        const row=configs.get(userId);requests.push({userId,method,path:pathname,authorization:headers.authorization});return json(200,row?[row]:[]);
      }
      if(pathname==='/rest/v1/dashboard_ai_configs'&&method==='POST'){
        const body=JSON.parse(request.postData()||'{}');assert.strictEqual(body.user_id,userId,'客户端试图写入其他账号配置');
        const row={config:body.config,updated_at:'2026-08-11T02:00:00.000Z'};configs.set(userId,row);requests.push({userId,method,path:pathname,authorization:headers.authorization,prefer:headers.prefer});return json(201,[row]);
      }
      if(pathname.startsWith('/rest/v1/dashboard_'))return json(200,[]);
      return json(200,[]);
    });
    await page.addInitScript(({userId})=>{localStorage.clear();sessionStorage.clear();localStorage.setItem('marketing-dashboard-cloud-session-v1',JSON.stringify({access_token:`qa-${userId}`,refresh_token:'qa-refresh',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:userId,email:`${userId.slice(-2)}@example.com`}}));},{userId});
    await page.goto(`file://${cloudPage}`);
    await page.waitForFunction(()=>window.DASHBOARD_CLOUD&&window.eventAiImportTest?.loadCloudConfig&&document.getElementById('event-ai-security'));
  };

  configs.set(USER_A,{config:{baseUrl:'/api/opencode/v1',apiKey:'qa-only-viewer',availableModels:['qa-model'],dashboardModel:'qa-model',verifiedAt:''},updated_at:'2026-10-11T00:00:00Z'});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});await attach(page,USER_A);await page.waitForFunction(()=>window.DashboardAccess&&!DashboardAccess.can('edit_dashboard')&&eventAiImportTest.readConfig('all').apiKey==='qa-only-viewer');
  await page.locator('#ai-workbench-open').click();await page.waitForSelector('#view-ai-console.active');
  const before=await page.evaluate(()=>({canEdit:DashboardAccess.can('edit_dashboard'),saveDisabled:document.getElementById('event-ai-save').disabled,testDisabled:document.getElementById('event-ai-refresh').disabled,verified:eventAiImportTest.readConfig('all').verifiedAt}));
  await page.evaluate(()=>window.__EVENT_AI_MOCK_FETCH=async()=>new Response(JSON.stringify({data:[{id:'qa-model'}]}),{status:200}));await page.locator('#event-ai-refresh').click();await page.waitForFunction(()=>!document.getElementById('event-ai-refresh').disabled);
  const after=await page.evaluate(()=>({canEdit:DashboardAccess.can('edit_dashboard'),saveDisabled:document.getElementById('event-ai-save').disabled,verified:eventAiImportTest.readConfig('all').verifiedAt,status:document.getElementById('event-ai-primary-state').textContent}));
  const out=path.join(__dirname,'global-cloud-viewer');fs.mkdirSync(out,{recursive:true});await page.screenshot({path:path.join(out,'viewer-ai-verification.png'),fullPage:true});
  const report={completed:true,productionWrites:false,mockedAccountRole:'viewer',before,after,cloudConfigPostCount:requests.filter(x=>x.method==='POST').length,errors};fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify(report));
})().catch(error=>{console.error(error);process.exitCode=1;});
