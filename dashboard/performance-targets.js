(function(){
  'use strict';

  const METRICS=[
    {key:'leads',target:'leads_target',label:'总线索',icon:'users'},
    {key:'valid_customers',target:'valid_target',label:'有效线索',icon:'user-check'},
    {key:'opportunities',target:'opportunities_target',label:'商机',icon:'briefcase-business'},
    {key:'signed',target:'signed_target',label:'签约客户',icon:'badge-check'},
    {key:'revenue',target:'revenue_target',label:'营业额',icon:'circle-dollar-sign',money:true},
    {key:'cost_total',target:'cost_budget',label:'费用预算',icon:'wallet-cards',money:true,inverse:true},
    {key:'valid_rate',target:'valid_rate_target',label:'有效线索率',icon:'funnel',percent:true},
    {key:'sign_rate',target:'sign_rate_target',label:'线索签约率',icon:'badge-percent',percent:true},
    {key:'exposure',target:'exposure_target',label:'品牌曝光',icon:'eye',globalOnly:true},
    {key:'design_on_time_rate',target:'design_on_time_target',label:'设计准时率',icon:'calendar-check-2',percent:true,globalOnly:true}
  ];
  const ui={month:'',editingId:null,busy:false};
  const text=value=>String(value??'').trim();
  const number=value=>Number.isFinite(Number(value))?Number(value):0;
  const escapeHtml=value=>typeof esc==='function'?esc(value):text(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const cloneValue=value=>JSON.parse(JSON.stringify(value));
  const money=value=>`¥${number(value).toLocaleString('zh-CN',{maximumFractionDigits:0})}`;
  const count=value=>number(value).toLocaleString('zh-CN',{maximumFractionDigits:1});

  function today(){
    if(typeof eventToday==='function')return eventToday();
    const now=new Date(),offset=now.getTimezoneOffset()*60000;
    return new Date(now-offset).toISOString().slice(0,10);
  }
  function currentMonth(){return today().slice(0,7);}
  function targets(data=state?.data,create=true){
    if(!data)return [];
    if(!data.meta){if(!create)return [];data.meta={};}
    if(!Array.isArray(data.meta.performance_targets)){if(!create)return [];data.meta.performance_targets=[];}
    return data.meta.performance_targets;
  }
  function scope(scopeValue={}){
    return {
      tier1:scopeValue.tier1??scopeValue.tier1_id??'all',
      tier2:scopeValue.tier2??scopeValue.tier2_id??'all',
      tier3:scopeValue.tier3??scopeValue.tier3_code??'all'
    };
  }
  function currentScope(){return scope(state?.filters||{});}
  function scopeKey(value){const item=scope(value);return `${item.tier1}|${item.tier2}|${item.tier3}`;}
  function scopeLabel(value,m=typeof maps==='function'?maps():{t1:{},t2:{},act:{}}){
    const item=scope(value);
    if(item.tier3!=='all')return m.act[item.tier3]?.name||item.tier3;
    if(item.tier2!=='all')return [m.t1[m.t2[item.tier2]?.tier1_id]?.name,m.t2[item.tier2]?.name].filter(Boolean).join(' / ')||item.tier2;
    if(item.tier1!=='all')return m.t1[item.tier1]?.name||item.tier1;
    return '全部渠道';
  }
  function findTarget(month,scopeValue,data=state.data){
    const key=scopeKey(scopeValue);
    return targets(data,false).find(item=>item.month===month&&scopeKey(item)===key)||null;
  }
  function monthOptions(month,scopeValue){
    const s=scope(scopeValue);
    return {period:'all',rangeStart:month,rangeEnd:month,tier1:s.tier1,tier2:s.tier2,tier3:s.tier3,revenueView:'all',partnerView:'revenue',attributionMode:state.filters.attributionMode||'primary',attributionWindow:'period'};
  }
  function actuals(month,scopeValue){
    const opts=monthOptions(month,scopeValue),total=totalAgg(aggregateByTier2(opts));
    total.signed=signedCustomerIds(opts).size;
    total.valid_rate=total.leads?number(total.valid_customers)/number(total.leads):null;
    total.sign_rate=total.leads?number(total.signed)/number(total.leads):null;
    const globalScope=scopeKey(scopeValue)==='all|all|all';
    if(globalScope){
      const exposureRows=(state.data.exposures||[]).filter(row=>text(row.month||row.date).slice(0,7)===month&&row.reads!==null&&row.reads!==undefined&&row.reads!=='');
      total.exposure=exposureRows.length?exposureRows.reduce((sum,row)=>sum+number(row.reads),0):null;
      const completed=(window.DashboardDesignRequests?.rows?.()||state.data.design_requests||[]).filter(row=>text(row.status)==='completed'&&text(row.completed_at).slice(0,7)===month&&text(row.due_date));
      total.design_on_time_rate=completed.length?completed.filter(row=>text(row.completed_at).slice(0,10)<=text(row.due_date).slice(0,10)).length/completed.length:null;
    }else{
      total.exposure=null;total.design_on_time_rate=null;
    }
    return total;
  }
  function daysInMonth(month){const [year,mon]=month.split('-').map(Number);return new Date(year,mon,0).getDate();}
  function expectedPace(month){
    const now=currentMonth();if(month<now)return 1;if(month>now)return 0;
    return Math.min(1,Number(today().slice(8,10))/daysInMonth(month));
  }
  function metricState(metric,actual,target,pace){
    if(actual==null)return {ratio:null,forecast:null,status:metric.globalOnly?'仅支持全部渠道':'暂无数据',tone:'empty'};
    if(!(target>0))return {ratio:null,forecast:null,status:'未设置',tone:'empty'};
    const ratio=actual/target,forecast=pace>0&&pace<1?actual/pace:null;
    if(metric.inverse){
      if(ratio>1)return {ratio,forecast,status:'已超预算',tone:'bad'};
      if(pace>0&&ratio>pace+0.15)return {ratio,forecast,status:'消耗偏快',tone:'warn'};
      return {ratio,forecast,status:'预算内',tone:'good'};
    }
    if(ratio>=1)return {ratio,forecast,status:'已达标',tone:'good'};
    if(pace>0&&ratio+0.15<pace)return {ratio,forecast,status:'低于进度',tone:'bad'};
    if(pace>0&&ratio>=pace)return {ratio,forecast,status:'领先进度',tone:'good'};
    return {ratio,forecast,status:'进行中',tone:'neutral'};
  }
  function collect(month=ui.month||currentMonth(),scopeValue=currentScope(),data=state.data){
    const selected=findTarget(month,scopeValue,data),actual=actuals(month,scopeValue),pace=expectedPace(month);
    const metrics=METRICS.map(metric=>{
      const rawTarget=selected?.[metric.target],target=metric.percent&&number(rawTarget)>1?number(rawTarget)/100:number(rawTarget),value=actual[metric.key]==null?null:number(actual[metric.key]),stateValue=metricState(metric,value,target,pace);
      return {...metric,actual:value,target,...stateValue};
    });
    return {month,scope:scope(scopeValue),scopeLabel:scopeLabel(scopeValue),target:selected,actual,pace,metrics};
  }
  function format(value,metric){if(value==null)return '—';return metric.money?money(value):metric.percent?`${(number(value)*100).toFixed(1)}%`:count(value);}
  function summary(month=currentMonth(),scopeValue=currentScope(),data=state.data){
    const snapshot=collect(month,scopeValue,data),primary=snapshot.metrics.filter(metric=>['signed','revenue'].includes(metric.key)&&metric.target>0&&metric.actual!=null);
    return {...snapshot,primary_attainment:primary.length?primary.reduce((sum,metric)=>sum+metric.ratio,0)/primary.length:null,primary_count:primary.length};
  }
  function monthLabel(month){return /^\d{4}-\d{2}$/.test(month)?`${month.slice(0,4)}年${Number(month.slice(5))}月`:month;}
  function refreshIcons(){requestAnimationFrame(()=>{try{window.lucide?.createIcons({attrs:{'aria-hidden':'true'}});}catch(_){}});}
  function render(){
    const host=document.getElementById('target-progress-grid'),scopeHost=document.getElementById('target-progress-scope'),monthInput=document.getElementById('target-progress-month');
    if(!host)return;
    if(!ui.month)ui.month=currentMonth();if(monthInput&&monthInput.value!==ui.month)monthInput.value=ui.month;
    const snapshot=collect();if(scopeHost)scopeHost.textContent=`${monthLabel(snapshot.month)} · ${snapshot.scopeLabel}`;
    host.innerHTML=snapshot.metrics.map(metric=>{
      const width=metric.ratio==null?0:Math.min(100,Math.max(2,metric.ratio*100));
      const targetText=metric.target>0?`目标 ${format(metric.target,metric)}`:'未设置目标';
      const forecast=metric.forecast!=null?` · 预测 ${format(metric.forecast,metric)}`:'';
      return `<div class="target-progress-item ${metric.tone}">
        <div class="target-progress-icon"><i data-lucide="${metric.icon}" aria-hidden="true"></i></div>
        <div class="target-progress-main"><div><span>${metric.label}</span><b>${format(metric.actual,metric)}<small> / ${targetText}</small></b></div><div class="target-progress-track" aria-label="${metric.label}${metric.ratio==null?'未设置目标':`达成${(metric.ratio*100).toFixed(1)}%`}"><i style="width:${width}%"></i></div><small>${metric.status}${forecast}</small></div>
        <strong>${metric.ratio==null?'—':`${(metric.ratio*100).toFixed(1)}%`}</strong>
      </div>`;
    }).join('');
    const badge=document.getElementById('target-progress-badge'),risk=snapshot.metrics.filter(metric=>['bad','warn'].includes(metric.tone)).length;
    if(badge){badge.textContent=snapshot.target?(risk?`${risk} 项预警`:'目标正常'):'未设目标';badge.className=`target-progress-badge ${!snapshot.target?'empty':risk?'warn':'good'}`;}
    refreshIcons();
  }
  function populateScopeSelectors(value={}){
    const m=maps(),selected=scope(value),tier1=document.getElementById('target-tier1'),tier2=document.getElementById('target-tier2'),tier3=document.getElementById('target-tier3');if(!tier1||!tier2||!tier3)return;
    const tier1Rows=(state.data.channels?.tier1||[]).filter(item=>item.active!==false).sort((a,b)=>number(a.order)-number(b.order));
    tier1.innerHTML='<option value="all">全部渠道</option>'+tier1Rows.map(item=>`<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join('');
    tier1.value=tier1Rows.some(item=>item.id===selected.tier1)?selected.tier1:'all';
    const tier2Rows=tier1.value==='all'?[]:(state.data.channels?.tier2||[]).filter(item=>item.active!==false&&item.tier1_id===tier1.value).sort((a,b)=>number(a.order)-number(b.order));
    tier2.innerHTML=`<option value="all">${tier1.value==='all'?'先选一级渠道':'全部二级渠道'}</option>`+tier2Rows.map(item=>`<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join('');
    tier2.disabled=tier1.value==='all';tier2.value=tier2Rows.some(item=>item.id===selected.tier2)?selected.tier2:'all';
    const tier3Rows=tier2.value==='all'?[]:(state.data.activities||[]).filter(item=>item.tier2_id===tier2.value&&!(typeof isActivityLeaf==='function'&&isActivityLeaf(item))).sort((a,b)=>text(a.name).localeCompare(text(b.name),'zh'));
    tier3.innerHTML=`<option value="all">${tier2.value==='all'?'先选二级渠道':'全部三级渠道'}</option>`+tier3Rows.map(item=>`<option value="${escapeHtml(item.code)}">${escapeHtml(item.name||item.code)}</option>`).join('');
    tier3.disabled=tier2.value==='all';tier3.value=tier3Rows.some(item=>item.code===selected.tier3)?selected.tier3:'all';
  }
  function resetForm(value=null){
    ui.editingId=value?.id||null;
    const selected=value||{month:ui.month||currentMonth(),...currentScope()};
    document.getElementById('target-editor-title').textContent=value?'编辑经营目标':'新增经营目标';
    document.getElementById('target-month').value=selected.month||currentMonth();populateScopeSelectors(selected);
    METRICS.forEach(metric=>{const input=document.getElementById(`target-${metric.target}`);if(input){const value=selected[metric.target];input.value=value==null?'':metric.percent&&number(value)<=1?number(value)*100:value;}});
    document.getElementById('target-owner').value=selected.owner||'';document.getElementById('target-note').value=selected.note||'';
  }
  function renderList(){
    const host=document.getElementById('target-list');if(!host)return;
    const rows=targets(state.data,false).slice().sort((a,b)=>text(b.month).localeCompare(text(a.month))||scopeLabel(a).localeCompare(scopeLabel(b),'zh'));
    document.getElementById('target-list-count').textContent=`${rows.length} 条目标`;
    host.innerHTML=rows.length?rows.map(item=>`<div class="target-list-row">
      <div><b>${escapeHtml(monthLabel(item.month))}</b><span>${escapeHtml(scopeLabel(item))}</span><small>${escapeHtml([item.owner,item.note].filter(Boolean).join(' · ')||'未填写负责人')}</small></div>
      <div class="target-list-values"><span>线索 <b>${count(item.leads_target)}</b></span><span>签约 <b>${count(item.signed_target)}</b></span><span>收入 <b>${money(item.revenue_target)}</b></span><span>预算 <b>${money(item.cost_budget)}</b></span></div>
      <div class="target-list-actions"><button type="button" class="toolbtn small" data-target-edit="${escapeHtml(item.id)}">编辑</button><button type="button" class="toolbtn danger small" data-target-delete="${escapeHtml(item.id)}">删除</button></div>
    </div>`).join(''):'<div class="target-list-empty"><i data-lucide="target" aria-hidden="true"></i><b>尚未设置经营目标</b></div>';
    refreshIcons();
  }
  function open(targetId=null){
    const target=targetId?targets(state.data,false).find(item=>item.id===targetId):findTarget(ui.month||currentMonth(),currentScope());
    resetForm(target||null);renderList();document.getElementById('target-modal')?.classList.add('show');
  }
  function close(){document.getElementById('target-modal')?.classList.remove('show');}
  function formScope(){return {tier1:document.getElementById('target-tier1').value,tier2:document.getElementById('target-tier2').value,tier3:document.getElementById('target-tier3').value};}
  async function save(){
    if(ui.busy)return;
    const month=document.getElementById('target-month').value;if(!month){toast('请选择目标月份');document.getElementById('target-month').focus();return;}
    const selectedScope=formScope(),list=targets(),previous=cloneValue(list),duplicate=list.find(item=>item.id!==ui.editingId&&item.month===month&&scopeKey(item)===scopeKey(selectedScope));
    const existing=list.find(item=>item.id===ui.editingId)||duplicate;
    const row={id:existing?.id||`PT-${Date.now()}`,month,tier1_id:selectedScope.tier1,tier2_id:selectedScope.tier2,tier3_code:selectedScope.tier3,owner:text(document.getElementById('target-owner').value),note:text(document.getElementById('target-note').value),updated_at:new Date().toISOString()};
    METRICS.forEach(metric=>{const raw=number(document.getElementById(`target-${metric.target}`).value);row[metric.target]=metric.percent?raw/100:raw;});
    if(existing)Object.assign(existing,row);else list.push(row);
    const label=existing?'更新经营目标':'新增经营目标',button=document.getElementById('target-save');ui.busy=true;if(button){button.disabled=true;button.setAttribute('aria-busy','true');button.textContent='正在保存…';}
    try{await Promise.resolve(typeof persist==='function'?persist(label):null);ui.month=month;ui.editingId=row.id;render();renderList();resetForm(row);window.DashboardActions?.render();toast(existing?'目标已更新':'目标已保存');}
    catch(error){state.data.meta.performance_targets=previous;render();renderList();toast(`目标保存失败：${error.message||error}`);}
    finally{ui.busy=false;if(button){button.disabled=false;button.removeAttribute('aria-busy');button.textContent='保存目标';}}
  }
  async function remove(id){
    if(ui.busy)return;
    const list=targets(),item=list.find(row=>row.id===id);if(!item||!confirm(`确认删除「${monthLabel(item.month)} · ${scopeLabel(item)}」经营目标？`))return;
    const previous=cloneValue(list);state.data.meta.performance_targets=list.filter(row=>row.id!==id);
    ui.busy=true;try{await Promise.resolve(typeof persist==='function'?persist('删除经营目标'):null);if(ui.editingId===id)resetForm();render();renderList();window.DashboardActions?.render();toast('目标已删除');}catch(error){state.data.meta.performance_targets=previous;render();renderList();toast(`目标删除失败：${error.message||error}`);}finally{ui.busy=false;}
  }
  function collectAlerts(data=state.data){
    const month=currentMonth(),pace=expectedPace(month),alerts=[];
    targets(data,false).filter(target=>target.month===month).forEach(target=>{
      const snapshot=collect(target.month,target,data),cost=snapshot.metrics.find(metric=>metric.key==='cost_total');
      const behind=snapshot.metrics.filter(metric=>['leads','revenue'].includes(metric.key)&&metric.target>0&&metric.ratio+0.15<pace);
      if(cost?.target>0&&cost.ratio>1){
        alerts.push({id:`TARGET-${target.id}-budget`,type:'target-risk',priority:'critical',title:`预算超支：${scopeLabel(target)}`,detail:`已使用 ${money(cost.actual)}，预算 ${money(cost.target)}，超出 ${((cost.ratio-1)*100).toFixed(1)}%`,owner:target.owner||'',dueDate:`${month}-${String(daysInMonth(month)).padStart(2,'0')}`,view:'dash',sourceId:target.id,targetId:target.id});
      }else if(behind.length){
        alerts.push({id:`TARGET-${target.id}-pace`,type:'target-risk',priority:'high',title:`目标进度落后：${scopeLabel(target)}`,detail:behind.map(metric=>`${metric.label} ${(metric.ratio*100).toFixed(1)}%`).join(' · '),owner:target.owner||'',dueDate:`${month}-${String(daysInMonth(month)).padStart(2,'0')}`,view:'dash',sourceId:target.id,targetId:target.id});
      }
    });
    return alerts;
  }
  function init(){
    const modal=document.getElementById('target-modal');if(!modal||modal.dataset.targetReady)return;modal.dataset.targetReady='true';
    ui.month=currentMonth();
    document.getElementById('target-progress-month')?.addEventListener('change',event=>{ui.month=event.target.value||currentMonth();render();});
    const progressCard=document.getElementById('target-progress-card'),openCurrentTarget=()=>open();
    progressCard?.addEventListener('click',event=>{if(event.target.closest('input,button,a,select,textarea,label'))return;openCurrentTarget();});
    progressCard?.addEventListener('keydown',event=>{if(event.target!==progressCard||!['Enter',' '].includes(event.key))return;event.preventDefault();openCurrentTarget();});
    document.getElementById('target-progress-edit')?.addEventListener('click',openCurrentTarget);
    document.getElementById('target-manage-open')?.addEventListener('click',()=>open());
    document.getElementById('target-modal-close')?.addEventListener('click',close);
    document.getElementById('target-save')?.addEventListener('click',save);
    document.getElementById('target-new')?.addEventListener('click',()=>resetForm());
    document.getElementById('target-clear')?.addEventListener('click',()=>resetForm());
    document.getElementById('target-tier1')?.addEventListener('change',event=>populateScopeSelectors({tier1:event.target.value,tier2:'all',tier3:'all'}));
    document.getElementById('target-tier2')?.addEventListener('change',event=>populateScopeSelectors({tier1:document.getElementById('target-tier1').value,tier2:event.target.value,tier3:'all'}));
    document.getElementById('target-list')?.addEventListener('click',event=>{const edit=event.target.closest('[data-target-edit]'),del=event.target.closest('[data-target-delete]');if(edit)open(edit.dataset.targetEdit);else if(del)remove(del.dataset.targetDelete);});
    modal.addEventListener('click',event=>{if(event.target===modal)close();});
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&modal.classList.contains('show'))close();});
    render();
  }

  window.DashboardTargets={init,render,collect,summary,collectAlerts,open,findTarget,scopeLabel,metrics:METRICS};
})();
