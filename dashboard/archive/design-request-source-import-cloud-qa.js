#!/usr/bin/env node
const fs=require('fs');
const path=require('path');
const assert=(condition,message)=>{if(!condition)throw new Error(message);};
if(process.env.NODE_PATH)require('module').Module._initPaths();
const {chromium}=require('./qa-browser');
const {readPageVersion}=require('./qa-contract');

const cloudPage=path.resolve(__dirname,'..','..','market-cloud','index.html');
const source='/Users/tata/Downloads/2026-IMG设计需求池管理与状态跟踪.xlsx';
const output=path.resolve(__dirname,'design-request-import-cloud');
fs.mkdirSync(output,{recursive:true});

(async()=>{
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],posts=[];
  let failNextImport=true,cloudState=null,cloudUpdatedAt='2026-07-23T01:00:00.000Z';
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.route(/https:\/\/[^/]+\.supabase\.co\/.*/,async route=>{
    const request=route.request(),url=new URL(request.url()),pathname=url.pathname,method=request.method(),headers=request.headers();
    const json=(status,body)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
    if(pathname==='/rest/v1/rpc/dashboard_current_access'&&method==='POST')return json(200,{role:'editor',display_name:'QA Editor',permissions:['view','edit_dashboard','review_design','create_design']});
    if(pathname==='/rest/v1/dashboard_state'&&method==='GET')return json(200,cloudState?[{data:cloudState,updated_at:cloudUpdatedAt}]:[]);
    if(pathname==='/rest/v1/dashboard_state'&&method==='POST'){
      const payload=JSON.parse(request.postData()||'{}');cloudState=payload.data||{};return json(201,[{data:cloudState,updated_at:cloudUpdatedAt}]);
    }
    if(pathname==='/rest/v1/dashboard_state'&&method==='PATCH'){const payload=JSON.parse(request.postData()||'{}');cloudState=payload.data||cloudState;cloudUpdatedAt='2026-07-23T01:01:00.000Z';return json(200,[{updated_at:cloudUpdatedAt}]);}
    if(pathname==='/rest/v1/design_requests'&&method==='GET')return json(200,[]);
    if(pathname==='/rest/v1/design_requests'&&method==='POST'){
      if(failNextImport){failNextImport=false;return json(400,{code:'PGRST204',message:"Could not find the 'request_details' column in the schema cache"});}
      const rows=JSON.parse(request.postData()||'[]');posts.push({rows,authorization:headers.authorization,apikey:headers.apikey,prefer:headers.prefer});return route.fulfill({status:201,contentType:'application/json',body:''});
    }
    if(pathname.startsWith('/rest/v1/dashboard_'))return json(200,[]);
    return json(200,[]);
  });
  await page.addInitScript(()=>localStorage.setItem('marketing-dashboard-cloud-session-v1',JSON.stringify({access_token:'qa-access',refresh_token:'qa-refresh',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'00000000-0000-4000-8000-000000000099',email:'qa@example.com'}})));
  await page.goto(`file://${cloudPage}`);
  await page.waitForFunction(()=>window.DASHBOARD_CLOUD&&window.DashboardDesignRequests&&typeof window.cloudRequest==='function');
  await page.evaluate(()=>showView('design-requests'));
  await page.waitForSelector('#dr-import-source');
  await page.click('#dr-import-source');
  await page.setInputFiles('#dr-import-file',source);
  await page.waitForFunction(()=>document.querySelector('.dr-import-preview'));
  await page.evaluate(()=>{window.confirm=()=>{throw new Error('云端导入不应调用原生确认框');};});
  await page.click('#dr-import-commit');
  await page.waitForFunction(()=>document.querySelector('.dr-import-feedback.error'));
  const failure=await page.evaluate(()=>({message:document.querySelector('.dr-import-feedback.error')?.textContent.trim(),enabled:!document.getElementById('dr-import-commit')?.disabled,button:document.getElementById('dr-import-commit')?.textContent.trim()}));
  assert(failure.message.includes('表结构未升级')&&failure.enabled,'真实云端请求失败后没有显示可重试错误');
  await page.screenshot({path:path.join(output,'cloud-import-error.png'),fullPage:false});
  await page.click('#dr-import-commit');
  await page.waitForFunction(()=>!document.querySelector('[data-dr-import-backdrop]'),null,{timeout:15000});
  const rows=posts.flatMap(item=>item.rows),auth=posts.every(item=>item.authorization==='Bearer qa-access'&&item.apikey&&item.prefer?.includes('merge-duplicates'));
  const result={ok:true,version:await readPageVersion(page,cloudPage),failure,batches:posts.map(item=>item.rows.length),rows:rows.length,unique:new Set(rows.map(row=>row.request_no)).size,auth,errors:[]};
  assert(JSON.stringify(result.batches)==='[150,150,33]'&&result.rows===333&&result.unique===333&&result.auth,`真实云端请求链错误 ${JSON.stringify(result)}`);
  const relevantErrors=errors.filter(message=>!message.includes('Failed to load resource: the server responded with a status of 400'));
  result.expectedHttp400=true;result.errors=relevantErrors;
  assert(!relevantErrors.length,`浏览器错误 ${relevantErrors.join(' | ')}`);
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result,null,2));
  await browser.close();
})().catch(error=>{console.error(error);process.exit(1);});
