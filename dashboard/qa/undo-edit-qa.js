const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=require('./source-loader').readApp(),messages=[],ctx={window:{},document:{dispatchEvent(){},getElementById(){},querySelector(){return null;}},console,setTimeout:()=>1,clearTimeout(){},CustomEvent:class{},localStorage:{getItem:()=>null}};
vm.createContext(ctx);vm.runInContext(source.slice(0,source.lastIndexOf('\nload(); bind();')),ctx);
vm.runInContext("state.data={meta:{},leads:[{id:'L1',company:'before',note:'original'}]};toast=msg=>window.notice=msg;renderAll=()=>{};persistStateChange=async()=>true;",ctx);
(async()=>{
 const api=ctx.window.DashboardUndo;const before=vm.runInContext('clone(state.data)',ctx);vm.runInContext("state.data.leads[0].company='after';",ctx);api.recordDeletion(before,'更新线索');assert.equal(api.pending().kind,'edit');
 vm.runInContext("state.data.leads[0].note='unrelated later edit';",ctx);assert(await api.undo());assert.equal(vm.runInContext('state.data.leads[0].company',ctx),'before');assert.equal(vm.runInContext('state.data.leads[0].note',ctx),'unrelated later edit');
 const b=vm.runInContext('clone(state.data)',ctx);vm.runInContext("state.data.leads[0].company='next';",ctx);api.recordDeletion(b,'更新线索');vm.runInContext("state.data.leads[0].company='newer';",ctx);assert.equal(await api.undo(),false);assert.equal(vm.runInContext('state.data.leads[0].company',ctx),'newer');
 console.log('PASS: edit undo preserves unrelated changes and rejects conflicting newer fields');
})().catch(e=>{console.error(e);process.exitCode=1;});
