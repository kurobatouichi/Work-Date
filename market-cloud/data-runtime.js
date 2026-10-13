(function(){
  'use strict';
  const VERSION=1, DB='marketing-dashboard-data-v1', LEGACY='marketing-dashboard-v1', BACKUPS='marketing-dashboard-backups-v1';
  const clone=value=>JSON.parse(JSON.stringify(value));
  const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
  const required=['activities','leads','customers','revenues'];
  let db=null, current=null, backups=[], revision=0, queue=Promise.resolve(), pending=null, sourceRaw='', error=null;
  const status={ready:false,backend:'pending',error:'',revision:0,pending:0};
  function validate(data){
    if(!object(data)||!object(data.channels)||!Array.isArray(data.channels.tier1)||!Array.isArray(data.channels.tier2))throw new Error('数据缺少渠道结构，请选择完整 JSON 备份');
    for(const key of required)if(!Array.isArray(data[key])||data[key].some(row=>!object(row)))throw new Error('数据集合格式无效：'+key);
    if(data.meta!=null&&!object(data.meta))throw new Error('数据版本信息格式无效');
    const version=data.meta?.schema_version??0;
    if(!Number.isSafeInteger(version)||version<0)throw new Error('数据版本无效');
    if(version>VERSION)throw new Error('此数据来自更新版本，请用对应版本打开；未修改原数据');
    return data;
  }
  function migrate(input){
    const data=clone(validate(input));data.meta=data.meta||{};
    if(!data.meta.schema_version){
      data.meta.schema_version=VERSION;
      data.meta.migration_history=[...(Array.isArray(data.meta.migration_history)?data.meta.migration_history:[]),{version:VERSION,at:new Date().toISOString(),change:'登记原生工作台数据版本；保留所有业务字段'}];
    }
    return data;
  }
  function fingerprint(data){
    let hash=2166136261;const text=JSON.stringify(data);
    for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),16777619);
    return (hash>>>0).toString(16)+':'+text.length;
  }
  function prepareLegacy(raw){
    sourceRaw=raw||'';
    if(!raw)return null;
    try{return migrate(JSON.parse(raw));}catch(e){error=e;return null;}
  }
  function retained(list){
    const sorted=clone(list).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
    return [...sorted.filter(b=>b.starred),...sorted.filter(b=>!b.starred).slice(0,20)].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
  }
  function backup(data,label,starred=false){return {id:'B-'+crypto.randomUUID(),created_at:new Date().toISOString(),label,starred,data:clone(data)};}
  function read(key){return new Promise((resolve,reject)=>{const t=db.transaction('records','readonly'),r=t.objectStore('records').get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
  function transaction(data,list,expected){
    return new Promise((resolve,reject)=>{
      const t=db.transaction('records','readwrite'),store=t.objectStore('records'),r=store.get('state');let reason=null;
      r.onsuccess=()=>{
        if(expected!=null&&(r.result?.revision||0)!==expected){reason=new Error('另一个窗口已保存新数据，请先导出未保存草稿，再刷新合并');t.abort();return;}
        const next=(r.result?.revision||0)+1;
        store.put({data:clone(data),revision:next,fingerprint:fingerprint(data)},'state');store.put(clone(list),'backups');
        t.oncomplete=()=>resolve(next);
      };
      t.onerror=()=>reject(reason||t.error||new Error('本地数据库写入失败'));
      t.onabort=()=>reject(reason||t.error||new Error('本地数据库写入被取消'));
    });
  }
  async function open(seed){
    if(window.DASHBOARD_CLOUD||window.DASHBOARD_SNAPSHOT){status.backend='external';status.ready=true;return null;}
    if(!window.indexedDB){status.backend='legacy';if(error)throw error;status.ready=true;current=migrate(seed);return current;}
    if(!sourceRaw&&!error)prepareLegacy(localStorage.getItem(LEGACY));
    db=await new Promise((resolve,reject)=>{
      const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore('records');
      r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(new Error('数据库升级被其他窗口占用，请关闭其他工作台窗口后重试'));
    });
    db.onversionchange=()=>{db.close();status.ready=false;status.error='数据库版本已更新，请刷新';};
    const stored=await read('state');backups=retained((await read('backups'))||[]);
    if(stored){
      sourceRaw=JSON.stringify(stored);if(stored.fingerprint!==fingerprint(stored.data))throw new Error('本地数据库完整性校验失败，原记录已保留');
      current=migrate(stored.data);revision=stored.revision;error=null;
    }else{
      if(error)throw error;
      const legacy=sourceRaw?migrate(JSON.parse(sourceRaw)):migrate(seed);
      let old=[];try{old=JSON.parse(localStorage.getItem(BACKUPS)||'[]');}catch(_){/* Keep the raw legacy backup key for manual recovery. */}
      const usable=Array.isArray(old)?old.filter(b=>{try{return !!b.id&&!!validate(b.data);}catch(_){return false;}}):[];
      backups=retained([...usable,...(sourceRaw?[backup(legacy,'IndexedDB迁移前检查点',true)]:[])]);
      revision=await transaction(legacy,backups,0);current=legacy;
      // Remove the old keys only after the atomic state/checkpoint transaction commits.
      try{localStorage.removeItem(LEGACY);if(Array.isArray(old)&&usable.length===old.length)localStorage.removeItem(BACKUPS);localStorage.setItem('marketing-dashboard-idb-migrated-v1','1');}catch(_){/* The verified database remains authoritative even if browser preferences are unavailable. */}
    }
    status.backend='indexedDB';status.revision=revision;status.ready=true;return clone(current);
  }
  function enqueue(task){const work=queue.then(task,task);queue=work.catch(()=>{});return work;}
  function save(data,label='保存'){
    if(!status.ready||status.error)return Promise.reject(new Error(status.error||'正在读取本地数据，请稍候'));
    const next=migrate(data);pending=clone(next);
    const started=performance.now();
    status.pending++;
    window.dispatchEvent(new CustomEvent('dashboard:storage-busy'));
    const work=enqueue(async()=>{
      try{
        if(current&&fingerprint(current)===fingerprint(next)){pending=null;return true;}
        const list=current&&fingerprint(current)!==fingerprint(next)?retained([backup(current,label),...backups]):backups;
        if(db)revision=await transaction(next,list,revision);else localStorage.setItem(LEGACY,JSON.stringify(next));
        current=clone(next);backups=list;pending=null;status.revision=revision;
        window.dispatchEvent(new CustomEvent('dashboard:storage-saved'));return true;
      }catch(e){throw new Error((e.name==='QuotaExceededError'?`本机空间不足，数据未保存。本次数据约 ${(JSON.stringify(next).length*2/1048576).toFixed(1)} MB（估算）；请导出草稿与备份，释放空间后重试`:e.message)||'本地保存失败');}
    });
    const completed=work.finally(()=>{status.pending--;window.DashboardDiagnostics?.sample('localSave',performance.now()-started);window.dispatchEvent(new CustomEvent('dashboard:storage-busy'));});
    completed.catch(e=>window.dispatchEvent(new CustomEvent('dashboard:storage-error',{detail:{message:e.message}})));
    return completed;
  }
  function setBackups(list){
    const next=retained(list);for(const b of next)validate(b.data);
    return enqueue(async()=>{if(db)await new Promise((resolve,reject)=>{const t=db.transaction('records','readwrite');t.objectStore('records').put(next,'backups');t.oncomplete=resolve;t.onabort=t.onerror=()=>reject(t.error);});else localStorage.setItem(BACKUPS,JSON.stringify(next));backups=next;return true;});
  }
  function checkpoint(data,label='定时检查点'){return enqueue(async()=>{
    if(!status.ready||status.backend!=='indexedDB')return false;
    validate(data);if(backups.some(b=>fingerprint(b.data)===fingerprint(data)))return false;
    const list=retained([backup(data,label),...backups]);await new Promise((resolve,reject)=>{const t=db.transaction('records','readwrite');t.objectStore('records').put(list,'backups');t.oncomplete=resolve;t.onerror=t.onabort=()=>reject(t.error);});backups=list;return true;
  });}
  async function recover(data){
    const next=migrate(data);
    if(db){
      if(sourceRaw)await new Promise((resolve,reject)=>{const t=db.transaction('records','readwrite');t.objectStore('records').put({raw:sourceRaw,at:new Date().toISOString()},'quarantine-'+Date.now());t.oncomplete=resolve;t.onabort=t.onerror=()=>reject(t.error);});
      const stored=await read('state');const list=retained([...backups,backup(next,'恢复导入',true)]);revision=await transaction(next,list,stored?.revision||0);backups=list;
    }
    else localStorage.setItem(LEGACY,JSON.stringify(next));
    current=next;error=null;sourceRaw='';status.error='';status.ready=true;return clone(next);
  }
  window.DashboardDataRuntime={status,validate,migrate,prepareLegacy,open,save,setBackups,checkpoint,recover,fingerprint,backups:()=>clone(backups),recoveryText:()=>sourceRaw,draft:()=>pending&&clone(pending),fail:e=>{status.ready=false;status.error=e.message;},version:VERSION};
})();
