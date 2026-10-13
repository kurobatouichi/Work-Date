(function(){
  'use strict';

  const STATUS_LABEL={draft:'草稿',final:'已定稿'};
  const ACTION_STATUS_LABEL={todo:'待处理',doing:'进行中',done:'已完成'};
  const ACTION_PRIORITY_LABEL={high:'高',medium:'中',low:'低'};
  const DAY=86400000;
  const ui={editingId:null,actionDraft:[],aiBusy:false,aiMeta:null,aiApplying:false,saveBusy:false};
  const text=value=>String(value??'').trim();
  const number=value=>Number.isFinite(Number(value))?Number(value):0;
  const clone=value=>JSON.parse(JSON.stringify(value));
  const escapeHtml=value=>typeof esc==='function'?esc(value):text(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const money=value=>`¥${number(value).toLocaleString('zh-CN',{maximumFractionDigits:0})}`;
  const count=value=>number(value).toLocaleString('zh-CN',{maximumFractionDigits:1});

  function today(){
    if(typeof eventToday==='function')return eventToday();
    const now=new Date(),offset=now.getTimezoneOffset()*60000;
    return new Date(now-offset).toISOString().slice(0,10);
  }
  function shiftMonth(month,delta){
    const [year,mon]=month.split('-').map(Number),date=new Date(Date.UTC(year,mon-1+delta,1));
    return date.toISOString().slice(0,7);
  }
  function currentMonth(){return today().slice(0,7);}
  function reviewMonth(){return shiftMonth(currentMonth(),-1);}
  function monthEnd(month){const [year,mon]=month.split('-').map(Number);return `${month}-${String(new Date(year,mon,0).getDate()).padStart(2,'0')}`;}
  function defaultActionDue(month){return monthEnd(shiftMonth(month,1));}
  function dateValue(value){return /^\d{4}-\d{2}-\d{2}$/.test(text(value))?Date.parse(`${value}T00:00:00Z`):NaN;}
  function dayDelta(value){const due=dateValue(value),base=dateValue(today());return Number.isFinite(due)?Math.round((due-base)/DAY):null;}
  function monthLabel(month){return /^\d{4}-\d{2}$/.test(month)?`${month.slice(0,4)}年${Number(month.slice(5))}月`:month;}
  function reviews(data=state?.data,create=true){
    if(!data)return [];
    if(!data.meta){if(!create)return [];data.meta={};}
    if(!Array.isArray(data.meta.performance_reviews)){if(!create)return [];data.meta.performance_reviews=[];}
    return data.meta.performance_reviews;
  }
  function scope(value={}){
    return {tier1:value.tier1??value.tier1_id??'all',tier2:value.tier2??value.tier2_id??'all',tier3:value.tier3??value.tier3_code??'all'};
  }
  function scopeKey(value){const item=scope(value);return `${item.tier1}|${item.tier2}|${item.tier3}`;}
  function scopeLabel(value){return window.DashboardTargets?.scopeLabel?.(value)||'全部渠道';}
  function findReview(month,scopeValue={tier1:'all',tier2:'all',tier3:'all'},data=state.data){
    const key=scopeKey(scopeValue);return reviews(data,false).find(item=>item.month===month&&scopeKey(item)===key)||null;
  }
  function metricTarget(snapshot,key){return snapshot.metrics.find(item=>item.key===key)?.target||0;}
  function metricRatio(snapshot,key){return snapshot.metrics.find(item=>item.key===key)?.ratio??null;}
  function targetSnapshot(month,scopeValue){
    const result=window.DashboardTargets?.collect?.(month,scopeValue)||{month,scope:scope(scopeValue),scopeLabel:scopeLabel(scopeValue),actual:{},metrics:[],target:null};
    const opts={period:'all',rangeStart:month,rangeEnd:month,...scope(scopeValue),revenueView:'all',partnerView:'revenue',attributionMode:state.filters.attributionMode||'primary',attributionWindow:'period'};
    const rows=typeof aggregateByTier2==='function'?aggregateByTier2(opts):[];
    const m=typeof maps==='function'?maps():{t2:{}};
    const topChannels=rows.filter(row=>number(row.leads)||number(row.revenue)||number(row.cost_total)).sort((a,b)=>number(b.leads)-number(a.leads)||number(b.revenue)-number(a.revenue)).slice(0,5).map(row=>({tier2_id:row.tier2_id,name:m.t2[row.tier2_id]?.name||row.tier2_id,leads:number(row.leads),valid:number(row.valid_customers),opportunities:number(row.opportunities),signed:number(row.signed),revenue:number(row.revenue),cost:number(row.cost_total),cost_ad_spend:number(row.cost_ad_spend)}));
    return {
      month,scope:scope(scopeValue),scope_label:result.scopeLabel,target_id:result.target?.id||'',captured_at:new Date().toISOString(),
      attribution_mode:state.filters.attributionMode||'primary',
      actual:{leads:number(result.actual.leads),valid_customers:number(result.actual.valid_customers),opportunities:number(result.actual.opportunities),signed:number(result.actual.signed),revenue:number(result.actual.revenue),cost_total:number(result.actual.cost_total),cost_ad_spend:number(result.actual.cost_ad_spend),valid_rate:result.actual.valid_rate??null,sign_rate:result.actual.sign_rate??null,exposure:result.actual.exposure??null,design_on_time_rate:result.actual.design_on_time_rate??null},
      targets:{leads:metricTarget(result,'leads'),valid_customers:metricTarget(result,'valid_customers'),opportunities:metricTarget(result,'opportunities'),signed:metricTarget(result,'signed'),revenue:metricTarget(result,'revenue'),cost_total:metricTarget(result,'cost_total'),valid_rate:metricTarget(result,'valid_rate'),sign_rate:metricTarget(result,'sign_rate'),exposure:metricTarget(result,'exposure'),design_on_time_rate:metricTarget(result,'design_on_time_rate')},
      ratios:{leads:metricRatio(result,'leads'),valid_customers:metricRatio(result,'valid_customers'),opportunities:metricRatio(result,'opportunities'),signed:metricRatio(result,'signed'),revenue:metricRatio(result,'revenue'),cost_total:metricRatio(result,'cost_total'),valid_rate:metricRatio(result,'valid_rate'),sign_rate:metricRatio(result,'sign_rate'),exposure:metricRatio(result,'exposure'),design_on_time_rate:metricRatio(result,'design_on_time_rate')},
      top_channels:topChannels
    };
  }
  function snapshotMetrics(snapshot){
    const defs=[['leads','总线索','count'],['valid_customers','有效线索','count'],['opportunities','商机','count'],['signed','签约客户','count'],['revenue','营业额','money'],['cost_total','费用','money'],['valid_rate','有效线索率','percent'],['sign_rate','线索签约率','percent'],['exposure','品牌曝光','count'],['design_on_time_rate','设计准时率','percent']];
    return defs.map(([key,label,kind])=>({key,label,kind,isMoney:kind==='money',actual:snapshot.actual?.[key]==null?null:number(snapshot.actual[key]),target:number(snapshot.targets?.[key]),ratio:snapshot.ratios?.[key]??null}));
  }
  function format(value,metric){if(value==null)return '—';return metric.kind==='money'?money(value):metric.kind==='percent'?`${(number(value)*100).toFixed(1)}%`:count(value);}
  function actionId(){return `PRA-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,6)}`;}
  function normalizeAction(value={},month=reviewMonth()){
    return {id:value.id||actionId(),title:text(value.title),owner:text(value.owner),due_date:text(value.due_date)||defaultActionDue(month),priority:['high','medium','low'].includes(value.priority)?value.priority:'medium',status:['todo','doing','done'].includes(value.status)?value.status:'todo'};
  }
  function actionRowsFromText(value,month,owner=''){
    return text(value).split(/\n+/).map(line=>line.replace(/^\s*(?:[-*•]|\d+[.)、])\s*/,'').trim()).filter(Boolean).slice(0,20).map(title=>normalizeAction({title,owner},month));
  }
  function renderActionDraft(){
    const host=document.getElementById('review-action-list'),countHost=document.getElementById('review-action-count');if(!host)return;
    if(countHost)countHost.textContent=`${ui.actionDraft.length} 项`;
    host.innerHTML=ui.actionDraft.length?ui.actionDraft.map((item,index)=>`<div class="review-action-row" data-review-action-id="${escapeHtml(item.id)}"><span class="review-action-index">${index+1}</span><input class="review-action-title" data-review-action-field="title" value="${escapeHtml(item.title)}" placeholder="具体行动" aria-label="行动项${index+1}内容"><input data-review-action-field="owner" value="${escapeHtml(item.owner)}" placeholder="负责人" aria-label="行动项${index+1}负责人"><input data-review-action-field="due_date" type="date" value="${escapeHtml(item.due_date)}" aria-label="行动项${index+1}截止日期"><select data-review-action-field="priority" aria-label="行动项${index+1}优先级">${Object.entries(ACTION_PRIORITY_LABEL).map(([key,label])=>`<option value="${key}"${item.priority===key?' selected':''}>${label}优先级</option>`).join('')}</select><select data-review-action-field="status" aria-label="行动项${index+1}状态">${Object.entries(ACTION_STATUS_LABEL).map(([key,label])=>`<option value="${key}"${item.status===key?' selected':''}>${label}</option>`).join('')}</select><button class="toolbtn danger small" type="button" data-review-action-delete="${escapeHtml(item.id)}">删除</button></div>`).join(''):'<div class="review-action-empty"><i data-lucide="list-todo" aria-hidden="true"></i><b>尚未拆分行动项</b><span>可从“下月动作”按行生成，也可手工新增。</span></div>';
    refreshIcons();
  }
  function seedActions({force=false,silent=false}={}){
    const source=document.getElementById('review-actions')?.value||'',month=document.getElementById('review-month')?.value||reviewMonth(),owner=document.getElementById('review-owner')?.value||'';
    const rows=actionRowsFromText(source,month,owner);if(!rows.length){if(!silent)toast('请先填写下月动作');return false;}
    if(ui.actionDraft.length&&!force&&!confirm('重新生成会覆盖当前行动项，是否继续？'))return false;
    ui.actionDraft=rows;renderActionDraft();if(!silent)toast(`已生成 ${rows.length} 项复盘行动`);return true;
  }
  function addAction(){ui.actionDraft.push(normalizeAction({},document.getElementById('review-month')?.value||reviewMonth()));renderActionDraft();requestAnimationFrame(()=>document.querySelector('#review-action-list .review-action-row:last-child .review-action-title')?.focus());}
  function generateDraft(snapshot=targetSnapshot(document.getElementById('review-month')?.value||reviewMonth(),formScope())){
    const actual=snapshot.actual||{},ratios=snapshot.ratios||{},target=snapshot.targets||{},top=snapshot.top_channels?.[0];
    const ratioText=key=>ratios[key]==null?'未设目标':`达成 ${(ratios[key]*100).toFixed(1)}%`;
    const low=[['总线索','leads'],['有效线索','valid_customers'],['商机','opportunities'],['签约客户','signed'],['营业额','revenue']].filter(([,key])=>target[key]>0&&ratios[key]<1).sort((a,b)=>ratios[a[1]]-ratios[b[1]]);
    const overBudget=target.cost_total>0&&ratios.cost_total>1;
    const conclusion=`${monthLabel(snapshot.month)} · ${snapshot.scope_label}：总线索 ${count(actual.leads)}（${ratioText('leads')}），签约客户 ${count(actual.signed)}（${ratioText('signed')}），营业额 ${money(actual.revenue)}（${ratioText('revenue')}），费用 ${money(actual.cost_total)}。`;
    const reasons=[top?`${top.name}贡献 ${count(top.leads)} 条线索、${money(top.revenue)} 营业额，是本期主要贡献渠道。`:'本期没有可识别的渠道贡献数据。',overBudget?`费用已超过预算 ${((ratios.cost_total-1)*100).toFixed(1)}%。`:'费用未出现超预算。',low.length?`${low.slice(0,2).map(([label,key])=>`${label}${(ratios[key]*100).toFixed(1)}%`).join('、')}，是主要目标差距。`:'已设置的主要目标均已完成。'].join('\n');
    const actions=[];
    low.slice(0,2).forEach(([label])=>actions.push(`针对${label}差距，明确负责人、补量动作和下月检查节点。`));
    if(overBudget)actions.push('复核超预算费用来源，确认是否需要调整后续投放或活动方案。');
    if(!actions.length)actions.push('沉淀高贡献渠道做法，并在下月继续验证线索质量和收入回流。');
    return {conclusion,reasons,actions:actions.join('\n')};
  }
  const AI_FIELDS=['conclusion','reasons','actions'];
  const AI_FIELD_LABEL={conclusion:'核心结论',reasons:'偏差原因',actions:'下月动作'};
  function aiValue(field){return text(document.getElementById(`review-${field}`)?.value);}
  function aiSetStatus(message='',tone=''){
    const host=document.getElementById('review-ai-status');if(!host)return;host.textContent=message;host.className=`review-ai-status ${tone}`.trim();
  }
  function aiSetBusy(value){
    ui.aiBusy=value;document.querySelectorAll('[data-review-ai-mode],#review-ai-generate').forEach(button=>{button.disabled=value;});
    const status=document.getElementById('review-ai-status');if(value)aiSetStatus('AI分析中…','busy');else if(status?.classList.contains('busy'))aiSetStatus('');
  }
  function redactAiText(value){return text(value).replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[邮箱已隐藏]').replace(/(^|[^\d])1[3-9]\d{9}(?!\d)/g,(_,prefix)=>`${prefix}[手机号已隐藏]`).replace(/(?:客户|联系人)(?:名称|姓名|电话|邮箱|明细)?\s*[:：=]\s*[^\n，。；;]+/g,'[敏感明细已隐藏]');}
  function parseAiJson(payload){
    let value=payload?.choices?.[0]?.message?.content??payload?.output_text??payload;
    if(value&&typeof value==='object')return value;
    value=text(value).replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
    return JSON.parse(value);
  }
  function normalizeAiResult(payload,field='all'){
    const value=parseAiJson(payload),fields=field==='all'?AI_FIELDS:[field],result={};
    fields.forEach(key=>{const item=text(value?.[key]);if(!item)throw new Error(`AI未返回${AI_FIELD_LABEL[key]}内容`);result[key]=item;});
    return result;
  }
  function aiFacts(snapshot,mode='analysis',field='all'){
    const draft=mode==='polish'?{[field]:redactAiText(aiValue(field))}:{};
    return {
      month:snapshot.month,scope:snapshot.scope_label,metrics:snapshotMetrics(snapshot).map(item=>({key:item.key,label:item.label,actual:item.actual,target:item.target,attainment:item.ratio})),
      top_channels:(snapshot.top_channels||[]).slice(0,5).map(item=>({name:item.name||item.tier2_id,leads:number(item.leads),valid_customers:number(item.valid_customers||item.valid),opportunities:number(item.opportunities),signed:number(item.signed),revenue:number(item.revenue),cost:number(item.cost)})),
      current_draft:draft
    };
  }
  function aiPrompt(mode,field){
    const shape=field==='all'?'{"conclusion":"","reasons":"","actions":""}':`{"${field}":""}`;
    const instruction=mode==='polish'
      ?`本次为“优化文案”：只优化${AI_FIELD_LABEL[field]}的表达，保留原文的事实、数字、判断含义和行动边界；不得新增任何结论、原因、数字、目标或承诺。`
      :`本次为“AI分析”：基于冻结汇总数据分析${field==='all'?'三个字段':AI_FIELD_LABEL[field]}；每个判断都要能在输入数据中找到证据。偏差原因若无数据支持，必须明确写“现有数据无法确认具体原因”，不得把相关性写成因果。`;
    const custom=window.DashboardAiPrompts?.read?.('review','')||'围绕目标达成、渠道贡献、转化漏斗、收入投入差距和下月动作，区分数据事实与待验证原因。';
    return `你是市场部月度经营复盘助手。${instruction}只能使用用户提供的月度汇总和当前草稿，禁止补造数字、行业基准、客户结果或因果关系。曝光、线索、营业额和费用的口径必须保持原样；必须区分数据为0和数据缺失。涉及比率时只能使用传入的汇总达成率，不能平均平台比率。不要输出客户名称、联系人、电话、邮箱等明细。语言直接、简洁、可执行。本次用户提示词：${custom}。严格只返回JSON，不要Markdown，格式为：${shape}`;
  }
  async function runAi({mode='analysis',field='all'}={}){
    if(ui.aiBusy||!['analysis','polish'].includes(mode)||!['all',...AI_FIELDS].includes(field))return false;
    const current=field==='all'?AI_FIELDS.some(aiValue):!!aiValue(field);
    if(mode==='polish'&&!current){toast(`请先填写${AI_FIELD_LABEL[field]}，再优化文案`);return false;}
    if(mode==='analysis'&&field==='all'&&current&&!confirm('AI分析复盘会覆盖当前三个字段，是否继续？'))return false;
    const config=window.eventAiImportTest?.readConfig?.('dashboard')||{};
    if(!config.baseUrl||!config.apiKey||!config.model){aiSetStatus('请先配置首页分析模型','error');toast('请先配置首页分析模型');window.eventAiImportTest?.openConfig?.('dashboard');return false;}
    const month=document.getElementById('review-month')?.value||reviewMonth(),selectedScope=formScope(),requestKey=`${month}|${scopeKey(selectedScope)}`,draftValues=Object.fromEntries(AI_FIELDS.map(key=>[key,aiValue(key)])),snapshot=targetSnapshot(month,selectedScope),facts=aiFacts(snapshot,mode,field);
    const user=`月度复盘冻结汇总：\n${JSON.stringify(facts)}\n\n当前模式：${mode}\n目标字段：${field==='all'?'全部字段':AI_FIELD_LABEL[field]}`;
    aiSetBusy(true);
    try{
      const result=await window.eventAiImportTest.requestModelJson(config,'/chat/completions',model=>({method:'POST',body:JSON.stringify({model,temperature:.15,messages:[{role:'system',content:aiPrompt(mode,field)},{role:'user',content:user}],response_format:{type:'json_object'}})}),payload=>parseAiJson(payload));
      if(requestKey!==`${document.getElementById('review-month')?.value||reviewMonth()}|${scopeKey(formScope())}`||AI_FIELDS.filter(key=>field==='all'||key===field).some(key=>aiValue(key)!==draftValues[key]))throw new Error('复盘月份、渠道或原文已变化，请重新分析');
      const parsed=normalizeAiResult(result,field);ui.aiApplying=true;Object.entries(parsed).forEach(([key,value])=>{const input=document.getElementById(`review-${key}`);if(input)input.value=value;});ui.aiApplying=false;
      ui.aiMeta={generated_at:new Date().toISOString(),mode,fields:Object.keys(parsed)};
      if(parsed.actions&&!ui.actionDraft.length)seedActions({force:true,silent:true});
      aiSetStatus(mode==='polish'?`${AI_FIELD_LABEL[field]}文案已优化，保存后生效`:`${field==='all'?'三个字段':AI_FIELD_LABEL[field]}已完成AI分析，保存后生效`,'ready');toast(mode==='polish'?'AI文案已优化':'AI复盘分析已生成');return true;
    }catch(error){ui.aiApplying=false;aiSetStatus(`AI${mode==='polish'?'优化':'分析'}失败，请检查配置或重试`,'error');toast(`AI${mode==='polish'?'优化':'分析'}失败：${error.message||error}`);return false;}
    finally{aiSetBusy(false);}
  }
  function refreshIcons(){requestAnimationFrame(()=>{try{window.lucide?.createIcons({attrs:{'aria-hidden':'true'}});}catch(_){}});}
  function renderSnapshot(snapshot){
    const host=document.getElementById('review-snapshot-grid'),meta=document.getElementById('review-snapshot-meta');if(!host)return;
    if(meta)meta.textContent=`${monthLabel(snapshot.month)} · ${snapshot.scope_label} · ${snapshot.target_id?'已关联经营目标':'未设置经营目标'} · ${snapshot.attribution_mode==='split'?'均分归因':snapshot.attribution_mode==='full'?'全额归因':'主来源归因'}`;
    host.innerHTML=snapshotMetrics(snapshot).map(metric=>{
      const ratio=metric.ratio==null?'—':`${(metric.ratio*100).toFixed(1)}%`,tone=metric.ratio==null?'empty':metric.key==='cost_total'?(metric.ratio>1?'bad':'good'):(metric.ratio>=1?'good':metric.ratio<.7?'bad':'warn');
      return `<div class="review-snapshot-item ${tone}"><span>${metric.label}</span><b>${format(metric.actual,metric)}</b><small>${metric.target>0?`目标 ${format(metric.target,metric)} · ${ratio}`:'未设置目标'}</small></div>`;
    }).join('');refreshIcons();
  }
  function populateScope(value={}){
    const selected=scope(value),tier1=document.getElementById('review-tier1'),tier2=document.getElementById('review-tier2'),tier3=document.getElementById('review-tier3');if(!tier1||!tier2||!tier3)return;
    const tier1Rows=(state.data.channels?.tier1||[]).filter(item=>item.active!==false).sort((a,b)=>number(a.order)-number(b.order));
    tier1.innerHTML='<option value="all">全部渠道</option>'+tier1Rows.map(item=>`<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join('');tier1.value=tier1Rows.some(item=>item.id===selected.tier1)?selected.tier1:'all';
    const tier2Rows=tier1.value==='all'?[]:(state.data.channels?.tier2||[]).filter(item=>item.active!==false&&item.tier1_id===tier1.value).sort((a,b)=>number(a.order)-number(b.order));
    tier2.innerHTML=`<option value="all">${tier1.value==='all'?'先选一级渠道':'全部二级渠道'}</option>`+tier2Rows.map(item=>`<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join('');tier2.disabled=tier1.value==='all';tier2.value=tier2Rows.some(item=>item.id===selected.tier2)?selected.tier2:'all';
    const tier3Rows=tier2.value==='all'?[]:(state.data.activities||[]).filter(item=>item.tier2_id===tier2.value&&!(typeof isActivityLeaf==='function'&&isActivityLeaf(item))).sort((a,b)=>text(a.name).localeCompare(text(b.name),'zh'));
    tier3.innerHTML=`<option value="all">${tier2.value==='all'?'先选二级渠道':'全部三级渠道'}</option>`+tier3Rows.map(item=>`<option value="${escapeHtml(item.code)}">${escapeHtml(item.name||item.code)}</option>`).join('');tier3.disabled=tier2.value==='all';tier3.value=tier3Rows.some(item=>item.code===selected.tier3)?selected.tier3:'all';
  }
  function formScope(){return {tier1:document.getElementById('review-tier1').value,tier2:document.getElementById('review-tier2').value,tier3:document.getElementById('review-tier3').value};}
  function refreshSnapshot(){renderSnapshot(targetSnapshot(document.getElementById('review-month').value||reviewMonth(),formScope()));}
  function resetForm(value=null,month=reviewMonth(),scopeValue={tier1:'all',tier2:'all',tier3:'all'}){
    ui.editingId=value?.id||null;const selected=value||{month,...scope(scopeValue),status:'draft'};
    document.getElementById('review-editor-title').textContent=value?'编辑月度复盘':'新建月度复盘';document.getElementById('review-month').value=selected.month||month;populateScope(selected);
    document.getElementById('review-status').value=selected.status||'draft';document.getElementById('review-owner').value=selected.owner||'';document.getElementById('review-conclusion').value=selected.conclusion||'';document.getElementById('review-reasons').value=selected.reasons||'';document.getElementById('review-actions').value=selected.actions||'';
    ui.actionDraft=clone(selected.action_items||[]).map(item=>normalizeAction(item,selected.month||month));ui.aiMeta=selected.ai_meta?clone(selected.ai_meta):null;renderActionDraft();
    renderSnapshot(value?.snapshot||targetSnapshot(selected.month||month,selected));
    aiSetBusy(false);aiSetStatus(ui.aiMeta?'已载入AI生成内容，可继续编辑后保存':'',ui.aiMeta?'ready':'');
  }
  function renderList(){
    const host=document.getElementById('review-list');if(!host)return;const rows=reviews(state.data,false).slice().sort((a,b)=>text(b.month).localeCompare(text(a.month))||scopeLabel(a).localeCompare(scopeLabel(b),'zh'));
    document.getElementById('review-list-count').textContent=`${rows.length} 条复盘`;
    host.innerHTML=rows.length?rows.map(item=>{const actions=item.action_items||[],done=actions.filter(action=>action.status==='done').length;return `<div class="review-list-row"><div><b>${escapeHtml(monthLabel(item.month))}</b><span>${escapeHtml(scopeLabel(item))}</span><small>${escapeHtml(item.owner||'未填写负责人')}${actions.length?` · 行动 ${done}/${actions.length}`:''}</small></div><p>${escapeHtml(item.conclusion||'尚未填写复盘结论')}</p><span class="review-status ${item.status==='final'?'final':'draft'}">${STATUS_LABEL[item.status]||'草稿'}</span><div class="review-list-actions"><button class="toolbtn small" type="button" data-review-report="${escapeHtml(item.id)}">管理简报</button><button class="toolbtn small" type="button" data-review-edit="${escapeHtml(item.id)}">查看编辑</button><button class="toolbtn danger small" type="button" data-review-delete="${escapeHtml(item.id)}">删除</button></div></div>`;}).join(''):'<div class="review-list-empty"><i data-lucide="clipboard-check" aria-hidden="true"></i><b>尚未保存月度复盘</b></div>';refreshIcons();
  }
  function render(){
    const host=document.getElementById('performance-review-badge');if(!host||!state?.data)return;const month=reviewMonth(),item=findReview(month);
    const pending=(item?.action_items||[]).filter(action=>action.status!=='done').length;host.textContent=item?`${monthLabel(month)} · ${STATUS_LABEL[item.status]||'草稿'}${pending?` · ${pending}项待办`:''}`:`${monthLabel(month)} · 待复盘`;host.className=`performance-review-badge ${item?.status==='final'?'final':item?'draft':'empty'}`;
  }
  function open(idOrMonth=null){
    let item=idOrMonth?reviews(state.data,false).find(row=>row.id===idOrMonth):null,month=item?.month||(/^\d{4}-\d{2}$/.test(text(idOrMonth))?idOrMonth:reviewMonth());
    if(!item)item=findReview(month);resetForm(item,month,item||{tier1:'all',tier2:'all',tier3:'all'});renderList();document.getElementById('performance-review-modal')?.classList.add('show');
  }
  function close(){document.getElementById('performance-review-modal')?.classList.remove('show');}
  async function save(){
    if(ui.saveBusy)return;
    const month=document.getElementById('review-month').value;if(!month){toast('请选择复盘月份');document.getElementById('review-month').focus();return;}
    const selectedScope=formScope(),list=reviews(),previous=clone(list),duplicate=list.find(item=>item.id!==ui.editingId&&item.month===month&&scopeKey(item)===scopeKey(selectedScope)),existing=list.find(item=>item.id===ui.editingId)||duplicate;
    const status=document.getElementById('review-status').value||'draft',conclusion=text(document.getElementById('review-conclusion').value);if(status==='final'&&!conclusion){toast('定稿前请填写复盘结论');document.getElementById('review-conclusion').focus();return;}
    const row={id:existing?.id||`PR-${Date.now()}`,month,tier1_id:selectedScope.tier1,tier2_id:selectedScope.tier2,tier3_code:selectedScope.tier3,status,owner:text(document.getElementById('review-owner').value),conclusion,reasons:text(document.getElementById('review-reasons').value),actions:text(document.getElementById('review-actions').value),action_items:clone(ui.actionDraft.filter(item=>text(item.title)).map(item=>normalizeAction(item,month))),snapshot:targetSnapshot(month,selectedScope),ai_meta:ui.aiMeta?clone(ui.aiMeta):undefined,updated_at:new Date().toISOString()};
    if(existing)Object.assign(existing,row);else list.push(row);const label=existing?'更新月度经营复盘':'新增月度经营复盘',button=document.getElementById('review-save');ui.saveBusy=true;if(button){button.disabled=true;button.setAttribute('aria-busy','true');button.textContent='正在保存…';}
    try{await Promise.resolve(typeof persist==='function'?persist(label):null);ui.editingId=row.id;resetForm(row);render();renderList();window.DashboardActions?.render();toast(status==='final'?'月度复盘已定稿':existing?'复盘草稿已更新':'复盘草稿已保存');}
    catch(error){state.data.meta.performance_reviews=previous;render();renderList();toast(`复盘保存失败：${error.message||error}`);}
    finally{ui.saveBusy=false;if(button){button.disabled=false;button.removeAttribute('aria-busy');button.textContent='保存复盘';}}
  }
  async function remove(id){
    if(ui.saveBusy)return;
    const list=reviews(),item=list.find(row=>row.id===id);if(!item||!confirm(`确认删除「${monthLabel(item.month)} · ${scopeLabel(item)}」复盘？`))return;const previous=clone(list);state.data.meta.performance_reviews=list.filter(row=>row.id!==id);
    ui.saveBusy=true;try{await Promise.resolve(typeof persist==='function'?persist('删除月度经营复盘'):null);if(ui.editingId===id)resetForm(null,reviewMonth());render();renderList();window.DashboardActions?.render();toast('月度复盘已删除');}catch(error){state.data.meta.performance_reviews=previous;render();renderList();toast(`复盘删除失败：${error.message||error}`);}finally{ui.saveBusy=false;}
  }
  function collectAlerts(data=state.data){
    const alerts=[],month=reviewMonth(),item=findReview(month,{tier1:'all',tier2:'all',tier3:'all'},data),day=Number(today().slice(8,10));
    if(day>=6&&item?.status!=='final')alerts.push({id:`REVIEW-${month}`,type:'monthly-review',priority:item?'medium':'high',title:`完成${monthLabel(month)}经营复盘`,detail:item?'复盘仍为草稿，需确认结论并定稿':'尚未保存全渠道月度复盘',owner:item?.owner||'',dueDate:`${currentMonth()}-05`,view:'dash',sourceId:item?.id||month,reviewId:item?.id||'',reviewMonth:month});
    reviews(data,false).forEach(review=>(review.action_items||[]).filter(action=>action.status!=='done'&&text(action.title)).forEach(action=>{const delta=dayDelta(action.due_date);if(delta!=null&&delta>30)return;const priority=delta!=null&&delta<=-7?'critical':delta!=null&&delta<=7?'high':action.priority==='high'?'high':'medium';alerts.push({id:`REVIEW-ACTION-${review.id}-${action.id}`,type:'review-action',priority,title:action.title,detail:`${monthLabel(review.month)} · ${scopeLabel(review)} · ${ACTION_STATUS_LABEL[action.status]||'待处理'}`,owner:action.owner||review.owner||'',dueDate:action.due_date||'',view:'dash',sourceId:action.id,reviewId:review.id,reviewMonth:review.month});}));
    return alerts;
  }
  function init(){
    const modal=document.getElementById('performance-review-modal');if(!modal||modal.dataset.reviewReady)return;modal.dataset.reviewReady='true';
    document.getElementById('performance-review-open')?.addEventListener('click',()=>open());document.getElementById('review-modal-close')?.addEventListener('click',close);document.getElementById('review-new')?.addEventListener('click',()=>resetForm(null,reviewMonth()));document.getElementById('review-clear')?.addEventListener('click',()=>resetForm(null,document.getElementById('review-month').value||reviewMonth(),formScope()));document.getElementById('review-save')?.addEventListener('click',save);document.getElementById('review-action-add')?.addEventListener('click',addAction);document.getElementById('review-action-seed')?.addEventListener('click',()=>seedActions());
    document.getElementById('review-ai-generate')?.addEventListener('click',()=>runAi({mode:'analysis',field:'all'}));
    document.getElementById('review-ai-prompt')?.addEventListener('click',()=>window.DashboardAiPrompts?.open?.({scope:'review',title:'月度复盘 AI 提示词',context:'提示词会用于核心结论、偏差原因和下月动作分析；指标和数据口径不可被改写。',fallback:'围绕目标达成、渠道贡献、转化漏斗、收入投入差距和下月动作，区分数据事实与待验证原因。'}));
    document.getElementById('review-copy')?.addEventListener('click',event=>{const button=event.target.closest('[data-review-ai-mode]');if(button)runAi({mode:button.dataset.reviewAiMode,field:button.dataset.reviewAiField});});
    AI_FIELDS.forEach(field=>document.getElementById(`review-${field}`)?.addEventListener('input',()=>{if(ui.aiApplying||!ui.aiMeta)return;ui.aiMeta=null;aiSetStatus('文案已手动修改，AI生成标记已清除');}));
    document.getElementById('review-generate')?.addEventListener('click',()=>{const current=[document.getElementById('review-conclusion').value,document.getElementById('review-reasons').value,document.getElementById('review-actions').value].some(text);if(current&&!confirm('规则草稿会覆盖当前复盘文字，是否继续？'))return;const draft=generateDraft();document.getElementById('review-conclusion').value=draft.conclusion;document.getElementById('review-reasons').value=draft.reasons;document.getElementById('review-actions').value=draft.actions;ui.aiMeta=null;aiSetStatus('已生成规则草稿，可继续编辑');if(!ui.actionDraft.length)seedActions({force:true,silent:true});toast('规则草稿与行动项已生成');});
    document.getElementById('review-month')?.addEventListener('change',refreshSnapshot);document.getElementById('review-tier1')?.addEventListener('change',event=>{populateScope({tier1:event.target.value,tier2:'all',tier3:'all'});refreshSnapshot();});document.getElementById('review-tier2')?.addEventListener('change',event=>{populateScope({tier1:document.getElementById('review-tier1').value,tier2:event.target.value,tier3:'all'});refreshSnapshot();});document.getElementById('review-tier3')?.addEventListener('change',refreshSnapshot);
    document.getElementById('review-action-list')?.addEventListener('input',event=>{const field=event.target.dataset.reviewActionField,row=event.target.closest('[data-review-action-id]');if(!field||!row)return;const item=ui.actionDraft.find(action=>action.id===row.dataset.reviewActionId);if(item)item[field]=event.target.value;});document.getElementById('review-action-list')?.addEventListener('change',event=>{const field=event.target.dataset.reviewActionField,row=event.target.closest('[data-review-action-id]');if(!field||!row)return;const item=ui.actionDraft.find(action=>action.id===row.dataset.reviewActionId);if(item)item[field]=event.target.value;});document.getElementById('review-action-list')?.addEventListener('click',event=>{const button=event.target.closest('[data-review-action-delete]');if(!button)return;ui.actionDraft=ui.actionDraft.filter(item=>item.id!==button.dataset.reviewActionDelete);renderActionDraft();});
    document.getElementById('review-list')?.addEventListener('click',event=>{const report=event.target.closest('[data-review-report]'),edit=event.target.closest('[data-review-edit]'),del=event.target.closest('[data-review-delete]');if(report)window.DashboardExecutiveReport?.open(report.dataset.reviewReport);else if(edit)open(edit.dataset.reviewEdit);else if(del)remove(del.dataset.reviewDelete);});modal.addEventListener('click',event=>{if(event.target===modal)close();});document.addEventListener('keydown',event=>{if(event.key==='Escape'&&modal.classList.contains('show'))close();});render();
  }

  window.DashboardReviews={init,render,open,collect:targetSnapshot,collectAlerts,findReview,generateDraft,seedActions,runAi};
})();
