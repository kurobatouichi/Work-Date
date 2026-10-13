(function(){
 'use strict';
 const numeric=value=>value!==null&&value!==undefined&&String(value).trim()!==''&&Number.isFinite(Number(value));
 const text=value=>String(value??'').trim();
 const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 const count=value=>value==null?'未采集':Number(value).toLocaleString('zh-CN',{maximumFractionDigits:2});
 const percent=value=>value==null?'无分母':`${(value*100).toFixed(1)}%`;
 function completeness(rows,valid){const known=rows.filter(valid).length;return {known,total:rows.length,ratio:rows.length?known/rows.length:null};}
 function snapshot(){
  const range=resolvedRangeState(state.filters),opts={...state.filters,period:'all',rangeStart:range.start,rangeEnd:range.end};
  const m=maps(),totals={...totalAgg(aggregateByTier2())};totals.signed=signedCustomerIds().size;
  const scope=Object.values({tier1:state.filters.tier1,tier2:state.filters.tier2,tier3:state.filters.tier3}).filter(value=>value&&value!=='all').map(id=>m.t1[id]?.name||m.t2[id]?.name||m.act[id]?.name||id).join(' / ')||'全部渠道';
  const exposureRows=(state.data.exposures||[]).filter(row=>monthRangeOK(row.month||text(row.date).slice(0,7),range.start,range.end));
  const exposureQuality=completeness(exposureRows,row=>numeric(row.reads)),exposureValue=exposureQuality.known?exposureRows.reduce((sum,row)=>sum+(numeric(row.reads)?Number(row.reads):0),0):null;
  const selectedLeads=(state.data.leads||[]).filter(row=>{const context=leadChannelContext(row,m);return leadPeriodOK(row,opts)&&channelOK(context.tier2?.id||row.tier2_id,opts,m)&&(opts.tier3==='all'||row.activity_code===opts.tier3||context.activity?.tier3_parent_code===opts.tier3);});
  const leadQuality=completeness(selectedLeads,row=>!!text(row.company||row.contact)&&!!text(row.date)&&!!text(row.status)&&!!text(row.owner)&&(!!m.act[row.activity_code]||!!m.t2[row.tier2_id]));
  const revenueRows=(state.data.revenues||[]).filter(row=>{const customer=m.cust[row.customer];return customer&&customerChannelFilterOK(customer,opts,m)&&revenueRowMatchesView(row,customer,opts)&&(attributionWindowDays(opts)?customerSignedPeriodOK(customer,opts)&&window.DashboardMetrics.revenueRowInWindow(row,customer.sign_date,attributionWindowDays(opts)):revenuePeriodOK(row.month,opts));});
  const revenueQuality=completeness(revenueRows,row=>numeric(row.amount));
  // Consultation reports are partial campaign data; no cross-delivery identity exists.
  const consultations=(state.data.promotion_deliveries||[]).filter(row=>row.status!=='cancelled'&&monthRangeOK(text(row.actual_date||row.planned_date).slice(0,7),range.start,range.end)).filter(row=>{
    if(scope==='全部渠道')return true;const activity=m.act[row.activity_code];return !!activity&&channelOK(activity.tier2_id,opts,m)&&activityTier3OK(activity,opts);
  });
  const consultationQuality=completeness(consultations,row=>numeric(row.consultations));
  const consultationValue=consultationQuality.known?consultations.reduce((sum,row)=>sum+(numeric(row.consultations)?Number(row.consultations):0),0):null;
  const activities=(state.data.activities||[]).filter(row=>channelOK(row.tier2_id,opts,m)&&activityTier3OK(row,opts)&&(activityPeriodOK(row,opts)||activityLeadBreakdown(row,opts).pool>0));
  const activityRanks=activities.map(row=>({code:row.code,name:row.name||row.code,date:row.date||'',leads:activityLeadBreakdown(row,opts).total,valid:activityValidCustomerBreakdown(row,opts).total,opportunities:activityOpportunityBreakdown(row,opts).total})).filter(row=>row.leads||row.valid||row.opportunities).sort((a,b)=>b.valid-a.valid||b.leads-a.leads).slice(0,5);
  const channels=aggregateByTier2().map(row=>({id:row.tier2_id,name:m.t2[row.tier2_id]?.name||row.tier2_id,leads:row.leads,valid:row.valid_customers,opportunities:row.opportunities,revenue:row.revenue})).filter(row=>row.leads||row.valid||row.revenue).sort((a,b)=>b.valid-a.valid||b.leads-a.leads).slice(0,5);
  const quality={exposure:exposureQuality,lead_fields:leadQuality,revenue:revenueQuality,consultations:consultationQuality};
  const comparable=Object.values(quality).filter(item=>item.ratio!=null),lowCoverage=comparable.some(item=>item.ratio<.8),missing=comparable.length<4;
  const previous=previousMonthRange(range),previousTotals=previous?{...totalAgg(aggregateByTier2({period:'all',rangeStart:previous.start,rangeEnd:previous.end})),signed:signedCustomerIds({period:'all',rangeStart:previous.start,rangeEnd:previous.end}).size}:null;
  const actions=(window.DashboardActions?.collect(state.data)||[]).filter(row=>row.status==='pending'),leadIds=new Set(selectedLeads.map(row=>row.id));
  const scopedLeadActions=actions.filter(row=>row.type==='stale-lead'&&leadIds.has(row.sourceId));
  const reviewActions=actions.filter(row=>['promotion-followup','monthly-review','review-action','next-action'].includes(row.type));
  const pendingIssues=(window.DashboardHealth?.collect(state.data)||[]).filter(issue=>window.DashboardHealth.statusFor(issue,state.data)==='pending');
  return {scope:{label:rangeLabel(range),channel:scope,start:range.start||null,end:range.end||null,exposure:'品牌曝光仅跟随时间，未与渠道/客户队列归因'},totals,previous:{range:previous,label:previous?rangeLabel(previous):'累计无上一周期',totals:previousTotals},exposure:{value:exposureValue,quality:exposureQuality},consultations:{value:consultationValue,quality:consultationQuality,note:'按实际/计划执行月份筛选的宣发最新累计咨询；跨分发可能重合，不是同期新增或全平台去重询盘'},quality,lowCoverage,missing,crm:{value:null,state:'未采集',note:'未接入CRM应录入总量，缺少可核对分母'},channels,activities:activityRanks,actions:{leads:scopedLeadActions,reviews:reviewActions},issues:pendingIssues,sourceVersion:state.data.meta?.updated_at||state.data.meta?.generated_at||'',definitions:['有效/商机沿用原活动手填+明细模式，不能当作同队列转化','周期签约客户是签约日期口径，未证明由本周期线索形成','营业额为原月度收入；ROI为收入/投入−1，不是毛利','字段完整率仅描述当前已入库记录，不能代替全量数据采集率']};
 }
 function aiEvidence(){const facts=snapshot();return {scope:facts.scope,exposure:facts.exposure,consultations:facts.consultations,crm:facts.crm,quality:facts.quality,low_coverage:facts.lowCoverage,missing_sources:Object.entries(facts.quality).filter(([,q])=>q.ratio==null).map(([key])=>key).concat(['crm_entry_denominator']),definitions:facts.definitions,source_version:facts.sourceVersion};}
 function qualityLabel(item){return item.total?`${item.known}/${item.total} · ${percent(item.ratio)}`:'无记录 · 未采集';}
 function stageMarkup(facts){
  const t=facts.totals,stages=[['exposure','曝光',facts.exposure.value,'品牌曝光 · 仅时间筛选'],['consultations','咨询',facts.consultations.value,'宣发累计回填 · 可能重合'],['valid','有效线索',t.valid_customers,'原手填/明细合并口径'],['opportunities','商机',t.opportunities,'原商机标记与状态口径'],['customers','签约',t.signed,'签约日期 · 非同队列']];
  return `<div class="operating-chain">${stages.map(([id,label,value,note])=>`<button type="button" data-overview-stage="${id}" class="operating-chain-step" title="${escape(note)}"><span>${label}</span><b>${count(value)}</b><small>${escape(note)}</small></button>`).join('')}</div><p class="operating-note">来源分离：曝光 → 咨询尚无同队列关联；后续阶段为所选周期经营观察，不计算跨来源转化率。总线索 ${count(t.leads)} 条。</p>`;
 }
 function rankMarkup(rows,kind){return rows.length?`<div class="operating-rank">${rows.map((row,index)=>`<button type="button" data-overview-${kind}="${escape(row.id||row.code)}"><span class="operating-rank-index">${index+1}</span><span><b>${escape(row.name)}</b><small>线索 ${count(row.leads)} · 商机 ${count(row.opportunities)}${kind==='channel'?` · 收入 ¥${count(row.revenue)}`:''}</small></span><strong>${count(row.valid)}<small>有效线索</small></strong></button>`).join('')}</div>`:'<div class="operating-empty">当前筛选范围暂无贡献记录。</div>';}
 function render(){
  if(!state.data||!document.getElementById('view-dash')?.classList.contains('active'))return;
  const facts=snapshot(),t=facts.totals,p=facts.previous;
  const results=document.getElementById('operating-results');
  if(results)results.innerHTML=`<div class="operating-result"><span>商机</span><button type="button" data-overview-stage="opportunities">${count(t.opportunities)}</button><small>${p.totals?`上周期 ${count(p.totals.opportunities)} · ${escape(p.label)}`:p.label}</small></div><div class="operating-result"><span>有效线索</span><button type="button" data-overview-stage="valid">${count(t.valid_customers)}</button><small>${p.totals?`上周期 ${count(p.totals.valid_customers)} · ${escape(p.label)}`:p.label}<br>字段完整率 ${qualityLabel(facts.quality.lead_fields)}${facts.quality.lead_fields.ratio==null||facts.quality.lead_fields.ratio<.8?' · 待补/待核':''}</small></div><div class="operating-result"><span>CRM 录入率</span><b>未采集</b><small>${facts.crm.note}</small></div>`;
  const chain=document.getElementById('apple-funnel');if(chain)chain.innerHTML=stageMarkup(facts);
  document.getElementById('operating-scope').textContent=`${facts.scope.label} · ${facts.scope.channel} · 按有效线索排序`;
  document.getElementById('operating-channel-rank').innerHTML=rankMarkup(facts.channels,'channel');
  document.getElementById('operating-activity-rank').innerHTML=rankMarkup(facts.activities,'activity');
  const risk=document.getElementById('operating-risk');risk.innerHTML=`<h3>行动与数据证据</h3><p class="operating-note">线索待跟进遵循顶部筛选；复盘、活动后续和健康事项是全平台工作队列。</p><div class="operating-risk-actions"><button class="toolbtn" type="button" data-overview-work="leads">待跟进线索 ${facts.actions.leads.length}</button><button class="toolbtn" type="button" data-overview-work="reviews">复盘与后续工作 ${facts.actions.reviews.length}</button><button class="toolbtn" type="button" data-overview-health>待核异常 ${facts.issues.length}</button></div><dl>${Object.entries(facts.quality).map(([key,item])=>`<div><dt>${({exposure:'曝光字段',lead_fields:'线索核心字段',revenue:'营业额字段',consultations:'宣发咨询'})[key]}</dt><dd class="${item.ratio==null||item.ratio<.8?'operating-warning':''}">${qualityLabel(item)}</dd></div>`).join('')}</dl><p class="operating-note">线索核心字段：公司/联系人、日期、状态、跟进人、有效渠道。缺字段记录待补；无记录不能证明采集完整。${facts.lowCoverage?'存在完整率低于80%的数据，不下确定结论。':''}</p><div class="operating-pending">${[...facts.actions.leads.slice(0,2),...facts.actions.reviews.slice(0,2)].map(row=>`<button type="button" data-overview-action="${escape(row.id)}"><b>${escape(row.title)}</b><small>${escape(row.detail)} · ${escape(row.dueDate||'待安排')}</small></button>`).join('')||'<span>原行动规则当前未生成上述待办。</span>'}</div>`;
  const evidence=document.getElementById('operating-ai-evidence');if(evidence)evidence.innerHTML=`<span>依据：渠道执行、线索池、签约客户、月度营业额。</span><span>曝光 ${qualityLabel(facts.quality.exposure)}；线索字段 ${qualityLabel(facts.quality.lead_fields)}。</span><span>${facts.lowCoverage||facts.missing?'来源缺失或完整率不足，结论须待核。':'字段完整率达标，仍不证明同队列因果转化。'}</span><button class="toolbtn small" type="button" data-overview-stage="leads">核对贡献明细</button>`;
 }
 function install(){
  const page=document.getElementById('view-dash'),risks=document.getElementById('operating-risk-layout'),ai=page?.querySelector('.apple-ai-card');
  if(risks&&ai&&!risks.contains(ai))risks.appendChild(ai);
  document.addEventListener('click',event=>{
   const stage=event.target.closest('[data-overview-stage]');if(stage){if(stage.dataset.overviewStage==='exposure'){showView('entry-exp');setEntryWorkspaceMode('entry-exp','list');Object.assign(state.listUi.exposure,{rangeMode:'follow',channel:'all',region:'all',q:''});renderExposureList();}else if(stage.dataset.overviewStage==='consultations')showView('promotion');else window.DashboardFunnel?.openStage(stage.dataset.overviewStage);return;}
   const channel=event.target.closest('[data-overview-channel]');if(channel){state.filters.tier1=maps().t2[channel.dataset.overviewChannel]?.tier1_id||'all';state.filters.tier2=channel.dataset.overviewChannel;state.filters.tier3='all';renderAll();return;}
   const activity=event.target.closest('[data-overview-activity]');if(activity){window.DashboardFunnel?.openStage('activities');window.DashboardFunnel?.openRecord('activity:'+activity.dataset.overviewActivity);return;}
   const action=event.target.closest('[data-overview-action]');if(action){window.DashboardActions?.openAction(action.dataset.overviewAction);return;}
   const health=event.target.closest('[data-overview-health]');if(health){document.getElementById('data-health-open').click();return;}
   const work=event.target.closest('[data-overview-work]');if(work){const rows=snapshot().actions[work.dataset.overviewWork];if(rows?.length)window.DashboardActions?.openAction(rows[0].id);else document.getElementById('action-center-open').click();}
  });
 }
 window.DashboardOperating={snapshot,aiEvidence,stageMarkup,render,install,numeric};
})();
