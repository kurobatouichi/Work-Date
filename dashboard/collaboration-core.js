(function(){
  'use strict';

  const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
  const signature = value => JSON.stringify(value === undefined ? null : value);
  const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const RECORD_KEYS = [
    'id','code','customer','channel_id','name'
  ];

  function recordKey(item){
    if(!isObject(item)) return null;
    for(const key of RECORD_KEYS){
      const value=item[key];
      if(value !== undefined && value !== null && String(value).trim()) return `${key}:${String(value)}`;
    }
    return null;
  }

  function keyedArray(list){
    if(!Array.isArray(list)) return null;
    const map=new Map();
    for(const item of list){
      const key=recordKey(item);
      if(!key || map.has(key)) return null;
      map.set(key,item);
    }
    return map;
  }

  function mergeThreeWay(base, local, remote){
    const conflicts=[];

    function mergeValue(a,b,c,path){
      const sa=signature(a), sb=signature(b), sc=signature(c);
      if(sb===sa) return clone(c);
      if(sc===sa || sb===sc) return clone(b);

      if(Array.isArray(a) && Array.isArray(b) && Array.isArray(c)){
        const am=keyedArray(a), bm=keyedArray(b), cm=keyedArray(c);
        if(am && bm && cm){
          const order=[...b.map(recordKey),...c.map(recordKey)].filter((key,index,list)=>key&&list.indexOf(key)===index);
          const merged=[];
          for(const key of order){
            const hasA=am.has(key), hasB=bm.has(key), hasC=cm.has(key);
            if(!hasB && !hasC) continue;
            if(!hasB){
              if(!hasA){
                merged.push(clone(cm.get(key)));
                continue;
              }
              if(hasA && signature(cm.get(key))!==signature(am.get(key))){
                conflicts.push({path:`${path}[${key}]`,reason:'本地删除、云端修改'});
                merged.push(clone(cm.get(key)));
              }
              continue;
            }
            if(!hasC){
              if(!hasA){
                merged.push(clone(bm.get(key)));
                continue;
              }
              if(hasA && signature(bm.get(key))!==signature(am.get(key))){
                conflicts.push({path:`${path}[${key}]`,reason:'云端删除、本地修改'});
                merged.push(clone(bm.get(key)));
              }
              continue;
            }
            merged.push(mergeValue(hasA?am.get(key):undefined,bm.get(key),cm.get(key),`${path}[${key}]`));
          }
          return merged;
        }
      }

      if(isObject(a) && isObject(b) && isObject(c)){
        const output={};
        const keys=[...new Set([...Object.keys(a),...Object.keys(b),...Object.keys(c)])];
        for(const key of keys){
          if(path==='data.meta' && key==='updated_at'){
            output[key]=b[key] || c[key] || a[key] || new Date().toISOString();
            continue;
          }
          const next=mergeValue(a[key],b[key],c[key],`${path}.${key}`);
          if(next!==undefined) output[key]=next;
        }
        return output;
      }

      conflicts.push({path,reason:'同一字段被同时修改',local:clone(b),remote:clone(c)});
      return clone(b);
    }

    const merged=mergeValue(base||{},local||{},remote||{},'data');
    return {merged,conflicts,autoMerged:conflicts.length===0};
  }

  function appendChange(data,label,actor,view){
    if(!data || typeof data!=='object') return null;
    data.meta=data.meta||{};
    const item={
      id:`LOG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,6)}`,
      at:new Date().toISOString(),
      actor:String(actor||'本地用户'),
      label:String(label||'保存数据'),
      view:String(view||'')
    };
    const list=Array.isArray(data.meta.change_log)?data.meta.change_log:[];
    data.meta.change_log=[item,...list.filter(x=>x&&x.id!==item.id)].slice(0,120);
    return item;
  }

  window.DashboardCollaboration={mergeThreeWay,appendChange,recordKey};
})();
