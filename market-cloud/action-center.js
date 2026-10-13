(function(){
  'use strict';

  const ui={status:'pending',type:'all',owner:'all',actions:[],contextMode:false,scrollTop:0,stateBusy:false};
  const DAY=86400000;
  const PRIORITY_RANK={critical:0,high:1,medium:2};
  const TYPE_LABEL={
    'promotion-followup':'宣发复盘跟踪',
    'event-task':'活动任务',
    registration:'报名截止',
    'next-action':'活动下一步',
    'stale-lead':'线索跟进',
    'ad-performance':'广告投放',
    'design-request':'设计需求',
    'exposure-action':'品牌曝光行动',
    'data-health':'数据风险',
    'target-risk':'目标预警',
    'monthly-review':'月度复盘',
    'review-action':'复盘行动',
    'management-decision':'管理决策'
  };
  const TYPE_ICON={
    'promotion-followup':'megaphone',
    'event-task':'list-checks',
    registration:'calendar-clock',
    'next-action':'move-right',
    'stale-lead':'contact-round',
    'ad-performance':'chart-no-axes-combined',
    'design-request':'palette',
    'exposure-action':'radio-tower',
    'data-health':'shield-alert',
    'target-risk':'gauge',
    'monthly-review':'clipboard-check',
    'review-action':'list-todo',
    'management-decision':'badge-check'
  };
  const text=value=>String(value??'').trim();
  const escapeHtml=value=>typeof esc==='function'?esc(value):text(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

  function today(){
    if(typeof eventToday==='function')return eventToday();
    const now=new Date(), offset=now.getTimezoneOffset()*60000;
    return new Date(now-offset).toISOString().slice(0,10);
  }
  function dateValue(value){return /^\d{4}-\d{2}-\d{2}$/.test(text(value))?Date.parse(`${value}T00:00:00Z`):NaN;}
  function dayDelta(value){const due=dateValue(value),base=dateValue(today());return Number.isFinite(due)?Math.round((due-base)/DAY):null;}
  function ageDays(value){const delta=dayDelta(value);return delta==null?null:Math.max(0,-delta);}
  function actor(){return (typeof cloudSession!=='undefined'&&cloudSession?.user?.email)||'本地用户';}
  function snoozeMap(data){data.meta=data.meta||{};data.meta.action_snoozes=data.meta.action_snoozes||{};return data.meta.action_snoozes;}
  function statusFor(id,data){
    const row=data?.meta?.action_snoozes?.[id];
    if(row?.status==='closed')return 'closed';
    if(!row?.until)return 'pending';
    return new Date(row.until).getTime()>Date.now()?'snoozed':'pending';
  }
  function priorityForDue(dueDate,{overdueCriticalAfter=7,soonDays=7}={}){
    const delta=dayDelta(dueDate);
    if(delta==null)return 'medium';
    if(delta<=-overdueCriticalAfter)return 'critical';
    if(delta<0||delta<=soonDays)return 'high';
    return 'medium';
  }
  function action(base,data){return {...base,status:statusFor(base.id,data)};}

  function collectEventActions(data,list){
    (data.event_library||[]).forEach(ev=>{
      const closed=['已完成','不参与','已取消'].includes(ev.status);
      (ev.tasks||[]).filter(task=>task.status!=='done').forEach(task=>{
        const delta=dayDelta(task.due_date);
        if(delta!=null&&delta>30)return;
        list.push(action({
          id:`ACT-task-${ev.id}-${task.id}`,
          type:'event-task',priority:priorityForDue(task.due_date),
          title:task.title||'未命名活动任务',
          detail:[ev.name,task.note].filter(Boolean).join(' · '),
          owner:task.owner||ev.owner||'',dueDate:task.due_date||'',view:'eventlib',
          eventId:ev.id,sourceId:task.id,query:ev.name||ev.id
        },data));
      });
      if(closed)return;
      if(ev.registration_deadline){
        const delta=dayDelta(ev.registration_deadline);
        if(delta==null||delta<=30)list.push(action({
          id:`ACT-registration-${ev.id}`,type:'registration',
          priority:delta!=null&&delta<0?'critical':delta!=null&&delta<=14?'high':'medium',
          title:'完成活动报名/参展确认',detail:ev.name||'未命名活动',owner:ev.owner||'',
          dueDate:ev.registration_deadline,view:'eventlib',eventId:ev.id,sourceId:ev.id,query:ev.name||ev.id
        },data));
      }
      if(ev.next_action){
        const manualTitles=new Set((ev.tasks||[]).map(task=>text(task.title)));
        if(!manualTitles.has(text(ev.next_action))){
          const due=ev.registration_deadline||ev.start_date||'', delta=dayDelta(due);
          if(delta==null||delta<=30)list.push(action({
            id:`ACT-next-${ev.id}`,type:'next-action',priority:priorityForDue(due),
            title:ev.next_action,detail:ev.name||'未命名活动',owner:ev.owner||'',dueDate:due,
            view:'eventlib',eventId:ev.id,sourceId:ev.id,query:ev.name||ev.id
          },data));
        }
      }
    });
  }

  function collectLeadActions(data,list){
    const closed=new Set(['converted','invalid','paused']);
    (data.leads||[]).forEach(lead=>{
      if(closed.has(text(lead.status)))return;
      const age=ageDays(lead.date);if(age==null||age<14)return;
      const name=lead.company||lead.contact||lead.id||'未命名线索';
      list.push(action({
        id:`ACT-lead-${lead.id}`,type:'stale-lead',priority:age>=60?'critical':age>30?'high':'medium',
        title:`跟进线索：${name}`,detail:`已 ${age} 天未闭环 · 按线索日期估算`,owner:lead.owner||'',
        dueDate:lead.date||'',view:'entry-lead',sourceId:lead.id,query:name,ageDays:age
      },data));
    });
  }

  function collectHealthActions(data,list){
    if(!window.DashboardHealth?.collect)return;
    window.DashboardHealth.collect(data).filter(issue=>issue.severity==='critical'&&window.DashboardHealth.statusFor(issue,data)==='pending').forEach(issue=>{
      list.push(action({
        id:`ACT-health-${issue.id}`,type:'data-health',priority:'critical',title:issue.title,
        detail:issue.detail,owner:'',dueDate:'',view:issue.view,sourceId:issue.id,query:issue.query||''
      },data));
    });
  }

  function collectTargetActions(data,list){
    if(!window.DashboardTargets?.collectAlerts)return;
    window.DashboardTargets.collectAlerts(data).forEach(item=>list.push(action(item,data)));
  }

  function collectAdActions(data,list){
    if(!window.DashboardAdMonitor?.collectAlerts)return;
    window.DashboardAdMonitor.collectAlerts(data).forEach(item=>list.push(action(item,data)));
  }

  function collectExposureActions(data,list){
    if(!window.DashboardExposureOperations?.collectAlerts)return;
    window.DashboardExposureOperations.collectAlerts(data).forEach(item=>list.push(action(item,data)));
  }

  function collectDesignActions(data,list){
    const moduleRows=window.DashboardDesignRequests?.rows?.(),localRows=Array.isArray(moduleRows)&&moduleRows.length?moduleRows:(Array.isArray(data.design_requests)&&data.design_requests.length?data.design_requests:(window.DashboardDesignRequests?.seedRows?.()||[]));
    const closed=new Set(['completed','cancelled','paused','legacy_unrecorded']);
    const wipLimit=Math.max(1,Number(data?.meta?.design_wip_limit)||12),delivery=window.DashboardMetrics?.designDelivery?.(localRows,{asOf:today(),wipLimit});
    if(delivery?.wip_over_limit){
      const wipStatuses=new Set(['in_progress','project_contact','analysis','positioning','ideation','demo','refinement','production','waiting_confirm','revision']);
      const oldest=localRows.filter(row=>wipStatuses.has(text(row.status))).sort((a,b)=>text(a.planned_start||a.created_at).localeCompare(text(b.planned_start||b.created_at)))[0];
      if(oldest)list.push(action({id:'ACT-design-wip-overload',type:'design-request',priority:delivery.wip_over_limit>=3?'critical':'high',title:'收敛设计在制需求',detail:`当前在制 ${delivery.wip} 项，超过上限 ${delivery.wip_limit} 项；优先关闭或暂停低优先级需求`,owner:text(oldest.designer),dueDate:'',view:'design-requests',sourceId:oldest.id||oldest.request_no,query:text(oldest.title),reason:'wip-overload'},data));
    }
    localRows.forEach(row=>{
      const status=text(row.status);if(closed.has(status))return;
      const priority=text(row.priority)||'P2',dueDate=text(row.due_date).slice(0,10),delta=dayDelta(dueDate),historical=text(row.source)==='history_pool';
      // 历史基线只提醒近30天内到期的遗留项，避免旧表一次性淹没经营行动中心。
      if(historical&&(delta==null||delta < -30))return;
      const name=text(row.title)||text(row.request_no)||'未命名设计需求',department=text(row.department),owner=text(row.designer);
      let title='',detail='',actionPriority='medium';
      if(['pending_review','need_more_info'].includes(status)){
        title=status==='need_more_info'?`补充设计需求：${name}`:`审核设计需求：${name}`;
        detail=[department,status==='need_more_info'?'需求信息待补充':'需求尚未完成后台审核'].filter(Boolean).join(' · ');
        actionPriority=priority==='P0'?'critical':priority==='P1'?'high':'medium';
      }else if(delta!=null&&delta<0){
        title=`处理逾期设计：${name}`;detail=[department,`已逾期 ${Math.abs(delta)} 天`,priority].filter(Boolean).join(' · ');
        actionPriority=delta<=-7||priority==='P0'?'critical':'high';
      }else if(delta!=null&&delta<=7){
        title=`跟进即将交付：${name}`;detail=[department,delta===0?'今天截止':`${delta} 天后截止`,priority].filter(Boolean).join(' · ');
        actionPriority=priority==='P0'||delta<=2?'high':'medium';
      }else if(status==='waiting_confirm'){
        title=`确认设计交付：${name}`;detail=[department,'等待需求方确认'].filter(Boolean).join(' · ');actionPriority='medium';
      }else if(!historical&&!owner&&['P0','P1'].includes(priority)){
        title=`分配设计需求：${name}`;detail=[department,`${priority} 尚未分配设计师`].filter(Boolean).join(' · ');actionPriority='high';
      }else if(!historical&&!dueDate&&['P0','P1'].includes(priority)){
        title=`补充设计排期：${name}`;detail=[department,`${priority} 尚未设置交付日期`].filter(Boolean).join(' · ');actionPriority='high';
      }else return;
      list.push(action({id:`ACT-design-${row.id||row.request_no}`,type:'design-request',priority:actionPriority,title,detail,owner,dueDate,view:'design-requests',sourceId:row.id||row.request_no,query:name},data));
    });
  }

  function collectReviewActions(data,list){
    if(!window.DashboardReviews?.collectAlerts)return;
    window.DashboardReviews.collectAlerts(data).forEach(item=>list.push(action(item,data)));
  }

  function collectDecisionActions(data,list){
    if(!window.DashboardExecutiveReport?.collectAlerts)return;
    window.DashboardExecutiveReport.collectAlerts(data).forEach(item=>list.push(action(item,data)));
  }

  function collect(data){
    if(!data)return [];
    const list=[];
    collectEventActions(data,list);
    window.DashboardPromotion?.collectAlerts(data).forEach(item=>list.push(action(item,data)));
    collectLeadActions(data,list);
    collectHealthActions(data,list);
    collectAdActions(data,list);
    collectDesignActions(data,list);
    collectExposureActions(data,list);
    collectTargetActions(data,list);
    collectReviewActions(data,list);
    collectDecisionActions(data,list);
    return list.sort((a,b)=>{
      const priority=(PRIORITY_RANK[a.priority]??9)-(PRIORITY_RANK[b.priority]??9);if(priority)return priority;
      const status=(a.status==='snoozed')-(b.status==='snoozed');if(status)return status;
      const ad=a.type==='stale-lead'?-Number(a.ageDays||0):dateValue(a.dueDate)||Number.MAX_SAFE_INTEGER;
      const bd=b.type==='stale-lead'?-Number(b.ageDays||0):dateValue(b.dueDate)||Number.MAX_SAFE_INTEGER;
      return ad-bd||String(a.title).localeCompare(String(b.title),'zh');
    });
  }

  function priorityLabel(value){return value==='critical'?'紧急':value==='high'?'优先':'常规';}
  function dueLabel(item){
    if(item.type==='stale-lead')return `已 ${item.ageDays} 天`;
    if(item.type==='data-health')return '立即处理';
    if(item.type==='ad-performance')return '立即检查';
    if(item.type==='design-request'&&item.reason==='wip-overload')return '已超上限';
    if(item.type==='design-request'&&!item.dueDate)return '待补排期';
    const delta=dayDelta(item.dueDate);
    if(delta==null)return '待补日期';
    if(delta<0)return `逾期 ${Math.abs(delta)} 天`;
    if(delta===0)return '今天截止';
    if(delta===1)return '明天截止';
    return `${delta} 天后`;
  }
  function filtered(){return ui.actions.filter(item=>(ui.status==='all'||item.status===ui.status)&&(ui.type==='all'||item.type===ui.type)&&(ui.owner==='all'||(ui.owner==='__unassigned'?!item.owner:item.owner===ui.owner)));}
  function refreshIcons(){requestAnimationFrame(()=>{try{window.lucide?.createIcons({attrs:{'aria-hidden':'true'}});}catch(_){}});}
  function actionRow(item,preview=false){
    const meta=[TYPE_LABEL[item.type],item.owner||'未分配'].join(' · ');
    const disabled=ui.stateBusy?' disabled aria-busy="true"':'';
    const rowActions=item.status==='closed'
      ? `<button class="toolbtn small" type="button" data-action-state="restore" data-action-id="${escapeHtml(item.id)}"${disabled}>恢复待处理</button>`
      : `<button class="toolbtn small" type="button" data-action-open="${escapeHtml(item.id)}"${disabled}>处理</button><button class="toolbtn small" type="button" data-action-state="close" data-action-id="${escapeHtml(item.id)}"${disabled}>闭环</button>${item.status==='snoozed'?`<button class="toolbtn small" type="button" data-action-state="restore" data-action-id="${escapeHtml(item.id)}"${disabled}>恢复</button>`:`<button class="toolbtn small" type="button" data-action-state="snooze" data-action-id="${escapeHtml(item.id)}"${disabled}>暂缓7天</button>`}`;
    const controls=preview?`<button class="action-center-go" type="button" data-action-open="${escapeHtml(item.id)}" aria-label="处理 ${escapeHtml(item.title)}"><i data-lucide="arrow-up-right"></i></button>`:`<div class="action-center-row-actions">${rowActions}</div>`;
    const statusBadge=item.status==='snoozed'?'<span class="action-priority snoozed">已暂缓</span>':item.status==='closed'?'<span class="action-priority closed">已闭环</span>':'';
    return `<div class="action-center-row priority-${item.priority} status-${item.status}"><span class="action-center-kind" aria-hidden="true"><i data-lucide="${TYPE_ICON[item.type]||'circle'}"></i></span><div class="action-center-main"><div class="action-center-titleline"><b>${escapeHtml(item.title)}</b><span class="action-priority ${item.priority}">${priorityLabel(item.priority)}</span>${statusBadge}</div><p>${escapeHtml(item.detail||'')}</p><small>${escapeHtml(meta)}</small></div><div class="action-center-due"><b>${escapeHtml(dueLabel(item))}</b><span>${escapeHtml(item.dueDate||'')}</span></div>${controls}</div>`;
  }

  function renderOwnerOptions(actions){
    const select=document.getElementById('action-center-owner');if(!select)return;
    const owners=[...new Set(actions.map(item=>text(item.owner)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh'));
    if(!['all','__unassigned',...owners].includes(ui.owner))ui.owner='all';
    select.innerHTML='<option value="all">全部负责人</option><option value="__unassigned">未分配</option>'+owners.map(owner=>`<option value="${escapeHtml(owner)}">${escapeHtml(owner)}</option>`).join('');
    select.value=ui.owner;
  }

  function render(){
    if(typeof state==='undefined'||!state.data)return;
    const modalBody=document.querySelector('#action-center-modal .modal-body');
    if(modalBody&&ui.contextMode)ui.scrollTop=modalBody.scrollTop;
    ui.actions=collect(state.data);
    const pending=ui.actions.filter(item=>item.status==='pending'), urgent=pending.filter(item=>['critical','high'].includes(item.priority)), leads=pending.filter(item=>item.type==='stale-lead'), health=pending.filter(item=>item.type==='data-health'), snoozed=ui.actions.filter(item=>item.status==='snoozed');
    const summary=document.getElementById('action-center-summary');if(summary)summary.innerHTML=`<span><b>${pending.length}</b><em>待处理</em></span><span class="urgent"><b>${urgent.length}</b><em>优先</em></span><span><b>${leads.length}</b><em>线索</em></span>`;
    const preview=document.getElementById('action-center-preview');if(preview)preview.innerHTML=pending.length?pending.slice(0,5).map(item=>actionRow(item,true)).join(''):'<div class="action-center-empty"><i data-lucide="check-circle-2"></i><b>当前没有待处理事项</b><span>新增活动任务、临近截止或数据风险会自动出现在这里。</span></div>';
    const kpis=document.getElementById('action-center-kpis');if(kpis)kpis.innerHTML=`<div class="urgent"><span>紧急与优先</span><b>${urgent.length}</b></div><div><span>待跟进线索</span><b>${leads.length}</b></div><div><span>严重数据风险</span><b>${health.length}</b></div><div><span>已暂缓</span><b>${snoozed.length}</b></div>`;
    renderOwnerOptions(ui.actions);
    const rows=filtered(),list=document.getElementById('action-center-list');
    if(list)list.innerHTML=rows.length?rows.slice(0,120).map(item=>actionRow(item)).join(''):'<div class="action-center-empty"><i data-lucide="search-x"></i><b>当前筛选下没有事项</b><span>可调整状态、类型或负责人筛选。</span></div>';
    const count=document.getElementById('action-center-count');if(count)count.textContent=rows.length>120?`显示前120 / ${rows.length}项`:`${rows.length}项`;
    refreshIcons();
    if(modalBody&&ui.contextMode)requestAnimationFrame(()=>{modalBody.scrollTop=ui.scrollTop;});
  }

  function setContextMode(active){
    const modal=document.getElementById('action-center-modal');if(!modal)return;
    ui.contextMode=Boolean(active);
    modal.classList.toggle('context-mode',ui.contextMode);
    modal.querySelector('[role="dialog"]')?.setAttribute('aria-modal',String(!ui.contextMode));
  }

  function openAction(id){
    const item=ui.actions.find(row=>row.id===id)||collect(state.data).find(row=>row.id===id);if(!item)return;
    const modal=document.getElementById('action-center-modal');if(!modal)return;
    const modalBody=modal.querySelector('.modal-body');if(modalBody)ui.scrollTop=modalBody.scrollTop;
    setContextMode(true);
    modal.classList.add('show');
    if(['event-task','registration','next-action'].includes(item.type)){
      if(typeof showView==='function')showView('eventlib');
      Object.assign(state.eventUi,{section:'tasks',taskQ:'',taskStatus:'open',taskOwner:'all',taskEvent:item.eventId||'all'});
      if(typeof renderEventLibrary==='function')renderEventLibrary();
      if(typeof setEventLibrarySection==='function')setEventLibrarySection('tasks');
      requestAnimationFrame(()=>document.querySelector('[data-event-section-panel="tasks"]')?.scrollIntoView({behavior:'smooth',block:'start'}));
      return;
    }
    if(item.type==='promotion-followup'){document.getElementById('action-center-modal')?.classList.remove('show');window.DashboardModalAccessibility?.refresh();window.DashboardPromotion?.open(item.projectId,'review');return;}
    if(item.type==='stale-lead'){
      if(typeof editLead==='function'){editLead(item.sourceId);return;}
      if(typeof showView==='function')showView('entry-lead');
      state.listUi.lead.q=item.query||'';const input=document.getElementById('lf-q');if(input)input.value=state.listUi.lead.q;
      if(typeof renderLeadList==='function')renderLeadList();
      return;
    }
    if(item.type==='data-health'&&window.DashboardHealth){window.DashboardHealth.render();window.DashboardHealth.openIssue?.(item.sourceId,{preservePanel:false});}
    if(item.type==='design-request'&&window.DashboardDesignRequests){if(typeof showView==='function')showView('design-requests');window.DashboardDesignRequests.open?.(item.sourceId);}
    if(item.type==='ad-performance'&&window.DashboardAdMonitor)window.DashboardAdMonitor.open(item.campaignId||item.sourceId);
    if(item.type==='exposure-action'&&window.DashboardExposureOperations)window.DashboardExposureOperations.open({month:item.month,role:item.role});
    if(item.type==='target-risk'&&window.DashboardTargets)window.DashboardTargets.open(item.targetId||item.sourceId);
    if(['monthly-review','review-action'].includes(item.type)&&window.DashboardReviews)window.DashboardReviews.open(item.reviewId||item.reviewMonth||item.sourceId);
    if(item.type==='management-decision'&&window.DashboardExecutiveReport)window.DashboardExecutiveReport.open(item.reviewId,{decisionId:item.sourceId});
  }

  async function setSnooze(id,mode){
    if(ui.stateBusy)return false;
    const item=ui.actions.find(row=>row.id===id);if(!item)return Promise.resolve(false);
    const map=snoozeMap(state.data),previous=map[id]?JSON.parse(JSON.stringify(map[id])):null;
    if(mode==='restore')delete map[id];
    else if(mode==='close')map[id]={status:'closed',at:new Date().toISOString(),actor:actor(),title:item.title,type:item.type};
    else map[id]={until:new Date(Date.now()+7*DAY).toISOString(),at:new Date().toISOString(),actor:actor(),title:item.title,type:item.type};
    const label=mode==='restore'?`恢复行动提醒：${item.title}`:mode==='close'?`闭环行动提醒：${item.title}`:`暂缓行动提醒：${item.title}`;
    ui.stateBusy=true;render();
    try{
      if(typeof persist==='function')await Promise.resolve(persist(label));
      render();if(typeof toast==='function')toast(mode==='restore'?'已恢复待处理':mode==='close'?'已闭环，可在“已闭环”中恢复':'已暂缓7天');return true;
    }catch(error){if(previous)map[id]=previous;else delete map[id];render();if(typeof toast==='function')toast(`提醒保存失败：${error.message||error}`);return false;
    }finally{ui.stateBusy=false;render();}
  }

  function init(){
    const open=document.getElementById('action-center-open'),modal=document.getElementById('action-center-modal');if(!open||!modal||modal.dataset.actionReady)return;
    modal.dataset.actionReady='true';
    open.addEventListener('click',()=>{setContextMode(false);render();modal.classList.add('show');});
    document.getElementById('action-center-close')?.addEventListener('click',()=>{setContextMode(false);modal.classList.remove('show');});
    document.getElementById('action-center-refresh')?.addEventListener('click',render);
    document.getElementById('action-center-preview')?.addEventListener('click',event=>{const button=event.target.closest('[data-action-open]');if(button)openAction(button.dataset.actionOpen);});
    document.getElementById('action-center-list')?.addEventListener('click',event=>{const button=event.target.closest('[data-action-open]');if(button){openAction(button.dataset.actionOpen);return;}const stateButton=event.target.closest('[data-action-state]');if(stateButton)setSnooze(stateButton.dataset.actionId,stateButton.dataset.actionState);});
    document.getElementById('action-center-status')?.addEventListener('change',event=>{ui.status=event.target.value;render();});
    document.getElementById('action-center-type')?.addEventListener('change',event=>{ui.type=event.target.value;render();});
    document.getElementById('action-center-owner')?.addEventListener('change',event=>{ui.owner=event.target.value;render();});
    modal.addEventListener('click',event=>{if(event.target===modal&&!ui.contextMode){setContextMode(false);modal.classList.remove('show');}});
    document.addEventListener('keydown',event=>{
      if(event.key!=='Escape'||!modal.classList.contains('show'))return;
      const hasChildLayer=[...document.querySelectorAll('.modal-mask.show,.dr-modal-backdrop,.ai-import-mask.show')].some(layer=>layer!==modal&&getComputedStyle(layer).display!=='none');
      if(hasChildLayer)return;
      setContextMode(false);modal.classList.remove('show');
    },true);
    render();
  }

  window.DashboardActions={init,render,collect,statusFor,setSnooze,openAction};
})();
