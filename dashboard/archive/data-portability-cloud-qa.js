#!/usr/bin/env node
const assert=require('assert');
const path=require('path');
if(process.env.NODE_PATH)require('module').Module._initPaths();
const {chromium}=require('./qa-browser');
const {readPageVersion}=require('./qa-contract');

const cloudPage=path.resolve(__dirname,'..','..','market-cloud','index.html');

(async()=>{
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1282,height:1046}}),errors=[],requests=[];
  let cloudState=null,updatedAt='2026-07-27T08:00:00.000Z';
  let designRows=[
    {id:'10000000-0000-4000-8000-000000000001',request_no:'DR-CLOUD-001',public_token:'PRIVATE-TOKEN-001',source:'public_form',title:'云端设计需求一',category:'未分类',priority:'P2',department:'市场部',requester_name:'QA',status:'pending_review',stage:'待审核',attachments:[{name:'参考图.png',path:'qa/reference.png'}]},
    {id:'10000000-0000-4000-8000-000000000002',request_no:'DR-CLOUD-002',public_token:'PRIVATE-TOKEN-002',source:'internal_manual',title:'云端设计需求二',category:'未分类',priority:'P1',department:'销售中心',requester_name:'QA',status:'scheduled',stage:'已排期',attachments:[]}
  ];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.route(/https:\/\/[^/]+\.supabase\.co\/.*/,async route=>{
    const request=route.request(),url=new URL(request.url()),pathname=url.pathname,method=request.method(),headers=request.headers(),json=(status,body)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
    if(pathname==='/rest/v1/rpc/dashboard_current_access'&&method==='POST')return json(200,{role:'editor',display_name:'QA Editor',permissions:['view','edit_dashboard','review_design','create_design']});
    if(pathname==='/rest/v1/dashboard_state'&&method==='GET')return json(200,cloudState?[{data:cloudState,updated_at:updatedAt}]:[]);
    if(pathname==='/rest/v1/dashboard_state'&&method==='POST'){cloudState=JSON.parse(request.postData()||'{}').data||{};return json(201,[{data:cloudState,updated_at:updatedAt}]);}
    if(pathname==='/rest/v1/dashboard_state'&&method==='PATCH'){cloudState=JSON.parse(request.postData()||'{}').data||cloudState;updatedAt='2026-07-27T08:01:00.000Z';return json(200,[{updated_at:updatedAt}]);}
    if(pathname==='/rest/v1/design_requests'&&method==='GET')return json(200,designRows);
    if(pathname==='/rest/v1/design_requests'&&method==='POST'){
      const body=JSON.parse(request.postData()||'[]');requests.push({body,authorization:headers.authorization,apikey:headers.apikey,prefer:headers.prefer});
      body.forEach(row=>{const index=designRows.findIndex(item=>item.request_no===row.request_no);if(index>=0)designRows[index]={...designRows[index],...row};else designRows.push({id:`10000000-0000-4000-8000-${String(designRows.length+1).padStart(12,'0')}`,public_token:'SERVER-GENERATED',...row});});
      return route.fulfill({status:201,contentType:'application/json',body:''});
    }
    if(pathname.startsWith('/rest/v1/dashboard_'))return json(200,[]);
    return json(200,[]);
  });
  await page.addInitScript(()=>localStorage.setItem('marketing-dashboard-cloud-session-v1',JSON.stringify({access_token:'qa-access',refresh_token:'qa-refresh',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'00000000-0000-4000-8000-000000000099',email:'qa@example.com'}})));
  await page.goto(`file://${cloudPage}`);
  await page.waitForFunction(()=>window.DASHBOARD_CLOUD&&window.DashboardDesignRequests&&typeof exportSourceData==='function');

  const exported=await page.evaluate(async()=>{const source=await exportSourceData(),payload=moduleExportPayload(source,['design_requests']);return {version:payload.version,count:payload.data.design_requests.length,containsToken:JSON.stringify(payload).includes('PRIVATE-TOKEN'),containsBody:JSON.stringify(payload).includes('data_url'),moduleCount:dataModules(source).find(item=>item.id==='design_requests')?.count};});
  assert.deepStrictEqual(exported,{version:'v2-modular',count:2,containsToken:false,containsBody:false,moduleCount:2},'统一导出没有读取真实云端设计需求或未清除敏感字段');

  const imported=await page.evaluate(async()=>window.DashboardDesignRequests.importRows([
    {request_no:'DR-CLOUD-001',source:'json_import',title:'云端设计需求一（更新）',category:'未分类',priority:'P2',department:'市场部',requester_name:'QA',status:'pending_review',stage:'待审核',attachments:[]},
    {request_no:'DR-CLOUD-003',source:'json_import',title:'云端设计需求三',category:'未分类',priority:'P2',department:'市场部',requester_name:'QA',status:'pending_review',stage:'待审核',attachments:[]}
  ]));
  assert.deepStrictEqual(imported,{total:2,added:1,updated:1,cloud:true,stateChanged:false},'云端设计需求合并统计错误');
  assert(requests.length===1&&requests[0].body.length===2&&requests[0].authorization==='Bearer qa-access'&&requests[0].apikey&&requests[0].prefer.includes('merge-duplicates'),'云端设计需求合并请求、鉴权或冲突策略错误');
  assert(requests[0].body.every(row=>!Object.prototype.hasOwnProperty.call(row,'id')&&!Object.prototype.hasOwnProperty.call(row,'public_token')),'导入请求携带了云端只读ID或公开上传凭证');
  assert(designRows.length===3&&designRows.find(row=>row.request_no==='DR-CLOUD-001')?.title.includes('更新'),'云端合并结果错误');
  assert(!errors.length,`浏览器错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,version:await readPageVersion(page,cloudPage),exported,imported,requests:requests.length,errors},null,2));
  await browser.close();
})().catch(error=>{console.error(error);process.exit(1);});
