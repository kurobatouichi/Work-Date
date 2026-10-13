#!/usr/bin/env node
const assert=require('assert');
const fs=require('fs');
const path=require('path');
const vm=require('vm');

const root=path.resolve(__dirname,'..','..');
const consts=fs.readFileSync(path.join(root,'market-cloud','cloud-parts','consts.part'),'utf8');
const source=fs.readFileSync(path.join(root,'market-cloud','cloud-parts','loadpersist.part'),'utf8');

function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};}
function clone(value){return JSON.parse(JSON.stringify(value));}
function signature(value){return JSON.stringify(value);}
function mergeThreeWay(base,local,remote){
  const conflicts=[];
  function merge(a,b,c,path){
    if(signature(b)===signature(a))return clone(c);
    if(signature(c)===signature(a)||signature(b)===signature(c))return clone(b);
    if(a&&b&&c&&typeof a==='object'&&typeof b==='object'&&typeof c==='object'&&!Array.isArray(a)&&!Array.isArray(b)&&!Array.isArray(c)){
      const out={};
      for(const key of new Set([...Object.keys(a),...Object.keys(b),...Object.keys(c)]))out[key]=merge(a[key],b[key],c[key],`${path}.${key}`);
      return out;
    }
    conflicts.push({path});return clone(b);
  }
  return {merged:merge(base,local,remote,'data'),conflicts};
}

function createHarness(initial,patchSteps,{latest=null}={}){
  let auditSeq=0;
  const patchCalls=[],changeLogs=[],toasts=[];
  const context={
    console:{log(){},warn(){},error(){}},
    document:{querySelector(){return{id:'view-qa'};}},
    localStorage:{getItem(){return null;},setItem(){},removeItem(){}},
    state:{data:clone(initial)},clone,dataSignature:signature,
    backupStats:data=>({marker:data.marker||''}),clearMapsCache(){},clearAdCostCache(){},clearAggCache(){},
    normalizeData(){},renderAll(){},requestAnimationFrame(fn){fn();},toast(message){toasts.push(message);},
    seedData(){return clone(initial);},migrateExposureChannelsFromSeed(){},
    STORE_KEY:'qa',COLUMN_UI_KEY:'qa-columns',BACKUP_KEY:'qa-backups',readBackups(){return[];},createBackupFromJson(){},
    CLOUD_ROLE_LABELS:{admin:'管理员',editor:'编辑',viewer:'只读'},
    setTimeout,clearTimeout,Promise,Date,Math,JSON,Error,Set,
    __initial:clone(initial),__patchCalls:patchCalls,__changeLogs:changeLogs,__toasts:toasts,__latest:latest,__patchSteps:patchSteps.slice()
  };
  context.window=context;
  context.DashboardCollaboration={
    mergeThreeWay,
    appendChange(data,label,actor,view){
      data.meta=data.meta||{};
      const item={id:`LOG-${++auditSeq}`,at:`2026-08-13T00:00:0${auditSeq}.000Z`,actor,label,view};
      data.meta.change_log=[item,...(data.meta.change_log||[])];return item;
    }
  };
  vm.createContext(context);
  vm.runInContext(`${consts}\n${source}`,context,{filename:'loadpersist.part'});
  vm.runInContext(`
    cloudSession={user:{email:'qa@example.com'}};
    cloudAccess={role:'editor',permissions:['view','edit_dashboard']};
    cloudLastData=clone(__initial);cloudLastLocalData=clone(__initial);cloudLastUpdatedAt='v0';
    cloudPatchState=async function(data,updatedAt){
      const step=__patchSteps.shift();__patchCalls.push({data:clone(data),updatedAt});
      if(!step)throw new Error('缺少 QA 保存步骤');
      if(step.wait)await step.wait.promise;
      if(step.error)throw new Error(step.error);
      return step.empty?[]:[{updated_at:step.updatedAt}];
    };
    cloudFetchLatestState=async function(){return __latest?clone(__latest):null;};
    cloudRequest=async function(requestPath,options){
      if(requestPath.includes('dashboard_backups'))return [];
      if(requestPath.includes('dashboard_change_log')){__changeLogs.push(JSON.parse(options.body));return [];}
      throw new Error('QA 不允许未模拟的云端请求: '+requestPath);
    };
  `,context);
  return {context,patchCalls,changeLogs,toasts,setData(data){context.state.data=clone(data);},persist(label){return vm.runInContext(`persist(${JSON.stringify(label)})`,context);},run(code){return vm.runInContext(code,context);}};
}

async function slowSuccessThenFailure(){
  const gate=deferred(),initial={marker:'base',meta:{change_log:[]}};
  const qa=createHarness(initial,[{wait:gate,updatedAt:'v1'},{error:'B 保存失败'}]);
  qa.setData({marker:'A',meta:{change_log:[]}});const a=qa.persist('A 保存');
  qa.setData({marker:'B',meta:{change_log:[]}});const b=qa.persist('B 保存');
  await new Promise(resolve=>setImmediate(resolve));
  assert.strictEqual(qa.patchCalls.length,1,'A 未立即生成调用时快照');
  assert.strictEqual(qa.patchCalls[0].data.marker,'A','A 被后续 B 数据串写');
  assert.deepStrictEqual(Array.from(qa.context.state.data.meta.change_log||[]),[],'保存成功前提前污染了 live change_log');
  assert.strictEqual(qa.context.state.data.meta.updated_at,undefined,'保存成功前提前污染了 live updated_at');
  gate.resolve();
  const results=await Promise.allSettled([a,b]);
  assert.deepStrictEqual(results.map(item=>item.status),['fulfilled','rejected']);
  assert.deepStrictEqual({label:results[0].value.label,view:results[0].value.view},{label:'A 保存',view:'qa'},'队列任务的 label/view 与快照不对应');
  assert.deepStrictEqual(qa.patchCalls.map(item=>item.data.marker),['A','B'],'排队快照顺序错误');
  assert.deepStrictEqual(qa.changeLogs.map(item=>item.label),['A 保存'],'失败 B 仍写入了云端变更日志');
  assert.deepStrictEqual(qa.patchCalls[0].data.meta.change_log.map(item=>item.label),['A 保存']);
  assert.deepStrictEqual(qa.patchCalls[1].data.meta.change_log.map(item=>item.label),['B 保存','A 保存']);
  assert.deepStrictEqual(Array.from(qa.context.state.data.meta.change_log,item=>item.label),['A 保存'],'B 失败后 live state 残留了失败审计');
  assert.strictEqual(qa.context.state.data.marker,'B','保存回调覆盖了调用后的 live 业务修改');
  return {patches:qa.patchCalls.map(item=>item.data.marker),logs:qa.changeLogs.map(item=>item.label),liveLogs:Array.from(qa.context.state.data.meta.change_log,item=>item.label)};
}

async function failureThenSuccess(){
  const initial={marker:'base',meta:{change_log:[]}};
  const qa=createHarness(initial,[{error:'A 保存失败'},{updatedAt:'v2'}]);
  qa.setData({marker:'A',meta:{change_log:[]}});const a=qa.persist('A 失败');
  qa.setData({marker:'B',meta:{change_log:[]}});const b=qa.persist('B 成功');
  const results=await Promise.allSettled([a,b]);
  assert.deepStrictEqual(results.map(item=>item.status),['rejected','fulfilled']);
  assert.deepStrictEqual({label:results[1].value.label,view:results[1].value.view},{label:'B 成功',view:'qa'});
  assert.deepStrictEqual(qa.patchCalls.map(item=>item.data.marker),['A','B']);
  assert.deepStrictEqual(qa.patchCalls[1].data.meta.change_log.map(item=>item.label),['B 成功'],'B 快照混入了失败 A 的审计');
  assert.deepStrictEqual(qa.changeLogs.map(item=>item.label),['B 成功']);
  assert.deepStrictEqual(Array.from(qa.context.state.data.meta.change_log,item=>item.label),['B 成功']);
  return {patches:qa.patchCalls.map(item=>item.data.marker),logs:qa.changeLogs.map(item=>item.label)};
}

async function queuedSaveKeepsAutoMerge(){
  const initial={marker:'base',remote_note:'',second_note:'',meta:{change_log:[]}};
  const latest={data:{...initial,remote_note:'其他成员修改'},updated_at:'remote-v1'};
  const qa=createHarness(initial,[{empty:true},{updatedAt:'v1'},{updatedAt:'v2'}],{latest});
  qa.setData({...initial,marker:'A'});const a=qa.persist('A 自动合并');
  qa.setData({...initial,marker:'A',second_note:'B'});const b=qa.persist('B 排队保存');
  const results=await Promise.allSettled([a,b]);
  assert.deepStrictEqual(results.map(item=>item.status),['fulfilled','fulfilled']);
  assert.strictEqual(qa.patchCalls[1].data.remote_note,'其他成员修改','A 自动合并未写入服务器');
  assert.strictEqual(qa.patchCalls[2].data.remote_note,'其他成员修改','B 覆盖了 A 自动合并的外部修改');
  assert.strictEqual(qa.patchCalls[2].data.second_note,'B');
  assert.deepStrictEqual(qa.patchCalls[2].data.meta.change_log.map(item=>item.label),['B 排队保存','A 自动合并']);
  assert.strictEqual(qa.context.state.data.remote_note,'其他成员修改','live state 未同步无冲突的自动合并结果');
  assert.strictEqual(qa.context.state.data.second_note,'B','自动合并覆盖了排队期间的本地修改');
  return {patches:qa.patchCalls.map(item=>({marker:item.data.marker,remote:item.data.remote_note,second:item.data.second_note})),logs:qa.changeLogs.map(item=>item.label)};
}

async function permissionDeniedLeavesNoAudit(){
  const initial={marker:'server',meta:{change_log:[]}};
  const qa=createHarness(initial,[]);
  qa.setData({marker:'unauthorized',meta:{change_log:[]}});
  qa.run("cloudAccess={role:'viewer',permissions:['view']};");
  const result=await Promise.allSettled([qa.persist('越权保存')]);
  assert.strictEqual(result[0].status,'rejected');
  assert.strictEqual(qa.context.state.data.marker,'server','权限拒绝后未恢复最后的云端数据');
  assert.deepStrictEqual(Array.from(qa.context.state.data.meta.change_log||[],item=>item.label),[],'权限拒绝仍残留审计日志');
  assert.strictEqual(qa.patchCalls.length,0,'只读账号发出了云端写请求');
  return {rejected:true,restored:qa.context.state.data.marker,patches:qa.patchCalls.length};
}

async function liveConflictStopsLaterOverwrite(){
  const gate=deferred(),initial={marker:'base',remote_note:'',meta:{change_log:[]}};
  const latest={data:{...initial,marker:'A',remote_note:'其他成员修改'},updated_at:'remote-v1'};
  const qa=createHarness(initial,[{empty:true},{wait:gate,updatedAt:'v1'}],{latest});
  qa.setData({...initial,marker:'A'});const saving=qa.persist('A 同字段冲突');
  await new Promise(resolve=>setImmediate(resolve));
  qa.context.state.data.remote_note='用户保存期间修改';
  gate.resolve();await saving;
  assert.strictEqual(qa.context.state.data.remote_note,'用户保存期间修改');
  assert.strictEqual(qa.run('cloudSaveConflict'),true,'live 同字段冲突后未阻止后续覆盖');
  return {locked:true,live:qa.context.state.data.remote_note};
}

(async()=>{
  const slow=await slowSuccessThenFailure();
  const recovery=await failureThenSuccess();
  const merge=await queuedSaveKeepsAutoMerge();
  const permission=await permissionDeniedLeavesNoAudit();
  const liveConflict=await liveConflictStopsLaterOverwrite();
  console.log(JSON.stringify({ok:true,slow,recovery,merge,permission,liveConflict},null,2));
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
