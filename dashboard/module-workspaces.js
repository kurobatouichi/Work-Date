/* Presentation workspaces. All records and writes remain owned by the original modules. */
(function(){
 'use strict';
 const $=id=>document.getElementById(id),safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const empty=message=>`<div class="module-empty">${safe(message)}</div>`;
 const names={all:'综合',events:'市场活动',leads:'市场线索',customers:'市场客户'};
 let channelPane='tree',returnContext=null;
 const canEdit=()=>!window.DASHBOARD_SNAPSHOT&&(!window.DASHBOARD_CLOUD||typeof cloudCan!=='function'||cloudCan('edit_dashboard'));
 const pointTitle=(item,kind)=>kind==='event'?item.name:kind==='lead'?item.company||item.contact:item.short||item.name;
 const dateOf=(item,kind)=>kind==='event'?item.start_date:kind==='lead'||kind==='activity'?item.date:item.sign_date||item.sign_year;
 function recordLink(item,kind,sub=''){
  return `<button type="button" class="module-record-link" data-module-record="${kind}" data-module-id="${safe(item.id||item.code)}"><span><b>${safe(pointTitle(item,kind)||item.id||item.code)}</b><small>${safe(sub||dateOf(item,kind)||'日期待补')}</small></span><span aria-hidden="true">›</span></button>`;
 }
 function openRecord(kind,id,trigger){
  returnContext={view:document.querySelector('.view.active')?.id.replace('view-',''),channel:state.channelUi?{...state.channelUi}:null,filters:JSON.parse(JSON.stringify(state.listUi)),scroll:scrollY};
  if(kind==='event'){showView('eventlib');requestAnimationFrame(()=>openEventDetail(id));}
  else if(kind==='lead'){showView('entry-lead');window.setEntryWorkspaceMode?.('entry-lead','list');requestAnimationFrame(()=>{if(window.DashboardStudio?.mode('lead')==='cards')window.DashboardStudio.openRecord('lead',id,trigger);else window.DashboardLeadList?.open(id,trigger);});}
  else if(kind==='customer'){
   // Use the incumbent list and search; no alternate customer record or edit flow.
   showView('entry-cust');window.setEntryWorkspaceMode?.('entry-cust','list');requestAnimationFrame(()=>window.DashboardStudio?.openRecord('customer',id,trigger));
  }else if(kind==='activity'){
   state.listUi.activity={...state.listUi.activity,q:state.data.activities.find(x=>x.code===id)?.name||id,tier1:'all',tier2:'all',tier3:'all',tier4:'all'};showView('entry-act');window.setEntryWorkspaceMode?.('entry-act','list');renderLists();
  }
  const view=document.querySelector('.view.active');let back=view?.querySelector('.module-context-return');
  if(view&&!back){back=document.createElement('button');back.type='button';back.className='toolbtn small module-context-return';view.prepend(back);back.onclick=()=>{const target=returnContext?.view;if(target){state.listUi=returnContext.filters;if(returnContext.channel)state.channelUi=returnContext.channel;showView(target);back.remove();requestAnimationFrame(()=>scrollTo(0,returnContext.scroll||0));}};}
  if(back)back.textContent=`返回${returnContext?.view==='channels'?'渠道档案':'区域看板'}`;
 }
 function region(data){
  if(!$('geo-record-list'))return;
  const ui=state.geoUi,api=window.regionDashboardTest;
  const records=[];
  for(const [key,kind] of [['events','event'],['leads','lead'],['customers','customer']]){
   if(ui.view!=='all'&&ui.view!==key)continue;
   for(const item of data[key]||[]){
    const location=api?.locationOf(item,kind,data.level)||'';
    if(ui.selected&&location?.name!==ui.selected)continue;
    records.push({item,kind,location,point:api?.pointOf(item,kind)});
   }
  }
  const q=String(ui.recordQuery||'').toLowerCase();
  const matched=records.filter(r=>!q||[pointTitle(r.item,r.kind),r.location?.name,r.point?.address].some(v=>String(v||'').toLowerCase().includes(q)));
  const limit=ui.recordLimit==='all'?matched.length:Number(ui.recordLimit||8),shown=matched.slice(0,limit);
  $('geo-record-title').textContent=`${names[ui.view]}记录明细`;
  $('geo-record-scope').textContent=`${$('geo-scope-label').textContent} · ${ui.selected||'全部地区'} · ${data.source==='all'?'全部来源':'当前渠道来源'}。所在地口径，非需求国家。`;
  $('geo-record-list').innerHTML=`<thead><tr><th>记录 / 日期</th><th>所在地</th><th>位置精度</th><th>查看</th></tr></thead><tbody>${shown.map(r=>{
   const precision=r.point?.precision,known=['building','address','exact'].includes(precision)&&r.point?.provider;
   const label=known?'地址定位':r.point?.coord?'区域近似 · 待核':'位置缺失 · 待补';
   return `<tr><td><strong>${safe(pointTitle(r.item,r.kind)||'未命名')}</strong><small>${safe(({event:'活动',lead:'线索',customer:'客户'})[r.kind])} · ${safe(dateOf(r.item,r.kind)||'日期待补')}</small></td><td>${safe(r.location?.name||'未标记')}</td><td><span class="module-state ${known?'good':'warn'}">${safe(label)}</span><small>${safe(r.point?.provider||'定位来源待核')}</small></td><td><button type="button" class="toolbtn small" data-module-record="${r.kind}" data-module-id="${safe(r.item.id)}">详情</button></td></tr>`;
  }).join('')||'<tr><td colspan="4">'+empty('此范围暂无记录；可清除地区或时间筛选。')+'</td></tr>'}</tbody>`;
  $('geo-record-count').innerHTML=`<span>显示 ${shown.length} / ${matched.length} 条原记录</span><label>搜索 <input id="geo-record-query" type="search" value="${safe(ui.recordQuery||'')}" placeholder="记录名称或所在地"></label><label>显示 <select id="geo-record-limit"><option value="8" ${limit===8?'selected':''}>8 条</option><option value="20" ${limit===20?'selected':''}>20 条</option><option value="all" ${ui.recordLimit==='all'?'selected':''}>全部</option></select></label>`;
  // Related events share date, source and selected geographical scope with the map.
  const related=(data.events||[]).filter(e=>!ui.selected||api?.locationOf(e,'event',data.level)?.name===ui.selected).sort((a,b)=>String(b.start_date||'').localeCompare(String(a.start_date||'')));
  $('geo-related-scope').textContent=`当前时间、渠道与地区 · ${related.length} 项（按日期倒序）`;
  $('geo-related-events').innerHTML=related.slice(0,6).map(e=>recordLink(e,'event',`${e.start_date||'日期待补'} · ${e.status||'状态待补'}`)).join('')||empty('此范围暂无已关联活动。');
  $('geo-record-all').disabled=!ui.selected;
  let attention=$('geo-attention');
  if(!attention){attention=document.createElement('div');attention.id='geo-attention';attention.className='module-attention';$('geo-detail').after(attention);}
  const points=records.map(r=>r.point),pending=points.filter(p=>!p?.coord||!['exact','address','building'].includes(p.precision)||!p.provider).length;
  attention.innerHTML=`<b>位置核验</b><p>当前 ${records.length} 条记录中，${pending} 条位置缺失、近似或来源待核。区域中心点用于分布观察，不能视为公司地址。</p>`;
 }
 function channelGroups(){
  const ui=channelManagerUi();if(!ui.selectedId||ui.selectedType==='issue')return [];
  const refs=channelReferenceDetails(ui.selectedType,ui.selectedId),scope=channelReferenceScope(ui.selectedType,ui.selectedId);
  const events=(state.data.event_library||[]).filter(e=>(e.channel_codes||[]).some(code=>scope.activityCodes.has(code)));
  return [['渠道执行 / 三级记录',refs.activities,'activity'],['市场活动库',events,'event'],['关联线索',refs.leads,'lead'],['关联客户',refs.customers,'customer']];
 }
 function channelSection(title,rows,kind,index,all=false){
  const sorted=rows.slice().sort((a,b)=>String(dateOf(b,kind)||b.date||'').localeCompare(String(dateOf(a,kind)||a.date||'')));
  return `<section class="channel-related-group"><div class="module-section-head"><h3>${safe(title)} <span>${rows.length}</span></h3>${rows.length>3&&!all?`<button class="toolbtn small" type="button" data-channel-related-all="${index}">查看全部</button>`:''}</div>${(all?sorted:sorted.slice(0,3)).map(row=>recordLink(row,kind,kind==='activity'?`${row.date||'日期待补'} · ${row.code}`:'')).join('')||empty('暂无此类关联')}</section>`;
 }
 function channels(){
  const host=$('chan-editor'),manager=host?.querySelector('.channel-manager');if(!manager)return;
  manager.classList.add('channel-profile-layout');manager.dataset.mobilePane=channelPane;
  const tree=manager.querySelector('.channel-tree-panel'),detail=manager.querySelector('.channel-detail-panel'),toolbar=host.querySelector('.channel-toolbar'),context=host.querySelector('.channel-context-bar');
  tree.querySelector('.channel-panel-head').after(toolbar);
  if(context)detail.querySelector('.channel-panel-head').after(context);
  let mobile=document.createElement('div');mobile.className='channel-mobile-panes';mobile.setAttribute('aria-label','渠道工作区');
  mobile.innerHTML=['tree','profile','related'].map((pane,i)=>`<button type="button" class="toolbtn ${channelPane===pane?'active':''}" data-channel-pane="${pane}">${['渠道树','渠道档案','关联记录'][i]}</button>`).join('');manager.before(mobile);
  const expand=document.createElement('div');expand.className='channel-tree-actions';expand.innerHTML='<button class="toolbtn small" type="button" data-channel-expand="true">展开全部</button><button class="toolbtn small" type="button" data-channel-expand="false">收起全部</button>';toolbar.after(expand);
  const groups=channelGroups(),aside=document.createElement('aside');aside.className='channel-related-panel';
  aside.innerHTML=`<div class="channel-panel-head"><span class="title">业务关联</span></div><p class="module-scope-note">${safe(detail.querySelector('.channel-title')?.textContent||'当前选中渠道')} · 累计引用（不使用首页日期筛选）。计数按原记录条数，渠道执行与市场活动库分开统计。</p>${groups.length?groups.map((g,i)=>channelSection(...g,i)).join(''):empty('选择有效渠道后查看关联；异常记录请在档案中处理。')}`;
  manager.append(aside);
  if(!canEdit()){
   const notice=document.createElement('div');notice.className='module-attention';notice.textContent='当前为只读权限，可查看档案和关联记录。';detail.prepend(notice);
   detail.querySelectorAll('input:not([readonly]),select,textarea,button:not([data-ch-ref-toggle]):not([data-ch-metric])').forEach(el=>el.disabled=true);
   tree.querySelectorAll('[data-add-t2],[data-add-t3],[data-add-t4],[data-toggle-t1-active],[data-del-t1]').forEach(el=>el.disabled=true);
  }
 }
 const moduleLabels={dashboard:'首页经营分析',exposure:'品牌曝光',event:'市场活动库',promotion:'渠道宣发',workbench:'智能导入'};
 const aiDisabled=new WeakMap();
 function aiPermissions(){if(!$('event-ai-drawer'))return;for(const el of $('event-ai-drawer').querySelectorAll('input,select,textarea,#event-ai-save,#event-ai-done,#ai-console-prompt-save')){if(!canEdit()){if(!aiDisabled.has(el))aiDisabled.set(el,el.disabled);el.disabled=true;}else if(aiDisabled.has(el)){el.disabled=aiDisabled.get(el);aiDisabled.delete(el);}}}
 let aiScope='dashboard',aiReturn='dash',suspendedImport=false;
 function aiRecords(){
  const d=state.data||{},meta=d.meta||{};
  if(aiScope==='dashboard')return (meta.dashboard_ai_analyses||[]).filter(x=>x.result).map(x=>({date:x.generated_at,title:'首页经营分析',scope:x.scope?.range_label||x.scope_key||'已保存统计范围',model:x.result?._meta?.model||'模型未记录',view:'dash'}));
  if(aiScope==='exposure')return (meta.exposure_ai_analyses||[]).filter(x=>x.result).map(x=>({date:x.generated_at,title:'品牌曝光分析',scope:`${x.month||''} · ${x.role||''} · ${x.week||'全部周'}`,model:x.result?._meta?.model||'模型未记录',view:'entry-exp'}));
  if(aiScope==='promotion')return (d.promotion_projects||[]).flatMap(p=>Object.values(p.ai_reports||{}).filter(x=>x.report&&x.generated_at).map(x=>({date:x.generated_at,title:p.name||p.title||p.id,scope:x.scope==='channel'?x.channel_label||'单渠道':'项目总结',model:x.model||'模型未记录',view:'promotion',project:p.id})));
  return [];
 }
 function renderAiRecords(){
  const rows=aiRecords().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));$('ai-console-record-count').textContent=`${moduleLabels[aiScope]} · ${rows.length} 条已保存分析`;
  $('ai-console-records').innerHTML=rows.slice(0,10).map((r,i)=>`<tr><td><b>${safe(r.title)}</b><small>${safe(r.scope)}</small></td><td>${safe(r.date||'时间未记录')}</td><td>${safe(r.model)}</td><td><span class="module-state good">已保存结果</span></td><td><button class="toolbtn small" type="button" data-ai-record-index="${i}">来源明细</button></td></tr>`).join('')||`<tr><td colspan="5">${empty(['event','workbench'].includes(aiScope)?'此模块尚无持久化执行历史。导入进度和测试结果在当前会话查看。':'此模块暂无已保存的分析结果。')}</td></tr>`;
  const c=window.eventAiImportTest?.readConfig('all')||{};
  $('ai-console-test-evidence').textContent=`主连接最近验证：${c.verifiedAt||'未测试'}；备用连接：${c.fallbackVerifiedAt||'未测试'}。仅验证模型列表，不证明业务分析正确。`;
 }
 function aiScopeChanged(scope){
  if(!$('ai-console-workspace'))return;
  aiScope=scope==='connection'?aiScope:scope;
  for(const pane of document.querySelectorAll('[data-ai-config-pane]'))pane.classList.toggle('active',pane.dataset.aiConfigPane==='connection'||pane.dataset.aiConfigPane===aiScope);
  for(const button of $('event-ai-scope-tabs').querySelectorAll('[data-ai-config-scope]')){const selected=button.dataset.aiConfigScope===aiScope;button.classList.toggle('active',selected);button.setAttribute('aria-selected',String(selected));}
  document.querySelectorAll('[data-ai-prompt-pane]').forEach(pane=>pane.hidden=pane.dataset.aiPromptPane!==aiScope);
  $('ai-console-context').textContent=moduleLabels[aiScope];
  $('ai-console-prompt-save').hidden=!['dashboard','exposure','promotion'].includes(aiScope);
  $('ai-console-prompt-fixed').hidden=['dashboard','exposure','promotion'].includes(aiScope);
  $('ai-console-prompt-fixed').innerHTML=empty(aiScope==='event'?'活动库解析与联网搜索使用原有内置约束：保留来源，缺失字段待核，识别后人工校对。当前没有独立可编辑提示词。':'智能导入沿用原有识别、去重、低置信度校验与人工确认流程。当前没有独立可编辑提示词。');
  $('event-ai-key').type=$('event-ai-fallback-key').type='password';$('event-ai-key-toggle').textContent=$('event-ai-fallback-key-toggle').textContent='显示';
  renderAiRecords();
 }
 function mountAi(){
  const drawer=$('event-ai-drawer'),root=$('ai-console-root');if(!drawer||!root)return;
  root.innerHTML='<div class="module-page-head"><div><h2>AI控制台</h2><p>按模块配置连接、模型与提示词；每次业务分析继续使用原有数据依据。</p></div><button class="btn" id="ai-console-import" type="button">智能导入资料</button></div>';
  root.append(drawer);root.querySelector('.module-page-head').append($('event-ai-config-close'));drawer.classList.add('ai-console-embedded');
  const body=drawer.querySelector('.event-ai-drawer-body');
  const layout=document.createElement('div');layout.id='ai-console-workspace';layout.className='ai-console-layout';
  layout.innerHTML='<aside class="ai-console-modules"><h3>业务模块</h3></aside><section class="module-panel ai-console-config"><div class="module-panel-head"><div><h3>连接与模型配置</h3><p>共用连接 · <span id="ai-console-context"></span></p></div></div></section><section class="module-panel ai-console-prompts"><div class="module-panel-head"><div><h3>模块提示词</h3><p>与左侧所选模块一致</p></div></div><div id="ai-console-prompt-fixed"></div><button type="button" class="btn" id="ai-console-prompt-save">保存提示词</button><p id="ai-console-prompt-feedback" role="status"></p></section>';
  body.prepend(layout);const nav=layout.querySelector('.ai-console-modules'),config=layout.querySelector('.ai-console-config'),prompts=layout.querySelector('.ai-console-prompts');
  nav.append($('event-ai-scope-tabs'));
  $('event-ai-scope-tabs').querySelector('[data-ai-config-scope="connection"]').hidden=true;
  $('event-ai-scope-tabs').querySelector('[data-ai-config-scope="workbench"]').textContent='智能导入';
  // Keep original readiness nodes, reuse them as labels in the sole module selector.
  for(const button of nav.querySelectorAll('[data-ai-config-scope]')){
   const readiness=$(`event-ai-${button.dataset.aiConfigScope}-ready`);if(readiness)button.append(readiness);
  }
  body.querySelector('.event-ai-module-summary').hidden=true;body.querySelector('.event-ai-promotion-shortcut').hidden=true;
  for(const pane of body.querySelectorAll('[data-ai-config-pane]')){
   const promptPane=document.createElement('div');promptPane.dataset.aiPromptPane=pane.dataset.aiConfigPane;
   for(const textarea of pane.querySelectorAll('textarea')){const fld=textarea.closest('.fld');if(fld)promptPane.append(fld);}
   if(promptPane.children.length){prompts.insertBefore(promptPane,$('ai-console-prompt-save'));}
   config.append(pane);
  }
  const fallback=config.querySelector('.event-ai-connection-group.fallback');const advanced=document.createElement('details');advanced.className='ai-console-advanced';advanced.innerHTML='<summary>备用连接与模型目录</summary>';fallback.before(advanced);advanced.append(fallback,$('event-ai-model-catalog'));
  const reset=$('event-ai-promotion-reset-prompts');if(reset)prompts.querySelector('[data-ai-prompt-pane="promotion"]').append(reset);
  config.append($('event-ai-cloud-tools'),body.querySelector('.event-ai-drawer-actions'),$('event-ai-security'));config.querySelector('.module-panel-head').append($('event-ai-save'));
  $('event-ai-save').classList.add('btn');$('event-ai-save').onclick=()=>canEdit()&&window.eventAiImportTest.saveConfigFromForm({part:'configuration',scope:aiScope});
  $('event-ai-done').textContent='保存全部并返回';$('event-ai-done').onclick=()=>canEdit()&&window.eventAiImportTest.saveConfigFromForm({closeAfter:true});
  $('event-ai-config-close').textContent='返回';$('event-ai-config-close').onclick=()=>window.DashboardAIConsole.dismiss();
  $('ai-console-prompt-save').onclick=async()=>{const button=$('ai-console-prompt-save');if(!canEdit())return;button.disabled=true;try{const ok=await window.eventAiImportTest.saveConfigFromForm({part:'prompts',scope:aiScope});$('ai-console-prompt-feedback').textContent=ok?'提示词已保存；连接配置请单独保存。':'提示词保存失败，请查看配置区提示。';}finally{button.disabled=!canEdit();}};
  $('ai-console-import').onclick=()=>window.DashboardAiImport.open('lead');
  const records=document.createElement('section');records.className='module-panel ai-console-history';records.innerHTML='<div class="module-panel-head"><div><h3>已保存分析与测试依据</h3><p id="ai-console-record-count"></p></div></div><p class="module-scope-note" id="ai-console-test-evidence"></p><div class="scroll"><table><thead><tr><th>分析 / 范围</th><th>生成时间</th><th>模型</th><th>状态</th><th>操作</th></tr></thead><tbody id="ai-console-records"></tbody></table></div><p class="module-scope-note">这里展示原模块保存的分析，不是统一执行日志；没有完整调用历史、费用记录或历史连接测试流水。</p>';body.append(records);
  $('ai-workbench-open').dataset.baseUiLabel='AI控制台';$('ai-workbench-open').dataset.view='ai-console';$('ai-workbench-open').onclick=()=>window.eventAiImportTest.openConfig(aiScope);
  new MutationObserver(renderAiRecords).observe($('event-ai-status'),{childList:true,characterData:true,subtree:true});
  aiScopeChanged(aiScope);
 }
 window.DashboardAIConsole={
  scope:aiScopeChanged,
  present(scope){const active=document.querySelector('.view.active')?.id.replace('view-','');if(active&&active!=='ai-console')aiReturn=active;suspendedImport=$('ai-import-modal')?.classList.contains('show');if(suspendedImport){$('ai-import-modal').classList.remove('show');$('ai-import-modal').setAttribute('aria-hidden','true');document.body.classList.remove('ai-import-open');}showView('ai-console');window.eventAiImportTest.setConfigScope(scope==='connection'?aiScope:scope);},
  dismiss(){showView(aiReturn||'dash');if(suspendedImport){$('ai-import-modal').classList.add('show');$('ai-import-modal').setAttribute('aria-hidden','false');document.body.classList.add('ai-import-open');suspendedImport=false;}},
  saved(part,scope){if(part==='prompts')$('ai-console-prompt-feedback').textContent=`${moduleLabels[scope]}提示词已保存。`;renderAiRecords();}
 };
 window.DashboardModuleWorkspaces={region,channels};
 document.addEventListener('click',event=>{
  const record=event.target.closest('[data-module-record]');if(record){openRecord(record.dataset.moduleRecord,record.dataset.moduleId,record);return;}
  const pane=event.target.closest('[data-channel-pane]');if(pane){channelPane=pane.dataset.channelPane;$('chan-editor').querySelector('.channel-manager').dataset.mobilePane=channelPane;pane.parentNode.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b===pane));return;}
  const selected=event.target.closest('[data-ch-select]');if(selected&&matchMedia('(max-width:680px)').matches){channelPane='profile';requestAnimationFrame(()=>{const m=$('chan-editor').querySelector('.channel-manager');if(m)m.dataset.mobilePane=channelPane;$('chan-editor').querySelectorAll('[data-channel-pane]').forEach(b=>b.classList.toggle('active',b.dataset.channelPane===channelPane));});}
  const expand=event.target.closest('[data-channel-expand]');if(expand){const opened=expand.dataset.channelExpand==='true';state.data.channels.tier1.forEach(t=>channelManagerUi().collapsed[t.id]=!opened);renderChannelEditor();return;}
  const all=event.target.closest('[data-channel-related-all]');if(all){const group=channelGroups()[Number(all.dataset.channelRelatedAll)];if(group)all.closest('.channel-related-group').outerHTML=channelSection(...group,Number(all.dataset.channelRelatedAll),true);return;}
  const analysis=event.target.closest('[data-ai-record-index]');if(analysis){const row=aiRecords().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')))[Number(analysis.dataset.aiRecordIndex)];if(row){showView(row.view);if(row.project)window.DashboardPromotion?.open?.(row.project);}return;}
  if(event.target.closest('[data-geo-view-list]')){$('geo-record-title').scrollIntoView({behavior:'smooth',block:'start'});return;}
  if(event.target.closest('#geo-record-all')){state.geoUi.selected='';window.regionDashboardTest.render();}
 });
 document.addEventListener('input',event=>{if(event.target.id==='geo-record-query'){const caret=event.target.selectionStart;state.geoUi.recordQuery=event.target.value;region(window.regionDashboardTest.dataset());$('geo-record-query').focus({preventScroll:true});$('geo-record-query').setSelectionRange(caret,caret);}});
 document.addEventListener('change',event=>{if(event.target.id==='geo-record-limit'){state.geoUi.recordLimit=event.target.value;region(window.regionDashboardTest.dataset());}});
 document.addEventListener('dashboard:view-change',event=>{
  if(event.detail.view==='ai-console'){aiScopeChanged(aiScope);aiPermissions();}
 });
 mountAi();channels();if(window.regionDashboardTest)region(window.regionDashboardTest.dataset());
})();
