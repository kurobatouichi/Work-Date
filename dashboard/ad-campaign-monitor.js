(function(){
  'use strict';

  const DAY=86400000;
  const ui={campaignId:'',status:'all',start:'',end:'',targetScope:'project',editingCampaignId:null,editingDailyId:null,savingCampaign:false,savingDaily:false,campaignPane:'overview',phaseDraft:[]};
  const text=value=>String(value??'').trim();
  const num=value=>Number.isFinite(Number(value))?Number(value):0;
  const nonNegative=value=>Math.max(0,num(value));
  const html=value=>typeof esc==='function'?esc(value):text(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const money=value=>new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(num(value));
  const integer=value=>new Intl.NumberFormat('zh-CN',{maximumFractionDigits:0}).format(num(value));
  const percent=value=>Number.isFinite(value)?`${(value*100).toFixed(value>=.1?1:2)}%`:'-';
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  const targetCpql=campaign=>num(campaign?.budget)>0&&num(campaign?.target_valid_leads)>0?num(campaign.budget)/num(campaign.target_valid_leads):0;
  const targetFieldIds={
    target_impressions:'ad-campaign-target-impressions',
    target_clicks:'ad-campaign-target-clicks',
    target_platform_leads:'ad-campaign-target-platform-leads',
    target_valid_leads:'ad-campaign-target-valid',
    target_opportunities:'ad-campaign-target-opportunities',
    target_signed:'ad-campaign-target-signed',
    target_revenue:'ad-campaign-target-revenue'
  };
  const phaseTargetMeta={
    target_impressions:{label:'目标曝光',placeholder:'如 50000'},
    target_clicks:{label:'目标点击',placeholder:'如 1200'},
    target_platform_leads:{label:'目标广告留资',placeholder:'如 100'},
    target_valid_leads:{label:'目标有效线索',placeholder:'如 30'},
    target_opportunities:{label:'目标商机',placeholder:'如 10'},
    target_signed:{label:'目标签约客户',placeholder:'如 3'},
    target_revenue:{label:'目标归因收入（元）',placeholder:'如 100000'}
  };

  function today(){
    if(typeof eventToday==='function')return eventToday();
    const now=new Date(),offset=now.getTimezoneOffset()*60000;
    return new Date(now-offset).toISOString().slice(0,10);
  }
  function dateValue(value){return /^\d{4}-\d{2}-\d{2}$/.test(text(value))?Date.parse(`${value}T00:00:00Z`):NaN;}
  function daysSince(value){const point=dateValue(value),base=dateValue(today());return Number.isFinite(point)?Math.floor((base-point)/DAY):null;}
  function inRange(value,start,end){return (!start||value>=start)&&(!end||value<=end);}
  function statusLabel(value){return value==='paused'?'已暂停':value==='completed'?'已结束':'投放中';}
  function stableId(prefix,...parts){
    const source=parts.join('|');let hash=2166136261;
    for(let i=0;i<source.length;i++){hash^=source.charCodeAt(i);hash=Math.imul(hash,16777619);}
    return `${prefix}-${(hash>>>0).toString(36).toUpperCase()}`;
  }
  function phaseStatusLabel(value){return value==='planned'?'未开始':value==='paused'?'已暂停':value==='completed'?'已完成':'进行中';}
  function normalizePhase(phase,campaign,index=0){
    const start=text(phase?.start_date)||text(campaign?.start_date),end=text(phase?.end_date)||text(campaign?.end_date),budget=nonNegative(phase?.budget),targets=Object.fromEntries(Object.keys(phaseTargetMeta).map(key=>[key,num(phase?.[key])>0?nonNegative(phase[key]):null])),targetValid=nonNegative(targets.target_valid_leads);
    return {...phase,...targets,id:text(phase?.id)||stableId('AD-PH',campaign?.id||campaign?.name||'campaign',start,end,index),name:text(phase?.name)||`第${index+1}期`,start_date:start,end_date:end,budget,target_valid_leads:targetValid||null,target_cpql:budget>0&&targetValid>0?budget/targetValid:0,status:text(phase?.status)||'planned',strategy:text(phase?.strategy),success_criteria:text(phase?.success_criteria)};
  }
  function campaignPhases(campaign){
    if(!campaign)return [];
    return Array.isArray(campaign.phases)?campaign.phases.filter(phase=>phase&&phase.legacy!==true).map((phase,index)=>normalizePhase(phase,campaign,index)):[];
  }
  function phaseForDate(campaign,date,phaseId=''){
    const phases=campaignPhases(campaign),explicit=text(phaseId);
    if(explicit){const match=phases.find(phase=>phase.id===explicit);if(match)return match;}
    const matches=phases.filter(phase=>inRange(text(date),phase.start_date,phase.end_date));
    return matches.length===1?matches[0]:null;
  }
  function rowPhaseId(row,campaign){return phaseForDate(campaign,row?.date,row?.phase_id)?.id||'';}
  function leadPhaseId(lead,campaign){return phaseForDate(campaign,lead?.date,lead?.ad_phase_id)?.id||'';}
  function calculatePhase(campaign,phase,data=state.data){
    const rows=deliveryRows(data).filter(row=>row.campaign_id===campaign.id&&rowPhaseId(row,campaign)===phase.id);
    const leads=campaignLeads(campaign,data,phase.start_date,phase.end_date).filter(lead=>leadPhaseId(lead,campaign)===phase.id),valid=leads.filter(validLead),opportunities=leads.filter(opportunityLead),spend=rows.reduce((sum,row)=>sum+nonNegative(row.spend),0),impressions=rows.reduce((sum,row)=>sum+nonNegative(row.impressions),0),clicks=rows.reduce((sum,row)=>sum+nonNegative(row.clicks),0),landingVisits=rows.reduce((sum,row)=>sum+nonNegative(row.landing_visits),0),platformLeads=rows.reduce((sum,row)=>sum+nonNegative(row.leads),0);
    const customerIds=new Set(valid.map(lead=>lead.customer_id).filter(customerId=>customerId&&customerCampaignId(customerId,data)===campaign.id));
    const startMonth=phase.start_date?phase.start_date.slice(0,7):'',endMonth=phase.end_date?phase.end_date.slice(0,7):'',signed=(data.customers||[]).filter(customer=>customerIds.has(customer.id)&&inRange(text(customer.sign_date),phase.start_date,phase.end_date)).length,revenue=(data.revenues||[]).filter(row=>customerIds.has(row.customer)&&inRange(text(row.month),startMonth,endMonth)).reduce((sum,row)=>sum+num(row.amount),0);
    return {campaign,phase,targetSource:phase,scopeLabel:phase.name,start:phase.start_date,end:phase.end_date,rows,leads,validLeads:valid,opportunities,spend,impressions,clicks,landingVisits,platformLeads,signed,revenue,cpql:valid.length?spend/valid.length:null,budgetProgress:num(phase.budget)?spend/num(phase.budget):0,targetProgress:num(phase.target_valid_leads)?valid.length/num(phase.target_valid_leads):0};
  }
  function campaigns(data=state.data){return Array.isArray(data?.ad_campaigns)?data.ad_campaigns:[];}
  function deliveryRows(data=state.data){return Array.isArray(data?.ad_delivery_daily)?data.ad_delivery_daily:[];}
  function campaignById(id,data=state.data){return campaigns(data).find(row=>row.id===id)||null;}
  function activityByCode(code,data=state.data){return (data.activities||[]).find(row=>row.code===code)||null;}
  function activityMatches(code,campaignCode,data=state.data){
    if(!code||!campaignCode)return false;
    if(code===campaignCode)return true;
    const activity=activityByCode(code,data);
    return activity?.tier3_parent_code===campaignCode;
  }
  function campaignChannelsOverlap(first,second,data=state.data){return activityMatches(first?.activity_code,second?.activity_code,data)||activityMatches(second?.activity_code,first?.activity_code,data);}
  function matchingCampaignsForLead(lead,data=state.data){
    return campaigns(data).filter(campaign=>activityMatches(lead?.activity_code,campaign.activity_code,data)&&inRange(text(lead?.date),text(campaign.start_date),text(campaign.end_date)));
  }
  function leadBelongsToCampaign(lead,campaign,data=state.data){
    if(!lead||!campaign||!inRange(text(lead.date),text(campaign.start_date),text(campaign.end_date)))return false;
    const explicit=text(lead.ad_campaign_id);if(explicit)return explicit===campaign.id;
    if(!activityMatches(lead.activity_code,campaign.activity_code,data))return false;
    const matches=matchingCampaignsForLead(lead,data);return matches.length===1&&matches[0].id===campaign.id;
  }
  function campaignLeads(campaign,data=state.data,start='',end=''){
    return (data.leads||[]).filter(lead=>leadBelongsToCampaign(lead,campaign,data)&&inRange(text(lead.date),start,end));
  }
  function validLead(lead){return typeof leadCountsAsValid==='function'?leadCountsAsValid(lead):['valid','opportunity','converted'].includes(lead?.status)||lead?.is_opportunity===true||!!lead?.customer_id;}
  function opportunityLead(lead){return lead?.is_opportunity===true||['opportunity','converted'].includes(lead?.status);}
  function customerCampaignId(customerId,data=state.data){
    const rank={converted:0,opportunity:1,valid:2,contacted:3,new:4};return (data.leads||[]).filter(lead=>lead.customer_id===customerId&&text(lead.ad_campaign_id)&&campaignById(lead.ad_campaign_id,data)&&validLead(lead)).sort((a,b)=>(rank[a.status]??9)-(rank[b.status]??9)||text(a.date).localeCompare(text(b.date))||text(a.id).localeCompare(text(b.id)))[0]?.ad_campaign_id||'';
  }
  function activityPeriodOpts(start,end){return {period:'all',rangeStart:start?start.slice(0,7):'',rangeEnd:end?end.slice(0,7):''};}

  function calculateCampaign(campaign,data=state.data,filters={}){
    if(!campaign)return null;
    const start=filters.start||campaign.start_date||'';
    const end=filters.end||campaign.end_date||'';
    const rows=deliveryRows(data).filter(row=>row.campaign_id===campaign.id&&inRange(text(row.date),start,end));
    const leads=campaignLeads(campaign,data,start,end);
    const valid=leads.filter(validLead),opportunities=leads.filter(opportunityLead);
    const spend=rows.reduce((sum,row)=>sum+nonNegative(row.spend),0);
    const impressions=rows.reduce((sum,row)=>sum+nonNegative(row.impressions),0);
    const clicks=rows.reduce((sum,row)=>sum+nonNegative(row.clicks),0);
    const landingVisits=rows.reduce((sum,row)=>sum+nonNegative(row.landing_visits),0);
    const platformLeads=rows.reduce((sum,row)=>sum+nonNegative(row.leads),0);
    const activity=activityByCode(campaign.activity_code,data);
    const customerIds=new Set(valid.map(lead=>lead.customer_id).filter(customerId=>customerId&&customerCampaignId(customerId,data)===campaign.id));
    let signed=0,revenue=0;
    if(customerIds.size){const startMonth=start?start.slice(0,7):'',endMonth=end?end.slice(0,7):'';signed=(data.customers||[]).filter(customer=>customerIds.has(customer.id)&&inRange(text(customer.sign_date),start,end)).length;revenue=(data.revenues||[]).filter(row=>customerIds.has(row.customer)&&inRange(text(row.month),startMonth,endMonth)).reduce((sum,row)=>sum+num(row.amount),0);}
    else if(activity){
      const overlapping=campaigns(data).filter(item=>item.id!==campaign.id&&campaignChannelsOverlap(item,campaign,data)&&(!item.end_date||!start||item.end_date>=start)&&(!item.start_date||!end||item.start_date<=end));
      if(!overlapping.length){if(typeof activitySignedStats==='function')signed=num(activitySignedStats(activity,activityPeriodOpts(start,end))?.display);if(typeof activityRevenue==='function')revenue=num(activityRevenue(activity.code,activityPeriodOpts(start,end)));}
    }
    const latest=rows.map(row=>text(row.date)).filter(Boolean).sort().pop()||'';
    const cpql=valid.length?spend/valid.length:null;
    return {campaign,start,end,rows,leads,validLeads:valid,opportunities,spend,impressions,clicks,landingVisits,platformLeads,signed,revenue,latest,cpql,budgetProgress:num(campaign.budget)?spend/num(campaign.budget):0};
  }

  function validByDate(stats,date){return stats.validLeads.filter(lead=>lead.date===date).length;}
  function collectAlerts(data=state.data){
    const alerts=[];
    campaigns(data).filter(campaign=>campaign.status==='running').forEach(campaign=>{
      const stats=calculateCampaign(campaign,data);
      const base={type:'ad-performance',owner:campaign.owner||'',dueDate:today(),view:'ad-monitor',campaignId:campaign.id,sourceId:campaign.id,query:campaign.name||campaign.id};
      if(num(campaign.budget)>0&&stats.spend>num(campaign.budget))alerts.push({...base,id:`ACT-ad-budget-${campaign.id}`,priority:'critical',title:`投放项目预算已超支：${campaign.name}`,detail:`已消耗 ¥${money(stats.spend)}，预算 ¥${money(campaign.budget)}`});
      const cpqlTarget=targetCpql(campaign);
      if(cpqlTarget>0&&stats.cpql!=null&&stats.cpql>cpqlTarget*1.3)alerts.push({...base,id:`ACT-ad-cpql-${campaign.id}`,priority:'high',title:`投放项目 CPQL 高于目标：${campaign.name}`,detail:`当前 ¥${money(stats.cpql)}，目标 ¥${money(cpqlTarget)}`});
      campaignPhases(campaign).filter(phase=>phase.status==='running').forEach(phase=>{const phaseStats=calculatePhase(campaign,phase,data);if(num(phase.budget)>0&&phaseStats.spend>num(phase.budget))alerts.push({...base,id:`ACT-ad-phase-budget-${campaign.id}-${phase.id}`,priority:'critical',title:`${campaign.name}·${phase.name}预算已超支`,detail:`阶段消耗 ¥${money(phaseStats.spend)}，预算 ¥${money(phase.budget)}`});if(phase.target_cpql>0&&phaseStats.cpql!=null&&phaseStats.cpql>phase.target_cpql*1.3)alerts.push({...base,id:`ACT-ad-phase-cpql-${campaign.id}-${phase.id}`,priority:'high',title:`${campaign.name}·${phase.name} CPQL 偏高`,detail:`当前 ¥${money(phaseStats.cpql)}，阶段目标 ¥${money(phase.target_cpql)}`});});
      const spendDates=[...new Set(stats.rows.filter(row=>num(row.spend)>0).map(row=>row.date).filter(Boolean))].sort();
      const lastTwo=spendDates.slice(-2);
      if(lastTwo.length===2&&lastTwo.every(date=>validByDate(stats,date)===0))alerts.push({...base,id:`ACT-ad-no-valid-${campaign.id}`,priority:'high',title:`连续2个投放日无有效线索：${campaign.name}`,detail:`${lastTwo.join('、')} 均有消耗，但 CRM 暂无有效线索`});
      const stale=stats.latest?daysSince(stats.latest):null;
      if((stale==null&&dateValue(campaign.start_date)<=dateValue(today()))||(stale!=null&&stale>2))alerts.push({...base,id:`ACT-ad-stale-${campaign.id}`,priority:'high',title:`投放日报超过2天未更新：${campaign.name}`,detail:stats.latest?`最后日报 ${stats.latest}`:'项目已开始，尚无投放日报'});
    });
    return alerts;
  }

  function selectedCampaign(data=state.data){
    const available=campaigns(data).filter(campaign=>ui.status==='all'||campaign.status===ui.status);
    if(!available.some(campaign=>campaign.id===ui.campaignId))ui.campaignId=available[0]?.id||'';
    return campaignById(ui.campaignId,data);
  }
  function refreshIcons(){requestAnimationFrame(()=>{try{window.lucide?.createIcons({attrs:{'aria-hidden':'true'}});}catch(_){}});}
  // 广告数据会被主看板的成本、CPL 和 ROI 聚合直接使用；保存后同步刷新共享视图。
  function refreshDashboardAfterAdChange(){
    if(typeof clearAggCache==='function')clearAggCache();
    if(typeof renderAll==='function'){renderAll();return;}
    if(typeof window.renderAll==='function'){window.renderAll();return;}
    render();window.DashboardActions?.render();
  }
  function optionLabel(campaign,data=state.data){const activity=activityByCode(campaign.activity_code,data);return `${campaign.name||'未命名项目'} · ${activity?.name||campaign.activity_code||'未关联渠道'}`;}

  function renderCampaignSelect(){
    const select=document.getElementById('ad-monitor-campaign');if(!select)return;
    const available=campaigns().filter(campaign=>ui.status==='all'||campaign.status===ui.status);
    select.innerHTML=available.length?available.map(campaign=>`<option value="${html(campaign.id)}">${html(optionLabel(campaign))}</option>`).join(''):'<option value="">暂无项目</option>';
    const campaign=selectedCampaign();select.value=campaign?.id||'';
  }

  function kpiCard(icon,label,value,sub,foot,tone='primary',progress=null){
    return `<div class="ad-monitor-kpi"><div class="ad-monitor-kpi-head"><span>${html(label)}</span><i data-lucide="${icon}"></i></div><div class="ad-monitor-kpi-value ${tone}">${value}</div><div class="ad-monitor-kpi-sub">${sub}</div>${progress==null?'':`<div class="ad-monitor-progress ${tone}"><span style="width:${clamp(progress*100,0,100)}%"></span></div>`}<div class="ad-monitor-kpi-foot">${foot}</div></div>`;
  }
  function projectState(stats,alerts){
    if(stats.campaign.status==='paused')return {label:'已暂停',sub:'项目暂停投放',tone:'warn'};
    if(stats.campaign.status==='completed')return {label:'已结束',sub:'项目已完成',tone:'good'};
    if(alerts.some(item=>item.priority==='critical'))return {label:'需处理',sub:'存在紧急异常',tone:'danger'};
    if(alerts.length)return {label:'需关注',sub:`${alerts.length} 项待处理`,tone:'warn'};
    return {label:'稳定',sub:'当前未发现异常',tone:'good'};
  }
  function renderKpis(stats,alerts){
    const targetValid=num(stats.campaign.target_valid_leads),budget=num(stats.campaign.budget),targetCpqlValue=targetCpql(stats.campaign),project=projectState(stats,alerts);
    const cpql=stats.cpql==null?'—':`¥ ${money(stats.cpql)}`;
    const cpqlTone=stats.cpql!=null&&targetCpqlValue&&stats.cpql>targetCpqlValue*1.3?'danger':stats.cpql!=null&&targetCpqlValue&&stats.cpql>targetCpqlValue?'warn':'primary';
    document.getElementById('ad-monitor-kpis').innerHTML=[
      kpiCard('wallet-cards','预算进度',`${Math.round(stats.budgetProgress*100)}%`,`¥${money(stats.spend)} / ¥${money(budget)}`,`统计 ${stats.start||'最早'} 至 ${stats.end||'最新'}`,stats.budgetProgress>1?'danger':stats.budgetProgress>.85?'warn':'primary',stats.budgetProgress),
      kpiCard('user-check','有效线索',`${integer(stats.validLeads.length)} <small>/ ${integer(targetValid)}</small>`,`CRM 状态为有效、商机或已转客户`,`广告留资 ${integer(stats.platformLeads)} 条`,targetValid&&stats.validLeads.length>=targetValid?'good':'primary',targetValid?stats.validLeads.length/targetValid:0),
      kpiCard('badge-dollar-sign','CPQL',cpql,targetCpqlValue?`目标 ¥${money(targetCpqlValue)}`:'填写预算与目标有效线索后生成目标',`消耗 ÷ CRM 有效线索`,cpqlTone),
      kpiCard(project.tone==='good'?'circle-check':'triangle-alert','投放状态',project.label,project.sub,`项目状态：${statusLabel(stats.campaign.status)}`,project.tone)
    ].join('');
  }

  function campaignElapsedRatio(campaign){
    const start=dateValue(campaign?.start_date),end=dateValue(campaign?.end_date),now=dateValue(today());
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<start)return null;
    if(now<start)return 0;if(now>=end)return 1;
    return clamp((now-start)/Math.max(DAY,end-start),0,1);
  }
  function renderFunnelScope(campaign){
    const select=document.getElementById('ad-monitor-target-scope');if(!select)return null;
    const phases=campaignPhases(campaign),valid=ui.targetScope==='project'||phases.some(phase=>phase.id===ui.targetScope);if(!valid)ui.targetScope='project';
    select.innerHTML=`<option value="project">总项目</option>`+phases.map(phase=>`<option value="${html(phase.id)}">${html(phase.name)} · ${html((phase.start_date||'').slice(5))}–${html((phase.end_date||'').slice(5))}</option>`).join('');
    select.value=ui.targetScope;select.disabled=!phases.length;select.closest('.ad-monitor-scope-control')?.classList.toggle('single',!phases.length);
    return phases.find(phase=>phase.id===ui.targetScope)||null;
  }
  function funnelActions(stage){
    const actions={
      impressions:['检查广告组预算是否正常消耗，并核对定向人群规模。','对比广告组的出价和排期，优先处理未起量的广告组。'],
      clicks:['按广告组对比点击率，暂停高曝光低点击的素材。','优先重做首图、标题和行动按钮，保持定向不变做 A/B 测试。'],
      platformLeads:['检查广告承诺与落地页是否一致，减少表单必填项。','分广告组查看点击到留资的转化，定位页面或人群问题。'],
      validLeads:['抽查广告留资的公司画像和需求，确认定向是否偏离目标客户。','检查线索入库、分配和首次跟进时效，避免有效线索未及时标记。'],
      opportunities:['统一商机判定标准，复核有效线索的产品匹配和合作时间。','对未转商机线索设置下一次跟进动作与负责人。'],
      signed:['逐条复盘商机的异议、报价和决策人覆盖，标记阻塞原因。','优先推进已明确方案和时间表的商机，不用无效跟进填充转化。'],
      revenue:['核对签约客户的首单、收入月份和广告项目归因关系。','区分“已签约未起量”与“已起量未入账”，分别设置跟进人。']
    };
    return actions[stage.key]||[];
  }
  function renderFunnel(stats){
    const targetSource=stats.targetSource||stats.campaign;
    const stages=[
      {key:'impressions',label:'曝光',value:stats.impressions,target:'target_impressions',icon:'eye'},
      {key:'clicks',label:'点击',value:stats.clicks,target:'target_clicks',icon:'mouse-pointer-click'},
      {key:'platformLeads',label:'广告留资',value:stats.platformLeads,target:'target_platform_leads',icon:'form-input'},
      {key:'validLeads',label:'有效线索',value:stats.validLeads.length,target:'target_valid_leads',icon:'user-check'},
      {key:'opportunities',label:'商机',value:stats.opportunities.length,target:'target_opportunities',icon:'trophy'},
      {key:'signed',label:'签约客户',value:stats.signed,target:'target_signed',icon:'handshake'},
      {key:'revenue',label:'归因收入',value:stats.revenue,target:'target_revenue',icon:'badge-dollar-sign',money:true}
    ].map((stage,index,items)=>{
      const rawTarget=targetSource?.[stage.target],target=num(rawTarget)>0?num(rawTarget):null,ratio=target?stage.value/target:null,previous=items[index-1];
      return {...stage,target,ratio,conversion:index&&previous.value&&!stage.money?stage.value/previous.value:null};
    });
    const elapsed=campaignElapsedRatio(stats.phase||stats.campaign),configured=stages.filter(stage=>stage.target),completed=configured.filter(stage=>stage.ratio>=1).length;
    const worst=configured.slice().sort((a,b)=>(a.ratio??0)-(b.ratio??0))[0]||null;
    const format=(value,moneyValue)=>moneyValue?`¥${money(value)}`:integer(value);
    const status=stage=>{
      if(!stage.target)return {label:'未设置',tone:'unset'};
      if(stage.ratio>=1)return {label:'已达标',tone:'good'};
      if(elapsed!=null&&elapsed>0&&stage.ratio+0.15<elapsed)return {label:'落后进度',tone:'warn'};
      return {label:'进行中',tone:'primary'};
    };
    const summary=configured.length?`<div class="ad-funnel-summary"><div><span>已达标</span><b>${completed}<small> / ${configured.length}</small></b></div><div><span>${stats.phase?'分期':'项目'}时间进度</span><b>${elapsed==null?'—':percent(elapsed)}</b></div><div class="ad-funnel-summary-gap" ${worst?`role="button" tabindex="0" data-ad-target-field="${html(worst.target)}" title="设置${html(worst.label)}目标"`:''}><span>当前最大缺口</span><b>${html(worst?.label||'待设置目标')}</b><small>${worst?`还差 ${format(Math.max(0,worst.target-worst.value),worst.money)}`:'完善目标后自动判断'}</small></div></div>`:`<div class="ad-funnel-summary ad-funnel-summary-empty"><div><span>${stats.phase?html(stats.phase.name):'总项目'}目标对比尚未启用</span><b>${stats.phase?'该分期未设置漏斗目标；实际数据仍按分期独立汇总。':'完善各阶段目标后，这里会自动显示达成率、缺口和改善动作。'}</b></div><button class="toolbtn small" type="button" data-ad-open-targets>${stats.phase?'设置分期目标':'设置漏斗目标'}</button></div>`;
    const flow=stages.map((stage,index)=>{const state=status(stage),gap=stage.target?stage.target-stage.value:null,progress=stage.ratio==null?0:clamp(stage.ratio*100,0,100),node=`<div class="ad-funnel-node ${state.tone}" role="button" tabindex="0" data-ad-target-field="${html(stage.target)}" aria-label="设置${stats.phase?html(stats.phase.name):'总项目'}${html(stage.label)}目标" title="点击设置${html(stage.label)}目标"><span class="ad-funnel-node-label">${html(stage.label)}</span><span class="ad-funnel-icon"><i data-lucide="${stage.icon}"></i></span><span class="ad-funnel-values"><b class="${stage.money?'ad-funnel-revenue':''}">${format(stage.value,stage.money)}</b><small>${stage.target?`目标 ${format(stage.target,stage.money)}`:'未设置目标'}</small></span><span class="ad-funnel-progress" role="progressbar" aria-label="${html(stage.label)}目标达成率" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(progress)}"><span style="width:${progress}%"></span></span><span class="ad-funnel-gap"><b>${stage.target?percent(stage.ratio):'—'}</b><small>${stage.target?(gap>0?`还差 ${format(gap,stage.money)}`:`超出 ${format(Math.abs(gap),stage.money)}`):state.label}</small></span></div>`;if(!index)return node;return `<span class="ad-funnel-arrow" aria-label="上一步转化率 ${stage.conversion==null?'未计算':percent(stage.conversion)}"><i data-lucide="chevron-right"></i><small>${stage.conversion==null?'—':percent(stage.conversion)}</small></span>${node}`;}).join('');
    const actionStage=worst&&worst.ratio<1?worst:null,actions=actionStage?funnelActions(actionStage):[];
    const guidance=actionStage?`<div class="ad-funnel-guidance"><span class="ad-funnel-guidance-icon"><i data-lucide="lightbulb"></i></span><div><span>改善重点 · ${html(actionStage.label)}</span><b>${html(actions[0]||'核对当前环节的数据和负责人。')}</b><p>${html(actions[1]||'')}</p></div><button class="toolbtn small" type="button" data-ad-open-targets data-ad-target-field="${html(actionStage.target)}">调整目标</button></div>`:configured.length?'<div class="ad-funnel-guidance good"><span class="ad-funnel-guidance-icon"><i data-lucide="circle-check"></i></span><div><span>当前结论</span><b>已设置的漏斗目标全部达成</b><p>继续监控各环节转化，避免只看总结果。</p></div></div>':'';
    document.getElementById('ad-monitor-funnel').innerHTML=`${summary}<div class="ad-funnel-flow" role="list" aria-label="投放漏斗目标与实际对比">${flow}</div>${guidance}`;
    document.getElementById('ad-monitor-funnel-scope').textContent=`${stats.start||'最早'} 至 ${stats.end||'最新'}`;
  }

  function trendSeries(stats){
    const map=new Map();
    stats.rows.forEach(row=>{const current=map.get(row.date)||{date:row.date,spend:0,valid:0};current.spend+=num(row.spend);map.set(row.date,current);});
    stats.validLeads.forEach(lead=>{const current=map.get(lead.date)||{date:lead.date,spend:0,valid:0};current.valid++;map.set(lead.date,current);});
    return [...map.values()].filter(row=>row.date).sort((a,b)=>a.date.localeCompare(b.date)).slice(-14);
  }
  function renderTrend(stats){
    const target=document.getElementById('ad-monitor-trend'),series=trendSeries(stats);
    if(!series.length){target.innerHTML='<div class="ad-monitor-chart-empty">录入日报后显示每日消耗与有效线索趋势</div>';return;}
    const width=720,height=250,pad={left:42,right:28,top:18,bottom:34},plotW=width-pad.left-pad.right,plotH=height-pad.top-pad.bottom;
    const maxSpend=Math.max(...series.map(row=>row.spend),1),maxValid=Math.max(...series.map(row=>row.valid),1),step=plotW/Math.max(series.length,1),barW=Math.min(26,step*.42);
    const points=series.map((row,index)=>{const x=pad.left+step*(index+.5),y=pad.top+plotH-(row.spend/maxSpend)*plotH;return {x,y,row};});
    const grid=[0,.25,.5,.75,1].map(ratio=>{const y=pad.top+plotH*(1-ratio);return `<line class="ad-trend-grid" x1="${pad.left}" y1="${y}" x2="${width-pad.right}" y2="${y}"></line><text x="${pad.left-7}" y="${y+3}" text-anchor="end">${integer(maxSpend*ratio)}</text><text x="${width-pad.right+7}" y="${y+3}">${integer(maxValid*ratio)}</text>`;}).join('');
    const bars=points.map(({x,row})=>{const barH=(row.valid/maxValid)*plotH;return `<rect class="ad-trend-bar" x="${x-barW/2}" y="${pad.top+plotH-barH}" width="${barW}" height="${barH}" rx="3"><title>${row.date} 有效线索 ${row.valid} 条</title></rect>`;}).join('');
    const labels=points.map(({x,row},index)=>index%Math.max(1,Math.ceil(series.length/7))===0||index===series.length-1?`<text x="${x}" y="${height-10}" text-anchor="middle">${row.date.slice(5)}</text>`:'').join('');
    const line=points.map(point=>`${point.x},${point.y}`).join(' '),dots=points.map(({x,y,row})=>`<circle class="ad-trend-point" cx="${x}" cy="${y}" r="3"><title>${row.date} 消耗 ¥${money(row.spend)}</title></circle>`).join('');
    target.innerHTML=`<svg class="ad-trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="每日消耗和有效线索趋势">${grid}${bars}<polyline class="ad-trend-line" points="${line}"></polyline>${dots}${labels}</svg>`;
  }

  function groupStats(stats){
    const map=new Map(),ensure=name=>{const key=text(name)||'未分组';if(!map.has(key))map.set(key,{name:key,spend:0,impressions:0,clicks:0,platformLeads:0,valid:0});return map.get(key);};
    stats.rows.forEach(row=>{const item=ensure(row.ad_group);item.spend+=num(row.spend);item.impressions+=num(row.impressions);item.clicks+=num(row.clicks);item.platformLeads+=num(row.leads);});
    stats.validLeads.forEach(lead=>ensure(lead.ad_group).valid++);
    return [...map.values()].map(item=>({...item,ctr:item.impressions?item.clicks/item.impressions:null,cpql:item.valid?item.spend/item.valid:null})).sort((a,b)=>b.spend-a.spend||a.name.localeCompare(b.name,'zh'));
  }
  function groupState(row,campaign){
    if(row.spend>0&&!row.valid)return {label:'待转化',tone:'warn'};
    const cpqlTarget=targetCpql(campaign);
    if(row.cpql!=null&&cpqlTarget&&row.cpql>cpqlTarget*1.3)return {label:'需优化',tone:'danger'};
    return {label:'正常',tone:''};
  }
  function renderGroups(stats){
    const rows=groupStats(stats),table=document.getElementById('ad-monitor-groups');
    document.getElementById('ad-monitor-group-count').textContent=`${rows.length}组`;
    table.innerHTML=`<thead><tr><th>广告组 / 创意</th><th>消耗（元）</th><th>曝光</th><th>CTR</th><th>广告留资</th><th>有效线索</th><th>CPQL（元）</th><th>状态</th><th>操作</th></tr></thead><tbody>${rows.length?rows.map(row=>{const stateRow=groupState(row,stats.campaign);return `<tr><td><span class="ad-group-name"><i></i>${html(row.name)}</span></td><td>${money(row.spend)}</td><td>${integer(row.impressions)}</td><td>${row.ctr==null?'—':percent(row.ctr)}</td><td>${integer(row.platformLeads)}</td><td>${integer(row.valid)}</td><td>${row.cpql==null?'—':money(row.cpql)}</td><td><span class="ad-performance-state ${stateRow.tone}">${stateRow.label}</span></td><td><button class="toolbtn small" type="button" data-ad-lead-group="${html(row.name)}">录线索</button></td></tr>`;}).join(''):'<tr><td colspan="9" class="dim">暂无广告组日报</td></tr>'}</tbody>`;
  }

  function phaseHealth(stats){
    if(stats.phase.status==='paused')return {label:'已暂停',tone:'warn'};
    if(stats.phase.status==='completed')return {label:'已完成',tone:'good'};
    if(stats.budgetProgress>1)return {label:'预算超支',tone:'danger'};
    if(stats.cpql!=null&&stats.phase.target_cpql&&stats.cpql>stats.phase.target_cpql*1.3)return {label:'CPQL 偏高',tone:'danger'};
    if(stats.phase.status==='planned')return {label:'未开始',tone:''};
    return {label:'进行中',tone:'primary'};
  }
  function renderPhases(campaign){
    const target=document.getElementById('ad-monitor-phases'),count=document.getElementById('ad-monitor-phase-count');if(!target||!count)return;
    const phases=campaignPhases(campaign),card=target.closest('.ad-monitor-phase-card');if(card)card.hidden=!phases.length;if(!phases.length){count.textContent='0 期';target.innerHTML='';delete target.dataset.allocatedBudget;return;}
    const rows=phases.map(phase=>calculatePhase(campaign,phase)),totalBudget=phases.reduce((sum,phase)=>sum+num(phase.budget),0);count.textContent=`${phases.length} 期`;
    target.innerHTML=rows.length?rows.map((stats,index)=>{const phase=stats.phase,health=phaseHealth(stats),budgetRate=num(phase.budget)?clamp(stats.spend/num(phase.budget)*100,0,100):0,targetRate=num(phase.target_valid_leads)?clamp(stats.validLeads.length/num(phase.target_valid_leads)*100,0,100):0;return `<article class="ad-phase-performance ${health.tone}"><div class="ad-phase-performance-title"><span>${index+1}</span><div><b>${html(phase.name)}</b><small>${html(phase.start_date)} 至 ${html(phase.end_date)}</small></div><em>${html(health.label)}</em></div><div class="ad-phase-performance-metrics"><div><span>预算执行</span><b>¥${money(stats.spend)} <small>/ ¥${money(phase.budget)}</small></b><i><span style="width:${budgetRate}%"></span></i></div><div><span>有效线索</span><b>${integer(stats.validLeads.length)} <small>/ ${integer(phase.target_valid_leads)}</small></b><i><span style="width:${targetRate}%"></span></i></div><div><span>CPQL</span><b>${stats.cpql==null?'—':`¥${money(stats.cpql)}`} <small>${phase.target_cpql?`/ 目标 ¥${money(phase.target_cpql)}`:'未设目标'}</small></b></div></div>${phase.strategy?`<p>${html(phase.strategy)}</p>`:''}</article>`;}).join(''):'<div class="ad-phase-performance-empty">尚未设置分期计划</div>';
    target.dataset.allocatedBudget=String(totalBudget);
  }

  function renderAlerts(stats,alerts){
    const target=document.getElementById('ad-monitor-alerts');document.getElementById('ad-monitor-alert-count').textContent=`${alerts.length}项`;
    target.innerHTML=alerts.length?alerts.map(alert=>`<div class="ad-monitor-alert-row"><span class="ad-alert-icon ${alert.priority==='critical'?'critical':''}"><i data-lucide="${alert.priority==='critical'?'circle-alert':'triangle-alert'}"></i></span><div><b>${html(alert.title)}</b><p>${html(alert.detail)}</p></div><button class="ad-alert-open" type="button" data-ad-alert="${html(alert.id)}" aria-label="处理 ${html(alert.title)}"><i data-lucide="arrow-right"></i></button></div>`).join(''):'<div class="ad-alert-empty"><i data-lucide="circle-check-big"></i><b>当前没有需要处理的投放异常</b><span>预警只使用项目预算和目标，不套用外部行业基准。</span></div>';
    const freshness=document.getElementById('ad-monitor-freshness'),stale=stats.latest?daysSince(stats.latest):null;
    freshness.className=`ad-monitor-sync ${alerts.some(item=>item.priority==='critical')?'danger':alerts.length?'warn':''}`;
    freshness.innerHTML=`<i data-lucide="${alerts.length?'triangle-alert':'circle-check'}"></i>${stats.latest?`日报更新至 ${stats.latest}`:'等待日报'}`;
  }

  function render(){
    const root=document.getElementById('view-ad-monitor');if(!root||typeof state==='undefined'||!state.data)return;
    const status=document.getElementById('ad-monitor-status');if(status&&status.value!==ui.status)status.value=ui.status;
    renderCampaignSelect();
    const campaign=selectedCampaign(),empty=document.getElementById('ad-monitor-empty'),content=document.getElementById('ad-monitor-content');
    const hasAny=campaigns().length>0,filteredEmpty=hasAny&&!campaign;empty.hidden=!!campaign;content.hidden=!campaign;
    const emptyTitle=document.getElementById('ad-monitor-empty-title'),emptyDesc=document.getElementById('ad-monitor-empty-desc'),emptyAll=document.getElementById('ad-empty-all');
    if(emptyTitle)emptyTitle.textContent=filteredEmpty?'当前状态下没有项目':'先建立一个投放项目';if(emptyDesc)emptyDesc.textContent=filteredEmpty?'切换到全部状态查看其他项目，或新建一个投放项目。':'关联现有市场渠道后，日报数据和后端转化会自动汇总到同一条链路。';if(emptyAll)emptyAll.hidden=!filteredEmpty;
    document.getElementById('ad-daily-open').disabled=ui.savingCampaign||ui.savingDaily;
    if(!campaign){applyBusyLocks();refreshIcons();return;}
    if(!ui.start)ui.start=campaign.start_date||'';if(!ui.end)ui.end=campaign.end_date||'';
    document.getElementById('ad-monitor-start').value=ui.start;document.getElementById('ad-monitor-end').value=ui.end;
    const stats=calculateCampaign(campaign,state.data,{start:ui.start,end:ui.end}),phase=renderFunnelScope(campaign),funnelStats=phase?calculatePhase(campaign,phase,state.data):{...stats,targetSource:campaign,scopeLabel:'总项目'},alerts=collectAlerts(state.data).filter(item=>item.campaignId===campaign.id);
    renderKpis(stats,alerts);renderFunnel(funnelStats);renderTrend(stats);renderPhases(campaign);renderGroups(stats);renderAlerts(stats,alerts);syncLeadField();applyBusyLocks();refreshIcons();
  }

  function activityIsLeaf(activity){if(!activity)return false;return typeof isActivityLeaf==='function'?isActivityLeaf(activity):!!activity.tier3_parent_code;}
  function sorted(list){return (list||[]).slice().sort((a,b)=>(a.order??999)-(b.order??999)||String(a.name||'').localeCompare(String(b.name||''),'zh'));}
  function campaignChannelParts(activityCode=''){
    const activity=activityByCode(activityCode),tier3=activityIsLeaf(activity)?activityByCode(activity?.tier3_parent_code):activity,tier2=tier3?.tier2_id||activity?.tier2_id||'',m=typeof maps==='function'?maps():null;
    return {tier1:m?.t2?.[tier2]?.tier1_id||'',tier2,tier3:tier3?.code||'',activity:activity?.code||''};
  }
  function renderCampaignChannelPicker(selection={}){
    const data=state.data,m=typeof maps==='function'?maps():null,t1El=document.getElementById('ad-campaign-tier1'),t2El=document.getElementById('ad-campaign-tier2'),t3El=document.getElementById('ad-campaign-tier3'),activityEl=document.getElementById('ad-campaign-activity');
    if(!t1El||!t2El||!t3El||!activityEl)return;
    const current={tier1:selection.tier1??t1El.value??'',tier2:selection.tier2??t2El.value??'',tier3:selection.tier3??t3El.value??'',activity:selection.activity??activityEl.value??''};
    const tier1=sorted((data.channels?.tier1||[]).filter(item=>item.active!==false||item.id===current.tier1));
    t1El.innerHTML='<option value="">请选择一级渠道</option>'+tier1.map(item=>`<option value="${html(item.id)}">${html(item.name)}</option>`).join('');t1El.value=tier1.some(item=>item.id===current.tier1)?current.tier1:'';
    const tier2=sorted((data.channels?.tier2||[]).filter(item=>item.tier1_id===t1El.value&&(item.active!==false||item.id===current.tier2)));
    t2El.innerHTML=`<option value="">${t1El.value?'请选择二级渠道':'请先选择一级渠道'}</option>`+tier2.map(item=>`<option value="${html(item.id)}">${html(item.name)}</option>`).join('');t2El.value=tier2.some(item=>item.id===current.tier2)?current.tier2:'';t2El.disabled=!t1El.value;
    const tier3=(data.activities||[]).filter(item=>!activityIsLeaf(item)&&item.tier2_id===t2El.value&&(item.active!==false||item.code===current.tier3)).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||String(a.name||a.code).localeCompare(String(b.name||b.code),'zh'));
    t3El.innerHTML=`<option value="">${t2El.value?'请选择三级渠道':'请先选择二级渠道'}</option>`+tier3.map(item=>`<option value="${html(item.code)}">${html(item.name||item.code)}</option>`).join('');t3El.value=tier3.some(item=>item.code===current.tier3)?current.tier3:'';t3El.disabled=!t2El.value;
    const leaves=(data.activities||[]).filter(item=>activityIsLeaf(item)&&item.tier3_parent_code===t3El.value&&(item.active!==false||item.code===current.activity)).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||String(a.name||a.code).localeCompare(String(b.name||b.code),'zh'));
    activityEl.innerHTML=t3El.value?`<option value="${html(t3El.value)}">使用整个三级渠道</option>`+leaves.map(item=>`<option value="${html(item.code)}">${html(item.name||item.code)}</option>`).join(''):'<option value="">请先选择三级渠道</option>';
    activityEl.value=leaves.some(item=>item.code===current.activity)?current.activity:(t3El.value||'');activityEl.disabled=!t3El.value;
    document.getElementById('ad-campaign-add-tier2').disabled=!t1El.value;document.getElementById('ad-campaign-add-tier3').disabled=!t2El.value;
  }
  function syncTargetCpql(){
    const field=document.getElementById('ad-campaign-target-cpql'),value=targetCpql({budget:document.getElementById('ad-campaign-budget')?.value,target_valid_leads:document.getElementById('ad-campaign-target-valid')?.value});
    if(field)field.value=value?String(Math.round(value*100)/100):'';
    return value;
  }
  async function addCampaignChannel(level){
    const button=document.getElementById(`ad-campaign-add-${level}`);
    if(!button||button.disabled)return null;
    if(level==='tier1'&&typeof addTier1==='function'){
      const id=await addTier1({button});
      if(id)renderCampaignChannelPicker({tier1:id,tier2:'',tier3:'',activity:''});
      return id||null;
    }
    const tier1=document.getElementById('ad-campaign-tier1').value,tier2=document.getElementById('ad-campaign-tier2').value;
    if(level==='tier2'&&typeof addTier2==='function'){
      const id=await addTier2(tier1,{button});
      if(id)renderCampaignChannelPicker({tier1,tier2:id,tier3:'',activity:''});
      return id||null;
    }
    if(level==='tier3'&&typeof addTier3==='function'){
      const id=await addTier3(tier2,{button});
      if(id)renderCampaignChannelPicker({tier1,tier2,tier3:id,activity:id});
      return id||null;
    }
    return null;
  }
  function datePlus(value,days){const stamp=dateValue(value);return Number.isFinite(stamp)?new Date(stamp+days*DAY).toISOString().slice(0,10):'';}
  function projectDraftValues(){return {start_date:text(document.getElementById('ad-campaign-start')?.value),end_date:text(document.getElementById('ad-campaign-end')?.value),budget:nonNegative(document.getElementById('ad-campaign-budget')?.value),target_valid_leads:nonNegative(document.getElementById('ad-campaign-target-valid')?.value)};}
  function createPhaseDraft(index=0){
    const project=projectDraftValues(),last=ui.phaseDraft.at(-1),first=index===0&&!last,start=first?project.start_date:(last?.end_date?datePlus(last.end_date,1):''),end=project.end_date;
    return normalizePhase({id:typeof safeId==='function'?safeId('AD-PH'):stableId('AD-PH',Date.now(),index,start,end),name:first?'第一期':`第${index+1}期`,start_date:start&&end&&start<=end?start:'',end_date:end,budget:first?project.budget:0,target_valid_leads:first?project.target_valid_leads:0,status:first?'running':'planned',strategy:'',success_criteria:''},{...project,id:ui.editingCampaignId||'draft'},index);
  }
  function switchCampaignPane(name){
    ui.campaignPane=name==='phases'?'phases':'overview';document.querySelectorAll('[data-ad-campaign-pane]').forEach(button=>{const active=button.dataset.adCampaignPane===ui.campaignPane;button.classList.toggle('active',active);button.setAttribute('aria-selected',active?'true':'false');});document.querySelectorAll('[data-ad-campaign-pane-content]').forEach(pane=>{pane.hidden=pane.dataset.adCampaignPaneContent!==ui.campaignPane;});if(ui.campaignPane==='phases')renderPhasePlanner();
  }
  function phaseTotals(){return ui.phaseDraft.reduce((acc,phase)=>{acc.budget+=nonNegative(phase.budget);acc.target+=nonNegative(phase.target_valid_leads);return acc;},{budget:0,target:0});}
  function renderPhaseAllocation(){
    const target=document.getElementById('ad-phase-allocation'),count=document.getElementById('ad-campaign-phase-tab-count');if(count)count.textContent=String(ui.phaseDraft.length);if(!target)return;
    const project=projectDraftValues(),totals=phaseTotals(),budgetLeft=project.budget-totals.budget,targetLeft=project.target_valid_leads-totals.target,budgetTone=budgetLeft<-.01?'danger':Math.abs(budgetLeft)<=.01?'good':'warn',targetTone=targetLeft<0?'danger':targetLeft===0?'good':'warn';
    target.innerHTML=`<div><span>项目总预算</span><b>¥${money(project.budget)}</b></div><div class="${budgetTone}"><span>已分配预算</span><b>¥${money(totals.budget)}</b><small>${budgetLeft<0?`超出 ¥${money(Math.abs(budgetLeft))}`:`待分配 ¥${money(budgetLeft)}`}</small></div><div><span>项目有效线索目标</span><b>${integer(project.target_valid_leads)}</b></div><div class="${targetTone}"><span>分期目标合计</span><b>${integer(totals.target)}</b><small>${targetLeft<0?`超出 ${integer(Math.abs(targetLeft))} 条`:`待分配 ${integer(targetLeft)} 条`}</small></div>`;
  }
  function renderPhasePlanner(){
    const target=document.getElementById('ad-phase-list');if(!target)return;renderPhaseAllocation();
    const targetFields=phase=>Object.entries(phaseTargetMeta).map(([key,meta])=>`<div class="fld"><label>${html(meta.label)}</label><input type="number" min="0" step="${key==='target_revenue'?'any':'1'}" data-ad-phase-field="${key}" value="${num(phase[key])>0?phase[key]:''}" placeholder="${html(meta.placeholder)}"></div>`).join('');
    target.innerHTML=ui.phaseDraft.length?ui.phaseDraft.map((phase,index)=>`<article class="ad-phase-editor" data-ad-phase-id="${html(phase.id)}"><header><span class="ad-phase-index">${index+1}</span><div><input aria-label="第${index+1}期名称" maxlength="40" data-ad-phase-field="name" value="${html(phase.name)}"><small>${html(phase.start_date||'未设开始日')} 至 ${html(phase.end_date||'未设结束日')}</small></div><select aria-label="${html(phase.name)}状态" data-ad-phase-field="status"><option value="planned" ${phase.status==='planned'?'selected':''}>未开始</option><option value="running" ${phase.status==='running'?'selected':''}>进行中</option><option value="paused" ${phase.status==='paused'?'selected':''}>已暂停</option><option value="completed" ${phase.status==='completed'?'selected':''}>已完成</option></select><button class="toolbtn small" type="button" data-ad-phase-copy title="复制阶段" aria-label="复制 ${html(phase.name)}"><i data-lucide="copy"></i></button><button class="toolbtn small danger" type="button" data-ad-phase-remove title="删除阶段" aria-label="删除 ${html(phase.name)}"><i data-lucide="trash-2"></i></button></header><div class="ad-phase-editor-grid"><div class="fld"><label>开始日期 *</label><input type="date" data-ad-phase-field="start_date" value="${html(phase.start_date)}"></div><div class="fld"><label>结束日期 *</label><input type="date" data-ad-phase-field="end_date" value="${html(phase.end_date)}"></div><div class="fld"><label>阶段预算（元）*</label><input type="number" min="0" step="any" data-ad-phase-field="budget" value="${phase.budget||''}"></div><div class="fld"><label>目标 CPQL（自动）</label><input type="text" readonly value="${phase.target_cpql?`¥${money(phase.target_cpql)}`:''}" placeholder="预算 ÷ 有效线索"></div><div class="ad-phase-targets full"><div class="ad-phase-targets-head"><div><b>本期漏斗目标</b><span>点击监控漏斗节点时，会直接定位到对应目标。</span></div><span>${Object.values(phaseTargetMeta).filter((_,targetIndex)=>num(phase[Object.keys(phaseTargetMeta)[targetIndex]])>0).length} / 7 已设置</span></div><div class="ad-phase-target-grid">${targetFields(phase)}</div></div><div class="fld full"><label>投放方案 *</label><textarea maxlength="600" data-ad-phase-field="strategy" placeholder="写清人群定向、素材、版位、出价和本期验证假设">${html(phase.strategy)}</textarea></div><div class="fld full"><label>验收标准 / 复盘结论</label><textarea maxlength="400" data-ad-phase-field="success_criteria" placeholder="如：CPQL ≤ 500 元且获得 10 条有效线索；结束后补充结论">${html(phase.success_criteria)}</textarea></div></div></article>`).join(''):'<div class="ad-phase-editor-empty"><b>当前项目未设置分期</b><span>项目可以直接保存；需要分阶段管理时，再点击“新增阶段”。</span></div>';refreshIcons();
  }
  function validatePhaseDraft(existing,project){
    const phases=ui.phaseDraft.map((phase,index)=>normalizePhase(phase,project,index)).sort((a,b)=>a.start_date.localeCompare(b.start_date));
    for(let index=0;index<phases.length;index++){const phase=phases[index],previous=phases[index-1];if(!phase.name||!phase.start_date||!phase.end_date||phase.budget<0)return {error:`请补齐第 ${index+1} 期的名称、周期和预算`};if(phase.start_date>phase.end_date)return {error:`${phase.name}的结束日期不能早于开始日期`};if(phase.start_date<project.start_date||phase.end_date>project.end_date)return {error:`${phase.name}的日期必须位于项目周期内`};if(previous&&phase.start_date<=previous.end_date)return {error:`${previous.name}与${phase.name}日期重叠；并行策略请用广告组区分`};if(!phase.strategy&&!phase.legacy)return {error:`请填写${phase.name}的投放方案`};}
    const ids=new Set(phases.map(phase=>phase.id)),removed=(existing?.phases||[]).filter(phase=>phase?.legacy!==true&&!ids.has(phase.id));if(removed.some(phase=>deliveryRows().some(row=>row.campaign_id===existing.id&&text(row.phase_id)===phase.id)||(state.data.leads||[]).some(lead=>text(lead.ad_campaign_id)===existing.id&&text(lead.ad_phase_id)===phase.id)))return {error:'待删除的阶段已有日报或线索，请先迁移相关数据'};
    const totals=phases.reduce((acc,phase)=>({budget:acc.budget+phase.budget,target:acc.target+phase.target_valid_leads}),{budget:0,target:0});if(totals.budget>project.budget+.01)return {error:`分期预算合计 ¥${money(totals.budget)} 超出项目预算 ¥${money(project.budget)}`};if(project.target_valid_leads>0&&totals.target>project.target_valid_leads)return {error:`分期有效线索目标 ${integer(totals.target)} 超出项目目标 ${integer(project.target_valid_leads)}`};return {phases,totals};
  }
  function clearCampaignForm(){
    ui.editingCampaignId=null;
    ['ad-campaign-name','ad-campaign-budget','ad-campaign-target-cpql','ad-campaign-note','ad-campaign-start','ad-campaign-end',...Object.values(targetFieldIds)].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
    document.getElementById('ad-campaign-platform').value='微信朋友圈广告';document.getElementById('ad-campaign-owner').value='Tata';document.getElementById('ad-campaign-status').value='running';renderCampaignChannelPicker({tier1:'',tier2:'',tier3:'',activity:''});document.getElementById('ad-campaign-delete').hidden=true;document.getElementById('ad-campaign-editor-title').textContent='新建投放项目';document.getElementById('ad-campaign-edit-state').textContent='新项目';ui.phaseDraft=[];switchCampaignPane('overview');renderCampaignManager();syncTargetCpql();renderPhasePlanner();refreshIcons();
  }
  function fillCampaignForm(campaign){
    ui.editingCampaignId=campaign?.id||null;renderCampaignChannelPicker(campaignChannelParts(campaign?.activity_code||''));
    const values={name:campaign?.name||'',platform:campaign?.platform||'微信朋友圈广告',start:campaign?.start_date||'',end:campaign?.end_date||'',budget:campaign?.budget||'',owner:campaign?.owner||'Tata',status:campaign?.status||'running',note:campaign?.note||''};
    Object.entries(values).forEach(([key,value])=>{const el=document.getElementById(`ad-campaign-${key}`);if(el)el.value=value;});Object.entries(targetFieldIds).forEach(([key,id])=>{const el=document.getElementById(id);if(el)el.value=num(campaign?.[key])>0?campaign[key]:'';});ui.phaseDraft=campaignPhases(campaign).map(phase=>({...phase,_auto:false}));syncTargetCpql();document.getElementById('ad-campaign-delete').hidden=!campaign;document.getElementById('ad-campaign-editor-title').textContent=campaign?.name||'编辑投放项目';document.getElementById('ad-campaign-edit-state').textContent=statusLabel(campaign?.status);switchCampaignPane('overview');renderCampaignManager();renderPhasePlanner();refreshIcons();
  }
  function campaignDailyCount(id){return deliveryRows().filter(row=>row.campaign_id===id).length;}
  function campaignPhaseTree(campaign,phases,active){
    if(!active)return '';
    const nodes=phases.map((phase,index)=>`<button class="ad-campaign-phase-node" type="button" data-ad-campaign-phase-edit="${html(phase.id)}" data-ad-campaign-id="${html(campaign.id)}"><span class="ad-campaign-phase-seq">${index+1}</span><span class="ad-campaign-phase-copy"><b>${html(phase.name)}</b><small>${html(phase.start_date.slice(5))} – ${html(phase.end_date.slice(5))} · ${html(phaseStatusLabel(phase.status))}</small></span><i data-lucide="chevron-right" aria-hidden="true"></i></button>`).join('');
    return `<div class="ad-campaign-phase-tree" role="group" aria-label="${html(campaign.name)}分期计划">${nodes}<button class="ad-campaign-phase-add" type="button" data-ad-campaign-phase-add="${html(campaign.id)}"><span><i data-lucide="plus" aria-hidden="true"></i></span><span><b>新增分期计划</b><small>${phases.length?'继续拆分预算、方案与目标':'建立第一期计划'}</small></span></button></div>`;
  }
  function openCampaignPhase(campaignId,phaseId='',create=false){
    const campaign=campaignById(campaignId);if(!campaign)return;fillCampaignForm(campaign);switchCampaignPane('phases');
    if(create){ui.phaseDraft.push(createPhaseDraft(ui.phaseDraft.length));renderPhasePlanner();}
    const targetId=create?ui.phaseDraft.at(-1)?.id:phaseId;requestAnimationFrame(()=>{const card=targetId?document.querySelector(`[data-ad-phase-id="${CSS.escape(targetId)}"]`):null;card?.scrollIntoView({block:'nearest'});card?.querySelector('[data-ad-phase-field="name"]')?.focus();});
  }
  function renderCampaignManager(){
    const list=document.getElementById('ad-campaign-list'),summary=document.getElementById('ad-campaign-summary'),count=document.getElementById('ad-campaign-count');if(!list||!summary||!count)return;
    const all=campaigns().slice().sort((a,b)=>String(b.updated_at||b.created_at||'').localeCompare(String(a.updated_at||a.created_at||''))||String(a.name||'').localeCompare(String(b.name||''),'zh')),counts={running:0,paused:0,completed:0};all.forEach(item=>counts[item.status]++);count.textContent=`${all.length} 个`;summary.innerHTML=[['running','投放中'],['paused','已暂停'],['completed','已结束']].map(([key,label])=>`<div><b>${counts[key]}</b><span>${label}</span></div>`).join('');
    list.innerHTML=all.length?all.map(campaign=>{const isActive=campaign.id===ui.editingCampaignId,active=isActive?' active':'',days=campaign.start_date&&campaign.end_date?`${campaign.start_date.slice(5)} - ${campaign.end_date.slice(5)}`:'未设周期',phases=campaignPhases(campaign),current=campaign.status==='running'?phases.findIndex(phase=>phase.status==='running'):-1,phaseMeta=phases.length?`<span class="ad-campaign-item-phase">${phases.length} 期${current>=0?` · 当前第 ${current+1} 期`:''}</span>`:'';return `<article class="ad-campaign-tree${active}"><button class="ad-campaign-item${active}" type="button" data-ad-campaign-edit="${html(campaign.id)}" aria-pressed="${isActive?'true':'false'}" aria-expanded="${isActive?'true':'false'}"><span class="ad-campaign-item-main"><span class="ad-campaign-item-title"><i class="${html(campaign.status)}"></i><b>${html(campaign.name||'未命名项目')}</b></span><span class="ad-campaign-item-meta"><span>${html(campaign.platform||'未填平台')}</span><i></i><span>${html(days)}</span></span>${phaseMeta}</span><span class="ad-campaign-item-stats"><b>¥${money(campaign.budget)}</b><span>${campaignDailyCount(campaign.id)} 条日报</span></span></button>${campaignPhaseTree(campaign,phases,isActive)}</article>`;}).join(''):'<div class="ad-campaign-list-empty"><i data-lucide="folder-plus"></i><b>还没有投放项目</b><span>点击“新建”开始管理第一个项目</span></div>';refreshIcons();
  }
  function setBusyButton(button,busy,busyText,idleText){
    if(!button)return;
    if(busy){
      if(button.dataset.adBusyLock!=='true'){
        button.dataset.adBusyLock='true';
        button.dataset.adBusyWasDisabled=button.disabled?'true':'false';
      }
      button.disabled=true;
      button.setAttribute('aria-busy','true');
      if(!button.dataset.idleHtml)button.dataset.idleHtml=button.innerHTML;
      button.textContent=busyText;
      return;
    }
    if(button.dataset.adBusyLock!=='true')return;
    button.disabled=button.dataset.adBusyWasDisabled==='true';
    button.removeAttribute('aria-busy');
    delete button.dataset.adBusyLock;
    delete button.dataset.adBusyWasDisabled;
    if(button.dataset.idleHtml){button.innerHTML=button.dataset.idleHtml;delete button.dataset.idleHtml;}
    else if(idleText)button.textContent=idleText;
  }
  function setBusyDisabled(element,busy){
    if(!element)return;
    if(busy){
      if(element.dataset.adBusyLock!=='true'){
        element.dataset.adBusyLock='true';
        element.dataset.adBusyWasDisabled=element.disabled?'true':'false';
      }
      element.disabled=true;
      element.setAttribute('aria-busy','true');
      return;
    }
    if(element.dataset.adBusyLock!=='true')return;
    element.disabled=element.dataset.adBusyWasDisabled==='true';
    element.removeAttribute('aria-busy');
    delete element.dataset.adBusyLock;
    delete element.dataset.adBusyWasDisabled;
  }
  function setMonitorContextLocked(busy){
    ['ad-monitor-back','ad-monitor-campaign','ad-monitor-status','ad-monitor-start','ad-monitor-end','ad-monitor-target-scope','ad-daily-open','ad-campaign-open','ad-empty-create','ad-empty-all'].forEach(id=>setBusyDisabled(document.getElementById(id),busy));
  }
  function applyBusyLocks(){
    if(ui.savingCampaign)setCampaignSaving(true);
    if(ui.savingDaily)setDailySaving(true);
  }
  function setCampaignSaving(busy){
    ui.savingCampaign=busy;
    setBusyButton(document.getElementById('ad-campaign-save'),busy,'保存中…','保存项目');
    ['ad-campaign-new','ad-campaign-next','ad-campaign-delete','ad-campaign-close'].forEach(id=>setBusyButton(document.getElementById(id),busy,'保存中…'));
    const modal=document.getElementById('ad-campaign-modal');if(modal){if(busy)modal.setAttribute('aria-busy','true');else modal.removeAttribute('aria-busy');}
    const body=document.querySelector('#ad-campaign-modal .modal-body');if(body)body.inert=busy;
    document.getElementById('ad-campaign-list')?.querySelectorAll('[data-ad-campaign-edit],[data-ad-campaign-phase-add],[data-ad-campaign-phase-edit]').forEach(button=>setBusyButton(button,busy,'保存中…'));
    setMonitorContextLocked(busy||ui.savingDaily);
  }
  function setDailySaving(busy,mode='save'){
    ui.savingDaily=busy;
    setBusyButton(document.getElementById('ad-daily-save'),busy,mode==='delete'?'删除中…':mode==='import'?'导入中…':'保存中…','保存日报');
    ['ad-daily-clear','ad-daily-import','ad-daily-template','ad-daily-close'].forEach(id=>setBusyButton(document.getElementById(id),busy,mode==='delete'?'删除中…':mode==='import'?'导入中…':'保存中…'));
    setBusyDisabled(document.getElementById('ad-daily-file'),busy);
    const modal=document.getElementById('ad-daily-modal');if(modal){if(busy)modal.setAttribute('aria-busy','true');else modal.removeAttribute('aria-busy');}
    const body=document.querySelector('#ad-daily-modal .modal-body');if(body)body.inert=busy;
    document.getElementById('ad-daily-list')?.querySelectorAll('[data-ad-daily-edit],[data-ad-daily-delete]').forEach(button=>setBusyButton(button,busy,mode==='delete'?'删除中…':mode==='import'?'导入中…':'保存中…'));
    setMonitorContextLocked(busy||ui.savingCampaign);
  }
  function canCloseModal(id){
    const busy=id==='ad-campaign-modal'?ui.savingCampaign:ui.savingDaily;
    if(!busy)return true;
    if(typeof toast==='function')toast('正在保存，请等待完成后再关闭');
    return false;
  }
  function closeModal(id){
    if(canCloseModal(id))document.getElementById(id)?.classList.remove('show');
  }
  function openCampaignEditor(id=ui.campaignId){const campaign=campaignById(id),mask=document.getElementById('ad-campaign-modal');campaign?fillCampaignForm(campaign):clearCampaignForm();renderCampaignManager();mask.classList.add('show');requestAnimationFrame(()=>{if(innerWidth<=680)mask.querySelector('.modal-body')?.scrollTo({top:0});else mask.querySelector('.ad-campaign-editor')?.scrollTo({top:0});});}
  function openTargetEditor(field='target_valid_leads'){
    const phaseId=ui.targetScope==='project'?'':ui.targetScope;openCampaignEditor();
    if(!phaseId){const details=document.getElementById('ad-campaign-funnel-targets');if(details)details.open=true;requestAnimationFrame(()=>document.getElementById(targetFieldIds[field]||targetFieldIds.target_valid_leads)?.focus());return;}
    switchCampaignPane('phases');requestAnimationFrame(()=>{const input=document.querySelector(`[data-ad-phase-id="${CSS.escape(phaseId)}"] [data-ad-phase-field="${CSS.escape(field)}"]`),card=input?.closest('[data-ad-phase-id]');card?.scrollIntoView({block:'center'});input?.focus();});
  }
  async function saveCampaign(){
    if(ui.savingCampaign)return;
    const name=text(document.getElementById('ad-campaign-name').value),activityCode=text(document.getElementById('ad-campaign-activity').value),start=text(document.getElementById('ad-campaign-start').value),end=text(document.getElementById('ad-campaign-end').value),budget=num(document.getElementById('ad-campaign-budget').value);
    if(!name||!activityCode||!start||!end||budget<=0){if(typeof toast==='function')toast('项目名称、关联渠道、周期和预算必填');return;}
    if(start>end){if(typeof toast==='function')toast('项目结束日期不能早于开始日期');return;}
    const data=state.data,before=JSON.parse(JSON.stringify(data.ad_campaigns||[])),beforeSelection={campaignId:ui.campaignId,start:ui.start,end:ui.end},now=new Date().toISOString(),existing=campaignById(ui.editingCampaignId);
    const incompatibleLeads=existing?(data.leads||[]).filter(lead=>text(lead.ad_campaign_id)===existing.id&&(!activityMatches(lead.activity_code,activityCode,data)||!inRange(text(lead.date),start,end))):[];
    if(incompatibleLeads.length){if(typeof toast==='function')toast(`有 ${incompatibleLeads.length} 条关联线索不在新渠道或周期内，请先迁移线索再修改项目`);return;}
    const targets=Object.fromEntries(Object.entries(targetFieldIds).map(([key,id])=>{const value=text(document.getElementById(id)?.value);return [key,value===''?null:nonNegative(value)];})),targetValid=num(targets.target_valid_leads),project={id:existing?.id||ui.editingCampaignId||'draft',start_date:start,end_date:end,budget,target_valid_leads:targetValid},phaseValidation=validatePhaseDraft(existing,project);if(phaseValidation.error){switchCampaignPane('phases');if(typeof toast==='function')toast(phaseValidation.error);return;}
    const projectStatus=document.getElementById('ad-campaign-status').value||'running',row={...existing,id:existing?.id||(typeof safeId==='function'?safeId('AD-CMP'):stableId('AD-CMP',name,start,end)),name,activity_code:activityCode,platform:text(document.getElementById('ad-campaign-platform').value)||'微信朋友圈广告',start_date:start,end_date:end,budget,...targets,target_cpql:targetCpql({budget,target_valid_leads:targetValid}),phases:phaseValidation.phases.map(({_auto,...phase})=>({...phase,status:projectStatus==='completed'?'completed':projectStatus==='paused'&&phase.status==='running'?'paused':phase.status})),owner:text(document.getElementById('ad-campaign-owner').value)||'Tata',status:projectStatus,note:text(document.getElementById('ad-campaign-note').value)||null,created_at:existing?.created_at||now,updated_at:now};
    const index=(data.ad_campaigns||[]).findIndex(item=>item.id===row.id);if(index>=0)data.ad_campaigns[index]=row;else data.ad_campaigns.push(row);ui.campaignId=row.id;ui.start=row.start_date;ui.end=row.end_date;
    setCampaignSaving(true);try{await Promise.resolve(typeof persist==='function'?persist(`保存投放项目：${row.name}`):null);fillCampaignForm(row);renderCampaignManager();refreshDashboardAfterAdChange();if(typeof toast==='function')toast(existing?'投放项目已更新':'投放项目已添加，可继续新建');}catch(error){data.ad_campaigns=before;ui.campaignId=beforeSelection.campaignId;ui.start=beforeSelection.start;ui.end=beforeSelection.end;existing?fillCampaignForm(existing):clearCampaignForm();renderCampaignManager();refreshDashboardAfterAdChange();if(typeof toast==='function')toast(`项目保存失败：${error.message||error}`);}finally{setCampaignSaving(false);}
  }
  async function deleteCampaign(){
    if(ui.savingCampaign)return;
    const campaign=campaignById(ui.editingCampaignId);if(!campaign)return;
    const linkedLeads=(state.data.leads||[]).filter(lead=>text(lead.ad_campaign_id)===campaign.id);if(linkedLeads.length){if(typeof toast==='function')toast(`该项目已有 ${linkedLeads.length} 条关联线索，不能删除；可将状态改为已结束`);return;}
    if(!confirm(`确认删除投放项目「${campaign.name}」及其投放日报？`))return;
    const beforeCampaigns=JSON.parse(JSON.stringify(state.data.ad_campaigns||[])),beforeRows=JSON.parse(JSON.stringify(state.data.ad_delivery_daily||[])),beforeSelection={campaignId:ui.campaignId,start:ui.start,end:ui.end};
    state.data.ad_campaigns=state.data.ad_campaigns.filter(row=>row.id!==campaign.id);state.data.ad_delivery_daily=state.data.ad_delivery_daily.filter(row=>row.campaign_id!==campaign.id);ui.campaignId='';ui.start='';ui.end='';setCampaignSaving(true);
    try{await Promise.resolve(typeof persist==='function'?persist(`删除投放项目：${campaign.name}`):null);const next=campaigns()[0];next?fillCampaignForm(next):clearCampaignForm();renderCampaignManager();refreshDashboardAfterAdChange();if(typeof toast==='function')toast('投放项目已删除');}catch(error){state.data.ad_campaigns=beforeCampaigns;state.data.ad_delivery_daily=beforeRows;ui.campaignId=beforeSelection.campaignId;ui.start=beforeSelection.start;ui.end=beforeSelection.end;fillCampaignForm(campaign);renderCampaignManager();refreshDashboardAfterAdChange();if(typeof toast==='function')toast(`项目删除失败：${error.message||error}`);}finally{setCampaignSaving(false);}
  }

  function dailyGroups(campaignId){return [...new Set(deliveryRows().filter(row=>row.campaign_id===campaignId).map(row=>text(row.ad_group)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh'));}
  function renderDailyPhaseOptions(campaign,selected=''){
    const field=document.getElementById('ad-daily-phase-field'),select=document.getElementById('ad-daily-phase'),hint=document.getElementById('ad-daily-phase-hint');if(!select||!campaign)return;
    const date=text(document.getElementById('ad-daily-date')?.value),phases=campaignPhases(campaign);if(field)field.hidden=!phases.length;if(!phases.length){select.innerHTML='';select.value='';select.disabled=true;if(hint)hint.textContent='当前项目未设置分期';return;}
    const matched=date?phases.filter(phase=>inRange(date,phase.start_date,phase.end_date)):phases,preferred=text(selected)||text(select.value),automatic=matched.length===1?matched[0].id:'',value=matched.some(phase=>phase.id===preferred)?preferred:automatic;
    select.innerHTML=`<option value="">${matched.length?'请选择投放阶段':'当前日期不在任一阶段内'}</option>`+matched.map(phase=>`<option value="${html(phase.id)}">${html(phase.name)} · ${html(phase.start_date.slice(5))}-${html(phase.end_date.slice(5))}</option>`).join('');select.value=value;select.disabled=!matched.length;if(hint)hint.textContent=!matched.length?'请修改日期或先在项目中完善分期周期':matched.length===1?`已自动匹配${matched[0].name}`:'当前日期匹配多个阶段，请人工确认';
  }
  function clearDailyForm(){ui.editingDailyId=null;['ad-daily-group','ad-daily-impressions','ad-daily-clicks','ad-daily-visits','ad-daily-leads','ad-daily-spend'].forEach(id=>document.getElementById(id).value='');document.getElementById('ad-daily-date').value=today();renderDailyPhaseOptions(selectedCampaign());}
  function fillDailyForm(row){ui.editingDailyId=row.id;document.getElementById('ad-daily-date').value=row.date||'';renderDailyPhaseOptions(selectedCampaign(),row.phase_id||rowPhaseId(row,selectedCampaign()));document.getElementById('ad-daily-group').value=row.ad_group||'';document.getElementById('ad-daily-impressions').value=row.impressions||'';document.getElementById('ad-daily-clicks').value=row.clicks||'';document.getElementById('ad-daily-visits').value=row.landing_visits||'';document.getElementById('ad-daily-leads').value=row.leads||'';document.getElementById('ad-daily-spend').value=row.spend||'';}
  function renderDailyList(){
    const campaign=selectedCampaign();if(!campaign)return;
    const rows=deliveryRows().filter(row=>row.campaign_id===campaign.id).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(a.ad_group).localeCompare(String(b.ad_group),'zh')),hasPhases=campaignPhases(campaign).length>0;
    document.getElementById('ad-daily-context').innerHTML=`<b>${html(campaign.name)}</b> · ${html(optionLabel(campaign))}`;document.getElementById('ad-daily-groups').innerHTML=dailyGroups(campaign.id).map(group=>`<option value="${html(group)}"></option>`).join('');document.getElementById('ad-daily-list-count').textContent=`${rows.length}条`;
    document.getElementById('ad-daily-list').innerHTML=`<thead><tr><th>日期</th>${hasPhases?'<th>阶段</th>':''}<th>广告组</th><th>曝光</th><th>点击</th><th>落地页访问</th><th>广告留资</th><th>消耗（元）</th><th>操作</th></tr></thead><tbody>${rows.length?rows.slice(0,60).map(row=>{const phase=phaseForDate(campaign,row.date,row.phase_id);return `<tr><td>${html(row.date)}</td>${hasPhases?`<td><span class="ad-daily-phase-tag">${html(phase?.name||'未匹配')}</span></td>`:''}<td>${html(row.ad_group)}</td><td>${integer(row.impressions)}</td><td>${integer(row.clicks)}</td><td>${integer(row.landing_visits)}</td><td>${integer(row.leads)}</td><td>${money(row.spend)}</td><td><button class="toolbtn small" type="button" data-ad-daily-edit="${html(row.id)}">编辑</button><button class="toolbtn small danger" type="button" data-ad-daily-delete="${html(row.id)}">删除</button></td></tr>`;}).join(''):`<tr><td colspan="${hasPhases?9:8}" class="dim">暂无日报</td></tr>`}</tbody>`;
  }
  function openDailyEditor(){if(ui.savingDaily)return;const campaign=selectedCampaign();if(!campaign){openCampaignEditor('');if(typeof toast==='function')toast('请先创建投放项目，保存后即可录入日报');return;}clearDailyForm();renderDailyList();document.getElementById('ad-daily-modal').classList.add('show');}
  async function saveDaily(){
    if(ui.savingDaily)return;
    const campaign=selectedCampaign(),date=text(document.getElementById('ad-daily-date').value),phases=campaignPhases(campaign),phaseId=phases.length?text(document.getElementById('ad-daily-phase').value):'',group=text(document.getElementById('ad-daily-group').value),phase=phases.length?phaseForDate(campaign,date,phaseId):null;if(!campaign||!date||!group){if(typeof toast==='function')toast('日期和广告组必填');return;}if(phases.length&&!phaseId){if(typeof toast==='function')toast('当前项目已设置分期，请选择投放阶段');return;}if(phases.length&&(!phase||phase.id!==phaseId)){if(typeof toast==='function')toast('所选阶段与日报日期不匹配');return;}
    const impressions=num(document.getElementById('ad-daily-impressions').value),clicks=num(document.getElementById('ad-daily-clicks').value),visits=num(document.getElementById('ad-daily-visits').value),leads=num(document.getElementById('ad-daily-leads').value),spend=num(document.getElementById('ad-daily-spend').value);
    if([impressions,clicks,visits,leads,spend].some(value=>value<0)){if(typeof toast==='function')toast('曝光、点击、访问、留资和消耗不能为负数');return;}
    if(clicks>impressions||visits>clicks||leads>clicks){if(typeof toast==='function')toast('请检查漏斗数据：点击不应高于曝光，访问/留资不应高于点击');return;}
    const before=JSON.parse(JSON.stringify(state.data.ad_delivery_daily||[])),existing=(state.data.ad_delivery_daily||[]).find(row=>row.id===ui.editingDailyId)||(state.data.ad_delivery_daily||[]).find(row=>row.campaign_id===campaign.id&&rowPhaseId(row,campaign)===phaseId&&row.date===date&&text(row.ad_group)===group),now=new Date().toISOString();
    const row={...existing,id:existing?.id||stableId('AD-DAY',campaign.id,phaseId,date,group),campaign_id:campaign.id,phase_id:phaseId||null,date,ad_group:group,impressions,clicks,landing_visits:visits,leads,spend,created_at:existing?.created_at||now,updated_at:now};const index=state.data.ad_delivery_daily.findIndex(item=>item.id===row.id);if(index>=0)state.data.ad_delivery_daily[index]=row;else state.data.ad_delivery_daily.push(row);
    setDailySaving(true,'save');try{await Promise.resolve(typeof persist==='function'?persist(`保存广告日报：${campaign.name} ${date}`):null);clearDailyForm();renderDailyList();refreshDashboardAfterAdChange();if(typeof toast==='function')toast(existing?'日报已更新':'日报已保存');}catch(error){state.data.ad_delivery_daily=before;renderDailyList();refreshDashboardAfterAdChange();if(typeof toast==='function')toast(`日报保存失败：${error.message||error}`);}finally{setDailySaving(false);}
  }
  async function deleteDaily(id){if(ui.savingDaily)return;const row=deliveryRows().find(item=>item.id===id);if(!row||!confirm(`确认删除 ${row.date} · ${row.ad_group} 的日报？`))return;const before=JSON.parse(JSON.stringify(state.data.ad_delivery_daily));state.data.ad_delivery_daily=state.data.ad_delivery_daily.filter(item=>item.id!==id);setDailySaving(true,'delete');try{await Promise.resolve(typeof persist==='function'?persist('删除广告投放日报'):null);renderDailyList();refreshDashboardAfterAdChange();if(typeof toast==='function')toast('日报已删除');}catch(error){state.data.ad_delivery_daily=before;renderDailyList();refreshDashboardAfterAdChange();if(typeof toast==='function')toast(`日报删除失败：${error.message||error}`);}finally{setDailySaving(false);}}

  function parseCsvText(source){
    if(typeof parseCSV==='function')return parseCSV(source);
    const rows=[];let row=[],cell='',quoted=false;const input=String(source||'').replace(/^\ufeff/,'');
    for(let i=0;i<input.length;i++){const char=input[i],next=input[i+1];if(char==='"'&&quoted&&next==='"'){cell+='"';i++;}else if(char==='"')quoted=!quoted;else if(char===','&&!quoted){row.push(cell);cell='';}else if((char==='\n'||char==='\r')&&!quoted){if(char==='\r'&&next==='\n')i++;row.push(cell);if(row.some(value=>text(value)))rows.push(row);row=[];cell='';}else cell+=char;}
    row.push(cell);if(row.some(value=>text(value)))rows.push(row);return rows;
  }
  const DAILY_ALIASES={date:['日期','投放日期','date'],phase:['投放阶段','阶段','分期','phase'],ad_group:['广告组','广告组/创意','创意名称','广告计划','ad_group'],impressions:['曝光','曝光量','展现','impressions'],clicks:['点击','点击量','clicks'],landing_visits:['落地页访问','访问','页面访问','landing_visits'],leads:['广告留资','留资','表单','leads'],spend:['消耗','花费','费用','spend','cost']};
  function dailyObjects(rows,campaignId){
    if(!Array.isArray(rows)||rows.length<2)return {rows:[],errors:['CSV没有可导入的数据']};
    const headers=rows[0].map(value=>text(value).toLowerCase().replace(/[\s_\/]/g,'')),map={};Object.entries(DAILY_ALIASES).forEach(([field,aliases])=>{const index=headers.findIndex(header=>aliases.some(alias=>header===alias.toLowerCase().replace(/[\s_\/]/g,'')));if(index>=0)map[field]=index;});
    if(map.date==null||map.ad_group==null)return {rows:[],errors:['CSV必须包含日期和广告组两列']};
    const campaign=campaignById(campaignId),phases=campaignPhases(campaign),errors=[],output=[];rows.slice(1).forEach((row,index)=>{const get=field=>map[field]==null?'':text(row[map[field]]),date=get('date').slice(0,10),group=get('ad_group'),phaseValue=get('phase');if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!group){errors.push(`第${index+2}行日期或广告组无效`);return;}const phase=phases.length?(phases.find(item=>item.id===phaseValue||item.name===phaseValue)||phaseForDate(campaign,date)):null;if(phases.length&&!phase){errors.push(`第${index+2}行无法根据日期或阶段名匹配投放阶段`);return;}if(phase&&!inRange(date,phase.start_date,phase.end_date)){errors.push(`第${index+2}行日期不在${phase.name}周期内`);return;}const item={campaign_id:campaignId,phase_id:phase?.id||null,date,ad_group:group,impressions:num(get('impressions')),clicks:num(get('clicks')),landing_visits:num(get('landing_visits')),leads:num(get('leads')),spend:num(get('spend'))};if([item.impressions,item.clicks,item.landing_visits,item.leads,item.spend].some(value=>value<0)){errors.push(`第${index+2}行存在负数指标`);return;}if(item.clicks>item.impressions||item.landing_visits>item.clicks||item.leads>item.clicks){errors.push(`第${index+2}行漏斗数据倒挂`);return;}output.push(item);});return {rows:output,errors};
  }
  function upsertDailyRows(items,data=state.data){let added=0,updated=0,skipped=0;data.ad_delivery_daily=Array.isArray(data.ad_delivery_daily)?data.ad_delivery_daily:[];items.forEach(item=>{const metrics=['impressions','clicks','landing_visits','leads','spend'];if(metrics.some(key=>num(item[key])<0)){skipped++;return;}const campaign=campaignById(item.campaign_id,data),phaseId=text(item.phase_id)||rowPhaseId(item,campaign),existing=data.ad_delivery_daily.find(row=>row.campaign_id===item.campaign_id&&rowPhaseId(row,campaign)===phaseId&&row.date===item.date&&text(row.ad_group)===text(item.ad_group)),now=new Date().toISOString(),row={...existing,...item,phase_id:phaseId,...Object.fromEntries(metrics.map(key=>[key,nonNegative(item[key])])),id:existing?.id||stableId('AD-DAY',item.campaign_id,phaseId,item.date,item.ad_group),created_at:existing?.created_at||now,updated_at:now};if(existing){data.ad_delivery_daily[data.ad_delivery_daily.indexOf(existing)]=row;updated++;}else{data.ad_delivery_daily.push(row);added++;}});return {added,updated,skipped};}
  async function importDailyFile(file){
    if(ui.savingDaily)return;
    const campaign=selectedCampaign();if(!campaign)return;const parsed=dailyObjects(parseCsvText(await file.text()),campaign.id);if(parsed.errors.length){alert(`导入未完成：\n${parsed.errors.slice(0,10).join('\n')}`);return;}
    const before=JSON.parse(JSON.stringify(state.data.ad_delivery_daily||[])),result=upsertDailyRows(parsed.rows);
    setDailySaving(true,'import');try{await Promise.resolve(typeof persist==='function'?persist(`导入广告日报：${campaign.name}`):null);renderDailyList();refreshDashboardAfterAdChange();if(typeof toast==='function')toast(`已导入 ${result.added} 条，更新 ${result.updated} 条`);}catch(error){state.data.ad_delivery_daily=before;renderDailyList();refreshDashboardAfterAdChange();if(typeof toast==='function')toast(`日报导入失败：${error.message||error}`);}finally{setDailySaving(false);}
  }
  function downloadDailyTemplate(){const campaign=selectedCampaign(),phase=campaignPhases(campaign)[0],exampleDate=phase?.start_date||campaign?.start_date||'2026-07-20',body=phase?`\ufeff日期,投放阶段,广告组/创意,曝光,点击,落地页访问,广告留资,消耗\n${exampleDate},${phase.name},目标人群A版,10000,180,120,12,2600\n`:`\ufeff日期,广告组/创意,曝光,点击,落地页访问,广告留资,消耗\n${exampleDate},目标人群A版,10000,180,120,12,2600\n`;const blob=new Blob([body],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=phase?'推广投放分期日报模板.csv':'推广投放日报模板.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}

  function syncLeadField(activityCode,selectedCampaignId,selectedPhaseId){
    const field=document.getElementById('l-ad-group-field'),campaignField=document.getElementById('l-ad-campaign-field'),campaignSelect=document.getElementById('l-ad-campaign'),hint=document.getElementById('l-ad-campaign-hint'),phaseField=document.getElementById('l-ad-phase-field'),phaseSelect=document.getElementById('l-ad-phase'),phaseHint=document.getElementById('l-ad-phase-hint'),input=document.getElementById('l-ad-group'),options=document.getElementById('l-ad-group-options');if(!field||!campaignField||!campaignSelect||!phaseField||!phaseSelect||!input||!options||typeof state==='undefined'||!state.data)return;
    const code=activityCode||document.getElementById('l-act')?.value||'',date=text(document.getElementById('l-date')?.value),linked=campaigns().filter(campaign=>activityMatches(code,campaign.activity_code)&&(!date||inRange(date,text(campaign.start_date),text(campaign.end_date))));field.hidden=!linked.length;campaignField.hidden=!linked.length;if(!linked.length){campaignSelect.innerHTML='';phaseField.hidden=true;phaseSelect.innerHTML='';input.value='';options.innerHTML='';return;}
    const preferred=text(selectedCampaignId)||text(campaignSelect.value),valid=linked.some(campaign=>campaign.id===preferred)?preferred:(linked.length===1?linked[0].id:'');campaignSelect.innerHTML=`<option value="">${linked.length>1?'请选择投放项目':'自动关联唯一项目'}</option>`+linked.map(campaign=>`<option value="${html(campaign.id)}">${html(campaign.name)} · ${statusLabel(campaign.status)}</option>`).join('');campaignSelect.value=valid;if(hint)hint.textContent=linked.length>1?'当前渠道存在多个项目，必须选择项目后再保存线索。':'已自动关联当前渠道唯一的投放项目。';
    const campaign=campaignById(valid),phases=campaignPhases(campaign),matched=campaign&&date?phases.filter(phase=>inRange(date,phase.start_date,phase.end_date)):phases,phasePreferred=text(selectedPhaseId)||text(phaseSelect.value),phaseValue=matched.some(phase=>phase.id===phasePreferred)?phasePreferred:(matched.length===1?matched[0].id:'');phaseField.hidden=!campaign||!phases.length;phaseSelect.innerHTML=phases.length?`<option value="">${matched.length?'请选择投放阶段':'当前日期未匹配分期'}</option>`+matched.map(phase=>`<option value="${html(phase.id)}">${html(phase.name)}</option>`).join(''):'';phaseSelect.value=phaseValue;phaseSelect.disabled=!matched.length;if(phaseHint)phaseHint.textContent=matched.length===1?`已按日期匹配${matched[0].name}`:matched.length?'请确认线索对应的投放阶段':'请调整线索日期或分期周期';
    const ids=new Set(valid?[valid]:linked.map(item=>item.id)),groups=[...new Set(deliveryRows().filter(row=>ids.has(row.campaign_id)&&(!phaseValue||rowPhaseId(row,campaignById(row.campaign_id))===phaseValue)).map(row=>text(row.ad_group)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh'));options.innerHTML=groups.map(group=>`<option value="${html(group)}"></option>`).join('');
  }
  function syncLeadCampaignForDate(){
    syncLeadField('','');
  }
  function openLeadEntry(group){
    const campaign=selectedCampaign(),activity=campaign&&activityByCode(campaign.activity_code);if(!campaign||!activity)return;if(typeof showView==='function')showView('entry-lead');
    if(typeof resetEntryFormTab==='function')resetEntryFormTab('lead');const tier1=typeof tier1OfTier2==='function'?tier1OfTier2(activity.tier2_id):'';if(document.getElementById('l-tier1'))document.getElementById('l-tier1').value=tier1||'';if(typeof renderLeadChannelInputs==='function')renderLeadChannelInputs(activity.tier2_id||'',activity.code);const dateField=document.getElementById('l-date');if(dateField&&!dateField.value){const current=today(),scopeDate=inRange(current,campaign.start_date,campaign.end_date)?current:(inRange(ui.end,campaign.start_date,campaign.end_date)?ui.end:(campaign.end_date||campaign.start_date||current));dateField.value=scopeDate;}syncLeadField(activity.code,campaign.id);document.getElementById('l-ad-group').value=group||'';requestAnimationFrame(()=>document.getElementById('l-company')?.focus());
  }
  function open(id){if(id){ui.campaignId=id;ui.start='';ui.end='';ui.targetScope='project';}if(typeof showView==='function')showView('entry-act');if(typeof window.setEntryWorkspaceMode==='function')window.setEntryWorkspaceMode('entry-act','monitor',{focus:true});render();requestAnimationFrame(()=>{const wrap=document.getElementById('ad-monitor-groups')?.closest('.data-scroll');if(wrap)wrap.scrollLeft=0;});}

  function init(){
    const root=document.getElementById('view-ad-monitor');if(!root||root.dataset.adMonitorReady)return;root.dataset.adMonitorReady='true';
    ['ad-campaign-modal','ad-daily-modal'].forEach(id=>{const modal=document.getElementById(id);if(modal&&modal.parentElement!==document.body)document.body.appendChild(modal);});
    document.getElementById('ad-monitor-open')?.addEventListener('click',()=>open());document.getElementById('ad-monitor-back')?.addEventListener('click',()=>{if(typeof showView==='function')showView('entry-act');window.setEntryWorkspaceMode?.('entry-act','list',{focus:true});});
    document.getElementById('ad-monitor-campaign')?.addEventListener('change',event=>{ui.campaignId=event.target.value;ui.start='';ui.end='';ui.targetScope='project';render();});
    document.getElementById('ad-monitor-status')?.addEventListener('change',event=>{ui.status=event.target.value;ui.campaignId='';ui.start='';ui.end='';ui.targetScope='project';render();});
    document.getElementById('ad-monitor-target-scope')?.addEventListener('change',event=>{ui.targetScope=event.target.value||'project';render();});
    document.getElementById('ad-monitor-start')?.addEventListener('change',event=>{ui.start=event.target.value;render();});document.getElementById('ad-monitor-end')?.addEventListener('change',event=>{ui.end=event.target.value;render();});
    document.getElementById('ad-campaign-tier1')?.addEventListener('change',event=>renderCampaignChannelPicker({tier1:event.target.value,tier2:'',tier3:'',activity:''}));document.getElementById('ad-campaign-tier2')?.addEventListener('change',event=>renderCampaignChannelPicker({tier1:document.getElementById('ad-campaign-tier1').value,tier2:event.target.value,tier3:'',activity:''}));document.getElementById('ad-campaign-tier3')?.addEventListener('change',event=>renderCampaignChannelPicker({tier1:document.getElementById('ad-campaign-tier1').value,tier2:document.getElementById('ad-campaign-tier2').value,tier3:event.target.value,activity:event.target.value}));
    document.getElementById('ad-campaign-add-tier1')?.addEventListener('click',()=>addCampaignChannel('tier1'));document.getElementById('ad-campaign-add-tier2')?.addEventListener('click',()=>addCampaignChannel('tier2'));document.getElementById('ad-campaign-add-tier3')?.addEventListener('click',()=>addCampaignChannel('tier3'));
    ['ad-campaign-start','ad-campaign-end','ad-campaign-budget','ad-campaign-target-valid'].forEach(id=>document.getElementById(id)?.addEventListener('input',()=>{syncTargetCpql();renderPhaseAllocation();}));
    document.querySelector('.ad-campaign-editor-tabs')?.addEventListener('click',event=>{const button=event.target.closest('[data-ad-campaign-pane]');if(button)switchCampaignPane(button.dataset.adCampaignPane);});
    document.getElementById('ad-phase-add')?.addEventListener('click',()=>{ui.phaseDraft.push(createPhaseDraft(ui.phaseDraft.length));renderPhasePlanner();});
    document.getElementById('ad-phase-list')?.addEventListener('input',event=>{const field=event.target.closest('[data-ad-phase-field]'),card=event.target.closest('[data-ad-phase-id]');if(!field||!card)return;const phase=ui.phaseDraft.find(item=>item.id===card.dataset.adPhaseId);if(!phase)return;const key=field.dataset.adPhaseField,isNumber=key==='budget'||Object.prototype.hasOwnProperty.call(phaseTargetMeta,key);phase[key]=isNumber?(field.value===''?null:nonNegative(field.value)):field.value;phase._auto=false;phase.target_cpql=targetCpql(phase);renderPhaseAllocation();const cpql=card.querySelector('input[readonly]');if(cpql)cpql.value=phase.target_cpql?`¥${money(phase.target_cpql)}`:'';const configured=card.querySelector('.ad-phase-targets-head>span');if(configured)configured.textContent=`${Object.keys(phaseTargetMeta).filter(targetKey=>num(phase[targetKey])>0).length} / 7 已设置`;if(key==='start_date'||key==='end_date'){const caption=card.querySelector('header small');if(caption)caption.textContent=`${phase.start_date||'未设开始日'} 至 ${phase.end_date||'未设结束日'}`;}});
    document.getElementById('ad-phase-list')?.addEventListener('click',event=>{const card=event.target.closest('[data-ad-phase-id]');if(!card)return;const index=ui.phaseDraft.findIndex(item=>item.id===card.dataset.adPhaseId);if(index<0)return;if(event.target.closest('[data-ad-phase-copy]')){const source=ui.phaseDraft[index],copy={...source,id:typeof safeId==='function'?safeId('AD-PH'):stableId('AD-PH',Date.now(),source.id),name:`${source.name} 副本`,status:'planned'};ui.phaseDraft.splice(index+1,0,copy);renderPhasePlanner();}if(event.target.closest('[data-ad-phase-remove]')){ui.phaseDraft.splice(index,1);renderPhasePlanner();}});
    document.getElementById('ad-campaign-open')?.addEventListener('click',()=>{if(!ui.savingCampaign)openCampaignEditor();});document.getElementById('ad-empty-create')?.addEventListener('click',()=>{if(!ui.savingCampaign)openCampaignEditor('');});document.getElementById('ad-empty-all')?.addEventListener('click',()=>{if(ui.savingCampaign)return;ui.status='all';ui.campaignId='';ui.start='';ui.end='';render();});document.getElementById('ad-campaign-close')?.addEventListener('click',()=>closeModal('ad-campaign-modal'));document.getElementById('ad-campaign-new')?.addEventListener('click',()=>{if(!ui.savingCampaign)clearCampaignForm();});document.getElementById('ad-campaign-next')?.addEventListener('click',()=>{if(!ui.savingCampaign)clearCampaignForm();});document.getElementById('ad-campaign-list')?.addEventListener('click',event=>{if(ui.savingCampaign)return;const add=event.target.closest('[data-ad-campaign-phase-add]'),phase=event.target.closest('[data-ad-campaign-phase-edit]'),button=event.target.closest('[data-ad-campaign-edit]');if(add){openCampaignPhase(add.dataset.adCampaignPhaseAdd,'',true);return;}if(phase){openCampaignPhase(phase.dataset.adCampaignId,phase.dataset.adCampaignPhaseEdit);return;}if(button){const campaign=campaignById(button.dataset.adCampaignEdit);if(campaign)fillCampaignForm(campaign);}});document.getElementById('ad-campaign-save')?.addEventListener('click',saveCampaign);document.getElementById('ad-campaign-delete')?.addEventListener('click',deleteCampaign);
    document.getElementById('ad-daily-open')?.addEventListener('click',()=>{if(!ui.savingDaily)openDailyEditor();});document.getElementById('ad-daily-close')?.addEventListener('click',()=>closeModal('ad-daily-modal'));document.getElementById('ad-daily-clear')?.addEventListener('click',()=>{if(!ui.savingDaily)clearDailyForm();});document.getElementById('ad-daily-date')?.addEventListener('change',()=>{if(!ui.savingDaily)renderDailyPhaseOptions(selectedCampaign());});document.getElementById('ad-daily-save')?.addEventListener('click',saveDaily);document.getElementById('ad-daily-template')?.addEventListener('click',downloadDailyTemplate);document.getElementById('ad-daily-import')?.addEventListener('click',()=>{if(!ui.savingDaily)document.getElementById('ad-daily-file').click();});document.getElementById('ad-daily-file')?.addEventListener('change',event=>{const file=event.target.files?.[0];if(file&&!ui.savingDaily)importDailyFile(file);event.target.value='';});
    document.getElementById('ad-daily-list')?.addEventListener('click',event=>{if(ui.savingDaily)return;const edit=event.target.closest('[data-ad-daily-edit]'),remove=event.target.closest('[data-ad-daily-delete]');if(edit){const row=deliveryRows().find(item=>item.id===edit.dataset.adDailyEdit);if(row)fillDailyForm(row);}if(remove)deleteDaily(remove.dataset.adDailyDelete);});
    document.getElementById('ad-monitor-groups')?.addEventListener('click',event=>{const button=event.target.closest('[data-ad-lead-group]');if(button)openLeadEntry(button.dataset.adLeadGroup);});document.getElementById('ad-monitor-alerts')?.addEventListener('click',event=>{const button=event.target.closest('[data-ad-alert]');if(!button)return;const alert=collectAlerts().find(item=>item.id===button.dataset.adAlert);if(alert?.id.includes('-budget-')||alert?.id.includes('-cpql-'))openCampaignEditor(alert.campaignId);else openDailyEditor();});
    document.getElementById('ad-monitor-funnel')?.addEventListener('click',event=>{const trigger=event.target.closest('[data-ad-open-targets],[data-ad-target-field]');if(trigger)openTargetEditor(trigger.dataset.adTargetField||'target_valid_leads');});
    document.getElementById('ad-monitor-funnel')?.addEventListener('keydown',event=>{if(event.key!=='Enter'&&event.key!==' ')return;const trigger=event.target.closest('[data-ad-target-field]');if(!trigger)return;event.preventDefault();openTargetEditor(trigger.dataset.adTargetField);});
    document.getElementById('l-act')?.addEventListener('change',()=>syncLeadField());document.getElementById('l-date')?.addEventListener('change',syncLeadCampaignForDate);document.getElementById('l-ad-campaign')?.addEventListener('change',event=>syncLeadField('',event.target.value));document.getElementById('l-ad-phase')?.addEventListener('change',event=>syncLeadField('',document.getElementById('l-ad-campaign')?.value,event.target.value));
    ['ad-campaign-modal','ad-daily-modal'].forEach(id=>document.getElementById(id)?.addEventListener('click',event=>{if(event.target.id===id)closeModal(id);}));
    document.addEventListener('keydown',event=>{if(event.key!=='Escape')return;['ad-campaign-modal','ad-daily-modal'].forEach(id=>{const modal=document.getElementById(id);if(modal?.classList.contains('show'))closeModal(id);});});
    render();syncLeadField();
  }

  window.DashboardAdMonitor={init,render,open,calculateCampaign,calculatePhase,campaignPhases,phaseForDate,collectAlerts,activityMatches,leadBelongsToCampaign,groupStats,dailyObjects,upsertDailyRows,syncLeadField,openLeadEntry,targetCpql,renderCampaignChannelPicker};
})();
