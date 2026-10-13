(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.DashboardMetrics=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';

  const DAY=86400000;
  const CLOSED_DESIGN=new Set(['completed','cancelled','paused']);
  const WIP_DESIGN=new Set(['in_progress','project_contact','analysis','positioning','ideation','demo','refinement','production','waiting_confirm','revision']);
  const text=value=>String(value??'').trim();
  const number=value=>Number.isFinite(Number(value))?Number(value):0;
  const dateKey=value=>text(value).slice(0,10);
  const validDate=value=>{
    const key=dateKey(value),stamp=Date.parse(`${key}T00:00:00Z`);
    return /^\d{4}-\d{2}-\d{2}$/.test(key)&&Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===key;
  };
  const utcDate=value=>validDate(value)?Date.parse(`${dateKey(value)}T00:00:00Z`):NaN;
  const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
  const ratio=(numerator,denominator)=>Number(denominator)>0?Number(numerator)/Number(denominator):null;
  const median=values=>{
    const rows=(values||[]).map(Number).filter(Number.isFinite).sort((a,b)=>a-b);
    if(!rows.length)return null;
    const middle=Math.floor(rows.length/2);
    return rows.length%2?rows[middle]:(rows[middle-1]+rows[middle])/2;
  };
  const dayDifference=(start,end)=>{
    const from=utcDate(start),to=utcDate(end);
    return Number.isFinite(from)&&Number.isFinite(to)?Math.round((to-from)/DAY):null;
  };
  const monthBounds=month=>{
    const match=text(month).match(/^(\d{4})-(\d{2})$/);
    if(!match)return null;
    const year=Number(match[1]),index=Number(match[2])-1;
    if(index<0||index>11)return null;
    const start=Date.UTC(year,index,1),end=Date.UTC(year,index+1,0);
    return {start,end};
  };
  const windowDays=value=>{
    const days=Number(value);
    return [30,60,90].includes(days)?days:null;
  };
  function revenueRowInWindow(row,signDate,days){
    const range=monthBounds(row?.month),start=utcDate(signDate),span=windowDays(days);
    if(!range||!Number.isFinite(start)||!span)return false;
    const end=start+span*DAY;
    return range.end>=start&&range.start<=end;
  }
  function revenueAttribution({customers=[],revenues=[],days=30,customerFilter=null,revenueFilter=null}={}){
    const span=windowDays(days);
    if(!span)throw new Error('收入观察窗只支持30、60或90天');
    const revenueByCustomer=new Map();
    (revenues||[]).forEach(row=>{
      const id=text(row?.customer);if(!id)return;
      if(!revenueByCustomer.has(id))revenueByCustomer.set(id,[]);
      revenueByCustomer.get(id).push(row);
    });
    let amount=0,eligible=0,missingSignDate=0,includedRows=0;
    const customerAmounts=[];
    (customers||[]).forEach(customer=>{
      if(customerFilter&&!customerFilter(customer))return;
      const id=text(customer?.id),sign=dateKey(customer?.sign_date);
      if(!validDate(sign)){missingSignDate++;return;}
      eligible++;
      let customerAmount=0,rowCount=0;
      (revenueByCustomer.get(id)||[]).forEach(row=>{
        if(revenueFilter&&!revenueFilter(row,customer))return;
        if(!revenueRowInWindow(row,sign,span))return;
        customerAmount+=number(row?.amount);rowCount++;
      });
      amount+=customerAmount;includedRows+=rowCount;
      customerAmounts.push({customer_id:id,sign_date:sign,amount:customerAmount,revenue_rows:rowCount});
    });
    const population=eligible+missingSignDate;
    return {days:span,amount,eligible_customers:eligible,missing_sign_date:missingSignDate,sign_date_coverage:population?eligible/population:null,included_revenue_rows:includedRows,precision:'monthly_bucket',customer_amounts:customerAmounts};
  }
  function designDelivery(rows=[],options={}){
    const asOf=validDate(options.asOf)?dateKey(options.asOf):new Date().toISOString().slice(0,10);
    const wipLimit=clamp(Math.round(number(options.wipLimit)||12),1,999);
    const list=Array.isArray(rows)?rows:[];
    const active=list.filter(row=>!CLOSED_DESIGN.has(text(row?.status))&&text(row?.status)!=='legacy_unrecorded');
    const completed=list.filter(row=>text(row?.status)==='completed');
    const scheduledCompleted=completed.filter(row=>validDate(row?.due_date)&&validDate(row?.completed_at));
    const onTime=scheduledCompleted.filter(row=>utcDate(row.completed_at)<=utcDate(row.due_date));
    const cycleDays=completed.map(row=>dayDifference(row?.planned_start||row?.created_at,row?.completed_at)).filter(value=>value!=null&&value>=0);
    const backlogAges=active.map(row=>dayDifference(row?.planned_start||row?.created_at,asOf)).filter(value=>value!=null&&value>=0);
    const wip=active.filter(row=>WIP_DESIGN.has(text(row?.status)));
    const overdue=active.filter(row=>validDate(row?.due_date)&&utcDate(row.due_date)<utcDate(asOf));
    const legacySources=new Set(['history_pool','document_import_pool','document_import_intake']);
    const reworkTracked=completed.filter(row=>!legacySources.has(text(row?.source))||row?.request_details?.rework_tracked===true);
    const reworked=reworkTracked.filter(row=>number(row?.rework_rounds)>0);
    const reworkRounds=reworkTracked.reduce((sum,row)=>sum+Math.max(0,number(row?.rework_rounds)),0);
    return {
      total:list.length,
      active:active.length,
      completed:completed.length,
      wip:wip.length,
      wip_limit:wipLimit,
      wip_utilization:wipLimit?wip.length/wipLimit:null,
      wip_over_limit:Math.max(0,wip.length-wipLimit),
      overdue:overdue.length,
      overdue_rate:ratio(overdue.length,active.length),
      on_time:onTime.length,
      scheduled_completed:scheduledCompleted.length,
      on_time_rate:ratio(onTime.length,scheduledCompleted.length),
      on_time_coverage:ratio(scheduledCompleted.length,completed.length),
      median_cycle_days:median(cycleDays),
      cycle_coverage:ratio(cycleDays.length,completed.length),
      reworked:reworked.length,
      rework_rate:ratio(reworked.length,reworkTracked.length),
      rework_coverage:ratio(reworkTracked.length,completed.length),
      rework_tracked:reworkTracked.length,
      rework_rounds:reworkRounds,
      median_backlog_age_days:median(backlogAges),
      backlog_age_coverage:ratio(backlogAges.length,active.length),
      backlog_over_30_days:backlogAges.filter(value=>value>30).length,
      as_of:asOf
    };
  }

  return {ratio,median,dayDifference,monthBounds,revenueRowInWindow,revenueAttribution,designDelivery};
});
