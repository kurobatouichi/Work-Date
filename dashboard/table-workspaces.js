/* Canonical module extracted from dashboard-app.js; loaded before app boot. */
function renderListFilterControls(d, m, acts){
  const tier1Opts = '<option value="all">全部一级渠道</option>' + d.channels.tier1.filter(x=>x.active!==false).sort((a,b)=>a.order-b.order).map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  ['af-tier1','cf-tier1'].forEach(id=>{ if($(id)){ $(id).innerHTML = tier1Opts; }});
  $('af-tier1').value = state.listUi.activity.tier1;
  $('cf-tier1').value = state.listUi.customer.tier1;

  const actTier2Enabled = isConcreteChannelValue(state.listUi.activity.tier1);
  const actTier2List = actTier2Enabled ? d.channels.tier2.filter(x=>x.active!==false && x.tier1_id === state.listUi.activity.tier1).sort((a,b)=>a.order-b.order) : [];
  $('af-tier2').innerHTML = `<option value="all">${actTier2Enabled ? '全部二级渠道' : '先选一级渠道'}</option>` + actTier2List.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  if(!actTier2List.some(x=>x.id === state.listUi.activity.tier2)) state.listUi.activity.tier2 = 'all';
  $('af-tier2').value = state.listUi.activity.tier2;
  $('af-tier2').disabled = !actTier2Enabled;
  const actListPeriod = activityListPeriodOpts(state.listUi.activity);
  const actTier3Enabled = isConcreteChannelValue(state.listUi.activity.tier2);
  const actTier3List = actTier3Enabled ? d.activities.filter(a=>{
    if(isActivityLeaf(a)) return false;
    const t1 = tier1OfTier2(a.tier2_id);
    if(state.listUi.activity.tier1 !== 'all' && t1 !== state.listUi.activity.tier1) return false;
    if(state.listUi.activity.tier2 !== 'all' && a.tier2_id !== state.listUi.activity.tier2) return false;
    if(!activityTier3HasPeriodSignal(a, actListPeriod, m)) return false;
    return true;
  }).sort((a,b)=>String(b.date || '').localeCompare(String(a.date || '')) || String(a.name || a.code).localeCompare(String(b.name || b.code), 'zh-CN')) : [];
  $('af-tier3').innerHTML = `<option value="all">${actTier3Enabled ? '全部三级渠道' : '先选二级渠道'}</option>` + actTier3List.map(a=>`<option value="${esc(a.code)}">${esc(a.name || a.code)}</option>`).join('');
  if(!actTier3List.some(a=>a.code === state.listUi.activity.tier3)) state.listUi.activity.tier3 = 'all';
  $('af-tier3').value = state.listUi.activity.tier3;
  $('af-tier3').disabled = !actTier3Enabled;
  const actTier4Enabled = isConcreteChannelValue(state.listUi.activity.tier3);
  const actTier4List = actTier4Enabled ? (d.channels.tier4 || []).filter(t4=>{
    const parent = m.act[t4.tier3_code];
    if(!parent) return false;
    const t1 = tier1OfTier2(parent.tier2_id);
    if(state.listUi.activity.tier1 !== 'all' && t1 !== state.listUi.activity.tier1) return false;
    if(state.listUi.activity.tier2 !== 'all' && parent.tier2_id !== state.listUi.activity.tier2) return false;
    if(state.listUi.activity.tier3 !== 'all' && parent.code !== state.listUi.activity.tier3) return false;
    if(!tier4HasPeriodSignal(t4, actListPeriod, m)) return false;
    return true;
  }).sort((a,b)=>{
    const pa = m.act[a.tier3_code], pb = m.act[b.tier3_code];
    return String(pa?.name || '').localeCompare(String(pb?.name || ''), 'zh-CN') ||
      String(a.name || a.id).localeCompare(String(b.name || b.id), 'zh-CN');
  }) : [];
  if($('af-tier4')){
    $('af-tier4').innerHTML = `<option value="all">${actTier4Enabled ? '全部四级渠道' : '先选三级渠道'}</option>` + actTier4List.map(t4=>{
      const parent = m.act[t4.tier3_code];
      const label = parent ? `${parent.name || parent.code} / ${t4.name || t4.id}` : (t4.name || t4.id);
      return `<option value="${esc(t4.id)}">${esc(label)}</option>`;
    }).join('');
    if(!actTier4List.some(t4=>t4.id === state.listUi.activity.tier4)) state.listUi.activity.tier4 = 'all';
    $('af-tier4').value = state.listUi.activity.tier4;
    $('af-tier4').disabled = !actTier4Enabled;
  }

  const custTier2Enabled = isConcreteChannelValue(state.listUi.customer.tier1);
  const custTier2List = custTier2Enabled ? d.channels.tier2.filter(x=>x.active!==false && x.tier1_id === state.listUi.customer.tier1).sort((a,b)=>a.order-b.order) : [];
  $('cf-tier2').innerHTML = `<option value="all">${custTier2Enabled ? '全部二级渠道' : '先选一级渠道'}</option>` + custTier2List.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  if(!custTier2List.some(x=>x.id === state.listUi.customer.tier2)) state.listUi.customer.tier2 = 'all';
  $('cf-tier2').value = state.listUi.customer.tier2;
  $('cf-tier2').disabled = !custTier2Enabled;

  syncRangeControls('af', state.listUi.activity, {allowFollow:true});
  normalizeActivitySortUi();
  $('af-sort').innerHTML = '<option value="date">发生日期</option><option value="leads">线索量</option><option value="cost">投入</option><option value="cpl">CPL</option><option value="roi">ROI</option><option value="name">三级渠道名称</option>';
  $('af-sort').value = state.listUi.activity.sort;
  $('af-sort-dir').querySelectorAll('button').forEach(btn=>btn.classList.toggle('active', btn.dataset.dir === state.listUi.activity.sortDir));
  $('af-freeze').value = String(state.listUi.activity.freeze ?? 1);

  syncRangeControls('cf', state.listUi.customer, {allowFollow:true});
  const custActivityEnabled = isConcreteChannelValue(state.listUi.customer.tier2);
  const custActs = custActivityEnabled ? acts.filter(a=>!isActivityLeaf(a) && a.tier2_id === state.listUi.customer.tier2) : [];
  $('cf-activity').innerHTML = `<option value="all">${custActivityEnabled ? '全部三级渠道' : '先选二级渠道'}</option>` + custActs.map(a=>`<option value="${esc(a.code)}">${esc(a.name || a.code)}</option>`).join('');
  if(!custActs.some(a=>a.code === state.listUi.customer.activity)) state.listUi.customer.activity = 'all';
  $('cf-activity').value = state.listUi.customer.activity;
  $('cf-activity').disabled = !custActivityEnabled;
  $('cf-product').innerHTML = '<option value="all">全部产品</option>' + (d.meta.products || []).map(p=>`<option value="${esc(p)}">${esc(p)}</option>`).join('');
  if(!(d.meta.products || []).includes(state.listUi.customer.product)) state.listUi.customer.product = 'all';
  $('cf-product').value = state.listUi.customer.product;
  const custOwners = [...new Set((d.customers || []).map(c=>String(c.owner || '').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b, 'zh-CN'));
  if(!['all','__unassigned',...custOwners].includes(state.listUi.customer.owner)) state.listUi.customer.owner = 'all';
  $('cf-owner').innerHTML = '<option value="all">全部跟进人</option><option value="__unassigned">未分配</option>' + custOwners.map(o=>`<option value="${esc(o)}">${esc(o)}</option>`).join('');
  $('cf-owner').value = state.listUi.customer.owner;
  if(!['all','normal','issue'].includes(state.listUi.customer.channelStatus)) state.listUi.customer.channelStatus = 'all';
  $('cf-channel-status').value = state.listUi.customer.channelStatus;
  $('cf-sort').innerHTML = '<option value="sign_desc">最新签约优先</option><option value="sign_asc">最早签约优先</option><option value="revenue_desc">总营业额高到低</option><option value="name_asc">客户名称 A-Z</option>';
  $('cf-sort').value = state.listUi.customer.sort;
  $('cf-freeze').value = String(state.listUi.customer.freeze ?? 1);

  syncRangeControls('rf', state.listUi.revenue, {allowFollow:true});
  if($('rf-range-dimension')) $('rf-range-dimension').value = state.listUi.revenue.rangeDimension || 'revenue';
  if($('rf-range-hint')) $('rf-range-hint').textContent = state.listUi.revenue.rangeDimension === 'signed_customer'
    ? '按签约月份筛客户，汇总这些客户全部营业额'
    : '按营业额明细月份筛选';
  // 渠道筛选(一级/二级/三级), 与客户列表口径一致
  $('rf-tier1').innerHTML = tier1Opts;
  if(!['all',...d.channels.tier1.map(x=>x.id)].includes(state.listUi.revenue.tier1)) state.listUi.revenue.tier1 = 'all';
  $('rf-tier1').value = state.listUi.revenue.tier1;
  const revTier2Enabled = isConcreteChannelValue(state.listUi.revenue.tier1);
  const revTier2List = revTier2Enabled ? d.channels.tier2.filter(x=>x.active!==false && x.tier1_id === state.listUi.revenue.tier1).sort((a,b)=>a.order-b.order) : [];
  $('rf-tier2').innerHTML = `<option value="all">${revTier2Enabled ? '全部二级渠道' : '先选一级渠道'}</option>` + revTier2List.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  if(!revTier2List.some(x=>x.id === state.listUi.revenue.tier2)) state.listUi.revenue.tier2 = 'all';
  $('rf-tier2').value = state.listUi.revenue.tier2;
  $('rf-tier2').disabled = !revTier2Enabled;
  const revTier3Enabled = isConcreteChannelValue(state.listUi.revenue.tier2);
  const revTier3List = revTier3Enabled ? d.activities.filter(a=>{
    if(isActivityLeaf(a)) return false;
    const t1 = tier1OfTier2(a.tier2_id);
    if(state.listUi.revenue.tier1 !== 'all' && t1 !== state.listUi.revenue.tier1) return false;
    if(state.listUi.revenue.tier2 !== 'all' && a.tier2_id !== state.listUi.revenue.tier2) return false;
    return true;
  }).sort((a,b)=>String(a.name || a.code).localeCompare(String(b.name || b.code), 'zh-CN')) : [];
  $('rf-tier3').innerHTML = `<option value="all">${revTier3Enabled ? '全部三级渠道' : '先选二级渠道'}</option>` + revTier3List.map(a=>`<option value="${esc(a.code)}">${esc(a.name || a.code)}</option>`).join('');
  if(!revTier3List.some(a=>a.code === state.listUi.revenue.tier3)) state.listUi.revenue.tier3 = 'all';
  $('rf-tier3').value = state.listUi.revenue.tier3;
  $('rf-tier3').disabled = !revTier3Enabled;
  $('rf-sort').innerHTML = '<option value="month_desc">最新有收入月份优先</option><option value="month_asc">最早有收入月份优先</option><option value="amount_desc">总额高到低</option><option value="customer_asc">客户名称 A-Z</option>';
  $('rf-sort').value = state.listUi.revenue.sort;
  $('rf-freeze').value = String(state.listUi.revenue.freeze ?? 1);
  $('rf-trend-mode').value = state.listUi.revenue.trendMode || 'all';
  $('rf-trend-n').value = Math.max(1, Math.min(99, Number(state.listUi.revenue.trendN || 5)));

  $('af-q').value = state.listUi.activity.q;
  $('cf-q').value = state.listUi.customer.q;
  $('rf-q').value = state.listUi.revenue.q;
  renderRevenueFilterCustomerMenu(false);
}
function derivedActivity(a, opts={period:'all', quarter:'all', month:'all'}){
  const m = maps();
  const activityInPeriod = activityPeriodOK(a, opts);
  const cost_ad_spend = adSpendForActivity(a.code, opts);
  const cost = (activityInPeriod ? activityCost(a) : 0) + cost_ad_spend;
  const rev = activityRevenue(a.code, Object.assign({}, opts, {revenueView:'all', attributionMode:state.filters.attributionMode}));
  const leadStats = activityLeadBreakdown(a, opts);
  const lifetime = leadLifetimeStatsForActivity(a.code);
  const leads = leadStats.total;
  const valid = activityValidCustomerBreakdown(a, opts).total;
  const opportunities = activityOpportunityBreakdown(a, opts).total;
  const signedStats = activitySignedStats(a, opts);
  const customerSigned = signedStats.linked;
  const signed = signedStats.display;
  const trackingMode = activityTrackingMode(a, m);
  return {cost, cost_ad_spend, rev, leads, valid_customers:valid, pool_leads:leadStats.pool, manual_leads:leadStats.manual, lifetime_leads:lifetime.total, latest_lead_date:lifetime.latest, tracking_mode:trackingMode, tracking_label:activityTrackingLabel(a, m), customer_signed:customerSigned, signed, valid_rate:rate(valid,leads), opp_rate:rate(opportunities,leads), sign_rate:rate(signed,leads), partner_rate:rate(activityInPeriod ? a.partners : 0,signed), cpl:rate(cost,leads), roi:roiCalc(rev,cost)};
}
function renderLists(){ renderActivityList(); renderLeadSummary(); renderLeadList(); renderCustomerList(); renderRevenueList(); }
function bulkLabel(kind){
  return ({activity:'市场渠道', lead:'线索', customer:'客户', revenue:'营业额', exposure:'曝光记录'})[kind] || '数据';
}
function renderBulkToolbar(kind, pillId, visibleIds){
  const pill = $(pillId);
  if(!pill) return;
  const old = pill.parentElement?.querySelector(`[data-bulk-toolbar="${kind}"]`);
  if(old) old.remove();
  const visible = new Set((visibleIds || []).map(String));
  const sel = bulkSelection[kind];
  [...sel].forEach(id=>{ if(!visible.has(id)) sel.delete(id); });
  const n = sel.size;
  pill.insertAdjacentHTML('afterend', `<span class="bulk-actions ui-toolbar ${n ? '' : 'is-empty'}" data-bulk-toolbar="${kind}"><span class="bulk-count" role="status">已选 ${n}</span><button class="toolbtn small" type="button" data-bulk-export="${kind}">导出所选</button><button class="toolbtn danger small" type="button" data-bulk-delete="${kind}">删除所选</button><button class="toolbtn small" type="button" data-bulk-clear="${kind}">取消选择</button></span>`);
}
function setBulkAll(kind, ids, checked){
  const sel = bulkSelection[kind];
  if(!sel) return;
  (ids || []).forEach(id=> checked ? sel.add(String(id)) : sel.delete(String(id)));
}
function refreshBulkKind(kind){
  if(kind === 'activity') renderActivityList();
  else if(kind === 'lead') renderLeadList();
  else if(kind === 'customer') renderCustomerList();
  else if(kind === 'revenue') renderRevenueList();
  else if(kind === 'exposure') renderExposureList();
}
function handleBulkChange(target){
  const all = target.closest('[data-bulk-all]');
  if(all){
    const kind = all.dataset.bulkAll;
    const ids = Array.from(document.querySelectorAll(`[data-bulk-row="${kind}"]`)).map(x=>x.value);
    setBulkAll(kind, ids, all.checked);
    refreshBulkKind(kind);
    return true;
  }
  const row = target.closest('[data-bulk-row]');
  if(row){
    const kind = row.dataset.bulkRow;
    const sel = bulkSelection[kind];
    if(sel){ row.checked ? sel.add(String(row.value)) : sel.delete(String(row.value)); refreshBulkKind(kind); }
    return true;
  }
  return false;
}
async function bulkDelete(kind){
  const sel = bulkSelection[kind];
  const ids = sel ? [...sel] : [];
  if(!ids.length){ toast('请先勾选要删除的数据'); return; }
  const label = bulkLabel(kind);
  if(!confirm(`确认删除已选 ${ids.length} 条${label}?\n\n删除前会自动备份当前数据。`)) return;
  const before=clone(state.data);
  try{if(!window.DASHBOARD_CLOUD)await createBackupFromData(state.data,`${label}批量删除前自动备份`);}catch(error){toast('删除前备份失败，已取消删除：'+error.message);return;}
  let removed = 0, skipped = 0;
  if(kind === 'lead'){
    const set = new Set(ids);
    const before = state.data.leads.length;
    state.data.leads = state.data.leads.filter(x=>!set.has(x.id));
    removed = before - state.data.leads.length;
  }else if(kind === 'exposure'){
    const set = new Set(ids);
    const before = state.data.exposures.length;
    state.data.exposures = state.data.exposures.filter(x=>!set.has(x.id));
    removed = before - state.data.exposures.length;
    if(set.has(state.editingExposure)) clearExposureForm();
  }else if(kind === 'customer'){
    const set = new Set(ids);
    const blocked = new Set(state.data.revenues.filter(r=>set.has(r.customer)).map(r=>r.customer));
    const before = state.data.customers.length;
    state.data.customers = state.data.customers.filter(c=>!set.has(c.id) || blocked.has(c.id));
    removed = before - state.data.customers.length;
    skipped = blocked.size;
  }else if(kind === 'revenue'){
    const set = new Set(ids);
    const before = state.data.revenues.length;
    state.data.revenues = state.data.revenues.filter(r=>!(set.has(r.customer) && revenueMatchesCurrentFilter(r)));
    removed = before - state.data.revenues.length;
  }else if(kind === 'activity'){
    const set = new Set(ids);
    const deletable = [];
    state.data.activities.forEach(a=>{
      if(!set.has(a.code)) return;
      const hasTier4 = (state.data.channels.tier4 || []).some(t4=>t4.tier3_code===a.code);
      const hasLeaf = state.data.activities.some(x=>x.tier3_parent_code===a.code);
      const used = state.data.customers.some(c=>(c.activity_codes||[]).includes(a.code)) || (state.data.leads || []).some(l=>l.activity_code===a.code);
      if(hasTier4 || hasLeaf || used) skipped++;
      else deletable.push(a);
    });
    deletable.forEach(a=>rememberDeletedChannelLabel('tier3', a, '批量删除三级渠道'));
    const delCodes = new Set(deletable.map(a=>a.code));
    state.data.activities = state.data.activities.filter(a=>!delCodes.has(a.code));
    removed = deletable.length;
  }
  if(!await persistStateChange(before,`${label}批量删除`,{failurePrefix:`${label}批量删除失败`}))return;
  sel.clear();
  renderAll();
  if(kind === 'exposure') renderExposureList();
  toast(`已删除 ${removed} 条${label}${skipped ? `, ${skipped} 条因有关联未删除` : ''}`);
}
function applyTableFreeze(tableId, count){
  const table = $(tableId);
  const nCols = Math.max(0, Number(count || 0));
  if(!table) return;
  table.querySelectorAll('.freeze-col').forEach(cell=>{
    cell.classList.remove('freeze-col');
    cell.style.left = '';
  });
  if(!nCols || table.offsetWidth === 0) return;
  const firstRow = table.querySelector('thead tr') || table.querySelector('tr');
  if(!firstRow) return;
  const widths = [...firstRow.children].map(cell=>cell.getBoundingClientRect().width);
  const lefts = [];
  widths.reduce((sum, width, idx)=>{ lefts[idx] = sum; return sum + width; }, 0);
  table.querySelectorAll('tr').forEach(row=>{
    [...row.children].slice(0, nCols).forEach((cell, idx)=>{
      cell.classList.add('freeze-col');
      cell.style.left = `${lefts[idx] || 0}px`;
    });
  });
}
function columnHiddenMap(tableId){
  state.columnUi = state.columnUi || {};
  const cfg = state.columnUi[tableId] || (state.columnUi[tableId] = {hidden:{}});
  cfg.hidden = cfg.hidden || {};
  return cfg.hidden;
}
function columnOrder(tableId, count){
  state.columnUi = state.columnUi || {};
  const cfg = state.columnUi[tableId] || (state.columnUi[tableId] = {hidden:{}});
  const existing = Array.isArray(cfg.order) ? cfg.order : [];
  const valid = existing.filter(index=>Number.isInteger(Number(index)) && Number(index) >= 0 && Number(index) < count).map(Number);
  for(let index=0; index<count; index++) if(!valid.includes(index)) valid.push(index);
  cfg.order = valid;
  return valid;
}
function tagTableColumns(table){
  const headRow = table?.querySelector('thead tr');
  if(!headRow) return;
  const headerCells = [...headRow.children].filter(cell=>!cell.classList.contains('col-menu-th'));
  const origins = headerCells.map((cell, index)=>{
    if(cell.dataset.colOrigin === undefined) cell.dataset.colOrigin = String(index);
    return cell.dataset.colOrigin;
  });
  table.querySelectorAll('tr').forEach(row=>{
    [...row.children].filter(cell=>!cell.classList.contains('col-menu-th') && !cell.classList.contains('col-menu-td')).forEach((cell, index)=>{
      if(cell.dataset.colOrigin === undefined && origins[index] !== undefined) cell.dataset.colOrigin = origins[index];
    });
  });
}
function reorderTableColumns(table, order){
  if(!table || !Array.isArray(order) || !order.length) return;
  table.querySelectorAll('.col-menu-th,.col-menu-td').forEach(cell=>cell.remove());
  tagTableColumns(table);
  table.querySelectorAll('tr').forEach(row=>{
    const cells = new Map([...row.children].map(cell=>[Number(cell.dataset.colOrigin), cell]));
    order.forEach(index=>{ if(cells.has(Number(index))) row.appendChild(cells.get(Number(index))); });
  });
}
function saveColumnUi(){
  try{ if(!window.DASHBOARD_SNAPSHOT) localStorage.setItem(COLUMN_UI_KEY, JSON.stringify(state.columnUi)); }catch(err){ console.warn('column ui save failed', err); }
}
function cleanHeaderLabel(cell){
  if(cell?.classList?.contains('bulk-th')) return '批量选择';
  return String(cell?.textContent || '').replace(/[↑↓‹›👁]/g,'').replace(/\s+/g,' ').trim() || '未命名列';
}
function columnMenuPopover(menu){
  const child = menu?.querySelector('.col-menu-pop');
  if(child) return child;
  const tableId = menu?.querySelector('.col-menu-btn')?.dataset.colMenu;
  return [...document.querySelectorAll('body > .col-menu-pop[data-col-owner]')].find(pop=>pop.dataset.colOwner === tableId) || null;
}
function restoreColumnMenu(menu){
  if(!menu) return;
  const btn = menu.querySelector('.col-menu-btn');
  const pop = columnMenuPopover(menu);
  menu.classList.remove('open');
  btn?.setAttribute('aria-expanded','false');
  if(pop){
    pop.classList.remove('portal-open');
    pop.style.left = '';
    pop.style.top = '';
    if(pop.parentElement !== menu) menu.appendChild(pop);
    delete pop.dataset.colOwner;
  }
}
function closeColumnMenus(except=null){
  document.querySelectorAll('.col-menu.open').forEach(menu=>{
    if(menu !== except) restoreColumnMenu(menu);
  });
}
function positionColumnMenu(menu){
  const btn = menu?.querySelector('.col-menu-btn');
  const pop = columnMenuPopover(menu);
  if(!btn || !pop) return;
  const rect = btn.getBoundingClientRect();
  const viewport = window.visualViewport;
  const viewportLeft = viewport?.offsetLeft || 0;
  const viewportTop = viewport?.offsetTop || 0;
  const viewportWidth = viewport?.width || window.innerWidth;
  const viewportHeight = viewport?.height || window.innerHeight;
  const currentRect = pop.getBoundingClientRect();
  const popW = Math.min(currentRect.width || pop.offsetWidth || 210, viewportWidth - 16);
  const popH = Math.min(currentRect.height || pop.offsetHeight || 300, viewportHeight - 16);
  const left = Math.max(viewportLeft + 8, Math.min(viewportLeft + viewportWidth - popW - 8, rect.right - popW));
  let top = rect.bottom + 6;
  if(top + popH > viewportTop + viewportHeight - 8) top = Math.max(viewportTop + 8, rect.top - popH - 6);
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
  const rendered = pop.getBoundingClientRect();
  let correctedLeft = left;
  let correctedTop = top;
  if(rendered.right > viewportLeft + viewportWidth - 8) correctedLeft -= rendered.right - (viewportLeft + viewportWidth - 8);
  if(rendered.left < viewportLeft + 8) correctedLeft += viewportLeft + 8 - rendered.left;
  if(rendered.bottom > viewportTop + viewportHeight - 8) correctedTop -= rendered.bottom - (viewportTop + viewportHeight - 8);
  if(rendered.top < viewportTop + 8) correctedTop += viewportTop + 8 - rendered.top;
  pop.style.left = `${Math.round(correctedLeft)}px`;
  pop.style.top = `${Math.round(correctedTop)}px`;
}
function refreshDynamicIcons(){
  requestAnimationFrame(()=>{ try{ window.lucide?.createIcons({attrs:{'aria-hidden':'true'}}); }catch(_){} });
}
let columnMenuScrollFrame = 0;
function enhanceColumnVisibility(tableId){
  const table = $(tableId);
  if(!table) return;
  const headRow = table.querySelector('thead tr');
  if(!headRow) return;
  closeColumnMenus();
  table.querySelectorAll('.col-menu-th,.col-menu-td').forEach(el=>el.remove());
  const cols = [...headRow.children];
  if(!cols.length) return;
  const order = columnOrder(tableId, cols.length);
  reorderTableColumns(table, order);
  const orderedCols = [...table.querySelector('thead tr').children];
  // Directly draggable real headers; synthetic utility column stays fixed.
  orderedCols.forEach((cell, displayIndex)=>{
    if(cell.classList.contains('col-menu-th') || cell.classList.contains('bulk-th')) return;
    const originalIndex = order[displayIndex];
    cell.draggable = true;
    cell.dataset.colDrag = tableId;
    cell.dataset.colHeader = tableId;
    cell.dataset.colIndex = String(originalIndex);
    cell.setAttribute('aria-grabbed','false');
    cell.title = `${cleanHeaderLabel(cell)}：拖拽调整列顺序`;
  });
  const hidden = columnHiddenMap(tableId);
  const menu = orderedCols.map((cell, displayIndex)=>{
    const originalIndex = order[displayIndex];
    const off = hidden[originalIndex] === true;
    const label = cleanHeaderLabel(cell);
    return `<button type="button" draggable="true" role="menuitemcheckbox" aria-checked="${off?'false':'true'}" class="col-toggle ${off?'off':''}" data-col-toggle="${esc(tableId)}" data-col-index="${originalIndex}" data-col-drag="${esc(tableId)}" title="拖动排序；${off?'显示':'隐藏'} ${esc(label)}"><span class="col-toggle-grip"><i data-lucide="grip-vertical" aria-hidden="true"></i></span><span class="col-toggle-icon"><i data-lucide="${off?'eye-off':'eye'}" aria-hidden="true"></i></span><span class="col-toggle-label">${esc(label)}</span></button>`;
  }).join('');
  headRow.insertAdjacentHTML('beforeend', `<th class="col-menu-th"><div class="col-menu"><button type="button" class="col-menu-btn" data-col-menu="${esc(tableId)}" title="管理显示列与顺序" aria-label="管理显示列与顺序" aria-haspopup="menu" aria-expanded="false"><i data-lucide="columns-3" aria-hidden="true"></i></button><div class="col-menu-pop" role="menu" aria-label="选择显示列并排序"><div class="col-menu-pop-head"><b>显示列与排序</b><span>拖动调整</span><button type="button" class="col-menu-show-all" data-col-show-all="${esc(tableId)}">全部显示</button></div><div class="col-menu-options">${menu}</div></div></div></th>`);
  table.querySelectorAll('tbody tr').forEach(row=>row.insertAdjacentHTML('beforeend','<td class="col-menu-td"></td>'));
  refreshDynamicIcons();
}
function applyColumnVisibility(tableId){
  const table = $(tableId);
  if(!table) return;
  const hidden = columnHiddenMap(tableId);
  const colCount = [...(table.querySelector('thead tr')?.children || [])].filter(cell=>!cell.classList.contains('col-menu-th')).length;
  const order = columnOrder(tableId, colCount);
  table.querySelectorAll('tr').forEach(row=>{
    [...row.children].forEach((cell, idx)=>{
      if(idx >= colCount || cell.classList.contains('col-menu-th') || cell.classList.contains('col-menu-td')) return;
      cell.style.display = hidden[order[idx]] === true ? 'none' : '';
    });
  });
  document.querySelectorAll('[data-col-toggle]').forEach(btn=>{
    if(btn.dataset.colToggle !== tableId) return;
    const idx = Number(btn.dataset.colIndex);
    const off = hidden[idx] === true;
    btn.classList.toggle('off', off);
    btn.setAttribute('aria-checked', off ? 'false' : 'true');
    const label = btn.querySelector('.col-toggle-label')?.textContent?.trim() || '该列';
    btn.title = `拖动排序；${off ? '显示' : '隐藏'} ${label}`;
    const icon = btn.querySelector('[data-lucide]');
    if(icon) icon.setAttribute('data-lucide', off ? 'eye-off' : 'eye');
  });
  refreshDynamicIcons();
}
function finishColumnReorder(tableId, fromIndex, toIndex){
  const table = $(tableId);
  if(!table || fromIndex === toIndex) return;
  const headRow = table.querySelector('thead tr');
  const count = headRow ? [...headRow.children].filter(cell=>!cell.classList.contains('col-menu-th')).length : 0;
  const order = columnOrder(tableId, count);
  const from = order.indexOf(Number(fromIndex));
  const to = order.indexOf(Number(toIndex));
  if(from < 0 || to < 0 || from === to) return;
  const [moved] = order.splice(from, 1);
  order.splice(to, 0, moved);
  closeColumnMenus();
  reorderTableColumns(table, order);
  enhanceColumnVisibility(tableId);
  applyColumnVisibility(tableId);
  applyTableFreeze(tableId, Number(table.dataset.freezeCount || 0));
  syncTableSummaryDock(tableId);
  saveColumnUi();
  toast('显示列顺序已保存');
}
function ensureTableExportButton(tableId){
  const table = $(tableId);
  if(!table || !table.closest('.data-scroll')) return;
  const detailPanel = table.closest('.dashboard-detail-panel');
  const shell = detailPanel || table.closest('.sub-card') || table.closest('.card');
  const hd = detailPanel?.querySelector(':scope > .hd') || shell?.querySelector('.hd');
  if(!hd || [...shell.querySelectorAll('[data-export-table]')].some(btn=>btn.dataset.exportTable === tableId)) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'toolbtn small csv-export-btn';
  btn.dataset.exportTable = tableId;
  btn.title = '导出当前筛选后的表格视图为 CSV';
  btn.textContent = '导出';
  const scrollActions = hd.querySelector('.scroll-actions');
  if(scrollActions) hd.insertBefore(btn, scrollActions);
  else hd.appendChild(btn);
}
function stripSummaryNoise(text){
  return String(text || '')
    .replace(/TOP\d+/gi,'')
    .replace(/低\d+/g,'')
    .replace(/[▲▼]/g,'')
    .trim();
}
function parseSummaryNumber(text){
  const s = stripSummaryNoise(text).replace(/,/g,'');
  if(!s || /^[-—]$/.test(s)) return null;
  const m = s.match(/[+\-]?\d+(?:\.\d+)?/);
  if(!m) return null;
  const value = Number(m[0]);
  return Number.isFinite(value) ? value : null;
}
function summaryColumnKind(label, values){
  const h = String(label || '').trim();
  if(!h || /日期|时间|名称|简称|渠道|公司|客户名称|客户简称|联系人|官网|备注|状态|等级|类型|需求|操作|周次|区域|标题|增长渠道/.test(h)) return 'text';
  if(/率|ROI|CPL|同比|环比|占比|%|pp/i.test(h)) return 'avg';
  if(/^\d{4}-\d{2}/.test(h) || /线索|签约|合作|有效|商机|费用|成本|投入|收入|营业额|金额|发布|阅读|曝光|互动|粉丝|访客|数量|总计|GMV|CPL/i.test(h)) return 'sum';
  const nums = values.map(parseSummaryNumber).filter(v=>v != null);
  return nums.length && nums.length / Math.max(1, values.length) >= .68 ? 'sum' : 'text';
}
function isBlankSummaryValue(value){
  const text = String(value ?? '').replace(/\s+/g,'').trim();
  if(!text) return true;
  if(/^[-—–]+$/.test(text)) return true;
  if(/^(未填写|空白|无|暂无|未选择|请选择|null|undefined)$/i.test(text)) return true;
  return false;
}
function formatLeadSummaryCount(values){
  return String(values.reduce((sum, value)=>sum + (isBlankSummaryValue(value) ? 0 : 1), 0));
}
function formatTextSummaryValue(values){
  const unique = [...new Set(values.map(value=>String(value ?? '').replace(/\s+/g,' ').trim()).filter(value=>!isBlankSummaryValue(value)))];
  if(!unique.length) return '';
  return unique.length === 1 ? unique[0] : `${unique.length} 项`;
}
function activitySummaryMetricsForRows(dataRows){
  const m = maps();
  const opts = activityListPeriodOpts(state.listUi.activity);
  return dataRows.reduce((acc, row)=>{
    const a = m.act[row?.dataset?.actRow || ''];
    if(!a) return acc;
    const d = derivedActivity(a, opts);
    acc.leads += Number(d.leads || 0);
    acc.valid += Number(d.valid_customers || 0);
    acc.signed += Number(d.signed || 0);
    acc.cost += Number(d.cost || 0);
    acc.rev += Number(d.rev || 0);
    return acc;
  }, {leads:0, valid:0, signed:0, cost:0, rev:0});
}
function formatActivitySummaryValue(label, metrics, values=[]){
  const h = String(label || '').replace(/\s+/g,'').trim();
  if(/编码|一级渠道|二级渠道|三级渠道|四级渠道|日期|渠道类型/.test(h)) return formatTextSummaryValue(values);
  if(h === '线索') return fmtNum(metrics.leads, 0);
  if(h === '有效客户') return fmtNum(metrics.valid, 0);
  if(h === '签约客户') return fmtNum(metrics.signed, 0);
  if(h === '投入') return fmtMoneyFull(metrics.cost);
  if(h === '归因收入') return fmtMoneyFull(metrics.rev);
  if(h === 'CPL') return metrics.leads ? fmtCpl(metrics.cost / metrics.leads) : '';
  if(h === 'ROI') return metrics.cost ? fmtPct((metrics.rev - metrics.cost) / metrics.cost) : '';
  return '';
}
function customerSummaryMetricsForRows(dataRows){
  return dataRows.reduce((acc, row)=>{
    const id = row?.dataset?.custRow || '';
    if(!id) return acc;
    acc.revenue += Number(customerRevenueTotal(id, false) || 0);
    return acc;
  }, {revenue:0});
}
function formatCustomerSummaryValue(label, values, metrics){
  const h = String(label || '').replace(/\s+/g,'').trim();
  if(h === '总营业额') return fmtMoneyFull(metrics.revenue || 0);
  return formatLeadSummaryCount(values);
}
function formatRevenueSummaryValue(label, values){
  const h = String(label || '').replace(/\s+/g,'').trim();
  if(!h || h === '客户' || h === '客户名称') return '';
  const nums = values.map(parseSummaryNumber).filter(v=>v != null);
  const sum = nums.reduce((acc, v)=>acc + v, 0);
  return fmtMoneyFull(sum);
}
function formatExposureSummaryValue(label, values){
  const h = String(label || '').replace(/\s+/g,'').trim();
  if(['日期','周次','区域','渠道','类型','标题','增长渠道'].includes(h)) return formatLeadSummaryCount(values);
  if(['发布','阅读·曝光','互动','粉丝增长'].includes(h)){
    const nums = values.map(parseSummaryNumber).filter(v=>v != null);
    const sum = nums.reduce((acc, v)=>acc + v, 0);
    return fmtNum(sum, 0);
  }
  return '';
}
function formatSummaryValue(kind, label, values){
  if(kind === 'text') return '';
  const nums = values.map(parseSummaryNumber).filter(v=>v != null);
  if(!nums.length) return '';
  const raw = kind === 'avg' ? nums.reduce((a,b)=>a+b,0) / nums.length : nums.reduce((a,b)=>a+b,0);
  const sample = values.find(v=>parseSummaryNumber(v) != null) || '';
  const maxDigits = Math.abs(raw) >= 1000 ? 0 : 2;
  let txt = raw.toLocaleString('zh-CN', {maximumFractionDigits:maxDigits});
  if(/%/.test(sample) || /率|ROI|同比|环比|占比/i.test(label)) txt += '%';
  if(kind === 'avg') txt = `均 ${txt}`;
  return txt;
}
function tableSummaryColumns(table){
  const headRow = table.querySelector('thead tr') || table.querySelector('tr');
  if(!headRow) return [];
  return [...headRow.children].map((cell, idx)=>{
    const label = cleanHeaderLabel(cell);
    const metaCol = cell.classList.contains('bulk-th') || cell.classList.contains('lead-star-th') || label === '操作' || label === '未命名列';
    return {idx, label, cell, metaCol};
  }).filter(col=>!col.cell.classList.contains('col-menu-th'));
}
function applyTableSummary(tableId){
  const table = $(tableId);
  if(!table || !table.querySelector('tbody')) return;
  table.closest('.data-scroll')?.querySelectorAll('.table-summary-dock').forEach(el=>{
    if(el.dataset.summaryFor === tableId) el.remove();
  });
  const builtInFoot = table.querySelector('tfoot.table-summary-foot[data-built-in-summary="true"]');
  if(builtInFoot){
    builtInFoot.querySelectorAll('tr').forEach(row=>row.classList.add('table-summary-row'));
    return;
  }
  table.querySelectorAll('tfoot.table-summary-foot').forEach(el=>el.remove());
  const hasBuiltInSummary = !!table.querySelector('tbody tr.sum');
  table.querySelectorAll('tbody tr.sum').forEach(row=>row.classList.add('table-summary-row'));
  if(hasBuiltInSummary) return;
  const cols = tableSummaryColumns(table);
  if(!cols.length) return;
  const dataRows = [...table.querySelectorAll('tbody tr')]
    .filter(row=>!row.classList.contains('table-summary-row') && (row.dataset.leadPageHidden!==undefined || row.dataset.listPageHidden!==undefined || getComputedStyle(row).display !== 'none'));
  const count = dataRows.length;
  const hiddenMap = columnHiddenMap(tableId);
  const labelMetaIndex = ['lead-list','cust-list','exp-list'].includes(tableId) ? cols.findIndex(col=>hiddenMap[col.idx] !== true && col.cell.classList.contains('bulk-th')) : -1;
  let firstVisible = cols.findIndex((col, idx)=>hiddenMap[col.idx] !== true && !col.metaCol && idx !== labelMetaIndex);
  if(firstVisible < 0) firstVisible = cols.findIndex(col=>hiddenMap[col.idx] !== true);
  const activitySummary = tableId === 'act-list' ? activitySummaryMetricsForRows(dataRows) : null;
  const customerSummary = tableId === 'cust-list' ? customerSummaryMetricsForRows(dataRows) : null;
  const cells = cols.map((col, i)=>{
    const hidden = hiddenMap[col.idx] === true;
    const style = hidden ? ' style="display:none"' : '';
    if(col.metaCol){
      if(i === labelMetaIndex) return `<td class="txt"${style}><span class="summary-label"><b>统计</b><span>${count} 行</span></span></td>`;
      return `<td${style}><span class="summary-empty">-</span></td>`;
    }
    if(i === firstVisible && labelMetaIndex < 0){
      return `<td class="txt"${style}><span class="summary-label"><b>统计</b><span>当前视图 ${count} 行</span></span></td>`;
    }
    if(!count) return `<td${style}><span class="summary-cell"><span class="summary-col">${esc(col.label)}</span><b class="summary-muted">—</b></span></td>`;
    const values = dataRows.map(row=>tableCellExportText(row.children[col.idx]));
    const summaryKind = summaryColumnKind(col.label, values);
    const textValue = summaryKind === 'text' ? formatTextSummaryValue(values) : '';
    const value = textValue || (tableId === 'lead-list'
      ? formatLeadSummaryCount(values)
      : (activitySummary
        ? formatActivitySummaryValue(col.label, activitySummary, values)
        : (customerSummary ? formatCustomerSummaryValue(col.label, values, customerSummary)
          : (tableId === 'rev-list'
            ? formatRevenueSummaryValue(col.label, values)
            : (tableId === 'exp-list'
              ? formatExposureSummaryValue(col.label, values)
              : formatSummaryValue(summaryKind, col.label, values))))));
    return `<td${style}><span class="summary-cell" data-summary-export="${esc(value || '—')}"><span class="summary-col">${esc(col.label)}</span><b class="${value?'':'summary-muted'}">${value ? esc(value) : '—'}</b></span></td>`;
  }).join('');
  table.insertAdjacentHTML('beforeend', `<tfoot class="table-summary-foot"><tr class="table-summary-row">${cells}</tr></tfoot>`);
}
function updateTableSummaryDocks(wrap){
  if(!wrap) return;
  wrap.querySelectorAll('.table-summary-dock').forEach(dock=>{
    const table = $(dock.dataset.summaryFor || '');
    if(table) dock.style.width = `${table.scrollWidth}px`;
    dock.style.transform = `translateY(${wrap.scrollTop}px)`;
  });
}
function syncTableSummaryDock(tableId){
  const table = $(tableId);
  const wrap = table?.closest('.data-scroll');
  const foot = table?.querySelector('tfoot.table-summary-foot');
  const row = foot?.querySelector('tr');
  if(!table || !wrap || !row) return;
  wrap.querySelectorAll('.table-summary-dock').forEach(el=>{
    if(el.dataset.summaryFor === tableId) el.remove();
  });
  const headCells = [...(table.querySelector('thead tr')?.children || [])].filter(cell=>!cell.classList.contains('col-menu-th'));
  const widths = headCells.map(cell=>Math.max(0, Math.round(cell.getBoundingClientRect().width || cell.offsetWidth || 0)));
  if(!widths.length) return;
  const clonedRow = row.cloneNode(true);
  [...clonedRow.children].forEach((cell, idx)=>{
    const width = widths[idx] || 0;
    cell.style.width = `${width}px`;
    cell.style.minWidth = `${width}px`;
    cell.style.maxWidth = `${width}px`;
  });
  const dock = document.createElement('div');
  dock.className = 'table-summary-dock';
  dock.dataset.summaryFor = tableId;
  dock.style.width = `${table.scrollWidth}px`;
  dock.innerHTML = `<table aria-hidden="true"><colgroup>${widths.map(w=>`<col style="width:${w}px">`).join('')}</colgroup><tfoot class="table-summary-foot">${clonedRow.outerHTML}</tfoot></table>`;
  wrap.appendChild(dock);
  if(!wrap._summaryDockBound){
    wrap._summaryDockBound = true;
    wrap.addEventListener('scroll', ()=>updateTableSummaryDocks(wrap), {passive:true});
  }
  if(!window._summaryDockResizeBound){
    window._summaryDockResizeBound = true;
    window.addEventListener('resize', ()=>document.querySelectorAll('.data-scroll').forEach(updateTableSummaryDocks), {passive:true});
  }
  updateTableSummaryDocks(wrap);
}
function tableRowUiConfig(tableId){
  const map = {
    'value-table':['value','vv-rows','rows'],
    'pivot-table':['value','pv-rows','pivotRows'],
    'act-list':['activity','af-rows'],
    'lead-list':['lead','lf-rows'],
    'cust-list':['customer','cf-rows'],
    'rev-list':['revenue','rf-rows'],
    'exp-list':['exposure','exf-rows']
  };
  const cfg = map[tableId];
  if(!cfg) return null;
  const ui = cfg[0] === 'value' ? state.valueUi : state.listUi?.[cfg[0]];
  const control = $(cfg[1]);
  return ui && control ? {key:cfg[0], control, ui, prop:cfg[2] || 'rows'} : null;
}
function tableDataRows(table){
  return [...(table?.querySelectorAll('tbody tr') || [])]
    .filter(row=>!row.classList.contains('table-summary-row') && (row.dataset.leadPageHidden!==undefined || row.dataset.listPageHidden!==undefined || getComputedStyle(row).display !== 'none'));
}
function renderTableRowsControl(tableId, count){
  const cfg = tableRowUiConfig(tableId);
  if(!cfg) return 'all';
  const prop = cfg.prop || 'rows';
  if(cfg.ui[prop] == null) cfg.ui[prop] = 6;
  const max = Math.max(0, Number(count || 0));
  const opts = [];
  for(let i=1; i<=max; i++) opts.push(`<option value="${i}">${i}行</option>`);
  opts.push('<option value="all">全部</option>');
  cfg.control.innerHTML = opts.join('');
  const current = String(cfg.ui[prop]);
  const valid = current === 'all' || (Number(current) >= 1 && Number(current) <= max);
  const value = valid ? current : 'all';
  cfg.control.value = value;
  return value;
}
function applyTableVisibleRows(tableId){
  const table = $(tableId);
  const wrap = table?.closest('.data-scroll');
  if(!table || !wrap) return;
  const rows = tableDataRows(table);
  const selected = renderTableRowsControl(tableId, rows.length);
  wrap.classList.remove('is-row-limited');
  wrap.style.maxHeight = '';
  if(selected === 'all' || !rows.length){
    updateTableSummaryDocks(wrap);
    return;
  }
  const limit = Math.max(1, Math.min(rows.length, Number(selected) || 6));
  const head = table.querySelector('thead');
  const foot = table.querySelector('tfoot.table-summary-foot');
  const sample = rows[0];
  const headH = Math.ceil(head?.getBoundingClientRect().height || 44);
  const footH = Math.ceil(foot?.getBoundingClientRect().height || 46);
  const rowH = Math.ceil(sample?.getBoundingClientRect().height || 58);
  wrap.style.maxHeight = `${headH + (rowH * limit) + footH + 6}px`;
  wrap.classList.add('is-row-limited');
  updateTableSummaryDocks(wrap);
}
function syncTableEmptyState(tableId){
  const labels={'act-list':'渠道','lead-list':'线索','cust-list':'客户','rev-list':'营业额','exp-list':'曝光'};
  const label=labels[tableId],table=$(tableId);
  if(!label||!table?.parentElement)return;
  let hint=$(tableId+'-empty-state');
  if(table.tBodies?.[0]?.rows.length){hint?.remove();return;}
  if(!hint){
    hint=document.createElement('div');hint.id=tableId+'-empty-state';hint.className='table-empty-state ui-empty';
    hint.setAttribute('role','status');
    const clearId={'act-list':'af-clear','lead-list':'lf-clear','cust-list':'cf-clear','rev-list':'rf-clear','exp-list':'exf-clear'}[tableId];
    hint.innerHTML=`<svg class="ui-empty-art" viewBox="0 0 100 82" aria-hidden="true"><path class="paper" d="M24 14h46a6 6 0 0 1 6 6v48a6 6 0 0 1-6 6H24a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6z"/><path class="line" d="M30 32h30M30 42h23M30 52h17" stroke-width="3" stroke-linecap="round"/><circle class="accent" cx="73" cy="59" r="15" stroke-width="2"/><path d="m83 70 9 8M68 59h10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg><strong>当前筛选暂无${label}记录</strong><span>请调整筛选条件，或检查是否已录入数据。</span><button type="button" class="toolbtn" data-ui-empty-reset="${clearId}">重置筛选</button>`;
  }
  if(table.nextElementSibling!==hint)table.after(hint);
}
function ensureDirectHeaderDrag(table){
  if(!table || !table.querySelector('thead tr')) return;
  if(!table.id){
    const view=table.closest('.view')?.id || 'global';
    const base=String(table.className || 'table').split(/\s+/).filter(Boolean)[0] || 'table';
    const ordinal=[...document.querySelectorAll(`.view#${CSS.escape(view)} table`)].indexOf(table);
    table.id=`ui-${view.replace(/^view-/,'')}-${base}-${Math.max(0,ordinal)}`.replace(/[^a-zA-Z0-9_-]/g,'-');
  }
  // Tables already handled by enhanceColumnVisibility also get the menu affordance.
  if(table.querySelector('thead th[data-col-header]')) return;
  const head=table.querySelector('thead tr');
  const cells=[...head.children].filter(cell=>!cell.classList.contains('col-menu-th'));
  if(!cells.length) return;
  tagTableColumns(table);
  const order=columnOrder(table.id,cells.length);
  reorderTableColumns(table,order);
  [...table.querySelector('thead tr').children].filter(cell=>!cell.classList.contains('col-menu-th')&&!cell.classList.contains('bulk-th')).forEach((cell,displayIndex)=>{
    cell.draggable=true;
    cell.dataset.colDrag=table.id;
    cell.dataset.colHeader=table.id;
    cell.dataset.colIndex=String(order[displayIndex]);
    cell.setAttribute('aria-grabbed','false');
    cell.title=`${cleanHeaderLabel(cell)}：拖拽调整列顺序`;
  });
}
function enhanceAllDataTableHeaders(){
  document.querySelectorAll('table').forEach(table=>{
    if(!table.querySelector('thead tr')) return;
    ensureDirectHeaderDrag(table);
  });
}

function finishTable(tableId, freezeCount=0){
  const table = $(tableId);
  if(table) table.dataset.freezeCount = String(freezeCount || 0);
  enhanceColumnVisibility(tableId);
  applyTableSummary(tableId);
  applyColumnVisibility(tableId);
  applyTableFreeze(tableId, freezeCount);
  syncTableSummaryDock(tableId);
  applyTableVisibleRows(tableId);
  ensureTableExportButton(tableId);
  syncTableEmptyState(tableId);
}
function applyTableFreezes(){
  finishTable('value-table', state.filters.valueFreeze);
  finishTable('pivot-table', state.filters.pivotFreeze);
  finishTable('act-list', state.listUi.activity.freeze);
  finishTable('lead-list', state.listUi.lead.freeze);
  finishTable('cust-list', state.listUi.customer.freeze);
  finishTable('rev-list', state.listUi.revenue.freeze);
  finishTable('exp-list', state.listUi.exposure?.freeze || 1);
  finishTable('exp-value-table', Number(($('evf-freeze')||{}).value || 1));
  finishTable('exp-region-table', 1);
  finishTable('exp-pivot-table', Number(($('ewf-freeze')||{}).value || 1));
}
function scrollContainerForTable(tableId){
  return $(tableId)?.closest('.data-scroll') || null;
}
function scrollTableX(tableId, dir){
  const box = scrollContainerForTable(tableId);
  if(!box) return;
  const amount = Math.max(260, Math.floor(box.clientWidth * 0.72));
  box.scrollBy({left: amount * Number(dir || 1), behavior:'smooth'});
}
function initHorizontalScrollers(){
  document.querySelectorAll('.data-scroll').forEach(box=>{
    if(box.dataset.dragScrollBound === 'true') return;
    box.dataset.dragScrollBound = 'true';
    let down = false, dragging = false, startX = 0, startLeft = 0;
    box.addEventListener('pointerdown', e=>{
      if(e.button !== 0 || e.target.closest('button,input,select,a,label,summary,details,.col-menu,.col-menu-pop')) return;
      down = true;
      dragging = false;
      startX = e.clientX;
      startLeft = box.scrollLeft;
    });
    box.addEventListener('pointermove', e=>{
      if(!down) return;
      const dx = e.clientX - startX;
      if(!dragging && Math.abs(dx) < 6) return;
      if(!dragging){
        dragging = true;
        box.classList.add('dragging');
        try{ box.setPointerCapture(e.pointerId); }catch(_){}
      }
      box.scrollLeft = startLeft - dx;
    });
    const stop = e=>{
      if(!down) return;
      down = false;
      if(dragging){
        box.dataset.justDragged = 'true';
        box.classList.remove('dragging');
        try{ box.releasePointerCapture(e.pointerId); }catch(_){}
        setTimeout(()=>{ delete box.dataset.justDragged; }, 0);
      }
      dragging = false;
    };
    box.addEventListener('click', e=>{
      if(box.dataset.justDragged === 'true'){
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);
    box.addEventListener('pointerup', stop);
    box.addEventListener('pointercancel', stop);
    box.addEventListener('mouseleave', ()=>{ down = false; dragging = false; box.classList.remove('dragging'); });
  });
}
function renderActivityList(){
  const m = maps();
  const ui = state.listUi.activity;
  const periodOpts = activityListPeriodOpts(ui);
  const hasWindowFilter = periodOpts.period !== 'all' || periodOpts.quarter !== 'all' || periodOpts.month !== 'all';
  normalizeActivitySortUi();
  const filtered = state.data.activities.slice().filter(a=>{
    const q = ui.q.trim().toLowerCase();
    const parent = activityTier3Parent(a, m) || a;
    const t4 = activityTier4Node(a, m);
    const tier2Id = parent.tier2_id || a.tier2_id;
    const t1 = tier1OfTier2(tier2Id);
    const searchable = [a.code, a.name, parent.name, t4?.name, m.t2[tier2Id]?.name, m.t1[t1]?.name, a.date].join(' ').toLowerCase();
    if(q && !searchable.includes(q)) return false;
    if(ui.tier1 !== 'all' && t1 !== ui.tier1) return false;
    if(ui.tier2 !== 'all' && tier2Id !== ui.tier2) return false;
    if(ui.tier3 !== 'all' && parent.code !== ui.tier3) return false;
    if(ui.tier4 !== 'all' && a.tier4_id !== ui.tier4) return false;
    if(!activityHasPeriodSignal(a, periodOpts)) return false;
    return true;
  });
  filtered.sort((a,b)=>{
    const da = derivedActivity(a, periodOpts), db = derivedActivity(b, periodOpts);
    const dir = ui.sortDir === 'asc' ? 'asc' : 'desc';
    const codeTie = String(a.code || '').localeCompare(String(b.code || ''), 'zh-CN');
    const nullableNum = v => (v == null || !isFinite(Number(v))) ? (dir === 'asc' ? Infinity : -Infinity) : Number(v);
    const byNumber = (av,bv) => {
      const va = nullableNum(av), vb = nullableNum(bv);
      return dir === 'asc' ? va - vb : vb - va;
    };
    let primary = 0;
    if(ui.sort === 'date') primary = String(a.date || '').localeCompare(String(b.date || ''));
    else if(ui.sort === 'leads') primary = byNumber(da.leads, db.leads);
    else if(ui.sort === 'cost') primary = byNumber(da.cost, db.cost);
    else if(ui.sort === 'cpl') primary = byNumber(da.cpl, db.cpl);
    else if(ui.sort === 'roi') primary = byNumber(da.roi, db.roi);
    else if(ui.sort === 'name') primary = String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
    if((ui.sort === 'date' || ui.sort === 'name') && dir === 'desc') primary = -primary;
    return primary || codeTie;
  });
  const derivedRows = filtered.map(a=>({a, d:derivedActivity(a, periodOpts)}));
  const listLeadTotal = derivedRows.reduce((sum,row)=>sum + (row.d.leads || 0), 0);
  $('act-count').textContent = `${filtered.length} / ${state.data.activities.length} 条 · 本期线索 ${fmtNum(listLeadTotal,0)}`;
  const rows = derivedRows.map(({a,d})=>{
    const parent = activityTier3Parent(a, m) || a;
    const t4 = activityTier4Node(a, m);
    const t2 = m.t2[parent.tier2_id || a.tier2_id];
    const t1 = t2 ? m.t1[t2.tier1_id] : null;
    const lifetimeSuffix = d.tracking_mode === 'rolling' || (hasWindowFilter && d.lifetime_leads !== d.pool_leads) ? ` / 累计${fmtNum(d.lifetime_leads,0)}` : '';
    const latestText = d.latest_lead_date ? esc(d.latest_lead_date) : '<span class="dim">-</span>';
    const metricLabel = activityMetricModeLabel(activityMetricMode(a));
    const leadTitle = `统计口径 ${metricLabel}；本期手填 ${fmtNum(d.manual_leads,0)}，本期线索池 ${fmtNum(d.pool_leads,0)}；累计线索池 ${fmtNum(d.lifetime_leads,0)}${d.latest_lead_date ? `；最新线索 ${d.latest_lead_date}` : ''}`;
    const signedTitle = `来源客户页中关联到当前三级/四级渠道的签约客户: ${fmtNum(d.customer_signed,0)} 个`;
    const checked = bulkSelection.activity.has(a.code) ? ' checked' : '';
    const costTitle = `总投入 ${fmtMoneyFull(d.cost)}；广告日报实际消耗 ${fmtMoneyFull(d.cost_ad_spend)}（项目预算不计入成本）`;
    return `<tr class="clickable-row" tabindex="0" data-act-row="${esc(a.code)}" title="点击编辑市场渠道"><td class="bulk-td">${bulkCheckHtml({label:`选择市场渠道 ${a.name||a.code}`,kind:'activity',value:a.code,checked:!!checked})}</td><td class="txt">${esc(a.code)}</td><td class="txt">${t1 ? channelLabelHtml('tier1', t1.id) : '<span class="dim">-</span>'}</td><td class="txt">${t2 ? channelLabelHtml('tier2', t2.id) : `<span class="dim">${esc(a.tier2_raw || '-')}</span>`}</td><td class="txt">${activityLevelTagHtml(parent)}</td><td class="txt">${t4 ? tier4TagHtml(t4) : '<span class="dim">-</span>'}</td><td>${esc(a.date||'')}</td><td><span class="pill">${esc(d.tracking_label)}</span></td><td>${latestText}</td><td title="${esc(leadTitle)}">${fmtNum(d.leads,0)}<span class="dim"> (${fmtNum(d.manual_leads,0)}/${fmtNum(d.pool_leads,0)} · ${esc(metricLabel)}${lifetimeSuffix})</span></td><td>${fmtNum(d.valid_customers,0)}</td><td title="${esc(signedTitle)}">${fmtNum(d.signed,0)}</td><td title="${esc(costTitle)}">${fmtMoneyFull(d.cost)}</td><td>${fmtCpl(d.cpl)}</td><td>${fmtMoneyFull(d.rev)}</td><td>${fmtPct(d.roi)}</td><td><span class="row-actions"><button class="toolbtn small" data-edit-act="${esc(a.code)}">编辑</button><button class="toolbtn danger small" data-del-act="${esc(a.code)}">删除</button></span></td></tr>`;
  }).join('');
  const dateSort = `<span class="th-sortwrap">日期<button type="button" class="th-sortbtn ${ui.sort==='date'&&ui.sortDir==='desc'?'active':''}" data-act-date-sort="desc" title="日期倒序">↓</button><button type="button" class="th-sortbtn ${ui.sort==='date'&&ui.sortDir==='asc'?'active':''}" data-act-date-sort="asc" title="日期正序">↑</button></span>`;
  $('act-list').innerHTML = `<thead><tr><th class="bulk-th">${bulkCheckHtml({label:'全选当前市场渠道',kind:'activity',all:true,checked:filtered.length&&filtered.every(a=>bulkSelection.activity.has(a.code))})}</th><th class="txt">编码</th><th class="txt">一级渠道</th><th class="txt">二级渠道</th><th class="txt">三级渠道</th><th class="txt">四级渠道</th><th>${dateSort}</th><th>渠道类型</th><th>最新线索</th><th>线索</th><th>有效客户</th><th>签约客户</th><th>投入（含广告）</th><th>CPL</th><th>归因收入</th><th>ROI</th><th>操作</th></tr></thead><tbody>${rows}</tbody>`;
  renderBulkToolbar('activity', 'act-count', filtered.map(a=>a.code));
  finishTable('act-list', state.listUi.activity.freeze);
  window.DashboardDataLists?.refresh('activity');
}
function leadStatusLabel(v){
  return ({new:'新线索',contacted:'已联系',valid:'有效线索',opportunity:'商机',converted:'已转客户',invalid:'无效',paused:'暂缓'})[v] || v || '-';
}
function leadLevelRank(v){ return ({A:1,B:2,C:3,D:4})[v] || 9; }
function leadMonthValue(l){
  const month = String(l?.date || '').slice(0,7);
  if(validMonthKey(month)) return month;
  return l?.year ? `${l.year}-01` : '';
}
function leadListPeriodOK(l, ui=state.listUi.lead){
  const month = leadMonthValue(l);
  const range = resolvedRangeState(ui, {allowFollow:true});
  return monthRangeOK(month, range.start, range.end);
}
function leadChannelContext(l, m=maps()){
  const activity = m.act[l?.activity_code];
  const tier2 = m.t2[activity?.tier2_id || l?.tier2_id];
  return {activity, tier2, tier1:tier2 ? m.t1[tier2.tier1_id] : null};
}
function leadOwnerMatches(l, owner='all'){
  const value = String(l?.owner || '').trim();
  if(owner === '__unassigned') return !value;
  return !owner || owner === 'all' || value === owner;
}
function leadIsOpportunity(l){
  return l?.is_opportunity === true || ['opportunity','converted'].includes(l?.status);
}
function leadIsConverted(l){
  return l?.status === 'converted' || !!l?.customer_id;
}
function leadSummaryPct(value){
  return `${(Number(value || 0) * 100).toFixed(1)}%`;
}
function leadSummaryDate(value){
  const match = String(value || '').match(/^\d{4}-(\d{2})-(\d{2})$/);
  return match ? `${Number(match[1])}月${match[2]}日` : (value || '-');
}
function leadSummaryRows(){
  const m = maps(), ui = state.listUi.leadSummary || defaultListUi().leadSummary;
  const leads = (state.data.leads || []).filter(l=>leadListPeriodOK(l, ui) && leadOwnerMatches(l, ui.owner));
  const groups = state.data.channels.tier1
    .filter(channel=>channel.active !== false)
    .sort((a,b)=>(a.order ?? 999)-(b.order ?? 999))
    .map(channel=>({id:channel.id,name:channel.name,order:channel.order ?? 999,total:0,valid:0,opportunity:0,converted:0,latest:''}));
  const groupMap = Object.fromEntries(groups.map(group=>[group.id,group]));
  let unclassified = null;
  leads.forEach(lead=>{
    const {tier1} = leadChannelContext(lead, m);
    let group = tier1 ? groupMap[tier1.id] : null;
    if(!group){
      if(!unclassified) unclassified={id:'__unclassified',name:'未归类',order:10000,total:0,valid:0,opportunity:0,converted:0,latest:''};
      group=unclassified;
    }
    group.total += 1;
    if(leadCountsAsValid(lead)) group.valid += 1;
    if(leadIsOpportunity(lead)) group.opportunity += 1;
    if(leadIsConverted(lead)) group.converted += 1;
    if(String(lead.date || '') > group.latest) group.latest = String(lead.date || '');
  });
  if(unclassified) groups.push(unclassified);
  groups.sort((a,b)=>b.total-a.total || a.order-b.order || a.name.localeCompare(b.name,'zh-CN'));
  return {leads,groups};
}
function renderLeadSummary(){
  const table=$('lead-summary-table'), count=$('lead-summary-count');
  if(!table || !count) return;
  const ui=state.listUi.leadSummary || defaultListUi().leadSummary;
  syncRangeControls('ls', ui, {allowFollow:true});
  const owners=leadOwnerOptions();
  if(!['all','__unassigned',...owners].includes(ui.owner)) ui.owner='all';
  $('ls-owner').innerHTML='<option value="all">全部跟进人</option><option value="__unassigned">未分配</option>'+owners.map(owner=>`<option value="${esc(owner)}">${esc(owner)}</option>`).join('');
  $('ls-owner').value=ui.owner;
  const {leads,groups}=leadSummaryRows(), max=Math.max(1,...groups.map(group=>group.total));
  const totals=groups.reduce((sum,group)=>({total:sum.total+group.total,valid:sum.valid+group.valid,opportunity:sum.opportunity+group.opportunity,converted:sum.converted+group.converted}),{total:0,valid:0,opportunity:0,converted:0});
  count.textContent=`${fmtNum(leads.length,0)} 条线索 · ${groups.length} 个一级渠道`;
  const body=groups.length ? groups.map(group=>{
    const share=totals.total ? group.total/totals.total : 0, validRate=group.total ? group.valid/group.total : 0, opportunityRate=group.total ? group.opportunity/group.total : 0;
    const label=group.id==='__unclassified'?'<span class="channel-tag lead-unclassified-tag"><span class="channel-dot"></span>未归类</span>':channelLabelHtml('tier1',group.id);
    return `<tr class="lead-summary-row" tabindex="0" data-lead-summary-drilldown="${esc(group.id)}" aria-label="查看${esc(group.name)}线索明细">
      <td class="lead-summary-channel" data-label="一级渠道">${label}</td>
      <td class="lead-summary-volume" data-label="线索量"><span class="lead-summary-number" data-summary-export="${group.total}">${fmtNum(group.total,0)}</span><span class="lead-summary-bar" aria-hidden="true"><i style="width:${Math.max(3,group.total/max*100).toFixed(1)}%"></i></span></td>
      <td data-label="占比">${leadSummaryPct(share)}</td>
      <td data-label="有效线索 / 有效率"><b>${fmtNum(group.valid,0)}</b><span class="lead-summary-rate"> / ${leadSummaryPct(validRate)}</span></td>
      <td data-label="商机 / 商机率"><b>${fmtNum(group.opportunity,0)}</b><span class="lead-summary-rate"> / ${leadSummaryPct(opportunityRate)}</span></td>
      <td data-label="已转客户"><b>${fmtNum(group.converted,0)}</b></td>
      <td data-label="最新线索">${esc(leadSummaryDate(group.latest))}</td>
      <td class="lead-summary-action" data-label="操作"><button type="button" data-lead-summary-open="${esc(group.id)}">查看明细<i data-lucide="chevron-right" aria-hidden="true"></i></button></td>
    </tr>`;
  }).join('') : '<tr><td colspan="8"><div class="lead-summary-empty"><b>当前范围暂无市场线索</b><span>可以调整时间范围或跟进人后再查看。</span></div></td></tr>';
  table.innerHTML=`<thead><tr><th>一级渠道</th><th>线索量</th><th>占比</th><th>有效线索 / 有效率</th><th>商机 / 商机率</th><th>已转客户</th><th>最新线索</th><th>操作</th></tr></thead><tbody>${body}</tbody><tfoot><tr><th>汇总</th><td><b>${fmtNum(totals.total,0)}</b></td><td><b>${totals.total?'100.0%':'0.0%'}</b></td><td><b>${fmtNum(totals.valid,0)} / ${leadSummaryPct(totals.total?totals.valid/totals.total:0)}</b></td><td><b>${fmtNum(totals.opportunity,0)} / ${leadSummaryPct(totals.total?totals.opportunity/totals.total:0)}</b></td><td><b>${fmtNum(totals.converted,0)}</b></td><td></td><td></td></tr></tfoot>`;
  const statusGrid=$('lead-summary-status-grid');
  if(statusGrid){
    const statuses=['new','contacted','valid','opportunity','converted','invalid','paused'];
    const statusCounts=Object.fromEntries(statuses.map(status=>[status,leads.filter(lead=>lead.status===status).length]));
    const maxStatus=Math.max(1,...Object.values(statusCounts));
    statusGrid.innerHTML=statuses.map(status=>`<div class="lead-summary-status-item"><div><span>${esc(leadStatusLabel(status))}</span><b>${fmtNum(statusCounts[status],0)}</b></div><span class="lead-summary-status-bar"><i data-status="${status}" style="width:${Math.max(statusCounts[status]?5:0,statusCounts[status]/maxStatus*100).toFixed(1)}%"></i></span><small>${leadSummaryPct(leads.length?statusCounts[status]/leads.length:0)}</small></div>`).join('');
  }
  refreshDynamicIcons();
}
function openLeadSummaryDetail(tier1Id){
  const summary=state.listUi.leadSummary || defaultListUi().leadSummary, detail=state.listUi.lead;
  Object.assign(detail,{q:'',rangeMode:summary.rangeMode,rangeStart:summary.rangeStart,rangeEnd:summary.rangeEnd,tier1:tier1Id==='__unclassified'?'all':tier1Id,tier2:'all',activity:'all',status:'all',level:'all',starred:'all',owner:summary.owner});
  renderLeadList();
  window.setEntryWorkspaceMode?.('entry-lead','list',{focus:true});
  if(tier1Id==='__unclassified') toast('未归类线索已进入明细；可通过缺少一级渠道的信息定位');
}
function renderLeadChannelInputs(selectedTier2='', selectedAct=''){
  const d = state.data, m = maps();
  const t1 = $('l-tier1')?.value || '';
  $('l-tier1').innerHTML = '<option value="">请选择</option>' + d.channels.tier1.filter(x=>x.active!==false).sort((a,b)=>a.order-b.order).map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  if(t1) $('l-tier1').value = t1;
  const t2List = $('l-tier1').value ? d.channels.tier2.filter(x=>x.active!==false && x.tier1_id === $('l-tier1').value).sort((a,b)=>a.order-b.order) : [];
  $('l-tier2').innerHTML = `<option value="">${$('l-tier1').value?'请选择':'先选一级渠道'}</option>` + t2List.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  if(selectedTier2 && t2List.some(x=>x.id===selectedTier2)) $('l-tier2').value = selectedTier2;
  $('l-tier2').disabled = !$('l-tier1').value;
  const actList = $('l-tier2').value ? d.activities.filter(a=>!isActivityLeaf(a) && a.tier2_id === $('l-tier2').value && channelEntityActive('tier3', a, m)).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')) || String(a.name||a.code).localeCompare(String(b.name||b.code),'zh-CN')) : [];
  $('l-act').innerHTML = `<option value="">${$('l-tier2').value?'请选择三级渠道':'先选二级渠道'}</option>` + actList.map(a=>`<option value="${esc(a.code)}">${esc(a.name || a.code)}</option>`).join('');
  if(selectedAct && actList.some(a=>a.code===selectedAct)) $('l-act').value = selectedAct;
  $('l-act').disabled = !$('l-tier2').value;
  if($('l-act-add-tier3')) $('l-act-add-tier3').disabled = !$('l-tier2').value;
}
function renderLeadFilterControls(){
  const d = state.data, ui = state.listUi.lead;
  $('lf-q').value = ui.q || '';
  $('lf-tier1').innerHTML = '<option value="all">全部一级渠道</option>' + d.channels.tier1.filter(x=>x.active!==false).sort((a,b)=>a.order-b.order).map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  $('lf-tier1').value = ui.tier1;
  const tier2Enabled = isConcreteChannelValue(ui.tier1);
  const t2s = tier2Enabled ? d.channels.tier2.filter(x=>x.active!==false && x.tier1_id === ui.tier1).sort((a,b)=>a.order-b.order) : [];
  $('lf-tier2').innerHTML = `<option value="all">${tier2Enabled ? '全部二级渠道' : '先选一级渠道'}</option>` + t2s.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
  if(!['all',...t2s.map(x=>x.id)].includes(ui.tier2)) ui.tier2 = 'all';
  $('lf-tier2').value = ui.tier2;
  $('lf-tier2').disabled = !tier2Enabled;
  const activityEnabled = isConcreteChannelValue(ui.tier2);
  const acts = activityEnabled ? d.activities.filter(a=>{
    if(isActivityLeaf(a)) return false;
    const t1 = tier1OfTier2(a.tier2_id);
    if(ui.tier1 !== 'all' && t1 !== ui.tier1) return false;
    if(ui.tier2 !== 'all' && a.tier2_id !== ui.tier2) return false;
    return true;
  }).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')) || String(a.name||a.code).localeCompare(String(b.name||b.code),'zh-CN')) : [];
  $('lf-act').innerHTML = `<option value="all">${activityEnabled ? '全部三级渠道' : '先选二级渠道'}</option>` + acts.map(a=>`<option value="${esc(a.code)}">${esc(a.name || a.code)}</option>`).join('');
  if(!['all',...acts.map(a=>a.code)].includes(ui.activity)) ui.activity = 'all';
  $('lf-act').value = ui.activity;
  $('lf-act').disabled = !activityEnabled;
  syncRangeControls('lf', ui, {allowFollow:true});
  $('lf-status').innerHTML = '<option value="all">全部状态</option>' + ['new','contacted','valid','opportunity','converted','invalid','paused'].map(s=>`<option value="${s}">${leadStatusLabel(s)}</option>`).join('');
  $('lf-status').value = ui.status;
  $('lf-level').innerHTML = '<option value="all">全部等级</option><option>A</option><option>B</option><option>C</option><option>D</option>';
  $('lf-level').value = ui.level;
  if(!['all','starred','unstarred'].includes(ui.starred)) ui.starred = 'all';
  $('lf-starred').value = ui.starred;
  const owners = leadOwnerOptions();
  if(!['all','__unassigned',...owners].includes(ui.owner)) ui.owner = 'all';
  $('lf-owner').innerHTML = '<option value="all">全部跟进人</option><option value="__unassigned">未分配</option>' + owners.map(o=>`<option value="${esc(o)}">${esc(o)}</option>`).join('');
  $('lf-owner').value = ui.owner;
  $('lf-sort').value = ui.sort;
  $('lf-freeze').value = ui.freeze;
}
function renderLeadList(){
  if(!$('lead-list')) return;
  const m = maps(), ui = state.listUi.lead;
  renderLeadFilterControls();
  const rows = (state.data.leads || []).filter(l=>{
    const {activity:a,tier2:t2,tier1:t1} = leadChannelContext(l, m);
    const q = ui.q.trim().toLowerCase();
    const linked = leadLinkedCustomer(l, {auto:true});
    const text = [l.id,l.company,linked?.name,linked?.short,l.contact,l.phone,l.wechat,l.email,l.website,l.type,l.customer_profile,leadDemandText(l),leadCountryText(l),l.owner,l.note,a?.name,t2?.name,t1?.name,l.is_opportunity?'商机':''].join(' ').toLowerCase();
    if(q && !text.includes(q)) return false;
    if(ui.tier1 !== 'all' && t1?.id !== ui.tier1) return false;
    if(ui.tier2 !== 'all' && t2?.id !== ui.tier2) return false;
    if(ui.activity !== 'all' && l.activity_code !== ui.activity) return false;
    if(!leadListPeriodOK(l, ui)) return false;
    if(ui.status !== 'all' && l.status !== ui.status) return false;
    if(ui.level !== 'all' && l.level !== ui.level) return false;
    if(ui.starred === 'starred' && !l.starred) return false;
    if(ui.starred === 'unstarred' && l.starred) return false;
    if(!leadOwnerMatches(l, ui.owner)) return false;
    return true;
  });
  rows.sort((a,b)=>{
    if(ui.sort === 'date_asc') return String(a.date||'').localeCompare(String(b.date||''));
    if(ui.sort === 'star_desc') return Number(!!b.starred)-Number(!!a.starred) || String(b.date||'').localeCompare(String(a.date||''));
    if(ui.sort === 'level_asc') return leadLevelRank(a.level)-leadLevelRank(b.level) || String(b.date||'').localeCompare(String(a.date||''));
    return String(b.date||'').localeCompare(String(a.date||''));
  });
  const allLeads=state.data.leads || [], starredTotal=allLeads.filter(l=>l.starred).length, starredVisible=rows.filter(l=>l.starred).length;
  $('lead-count').textContent = `${rows.length} / ${allLeads.length} 条${starredTotal ? ` · 星标 ${starredVisible}/${starredTotal}` : ''}`;
  $('lead-list').innerHTML = `<thead><tr><th class="bulk-th">${bulkCheckHtml({label:'全选当前市场线索',kind:'lead',all:true,checked:rows.length&&rows.every(l=>bulkSelection.lead.has(l.id))})}</th><th class="lead-star-th" aria-label="星标">星标</th><th>日期</th><th class="txt">一级渠道</th><th class="txt">二级渠道</th><th class="txt">三级渠道</th><th class="txt">公司</th><th class="txt">关联客户</th><th class="txt">官网</th><th>联系人</th><th>联系方式</th><th>类型</th><th class="txt">客户画像</th><th>需求国家</th><th>产品需求</th><th>商机</th><th>等级</th><th>状态</th><th>跟进人</th><th>操作</th></tr></thead><tbody>${rows.map(l=>{
    const {activity:a,tier2:t2,tier1:t1} = leadChannelContext(l, m);
    const contact = [l.phone,l.wechat,l.email].filter(Boolean).join(' / ') || '-';
    const linked = leadLinkedCustomer(l, {auto:true});
    const linkedHtml = linked ? `<span class="pill">${esc(linked.short || linked.name || linked.id)}</span>` : '<span class="dim">-</span>';
    const checked = bulkSelection.lead.has(l.id) ? ' checked' : '';
    return `<tr class="clickable-row ${l.starred?'lead-row-starred':''}" tabindex="0" data-lead-row="${esc(l.id)}" title="点击编辑线索"><td class="bulk-td">${bulkCheckHtml({label:`选择线索 ${l.company||l.contact||l.id}`,kind:'lead',value:l.id,checked:!!checked})}</td><td class="lead-star-cell">${leadStarButtonHtml(l)}</td><td>${esc(l.date||'')}</td><td class="txt">${t1 ? channelLabelHtml('tier1', t1.id) : '-'}</td><td class="txt">${t2 ? channelLabelHtml('tier2', t2.id) : '-'}</td><td class="txt">${a ? activityLevelTagHtml(a) : '-'}</td><td class="txt lead-company-cell">${esc(l.company||'-')}</td><td class="txt">${linkedHtml}</td><td class="txt">${websiteCellHtml(l.website)}</td><td>${esc(l.contact||'-')}</td><td>${esc(contact)}</td><td>${esc(l.type||'-')}</td><td class="txt">${esc(l.customer_profile||'-')}</td><td class="txt">${esc(leadCountryText(l) || '-')}</td><td class="txt">${esc(leadDemandText(l) || '-')}</td><td>${l.is_opportunity ? '<span class="pill">是</span>' : '<span class="dim">否</span>'}</td><td><span class="pill">${esc(l.level||'-')}</span></td><td>${esc(leadStatusLabel(l.status))}</td><td>${esc(l.owner||'-')}</td><td><span class="row-actions"><button class="toolbtn small" data-edit-lead="${esc(l.id)}">编辑</button><button class="toolbtn danger small" data-del-lead="${esc(l.id)}">删除</button></span></td></tr>`;
  }).join('')}</tbody>`;
  renderBulkToolbar('lead', 'lead-count', rows.map(l=>l.id));
  finishTable('lead-list', state.listUi.lead.freeze);
}
function renderCustomerList(){
  const m = maps();
  const ui = state.listUi.customer;
  const filtered = state.data.customers.slice().filter(c=>{
    const q = ui.q.trim().toLowerCase();
    const t1 = tier1OfTier2(c.tier2_id);
    const channelIssues = customerChannelIssueDetails(c, m);
    const actSearch = (c.activity_codes || []).map(code=>{
      const a = m.act[code], t2 = m.t2[a?.tier2_id];
      return [code, a?.name, t2?.name].join(' ');
    }).join(' ');
    const issueSearch = channelIssues.flatMap(x=>[x.label,x.detail]).join(' ');
    const searchable = [c.name, c.short, c.contact, c.contact_info, c.owner, c.note, (c.product || []).join(' '), (c.channel_tags || []).join(' '), m.t2[c.tier2_id]?.name, m.t1[t1]?.name, actSearch, issueSearch].join(' ').toLowerCase();
    if(q && !searchable.includes(q)) return false;
    if(!customerChannelFilterOK(c, {tier1:ui.tier1, tier2:ui.tier2, tier3:'all'}, m)) return false;
    if(ui.product !== 'all' && !(c.product || []).includes(ui.product)) return false;
    if(!customerListPeriodOK(c, ui)) return false;
    if(ui.activity !== 'all' && !(c.activity_codes || []).includes(ui.activity)) return false;
    if(ui.channelStatus === 'normal' && channelIssues.length) return false;
    if(ui.channelStatus === 'issue' && !channelIssues.length) return false;
    const owner = String(c.owner || '').trim();
    if(ui.owner === '__unassigned' && owner) return false;
    if(ui.owner && ui.owner !== 'all' && ui.owner !== '__unassigned' && owner !== ui.owner) return false;
    return true;
  });
  filtered.sort((a,b)=>{
    if(ui.sort === 'sign_asc') return String(a.sign_date || '').localeCompare(String(b.sign_date || '')) || String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
    if(ui.sort === 'revenue_desc') return customerRevenueTotal(b.id,false) - customerRevenueTotal(a.id,false) || String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
    if(ui.sort === 'name_asc') return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
    return String(b.sign_date || '').localeCompare(String(a.sign_date || '')) || String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
  });
  const issueCount = filtered.filter(c=>customerChannelIssueDetails(c, m).length).length;
  $('cust-count').textContent = `${filtered.length} / ${state.data.customers.length} 个 · 异常渠道 ${issueCount} 个`;
  const rows = filtered.map(c=>{
    const note = String(c.note || '').trim();
    const checked = bulkSelection.customer.has(c.id) ? ' checked' : '';
    const issues = customerChannelIssueDetails(c, m);
    return `<tr class="clickable-row ${issues.length?'customer-channel-issue-row':''}" tabindex="0" data-cust-row="${esc(c.id)}" title="${issues.length?'渠道异常，点击编辑核对':'点击编辑客户'}"><td class="bulk-td">${bulkCheckHtml({label:`选择客户 ${c.name||c.id}`,kind:'customer',value:c.id,checked:!!checked})}</td><td class="txt">${esc(c.name)}</td><td class="txt">${esc(c.short||'')}</td><td class="txt customer-contact-cell"><b>${esc(c.contact||'-')}</b><small>${esc(c.contact_info||'未填写联系方式')}</small></td><td>${esc(c.sign_date||'')}</td><td class="txt">${(c.product||[]).map(p=>productTagHtml(p)).join('') || '-'}</td><td class="txt">${customerChannelBadgesHtml(c)}</td><td>${customerChannelStatusHtml(c,m)}</td><td class="txt">${esc(c.owner||'-')}</td><td class="txt"><span class="note-cell" title="${esc(note)}">${note ? esc(note) : '-'}</span></td><td>${fmtMoneyFull(customerRevenueTotal(c.id,false))}</td><td><span class="row-actions"><button class="toolbtn small" data-edit-cust="${esc(c.id)}">编辑</button><button class="toolbtn danger small" data-del-cust="${esc(c.id)}">删除</button></span></td></tr>`;
  }).join('');
  $('cust-list').innerHTML = `<thead><tr><th class="bulk-th">${bulkCheckHtml({label:'全选当前市场客户',kind:'customer',all:true,checked:filtered.length&&filtered.every(c=>bulkSelection.customer.has(c.id))})}</th><th class="txt">客户名称</th><th class="txt">简称</th><th class="txt">联系人 / 联系方式</th><th>签约时间</th><th class="txt">产品</th><th class="txt">渠道</th><th>渠道状态</th><th class="txt">跟进人</th><th class="txt">备注</th><th>总营业额</th><th>操作</th></tr></thead><tbody>${rows}</tbody>`;
  renderBulkToolbar('customer', 'cust-count', filtered.map(c=>c.id));
  finishTable('cust-list', state.listUi.customer.freeze);
  window.DashboardDataLists?.refresh('customer');
}
function trendColor(i){
  const colors = ['#2563eb','#16a34a','#dc2626','#d97706','#7c3aed','#0891b2','#be185d','#4f46e5','#0f766e','#9333ea'];
  return colors[i % colors.length];
}
function revenueRankScope(){
  const mode = state.listUi.revenue.trendMode || 'all';
  const limit = Math.max(1, Math.min(99, Number(state.listUi.revenue.trendN || 5)));
  return {mode, limit, label: mode === 'top' ? `营业额前${limit}` : (mode === 'bottom' ? `营业额后${limit}` : '全部客户')};
}
function revenueRankedRows(customerRows, includeZeroAll=false){
  const {mode, limit} = revenueRankScope();
  const positiveRows = customerRows.filter(r=>r.total > 0);
  if(mode === 'top') return positiveRows.slice().sort((a,b)=>b.total-a.total).slice(0,limit);
  if(mode === 'bottom') return positiveRows.slice().sort((a,b)=>a.total-b.total).slice(0,limit);
  return includeZeroAll ? customerRows : positiveRows;
}
function renderRevenueTrend(months, customerRows){
  const wrap = $('rev-trend');
  if(!wrap) return;
  const {mode, limit, label} = revenueRankScope();
  if($('rf-trend-mode')) $('rf-trend-mode').value = mode;
  if($('rf-trend-n')) $('rf-trend-n').value = limit;
  const rows = revenueRankedRows(customerRows);
  const scope = `当前筛选下${label}`;
  if(!months.length || !rows.length){
    wrap.innerHTML = `<div class="trend-head"><div class="trend-title">营业额走势</div><span class="trend-note">${scope}</span></div><div class="trend-box"><div class="trend-empty">当前筛选条件下暂无可展示的营业额走势</div></div>`;
    return;
  }
  const width = Math.max(760, 120 + months.length * 70);
  const height = 360;
  const pad = {l:72,r:28,t:28,b:58};
  const plotW = width - pad.l - pad.r;
  const plotH = height - pad.t - pad.b;
  const maxVal = Math.max(1, ...rows.flatMap(row=>months.map(mon=>row.months[mon] || 0)));
  const niceMax = maxVal <= 0 ? 1 : maxVal * 1.08;
  const x = i => pad.l + (months.length === 1 ? plotW / 2 : i * plotW / (months.length - 1));
  const y = v => pad.t + plotH - ((v || 0) / niceMax * plotH);
  const ticks = [0,.25,.5,.75,1].map(p=>{
    const val = niceMax * p;
    const yy = y(val);
    return `<line class="trend-grid" x1="${pad.l}" y1="${yy}" x2="${width-pad.r}" y2="${yy}"></line><text class="trend-label" x="${pad.l-10}" y="${yy+4}" text-anchor="end">${esc(fmtMoney(val))}</text>`;
  }).join('');
  const xLabels = months.map((mon,i)=>{
    const xx = x(i);
    return `<text class="trend-label" x="${xx}" y="${height-24}" text-anchor="middle">${esc(mon)}</text>`;
  }).join('');
  const lines = rows.map((row,idx)=>{
    const color = trendColor(idx);
    const pts = months.map((mon,i)=>`${x(i)},${y(row.months[mon] || 0)}`).join(' ');
    const dots = months.map((mon,i)=>{
      const v = row.months[mon] || 0;
      return `<circle class="trend-dot" cx="${x(i)}" cy="${y(v)}" r="${v ? 3.5 : 2.2}" fill="${color}"><title>${esc(row.name)} · ${esc(mon)} · ¥${esc(fmtMoneyFull(v))}</title></circle>`;
    }).join('');
    return `<polyline class="trend-line" data-trend-idx="${idx}" points="${pts}" stroke="${color}"><title>${esc(row.name)} · 合计 ¥${esc(fmtMoneyFull(row.total))}</title></polyline>${dots}`;
  }).join('');
  const showLegend = state.listUi.revenue.trendShowLegend === true;
  const legend = rows.map((row,idx)=>`<span data-trend-idx="${idx}" title="${esc(row.fullName)}"><i class="legend-dot" style="background:${trendColor(idx)}"></i>${esc(row.name)} ¥${esc(fmtMoney(row.total))}</span>`).join('');
  const legendBlock = `<div class="trend-legend-toggle"><button class="toolbtn small" id="rf-trend-legend">${showLegend ? '隐藏图例' : '显示全部图例'}</button><span class="trend-note">点击折线高亮并显示客户简称</span></div>` +
    (showLegend ? `<div class="trend-legend">${legend}</div>` : '');
  wrap.innerHTML = `<div class="trend-head"><div class="trend-title">营业额走势</div><span class="trend-note">${scope} · ${rows.length} 个客户 · ${months[0]} 至 ${months[months.length-1]}</span></div>
    <div class="trend-box"><svg class="trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="客户营业额走势图">
      ${ticks}
      <line class="trend-axis" x1="${pad.l}" y1="${pad.t}" x2="${pad.l}" y2="${height-pad.b}"></line>
      <line class="trend-axis" x1="${pad.l}" y1="${height-pad.b}" x2="${width-pad.r}" y2="${height-pad.b}"></line>
      ${xLabels}${lines}
    </svg>${legendBlock}</div>`;
  bindTrendInteractions(wrap, rows, {width, pad, x, y, months});
}

function bindTrendInteractions(wrap, rows, geo){
  const svg = wrap.querySelector('.trend-svg');
  if(!svg) return;
  let active = null;
  const setActive = idx => {
    active = (active === idx) ? null : idx;
    svg.classList.toggle('has-active', active != null);
    svg.querySelectorAll('[data-trend-idx]').forEach(el=>{
      el.classList.toggle('is-active', Number(el.getAttribute('data-trend-idx')) === active);
    });
    wrap.querySelectorAll('.trend-legend span').forEach(el=>{
      el.classList.toggle('active', Number(el.getAttribute('data-trend-idx')) === active);
    });
    const old = svg.querySelector('.trend-active-label');
    if(old) old.remove();
    if(active != null){
      const row = rows[active];
      const lastIdx = geo.months.length - 1;
      let li = lastIdx;
      while(li > 0 && !(row.months[geo.months[li]] > 0)) li--;
      const px = geo.x(li), py = geo.y(row.months[geo.months[li]] || 0);
      const txt = `${row.name} ¥${fmtMoney(row.total)}`;
      const wEst = 12 + txt.length * 7.4;
      const lx = Math.min(px + 8, geo.width - geo.pad.r - wEst);
      const g = document.createElementNS('http://www.w3.org/2000/svg','g');
      g.setAttribute('class','trend-active-label');
      g.innerHTML = `<rect class="lbl-bg" x="${lx}" y="${py-26}" width="${wEst}" height="20" rx="5"></rect><text x="${lx+6}" y="${py-12}">${esc(txt)}</text>`;
      svg.appendChild(g);
    }
  };
  svg.querySelectorAll('.trend-line').forEach(line=>{
    line.addEventListener('click', ()=>setActive(Number(line.getAttribute('data-trend-idx'))));
  });
  wrap.querySelectorAll('.trend-legend span').forEach(sp=>{
    sp.addEventListener('click', ()=>setActive(Number(sp.getAttribute('data-trend-idx'))));
  });
  const toggle = wrap.querySelector('#rf-trend-legend');
  if(toggle) toggle.addEventListener('click', ()=>{
    state.listUi.revenue.trendShowLegend = !state.listUi.revenue.trendShowLegend;
    persist(); renderRevenueList();
  });
}
function renderRevenueList(){
  const m = maps();
  const ui = state.listUi.revenue;
  const chanCtx = { tier1: ui.tier1 || 'all', tier2: ui.tier2 || 'all', tier3: ui.tier3 || 'all' };
  const chanActive = chanCtx.tier1 !== 'all' || chanCtx.tier2 !== 'all' || chanCtx.tier3 !== 'all';
  const q = ui.q.trim().toLowerCase();
  const filteredCustomers = state.data.customers.slice().filter(c=>{
    const searchable = [c.id, c.seq, c.short, c.name, (c.product || []).join(' ')].join(' ').toLowerCase();
    if(q && !searchable.includes(q)) return false;
    if(chanActive && !customerChannelFilterOK(c, chanCtx, m)) return false;
    return true;
  });
  const uiRange = resolvedRangeState(ui, {allowFollow:true});
  const customerIdSet = new Set(filteredCustomers.filter(c=>ui.rangeDimension === 'signed_customer'
    ? customerSignedPeriodOK(c, {period:'all',rangeStart:uiRange.start,rangeEnd:uiRange.end})
    : true).map(c=>c.id));
  const scopedCustomers = filteredCustomers.filter(c=>customerIdSet.has(c.id));
  const filtered = state.data.revenues.slice().filter(r=>{
    if(!customerIdSet.has(r.customer)) return false;
    if(ui.rangeDimension === 'signed_customer') return true;
    if(!revenuePeriodOK(r.month, {
      period:'all', rangeStart:uiRange.start, rangeEnd:uiRange.end
    })) return false;
    return true;
  });
  let months = [...new Set(filtered.map(r=>r.month).filter(Boolean))].sort();
  if(!months.length && uiRange.start && uiRange.end) months = monthKeysInRange(uiRange);
  const byCustomer = new Map();
  scopedCustomers.forEach(c=>{
    const name = c.short || c.name || c.id;
    byCustomer.set(c.id, {id:c.id, name, fullName:c.name || name, months:{}, total:0, latest:'', earliest:'', hasRevenue:false});
  });
  filtered.forEach(r=>{
    const c = m.cust[r.customer];
    const name = c?.short || c?.name || r.customer;
    if(!byCustomer.has(r.customer)) byCustomer.set(r.customer, {id:r.customer, name, fullName:c?.name || name, months:{}, total:0, latest:'', earliest:''});
    const row = byCustomer.get(r.customer);
    row.months[r.month] = (row.months[r.month] || 0) + (n(r.amount) || 0);
    row.total += n(r.amount) || 0;
    row.hasRevenue = true;
    if(!row.latest || String(r.month).localeCompare(row.latest) > 0) row.latest = r.month;
    if(!row.earliest || String(r.month).localeCompare(row.earliest) < 0) row.earliest = r.month;
  });
  const customerRows = [...byCustomer.values()];
  customerRows.sort((a,b)=>{
    if(ui.sort === 'month_asc') return String(a.earliest).localeCompare(String(b.earliest)) || String(a.name).localeCompare(String(b.name), 'zh-CN');
    if(ui.sort === 'amount_desc') return b.total - a.total || String(a.name).localeCompare(String(b.name), 'zh-CN');
    if(ui.sort === 'customer_asc') return String(a.name).localeCompare(String(b.name), 'zh-CN');
    return String(b.latest).localeCompare(String(a.latest)) || (b.total > 0) - (a.total > 0) || String(a.name).localeCompare(String(b.name), 'zh-CN');
  });
  const visibleRows = revenueRankedRows(customerRows, true);
  const visibleIds = new Set(visibleRows.map(r=>r.id));
  const visibleFiltered = filtered.filter(r=>visibleIds.has(r.customer));
  $('rev-count').textContent = `${visibleRows.length} / ${state.data.customers.length} 客户`;
  const totalAmount = visibleFiltered.reduce((s,r)=>s+(n(r.amount)||0),0);
  const customerCount = visibleRows.length;
  const avgAmount = visibleFiltered.length ? totalAmount / visibleFiltered.length : null;
  const visibleMonths = months;
  // 表格列按月份倒序(最近的月份排在最前列); 走势图仍用时间正序
  const displayMonths = [...visibleMonths].reverse();
  const monthRange = visibleMonths.length ? (visibleMonths[0] === visibleMonths[visibleMonths.length-1] ? visibleMonths[0] : `${visibleMonths[0]} 至 ${visibleMonths[visibleMonths.length-1]}`) : '-';
  const dimensionLabel = ui.rangeDimension === 'signed_customer' ? '签约客户时间' : '营业额月份';
  $('rev-summary').innerHTML = [
    ['时间口径', dimensionLabel, ''],
    ['筛选后营业额', '¥' + fmtMoneyFull(totalAmount), 'primary'],
    ['收入明细', `${visibleFiltered.length} 条`, ''],
    ['客户数', `${customerCount} 个`, ''],
    ['单条平均', avgAmount == null ? '-' : '¥' + fmtMoneyFull(avgAmount), ''],
    ['月份范围', monthRange, ''],
  ].map(x=>`<div class="summary-item ${x[2]}"><div class="lbl">${x[0]}</div><div class="val">${x[1]}</div></div>`).join('');
  const rows = visibleRows.map(row=>{
    const monthCells = displayMonths.map(mon=>{
      const amount = row.months[mon];
      if(amount == null) return '<td>-</td>';
      return `<td><span class="rev-cell">${fmtMoneyFull(amount)}</span></td>`;
    }).join('');
    const checked = bulkSelection.revenue.has(row.id) ? ' checked' : '';
    return `<tr class="clickable-row" tabindex="0" data-rev-row="${esc(row.id)}" title="点击编辑/录入营业额"><td class="bulk-td">${bulkCheckHtml({label:`选择客户营业额 ${row.fullName||row.name||row.id}`,kind:'revenue',value:row.id,checked:!!checked})}</td><td class="txt"><span title="${esc(row.fullName)}">${esc(row.name)}</span></td>${monthCells}<td>${fmtMoneyFull(row.total)}</td><td><span class="row-actions"><button class="toolbtn small" data-edit-rev-cust="${esc(row.id)}">编辑</button><button class="toolbtn danger small" data-del-rev-cust="${esc(row.id)}">删除</button></span></td></tr>`;
  }).join('');
  const monthHeads = displayMonths.map(mon=>`<th>${esc(mon)}</th>`).join('');
  $('rev-list').innerHTML = `<thead><tr><th class="bulk-th">${bulkCheckHtml({label:'全选当前客户营业额',kind:'revenue',all:true,checked:visibleRows.length&&visibleRows.every(r=>bulkSelection.revenue.has(r.id))})}</th><th class="txt">客户</th>${monthHeads}<th>总计</th><th>操作</th></tr></thead><tbody>${rows}</tbody>`;
  $('rev-list').style.minWidth = `${Math.max(1000, 180 + displayMonths.length * 130 + 240)}px`;
  renderBulkToolbar('revenue', 'rev-count', visibleRows.map(r=>r.id));
  finishTable('rev-list', state.listUi.revenue.freeze);
  renderRevenueTrend(visibleMonths, visibleRows);
  window.DashboardDataLists?.refresh('revenue');
}
