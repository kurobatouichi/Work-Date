(function(){
  'use strict';

  const ui={severity:'all',module:'all',status:'pending',batchType:'',batchBusy:false,stateBusy:false,changeQuery:'',changeView:'all',issues:[],contextMode:false,scrollTop:0};
  const text=value=>String(value??'').trim();
  const norm=value=>text(value).toLowerCase().replace(/[\s·._\-（）()]/g,'');
  const escapeHtml=value=>typeof esc==='function'?esc(value):text(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const localToday=()=>{const now=new Date(),offset=now.getTimezoneOffset()*60000;return new Date(now-offset).toISOString().slice(0,10);};
  const shiftMonth=(month,delta)=>{const [year,value]=month.split('-').map(Number),date=new Date(Date.UTC(year,value-1+delta,1));return date.toISOString().slice(0,7);};

  function hash(value){
    let result=2166136261;
    for(const char of String(value||'')){result^=char.charCodeAt(0);result=Math.imul(result,16777619);}
    return (result>>>0).toString(36);
  }
  function issueId(module,title,view,query){return `H-${hash([module,title,view,query].join('|'))}`;}
  function add(list,severity,module,title,detail,view,query='',identity=query,recordId=''){
    list.push({id:issueId(module,title,view,identity),severity,module,title,detail,view,query,record_id:text(recordId)});
  }

  function duplicateGroups(rows,keyFn){
    const groups=new Map();
    (rows||[]).forEach(row=>{const key=keyFn(row);if(!key)return;const list=groups.get(key)||[];list.push(row);groups.set(key,list);});
    return [...groups.values()].filter(group=>group.length>1);
  }

  function trackingLookups(data){
    return {
      tier1:new Map((data.channels?.tier1||[]).map(item=>[item.id,item])),
      tier2:new Map((data.channels?.tier2||[]).map(item=>[item.id,item])),
      activities:new Map((data.activities||[]).map(item=>[item.code,item])),
      tier4:new Map((data.channels?.tier4||[]).map(item=>[item.id,item]))
    };
  }
  function activityUsesRollingTracking(row,lookups){
    if(!row)return false;
    const parent=row.tier3_parent_code?lookups.activities.get(row.tier3_parent_code):row;
    const tier4=row.tier4_id?lookups.tier4.get(row.tier4_id):null;
    const tier2=lookups.tier2.get(parent?.tier2_id||row.tier2_id);
    const tier1=lookups.tier1.get(tier2?.tier1_id);
    return [tier1,tier2,parent,tier4,row].some(item=>item?.tracking_mode==='rolling');
  }

  function collect(data){
    const issues=[];
    if(!data)return issues;
    const tier1=new Set((data.channels?.tier1||[]).map(x=>x.id));
    const tier2=new Set((data.channels?.tier2||[]).map(x=>x.id));
    const tier3=new Set((data.activities||[]).map(x=>x.code));
    const tier4=new Set((data.channels?.tier4||[]).map(x=>x.id));
    const tracking=trackingLookups(data);
    const eventIds=new Set((data.event_library||[]).map(x=>x.id));
    const expChannels=new Set((data.exposure_channels||[]).map(x=>x.id));
    const customers=new Set((data.customers||[]).flatMap(x=>[x.id,x.name,x.short]).filter(Boolean).map(String));

    (data.activities||[]).forEach(row=>{
      if(row.tier2_id&&!tier2.has(row.tier2_id))add(issues,'critical','渠道','市场渠道上级失效',`${row.name||row.code} 引用了不存在的二级渠道 ${row.tier2_id}`,'channels',row.name||row.code,row.code||row.name,row.code);
      if(!text(row.date)&&!activityUsesRollingTracking(row,tracking))add(issues,'warn','渠道','市场渠道缺少发生日期',row.name||row.code,'entry-act',row.name||row.code,row.code||row.name,row.code);
    });
    (data.channels?.tier2||[]).forEach(row=>{if(row.tier1_id&&!tier1.has(row.tier1_id))add(issues,'critical','渠道','二级渠道上级失效',`${row.name} 引用了不存在的一级渠道`,'channels',row.id||row.name,row.id||row.name,row.id);});
    (data.channels?.tier4||[]).forEach(row=>{if(row.tier3_code&&!tier3.has(row.tier3_code))add(issues,'critical','渠道','四级渠道上级失效',`${row.name} 引用了不存在的三级渠道`,'channels',row.id||row.name,row.id||row.name,row.id);});

    (data.event_library||[]).forEach(row=>{
      const key=row.id||row.name,query=row.name||row.id;
      if(!text(row.name)||!text(row.start_date))add(issues,'critical','活动','活动缺少关键字段',`${row.name||'未命名活动'}：需补活动名称和开始日期`,'eventlib',query,key);
      if(!text(row.city))add(issues,'warn','活动','活动缺少举办城市',row.name||row.id,'eventlib',query,key);
      if(!text(row.source)&&!text(row.website))add(issues,'info','活动','活动资料不可追溯',`${row.name||row.id} 未填写官网或信息来源`,'eventlib',query,key);
      const bad=(row.channel_codes||[]).filter(code=>code.startsWith('T4:')?!tier4.has(code.slice(3)):!tier3.has(code));
      if(bad.length)add(issues,'critical','活动','活动关联渠道失效',`${row.name||row.id}：${bad.join('、')}`,'eventlib',query,key);
      const inline=(row.files||[]).filter(file=>file?.data_url).length;
      if(inline)add(issues,'warn','活动','活动仍使用旧式内嵌附件',`${row.name||row.id} 有 ${inline} 个附件，建议下次编辑时迁移到云端存储`,'eventlib',query,key);
    });

    (data.leads||[]).forEach(row=>{
      const key=row.id||row.company||row.contact,query=row.company||row.contact||row.id;
      if(!text(row.date))add(issues,'critical','线索','线索缺少日期',query,'entry-lead',query,key,row.id);
      if(!text(row.company)&&!text(row.contact))add(issues,'critical','线索','线索缺少识别信息',row.id,'entry-lead',query,key,row.id);
      if(!text(row.location_country)||!text(row.location_city))add(issues,'warn','线索','线索所在地不完整',query,'entry-lead',query,key,row.id);
      if(row.activity_code&&!tier3.has(row.activity_code))add(issues,'critical','线索','线索来源渠道失效',`${row.company||row.id}：${row.activity_code}`,'entry-lead',query,key,row.id);
      const age=row.date?Math.floor((Date.now()-new Date(row.date).getTime())/86400000):0;
      if(age>30&&!['converted','invalid'].includes(String(row.status||'')))add(issues,'warn','线索','线索超过30天未闭环',`${query} · ${age}天`,'entry-lead',query,key,row.id);
    });

    (data.customers||[]).forEach(row=>{
      const key=row.id||row.name,query=row.name||row.id;
      if(!text(row.name))add(issues,'critical','客户','客户名称为空',row.id,'entry-cust',query,key);
      if(!text(row.location_country)||!text(row.location_city))add(issues,'warn','客户','客户所在地不完整',query,'entry-cust',query,key);
      const bad=(row.activity_codes||[]).filter(code=>!tier3.has(code));
      if(bad.length)add(issues,'critical','客户','客户来源渠道失效',`${query}：${bad.join('、')}`,'entry-cust',query,key);
      if(!(row.product||[]).length)add(issues,'info','客户','客户尚未关联产品',query,'entry-cust',query,key);
    });

    (data.revenues||[]).forEach(row=>{if(row.customer&&!customers.has(String(row.customer)))add(issues,'critical','营业额','营业额客户无法匹配',`${row.customer} · ${row.month||''}`,'entry-rev',row.customer,`${row.customer}|${row.month||''}`);});
    (data.exposures||[]).forEach(row=>{if(row.channel_id&&!expChannels.has(row.channel_id))add(issues,'critical','曝光','曝光渠道失效',`${row.channel_id} · ${row.date||''}`,'entry-exp',row.channel_id,row.id||`${row.channel_id}|${row.date||''}`);});

    const exposureRows=data.exposures||[],exposureFields=['posts','reads','interactions','follower_gain'];
    if(exposureRows.length){const filled=exposureRows.reduce((sum,row)=>sum+exposureFields.filter(field=>row[field]!==null&&row[field]!==undefined&&row[field]!=='').length,0),coverage=filled/(exposureRows.length*exposureFields.length);if(coverage<.8)add(issues,'warn','曝光','曝光核心字段覆盖不足',`发布、曝光、互动、增粉四项综合覆盖率 ${(coverage*100).toFixed(1)}%，低于80%时不建议下确定性结论`,'entry-exp','',`exposure-coverage-${Math.round(coverage*1000)}`);}

    const designRows=data===state?.data?(window.DashboardDesignRequests?.rows?.()||data.design_requests||[]):(data.design_requests||[]),activeDesign=designRows.filter(row=>!['completed','cancelled','paused','legacy_unrecorded'].includes(text(row.status))),missingDesignDue=activeDesign.filter(row=>!text(row.due_date)).length,overdueDesign=activeDesign.filter(row=>text(row.due_date)&&text(row.due_date).slice(0,10)<localToday()).length,unlinkedDesign=activeDesign.filter(row=>text(row.project)&&(!text(row.project_code)||!tier3.has(row.project_code))).length;
    if(missingDesignDue)add(issues,'warn','设计','进行中设计需求缺少交付日期',`${missingDesignDue} 条未关闭需求无法进入可靠排期`,'design-requests','',`design-missing-due-${missingDesignDue}`);
    if(overdueDesign)add(issues,'critical','设计','设计需求已逾期未交付',`${overdueDesign} 条需求已超过交付日期且尚未关闭`,'design-requests','',`design-overdue-${overdueDesign}`);
    if(unlinkedDesign)add(issues,'info','设计','设计需求尚未关联市场项目',`${unlinkedDesign} 条在办需求填写了所属项目，但未关联有效市场渠道编码`,'design-requests','',`design-unlinked-${unlinkedDesign}`);

    const campaigns=data.ad_campaigns||[],invalidCampaigns=campaigns.filter(row=>!text(row.activity_code)||!tier3.has(row.activity_code)),incompleteCampaigns=campaigns.filter(row=>!text(row.owner)||!text(row.start_date)||!text(row.end_date)||!(Number(row.budget)>0));
    if(invalidCampaigns.length)add(issues,'critical','投放','投放项目未关联有效市场项目',`${invalidCampaigns.length} 个投放项目缺少或引用了失效的市场渠道编码`,'entry-act','',`ad-invalid-project-${invalidCampaigns.length}`);
    if(incompleteCampaigns.length)add(issues,'warn','投放','投放项目基础资料不完整',`${incompleteCampaigns.length} 个项目缺少负责人、起止时间或预算`,'entry-act','',`ad-incomplete-${incompleteCampaigns.length}`);

    const month=localToday().slice(0,7),previousMonth=shiftMonth(month,-1),targetRows=data.meta?.performance_targets||[],reviewRows=data.meta?.performance_reviews||[];
    if(!targetRows.some(row=>row.month===month&&text(row.tier1_id||row.tier1||'all')==='all'&&text(row.tier2_id||row.tier2||'all')==='all'&&text(row.tier3_code||row.tier3||'all')==='all'))add(issues,'info','目标','本月部门经营目标未设置',`${month} 尚未设置全部渠道范围的部门目标`,'dash','',`target-${month}`);
    const previousReview=reviewRows.find(row=>row.month===previousMonth&&text(row.tier1_id||row.tier1||'all')==='all'&&text(row.tier2_id||row.tier2||'all')==='all'&&text(row.tier3_code||row.tier3||'all')==='all');
    if(!previousReview)add(issues,'info','复盘','上月部门经营复盘未建立',`${previousMonth} 尚未建立全部渠道范围的月度复盘`,'dash','',`review-${previousMonth}`);else if(previousReview.status!=='final')add(issues,'info','复盘','上月部门经营复盘尚未定稿',`${previousMonth} 月度复盘当前仍为草稿`,'dash','',`review-draft-${previousMonth}`);

    const freshness=window.DashboardFreshness?.summary?.(data);
    if(freshness?.status==='missing')add(issues,'critical','系统','未识别到业务数据日期','无法判断看板数据是否仍然有效','dash','',`freshness-missing`);
    else if(freshness?.status==='stale')add(issues,'warn','系统','业务数据已超过31天未更新',`最新业务日期 ${freshness.latest}，距今 ${freshness.days} 天`,'dash','',`freshness-${freshness.latest}`);

    duplicateGroups(data.event_library,row=>`${norm(row.name)}|${text(row.start_date)}`).forEach(group=>add(issues,'warn','活动','疑似重复活动',group.map(x=>x.name||x.id).join(' / '),'eventlib',group[0]?.name||group[0]?.id,group.map(x=>x.id||x.name).sort().join('|')));
    duplicateGroups(data.customers,row=>norm(row.name)).forEach(group=>add(issues,'warn','客户','疑似重复客户',group.map(x=>x.name||x.id).join(' / '),'entry-cust',group[0]?.name||group[0]?.id,group.map(x=>x.id||x.name).sort().join('|')));
    duplicateGroups(data.leads,row=>`${norm(row.company)}|${norm(row.contact)}|${text(row.phone)}`).forEach(group=>add(issues,'info','线索','疑似重复线索',group.map(x=>x.company||x.contact||x.id).join(' / '),'entry-lead',group[0]?.company||group[0]?.contact||group[0]?.id,group.map(x=>x.id||x.company||x.contact).sort().join('|')));
    if(eventIds.size!==(data.event_library||[]).length)add(issues,'critical','活动','活动ID重复','存在重复活动ID，可能导致编辑覆盖错误','eventlib','duplicate-event-id');
    return issues;
  }

  function actions(data){data.meta=data.meta||{};data.meta.health_actions=data.meta.health_actions||{};return data.meta.health_actions;}
  function statusFor(item,data){
    const action=data?.meta?.health_actions?.[item.id];
    if(!action)return 'pending';
    if(action.status==='deferred'&&action.until&&new Date(action.until).getTime()<=Date.now())return 'pending';
    return ['deferred','accepted'].includes(action.status)?action.status:'pending';
  }
  function score(issues){
    const counts={critical:0,warn:0,info:0};
    (issues||[]).filter(item=>item.status!=='accepted').forEach(item=>{if(counts[item.severity]!==undefined)counts[item.severity]++;});
    const penalty=Math.min(60,counts.critical*7)+Math.min(25,counts.warn)+Math.min(10,counts.info*.5);
    return Math.max(0,Math.round(100-penalty));
  }
  function labelSeverity(value){return value==='critical'?'严重':value==='warn'?'待处理':'建议';}
  function labelStatus(value){return value==='deferred'?'已暂缓':value==='accepted'?'已确认例外':'待处理';}
  function filtered(){return ui.issues.filter(item=>(ui.severity==='all'||item.severity===ui.severity)&&(ui.module==='all'||item.module===ui.module)&&(ui.status==='all'||item.status===ui.status));}
  function typeId(item){return `T-${hash(`${item.module}|${item.title}`)}`;}
  function batchGroups(rows=filtered()){
    const groups=new Map();
    rows.forEach(item=>{const id=typeId(item),group=groups.get(id)||{id,module:item.module,title:item.title,items:[]};group.items.push(item);groups.set(id,group);});
    return [...groups.values()].filter(group=>group.items.length>1).sort((a,b)=>b.items.length-a.items.length||a.title.localeCompare(b.title,'zh-CN'));
  }
  function actor(){return (typeof cloudSession!=='undefined'&&cloudSession?.user?.email)||'本地用户';}

  function renderBatch(){
    const select=document.getElementById('data-health-batch-type'),count=document.getElementById('data-health-batch-count');if(!select||!count)return;
    const groups=batchGroups();
    if(!groups.some(group=>group.id===ui.batchType))ui.batchType=groups[0]?.id||'';
    select.innerHTML=groups.length?groups.map(group=>`<option value="${group.id}"${group.id===ui.batchType?' selected':''}>${escapeHtml(group.module)}｜${escapeHtml(group.title)} (${group.items.length})</option>`).join(''):'<option value="">当前筛选无可批量类型</option>';
    const selected=groups.find(group=>group.id===ui.batchType),size=selected?.items.length||0;
    count.textContent=size?`将处理 ${size} 条`:'0 条';
    const targetStatus={defer:'deferred',accept:'accepted',restore:'pending'};
    ['defer','accept','restore'].forEach(mode=>{const button=document.getElementById(`data-health-batch-${mode}`);if(button)button.disabled=ui.batchBusy||!size||selected.items.every(item=>item.status===targetStatus[mode]);});
  }

  function renderChanges(data){
    const log=document.getElementById('data-change-log');if(!log)return;
    const query=norm(ui.changeQuery), rows=(data?.meta?.change_log||[]).filter(item=>(ui.changeView==='all'||item.view===ui.changeView)&&(!query||norm(`${item.label} ${item.actor} ${item.view}`).includes(query))).slice(0,60);
    const count=document.getElementById('data-change-count');if(count)count.textContent=`${rows.length}条`;
    log.innerHTML=rows.length?rows.map(item=>`<div><div><b>${escapeHtml(item.label)}</b>${item.view?`<small>${escapeHtml(item.view)}</small>`:''}</div><span>${typeof fmtDateTime==='function'?fmtDateTime(item.at):escapeHtml(item.at)} · ${escapeHtml(item.actor)}</span></div>`).join(''):'<div class="data-health-empty">当前筛选下暂无变更记录。</div>';
  }

  function render(){
    const data=typeof state!=='undefined'?state.data:null;if(!data)return;
    const modalBody=document.querySelector('#data-health-modal .modal-body');
    if(modalBody&&ui.contextMode)ui.scrollTop=modalBody.scrollTop;
    ui.issues=collect(data).map(item=>({...item,status:statusFor(item,data),action:data.meta?.health_actions?.[item.id]||null}));
    const counts={critical:0,pending:0,deferred:0,accepted:0};
    ui.issues.forEach(item=>{counts[item.status]++;if(item.status==='pending'&&item.severity==='critical')counts.critical++;});
    const badge=document.getElementById('data-health-badge');
    if(badge){badge.textContent=counts.pending?`${counts.pending}项待处理`:'数据健康';badge.className=`data-health-badge ${counts.critical?'bad':counts.pending?'warn':'good'}`;}
    const cards=document.getElementById('data-health-kpis');
    if(cards)cards.innerHTML=`<div><span>健康评分</span><b>${score(ui.issues)}</b></div><div class="bad"><span>严重问题</span><b>${counts.critical}</b></div><div class="warn"><span>待处理</span><b>${counts.pending}</b></div><div><span>暂缓 / 例外</span><b>${counts.deferred+counts.accepted}</b></div>`;
    const list=document.getElementById('data-health-list');
    if(list){
      const rows=filtered();
      list.innerHTML=rows.length?rows.map(item=>{
        const action=item.action, meta=item.status==='deferred'&&action?.until?`暂缓至 ${String(action.until).slice(0,10)}`:item.status==='accepted'?`由 ${escapeHtml(action?.actor||'用户')} 确认`:'';
        const disabled=ui.stateBusy?' disabled aria-busy="true"':'';
        const buttons=item.status==='pending'?`<button class="toolbtn small" type="button" data-health-open="${item.id}"${disabled}>处理</button><button class="toolbtn small" type="button" data-health-action="defer" data-health-id="${item.id}"${disabled}>暂缓7天</button><button class="toolbtn small" type="button" data-health-action="accept" data-health-id="${item.id}"${disabled}>确认例外</button>`:`<button class="toolbtn small" type="button" data-health-action="restore" data-health-id="${item.id}"${disabled}>恢复待处理</button>`;
        return `<div class="data-health-row ${item.severity} status-${item.status}" data-health-type="${typeId(item)}"><span class="data-health-level">${labelSeverity(item.severity)}</span><div><b>${escapeHtml(item.title)}</b><p>${escapeHtml(item.detail)}</p>${meta?`<small class="data-health-action-meta">${meta}</small>`:''}</div><span class="data-health-module">${escapeHtml(item.module)} · ${labelStatus(item.status)}</span><div class="data-health-row-actions">${buttons}</div></div>`;
      }).join(''):'<div class="data-health-empty">当前筛选下没有问题。</div>';
    }
    renderBatch();
    renderChanges(data);
    if(modalBody&&ui.contextMode)requestAnimationFrame(()=>{modalBody.scrollTop=ui.scrollTop;});
  }

  function setContextMode(active){
    const modal=document.getElementById('data-health-modal');if(!modal)return;
    ui.contextMode=Boolean(active);
    modal.classList.toggle('context-mode',ui.contextMode);
    modal.querySelector('[role="dialog"]')?.setAttribute('aria-modal',String(!ui.contextMode));
  }

  function openIssue(id,options={}){
    const item=ui.issues.find(x=>x.id===id);if(!item)return;
    const modal=document.getElementById('data-health-modal');
    if(options.preservePanel!==false){
      const modalBody=modal?.querySelector('.modal-body');
      if(modalBody)ui.scrollTop=modalBody.scrollTop;
      setContextMode(true);
      modal?.classList.add('show');
    }else{
      setContextMode(false);
      modal?.classList.remove('show');
    }
    const q=text(item.query);
    if(item.view==='entry-lead'&&item.record_id&&typeof editLead==='function'&&(state.data.leads||[]).some(row=>row.id===item.record_id)){editLead(item.record_id);return;}
    if(item.view==='entry-act'&&item.record_id&&typeof editActivity==='function'&&(state.data.activities||[]).some(row=>row.code===item.record_id)){editActivity(item.record_id);return;}
    if(item.module==='投放'&&window.DashboardAdMonitor?.open){window.DashboardAdMonitor.open();return;}
    if(item.module==='目标'&&window.DashboardTargets?.open){window.DashboardTargets.open();return;}
    if(item.module==='复盘'&&window.DashboardReviews?.open){window.DashboardReviews.open();return;}
    if(typeof showView==='function')showView(item.view);
    if(item.view==='design-requests'){window.DashboardDesignRequests?.render?.();return;}
    if(item.view==='eventlib'){state.eventUi.q=q;state.eventUi.section='list';if(document.getElementById('ef-q'))document.getElementById('ef-q').value=q;renderEventLibrary();}
    if(item.view==='entry-lead'){
      const defaults=typeof defaultListUi==='function'?defaultListUi().lead:null;
      if(defaults){defaults.q=q;defaults.rangeMode='all';state.listUi.lead=defaults;}else state.listUi.lead.q=q;
      window.setEntryWorkspaceMode?.('entry-lead','list');if(document.getElementById('lf-q'))document.getElementById('lf-q').value=q;renderLists();
    }
    if(item.view==='entry-cust'){state.listUi.customer.q=q;if(document.getElementById('cf-q'))document.getElementById('cf-q').value=q;renderLists();}
    if(item.view==='entry-rev'){state.listUi.revenue.q=q;if(document.getElementById('rf-q'))document.getElementById('rf-q').value=q;renderLists();}
    if(item.view==='entry-act'){state.listUi.activity.q=q;if(document.getElementById('af-q'))document.getElementById('af-q').value=q;renderLists();}
    if(item.view==='channels'&&typeof renderChannelEditor==='function')renderChannelEditor();
  }

  async function setDisposition(id,mode){
    if(ui.stateBusy||ui.batchBusy)return false;
    const item=ui.issues.find(x=>x.id===id);if(!item)return;
    const map=actions(state.data), previous=map[id]?JSON.parse(JSON.stringify(map[id])):null;
    if(mode==='restore')delete map[id];
    else map[id]={status:mode==='defer'?'deferred':'accepted',at:new Date().toISOString(),until:mode==='defer'?new Date(Date.now()+7*86400000).toISOString():'',actor:actor(),title:item.title,module:item.module};
    const label=mode==='defer'?`暂缓数据问题：${item.title}`:mode==='accept'?`确认数据例外：${item.title}`:`恢复数据问题：${item.title}`;
    ui.stateBusy=true;render();
    try{
      if(typeof persist==='function')await Promise.resolve(persist(label));
      render();if(typeof toast==='function')toast(mode==='defer'?'已暂缓7天':mode==='accept'?'已标记为确认例外':'已恢复待处理');return true;
    }catch(error){if(previous)map[id]=previous;else delete map[id];render();if(typeof toast==='function')toast(`状态保存失败：${error.message||error}`);return false;
    }finally{ui.stateBusy=false;render();}
  }

  function setBatchDisposition(mode){
    if(ui.batchBusy)return;
    const group=batchGroups().find(item=>item.id===ui.batchType);if(!group?.items.length)return;
    const previous=JSON.parse(JSON.stringify(actions(state.data))),map=actions(state.data),now=new Date().toISOString(),until=mode==='defer'?new Date(Date.now()+7*86400000).toISOString():'';
    group.items.forEach(item=>{
      if(mode==='restore')delete map[item.id];
      else map[item.id]={status:mode==='defer'?'deferred':'accepted',at:now,until,actor:actor(),title:item.title,module:item.module};
    });
    const actionLabel=mode==='defer'?'暂缓':mode==='accept'?'确认例外':'恢复待处理',label=`批量${actionLabel}数据问题：${group.title}（${group.items.length}条）`;
    ui.batchBusy=true;renderBatch();
    const rollback=error=>{state.data.meta.health_actions=previous;ui.batchBusy=false;render();if(typeof toast==='function')toast(`批量状态保存失败，已恢复修改前状态：${error.message||error}`);};
    try{
      const result=typeof persist==='function'?persist(label):null;
      Promise.resolve(result).then(()=>{ui.batchBusy=false;render();if(typeof toast==='function')toast(`已批量${actionLabel} ${group.items.length} 条`);}).catch(rollback);
    }catch(error){rollback(error);}
  }

  function exportIssues(){
    const payload={generated_at:new Date().toISOString(),score:score(ui.issues),summary:{pending:ui.issues.filter(x=>x.status==='pending').length,deferred:ui.issues.filter(x=>x.status==='deferred').length,accepted:ui.issues.filter(x=>x.status==='accepted').length},issues:ui.issues};
    if(typeof download==='function')download(`marketing-data-health-${new Date().toISOString().slice(0,10)}.json`,JSON.stringify(payload,null,2));
  }
  function exportChanges(){
    const payload={generated_at:new Date().toISOString(),changes:state.data?.meta?.change_log||[]};
    if(typeof download==='function')download(`marketing-change-log-${new Date().toISOString().slice(0,10)}.json`,JSON.stringify(payload,null,2));
  }

  function init(){
    const open=document.getElementById('data-health-open'),modal=document.getElementById('data-health-modal');if(!open||!modal)return;
    open.addEventListener('click',()=>{setContextMode(false);render();modal.classList.add('show');});
    document.getElementById('data-health-close')?.addEventListener('click',()=>{setContextMode(false);modal.classList.remove('show');});
    document.getElementById('data-health-refresh')?.addEventListener('click',render);
    document.getElementById('data-health-export')?.addEventListener('click',exportIssues);
    document.getElementById('data-change-export')?.addEventListener('click',exportChanges);
    document.getElementById('data-health-severity')?.addEventListener('change',event=>{ui.severity=event.target.value;render();});
    document.getElementById('data-health-module')?.addEventListener('change',event=>{ui.module=event.target.value;render();});
    document.getElementById('data-health-status')?.addEventListener('change',event=>{ui.status=event.target.value;render();});
    document.getElementById('data-health-batch-type')?.addEventListener('change',event=>{ui.batchType=event.target.value;renderBatch();});
    ['defer','accept','restore'].forEach(mode=>document.getElementById(`data-health-batch-${mode}`)?.addEventListener('click',()=>setBatchDisposition(mode)));
    document.getElementById('data-change-query')?.addEventListener('input',event=>{ui.changeQuery=event.target.value;renderChanges(state.data);});
    document.getElementById('data-change-view')?.addEventListener('change',event=>{ui.changeView=event.target.value;renderChanges(state.data);});
    document.getElementById('data-health-list')?.addEventListener('click',event=>{
      const openButton=event.target.closest('[data-health-open]');if(openButton){openIssue(openButton.dataset.healthOpen);return;}
      const action=event.target.closest('[data-health-action]');if(action)setDisposition(action.dataset.healthId,action.dataset.healthAction);
    });
    modal.addEventListener('click',event=>{if(event.target===modal&&!ui.contextMode){setContextMode(false);modal.classList.remove('show');}});
    document.addEventListener('keydown',event=>{
      if(event.key!=='Escape'||!modal.classList.contains('show'))return;
      const hasChildLayer=[...document.querySelectorAll('.modal-mask.show,.modal-overlay,.dr-modal-backdrop,.ai-import-mask.show')].some(layer=>layer!==modal&&getComputedStyle(layer).display!=='none');
      if(hasChildLayer)return;
      setContextMode(false);modal.classList.remove('show');
    },true);
    render();
  }

  window.DashboardHealth={init,render,collect,score,statusFor,setDisposition,setBatchDisposition,openIssue};
})();
