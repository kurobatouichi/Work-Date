(function(){
 'use strict';
 const $=id=>document.getElementById(id),esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const ui={page:0,signature:'',viewing:null,trigger:null,scroll:null,ready:false};
 const media=matchMedia('(min-width:1181px)');
 const canEdit=()=>!window.DASHBOARD_SNAPSHOT&&(!window.DASHBOARD_CLOUD||!!window.DashboardAccess?.can('edit_dashboard'));
 function record(id){return state.data?.leads?.find(row=>String(row.id)===String(id));}
 function cell(row,index){return row.querySelector(`[data-col-origin="${index}"]`);}
 function setup(){
  if(ui.ready||!$('lead-list')||!state.data)return;
  const page=$('view-entry-lead'),list=$('lead-list').closest('.entry-table-workspace');if(!list)return;
  ui.ready=true;page.classList.add('lead-list-pilot');list.classList.add('lead-data-surface');
  const hero=page.querySelector('.apple-section-hero'),actions=hero.querySelector('.apple-section-actions');
  const title=hero.querySelector('h2'),count=document.createElement('span');count.id='lead-pilot-count';count.className='lead-pilot-count';title.after(count);
  const buttons=document.createElement('div');buttons.className='lead-pilot-actions';buttons.innerHTML='<button type="button" class="toolbtn" data-lead-pilot-import>导入</button><button type="button" class="btn" data-lead-pilot-new>新增线索</button>';actions.append(buttons);
  const description=hero.querySelector('.apple-section-copy>p');if(description)description.textContent='查看线索、筛选来源与状态，按需打开详情继续跟进。';
  const stats=document.createElement('section');stats.id='lead-pilot-stats';stats.className='lead-pilot-stats';stats.setAttribute('aria-label','当前筛选线索摘要');list.prepend(stats);
  const switcher=list.querySelector('.studio-view-switch');if(switcher){stats.after(switcher);switcher.insertAdjacentHTML('beforeend','<button type="button" data-lead-pilot-summary>渠道汇总</button>');}
  const toolbar=list.querySelector('.listtools'),status=$('lf-status').closest('.fld');toolbar.insertBefore(status,toolbar.querySelector('.entry-list-more-toggle'));
  const columnButton=document.createElement('button');columnButton.className='toolbtn';columnButton.type='button';columnButton.dataset.leadPilotColumns='';columnButton.textContent='列设置';toolbar.insertBefore(columnButton,toolbar.querySelector('.entry-list-more-toggle'));
  const exportButton=list.querySelector('[data-export-table="lead-list"]');if(exportButton)toolbar.insertBefore(exportButton,toolbar.querySelector('.entry-list-more-toggle'));
  const rowsField=$('lf-rows').closest('.fld');rowsField.querySelector('label').textContent='每页条数';
  const footer=document.createElement('footer');footer.id='lead-pilot-pagination';footer.className='lead-pilot-pagination';list.append(footer);footer.append(rowsField);
  const body=document.createElement('div');body.className='lead-pilot-body';list.before(body);body.append(list);
  const pane=document.createElement('aside');pane.id='lead-pilot-detail';pane.hidden=true;pane.className='lead-pilot-detail';body.append(pane);
  document.addEventListener('click',onClick);
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&ui.viewing)close();});
  document.addEventListener('change',event=>{if(event.target===$('lf-rows')){ui.page=0;refresh();}if(event.target.matches('[data-bulk-row="lead"],[data-bulk-all="lead"]'))requestAnimationFrame(refresh);});
  document.addEventListener('dashboard:workspace-change',()=>{if(page.dataset.entryWorkspaceMode!=='list')close(false);});
  document.addEventListener('dashboard:view-change',()=>{if(!page.classList.contains('active'))close(false);});
  media.addEventListener('change',()=>{if(ui.viewing)renderDetail();});
 }
 function applyDefaultColumns(){
  const cfg=state.columnUi?.['lead-list'];
  if(cfg&&(cfg.pilotPreset||cfg.order?.some((value,index)=>Number(value)!==index)||Object.keys(cfg.hidden||{}).length))return;
  const visible=new Set([0,1,6,4,14,17,2,19]);
  state.columnUi=state.columnUi||{};state.columnUi['lead-list']={hidden:Object.fromEntries(Array.from({length:20},(_,i)=>[i,!visible.has(i)])),order:[0,1,6,4,14,17,2,19,3,5,7,8,9,10,11,12,13,15,16,18],pilotPreset:true};
  // Only the existing column preference owns this display preset. No business collection or storage is created.
  enhanceColumnVisibility('lead-list');applyColumnVisibility('lead-list');
 }
 function refresh(){
  if(typeof state==='undefined'||!state.data)return;setup();if(!ui.ready)return;
  document.querySelectorAll('[data-lead-pilot-new],[data-lead-pilot-import]').forEach(button=>button.disabled=!canEdit());
  const table=$('lead-list'),list=table.closest('.lead-data-surface');
  applyDefaultColumns();const rows=[...table.querySelectorAll('tbody tr[data-lead-row]')],ids=rows.map(row=>row.dataset.leadRow),signature=ids.join('|');
  if(signature!==ui.signature){ui.page=0;ui.signature=signature;}
  const size=state.listUi.lead.rows==='all'?Math.max(1,rows.length):Math.max(1,Number(state.listUi.lead.rows)||6),pages=Math.max(1,Math.ceil(rows.length/size));ui.page=Math.max(0,Math.min(ui.page,pages-1));
  const cardMode=window.DashboardStudio?.mode('lead')==='cards';
  for(const [index,row] of rows.entries()){
   const value=record(row.dataset.leadRow);if(!value)continue;
   row.hidden=!cardMode&&(index<ui.page*size||index>=(ui.page+1)*size);row.dataset.leadPageHidden=String(row.hidden);
   row.title='查看线索详情';row.classList.toggle('lead-viewing-row',value.id===ui.viewing);row.setAttribute('aria-current',value.id===ui.viewing?'true':'false');row.classList.toggle('lead-bulk-row',bulkSelection.lead.has(value.id));
   const company=cell(row,6);if(company&&!company.querySelector('.lead-company-main'))company.innerHTML=`<span class="lead-company-main">${esc(value.company||'未填写公司')}</span><small class="lead-company-contact" data-export-ignore>${esc(value.contact||'联系人未填写')}</small>`;
   const status=cell(row,17);if(status&&!status.querySelector('.lead-status-dot'))status.innerHTML=`<span class="lead-status-text lead-status-${esc(value.status||'new')}"><i class="lead-status-dot" aria-hidden="true"></i>${esc(leadStatusLabel(value.status))}</span>`;
   const actions=cell(row,19)?.querySelector('.row-actions');if(actions&&!actions.querySelector('details')){const menu=document.createElement('details');menu.className='lead-row-menu';menu.innerHTML='<summary aria-label="线索操作">•••</summary>';const options=document.createElement('div');options.className='lead-row-menu-options';while(actions.firstChild)options.append(actions.firstChild);menu.append(options);actions.append(menu);}
  }
  const header=table.querySelector('th[data-col-origin="6"]');if(header){const span=header.querySelector('.th-label');if(span&&span.textContent!=='公司与联系人')span.textContent='公司与联系人';else if(!header.dataset.pilotCompany){header.childNodes.forEach(n=>{if(n.nodeType===3)n.textContent=n.textContent.replace('公司','公司与联系人');});header.dataset.pilotCompany='1';}}
  list.classList.toggle('lead-table-mode',!cardMode);
  const wrap=table.closest('.data-scroll');wrap.style.maxHeight='';wrap.classList.remove('is-row-limited');
  const footer=$('lead-pilot-pagination');footer.hidden=cardMode;footer.classList.toggle('is-card-footer',cardMode);
  let summary=footer.querySelector('.lead-page-controls');if(!summary){summary=document.createElement('div');summary.className='lead-page-controls';footer.prepend(summary);}
  summary.innerHTML=`<span>显示 ${rows.length?ui.page*size+1:0}–${Math.min(rows.length,(ui.page+1)*size)} 条，共 ${rows.length} 条筛选结果</span><button type="button" class="toolbtn" data-lead-pilot-page="-1" ${!ui.page?'disabled':''}>上一页</button><b>${ui.page+1} / ${pages}</b><button type="button" class="toolbtn" data-lead-pilot-page="1" ${ui.page>=pages-1?'disabled':''}>下一页</button>`;
  const values=ids.map(record).filter(Boolean);$('lead-pilot-count').textContent=`${state.data.leads.length} 条`;
  $('lead-pilot-stats').innerHTML=[['筛选结果',values.length],['待跟进',values.filter(r=>['new','contacted'].includes(r.status)).length],['有效线索',values.filter(leadCountsAsValid).length],['商机',values.filter(leadIsOpportunity).length]].map(([label,count])=>`<span>${label}<b>${count}</b></span>`).join('');
  applyTableFreeze('lead-list',state.listUi.lead.freeze);
  if(ui.viewing&&!record(ui.viewing))close(false);else if(ui.viewing)renderDetail();
 }
 function detailMarkup(value){
  const m=maps(),context=leadChannelContext(value,m),linked=leadLinkedCustomer(value,{auto:true});
  const fields=[['来源渠道',[context.tier1?.name,context.tier2?.name,context.activity?.name].filter(Boolean).join(' / ')],['联系人',value.contact],['联系方式',[value.phone,value.wechat,value.email].filter(Boolean).join(' / ')],['官网',value.website],['类型',value.type],['客户画像',value.customer_profile],['服务市场',leadCountryText(value)],['需求业务',leadDemandText(value)],['录入日期',value.date],['等级',value.level],['跟进人',value.owner],['商机标记',value.is_opportunity?'是':'否'],['关联客户',linked?.short||linked?.name],['所在地',[value.location_country,value.location_province,value.location_city,value.location_district,value.location_address].filter(Boolean).join(' ')]];
  return `<header><h3 id="lead-pilot-detail-title">线索详情</h3><button type="button" class="toolbtn" data-lead-pilot-close aria-label="关闭线索详情">关闭</button></header><div class="lead-detail-content"><div class="lead-detail-identity"><span aria-hidden="true">${esc((value.company||value.contact||'?').slice(0,1))}</span><div><h4>${esc(value.company||value.contact||value.id)}</h4><p class="lead-status-text lead-status-${esc(value.status||'new')}"><i class="lead-status-dot" aria-hidden="true"></i>${esc(leadStatusLabel(value.status))}</p></div></div><h4>基本信息</h4><dl>${fields.map(([label,v])=>`<dt>${label}</dt><dd>${esc(v||'未填写')}</dd>`).join('')}</dl><h4>备注</h4><p class="lead-detail-note">${esc(value.note||'未填写')}</p><small>记录 ID：${esc(value.id)}</small></div><footer>${canEdit()?'<button type="button" class="btn" data-lead-pilot-edit>编辑线索</button>':'<span>只读权限</span>'}</footer>`;
 }
 function renderDetail(){
  const value=record(ui.viewing);if(!value)return;
  const body=$('lead-pilot-detail').parentElement,pane=$('lead-pilot-detail'),mask=$('lead-pilot-drawer');
  const desktop=media.matches;
  body.classList.toggle('has-lead-detail',desktop);
  if(desktop){if(mask){mask.classList.remove('show');mask.replaceChildren();}pane.hidden=false;pane.setAttribute('aria-labelledby','lead-pilot-detail-title');pane.innerHTML=detailMarkup(value);}
  else{pane.hidden=true;pane.replaceChildren();let drawer=mask;if(!drawer){drawer=document.createElement('div');drawer.id='lead-pilot-drawer';drawer.className='modal-mask lead-pilot-drawer';document.body.append(drawer);}drawer.innerHTML=`<section class="modal lead-pilot-detail" role="dialog" aria-modal="true" aria-labelledby="lead-pilot-detail-title">${detailMarkup(value)}</section>`;drawer.classList.add('show');}
 }
 function open(id,trigger){if(!record(id))return;setup();ui.viewing=String(id);ui.trigger=trigger||document.activeElement;const wrap=$('lead-list').closest('.data-scroll');ui.scroll={left:wrap.scrollLeft,top:wrap.scrollTop,window:scrollY};renderDetail();$('lead-list').querySelectorAll('[data-lead-row]').forEach(row=>{const current=row.dataset.leadRow===ui.viewing;row.classList.toggle('lead-viewing-row',current);row.setAttribute('aria-current',String(current));});requestAnimationFrame(()=>{const host=media.matches?$('lead-pilot-detail'):$('lead-pilot-drawer');host.querySelector('[data-lead-pilot-close]')?.focus({preventScroll:true});});}
 function close(focus=true){if(!ui.viewing)return;const source=ui.trigger,position=ui.scroll;ui.viewing=null;ui.trigger=null;$('lead-pilot-detail').hidden=true;$('lead-pilot-detail').replaceChildren();$('lead-pilot-detail').parentElement.classList.remove('has-lead-detail');$('lead-pilot-drawer')?.classList.remove('show');$('lead-list').querySelectorAll('.lead-viewing-row').forEach(row=>{row.classList.remove('lead-viewing-row');row.setAttribute('aria-current','false');});requestAnimationFrame(()=>requestAnimationFrame(()=>{if(position){const wrap=$('lead-list').closest('.data-scroll');wrap.scrollLeft=position.left;wrap.scrollTop=position.top;scrollTo({top:position.window,behavior:'instant'});}if(focus){const replacement=source?.isConnected?source:$('lead-list').querySelector(`tr[data-lead-row="${CSS.escape(source?.dataset?.leadRow||'')}"]`);replacement?.focus({preventScroll:true});}}));}
 function onClick(event){
  if(event.target.closest('[data-lead-pilot-close]')||event.target===$('lead-pilot-drawer'))return close();
  if(event.target.closest('[data-lead-pilot-edit]')){const id=ui.viewing;close(false);if(canEdit())editLead(id);return;}
  if(event.target.closest('[data-lead-pilot-new]')){close(false);clearLeadForm();setEntryWorkspaceMode('entry-lead','editor',{focus:true});return;}
  if(event.target.closest('[data-lead-pilot-import]')){$('lead-import').click();return;}
  if(event.target.closest('[data-lead-pilot-summary]')){close(false);setEntryWorkspaceMode('entry-lead','summary',{focus:true});return;}
  if(event.target.closest('[data-lead-pilot-columns]')){$('lead-list').querySelector('[data-col-menu]').click();return;}
  const pager=event.target.closest('[data-lead-pilot-page]');if(pager){ui.page+=Number(pager.dataset.leadPilotPage);refresh();$('lead-list').closest('.data-scroll').scrollTop=0;return;}
 }
 window.DashboardLeadList={refresh,open,close,paginate:refresh,current:()=>ui.viewing};
 // Boot after the existing Studio attaches list/card controls.
 requestAnimationFrame(()=>{setup();refresh();});
})();
