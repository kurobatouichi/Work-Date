(function(){
  'use strict';
  const configs=[
    {kind:'lead',view:'entry-lead',table:'lead-list',collection:'leads',rowKey:'leadRow',label:'线索',filter:'lf'},
    {kind:'customer',view:'entry-cust',table:'cust-list',collection:'customers',rowKey:'custRow',label:'客户',filter:'cf'}
  ];
  const preferencesKey='market-record-presentation-v1';
  const escape=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  let preferences={};
  try{const saved=JSON.parse(localStorage.getItem(preferencesKey)||'{}');if(saved&&typeof saved==='object'&&!Array.isArray(saved))preferences=saved;}catch{}
  const sessions=new Map();
  let scheduled=false,detailSource=null,returnFocus=null;
  const activeView=()=>document.querySelector('.view.active')?.id.slice(5);
  const canEdit=()=>!window.DASHBOARD_SNAPSHOT&&(!window.DASHBOARD_CLOUD||!!window.DashboardAccess?.can('edit_dashboard'));
  const mode=config=>preferences[config.kind]==='table'?'table':'cards';
  function savePreferences(){try{localStorage.setItem(preferencesKey,JSON.stringify(preferences));}catch{/* Presentation remains usable without storage. */}}
  function resolveRecord(config,id){return state.data?.[config.collection]?.find(row=>String(row.id)===String(id));}
  function recordMarkup(config,row){
    const isLead=config.kind==='lead',title=isLead?(row.company||row.contact||'未填写公司'):(row.short||row.name||'未填写客户');
    const id=String(row.id),m=maps();
    const context=isLead?leadChannelContext(row,m):null;
    const channel=isLead?[context.tier1?.name,context.tier2?.name,context.activity?.name].filter(Boolean).join(' / '):[m.t1[tier1OfTier2(row.tier2_id)]?.name,m.t2[row.tier2_id]?.name].filter(Boolean).join(' / ');
    const status=isLead?leadStatusLabel(row.status):row.sign_date?'已签约':'签约待核';
    const good=isLead?['converted','valid'].includes(row.status):!!row.sign_date;
    const products=isLead?leadDemandText(row):(row.product||[]).join(' · ');
    const country=isLead?leadCountryText(row):[row.product_continent,row.product_country].filter(Boolean).join(' · ');
    const contact=isLead?[row.contact,row.phone||row.wechat||row.email].filter(Boolean).join(' · '):[row.contact,row.contact_info].filter(Boolean).join(' · ');
    const selected=bulkSelection[config.kind].has(row.id);
    return `<article class="studio-record${selected?' is-selected':''}" data-studio-record="${escape(id)}" data-studio-kind="${config.kind}">
      <div class="studio-record-top"><div><span class="studio-record-mark" aria-hidden="true">${escape(title.slice(0,1))}</span><span class="studio-status">${escape(isLead?(row.level?`${row.level}级`:'未评级'):'客户档案')}</span></div><div>${isLead&&canEdit()?leadStarButtonHtml(row):''}${bulkCheckHtml({label:`选择${config.label} ${title}`,kind:config.kind,value:id,checked:selected})}</div></div>
      <h3>${escape(title)}</h3><p class="studio-record-meta">${escape(isLead?(row.date||'录入日期待补充'):(row.sign_date||'签约日期待补充'))}${!isLead&&row.short&&row.name?' · '+escape(row.name):''}</p>
      <dl><dt>来源渠道</dt><dd>${escape(channel||'待关联')}</dd><dt>产品需求</dt><dd>${escape(products||'待补充')}</dd><dt>服务市场</dt><dd>${escape(country||'待补充')}</dd><dt>联系人</dt><dd>${escape(contact||'待补充')}</dd></dl>
      <div class="studio-record-foot"><span class="studio-status ${good?'good':'active'}">${escape(status)}</span><span class="studio-record-meta" style="margin:0">${escape(row.owner||'未分配')}</span><button type="button" data-studio-detail="${escape(id)}" data-studio-kind="${config.kind}" aria-label="查看${escape(title)}详情">查看详情 ↗</button></div>
    </article>`;
  }
  function setup(config){
    const table=document.getElementById(config.table),workspace=table?.closest('.card');
    if(!workspace||sessions.has(config.kind))return;
    workspace.classList.add('entry-table-workspace');
    const head=workspace.querySelector('.hd');
    const switcher=document.createElement('div');switcher.className='studio-view-switch';switcher.setAttribute('role','group');switcher.setAttribute('aria-label',`${config.label}呈现方式`);
    switcher.innerHTML=['cards','table'].map(value=>`<button type="button" data-studio-mode="${value}" data-studio-kind="${config.kind}" aria-pressed="false">${value==='cards'?'卡片':'表格'}</button>`).join('');
    head.insertBefore(switcher,head.querySelector('.scroll-actions'));
    const records=document.createElement('section');records.className='studio-records';records.id=`studio-${config.kind}-cards`;records.setAttribute('aria-label',`${config.label}卡片列表`);
    workspace.appendChild(records);
    const summary=document.createElement('div');summary.className='studio-summary';summary.id=`studio-${config.kind}-summary`;summary.setAttribute('role','status');workspace.appendChild(summary);
    const session={config,workspace,table,records,summary,page:0,signature:''};sessions.set(config.kind,session);
    const observer=new MutationObserver(()=>schedule());observer.observe(table,{childList:true,subtree:true});session.observer=observer;
  }
  function render(session){
    const {config,workspace,table,records,summary}=session;
    // The canonical table owns filtering and sorting; presentation consumes its IDs.
    const ids=[...table.querySelectorAll(`tbody tr[data-${config.kind==='lead'?'lead':'cust'}-row]`)].map(row=>row.dataset[config.rowKey]);
    const signature=ids.join('|');if(session.signature!==signature){session.page=0;session.signature=signature;}
    const lookup=new Map((state.data[config.collection]||[]).map(row=>[String(row.id),row]));
    const rows=ids.map(id=>lookup.get(id)).filter(Boolean),cardMode=mode(config)==='cards';
    workspace.dataset.studioMode=cardMode?'cards':'table';workspace.classList.toggle('studio-card-mode',cardMode&&rows.length>0);
    workspace.querySelectorAll('[data-studio-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.studioMode===(cardMode?'cards':'table'))));
    records.hidden=!cardMode||!rows.length;summary.hidden=!rows.length;
    if(!rows.length){records.replaceChildren();summary.replaceChildren();return;}
    const selected=rows.filter(row=>bulkSelection[config.kind].has(row.id)).length;
    summary.innerHTML=`<span>当前筛选<b>${rows.length.toLocaleString('zh-CN')} 条</b></span><span>已选择<b>${selected} 条</b></span>${config.kind==='lead'?`<span>A级线索<b>${rows.filter(row=>row.level==='A').length}</b></span><span>关联客户<b>${rows.filter(row=>!!leadLinkedCustomer(row,{auto:true})).length}</b></span>`:`<span>已填写产品<b>${rows.filter(row=>(row.product||[]).length).length}</b></span>`}`;
    if(!cardMode)return;
    const requested=state.listUi[config.kind]?.rows;
    const size=requested==='all'?24:Math.max(1,Math.min(48,Number(requested)||6));
    const pages=Math.ceil(rows.length/size);session.page=Math.max(0,Math.min(session.page,pages-1));
    const visible=rows.slice(session.page*size,(session.page+1)*size);
    records.innerHTML=`<div class="studio-record-grid">${visible.map(row=>recordMarkup(config,row)).join('')}</div><div class="studio-pagination"><span>第 ${session.page*size+1}–${Math.min(rows.length,(session.page+1)*size)} 条 · 共 ${rows.length} 条</span><button class="toolbtn" type="button" data-studio-page="-1" data-studio-kind="${config.kind}" ${session.page===0?'disabled':''}>上一页</button><span>${session.page+1} / ${pages}</span><button class="toolbtn" type="button" data-studio-page="1" data-studio-kind="${config.kind}" ${session.page===pages-1?'disabled':''}>下一页</button></div>`;
  }
  function refresh(){
    scheduled=false;if(typeof state==='undefined'||!state.data)return;
    configs.forEach(setup);
    for(const session of sessions.values())if(session.config.view===activeView())render(session);
    if(activeView()==='entry-lead')window.DashboardLeadList?.refresh();
    window.DashboardDataLists?.refresh();
  }
  function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(refresh);}
  function closeDetail(){
    document.getElementById('studio-detail-mask')?.classList.remove('show');detailSource=null;
    const target=returnFocus;returnFocus=null;
    // The shared dialog manager restores background interactivity on the next frame.
    requestAnimationFrame(()=>requestAnimationFrame(()=>{if(target?.isConnected&&!target.closest('[inert]'))target.focus({preventScroll:true});}));
  }
  function openDetail(config,id,trigger){
    const row=resolveRecord(config,id);if(!row)return;
    let mask=document.getElementById('studio-detail-mask');
    if(!mask){mask=document.createElement('div');mask.id='studio-detail-mask';mask.className='modal-mask studio-detail-mask';document.body.appendChild(mask);}
    const isLead=config.kind==='lead',m=maps(),context=isLead?leadChannelContext(row,m):null;
    const source=isLead?[context.tier1?.name,context.tier2?.name,context.activity?.name].filter(Boolean).join(' / '):customerChannelBadgesHtml(row);
    const linked=isLead?leadLinkedCustomer(row,{auto:true}):null;
    const fields=isLead?[
      ['录入日期',row.date],['来源渠道',source],['联系人',row.contact],['联系方式',[row.phone,row.wechat,row.email].filter(Boolean).join(' / ')],['官网',row.website],['客户类型',row.type],['客户画像',row.customer_profile],['需求国家',leadCountryText(row)],['产品需求',leadDemandText(row)],['等级',row.level],['跟进状态',leadStatusLabel(row.status)],['跟进人',row.owner],['商机',row.is_opportunity?'是':'否'],['关联客户',linked?.short||linked?.name||'未关联'],['备注',row.note]
    ]:[['签约日期',row.sign_date],['联系人',row.contact],['联系方式',row.contact_info],['服务市场',[row.product_continent,row.product_country].filter(Boolean).join(' · ')],['产品服务',(row.product||[]).join(' · ')],['负责人',row.owner],['所在地',[row.location_country,row.location_province,row.location_city,row.location_district,row.location_address].filter(Boolean).join(' ')],['关联活动',(row.activity_codes||[]).map(code=>m.act[code]?.name||code).join(' / ')],['备注',row.note]];
    returnFocus=trigger;detailSource={kind:config.kind,id};
    mask.innerHTML=`<div class="modal studio-detail" role="dialog" aria-modal="true" aria-labelledby="studio-detail-title" tabindex="-1"><div class="hd"><b id="studio-detail-title">${config.label}详情</b><span class="grow"></span><button class="toolbtn" type="button" data-studio-close id="studio-detail-close" aria-label="关闭详情">关闭</button></div><div class="studio-detail-body"><h3>${escape(isLead?(row.company||row.contact||row.id):row.name)}</h3><dl>${fields.map(([label,value])=>`<dt>${escape(label)}</dt><dd>${escape(value||'未填写')}</dd>`).join('')}</dl>${!isLead?`<h4>来源渠道</h4><p>${source}</p>`:''}</div>${canEdit()?`<footer><button class="btn" type="button" data-studio-edit>编辑${config.label}</button></footer>`:''}</div>`;
    mask.classList.add('show');document.getElementById('studio-detail-close')?.focus();
  }
  document.addEventListener('click',event=>{
    const switcher=event.target.closest('button[data-studio-mode]');
    if(switcher){
      const session=sessions.get(switcher.dataset.studioKind);if(!session)return;
      preferences[session.config.kind]=switcher.dataset.studioMode;savePreferences();render(session);
      // Recalculate sticky dimensions after making the native table measurable again.
      if(mode(session.config)==='table')requestAnimationFrame(()=>finishTable(session.config.table,state.listUi[session.config.kind]?.freeze));
      return;
    }
    const pager=event.target.closest('[data-studio-page]');
    if(pager){const session=sessions.get(pager.dataset.studioKind);if(session){session.page+=Number(pager.dataset.studioPage);render(session);session.records.scrollIntoView({block:'nearest',behavior:'instant'});}return;}
    const detail=event.target.closest('[data-studio-detail]');
    if(detail){const config=configs.find(item=>item.kind===detail.dataset.studioKind);if(config)openDetail(config,detail.dataset.studioDetail,detail);return;}
    if(event.target.closest('[data-studio-close]')||event.target.id==='studio-detail-mask'){closeDetail();return;}
    if(event.target.closest('[data-studio-edit]')&&detailSource&&canEdit()){const source={...detailSource};closeDetail();if(source.kind==='lead')editLead(source.id);else editCustomer(source.id);}
  });
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&detailSource)closeDetail();});
  document.addEventListener('change',event=>{if(event.target.matches('[data-bulk-row],[data-bulk-all]'))schedule();});
  document.addEventListener('dashboard:view-change',schedule);
  document.addEventListener('dashboard:workspace-change',schedule);
  document.addEventListener('DOMContentLoaded',schedule,{once:true});
  window.DashboardStudio={openRecord:(kind,id,trigger)=>{const config=configs.find(c=>c.kind===kind);if(config)openDetail(config,id,trigger);},refresh:schedule,mode:kind=>mode({kind}),closeDetail};
  schedule();
})();
