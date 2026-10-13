#!/usr/bin/env node
const assert=require('assert');
const fs=require('fs');
const path=require('path');
const vm=require('vm');

const cloudRoot=path.resolve(__dirname,'../../market-cloud'),source=fs.readFileSync(path.join(cloudRoot,'cloud-parts/loadpersist.part'),'utf8');
const loadBlock=source.slice(source.indexOf('function cloudEnsureDataShape'),source.indexOf("function persist(label='\u81ea\u52a8\u5907\u4efd')"));

function context({role='editor',data={},needsPersist=true,persistImpl=()=>Promise.resolve()}={}){
  const state={data:null,columnUi:{},_needsPersist:false};
  const sandbox={
    window:{DASHBOARD_CLOUD:true,DASHBOARD_SNAPSHOT:false},
    state,
    cloudLoadData:async()=>data,
    seedData:()=>({meta:{},channels:{tier1:[],tier2:[],tier4:[]}}),
    normalizeData:()=>{state._needsPersist=needsPersist;},
    migrateExposureChannelsFromSeed:()=>{},
    cloudCan:permission=>permission==='edit_dashboard'&&role==='editor',
    persist:persistImpl,
    localStorage:{getItem:()=>null},
    console
  };
  vm.createContext(sandbox);vm.runInContext(loadBlock,sandbox);return sandbox;
}

(async()=>{
  let editorSaves=0,editorResolved=false;
  const editor=context({data:{meta:{},channels:{tier1:[],tier2:[],tier4:[]}},persistImpl:()=>new Promise(resolve=>setTimeout(()=>{editorSaves++;resolve();},25))});
  const editorLoad=editor.load().then(()=>{editorResolved=true;});
  await new Promise(resolve=>setTimeout(resolve,5));
  assert.strictEqual(editorResolved,false,'load 没有等待迁移保存完成');
  await editorLoad;
  assert.strictEqual(editorSaves,1,'编辑者数据迁移没有保存一次');

  let viewerSaves=0;
  const viewer=context({role:'viewer',data:{meta:{},channels:{tier1:[],tier2:[],tier4:[]}},persistImpl:()=>{viewerSaves++;return Promise.resolve();}});
  await viewer.load();
  assert.strictEqual(viewerSaves,0,'只读访问者触发了迁移写入');

  let invalidSaves=0;
  const invalid=context({data:{meta:{},channels:{tier1:[],tier2:[],tier4:[]},activities:{}},persistImpl:()=>{invalidSaves++;return Promise.resolve();}});
  await assert.rejects(()=>invalid.load(),/activities/,'损坏的集合类型没有被 schema 防护拦截');
  assert.strictEqual(invalidSaves,0,'schema 校验失败后仍执行了保存');

  console.log(JSON.stringify({ok:true,editorSaves,viewerSaves,invalidSaves},null,2));
})().catch(error=>{console.error(error);process.exit(1);});
