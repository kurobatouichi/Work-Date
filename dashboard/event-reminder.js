(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports) module.exports=api;
  else root.DashboardEventReminders=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';

  const DEFAULT_DAYS=7;
  const EXCLUDED_STATUSES=new Set(['不参与','已取消','已完成']);

  function dateKey(value){
    const key=String(value||'').trim().slice(0,10);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(key)) return '';
    const [year,month,day]=key.split('-').map(Number);
    const parsed=new Date(Date.UTC(year,month-1,day));
    return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===key?key:'';
  }

  function todayInTimeZone(timeZone='Asia/Shanghai',now=new Date()){
    return new Intl.DateTimeFormat('sv-SE',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  }

  function addDays(value,days){
    const key=dateKey(value);
    if(!key) return '';
    const [year,month,day]=key.split('-').map(Number);
    const parsed=new Date(Date.UTC(year,month-1,day));
    parsed.setUTCDate(parsed.getUTCDate()+Number(days||0));
    return parsed.toISOString().slice(0,10);
  }

  function upcoming(events,options={}){
    const today=dateKey(options.today)||todayInTimeZone();
    const days=Number.isFinite(Number(options.days))?Math.max(0,Math.floor(Number(options.days))):DEFAULT_DAYS;
    const endDate=addDays(today,days);
    const excluded=new Set(options.excludedStatuses||EXCLUDED_STATUSES);
    return (Array.isArray(events)?events:[]).filter(event=>{
      if(!event||event.archived===true||event.deleted_at||event.active===false) return false;
      if(excluded.has(String(event.status||'').trim())) return false;
      const startDate=dateKey(event.start_date);
      return Boolean(startDate&&startDate>=today&&startDate<=endDate);
    }).sort((a,b)=>{
      const byDate=dateKey(a.start_date).localeCompare(dateKey(b.start_date));
      return byDate||String(a.name||'').localeCompare(String(b.name||''),'zh-CN');
    });
  }

  function snapshot(events,options={}){
    const today=dateKey(options.today)||todayInTimeZone();
    const days=Number.isFinite(Number(options.days))?Math.max(0,Math.floor(Number(options.days))):DEFAULT_DAYS;
    const items=upcoming(events,{...options,today,days});
    return {
      count:items.length,
      days,
      today,
      endDate:addDays(today,days),
      nearestDate:items[0]?dateKey(items[0].start_date):'',
      nearestName:items[0]?.name||'',
      items
    };
  }

  return {DEFAULT_DAYS,dateKey,todayInTimeZone,addDays,upcoming,snapshot};
});
