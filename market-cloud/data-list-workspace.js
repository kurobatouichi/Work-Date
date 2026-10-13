/* Presentation adapter: original tables, record IDs and business calculators stay canonical. */
(function(){
 'use strict';
 const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const configs=[
  {kind:'customer',view:'entry-cust',table:'cust-list',row:'custRow',collection:'customers',key:'id',prefix:'cf',label:'客户',import:'cust-import',identity:1,visible:[0,1,5,6,7,4,10,11],edit:id=>editCustomer(id),create:()=>clearCustomerForm(),description:'筛选客户、核对渠道与产品，打开详情查看联系人和累计营业额。'},
  {kind:'activity',view:'entry-act',table:'act-list',row:'actRow',collection:'activities',key:'code',prefix:'af',label:'渠道',import:'act-import',identity:4,visible:[0,4,3,7,6,9,11,14,16],edit:id=>editActivity(id),create:()=>clearActivityForm(),description:'查看渠道执行与贡献，详情沿用当前筛选范围和原有归因口径。'},
  {kind:'revenue',view:'entry-rev',table:'rev-list',row:'revRow',collection:'customers',key:'id',prefix:'rf',label:'营业额',import:'rev-import',identity:1,dialog:true,edit:id=>editRevenueCustomer(id),create:()=>{['r-cust','r-cust-search','r-month','r-amount'].forEach(id=>$(id).value='');$('r-cust-picked').textContent='';},description:'按客户核对月份金额，保留趋势与时间口径，按需打开月份明细。'}
 ];
 const sessions=new Map(),desktop=matchMedia('(min-width:1181px)');
 const canEdit=()=>!window.DASHBOARD_SNAPSHOT&&(!window.DASHBOARD_CLOUD||!!window.DashboardAccess?.can('edit_dashboard'));
 const record=(c,id)=>state.data?.[c.collection]?.find(r=>String(r[c.key])===String(id));
 const rows=c=>[...$(c.table).querySelectorAll(`tbody tr[data-${c.row.replace(/[A-Z]/g,m=>'-'+m.toLowerCase())}]`)];
 const cell=(r,i)=>r?.querySelector(`[data-col-origin="${i}"]`);
 function setup(c){
  if(sessions.has(c.kind)||!$(c.table))return;
  const page=$('view-'+c.view),list=$(c.table).closest('.entry-table-workspace')||$(c.table).closest('.card');if(!list)return;list.classList.add('entry-table-workspace');
  const s={c,page,list,pageIndex:0,signature:'',id:null,trigger:null,position:null};sessions.set(c.kind,s);
  page.classList.add('data-list-workspace');list.classList.add('data-list-surface');$(c.table).classList.add('data-list-table');
  const hero=page.querySelector('.apple-section-hero'),copy=hero.querySelector('.apple-section-copy'),actions=hero.querySelector('.apple-section-actions');
  const count=document.createElement('span');count.id=c.kind+'-list-count';count.className='data-list-count';copy.querySelector('h2').after(count);
  if(copy.querySelector('p'))copy.querySelector('p').textContent=c.description;
  const buttons=document.createElement('div');buttons.className='data-list-actions';buttons.innerHTML=`<button type="button" class="toolbtn" data-list-import="${c.kind}">导入</button><button type="button" class="btn" data-list-new="${c.kind}">新增${c.label}</button>`;actions.append(buttons);
  const head=list.querySelector('.hd');for(const node of [...head.childNodes])if(node.nodeType===3&&node.textContent.trim()){const hidden=document.createElement('span');hidden.hidden=true;hidden.textContent=node.textContent;node.replaceWith(hidden);}
  const stats=document.createElement('section');stats.id=c.kind+'-list-stats';stats.className='data-list-stats';stats.setAttribute('aria-label','当前筛选摘要');list.prepend(stats);
  const switcher=list.querySelector('.studio-view-switch');if(switcher)stats.after(switcher);
  const toolbar=list.querySelector('.listtools'),more=toolbar.querySelector('.entry-list-more-toggle');toolbar.classList.add('data-list-tools');
  const morePanel=toolbar.querySelector('.entry-list-more-panel');if(c.kind==='revenue'&&morePanel){const trend=toolbar.querySelector('.trend-filter');if(trend)morePanel.append(trend);}if(c.kind==='activity'&&morePanel){const direction=$('af-sort-dir');if(direction)morePanel.append(direction);}
  const columns=document.createElement('button');columns.type='button';columns.className='toolbtn';columns.dataset.listColumns=c.kind;columns.textContent='列设置';toolbar.insertBefore(columns,more);
  const exportButton=list.querySelector(`[data-export-table="${c.table}"]`);if(exportButton)toolbar.insertBefore(exportButton,more);
  const footer=document.createElement('footer');footer.id=c.kind+'-list-pagination';footer.className='data-list-pagination';if(c.kind==='revenue')$(c.table).closest('.data-scroll').after(footer);else list.append(footer);
  const size=$(c.prefix+'-rows')?.closest('.fld');if(size){size.querySelector('label').textContent='每页条数';footer.append(size);}
  const body=document.createElement('div');body.className='data-list-body';list.before(body);body.append(list);
  const pane=document.createElement('aside');pane.id=c.kind+'-list-detail';pane.hidden=true;pane.className='lead-pilot-detail data-list-detail';body.append(pane);
 }
 function defaultColumns(s){
  const {c}=s;if(!c.visible)return;
  const cfg=state.columnUi?.[c.table];if(cfg&&(cfg.listPreset||cfg.order?.some((v,i)=>Number(v)!==i)||Object.keys(cfg.hidden||{}).length))return;
  const count=$(c.table).querySelectorAll('thead th[data-col-origin]').length,all=Array.from({length:count},(_,i)=>i),visible=new Set(c.visible);
  state.columnUi=state.columnUi||{};state.columnUi[c.table]={hidden:Object.fromEntries(all.map(i=>[i,!visible.has(i)])),order:[...c.visible,...all.filter(i=>!visible.has(i))],listPreset:true};
  enhanceColumnVisibility(c.table);applyColumnVisibility(c.table);
 }
 function refresh(kind){
  if(typeof state==='undefined'||!state.data)return;
  for(const c of configs){if(kind&&c.kind!==kind)continue;setup(c);const s=sessions.get(c.kind);if(!s)continue;
   defaultColumns(s);const table=$(c.table),listRows=rows(c),ids=listRows.map(r=>r.dataset[c.row]),signature=ids.join('|');
   if(signature!==s.signature){s.pageIndex=0;s.signature=signature;}
   const cardMode=c.kind==='customer'&&window.DashboardStudio?.mode('customer')==='cards',requested=state.listUi[c.kind].rows;
   const size=requested==='all'?Math.max(1,listRows.length):Math.max(1,Number(requested)||6),pages=Math.max(1,Math.ceil(listRows.length/size));s.pageIndex=Math.max(0,Math.min(s.pageIndex,pages-1));
   listRows.forEach((row,i)=>{
    const id=row.dataset[c.row],value=record(c,id);row.hidden=!cardMode&&(i<s.pageIndex*size||i>=(s.pageIndex+1)*size);row.dataset.listPageHidden=String(row.hidden);
    row.title=`查看${c.label}详情`;row.classList.toggle('data-list-viewing',id===s.id);row.setAttribute('aria-current',String(id===s.id));row.classList.toggle('data-list-selected',bulkSelection[c.kind].has(id));
    const identity=cell(row,c.identity);if(identity&&!identity.querySelector('.data-list-name')&&value){
     if(c.kind==='customer')identity.innerHTML=`<span class="data-list-name">${esc(value.name)}</span><small data-export-ignore>${esc(value.contact||'联系人未填写')}</small>`;
     if(c.kind==='activity'){const original=identity.innerHTML;identity.innerHTML=`<span class="data-list-name">${original}</span><small data-export-ignore>${esc(value.code)}</small>`;}
    }
    row.querySelectorAll('.channel-tag,.product-tag').forEach(tag=>{tag.style.removeProperty('background');tag.style.removeProperty('border-color');});
    const actions=row.querySelector('.row-actions');if(actions&&!actions.querySelector('details')){const menu=document.createElement('details');menu.className='data-list-menu';menu.innerHTML=`<summary aria-label="${c.label}操作">•••</summary>`;const options=document.createElement('div');while(actions.firstChild)options.append(actions.firstChild);menu.append(options);actions.append(menu);}
   });
   s.list.querySelector('.hd').hidden=!bulkSelection[c.kind].size;
   s.list.classList.toggle('data-list-table-mode',!cardMode);const wrap=table.closest('.data-scroll');wrap.style.maxHeight='';wrap.classList.remove('is-row-limited');
   const footer=$(c.kind+'-list-pagination');footer.hidden=cardMode;let controls=footer.querySelector('.data-list-page-controls');if(!controls){controls=document.createElement('div');controls.className='data-list-page-controls';footer.prepend(controls);}
   controls.innerHTML=`<span>显示 ${listRows.length?s.pageIndex*size+1:0}–${Math.min(listRows.length,(s.pageIndex+1)*size)} 条，共 ${listRows.length} 条筛选结果</span><button type="button" class="toolbtn" data-list-page="-1" data-list-kind="${c.kind}" ${!s.pageIndex?'disabled':''}>上一页</button><b>${s.pageIndex+1} / ${pages}</b><button type="button" class="toolbtn" data-list-page="1" data-list-kind="${c.kind}" ${s.pageIndex>=pages-1?'disabled':''}>下一页</button>`;
   $(c.kind+'-list-count').textContent=c.kind==='revenue'?`${listRows.length} 个筛选客户`:`${state.data[c.collection].length} 条`;
   const values=ids.map(id=>record(c,id)).filter(Boolean);
   const stats=c.kind==='customer'?[['筛选客户',values.length],['渠道待核',values.filter(v=>customerChannelIssueDetails(v,maps()).length).length],['已填产品',values.filter(v=>(v.product||[]).length).length]]:c.kind==='activity'?[['筛选渠道',values.length],['滚动渠道',values.filter(v=>activityTrackingMode(v)==='rolling').length]]:[['筛选客户',values.length],['统计口径',state.listUi.revenue.rangeDimension==='signed_customer'?'签约客户时间 · 累计月份':'营业额月份']];
   $(c.kind+'-list-stats').innerHTML=stats.map(([label,v])=>`<span>${label}<b>${esc(v)}</b></span>`).join('');
   s.page.querySelectorAll('[data-list-new],[data-list-import]').forEach(b=>b.disabled=!canEdit());
   applyTableFreeze(c.table,state.listUi[c.kind].freeze);
   if(s.id&&(!record(c,s.id)||!ids.includes(s.id)||s.page.dataset.entryWorkspaceMode!=='list'||cardMode))close(c.kind,false);else if(s.id)renderDetail(s);
  }
 }
 function detailMarkup(s){
  const {c}=s,value=record(c,s.id),row=rows(c).find(r=>r.dataset[c.row]===s.id),table=$(c.table);
  // Values below come from the existing filtered renderer, including missing-month and scoped attribution semantics.
  const fields=[...table.querySelectorAll('thead th[data-col-origin]')].map(th=>({i:Number(th.dataset.colOrigin),label:(th.querySelector('.th-label')||th).textContent.trim().replace(/[↑↓]/g,'')})).filter(f=>f.i>0&&f.label!=='操作').sort((a,b)=>a.i-b.i).map(f=>[f.label,tableCellExportText(cell(row,f.i)),cell(row,f.i)?.title]);
  const title=c.kind==='activity'?(value.name||value.code):(value.name||value.short||s.id);
  let extra=[];
  if(c.kind==='customer')extra=[['服务市场',[value.product_continent,value.product_country].filter(Boolean).join(' / ')],['所在地',[value.location_country,value.location_province,value.location_city,value.location_district,value.location_address].filter(Boolean).join(' ')]];
  if(c.kind==='activity')extra=[['渠道名称',value.name],['备注',value.note]];
  const explanation=c.kind==='customer'?'总营业额为该客户累计金额，不代表当前筛选周期收入。':c.kind==='activity'?'贡献数据沿用渠道清单当前筛选范围；手填与明细合并方式、归因和 ROI 使用原口径。':$('rev-summary').textContent.trim();
  return `<header><h3 id="${c.kind}-list-detail-title">${c.kind==='revenue'?'客户月份明细':c.label+'详情'}</h3><button type="button" class="toolbtn" data-list-close="${c.kind}">关闭</button></header><div class="lead-detail-content"><div class="lead-detail-identity"><div><h4>${esc(title)}</h4><p>${esc(c.kind==='customer'?(value.sign_date?'签约日期已填':'签约日期待核'):s.id)}</p></div></div><p class="data-list-scope">${esc(explanation)}</p><dl>${[...fields,...extra].map(([label,v,hint])=>`<dt>${esc(label)}</dt><dd>${esc(v===''||v==null||v==='-'?'未填写 / 未记录':v)}${hint?`<small class="data-list-evidence">${esc(hint)}</small>`:''}</dd>`).join('')}</dl>${c.kind==='customer'?`<h4>完整备注</h4><p class="lead-detail-note">${esc(value.note||'未填写')}</p>`:''}<small>记录 ID：${esc(s.id)}</small></div><footer>${canEdit()?`<button type="button" class="btn" data-list-edit="${c.kind}">${c.kind==='revenue'?'编辑 / 录入营业额':'编辑'+c.label}</button>`:'<span>只读权限</span>'}</footer>`;
 }
 function renderDetail(s){
  const pane=$(s.c.kind+'-list-detail'),body=pane.parentElement,usePane=desktop.matches&&!s.c.dialog,markup=detailMarkup(s);let drawer=$(s.c.kind+'-list-drawer');
  body.classList.toggle('has-data-list-detail',usePane);
  if(usePane){if(drawer){drawer.classList.remove('show');drawer.replaceChildren();}pane.hidden=false;pane.setAttribute('aria-labelledby',s.c.kind+'-list-detail-title');if(pane.innerHTML!==markup)pane.innerHTML=markup;}
  else{pane.hidden=true;pane.replaceChildren();if(!drawer){drawer=document.createElement('div');drawer.id=s.c.kind+'-list-drawer';drawer.className='modal-mask lead-pilot-drawer data-list-drawer';document.body.append(drawer);}const html=`<section class="modal lead-pilot-detail data-list-detail" role="dialog" aria-modal="true" aria-labelledby="${s.c.kind}-list-detail-title">${markup}</section>`;if(drawer.innerHTML!==html)drawer.innerHTML=html;drawer.classList.add('show');}
 }
 function open(kind,id,trigger){
  const s=sessions.get(kind);if(!s||!record(s.c,id))return;configs.forEach(c=>{if(c.kind!==kind)close(c.kind,false);});
  if(!s.id){const wrap=$(s.c.table).closest('.data-scroll');s.position={left:wrap.scrollLeft,top:wrap.scrollTop,window:scrollY};}
  s.id=String(id);s.trigger=trigger||document.activeElement;renderDetail(s);rows(s.c).forEach(row=>{row.classList.toggle('data-list-viewing',row.dataset[s.c.row]===s.id);row.setAttribute('aria-current',String(row.dataset[s.c.row]===s.id));});
  requestAnimationFrame(()=>{const host=desktop.matches&&!s.c.dialog?$(kind+'-list-detail'):$(kind+'-list-drawer');host.querySelector('[data-list-close]')?.focus({preventScroll:true});});
 }
 function close(kind,focus=true){
  const s=sessions.get(kind);if(!s?.id)return;const id=s.id,trigger=s.trigger,position=s.position;s.id=null;s.trigger=null;
  const pane=$(kind+'-list-detail');pane.hidden=true;pane.replaceChildren();pane.parentElement.classList.remove('has-data-list-detail');$(kind+'-list-drawer')?.classList.remove('show');
  rows(s.c).forEach(row=>{row.classList.remove('data-list-viewing');row.setAttribute('aria-current','false');});
  requestAnimationFrame(()=>requestAnimationFrame(()=>{if(position){const wrap=$(s.c.table).closest('.data-scroll');wrap.scrollLeft=position.left;wrap.scrollTop=position.top;if(focus)scrollTo({top:position.window,behavior:'instant'});}if(focus)(trigger?.isConnected?trigger:rows(s.c).find(r=>r.dataset[s.c.row]===id))?.focus({preventScroll:true});}));
 }
 document.addEventListener('click',event=>{
  const control=event.target.closest('[data-list-close],[data-list-edit],[data-list-new],[data-list-import],[data-list-columns],[data-list-page]');
  if(!control){for(const c of configs)if(event.target===$(c.kind+'-list-drawer'))close(c.kind);return;}
  const kind=control.dataset.listClose||control.dataset.listEdit||control.dataset.listNew||control.dataset.listImport||control.dataset.listColumns||control.dataset.listKind,s=sessions.get(kind);if(!s)return;
  if(control.hasAttribute('data-list-close'))return close(kind);
  if(control.hasAttribute('data-list-edit')){const id=s.id;close(kind,false);if(canEdit())s.c.edit(id);return;}
  if(control.hasAttribute('data-list-new')){if(!canEdit())return;close(kind,false);s.c.create();setEntryWorkspaceMode(s.c.view,'editor',{focus:true});return;}
  if(control.hasAttribute('data-list-import')){if(canEdit())$(s.c.import).click();return;}
  if(control.hasAttribute('data-list-columns'))return $(s.c.table).querySelector('[data-col-menu]').click();
  s.pageIndex+=Number(control.dataset.listPage);refresh(kind);$(s.c.table).closest('.data-scroll').scrollTop=0;
 });
 document.addEventListener('change',event=>{for(const c of configs){if(event.target===$(c.prefix+'-rows')){const s=sessions.get(c.kind);if(s)s.pageIndex=0;requestAnimationFrame(()=>refresh(c.kind));}if(event.target.matches(`[data-bulk-row="${c.kind}"],[data-bulk-all="${c.kind}"]`))requestAnimationFrame(()=>refresh(c.kind));}});
 document.addEventListener('keydown',event=>{
  if(event.defaultPrevented)return;
  if(event.key==='Escape')configs.forEach(c=>close(c.kind));
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='f'){
   const session=[...sessions.values()].find(s=>s.page.classList.contains('active')&&s.page.dataset.entryWorkspaceMode==='list');
   if(!session||document.querySelector('.modal-mask.show')||event.target.closest('input,textarea,select,[contenteditable="true"]'))return;
   const search=$(session.c.prefix+'-q');
   if(search&&search.getClientRects().length){event.preventDefault();search.focus();search.select();}
  }
 });
 for(const name of ['dashboard:view-change','dashboard:workspace-change'])document.addEventListener(name,()=>{for(const c of configs){const s=sessions.get(c.kind);if(s&&(!s.page.classList.contains('active')||s.page.dataset.entryWorkspaceMode!=='list'))close(c.kind,false);}});
 desktop.addEventListener('change',()=>sessions.forEach(s=>{if(s.id)renderDetail(s);}));
 window.DashboardDataLists={refresh,open,close,current:kind=>sessions.get(kind)?.id};
 requestAnimationFrame(()=>refresh());
})();
