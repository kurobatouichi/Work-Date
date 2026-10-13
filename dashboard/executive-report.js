(function(){
  'use strict';

  const METRICS=[
    {key:'leads',label:'总线索'},
    {key:'valid_customers',label:'有效线索'},
    {key:'opportunities',label:'商机'},
    {key:'signed',label:'签约客户'},
    {key:'revenue',label:'营业额',money:true},
    {key:'cost_total',label:'费用',money:true,inverse:true}
  ];
  const DECISION_STATUS_LABEL={todo:'待处理',doing:'进行中',done:'已完成'};
  const DAY=86400000;
  const ui={reviewId:null,report:null,busy:false,decisionBusy:false,editingDecisionId:null};
  const text=value=>String(value??'').trim();
  const number=value=>Number.isFinite(Number(value))?Number(value):0;
  const escapeHtml=value=>typeof esc==='function'?esc(value):text(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const money=value=>`¥${number(value).toLocaleString('zh-CN',{maximumFractionDigits:0})}`;
  const count=value=>number(value).toLocaleString('zh-CN',{maximumFractionDigits:1});
  const format=(value,metric)=>metric.money?money(value):count(value);

  function today(){if(typeof eventToday==='function')return eventToday();return new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});}
  function addDays(value,days){const date=new Date(`${value}T00:00:00Z`);date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);}
  function dateValue(value){return /^\d{4}-\d{2}-\d{2}$/.test(text(value))?Date.parse(`${value}T00:00:00Z`):NaN;}
  function dayDelta(value){const due=dateValue(value),base=dateValue(today());return Number.isFinite(due)?Math.round((due-base)/DAY):null;}
  function actor(){return (typeof cloudSession!=='undefined'&&cloudSession?.user?.email)||'本地用户';}
  function monthLabel(month){return /^\d{4}-\d{2}$/.test(text(month))?`${month.slice(0,4)}年${Number(month.slice(5))}月`:text(month);}
  function scopeKey(value={}){return `${value.tier1_id||'all'}|${value.tier2_id||'all'}|${value.tier3_code||'all'}`;}
  function scopeLabel(value){return window.DashboardTargets?.scopeLabel?.(value)||'全部渠道';}
  function reviewList(){return state?.data?.meta?.performance_reviews||[];}
  function findReview(id){return reviewList().find(item=>item.id===id)||null;}
  function previousReview(review){return reviewList().filter(item=>item.id!==review.id&&item.month<review.month&&scopeKey(item)===scopeKey(review)&&item.snapshot).sort((a,b)=>text(b.month).localeCompare(text(a.month)))[0]||null;}
  function ratio(actual,target){return target>0?actual/target:null;}
  function delta(current,previous){if(!(previous>0))return current>0?'新增':'—';const value=(current-previous)/previous;return `${value>=0?'+':''}${(value*100).toFixed(1)}%`;}
  function tone(metric,value){if(value==null)return 'empty';if(metric.inverse)return value>1?'bad':'good';return value>=1?'good':value<.7?'bad':'warn';}
  function actionState(review){
    const rows=review.action_items||[],done=rows.filter(item=>item.status==='done').length,open=rows.filter(item=>item.status!=='done'),overdue=open.filter(item=>item.due_date&&item.due_date<today()).length;
    return {rows,total:rows.length,done,open:open.length,overdue};
  }
  function decisionState(review){
    const rows=Array.isArray(review.management_decisions)?review.management_decisions:[],done=rows.filter(item=>item.status==='done').length,open=rows.filter(item=>item.status!=='done'),overdue=open.filter(item=>item.due_date&&item.due_date<today()).length;
    return {rows,total:rows.length,done,open:open.length,overdue};
  }
  function build(review){
    const snapshot=review.snapshot||{},previous=previousReview(review),previousSnapshot=previous?.snapshot||{},actual=snapshot.actual||{},targets=snapshot.targets||{},previousActual=previousSnapshot.actual||{};
    const metrics=METRICS.map(metric=>{const current=number(actual[metric.key]),target=number(targets[metric.key]),attainment=snapshot.ratios?.[metric.key]??ratio(current,target);return {...metric,actual:current,target,ratio:attainment,previous:number(previousActual[metric.key]),delta:previous?delta(current,number(previousActual[metric.key])):'—',tone:tone(metric,attainment)};});
    return {review,previous,metrics,actions:actionState(review),decisions:decisionState(review),topChannels:(snapshot.top_channels||[]).slice(0,5),scope:scopeLabel(review),capturedAt:snapshot.captured_at||review.updated_at||'',attribution:snapshot.attribution_mode||'primary',ai:null};
  }
  function metricMarkup(metric){return `<div class="executive-metric ${metric.tone}"><span>${metric.label}</span><b>${format(metric.actual,metric)}</b><small>${metric.target>0?`目标 ${format(metric.target,metric)} · ${(metric.ratio*100).toFixed(1)}%`:'未设置目标'}</small><em>较上期 ${metric.delta}</em></div>`;}
  function narrative(report){return report.ai||{headline:report.review.conclusion||'尚未填写核心结论',conclusion:report.review.conclusion||'尚未填写核心结论',reasons:report.review.reasons||'尚未填写偏差原因',recommendations:report.review.actions||'尚未填写下月动作',risk_note:''};}
  function reportMarkup(report){
    const copy=narrative(report),review=report.review,actionRows=report.actions.rows,decisionRows=report.decisions.rows,top=report.topChannels;
    return `<article class="executive-report-sheet">
      <div class="executive-report-hero"><div><span class="executive-report-kicker">IM GLOBAL · 市场部经营复盘</span><h1>${escapeHtml(monthLabel(review.month))}经营简报</h1><p>${escapeHtml(report.scope)} · ${review.status==='final'?'已定稿':'草稿'} · 负责人 ${escapeHtml(review.owner||'未填写')}</p></div><div class="executive-report-status"><b>${report.actions.done}/${report.actions.total}</b><span>行动完成</span>${report.actions.overdue?`<small>${report.actions.overdue}项逾期</small>`:'<small>无逾期行动</small>'}</div></div>
      ${report.ai?'<div class="executive-ai-note"><i data-lucide="sparkles" aria-hidden="true"></i><span>AI撰写预览 · 仅调整表达，未写回复盘</span></div>':''}
      <section class="executive-headline"><span>本月判断</span><h2>${escapeHtml(copy.headline||copy.conclusion)}</h2></section>
      <section class="executive-metric-grid">${report.metrics.map(metricMarkup).join('')}</section>
      <section class="executive-narrative-grid"><div><span>核心结论</span><p>${escapeHtml(copy.conclusion).replace(/\n/g,'<br>')}</p></div><div><span>偏差与原因</span><p>${escapeHtml(copy.reasons).replace(/\n/g,'<br>')}</p></div><div class="full"><span>下一步建议</span><p>${escapeHtml(copy.recommendations).replace(/\n/g,'<br>')}</p></div>${copy.risk_note?`<div class="full risk"><span>风险提示</span><p>${escapeHtml(copy.risk_note).replace(/\n/g,'<br>')}</p></div>`:''}</section>
      <section class="executive-detail-grid"><div><div class="executive-section-title"><span>主要渠道贡献</span><small>${escapeHtml(report.attribution==='split'?'均分归因':report.attribution==='full'?'全额归因':'主来源归因')}</small></div><div class="executive-channel-list">${top.length?top.map((item,index)=>`<div><i>${index+1}</i><b>${escapeHtml(item.name||item.tier2_id)}</b><span>${count(item.leads)}条线索</span><strong>${money(item.revenue)}</strong></div>`).join(''):'<p class="executive-empty">暂无可识别的渠道贡献</p>'}</div></div><div><div class="executive-section-title"><span>复盘行动</span><small>${report.actions.open}项待处理</small></div><div class="executive-action-list">${actionRows.length?actionRows.map(item=>`<div class="status-${escapeHtml(item.status||'todo')}"><i>${item.status==='done'?'✓':'○'}</i><b>${escapeHtml(item.title)}</b><span>${escapeHtml(item.owner||review.owner||'未分配')} · ${escapeHtml(item.due_date||'待补日期')}</span></div>`).join(''):'<p class="executive-empty">尚未设置结构化行动项</p>'}</div></div><div class="full"><div class="executive-section-title"><span>管理决策</span><small>${report.decisions.open}项待落实${report.decisions.overdue?` · ${report.decisions.overdue}项逾期`:''}</small></div><div class="executive-action-list">${decisionRows.length?decisionRows.map(item=>`<div class="status-${escapeHtml(item.status||'todo')}"><i>${item.status==='done'?'✓':'○'}</i><b>${escapeHtml(item.title)}</b><span>${escapeHtml(item.owner||'未分配')} · ${escapeHtml(item.due_date||'待补日期')} · ${escapeHtml(DECISION_STATUS_LABEL[item.status]||'待处理')}</span></div>`).join(''):'<p class="executive-empty">尚未记录管理决策</p>'}</div></div></section>
      <footer>数据依据：复盘保存时冻结的目标与实际快照 · 快照时间 ${escapeHtml(report.capturedAt?new Date(report.capturedAt).toLocaleString('zh-CN',{hour12:false}):'未记录')} · 生成时间 ${escapeHtml(new Date().toLocaleString('zh-CN',{hour12:false}))}</footer>
    </article>`;
  }
  function render(){const host=document.getElementById('executive-report-body');if(!host||!ui.report)return;host.innerHTML=reportMarkup(ui.report);requestAnimationFrame(()=>{try{window.lucide?.createIcons({attrs:{'aria-hidden':'true'}});}catch(_){}});const ai=document.getElementById('executive-report-ai');if(ai){ai.disabled=ui.busy;ai.textContent=ui.busy?'AI撰写中…':ui.report.ai?'重新AI撰写':'AI撰写';}const decisions=document.getElementById('executive-report-decisions');if(decisions)decisions.disabled=ui.decisionBusy;const save=document.getElementById('executive-decision-save');if(save){save.disabled=ui.decisionBusy;save.setAttribute('aria-busy',String(ui.decisionBusy));save.textContent=ui.decisionBusy?'正在保存…':ui.editingDecisionId?'更新决策':'保存决策';}}
  function open(id,{decisionId=''}={}){const review=findReview(id);if(!review){toast('未找到对应月度复盘');return;}ui.reviewId=id;ui.report=build(review);ui.busy=false;render();document.getElementById('executive-report-modal')?.classList.add('show');if(decisionId)requestAnimationFrame(()=>openDecisionPanel(decisionId));}
  function close(){document.getElementById('executive-report-modal')?.classList.remove('show');document.getElementById('executive-decision-panel')?.setAttribute('hidden','');resetDecisionForm();}
  function summaryText(report=ui.report){
    if(!report)return '';const copy=narrative(report),metrics=report.metrics.map(item=>`${item.label} ${format(item.actual,item)}${item.target>0?` / 目标${format(item.target,item)}（${(item.ratio*100).toFixed(1)}%）`:''}`).join('；');
    const decisions=report.decisions.rows.length?report.decisions.rows.map(item=>`${item.status==='done'?'[已完成]':'[待落实]'} ${item.title}（${item.owner||'未分配'}，${item.due_date||'待补日期'}）`).join('\n'):'尚未记录';
    return `${monthLabel(report.review.month)}经营简报｜${report.scope}\n\n核心结果：${metrics}\n\n本月判断：${copy.headline||copy.conclusion}\n\n核心结论：${copy.conclusion}\n\n偏差与原因：${copy.reasons}\n\n下一步建议：${copy.recommendations}${copy.risk_note?`\n\n风险提示：${copy.risk_note}`:''}\n\n行动进度：已完成${report.actions.done}/${report.actions.total}，逾期${report.actions.overdue}项。\n\n管理决策：\n${decisions}`;
  }
  async function copySummary(){const value=summaryText();try{if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(value);else throw new Error('clipboard unavailable');toast('管理层简报已复制');}catch(_){const area=document.createElement('textarea');area.value=value;document.body.appendChild(area);area.select();document.execCommand('copy');area.remove();toast('管理层简报已复制');}}
  function reportStyles(){return `*{box-sizing:border-box}body{margin:0;background:#f3f5f7;color:#202934;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}.executive-report-sheet{width:min(1080px,calc(100% - 32px));margin:24px auto;padding:34px;background:#fff;border:1px solid #e4e9ee}.executive-report-hero{display:flex;justify-content:space-between;gap:24px;padding-bottom:24px;border-bottom:2px solid #202934}.executive-report-kicker{font-size:11px;color:#74808d}.executive-report-hero h1{margin:7px 0;font-size:28px}.executive-report-hero p{margin:0;color:#74808d;font-size:12px}.executive-report-status{text-align:right}.executive-report-status b{display:block;font-size:28px}.executive-report-status span,.executive-report-status small{display:block;color:#74808d;font-size:11px}.executive-ai-note{margin-top:14px;padding:8px 10px;background:#eef7ff;color:#176fae;font-size:11px}.executive-headline{padding:22px 0}.executive-headline span,.executive-narrative-grid span{color:#7b8793;font-size:11px}.executive-headline h2{margin:6px 0 0;font-size:20px}.executive-metric-grid{display:grid;grid-template-columns:repeat(3,1fr);border:1px solid #e4e9ee}.executive-metric{padding:16px;border-right:1px solid #e4e9ee;border-bottom:1px solid #e4e9ee}.executive-metric:nth-child(3n){border-right:0}.executive-metric:nth-last-child(-n+3){border-bottom:0}.executive-metric span,.executive-metric small,.executive-metric em{display:block;font-size:10px;color:#7b8793}.executive-metric b{display:block;margin:5px 0;font-size:21px}.executive-metric em{font-style:normal}.executive-narrative-grid,.executive-detail-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:18px}.executive-narrative-grid>div,.executive-detail-grid>div{padding:16px;border:1px solid #e4e9ee}.executive-narrative-grid .full,.executive-detail-grid>.full{grid-column:1/-1}.executive-narrative-grid p{margin:7px 0 0;font-size:12px;line-height:1.7}.executive-section-title{display:flex;justify-content:space-between;margin-bottom:9px;font-size:12px;font-weight:700}.executive-section-title small{color:#84909c;font-weight:400}.executive-channel-list>div{display:grid;grid-template-columns:22px 1fr auto auto;gap:8px;padding:8px 0;border-bottom:1px solid #edf0f3;font-size:11px}.executive-channel-list i{font-style:normal}.executive-channel-list span{color:#7b8793}.executive-action-list>div{display:grid;grid-template-columns:20px 1fr auto;gap:7px;padding:8px 0;border-bottom:1px solid #edf0f3;font-size:11px}.executive-action-list span{color:#7b8793}.executive-action-list .status-done{opacity:.58}.executive-empty{color:#84909c;font-size:11px}.executive-report-sheet footer{margin-top:20px;padding-top:12px;border-top:1px solid #e4e9ee;color:#8b95a0;font-size:9px}@media(max-width:700px){.executive-report-sheet{width:100%;margin:0;padding:20px}.executive-report-hero{display:block}.executive-report-status{margin-top:14px;text-align:left}.executive-metric-grid{grid-template-columns:1fr 1fr}.executive-metric:nth-child(3n){border-right:1px solid #e4e9ee}.executive-metric:nth-child(2n){border-right:0}.executive-metric:nth-last-child(-n+3){border-bottom:1px solid #e4e9ee}.executive-metric:nth-last-child(-n+2){border-bottom:0}.executive-narrative-grid,.executive-detail-grid{grid-template-columns:1fr}.executive-narrative-grid .full,.executive-detail-grid>.full{grid-column:auto}}@media print{body{background:#fff}.executive-report-sheet{width:100%;margin:0;border:0}}`;}
  function standaloneHtml(report=ui.report){return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(monthLabel(report.review.month))}经营简报</title><style>${reportStyles()}</style></head><body>${reportMarkup(report)}</body></html>`;}
  function exportHtml(){if(!ui.report)return;const blob=new Blob([standaloneHtml()],{type:'text/html;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`${ui.report.review.month}-${scopeLabel(ui.report.review).replace(/[\\/:*?"<>|\s]+/g,'-')}-经营简报.html`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('管理层简报HTML已导出');}
  function decisionId(){return `PRD-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,6)}`;}
  function normalizeDecision(value={}){return {id:value.id||decisionId(),title:text(value.title),owner:text(value.owner),due_date:text(value.due_date)||addDays(today(),14),priority:['high','medium','low'].includes(value.priority)?value.priority:'medium',status:['todo','doing','done'].includes(value.status)?value.status:'todo',created_at:value.created_at||new Date().toISOString(),created_by:value.created_by||actor(),updated_at:new Date().toISOString()};}
  function refreshReport(){const ai=ui.report?.ai,review=findReview(ui.reviewId);if(!review)return;ui.report=build(review);ui.report.ai=ai;render();renderDecisionPanel();window.DashboardActions?.render?.();}
  function resetDecisionForm(){
    ui.editingDecisionId=null;
    const title=document.getElementById('executive-decision-title'),owner=document.getElementById('executive-decision-owner'),due=document.getElementById('executive-decision-due'),priority=document.getElementById('executive-decision-priority');
    if(title)title.value='';if(owner)owner.value='';if(due)due.value=addDays(today(),14);if(priority)priority.value='medium';
    const save=document.getElementById('executive-decision-save');if(save)save.textContent='保存决策';
  }
  function renderDecisionPanel(focusId=''){
    const host=document.getElementById('executive-decision-list'),review=findReview(ui.reviewId);if(!host||!review)return;
    const rows=Array.isArray(review.management_decisions)?review.management_decisions:[];
    host.innerHTML=rows.length?rows.map(item=>`<div class="executive-decision-row" data-executive-decision-id="${escapeHtml(item.id)}"><div><b>${escapeHtml(item.title)}</b><small>${escapeHtml(item.priority==='high'?'高优先级':item.priority==='low'?'低优先级':'中优先级')} · ${escapeHtml(item.created_by||'未记录创建人')}</small></div><span>${escapeHtml(item.owner||'未分配')}</span><span>${escapeHtml(item.due_date||'待补日期')}</span><select data-executive-decision-status="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.title)}状态">${Object.entries(DECISION_STATUS_LABEL).map(([key,label])=>`<option value="${key}"${item.status===key?' selected':''}>${label}</option>`).join('')}</select><div class="executive-decision-row-actions"><button class="toolbtn small" type="button" data-executive-decision-edit="${escapeHtml(item.id)}">编辑</button><button class="toolbtn danger small" type="button" data-executive-decision-delete="${escapeHtml(item.id)}">删除</button></div></div>`).join(''):'<div class="executive-decision-empty">尚未记录管理决策</div>';
    if(focusId)requestAnimationFrame(()=>host.querySelector(`[data-executive-decision-id="${CSS.escape(focusId)}"]`)?.scrollIntoView({behavior:'smooth',block:'center'}));
  }
  function openDecisionPanel(focusId=''){
    const panel=document.getElementById('executive-decision-panel');if(!panel)return;panel.hidden=false;resetDecisionForm();renderDecisionPanel(focusId);panel.scrollIntoView({behavior:'smooth',block:'start'});
  }
  function editDecision(id){
    const item=findReview(ui.reviewId)?.management_decisions?.find(row=>row.id===id);if(!item)return;openDecisionPanel(id);ui.editingDecisionId=id;
    document.getElementById('executive-decision-title').value=item.title||'';document.getElementById('executive-decision-owner').value=item.owner||'';document.getElementById('executive-decision-due').value=item.due_date||'';document.getElementById('executive-decision-priority').value=item.priority||'medium';document.getElementById('executive-decision-save').textContent='更新决策';document.getElementById('executive-decision-title').focus();
  }
  async function persistDecisionChange(review,previous,label){
    if(ui.decisionBusy)return false;
    ui.decisionBusy=true;render();
    try{if(typeof persist==='function')await Promise.resolve(persist(label));refreshReport();return true;}catch(error){review.management_decisions=previous.rows;review.updated_at=previous.updatedAt;refreshReport();toast(`决策保存失败：${error.message||error}`);return false;}finally{ui.decisionBusy=false;render();}
  }
  async function saveDecision(){
    if(ui.decisionBusy)return;
    const review=findReview(ui.reviewId);if(!review)return;const title=text(document.getElementById('executive-decision-title')?.value),owner=text(document.getElementById('executive-decision-owner')?.value),dueDate=text(document.getElementById('executive-decision-due')?.value),priority=text(document.getElementById('executive-decision-priority')?.value);
    if(!title){toast('请填写决策事项');document.getElementById('executive-decision-title')?.focus();return;}if(!owner){toast('请填写负责人');document.getElementById('executive-decision-owner')?.focus();return;}if(!dueDate){toast('请选择截止日期');document.getElementById('executive-decision-due')?.focus();return;}
    const previous={rows:JSON.parse(JSON.stringify(review.management_decisions||[])),updatedAt:review.updated_at},rows=Array.isArray(review.management_decisions)?review.management_decisions:(review.management_decisions=[]),existing=rows.find(item=>item.id===ui.editingDecisionId),next=normalizeDecision({...existing,title,owner,due_date:dueDate,priority});
    if(existing)Object.assign(existing,next);else rows.push(next);review.updated_at=new Date().toISOString();const ok=await persistDecisionChange(review,previous,`${existing?'更新':'新增'}管理决策：${title}`);if(ok){resetDecisionForm();toast(existing?'管理决策已更新':'管理决策已记录');}
  }
  async function updateDecisionStatus(id,status){
    if(ui.decisionBusy)return;
    const review=findReview(ui.reviewId),item=review?.management_decisions?.find(row=>row.id===id);if(!review||!item||!DECISION_STATUS_LABEL[status])return;const previous={rows:JSON.parse(JSON.stringify(review.management_decisions||[])),updatedAt:review.updated_at};item.status=status;item.updated_at=new Date().toISOString();review.updated_at=item.updated_at;const ok=await persistDecisionChange(review,previous,`更新管理决策状态：${item.title}`);if(ok)toast(`决策已标记为${DECISION_STATUS_LABEL[status]}`);
  }
  async function removeDecision(id){
    if(ui.decisionBusy)return;
    const review=findReview(ui.reviewId),item=review?.management_decisions?.find(row=>row.id===id);if(!review||!item||!confirm(`确认删除管理决策“${item.title}”吗？`))return;const previous={rows:JSON.parse(JSON.stringify(review.management_decisions||[])),updatedAt:review.updated_at};review.management_decisions=review.management_decisions.filter(row=>row.id!==id);review.updated_at=new Date().toISOString();const ok=await persistDecisionChange(review,previous,`删除管理决策：${item.title}`);if(ok){resetDecisionForm();toast('管理决策已删除');}
  }
  function decisionPriority(item){const delta=dayDelta(item.due_date);if(delta!=null&&delta<=-7)return 'critical';if(delta!=null&&delta<=7)return 'high';return item.priority==='high'?'high':'medium';}
  function collectAlerts(data=state?.data){
    const rows=[];(data?.meta?.performance_reviews||[]).forEach(review=>(review.management_decisions||[]).filter(item=>item.status!=='done').forEach(item=>rows.push({id:`ACT-decision-${review.id}-${item.id}`,type:'management-decision',priority:decisionPriority(item),title:item.title||'未命名管理决策',detail:`${monthLabel(review.month)}管理决策 · ${scopeLabel(review)}`,owner:item.owner||'',dueDate:item.due_date||'',view:'dash',reviewId:review.id,sourceId:item.id})));
    return rows;
  }
  function parseAiJson(payload){let value=payload?.choices?.[0]?.message?.content??payload?.output_text??payload;if(typeof value==='object'&&value)return value;value=text(value).replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');return JSON.parse(value);}
  async function runAi(){
    if(!ui.report||ui.busy)return;
    const config=window.eventAiImportTest?.readConfig?.('dashboard')||{};
    if(!config.baseUrl||!config.apiKey||!config.model){toast('请先配置首页分析模型');window.eventAiImportTest?.openConfig?.('dashboard');return;}
    const facts={month:ui.report.review.month,scope:ui.report.scope,metrics:ui.report.metrics.map(item=>({label:item.label,actual:item.actual,target:item.target,attainment:item.ratio,previous_delta:item.delta})),top_channels:ui.report.topChannels,review:{conclusion:ui.report.review.conclusion,reasons:ui.report.review.reasons,actions:ui.report.review.actions},action_progress:{total:ui.report.actions.total,done:ui.report.actions.done,open:ui.report.actions.open,overdue:ui.report.actions.overdue},action_items:ui.report.actions.rows.map(item=>({title:item.title,due_date:item.due_date,status:item.status})),management_decisions:ui.report.decisions.rows.map(item=>({title:item.title,owner:item.owner,due_date:item.due_date,status:item.status}))};
    const customPrompt=window.DashboardAiPrompts?.read?.('executive','先给管理层一句话结论，再说明目标差距、主要原因、风险和下月最重要的三项动作。');
    const system=`你是IM GLOBAL市场部经营分析助手。只能基于提供的冻结数据改写管理层简报，不得新增、猜测或修改任何数字，不得改写或推翻已记录的管理决策。语言直接、简洁、结果导向。用户本次分析提示词：${customPrompt}。严格返回JSON：{"headline":"一句话结论","conclusion":"2-4句核心结论","reasons":"2-4条偏差原因，以换行分隔","recommendations":"2-4条下一步建议，以换行分隔","risk_note":"关键风险，没有则为空"}。`;
    ui.busy=true;render();
    try{
      const result=await window.eventAiImportTest.requestModelJson(config,'/chat/completions',model=>({method:'POST',body:JSON.stringify({model,temperature:.2,messages:[{role:'system',content:system},{role:'user',content:`经营复盘冻结数据：\n${JSON.stringify(facts)}`}],response_format:{type:'json_object'}})}),payload=>parseAiJson(payload));
      const base=narrative(ui.report);ui.report.ai={headline:text(result.headline)||base.headline,conclusion:text(result.conclusion)||base.conclusion,reasons:text(result.reasons)||base.reasons,recommendations:text(result.recommendations)||base.recommendations,risk_note:text(result.risk_note)};toast('AI管理层简报已生成');
    }catch(error){toast(`AI撰写失败：${error.message||error}`);}finally{ui.busy=false;render();}
  }
  function openAiPrompt(){window.DashboardAiPrompts?.open?.({scope:'executive',title:'管理层简报 AI 提示词',context:'提示词只影响简报表达和关注维度，不会修改冻结指标或已记录的管理决策。',fallback:'先给管理层一句话结论，再说明目标差距、主要原因、风险和下月最重要的三项动作。',onRun:runAi});}
  function init(){
    const modal=document.getElementById('executive-report-modal');if(!modal||modal.dataset.executiveReady)return;modal.dataset.executiveReady='true';
    const aiButton=document.getElementById('executive-report-ai');if(aiButton&&!document.getElementById('executive-report-prompt')){const promptButton=document.createElement('button');promptButton.type='button';promptButton.className='toolbtn small';promptButton.id='executive-report-prompt';promptButton.textContent='提示词';promptButton.addEventListener('click',openAiPrompt);aiButton.parentElement.insertBefore(promptButton,aiButton);}
    if(aiButton)aiButton.textContent='AI撰写';
    document.getElementById('executive-report-close')?.addEventListener('click',close);document.getElementById('executive-report-copy')?.addEventListener('click',copySummary);document.getElementById('executive-report-export')?.addEventListener('click',exportHtml);document.getElementById('executive-report-print')?.addEventListener('click',()=>window.print());document.getElementById('executive-report-ai')?.addEventListener('click',runAi);document.getElementById('executive-report-decisions')?.addEventListener('click',()=>{const panel=document.getElementById('executive-decision-panel');if(panel?.hidden)openDecisionPanel();else panel.hidden=true;});document.getElementById('executive-decision-save')?.addEventListener('click',saveDecision);document.getElementById('executive-decision-cancel')?.addEventListener('click',resetDecisionForm);document.getElementById('executive-decision-list')?.addEventListener('change',event=>{const select=event.target.closest('[data-executive-decision-status]');if(select)updateDecisionStatus(select.dataset.executiveDecisionStatus,select.value);});document.getElementById('executive-decision-list')?.addEventListener('click',event=>{const edit=event.target.closest('[data-executive-decision-edit]'),remove=event.target.closest('[data-executive-decision-delete]');if(edit)editDecision(edit.dataset.executiveDecisionEdit);else if(remove)removeDecision(remove.dataset.executiveDecisionDelete);});modal.addEventListener('click',event=>{if(event.target===modal)close();});document.addEventListener('keydown',event=>{if(event.key==='Escape'&&modal.classList.contains('show'))close();});resetDecisionForm();
  }

  window.DashboardExecutiveReport={init,open,close,build,render,summaryText,standaloneHtml,runAi,collectAlerts,openDecisionPanel,saveDecision,updateDecisionStatus};
})();
