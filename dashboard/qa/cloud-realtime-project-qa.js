const path = require('path');
const {pathToFileURL} = require('url');
const {chromium} = require('./qa-browser');

const cloudRoot = path.resolve(__dirname, '..', '..', 'market-cloud');
const url = pathToFileURL(path.join(cloudRoot, 'index.html')).href;

function assert(condition, message){
  if(!condition) throw new Error(message);
}

(async()=>{
  const browser = await chromium.launch();
  const page = await browser.newPage({viewport:{width:1396,height:1046}});
  const errors=[];
  page.on('pageerror', error=>errors.push(error.message));
  page.on('console', message=>{ if(message.type()==='error') errors.push(message.text()); });
  await page.addInitScript(()=>{
    window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;
    const session={
      access_token:'qa-access-token',
      refresh_token:'qa-refresh-token',
      expires_at:Math.floor(Date.now()/1000)+3600,
      user:{id:'qa-member',email:'qa@example.com'}
    };
    localStorage.setItem('marketing-dashboard-cloud-session-v1',JSON.stringify(session));
    window.__qaRemoteData=null;
    window.__qaRemoteUpdatedAt='2026-08-25T06:00:00.000Z';
    window.__qaSockets=[];

    class FakeWebSocket{
      constructor(socketUrl){
        this.url=socketUrl;
        this.readyState=0;
        this.sent=[];
        window.__qaSockets.push(this);
        setTimeout(()=>{this.readyState=1;this.onopen?.();},0);
      }
      send(raw){
        const message=JSON.parse(raw);
        this.sent.push(message);
        if(message.event==='phx_join'){
          setTimeout(()=>this.onmessage?.({data:JSON.stringify({
            topic:message.topic,
            event:'phx_reply',
            ref:message.ref,
            payload:{status:'ok',response:{postgres_changes:[{id:1}]}}
          })}),0);
        }
      }
      close(code=1000,reason=''){
        this.readyState=3;
        this.onclose?.({code,reason});
      }
      emitDashboardUpdate(updatedAt){
        this.onmessage?.({data:JSON.stringify({
          topic:'realtime:public:dashboard_state',
          event:'postgres_changes',
          payload:{data:{type:'UPDATE',record:{id:'main',updated_at:updatedAt,updated_by:'qa-member'}}}
        })});
      }
    }
    window.WebSocket=FakeWebSocket;

    const jsonResponse=(body,status=200)=>new Response(JSON.stringify(body),{
      status,
      headers:{'Content-Type':'application/json'}
    });
    window.fetch=async request=>{
      const requestUrl=String(typeof request==='string'?request:request.url||'');
      if(requestUrl.includes('/rest/v1/rpc/dashboard_current_access')){
        return jsonResponse({role:'editor',display_name:'QA成员',permissions:['view','edit_dashboard','review_design','create_design']});
      }
      if(requestUrl.includes('/rest/v1/dashboard_state')){
        if(!window.__qaRemoteData){
          const data=structuredClone(window.DASHBOARD_SEED||{});
          data.projects=[];
          data.project_tasks=[];
          data.event_library=[{
            id:'event-live',name:'云端展会活动',owner:'吴涛',start_date:'2026-10-10',end_date:'2026-10-12',tasks:[]
          }];
          window.__qaRemoteData=data;
        }
        return jsonResponse([{data:structuredClone(window.__qaRemoteData),updated_at:window.__qaRemoteUpdatedAt}]);
      }
      if(requestUrl.includes('/rest/v1/dashboard_backups')||requestUrl.includes('/rest/v1/dashboard_change_log'))return jsonResponse([]);
      return jsonResponse({message:`Unexpected QA request: ${requestUrl}`},404);
    };
  });

  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__dashboardCloudRealtime?.status==='online'&&window.__qaSockets?.[0]?.sent?.some(message=>message.event==='phx_join'));
  const join=await page.evaluate(()=>window.__qaSockets[0].sent.find(message=>message.event==='phx_join'));
  assert(join.payload.config.postgres_changes[0].filter==='id=eq.main','Realtime 没有订阅 dashboard_state/main');

  await page.evaluate(()=>{
    const next=structuredClone(state.data);
    next.projects=[{
      id:'project-live',name:'实时协作展会项目',event_id:'event-live',event_ids:['event-live'],owner:'吴涛',
      start_date:'2026-09-01',end_date:'2026-10-20',status:'planning',health:'normal',goal:'多人实时协作验证'
    }];
    next.project_tasks=[{
      id:'task-live',project_id:'project-live',title:'确认展位方案',owner:'视觉设计',start_date:'2026-09-01',due_date:'2026-09-05',status:'doing',priority:'high',progress:50
    }];
    window.__qaRemoteData=next;
    window.__qaRemoteUpdatedAt='2026-08-25T06:01:00.000Z';
    window.__qaSockets[0].emitDashboardUpdate(window.__qaRemoteUpdatedAt);
  });
  await page.waitForFunction(()=>state.data.projects?.some(project=>project.id==='project-live'));
  await page.click('button[data-view="projects"]');
  await page.waitForSelector('#view-projects.active .pm-project-summary');
  assert(await page.locator('.pm-task-bar').count()===1,'Realtime 项目任务没有刷新到甘特图');

  await page.click('[data-pm-edit-project]');
  await page.waitForSelector('[data-pm-form="project"]');
  await page.evaluate(()=>{
    const next=structuredClone(window.__qaRemoteData);
    next.project_tasks.push({
      id:'task-live-2',project_id:'project-live',title:'展会邀约名单',owner:'海外社媒',start_date:'2026-09-06',due_date:'2026-09-12',status:'todo',priority:'medium',progress:0
    });
    window.__qaRemoteData=next;
    window.__qaRemoteUpdatedAt='2026-08-25T06:02:00.000Z';
    window.__qaSockets[0].emitDashboardUpdate(window.__qaRemoteUpdatedAt);
  });
  await page.waitForFunction(()=>window.__dashboardCloudRealtime?.status==='pending');
  const held=await page.evaluate(()=>({
    taskCount:state.data.project_tasks.length,
    status:window.__dashboardCloudRealtime.status,
    modal:!!document.querySelector('[data-pm-form="project"]')
  }));
  assert(held.taskCount===1&&held.modal,'项目编辑中仍被远端数据覆盖');

  await page.click('[data-pm-close-modal]');
  await page.waitForTimeout(1500);
  const afterClose=await page.evaluate(()=>({
    taskCount:state.data.project_tasks?.length,
    remoteTaskCount:window.__qaRemoteData?.project_tasks?.length,
    cloudLastTaskCount:eval('cloudLastData?.project_tasks?.length'),
    cloudLastUpdatedAt:eval('cloudLastUpdatedAt'),
    pendingRecord:!!eval('cloudRealtimePendingRecord'),
    applying:eval('cloudRealtimeApplying'),
    status:window.__dashboardCloudRealtime?.status,
    detail:window.__dashboardCloudRealtime?.detail,
    pending:window.__dashboardCloudRealtime?.pending,
    modal:!!document.querySelector('[data-pm-form="project"]'),
    conflict:window.dashboardCloudConflictReport||null
  }));
  console.log('afterClose',JSON.stringify(afterClose));
  assert(afterClose.taskCount===2&&afterClose.status==='online'&&!afterClose.modal,`编辑结束后待同步更新未应用: ${JSON.stringify(afterClose)}`);
  assert(await page.locator('.pm-task-bar').count()===2,'编辑结束后没有自动应用待同步项目任务');

  const result=await page.evaluate(()=>({
    realtime:window.__dashboardCloudRealtime,
    socketUrl:window.__qaSockets[0].url.replace(/apikey=[^&]+/,'apikey=[redacted]'),
    joinFilter:window.__qaSockets[0].sent.find(message=>message.event==='phx_join')?.payload?.config?.postgres_changes?.[0]?.filter,
    project:state.data.projects.find(project=>project.id==='project-live')?.name,
    taskCount:state.data.project_tasks.length,
    liveBars:document.querySelectorAll('.pm-task-bar').length
  }));
  assert(errors.length===0,'云端模拟运行错误: '+errors.join(' | '));
  console.log(JSON.stringify({joinFilter:result.joinFilter,project:result.project,taskCount:result.taskCount,liveBars:result.liveBars,realtimeStatus:result.realtime.status,held,errors},null,2));
  await browser.close();
})().catch(error=>{
  console.error(error);
  process.exit(1);
});
