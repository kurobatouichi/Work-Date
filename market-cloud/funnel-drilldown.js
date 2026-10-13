(function(){
  'use strict';

  const STAGES=[
    {id:'activities',label:'渠道活动',icon:'waypoints'},
    {id:'leads',label:'总线索',icon:'users'},
    {id:'valid',label:'有效线索',icon:'user-check'},
    {id:'opportunities',label:'商机',icon:'briefcase-business'},
    {id:'customers',label:'签约客户',icon:'badge-check'},
    {id:'revenue',label:'营业额',icon:'circle-dollar-sign',money:true}
  ];
  const ui={stage:'leads',query:'',tier2:'all',owner:'all',recordStatus:'all',snapshot:null,records:[],revenueDetail:null};
  const text=value=>String(value??'').trim();
  const number=value=>Number.isFinite(Number(value))?Number(value):0;
  const escapeHtml=value=>typeof esc==='function'?esc(value):text(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const uniqueBy=(rows,keyFn)=>[...new Map(rows.map(row=>[keyFn(row),row])).values()];
  const money=value=>`¥${number(value).toLocaleString('zh-CN',{minimumFractionDigits:0,maximumFractionDigits:2})}`;
  const count=value=>number(value).toLocaleString('zh-CN',{maximumFractionDigits:2});

  function options(){return Object.assign({},state?.filters||{});}
  function stageDef(id=ui.stage){return STAGES.find(stage=>stage.id===id)||STAGES[1];}
  function mapData(){return typeof maps==='function'?maps():{t1:{},t2:{},act:{},cust:{}};}
  function currentTotals(){
    const total=totalAgg(aggregateByTier2());
    total.signed=signedCustomerIds().size;
    return total;
  }
  function channelName(tier2Id,m=mapData()){
    const tier2=m.t2[tier2Id],tier1=tier2?m.t1[tier2.tier1_id]:null;
    return [tier1?.name,tier2?.name].filter(Boolean).join(' / ')||tier2Id||'未归类';
  }
  function activityName(activity){return activity?.name||activity?.code||'未命名渠道活动';}
  function leadTitle(lead){return lead?.company||lead?.contact||lead?.id||'未命名线索';}
  function customerTitle(customer){return customer?.short||customer?.name||customer?.id||'未命名客户';}
  function statusLabel(value){
    return ({new:'新线索',contacted:'已联系',valid:'有效线索',opportunity:'商机',converted:'已转化',invalid:'无效',paused:'暂停'})[value]||value||'未标状态';
  }
  function scopeText(){
    const m=mapData(),filters=state.filters||{},parts=[];
    try{parts.push(rangeLabel(resolvedRangeState(filters)));}catch(_){parts.push('累计');}
    if(filters.tier3!=='all')parts.push(m.act[filters.tier3]?.name||filters.tier3);
    else if(filters.tier2!=='all')parts.push(channelName(filters.tier2,m));
    else if(filters.tier1!=='all')parts.push(m.t1[filters.tier1]?.name||filters.tier1);
    else parts.push('全部渠道');
    const revenueView=filters.revenueView==='new'?'新客户收入':filters.revenueView==='existing'?'老客户收入':'全部收入';
    parts.push(revenueView);
    try{parts.push(attributionModeLabel(filters.attributionMode));}catch(_){parts.push('主来源归因');}
    return parts.join(' · ');
  }
  function activityRows(opts,m){
    return (state.data.activities||[]).filter(activity=>{
      const inPeriod=activityPeriodOK(activity,opts),pool=leadCountForActivity(activity.code,opts);
      return (inPeriod||pool)&&channelOK(activity.tier2_id,opts)&&activityTier3OK(activity,opts);
    }).map(activity=>{
      const breakdown=activityLeadBreakdown(activity,opts);
      return {
        id:`activity:${activity.code}`,recordType:'activity',recordId:activity.code,
        title:activityName(activity),date:activity.date||'',owner:'',tier2Id:activity.tier2_id,
        channel:channelName(activity.tier2_id,m),metric:`${count(breakdown.total)} 条线索`,
        meta:[activity.date,activityMetricModeLabel(breakdown.mode)].filter(Boolean).join(' · '),counted:true,activity
      };
    });
  }
  function linkedLeadRows(activities,opts,m,kind){
    const rows=[];
    activities.forEach(record=>{
      const activity=record.activity,mode=activityMetricMode(activity),contributes=mode!=='manual';
      activityLeadList(activity,opts).forEach(lead=>{
        const valid=leadCountsAsValid(lead);
        const opportunity=lead.is_opportunity===true||['opportunity','converted'].includes(lead.status);
        if(kind==='valid'&&!valid)return;
        if(kind==='opportunities'&&!opportunity)return;
        rows.push({
          id:`lead:${lead.id||`${activity.code}:${lead.date}:${leadTitle(lead)}`}`,recordType:'lead',recordId:lead.id,
          title:leadTitle(lead),date:lead.date||'',owner:lead.owner||'',tier2Id:activity.tier2_id,
          channel:channelName(activity.tier2_id,m),metric:statusLabel(lead.status),
          meta:[activityName(activity),lead.contact,lead.phone].filter(Boolean).join(' · '),counted:contributes,
          excludedReason:contributes?'':'该渠道采用“仅手填”口径，此明细未计入汇总',lead,activity
        });
      });
    });
    return uniqueBy(rows,row=>row.id);
  }
  function customerRows(opts,m){
    const ids=signedCustomerIds(opts);
    return (state.data.customers||[]).filter(customer=>ids.has(customer.id)).map(customer=>{
      const codes=customerActivityCodes(customer,m),activity=m.act[codes[0]],tier2Id=activity?.tier2_id||customer.tier2_id||'';
      return {
        id:`customer:${customer.id}`,recordType:'customer',recordId:customer.id,title:customerTitle(customer),
        date:customer.sign_date||'',owner:customer.owner||'',tier2Id,channel:channelName(tier2Id,m),
        metric:customer.sign_date||customer.sign_year||'已签约',meta:codes.map(code=>m.act[code]?.name||code).filter(Boolean).join(' / ')||'未关联三级来源',counted:true,customer
      };
    });
  }
  function revenueUnits(customer,opts,m){
    const selected=opts.tier3&&opts.tier3!=='all'?m.act[opts.tier3]:null;
    return customerAttributionUnits(customer,opts,m).filter(unit=>unit.tier2_id&&channelOK(unit.tier2_id,opts)&&(!selected||selected.tier2_id===unit.tier2_id));
  }
  function revenueCandidates(opts,m){
    const range=rangeFromOpts(opts),current=String(new Date().getFullYear());
    const known=[current,text(range.start).slice(0,4),text(range.end).slice(0,4),...(state.data.revenues||[]).map(row=>text(row.month).slice(0,4)),
      ...(state.data.customers||[]).map(customer=>text(customerSignMonth(customer)).slice(0,4))].filter(year=>/^\d{4}$/.test(year)).sort();
    const start=Number((range.start||known[0]).slice(0,4)),end=Number((range.end||known[known.length-1]).slice(0,4)),rows=[];
    for(let year=start;year<=end;year++){
      const months=Array.from({length:12},(_,i)=>`${year}-${String(i+1).padStart(2,'0')}`).filter(month=>revenuePeriodOK(month,opts));
      if(!months.length)continue;
      (state.data.customers||[]).forEach(customer=>{
        const signed=customerSignMonth(customer);
        if((signed&&signed>months[months.length-1])||!revenueRowMatchesView({month:months[0]},customer,opts))return;
        revenueUnits(customer,opts,m).forEach(unit=>rows.push({recordType:'revenue',recordId:customer.id,
          title:customerTitle(customer),date:String(year),owner:customer.owner||'',tier2Id:unit.tier2_id,
          channel:channelName(unit.tier2_id,m),customer}));
      });
    }
    return rows;
  }
  function revenueRows(opts,m){
    const rows=[];
    (state.data.revenues||[]).forEach(revenue=>{
      const customer=m.cust[revenue.customer];
      if(!customer||!revenuePeriodOK(revenue.month,opts)||!revenueRowMatchesView(revenue,customer,opts))return;
      revenueUnits(customer,opts,m).forEach((unit,index)=>{
        const attributed=number(revenue.amount)*number(unit.weight),activity=unit.code?m.act[unit.code]:null;
        rows.push({
          id:`revenue:${revenue.customer}:${revenue.month}:${unit.code||unit.tier2_id}:${index}`,recordType:'revenue',recordId:revenue.customer,
          title:customerTitle(customer),date:revenue.month||'',owner:customer.owner||'',tier2Id:unit.tier2_id,
          channel:channelName(unit.tier2_id,m),metric:money(attributed),amount:attributed,weight:number(unit.weight),
          meta:[revenue.month,activity?.name||'二级渠道归因',`权重 ${(number(unit.weight)*100).toFixed(1)}%`,`原始 ${money(revenue.amount)}`].join(' · '),counted:true,customer,revenue
        });
      });
    });
    return rows;
  }
  function customerRevenueTotals(records){
    const totals=new Map();
    records.forEach(row=>{
      if(!row.recordId)return;
      totals.set(row.recordId,(totals.get(row.recordId)||0)+number(row.amount));
    });
    return totals;
  }
  function metric(summary,records,{moneyStage=false}={}){
    const traceable=moneyStage?records.reduce((sum,row)=>sum+number(row.amount),0):records.filter(row=>row.counted!==false).length;
    const gap=Math.max(0,number(summary)-traceable),coverage=number(summary)>0?Math.min(1,traceable/number(summary)):null;
    return {summary:number(summary),traceable,gap,coverage,recordCount:records.length};
  }
  function collect(){
    const opts=options(),m=mapData(),totals=currentTotals(),activities=activityRows(opts,m);
    const leads=linkedLeadRows(activities,opts,m,'leads');
    const valid=linkedLeadRows(activities,opts,m,'valid');
    const opportunities=linkedLeadRows(activities,opts,m,'opportunities');
    const revenue=revenueRows(opts,m),customerTotals=customerRevenueTotals(revenue);
    const customers=customerRows(opts,m).map(row=>{
      const revenueTotal=customerTotals.get(row.recordId)||0;
      return {...row,revenueTotal,revenueMetric:money(revenueTotal),metric:money(revenueTotal)};
    });
    const stages={
      activities:{records:activities,metric:metric(activities.length,activities)},
      leads:{records:leads,metric:metric(totals.leads,leads)},
      valid:{records:valid,metric:metric(totals.valid_customers,valid)},
      opportunities:{records:opportunities,metric:metric(totals.opportunities,opportunities)},
      customers:{records:customers,metric:metric(totals.signed,customers)},
      revenue:{records:revenue,metric:metric(totals.revenue,revenue,{moneyStage:true})}
    };
    return {scope:scopeText(),opts,totals,stages,revenueCandidates:revenueCandidates(opts,m),collectedAt:new Date().toISOString()};
  }
  function formatMetric(value,moneyStage){return moneyStage?money(value):count(value);}
  function stageTabs(snapshot){
    return STAGES.map(stage=>{
      const active=stage.id===ui.stage,value=snapshot.stages[stage.id].metric.summary;
      return `<button type="button" role="tab" aria-selected="${active}" class="${active?'active':''}" data-funnel-tab="${stage.id}"><i data-lucide="${stage.icon}" aria-hidden="true"></i><span>${stage.label}</span><b>${formatMetric(value,stage.money)}</b></button>`;
    }).join('');
  }
  function filterOptions(records){
    const m=mapData();
    const tier2s=[...new Set(records.map(row=>row.tier2Id).filter(Boolean))].sort((a,b)=>channelName(a,m).localeCompare(channelName(b,m),'zh'));
    const owners=[...new Set(records.map(row=>text(row.owner)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh'));
    if(ui.tier2!=='all'&&!tier2s.includes(ui.tier2))ui.tier2='all';
    if(ui.owner!=='all'&&ui.owner!=='__unassigned'&&!owners.includes(ui.owner))ui.owner='all';
    const tier2=document.getElementById('funnel-drilldown-tier2'),owner=document.getElementById('funnel-drilldown-owner');
    if(tier2){tier2.innerHTML='<option value="all">全部渠道</option>'+tier2s.map(id=>`<option value="${escapeHtml(id)}">${escapeHtml(channelName(id,m))}</option>`).join('');tier2.value=ui.tier2;}
    if(owner){owner.innerHTML='<option value="all">全部负责人</option><option value="__unassigned">未分配</option>'+owners.map(value=>`<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join('');owner.value=ui.owner;}
  }
  function filteredRecords(records){
    const query=text(ui.query).toLowerCase();
    return records.filter(row=>{
      if(ui.tier2!=='all'&&row.tier2Id!==ui.tier2)return false;
      if(ui.owner!=='all'&&(ui.owner==='__unassigned'?!!text(row.owner):row.owner!==ui.owner))return false;
      return !query||[row.title,row.meta,row.channel,row.owner,row.date,row.metric].some(value=>text(value).toLowerCase().includes(query));
    });
  }
  function annualRevenueRows(records){
    const grouped=new Map();
    [...ui.snapshot.revenueCandidates,...records].filter(row=>(ui.tier2==='all'||row.tier2Id===ui.tier2)&&
      (ui.owner==='all'||(ui.owner==='__unassigned'?!text(row.owner):row.owner===ui.owner))).forEach(row=>{
      const year=text(row.date).slice(0,4),id=JSON.stringify([row.recordId,year]);
      if(!grouped.has(id))grouped.set(id,{...row,id,year,date:year,amount:0,months:{},sources:[],channels:new Set()});
      const group=grouped.get(id);
      group.channels.add(row.channel);
      if(row.revenue){
        group.amount+=number(row.amount);
        group.months[row.date]=(group.months[row.date]||0)+number(row.amount);
        group.sources.push(row);
      }
    });
    const query=text(ui.query).toLowerCase();
    return [...grouped.values()].filter(row=>ui.recordStatus==='all'||(ui.recordStatus==='recorded')===(row.sources.length>0))
      .map(row=>({...row,metric:row.sources.length?money(row.amount):'—',channel:[...row.channels].join('、'),
      meta:`${row.year} 年 · ${row.sources.length?Object.keys(row.months).length+' 个月有记录':'未录入'} · 按当前筛选及归因口径合计`
    })).filter(row=>!query||[row.title,row.customer?.name,row.customer?.contact,row.owner,row.channel,row.meta,...Object.keys(row.months)].some(value=>text(value).toLowerCase().includes(query)))
      .sort((a,b)=>a.title.localeCompare(b.title,'zh-CN')||b.year.localeCompare(a.year)||a.recordId.localeCompare(b.recordId));
  }
  function revenueTrend(row,months){
    const values=months.map(month=>row.months[month]).filter(value=>value!==undefined);
    const low=Math.min(0,...values),high=Math.max(0,...values),span=high-low||1;
    const x=index=>88+index*54,y=value=>220-(value-low)/span*180;
    const ticks=[0,.5,1].map(part=>{const value=low+span*part,yy=y(value);return `<line class="trend-grid" x1="88" x2="682" y1="${yy}" y2="${yy}"/><text class="trend-label" x="78" y="${yy+4}" text-anchor="end">${escapeHtml(money(value))}</text>`;}).join('');
    // Missing months break the line; they are not zero revenue.
    let connected=false;
    const path=months.map((month,index)=>{const value=row.months[month];if(value===undefined){connected=false;return '';}
      const command=connected?'L':'M';connected=true;return `${command}${x(index)},${y(value)}`;}).join(' ');
    const points=months.map((month,index)=>`<text class="trend-label" x="${x(index)}" y="250" text-anchor="middle">${index+1}月</text>${row.months[month]===undefined?'':`<circle class="trend-dot" cx="${x(index)}" cy="${y(row.months[month])}" r="4" fill="var(--c-primary)"><title>${escapeHtml(month+' · '+money(row.months[month]))}</title></circle>`}`).join('');
    return `<svg viewBox="0 0 720 270" role="img" aria-label="${escapeHtml(row.title+' '+row.year+'年月度营业额走势')}" class="funnel-revenue-chart">${ticks}<path d="${path}" fill="none" stroke="var(--c-primary)" stroke-width="2"/>${points}</svg>`;
  }
  function renderRevenueDetail(row){
    const months=Array.from({length:12},(_,i)=>`${row.year}-${String(i+1).padStart(2,'0')}`);
    document.getElementById('funnel-drilldown-list').innerHTML=`<section class="funnel-revenue-detail">
      <div class="funnel-revenue-heading"><button type="button" class="toolbtn small" data-funnel-back><i data-lucide="arrow-left" aria-hidden="true"></i>返回客户列表</button><h3>${escapeHtml(row.title)} · ${escapeHtml(row.year)} 年</h3><strong>${escapeHtml(row.metric)}</strong></div>
      <p>${escapeHtml(row.meta)} · ${escapeHtml(row.channel)} · ${escapeHtml(row.owner||'未分配')}</p>
      <div class="funnel-revenue-chart-scroll">${revenueTrend(row,months)}</div>
      <table class="funnel-revenue-months"><caption>月度金额（元）</caption><thead><tr><th scope="col">月份</th><th scope="col">营业额</th><th scope="col">记录状态</th></tr></thead><tbody>${months.map(month=>{
        const inRange=revenuePeriodOK(month,ui.snapshot.opts),present=Object.prototype.hasOwnProperty.call(row.months,month);
        return `<tr><th scope="row">${escapeHtml(month)}</th><td>${present?escapeHtml(money(row.months[month])):'—'}</td><td>${present?'已录入':inRange?'无匹配记录':'不在筛选范围'}</td></tr>`;
      }).join('')}</tbody><tfoot><tr><th scope="row">合计</th><td>${escapeHtml(row.metric)}</td><td>当前筛选范围</td></tr></tfoot></table>
    </section>`;
  }
  function renderSummary(stage,snapshot){
    const host=document.getElementById('funnel-drilldown-kpis');if(!host)return;
    const metric=snapshot.stages[stage.id].metric,coverage=metric.coverage==null?'—':`${(metric.coverage*100).toFixed(1)}%`;
    host.innerHTML=`
      <div><span>当前汇总值</span><b>${formatMetric(metric.summary,stage.money)}</b><small>与首页同口径</small></div>
      <div><span>可追溯${stage.money?'金额':'明细'}</span><b>${formatMetric(metric.traceable,stage.money)}</b><small>${metric.recordCount} 条来源记录</small></div>
      <div class="${metric.gap>0?'warn':''}"><span>手工汇总差额</span><b>${formatMetric(metric.gap,stage.money)}</b><small>${metric.gap>0?'来自手填或未关联数据':'汇总已完整追溯'}</small></div>
      <div><span>追溯覆盖率</span><b>${coverage}</b><small>可追溯 / 当前汇总</small></div>`;
  }
  function renderRows(records,stage){
    const host=document.getElementById('funnel-drilldown-list'),countHost=document.getElementById('funnel-drilldown-count');if(!host)return;
    const filtered=stage.id==='revenue'?annualRevenueRows(records):filteredRecords(records);ui.records=filtered;
    const detail=stage.id==='revenue'&&filtered.find(row=>row.id===ui.revenueDetail);
    if(!detail)ui.revenueDetail=null;
    if(countHost)countHost.textContent=stage.id==='revenue'?`${new Set(filtered.map(row=>row.recordId)).size} 个客户 · ${filtered.length} 条年度记录`:`${filtered.length} 条记录`;
    if(detail){renderRevenueDetail(detail);return;}
    if(!filtered.length){host.innerHTML='<div class="funnel-drilldown-empty"><i data-lucide="search-x" aria-hidden="true"></i><b>当前条件下没有可追溯明细</b><span>手工汇总差额仍会保留在上方，不会被隐藏。</span></div>';return;}
    host.innerHTML=filtered.map(row=>`<article class="funnel-record ${row.counted===false?'excluded':''}">
      <div class="funnel-record-icon"><i data-lucide="${stage.icon}" aria-hidden="true"></i></div>
      <div class="funnel-record-main"><div><b>${escapeHtml(row.title)}</b>${row.counted===false?'<span class="funnel-record-flag">未计入汇总</span>':''}</div><p>${escapeHtml(row.meta||'暂无补充信息')}</p><small>${escapeHtml([row.channel,row.owner||'未分配',row.date].filter(Boolean).join(' · '))}</small>${row.excludedReason?`<em>${escapeHtml(row.excludedReason)}</em>`:''}</div>
      ${stage.id==='customers'?`<strong class="funnel-record-revenue"><small>筛选期营业额</small>${escapeHtml(row.revenueMetric||'¥0')}</strong>`:`<strong>${escapeHtml(row.metric||'')}</strong>`}
      <button type="button" class="toolbtn small" data-funnel-record="${escapeHtml(row.id)}"><i data-lucide="arrow-up-right" aria-hidden="true"></i><span>打开记录</span></button>
    </article>`).join('');
  }
  function render(){
    const modal=document.getElementById('funnel-drilldown-modal');if(!modal)return;
    const snapshot=collect(),stage=stageDef();ui.snapshot=snapshot;
    const tabs=document.getElementById('funnel-drilldown-tabs'),scope=document.getElementById('funnel-drilldown-scope'),title=document.getElementById('funnel-drilldown-title');
    if(title)title.textContent=stage.id==='customers'?'签约客户明细':stage.id==='revenue'?'客户营业额明细':`经营贡献 · ${stage.label}`;
    if(tabs)tabs.innerHTML=stageTabs(snapshot);if(scope)scope.textContent=snapshot.scope;
    const records=snapshot.stages[stage.id].records;
    document.getElementById('funnel-drilldown-status-field').hidden=stage.id!=='revenue';
    document.getElementById('funnel-drilldown-status').value=ui.recordStatus;
    filterOptions(stage.id==='revenue'?[...snapshot.revenueCandidates,...records]:records);renderSummary(stage,snapshot);renderRows(records,stage);
    requestAnimationFrame(()=>{try{window.lucide?.createIcons({attrs:{'aria-hidden':'true'}});}catch(_){}});
  }
  function openStage(stage='leads'){
    ui.stage=STAGES.some(item=>item.id===stage)?stage:'leads';ui.query='';ui.tier2='all';ui.owner='all';ui.recordStatus='all';ui.revenueDetail=null;
    const input=document.getElementById('funnel-drilldown-query');if(input)input.value='';
    render();document.getElementById('funnel-drilldown-modal')?.classList.add('show');
  }
  function close(){document.getElementById('funnel-drilldown-modal')?.classList.remove('show');}
  function openRecord(id){
    const row=ui.records.find(record=>record.id===id)||ui.snapshot?.stages?.[ui.stage]?.records?.find(record=>record.id===id);if(!row)return;
    if(row.recordType==='revenue'){
      ui.revenueDetail=row.id;renderRevenueDetail(row);refreshIcons();
      document.querySelector('[data-funnel-back]')?.focus();return;
    }
    close();
    if(row.recordType==='activity'&&typeof editActivity==='function')editActivity(row.recordId);
    else if(row.recordType==='lead'&&row.recordId&&typeof editLead==='function')editLead(row.recordId);
    else if(row.recordType==='customer'&&typeof editCustomer==='function')editCustomer(row.recordId);
    else if(typeof toast==='function')toast('该汇总来源没有可直接打开的业务记录');
  }
  function init(){
    const modal=document.getElementById('funnel-drilldown-modal');if(!modal||modal.dataset.funnelReady)return;
    modal.dataset.funnelReady='true';
    document.getElementById('funnel-drilldown-open')?.addEventListener('click',()=>openStage('leads'));
    document.getElementById('apple-funnel')?.addEventListener('click',event=>{const button=event.target.closest('[data-funnel-stage]');if(button)openStage(button.dataset.funnelStage);});
    document.getElementById('funnel-drilldown-close')?.addEventListener('click',close);
    document.getElementById('funnel-drilldown-refresh')?.addEventListener('click',render);
    document.getElementById('funnel-drilldown-tabs')?.addEventListener('click',event=>{const button=event.target.closest('[data-funnel-tab]');if(!button)return;ui.stage=button.dataset.funnelTab;ui.tier2='all';ui.owner='all';ui.recordStatus='all';ui.revenueDetail=null;render();});
    document.getElementById('funnel-drilldown-query')?.addEventListener('input',event=>{ui.query=event.target.value;renderRows(ui.snapshot?.stages?.[ui.stage]?.records||[],stageDef());refreshIcons();});
    document.getElementById('funnel-drilldown-tier2')?.addEventListener('change',event=>{ui.tier2=event.target.value;renderRows(ui.snapshot?.stages?.[ui.stage]?.records||[],stageDef());refreshIcons();});
    document.getElementById('funnel-drilldown-owner')?.addEventListener('change',event=>{ui.owner=event.target.value;renderRows(ui.snapshot?.stages?.[ui.stage]?.records||[],stageDef());refreshIcons();});
    document.getElementById('funnel-drilldown-status')?.addEventListener('change',event=>{ui.recordStatus=event.target.value;renderRows(ui.snapshot?.stages?.[ui.stage]?.records||[],stageDef());refreshIcons();});
    document.getElementById('funnel-drilldown-list')?.addEventListener('click',event=>{
      if(event.target.closest('[data-funnel-back]')){
        const id=ui.revenueDetail;ui.revenueDetail=null;renderRows(ui.snapshot.stages[ui.stage].records,stageDef());refreshIcons();
        [...document.querySelectorAll('[data-funnel-record]')].find(button=>button.dataset.funnelRecord===id)?.focus();return;
      }
      const button=event.target.closest('[data-funnel-record]');if(button)openRecord(button.dataset.funnelRecord);
    });
    modal.addEventListener('click',event=>{if(event.target===modal)close();});
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&modal.classList.contains('show'))close();});
  }
  function refreshIcons(){requestAnimationFrame(()=>{try{window.lucide?.createIcons({attrs:{'aria-hidden':'true'}});}catch(_){}});}

  window.DashboardFunnel={init,render,collect,openStage,openRecord};
})();
