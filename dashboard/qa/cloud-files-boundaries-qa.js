const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');let calls=0;
const ctx={window:{DASHBOARD_CLOUD:true,DashboardAccess:{can:()=>true}},cloudSession:{user:{id:'actor'},access_token:'mock'},cloudConfigReady:()=>true,cloudApiUrl:p=>p,cloudAuthHeaders:x=>x,fetch:async()=>{calls++;return{ok:true,blob:async()=>new Blob(['test'])};},Blob,URL,atob,document:{createElement:()=>({click(){},remove(){}}),body:{appendChild(){}}},setTimeout(){}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync('dashboard/cloud-storage.js','utf8'),ctx);const api=ctx.window.DashboardCloudFiles;
(async()=>{
 await assert.rejects(api.remove([{storage_path:'actor/../file'}]),/路径/);await assert.rejects(api.remove([{storage_path:'/actor/event/file'}]),/路径/);assert.equal(calls,0);
 ctx.window.DashboardAccess.can=()=>false;await assert.rejects(api.uploadPending('event',[{id:'f',name:'file',data_url:'data:text/plain;base64,dGVzdA=='}]),/权限/);await assert.rejects(api.remove([{storage_path:'actor/event/file'}]),/权限/);assert.equal(calls,0);
 ctx.window.DashboardAccess.can=()=>true;await api.remove([{storage_path:'actor/event/file'}]);assert.equal(calls,1);await assert.rejects(api.download({storage_path:'actor/event/file',storage_bucket:'other'}),/存储桶/);
 console.log('PASS: invalid paths, bucket mismatch and unauthorized writes blocked before network');
})().catch(e=>{console.error(e);process.exitCode=1;});
