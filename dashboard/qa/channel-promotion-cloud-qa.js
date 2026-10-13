const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('./qa-browser');
(async()=>{const browser=await chromium.launch();try{
 let cloudState=null,revision=1,fail=false;const errors=[];
 const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));
 await page.route(/https:\/\/[^/]+\.supabase\.co\/.*/,async route=>{const req=route.request(),url=new URL(req.url()),p=url.pathname,m=req.method();const answer=(status,body)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
  if(p==='/rest/v1/rpc/dashboard_current_access')return answer(200,{role:'admin',permissions:['view','edit_dashboard','manage_members']});
  if(p==='/rest/v1/dashboard_state'&&m==='GET')return answer(200,cloudState?[{data:cloudState,updated_at:`2026-10-09T01:00:${String(revision).padStart(2,'0')}.000Z`}]:[]);
  if(p==='/rest/v1/dashboard_state'&&m==='POST'){cloudState=JSON.parse(req.postData()).data;return answer(201,[{data:cloudState,updated_at:'2026-10-09T01:00:01.000Z'}]);}
  if(p==='/rest/v1/dashboard_state'&&m==='PATCH'){if(fail)return answer(500,{message:'QA cloud save failed'});cloudState=JSON.parse(req.postData()).data;revision++;return answer(200,[{updated_at:`2026-10-09T01:00:${String(revision).padStart(2,'0')}.000Z`}]);}
  return answer(200,[]);
 });
 await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.setItem('marketing-dashboard-cloud-session-v1',JSON.stringify({access_token:'qa-promotion',refresh_token:'qa',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'00000000-0000-4000-8000-0000000000a1',email:'qa@example.invalid'}}));});
 await page.goto('file://'+path.resolve(__dirname,'../../market-cloud/index.html'));await page.waitForFunction(()=>typeof state!=='undefined'&&state.data&&typeof cloudSession!=='undefined'&&cloudSession&&cloudCan('edit_dashboard'));
 const raw={name:'模拟云端宣发',category:'new',status:'running',start_date:'2026-10-09',end_date:'2026-10-23',product_names:[],event_ids:[],activity_codes:[],lead_ids:[],customer_ids:[]};assert(await page.evaluate(r=>DashboardPromotion.save('project',r),raw));assert.equal(cloudState.promotion_projects.length,1);
 const project=cloudState.promotion_projects[0].id;assert(await page.evaluate(id=>DashboardPromotion.save('content',{project_id:id,title:'模拟云端内容',formats:['图文']}),project));assert.equal(cloudState.promotion_contents.length,1);
 const savedName=cloudState.promotion_projects[0].name;fail=true;assert.equal(await page.evaluate(({raw,id})=>DashboardPromotion.save('project',{...raw,name:'失败修改'},id),{raw,id:project}),false);assert.equal(await page.evaluate(()=>state.data.promotion_projects[0].name),savedName);assert.equal(cloudState.promotion_projects[0].name,savedName);fail=false;
 await page.evaluate(()=>{cloudAccess={role:'viewer',permissions:['view']};DashboardPromotion.render();});assert.equal(await page.evaluate(r=>DashboardPromotion.save('project',r),raw),false);assert.equal(await page.locator('[data-pr-action="new-project"]').count(),0);
 await page.reload();await page.waitForFunction(()=>typeof state!=='undefined'&&state.data?.promotion_contents?.length===1);assert.equal(await page.evaluate(()=>state.data.promotion_projects[0].id),project);assert.deepEqual(errors,[]);console.log(JSON.stringify({pass:true,cloudPersistence:true,rollback:true,permission:true,reload:true,productionWrites:false,errors}));
 }finally{await browser.close();}})().catch(e=>{console.error(e.stack);process.exitCode=1;});
