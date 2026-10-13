(function(){
  'use strict';
  const indexes=new WeakMap();
  function index(data){
    const refs=[data.channels?.tier1,data.channels?.tier2,data.channels?.tier4,data.activities,data.customers];
    const old=indexes.get(data);if(old&&refs.every((r,i)=>r===old.refs[i]))return old.value;
    const map=(rows,key)=>Object.fromEntries((rows||[]).map(row=>[row[key],row]));
    const value={t1:map(refs[0],'id'),t2:map(refs[1],'id'),t4:map(refs[2],'id'),act:map(refs[3],'code'),cust:map(refs[4],'id')};
    indexes.set(data,{refs,value});return value;
  }
  function invalidate(data){if(data)indexes.delete(data);}
  function activityCodes(customer,m){return [...new Set([...(customer.activity_codes||[]),m.t4[customer.tier4_id]?.tier3_code].filter(code=>m.act[code]))];}
  function attribution(customer,{mode='primary',selected='all'}={},m){
    const codes=activityCodes(customer,m),act=selected!=='all'?m.act[selected]:null,fallback=customer.tier2_id;
    if(act){if(!codes.includes(act.code)||(mode==='primary'&&codes[0]!==act.code))return [];return [{tier2_id:act.tier2_id,code:act.code,weight:mode==='split'?1/Math.max(1,codes.length):1}];}
    if(mode==='primary'){const code=codes[0]||null,tier2=code?m.act[code]?.tier2_id:fallback;return tier2?[{tier2_id:tier2,code,weight:1}]:[];}
    if(!codes.length)return fallback?[{tier2_id:fallback,code:null,weight:1}]:[];
    const units=new Map();for(const code of codes){const tier2=m.act[code]?.tier2_id;if(!tier2)continue;if(!units.has(tier2))units.set(tier2,{tier2_id:tier2,code,weight:0});units.get(tier2).weight+=mode==='split'?1/codes.length:1;}return [...units.values()];
  }
  window.DashboardBusinessCore={index,invalidate,activityCodes,attribution};
})();
