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
      if(pathname==='/rest/v1/rpc/dashboard_current_access'&&method==='POST')return json(200,{role:'admin',display_name:'QA Admin',permissions:['view','edit_dashboard','manage_members']});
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

  const first=await browser.newPage({viewport:{width:1282,height:900}});await attach(first,USER_A);
  await first.evaluate(()=>{eventAiImportTest.openConfig('connection');const put=(id,value)=>{const el=document.getElementById(id);if(el.tagName==='SELECT'&&![...el.options].some(option=>option.value===value))el.add(new Option(value,value));el.value=value;};put('event-ai-base-url','/api/opencode/v1');put('event-ai-key','qa-secret-a');put('event-ai-model','qa-primary');put('event-ai-dashboard-model','qa-primary');put('event-ai-exposure-model','qa-primary');put('event-ai-workbench-model','qa-primary');put('event-ai-promotion-model','qa-promotion');put('event-ai-promotion-fallback-model','qa-promotion-backup');put('event-ai-promotion-depth','deep');put('event-ai-promotion-project-prompt','账号A项目复盘提示词');put('event-ai-promotion-channel-prompt','账号A单渠道提示词');document.getElementById('event-ai-key').dispatchEvent(new Event('input',{bubbles:true}));});
  await first.click('#event-ai-done');
  await first.waitForFunction(()=>document.getElementById('event-ai-status')?.textContent.includes('已保存到云端'));
  const firstResult=await first.evaluate(()=>({key:eventAiImportTest.readConfig('all').apiKey,security:document.getElementById('event-ai-security').textContent,rememberHidden:document.getElementById('event-ai-remember-row').hidden,localSecret:localStorage.getItem('event-ai-config-local-v1'),sessionSecret:sessionStorage.getItem('event-ai-config-session-v1'),closed:!document.getElementById('view-ai-console').classList.contains('active')}));

  const second=await browser.newPage({viewport:{width:1282,height:900}});await attach(second,USER_A);
  await second.waitForFunction(()=>window.eventAiImportTest.readConfig('all').apiKey==='qa-secret-a');
  const secondResult=await second.evaluate(()=>({key:eventAiImportTest.readConfig('all').apiKey,model:eventAiImportTest.readConfig('all').dashboardModel,security:document.getElementById('event-ai-security').textContent,promotion:eventAiImportTest.readConfig('promotion')}));

  const other=await browser.newPage({viewport:{width:1282,height:900}});await attach(other,USER_B);
  await other.waitForFunction(()=>document.getElementById('event-ai-security')?.textContent.includes('当前账号还没有云端'));
  const otherResult=await other.evaluate(()=>({key:eventAiImportTest.readConfig('all').apiKey,security:document.getElementById('event-ai-security').textContent,promotion:eventAiImportTest.readConfig('promotion')}));

  assert.strictEqual(firstResult.key,'qa-secret-a');assert(firstResult.security.includes('其他电脑'));assert.strictEqual(firstResult.rememberHidden,true);assert.strictEqual(firstResult.localSecret,null);assert.strictEqual(firstResult.sessionSecret,null);assert.strictEqual(firstResult.closed,true);
  assert.deepStrictEqual({key:secondResult.key,model:secondResult.model},{key:'qa-secret-a',model:'qa-primary'},'同一账号未跨浏览器同步');
  assert.strictEqual(otherResult.key,'','其他账号读取到了不属于自己的 API Key');assert.equal(secondResult.promotion.model,'qa-promotion');assert.equal(secondResult.promotion.fallbackModel,'qa-promotion-backup');assert.equal(secondResult.promotion.promotionDepth,'deep');assert.equal(secondResult.promotion.promotionProjectPrompt,'账号A项目复盘提示词');assert.equal(secondResult.promotion.promotionChannelPrompt,'账号A单渠道提示词');assert.notEqual(otherResult.promotion.promotionProjectPrompt,'账号A项目复盘提示词');assert.notEqual(otherResult.promotion.model,'qa-promotion');
  assert(requests.some(item=>item.method==='POST'&&item.userId===USER_A&&item.authorization===`Bearer qa-${USER_A}`&&item.prefer?.includes('merge-duplicates')),'云端保存请求缺少鉴权或 upsert');
  const relevantErrors=errors.filter(message=>!message.includes('Failed to load resource'));
  assert.deepStrictEqual(relevantErrors,[],`浏览器错误：${relevantErrors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,version:await first.locator('.apple-version-badge').textContent(),sameAccountSynced:true,promotionModelsAndPromptsSynced:true,otherAccountIsolated:true,rememberHidden:firstResult.rememberHidden,requests:requests.length,errors:relevantErrors},null,2));
  await browser.close();
})().catch(error=>{console.error(error);process.exit(1);});
