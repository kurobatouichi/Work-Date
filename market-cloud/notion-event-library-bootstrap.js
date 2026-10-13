(() => {
  'use strict';
  if(window.DASHBOARD_SKIP_NOTION_BOOTSTRAP)return;
  const IMPORT_ID="notion-img-market-events-20260713-v1";
  const SOURCE="Notion｜IMG市场活动情况";
  const EVENTS=[]; // Original Notion records excluded.
  let attempts=0,running=false;
  const bootstrapState=window.DashboardNotionBootstrap={status:'waiting',error:'',retry:()=>run()};
  async function run(){
    if(running)return;
    attempts++;
    const cloudReady=!window.DASHBOARD_CLOUD||(typeof appBound!=='undefined'&&appBound);
    if(!cloudReady||typeof state==='undefined'||!state.data||typeof mergeEventLibrary!=='function'){
      if(attempts<120)setTimeout(run,250);
      return;
    }
    if(state.data.meta?.external_imports?.[IMPORT_ID]){bootstrapState.status='complete';return;}
    const before=JSON.parse(JSON.stringify(state.data));
    state.data.meta=state.data.meta||{};
    state.data.meta.external_imports=state.data.meta.external_imports||{};
    if(!window.DASHBOARD_CLOUD&&typeof createBackupFromData==='function')createBackupFromData(state.data,'Notion活动导入前自动备份',{starred:true});
    const result=mergeEventLibrary(state.data.event_library||[],EVENTS);
    state.data.event_library=result.events;
    state.data.meta.external_imports[IMPORT_ID]={source:SOURCE,imported_at:new Date().toISOString(),source_rows:EVENTS.length,added:result.stats.added,updated:result.stats.updated,unchanged:result.stats.unchanged};
    normalizeData();
    running=true;bootstrapState.status='saving';bootstrapState.error='';
    try{
      await Promise.resolve(typeof persist==='function'?persist('Notion活动导入前自动备份'):null);
    }catch(error){
      const reason=error?.message||String(error||'未知错误');
      state.data=before;
      try{normalizeData();renderAll();}catch(renderError){console.error('Notion活动导入回滚后刷新失败',renderError);}
      bootstrapState.status='error';bootstrapState.error=reason;
      toast(`Notion活动导入失败：${reason}，已撤销本次更改`);
      console.error('Notion活动导入失败，已回滚',error);
      running=false;return;
    }
    running=false;bootstrapState.status='complete';
    renderAll();
    toast(`Notion活动已整理录入：新增 ${result.stats.added}，补充 ${result.stats.updated}，跳过 ${result.stats.unchanged}`);
    console.info('Notion activity import complete',state.data.meta.external_imports[IMPORT_ID]);
  }
  run();
})();
