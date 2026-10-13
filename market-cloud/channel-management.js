/* Canonical module extracted from dashboard-app.js; loaded before app boot. */
function channelManagerUi(){
  state.channelUi = Object.assign({section:'hierarchy', q:'', status:'all', selectedType:'tier1', selectedId:null, selectedIssueKey:null, collapsed:{}, refOpenKey:null, metricOpenKey:null, t4ParentDraft:null}, state.channelUi || {});
  state.channelUi.collapsed = state.channelUi.collapsed || {};
  if(!['hierarchy','media'].includes(state.channelUi.section)) state.channelUi.section = 'hierarchy';
  if(!['all','active','inactive'].includes(state.channelUi.status)) state.channelUi.status = 'all';
  return state.channelUi;
}
function cloneChannelUi(){ return clone(channelManagerUi()); }
async function persistChannelChange(beforeData, beforeUi, label, failurePrefix='渠道保存失败', button=null){
  const editor = $('chan-editor');
  if(editor){ editor.inert=true; editor.setAttribute('aria-busy','true'); }
  try{
    return await persistStateChange(beforeData,label,{button,failurePrefix,onRollback:()=>{state.channelUi=beforeUi;}});
  }finally{
    if(editor){ editor.inert=false; editor.removeAttribute('aria-busy'); }
  }
}
function channelKey(type, id){ return `${type}:${id || ''}`; }
function channelIssueKey(item){ return `${item?.type || ''}:${item?.id || ''}`; }
const CHANNEL_DELETE_RETENTION_DAYS = 30;
function channelDeletedLabels(d=state.data){
  const cutoff = Date.now() - CHANNEL_DELETE_RETENTION_DAYS * 86400000;
  return (d.meta?.deleted_channel_labels || []).filter(x=>{
    const t = Date.parse(x.deleted_at || '');
    return Number.isFinite(t) && t >= cutoff;
  });
}
function rememberDeletedChannelLabel(type, item, reason='手动删除'){
  if(!item) return;
  const d = state.data;
  d.meta = d.meta || {};
  const list = channelDeletedLabels(d);
  const id = item.id || item.code || item.name || safeId('DELCH');
  const key = `${type}:${id}`;
  const label = {
    key, type, id,
    name:item.name || item.code || item.id || id,
    reason,
    deleted_at:new Date().toISOString(),
    snapshot:JSON.parse(JSON.stringify(item))
  };
  d.meta.deleted_channel_labels = [label, ...list.filter(x=>x.key !== key)].slice(0, 200);
}
function channelOrphanItems(d=state.data, m=maps()){
  const items = [];
  (d.channels.tier2 || []).forEach(t2=>{
    if(!m.t1[t2.tier1_id]){
      items.push({type:'tier2', id:t2.id, name:t2.name || t2.id, reason:'缺少归属一级', rawParent:t2.tier1_id || '未填写', kind:'missing'});
    }
  });
  (d.activities || []).filter(a=>!isActivityLeaf(a)).forEach(a=>{
    if(!m.t2[a.tier2_id]){
      items.push({type:'tier3', id:a.code, name:a.name || a.code, reason:'缺少归属二级', rawParent:a.tier2_id || '未填写', kind:'missing'});
    }
  });
  (d.channels.tier4 || []).forEach(t4=>{
    if(!m.act[t4.tier3_code]){
      items.push({type:'tier4', id:t4.id, name:t4.name || t4.id, reason:t4.tier3_code ? '缺少归属三级' : '未启用、未分类', rawParent:t4.tier3_code || '未填写', kind:'missing'});
    }
  });
  return items;
}
function channelIssueItems(d=state.data, m=maps()){
  const items = [];
  const seen = new Set();
  const add = item=>{
    const key = channelKey(item.type, item.id);
    if(seen.has(key)) return;
    seen.add(key);
    items.push(item);
  };
  channelOrphanItems(d, m).forEach(item=>add(item));
  historicalChannelIssueItems(d, m).forEach(item=>add(item));
  (d.channels.tier1 || []).forEach(t1=>{
    if(t1.active === false) add({type:'tier1', id:t1.id, name:t1.name || t1.id, reason:'已停用', rawParent:'-', kind:'stop', tier1:t1.id});
  });
  (d.channels.tier2 || []).forEach(t2=>{
    const t1 = m.t1[t2.tier1_id];
    if(!t1) return;
    if(t2.active === false) add({type:'tier2', id:t2.id, name:t2.name || t2.id, reason:'已停用', rawParent:t1.name || t2.tier1_id, kind:'stop', tier1:t2.tier1_id});
    else if(t1.active === false) add({type:'tier2', id:t2.id, name:t2.name || t2.id, reason:'随一级停用', rawParent:t1.name || t2.tier1_id, kind:'stop', tier1:t2.tier1_id});
  });
	  (d.activities || []).filter(a=>!isActivityLeaf(a)).forEach(a=>{
	    const t2 = m.t2[a.tier2_id];
	    const t1 = t2 ? m.t1[t2.tier1_id] : null;
	    if(!t2 || !t1) return;
	    if(a.active === false) add({type:'tier3', id:a.code, name:a.name || a.code, reason:'已停用', rawParent:t2.name || a.tier2_id, kind:'stop', tier1:t1.id});
	    else if(t2.active === false) add({type:'tier3', id:a.code, name:a.name || a.code, reason:'随二级停用', rawParent:t2.name || a.tier2_id, kind:'stop', tier1:t1.id});
	    else if(t1.active === false) add({type:'tier3', id:a.code, name:a.name || a.code, reason:'随一级停用', rawParent:t1.name || t1.id, kind:'stop', tier1:t1.id});
	  });
  (d.channels.tier4 || []).forEach(t4=>{
    const parent = m.act[t4.tier3_code];
    const t2 = parent ? m.t2[parent.tier2_id] : null;
    const t1 = t2 ? m.t1[t2.tier1_id] : null;
    if(!parent || !t2 || !t1) return;
    if(t4.active === false) add({type:'tier4', id:t4.id, name:t4.name || t4.id, reason:'已停用', rawParent:parent.name || t4.tier3_code, kind:'stop', tier1:t1.id});
    else if(!channelEntityActive('tier3', parent, m)) add({type:'tier4', id:t4.id, name:t4.name || t4.id, reason:'随上级停用', rawParent:parent.name || t4.tier3_code, kind:'stop', tier1:t1.id});
  });
  return items;
}
function channelIssueTypeLabel(type){
  if(type === 'tier1') return '一级';
  if(type === 'tier2') return '二级';
  if(type === 'tier3') return '三级';
  if(type === 'tier4') return '四级';
  return '历史标签';
}
function channelIssueStatus(item){
  const reason = String(item?.reason || '');
  if(item?.kind === 'deleted') return '删除';
  if(item?.kind === 'stop') return reason.includes('随') ? '随停用' : '停用';
  if(reason.includes('未启用')) return '未启用';
  if(reason.includes('缺少归属') || reason.includes('未分类')) return '未归类';
  if(reason.includes('不存在')) return '引用异常';
  if(item?.type === 'history') return '历史标签';
  return '需确认';
}
function channelLabelKey(value){
  return String(value || '').trim().toLowerCase().replace(/\s+/g, '').replace(/[／/|,，、;；]/g, '');
}
function historicalChannelIssueItems(d=state.data, m=maps()){
  const items = [];
  const tagMap = d.meta?.tag_to_code_map || {};
  const push = (id, name, reason, rawParent, kind='missing')=>{
    items.push({type:'history', id, name, reason, rawParent, kind});
  };
  const pushGrouped = (prefix, map, reason)=>{
    Object.values(map).forEach(x=>push(`${prefix}:${x.key}`, x.name, reason, x.rawParent));
  };
  (d.meta?.unmatched_tags || []).forEach(tag=>{
    const text = String(tag || '').trim();
    if(text) push(`meta-unmatched:${text}`, text, '历史未匹配渠道标签', 'meta.unmatched_tags');
  });
  channelDeletedLabels(d).forEach(x=>{
    push(`deleted:${x.key}:${x.deleted_at}`, x.name || x.id, '已删除渠道标签（30天内保留）', `${channelIssueTypeLabel(x.type)} · ${String(x.deleted_at || '').slice(0,10)}`, 'deleted');
  });
  Object.entries(tagMap).forEach(([tag, code])=>{
    if(code && !m.act[code]) push(`tag-map-missing:${tag}:${code}`, tag, '历史标签映射到不存在的三级渠道', `映射编码 ${code}`);
  });
  const activityRawGroups = {};
  (d.activities || []).filter(a=>!isActivityLeaf(a)).forEach(a=>{
    const t2 = m.t2[a.tier2_id];
    const raw = String(a.tier2_raw || '').trim();
    if(raw && t2 && channelLabelKey(raw) !== channelLabelKey(t2.name)){
      const key = `${raw}=>${t2.name}`;
      const g = activityRawGroups[key] || (activityRawGroups[key] = {key, name:`活动历史二级标签「${raw}」`, count:0, rawParent:`当前归属「${t2.name}」`});
      g.count += 1;
    }
    if(a.tier4_id && !m.t4[a.tier4_id]) push(`activity-missing-tier4:${a.code}:${a.tier4_id}`, a.name || a.code, '市场渠道引用不存在的四级渠道', `四级编码 ${a.tier4_id}`);
  });
  Object.values(activityRawGroups).forEach(g=>{ g.rawParent = `${g.rawParent} · ${g.count} 条市场渠道记录`; });
  pushGrouped('activity-raw-tier2', activityRawGroups, '历史二级标签与当前渠道不一致');
  const customerCategoryGroups = {};
  const customerUnknownTagGroups = {};
  const customerMissingActivityGroups = {};
  (d.customers || []).forEach(c=>{
    const hasCurrentChannel = customerHasCurrentChannelReference(c, m);
    const rawCategory = String(c.channel_category || '').trim();
    if(rawCategory && !hasCurrentChannel){
      const key = `${rawCategory}=>未归类`;
      const g = customerCategoryGroups[key] || (customerCategoryGroups[key] = {key, name:`客户仍使用旧渠道标签「${rawCategory}」`, count:0, rawParent:'尚未归入当前渠道体系'});
      g.count += 1;
    }
    if(c.tier2_id && !m.t2[c.tier2_id]) push(`customer-missing-tier2:${c.id}:${c.tier2_id}`, c.short || c.name || c.id, '客户引用不存在的二级渠道', `二级编码 ${c.tier2_id}`);
    if(c.tier4_id && !m.t4[c.tier4_id]) push(`customer-missing-tier4:${c.id}:${c.tier4_id}`, c.short || c.name || c.id, '客户引用不存在的四级渠道', `四级编码 ${c.tier4_id}`);
    (c.activity_codes || []).forEach(code=>{
      if(code && !m.act[code]){
        const g = customerMissingActivityGroups[code] || (customerMissingActivityGroups[code] = {key:code, name:`客户引用三级编码「${code}」`, count:0, rawParent:''});
        g.count += 1;
      }
    });
    (c.channel_tags || []).forEach(tag=>{
      const text = String(tag || '').trim();
      if(!text || hasCurrentChannel) return;
      const g = customerUnknownTagGroups[text] || (customerUnknownTagGroups[text] = {key:text, name:`客户仍使用旧渠道标签「${text}」`, count:0, rawParent:''});
      g.count += 1;
    });
  });
  Object.values(customerCategoryGroups).forEach(g=>{ g.rawParent = `${g.rawParent} · ${g.count} 个客户`; });
  Object.values(customerUnknownTagGroups).forEach(g=>{ g.rawParent = `${g.count} 个客户当前仍使用该旧标签`; });
  Object.values(customerMissingActivityGroups).forEach(g=>{ g.rawParent = `${g.count} 个客户引用该编码`; });
  pushGrouped('customer-category', customerCategoryGroups, '客户仍使用旧渠道标签，尚未完成当前渠道归类');
  pushGrouped('customer-tag', customerUnknownTagGroups, '客户仍使用旧渠道标签，尚未完成当前渠道归类');
  pushGrouped('customer-missing-activity', customerMissingActivityGroups, '客户引用不存在的三级渠道');
  const leadMissingActivityGroups = {};
  const leadMissingTier2Groups = {};
  (d.leads || []).forEach(l=>{
    if(l.activity_code && !m.act[l.activity_code]){
      const g = leadMissingActivityGroups[l.activity_code] || (leadMissingActivityGroups[l.activity_code] = {key:l.activity_code, name:`线索引用三级编码「${l.activity_code}」`, count:0, rawParent:''});
      g.count += 1;
    }
    if(l.tier2_id && !m.t2[l.tier2_id]){
      const g = leadMissingTier2Groups[l.tier2_id] || (leadMissingTier2Groups[l.tier2_id] = {key:l.tier2_id, name:`线索引用二级编码「${l.tier2_id}」`, count:0, rawParent:''});
      g.count += 1;
    }
  });
  Object.values(leadMissingActivityGroups).forEach(g=>{ g.rawParent = `${g.count} 条线索引用该编码`; });
  Object.values(leadMissingTier2Groups).forEach(g=>{ g.rawParent = `${g.count} 条线索引用该编码`; });
  pushGrouped('lead-missing-activity', leadMissingActivityGroups, '线索引用不存在的三级渠道');
  pushGrouped('lead-missing-tier2', leadMissingTier2Groups, '线索引用不存在的二级渠道');
  return items;
}
function channelFirstOfType(type, inactiveOnly=false){
  const d = state.data;
  const m = maps();
  if(type === 'inactive'){
    const item = channelIssueItems(d, m).find(x=>['tier1','tier2','tier3','tier4'].includes(x.type));
    return item ? {type:item.type, id:item.id, tier1:item.tier1} : null;
  }
  if(type === 'tier1'){
    const item = d.channels.tier1.slice().sort((a,b)=>a.order-b.order).find(x=>!inactiveOnly || !channelEntityActive('tier1', x, m));
    return item ? {type:'tier1', id:item.id, tier1:item.id} : null;
  }
  if(type === 'tier2'){
    const item = d.channels.tier2.slice().sort((a,b)=>(m.t1[a.tier1_id]?.order||0)-(m.t1[b.tier1_id]?.order||0) || a.order-b.order).find(x=>!inactiveOnly || !channelEntityActive('tier2', x, m));
    return item ? {type:'tier2', id:item.id, tier1:item.tier1_id} : null;
  }
  if(type === 'tier3'){
    const item = d.activities.filter(a=>!isActivityLeaf(a)).sort((a,b)=>String(b.date || '').localeCompare(String(a.date || '')) || String(a.name || a.code).localeCompare(String(b.name || b.code), 'zh-CN')).find(x=>!inactiveOnly || !channelEntityActive('tier3', x, m));
    const t2 = item ? m.t2[item.tier2_id] : null;
    return item ? {type:'tier3', id:item.code, tier1:t2?.tier1_id} : null;
  }
  if(type === 'tier4'){
    const item = (d.channels.tier4 || []).slice().sort((a,b)=>String(a.name || a.id).localeCompare(String(b.name || b.id), 'zh-CN')).find(x=>!inactiveOnly || !channelEntityActive('tier4', x, m));
    const parent = item ? m.act[item.tier3_code] : null;
    const t2 = parent ? m.t2[parent.tier2_id] : null;
    return item ? {type:'tier4', id:item.id, tier1:t2?.tier1_id} : null;
  }
  return channelFirstOfType('tier1', inactiveOnly) || channelFirstOfType('tier2', inactiveOnly) || channelFirstOfType('tier3', inactiveOnly) || channelFirstOfType('tier4', inactiveOnly);
}
function channelEntityActive(type, item, m=maps()){
  if(!item) return false;
  if(type === 'tier1') return item.active !== false;
  if(type === 'tier2') return item.active !== false && m.t1[item.tier1_id]?.active !== false;
  if(type === 'tier3'){
    const t2 = m.t2[item.tier2_id];
    return item.active !== false && !!t2 && t2.active !== false && m.t1[t2.tier1_id]?.active !== false;
  }
  if(type === 'tier4'){
    const parent = m.act[item.tier3_code];
    return item.active !== false && channelEntityActive('tier3', parent, m);
  }
  return true;
}
function channelStatusText(active, inherited=false){
  if(active) return inherited ? '随上级启用' : '启用';
  return inherited ? '随上级停用' : '已停用';
}
function channelIssueRelatedRows(item, limit=10){
  const d = state.data, m = maps();
  const rows = [];
  const add = (main, meta='')=>rows.push({main, meta});
  const id = String(item?.id || '');
  if(id.startsWith('activity-raw-tier2:')){
    const raw = id.slice('activity-raw-tier2:'.length).split('=>')[0];
    d.activities.filter(a=>!isActivityLeaf(a) && String(a.tier2_raw || '') === raw).slice(0, limit).forEach(a=>add(a.name || a.code, `${a.date || ''} · 当前二级 ${m.t2[a.tier2_id]?.name || a.tier2_id || '-'}`));
  }else if(id.startsWith('customer-category:')){
    const raw = id.slice('customer-category:'.length).split('=>')[0];
    d.customers.filter(c=>String(c.channel_category || '') === raw).slice(0, limit).forEach(c=>add(c.short || c.name || c.id, `${c.sign_date || c.sign_year || ''} · 当前二级 ${m.t2[c.tier2_id]?.name || c.tier2_id || '-'}`));
  }else if(id.startsWith('customer-tag:')){
    const tag = id.slice('customer-tag:'.length);
    d.customers.filter(c=>(c.channel_tags || []).includes(tag)).slice(0, limit).forEach(c=>add(c.short || c.name || c.id, `${c.sign_date || c.sign_year || ''} · 原标签 ${tag}`));
  }else if(id.startsWith('customer-missing-activity:')){
    const code = id.slice('customer-missing-activity:'.length);
    d.customers.filter(c=>(c.activity_codes || []).includes(code)).slice(0, limit).forEach(c=>add(c.short || c.name || c.id, `引用三级编码 ${code}`));
  }else if(id.startsWith('lead-missing-activity:')){
    const code = id.slice('lead-missing-activity:'.length);
    (d.leads || []).filter(l=>l.activity_code === code).slice(0, limit).forEach(l=>add(l.company || l.contact || l.id, `${l.date || ''} · 引用三级编码 ${code}`));
  }else if(id.startsWith('lead-missing-tier2:')){
    const code = id.slice('lead-missing-tier2:'.length);
    (d.leads || []).filter(l=>l.tier2_id === code).slice(0, limit).forEach(l=>add(l.company || l.contact || l.id, `${l.date || ''} · 引用二级编码 ${code}`));
  }else if(id.startsWith('tag-map-missing:')){
    add(item.name, item.rawParent || '历史标签映射表');
  }else if(id.startsWith('meta-unmatched:')){
    add(item.name, '来自 meta.unmatched_tags,需要人工确认应归属哪个渠道');
  }else if(id.startsWith('deleted:')){
    add(item.name, `${item.rawParent || ''} · 删除标签只显示30天`);
  }
  return rows;
}
function renderChannelIssueDetail(item, tier2Of, tier3Of, tier4Of){
  if(!item) return '<div class="channel-empty-state">请选择一条异常/历史标签</div>';
  const selectable = ['tier1','tier2','tier3','tier4'].includes(item.type);
  const statusLabel = channelIssueStatus(item);
  const rows = channelIssueRelatedRows(item);
  const rowHtml = rows.map(r=>`<div class="channel-ref-item"><span class="main">${esc(r.main)}</span><span class="meta">${esc(r.meta || '')}</span></div>`).join('');
  const summary = `<div class="channel-issue-summary">
    <div class="channel-issue-title"><b>${esc(item.name || item.id)}</b><span class="channel-mini-pill">${esc(statusLabel)}</span><span class="channel-mini-pill">${esc(channelIssueTypeLabel(item.type))}</span></div>
    <div class="channel-issue-grid">
      <div class="channel-issue-card"><span>异常原因</span>${esc(item.reason || '-')}</div>
      <div class="channel-issue-card"><span>当前来源/归属</span>${esc(item.rawParent || '-')}</div>
    </div>
    <div class="channel-soft-note">${selectable ? '这条异常对应真实渠道,下方可直接按正常渠道详情进行编辑。' : '这条是历史/云端旧数据标签,没有对应渠道实体;可在下方直接恢复、归位到现有渠道或清理旧标签。'}</div>
    <div class="channel-issue-list">${rowHtml || '<div class="channel-ref-more">暂无可直接定位的记录,建议从导入源或 meta 映射表排查。</div>'}</div>
  </div>`;
  if(!selectable) return summary + `<div class="channel-issue-edit">${renderChannelIssueEditBlock(item)}</div>`;
  return summary + `<div class="channel-issue-edit">${renderChannelDetailPanel(item.type, item.id, tier2Of, tier3Of, tier4Of)}</div>`;
}
// 历史/异常标签的可操作板块: 恢复(软删渠道还原)、归位(映射/重指到现有渠道)、清理(移除失效标签或引用)。
function channelIssueEditCategory(id){
  id = String(id || '');
  if(id.startsWith('deleted:')) return 'deleted';
  if(id.startsWith('meta-unmatched:')) return 'unmatched';
  if(id.startsWith('tag-map-missing:')) return 'tagmap';
  if(id.startsWith('customer-tag:')) return 'customer-tag';
  if(id.startsWith('customer-category:')) return 'customer-category';
  if(id.startsWith('customer-missing-activity:')) return 'customer-act';
  if(id.startsWith('customer-missing-tier2:')) return 'customer-t2';
  if(id.startsWith('customer-missing-tier4:')) return 'customer-t4';
  if(id.startsWith('lead-missing-activity:')) return 'lead-act';
  if(id.startsWith('lead-missing-tier2:')) return 'lead-t2';
  if(id.startsWith('activity-raw-tier2:')) return 'activity-raw';
  if(id.startsWith('activity-missing-tier4:')) return 'activity-t4';
  return 'other';
}
function channelTier3OptionList(selectedCode=''){
  const d = state.data, m = maps();
  const list = d.activities.filter(a=>!isActivityLeaf(a) && a.active!==false)
    .map(a=>{
      const t2 = m.t2[a.tier2_id];
      const t1 = t2 ? m.t1[t2.tier1_id] : null;
      const path = [t1?.name, t2?.name, a.name || a.code].filter(Boolean).join(' / ');
      return {code:a.code, path};
    })
    .filter(x=>x.path)
    .sort((a,b)=>a.path.localeCompare(b.path, 'zh-CN'));
  return `<option value="">请选择目标三级渠道</option>` + list.map(x=>`<option value="${esc(x.code)}" ${x.code===selectedCode?'selected':''}>${esc(x.path)}</option>`).join('');
}
function renderChannelIssueEditBlock(item){
  const cat = channelIssueEditCategory(item?.id);
  const key = channelIssueKey(item);
  if(cat === 'deleted'){
    const parts = String(item.id).split(':');
    const delKey = `${parts[1] || ''}:${parts[2] || ''}`.replace(/:$/,'');
    return `<div class="channel-detail-subhead">恢复删除的渠道</div>
      <div class="channel-soft-note">该渠道在 30 天保留期内,可一键恢复到渠道体系;或永久清除该历史标签。</div>
      <div class="channel-detail-actions">
        <button type="button" class="btn small primary" data-issue-restore="${esc(item.id)}">恢复该渠道</button>
        <button type="button" class="toolbtn small" data-issue-purge="${esc(item.id)}">永久清除标签</button>
      </div>`;
  }
  const mapLabel = (cat === 'unmatched' || cat === 'tagmap') ? '映射到现有三级渠道' : '重新归位到现有三级渠道';
  const clearLabel = (cat === 'unmatched') ? '从待匹配列表移除'
    : (cat === 'tagmap') ? '清除该映射'
    : '清除失效引用';
  const clearNote = (cat === 'unmatched' || cat === 'tagmap')
    ? '归位: 把历史标签绑定到选中的三级渠道,之后同名数据自动归位。清理: 仅移除该历史标签,不改动业务记录。'
    : '归位: 把引用该失效渠道的业务记录改指到选中的三级渠道(会显示影响条数并确认)。清理: 清空这些记录里的失效渠道字段,记录本身保留。';
  return `<div class="channel-detail-subhead">编辑 / 归位历史标签</div>
    <div class="fld"><label>${esc(mapLabel)}</label><select id="issue-map-target">${channelTier3OptionList()}</select></div>
    <div class="channel-soft-note">${esc(clearNote)}</div>
    <div class="channel-detail-actions">
      <button type="button" class="btn small primary" data-issue-map="${esc(item.id)}">归位到该渠道</button>
      <button type="button" class="toolbtn small" data-issue-clear="${esc(item.id)}">${esc(clearLabel)}</button>
    </div>`;
}
async function restoreDeletedChannel(fullId){
  const d = state.data;
  const list = d.meta?.deleted_channel_labels || [];
  const rec = list.find(x=>`deleted:${x.key}:${x.deleted_at}` === fullId);
  if(!rec){ toast('未找到该删除记录,可能已过 30 天保留期'); return; }
  const snap = rec.snapshot;
  if(!snap){ toast('该删除记录没有可恢复的快照,请手动重建渠道'); return; }
  const before=clone(state.data),beforeUi=cloneChannelUi();
  const type = rec.type;
  d.channels = d.channels || {};
  if(type === 'tier1'){
    d.channels.tier1 = d.channels.tier1 || [];
    if(d.channels.tier1.some(x=>x.id===snap.id)){ toast('同名一级渠道已存在,已跳过'); }
    else d.channels.tier1.push(Object.assign({}, snap, {active:true}));
  }else if(type === 'tier2'){
    d.channels.tier2 = d.channels.tier2 || [];
    if(d.channels.tier2.some(x=>x.id===snap.id)){ toast('同名二级渠道已存在,已跳过'); }
    else d.channels.tier2.push(Object.assign({}, snap, {active:true}));
  }else if(type === 'tier3'){
    d.activities = Array.isArray(d.activities) ? d.activities : [];
    if(d.activities.some(x=>x.code===snap.code)){ toast('同编码三级渠道已存在,已跳过'); }
    else d.activities.push(Object.assign({}, snap, {active:true}));
  }else if(type === 'tier4'){
    d.channels.tier4 = d.channels.tier4 || [];
    if(d.channels.tier4.some(x=>x.id===snap.id)){ toast('同名四级渠道已存在,已跳过'); }
    else d.channels.tier4.push(Object.assign({}, snap, {active:true}));
  }
  d.meta.deleted_channel_labels = list.filter(x=>`deleted:${x.key}:${x.deleted_at}` !== fullId);
  const ui = channelManagerUi(); ui.selectedIssueKey = null;
  if(!await persistChannelChange(before,beforeUi,'恢复历史删除渠道','渠道恢复失败'))return;
  renderAll(); toast(`${channelIssueTypeLabel(type)}渠道已恢复`);
}
async function purgeDeletedChannel(fullId){
  const d = state.data;
  const list = d.meta?.deleted_channel_labels || [];
  if(!list.some(x=>`deleted:${x.key}:${x.deleted_at}` === fullId)){ toast('未找到该删除记录'); return; }
  if(!confirm('永久清除该历史删除标签? 清除后将无法再恢复该渠道。')) return;
  const before=clone(state.data),beforeUi=cloneChannelUi();
  d.meta.deleted_channel_labels = list.filter(x=>`deleted:${x.key}:${x.deleted_at}` !== fullId);
  const ui = channelManagerUi(); ui.selectedIssueKey = null;
  if(!await persistChannelChange(before,beforeUi,'永久清除历史渠道标签','历史标签清除失败'))return;
  renderAll(); toast('历史标签已清除');
}
async function applyChannelIssueMapping(fullId, targetCode){
  const d = state.data, m = maps();
  const cat = channelIssueEditCategory(fullId);
  const act = m.act[targetCode];
  if(!act){ toast('请先在下拉里选择目标三级渠道'); return; }
  const targetT2 = act.tier2_id || '';
  let affected = 0,applyChange=()=>{};
  if(cat === 'unmatched'){
    const tag = fullId.slice('meta-unmatched:'.length);
    affected = 1;applyChange=()=>{d.meta = d.meta || {}; d.meta.tag_to_code_map = d.meta.tag_to_code_map || {};d.meta.tag_to_code_map[tag] = targetCode;d.meta.unmatched_tags = (d.meta.unmatched_tags || []).filter(t=>String(t).trim() !== tag);};
  }else if(cat === 'tagmap'){
    const rest = fullId.slice('tag-map-missing:'.length);
    const tag = rest.slice(0, rest.lastIndexOf(':'));
    affected = 1;applyChange=()=>{d.meta = d.meta || {}; d.meta.tag_to_code_map = d.meta.tag_to_code_map || {};d.meta.tag_to_code_map[tag] = targetCode;};
  }else if(cat === 'customer-tag'){
    const tag = fullId.slice('customer-tag:'.length);
    affected=d.customers.filter(c=>(c.channel_tags||[]).includes(tag)).length;applyChange=()=>d.customers.forEach(c=>{if((c.channel_tags||[]).includes(tag))c.activity_codes=Array.from(new Set([...(c.activity_codes||[]),targetCode]));});
  }else if(cat === 'customer-category'){
    const raw = fullId.slice('customer-category:'.length).split('=>')[0];
    affected=d.customers.filter(c=>String(c.channel_category||'')===raw).length;applyChange=()=>d.customers.forEach(c=>{if(String(c.channel_category||'')===raw){c.tier2_id=targetT2;c.activity_codes=Array.from(new Set([...(c.activity_codes||[]),targetCode]));}});
  }else if(cat === 'customer-act'){
    const oldCode = fullId.slice('customer-missing-activity:'.length);
    affected=d.customers.filter(c=>(c.activity_codes||[]).includes(oldCode)).length;applyChange=()=>d.customers.forEach(c=>{const arr=c.activity_codes||[];if(arr.includes(oldCode))c.activity_codes=Array.from(new Set(arr.map(x=>x===oldCode?targetCode:x)));});
  }else if(cat === 'customer-t2'){
    const oldId = fullId.slice('customer-missing-tier2:'.length).split(':')[1] || fullId.slice('customer-missing-tier2:'.length);
    affected=d.customers.filter(c=>c.tier2_id===oldId).length;applyChange=()=>d.customers.forEach(c=>{if(c.tier2_id===oldId)c.tier2_id=targetT2;});
  }else if(cat === 'customer-t4'){
    const oldId = fullId.slice('customer-missing-tier4:'.length).split(':')[1] || fullId.slice('customer-missing-tier4:'.length);
    affected=d.customers.filter(c=>c.tier4_id===oldId).length;applyChange=()=>d.customers.forEach(c=>{if(c.tier4_id===oldId){c.tier4_id='';c.activity_codes=Array.from(new Set([...(c.activity_codes||[]),targetCode]));}});
  }else if(cat === 'lead-act'){
    const oldCode = fullId.slice('lead-missing-activity:'.length);
    affected=(d.leads||[]).filter(l=>l.activity_code===oldCode).length;applyChange=()=>(d.leads||[]).forEach(l=>{if(l.activity_code===oldCode){l.activity_code=targetCode;l.tier2_id=targetT2;}});
  }else if(cat === 'lead-t2'){
    const oldId = fullId.slice('lead-missing-tier2:'.length);
    affected=(d.leads||[]).filter(l=>l.tier2_id===oldId).length;applyChange=()=>(d.leads||[]).forEach(l=>{if(l.tier2_id===oldId)l.tier2_id=targetT2;});
  }else if(cat === 'activity-raw'){
    const raw = fullId.slice('activity-raw-tier2:'.length).split('=>')[0];
    affected=d.activities.filter(a=>!isActivityLeaf(a)&&String(a.tier2_raw||'')===raw).length;applyChange=()=>d.activities.forEach(a=>{if(!isActivityLeaf(a)&&String(a.tier2_raw||'')===raw)a.tier2_id=targetT2;});
  }else if(cat === 'activity-t4'){
    const rest = fullId.slice('activity-missing-tier4:'.length);
    const badT4 = rest.slice(rest.lastIndexOf(':')+1);
    affected=d.activities.filter(a=>a.tier4_id===badT4).length;applyChange=()=>d.activities.forEach(a=>{if(a.tier4_id===badT4)a.tier4_id='';});
  }
  if(cat !== 'unmatched' && cat !== 'tagmap'){
    if(!affected){ toast('没有找到需要归位的记录'); return; }
    if(!confirm(`将把 ${affected} 条记录归位到「${act.name || targetCode}」,确认?`)){ return; }
  }
  const before=clone(state.data);applyChange();
  if(!await persistStateChange(before,'归位历史渠道标签',{failurePrefix:'历史标签归位失败'}))return;
  const ui = channelManagerUi(); ui.selectedIssueKey = null;
  renderAll(); toast('历史标签已归位');
}
async function clearChannelIssueLabel(fullId){
  const d = state.data;
  const cat = channelIssueEditCategory(fullId);
  let affected = 0,applyChange=()=>{};
  if(cat === 'unmatched'){
    const tag = fullId.slice('meta-unmatched:'.length);
    affected = 1;applyChange=()=>{d.meta.unmatched_tags=(d.meta.unmatched_tags||[]).filter(t=>String(t).trim()!==tag);};
  }else if(cat === 'tagmap'){
    const rest = fullId.slice('tag-map-missing:'.length);
    const tag = rest.slice(0, rest.lastIndexOf(':'));
    affected = 1;applyChange=()=>{if(d.meta?.tag_to_code_map)delete d.meta.tag_to_code_map[tag];};
  }else if(cat === 'customer-tag'){
    const tag = fullId.slice('customer-tag:'.length);
    affected=d.customers.filter(c=>(c.channel_tags||[]).includes(tag)).length;applyChange=()=>d.customers.forEach(c=>{const arr=c.channel_tags||[];if(arr.includes(tag))c.channel_tags=arr.filter(x=>x!==tag);});
  }else if(cat === 'customer-category'){
    const raw = fullId.slice('customer-category:'.length).split('=>')[0];
    affected=d.customers.filter(c=>String(c.channel_category||'')===raw).length;applyChange=()=>d.customers.forEach(c=>{if(String(c.channel_category||'')===raw)c.channel_category='';});
  }else if(cat === 'customer-act'){
    const oldCode = fullId.slice('customer-missing-activity:'.length);
    affected=d.customers.filter(c=>(c.activity_codes||[]).includes(oldCode)).length;applyChange=()=>d.customers.forEach(c=>{const arr=c.activity_codes||[];if(arr.includes(oldCode))c.activity_codes=arr.filter(x=>x!==oldCode);});
  }else if(cat === 'customer-t2'){
    const oldId = fullId.slice('customer-missing-tier2:'.length).split(':')[1] || fullId.slice('customer-missing-tier2:'.length);
    affected=d.customers.filter(c=>c.tier2_id===oldId).length;applyChange=()=>d.customers.forEach(c=>{if(c.tier2_id===oldId)c.tier2_id='';});
  }else if(cat === 'customer-t4'){
    const oldId = fullId.slice('customer-missing-tier4:'.length).split(':')[1] || fullId.slice('customer-missing-tier4:'.length);
    affected=d.customers.filter(c=>c.tier4_id===oldId).length;applyChange=()=>d.customers.forEach(c=>{if(c.tier4_id===oldId)c.tier4_id='';});
  }else if(cat === 'lead-act'){
    const oldCode = fullId.slice('lead-missing-activity:'.length);
    affected=(d.leads||[]).filter(l=>l.activity_code===oldCode).length;applyChange=()=>(d.leads||[]).forEach(l=>{if(l.activity_code===oldCode)l.activity_code='';});
  }else if(cat === 'lead-t2'){
    const oldId = fullId.slice('lead-missing-tier2:'.length);
    affected=(d.leads||[]).filter(l=>l.tier2_id===oldId).length;applyChange=()=>(d.leads||[]).forEach(l=>{if(l.tier2_id===oldId)l.tier2_id='';});
  }else if(cat === 'activity-raw'){
    const raw = fullId.slice('activity-raw-tier2:'.length).split('=>')[0];
    affected=d.activities.filter(a=>!isActivityLeaf(a)&&String(a.tier2_raw||'')===raw).length;applyChange=()=>d.activities.forEach(a=>{if(!isActivityLeaf(a)&&String(a.tier2_raw||'')===raw)a.tier2_raw='';});
  }else if(cat === 'activity-t4'){
    const rest = fullId.slice('activity-missing-tier4:'.length);
    const badT4 = rest.slice(rest.lastIndexOf(':')+1);
    affected=d.activities.filter(a=>a.tier4_id===badT4).length;applyChange=()=>d.activities.forEach(a=>{if(a.tier4_id===badT4)a.tier4_id='';});
  }
  if(!affected){ toast('没有需要清理的内容'); return; }
  if((cat !== 'unmatched' && cat !== 'tagmap') && !confirm(`将清理 ${affected} 处失效引用,记录本身保留。确认?`)){ return; }
  const before=clone(state.data);applyChange();
  if(!await persistStateChange(before,'清理历史渠道标签',{failurePrefix:'历史标签清理失败'}))return;
  const ui = channelManagerUi(); ui.selectedIssueKey = null;
  renderAll(); toast('历史标签已清理');
}
function renderChannelEditor(){
  const d = state.data;
  const m = maps();
  const ui = channelManagerUi();
  const allT1 = d.channels.tier1.slice().sort((a,b)=>a.order-b.order);
  const q = String(ui.q || '').trim().toLowerCase();
  const status = ui.status || 'all';
  const t1Count = d.channels.tier1.length;
  const t2Count = d.channels.tier2.length;
  const t3Count = d.activities.length;
  const t4Count = (d.channels.tier4 || []).length;
  const issueItems = channelIssueItems(d, m);
  const issueCount = issueItems.length;
  const issueMode = status === 'inactive';
  const match = (...vals) => !q || vals.some(v=>String(v || '').toLowerCase().includes(q));
  const statusOk = (type, item) => status === 'all' || (channelEntityActive(type, item, m) ? status === 'active' : status === 'inactive');
  const tier2Of = t1id => d.channels.tier2.filter(x=>x.tier1_id===t1id).sort((a,b)=>a.order-b.order);
  const tier3Of = t2id => d.activities.filter(a=>!isActivityLeaf(a) && a.tier2_id===t2id).sort((a,b)=>String(b.date || '').localeCompare(String(a.date || '')) || String(a.name || a.code).localeCompare(String(b.name || b.code), 'zh-CN'));
  const tier4Of = code => (d.channels.tier4 || []).filter(x=>x.tier3_code===code).sort((a,b)=>(a.order||0)-(b.order||0) || String(a.name || a.id).localeCompare(String(b.name || b.id), 'zh-CN'));
  const selectExists = ()=>{
    if(ui.selectedType === 'tier1') return !!m.t1[ui.selectedId];
    if(ui.selectedType === 'tier2') return !!m.t2[ui.selectedId];
    if(ui.selectedType === 'tier3') return !!m.act[ui.selectedId];
    if(ui.selectedType === 'tier4') return !!m.t4[ui.selectedId];
    return false;
  };
  if(!selectExists()){
    const first = allT1[0];
    ui.selectedType = first ? 'tier1' : null;
    ui.selectedId = first ? first.id : null;
  }
  let selectedKey = channelKey(ui.selectedType, ui.selectedId);
  const visibleKeys = [];
  const buildTree = ()=>{
    visibleKeys.length = 0;
    let html = '';
    const selectedTier3Id = ui.selectedType === 'tier3' ? ui.selectedId : (ui.selectedType === 'tier4' ? m.t4[ui.selectedId]?.tier3_code : '');
    const selectedTier2Id = ui.selectedType === 'tier2' ? ui.selectedId : (selectedTier3Id ? m.act[selectedTier3Id]?.tier2_id : '');
    const selectedTier1Id = ui.selectedType === 'tier1' ? ui.selectedId : (selectedTier2Id ? m.t2[selectedTier2Id]?.tier1_id : '');
    for(const t1 of allT1){
      const p = channelTone('tier1', t1.id, t1.id);
      const t1Active = channelEntityActive('tier1', t1, m);
      const t1SelfMatch = match(t1.name, t1.id);
      const t2Blocks = [];
      for(const t2 of tier2Of(t1.id)){
        const t2Active = channelEntityActive('tier2', t2, m);
        const t2SelfMatch = match(t2.name, t2.id, t2.code_prefix);
        const shownT3 = tier3Of(t2.id)
          .map(a=>{
            const t3SelfMatch = match(a.name, a.code, a.date);
            const shownT4 = tier4Of(a.code).filter(t4 => statusOk('tier4', t4) && (!q || t1SelfMatch || t2SelfMatch || t3SelfMatch || match(t4.name, t4.id)));
            return {a, shownT4, t3SelfMatch};
          })
          .filter(x => x.shownT4.length || (statusOk('tier3', x.a) && (!q || t1SelfMatch || t2SelfMatch || x.t3SelfMatch)));
        const showT2 = shownT3.length || (statusOk('tier2', t2) && (!q || t1SelfMatch || t2SelfMatch));
        if(!showT2) continue;
        visibleKeys.push(channelKey('tier2', t2.id));
        const revealTier3 = !!q || selectedTier2Id === t2.id;
        const t2Tone = channelTone('tier2', t2.id, t2.tier1_id, t2.id);
        const t3Html = (revealTier3 ? shownT3 : []).map(({a, shownT4})=>{
          visibleKeys.push(channelKey('tier3', a.code));
          const t3Tone = channelTone('tier3', a.code || a.name, t2.tier1_id, t2.id);
          const active = channelEntityActive('tier3', a, m);
          const revealTier4 = !!q || selectedTier3Id === a.code;
          const t4Html = (revealTier4 ? shownT4 : []).map(t4=>{
            visibleKeys.push(channelKey('tier4', t4.id));
            const t4Active = channelEntityActive('tier4', t4, m);
            const t4Tone = channelTone('tier4', t4.id || t4.name, t2.tier1_id, a.code);
	            return `<button type="button" class="channel-tier4-chip ${selectedKey===channelKey('tier4', t4.id)?'selected':''} ${t4Active?'':'inactive'}" data-ch-select="tier4" data-ch-id="${esc(t4.id)}" style="background:${t4Active?t4Tone.bg:'#f8f5ef'};border-color:${t4Active?t4Tone.border:'#d4c9b7'};color:${t4Active?t4Tone.text:'#8f8174'};box-shadow:inset 0 0 0 1px ${t4Active?t4Tone.border:'transparent'}"><span class="channel-dot" style="background:${t4Active?t4Tone.dot:'#a89888'}"></span><span class="label">${esc(t4.name || t4.id)}</span>${channelTrackingMiniPill('tier4', t4.id, m)}</button>`;
          }).join('');
          return `<div class="channel-tier3-wrap">
	            <button type="button" class="channel-tier3-chip ${selectedKey===channelKey('tier3', a.code)?'selected':''} ${active?'':'inactive'}" data-ch-select="tier3" data-ch-id="${esc(a.code)}" style="background:${active?t3Tone.bg:'#f8f5ef'};border-color:${active?t3Tone.border:'#d4c9b7'};color:${active?t3Tone.text:'#8f8174'}"><span class="channel-dot" style="background:${active?t3Tone.dot:'#a89888'}"></span><span class="label">${esc(a.name || a.code)}</span>${channelTrackingMiniPill('tier3', a.code, m)}</button>
            <button type="button" class="toolbtn small" data-add-t4="${esc(a.code)}">+ 四级</button>
            ${t4Html ? `<div class="channel-tier4-tags">${t4Html}</div>` : ''}
          </div>`;
        }).join('');
        t2Blocks.push(`<div class="channel-tier2-node ${t2Active?'':'inactive'}">
          <div class="channel-tree-row ${selectedKey===channelKey('tier2', t2.id)?'selected':''}" data-ch-select="tier2" data-ch-id="${esc(t2.id)}" style="background:${t2Active?t2Tone.bg:'#f8f5ef'};border:1px solid ${t2Active?t2Tone.border:'#d4c9b7'}">
            <div class="channel-tree-main">
              <div class="channel-tree-name"><span class="channel-dot" style="background:${t2Active?t2Tone.dot:'#a89888'}"></span><span class="txt">${esc(t2.name)}</span></div>
	              <div class="channel-tree-sub"><span>${esc(t2.code_prefix || 'GEN')}</span><span>${esc(channelStatusText(t2Active, m.t1[t2.tier1_id]?.active===false))}</span>${channelTrackingMiniPill('tier2', t2.id, m)}<span>${tier3Of(t2.id).length} 个三级</span></div>
            </div>
            <button type="button" class="toolbtn small" data-add-t3="${esc(t2.id)}">+ 三级</button>
          </div>
          <div class="channel-tier3-tags">${t3Html || '<span class="dim" style="font-size:11px">暂无三级渠道</span>'}</div>
        </div>`);
      }
      const showT1 = t2Blocks.length || (statusOk('tier1', t1) && (!q || t1SelfMatch));
      if(!showT1) continue;
      visibleKeys.push(channelKey('tier1', t1.id));
      const collapsed = q ? false : ui.collapsed[t1.id] !== false;
      const t2s = tier2Of(t1.id);
      const rawT3 = t2s.reduce((sum,t2)=>sum + tier3Of(t2.id).length, 0);
      const rawT4 = t2s.reduce((sum,t2)=>sum + tier3Of(t2.id).reduce((s,a)=>s + tier4Of(a.code).length, 0), 0);
      html += `<section class="channel-tree-group ${t1Active?'':'inactive'} ${collapsed?'collapsed':''}">
        <div class="channel-tree-head ${selectedKey===channelKey('tier1', t1.id)?'selected':''}" data-ch-select="tier1" data-ch-id="${esc(t1.id)}" style="border-left-color:${t1Active?p.dot:'#9ca3af'};background:${t1Active?p.bg:'#f8f5ef'};box-shadow:inset 0 -1px 0 ${t1Active?p.border:'#d4c9b7'}">
          <button type="button" class="channel-tree-toggle" data-ch-toggle="${esc(t1.id)}">▾</button>
          <div class="channel-tree-main">
            <div class="channel-tree-name"><span class="channel-dot" style="background:${t1Active?p.dot:'#a89888'}"></span><span class="txt">${esc(t1.name)}</span></div>
	            <div class="channel-tree-sub"><span>${esc(channelStatusText(t1Active))}</span>${channelTrackingMiniPill('tier1', t1.id, m)}<span>${t2s.length} 个二级</span><span>${rawT3} 个三级</span><span>${rawT4} 个四级</span></div>
          </div>
          <div class="channel-tree-actions"><button type="button" class="toolbtn small" data-add-t2="${esc(t1.id)}">+ 二级</button></div>
        </div>
        <div class="channel-tree-body">${t2Blocks.join('') || '<div class="channel-empty-state">暂无二级渠道</div>'}</div>
      </section>`;
    }
    return html || '<div class="channel-empty-state">没有符合筛选条件的渠道</div>';
  };
  let treeHtml = issueMode ? '' : buildTree();
  const shownIssueItems = issueMode ? issueItems.filter(item=>match(item.name, item.id, item.reason, item.rawParent)) : [];
  const selectableIssueKeys = shownIssueItems.filter(item=>['tier1','tier2','tier3','tier4'].includes(item.type)).map(item=>channelKey(item.type, item.id));
  if(issueMode){
    if(shownIssueItems.length && !shownIssueItems.some(item=>channelIssueKey(item) === ui.selectedIssueKey)){
      ui.selectedIssueKey = channelIssueKey(shownIssueItems[0]);
    }
    const selectedIssue = shownIssueItems.find(item=>channelIssueKey(item) === ui.selectedIssueKey);
    if(selectedIssue && ['tier1','tier2','tier3','tier4'].includes(selectedIssue.type)){
      ui.selectedType = selectedIssue.type;
      ui.selectedId = selectedIssue.id;
      selectedKey = channelKey(ui.selectedType, ui.selectedId);
    }
  }else{
    ui.selectedIssueKey = null;
  }
  if(!issueMode && (visibleKeys.length || selectableIssueKeys.length) && !visibleKeys.includes(selectedKey) && !selectableIssueKeys.includes(selectedKey)){
    const [type, ...rest] = (visibleKeys[0] || selectableIssueKeys[0]).split(':');
    ui.selectedType = type;
    ui.selectedId = rest.join(':');
    selectedKey = visibleKeys[0] || selectableIssueKeys[0];
    treeHtml = buildTree();
  }
  const issueHtml = (()=>{
    const shown = shownIssueItems;
    if(!shown.length) return '';
    return `<div class="channel-orphan-panel">
      <div class="channel-orphan-head">异常 / 停用 / 未分类 / 历史标签<span class="channel-mini-pill">${shown.length} 项</span><span class="dim">渠道项可点击编辑,历史标签用于排查导入/云端旧数据</span></div>
      <div class="channel-orphan-list">${shown.map(item=>{
        const selected = channelIssueKey(item) === ui.selectedIssueKey;
        const typeLabel = channelIssueTypeLabel(item.type);
        const statusLabel = channelIssueStatus(item);
        const action = item.kind === 'deleted'
          ? `<button type="button" class="channel-orphan-action" data-issue-purge="${esc(item.id)}" aria-label="永久清除${esc(item.name)}的历史删除标签">永久清除</button>`
          : `<span class="channel-mini-pill">${esc(statusLabel)}</span>`;
        return `<div class="channel-orphan-item split-action issue-${esc(item.kind || 'missing')} ${selected?'selected':''}"><button type="button" class="channel-orphan-select" data-ch-issue-key="${esc(channelIssueKey(item))}" data-ch-issue-type="${esc(item.type)}" data-ch-issue-id="${esc(item.id)}"><span class="main">${esc(item.name)}</span><span class="meta">${esc(typeLabel)} · ${esc(item.reason)} · 当前归属 ${esc(item.rawParent)}</span></button>${action}</div>`;
      }).join('')}</div>
    </div>`;
  })();
  const activeIssue = issueMode ? shownIssueItems.find(item=>channelIssueKey(item) === ui.selectedIssueKey) : null;
  const detailHtml = issueMode ? renderChannelIssueDetail(activeIssue, tier2Of, tier3Of, tier4Of) : renderChannelDetailPanel(ui.selectedType, ui.selectedId, tier2Of, tier3Of, tier4Of);
  const selectedPath = (()=>{
    if(issueMode) return [{type:'issue',id:'',name:'待处理渠道'}];
    const path=[];
    const add=(type,item,id)=>{if(item)path.push({type,id,name:item.name||item.code||item.id||id});};
    if(ui.selectedType === 'tier1'){add('tier1',m.t1[ui.selectedId],ui.selectedId);return path;}
    if(ui.selectedType === 'tier2'){
      const t2=m.t2[ui.selectedId];add('tier1',m.t1[t2?.tier1_id],t2?.tier1_id);add('tier2',t2,ui.selectedId);return path;
    }
    if(ui.selectedType === 'tier3'){
      const t3=m.act[ui.selectedId],t2=m.t2[t3?.tier2_id];add('tier1',m.t1[t2?.tier1_id],t2?.tier1_id);add('tier2',t2,t2?.id);add('tier3',t3,ui.selectedId);return path;
    }
    if(ui.selectedType === 'tier4'){
      const t4=m.t4[ui.selectedId],t3=m.act[t4?.tier3_code],t2=m.t2[t3?.tier2_id];add('tier1',m.t1[t2?.tier1_id],t2?.tier1_id);add('tier2',t2,t2?.id);add('tier3',t3,t3?.code);add('tier4',t4,ui.selectedId);return path;
    }
    return path;
  })();
  const breadcrumbHtml = selectedPath.length ? selectedPath.map((item,index)=>`${index?'<span class="channel-breadcrumb-sep">›</span>':''}${item.type==='issue'?`<span class="current">${esc(item.name)}</span>`:`<button type="button" class="${index===selectedPath.length-1?'current':''}" data-ch-jump-type="${esc(item.type)}" data-ch-jump-id="${esc(item.id)}">${esc(item.name)}</button>`}`).join('') : '<span class="current">请选择渠道</span>';
  const statActive = type => status === 'inactive' ? type === 'inactive' : ui.selectedType === type;
  const statButton = (type, count, label) => {
    const issueStat = type === 'inactive';
    const title = count ? (issueStat ? `点击筛选罗列${esc(label)}` : `点击选择${esc(label)}并在右侧编辑`) : '暂无可编辑数据';
    const hint = count ? (statActive(type) ? (issueStat ? '正在筛选' : '正在编辑') : (issueStat ? '点击查看' : '点击编辑')) : '暂无数据';
    return `<button type="button" class="channel-stat ${statActive(type)?'active':''}" data-ch-stat="${esc(type)}" ${count?'':'disabled'} title="${title}"><b>${count}</b><span>${esc(label)}</span><em>${hint}</em></button>`;
  };
  $('chan-editor').innerHTML = `<div class="channel-workspace-tabs" role="tablist" aria-label="渠道管理工作区">
    <button type="button" role="tab" aria-selected="${ui.section==='hierarchy'}" class="${ui.section==='hierarchy'?'active':''}" data-channel-workspace="hierarchy"><span>渠道层级</span><small>一至四级结构</small></button>
    <button type="button" role="tab" aria-selected="${ui.section==='media'}" class="${ui.section==='media'?'active':''}" data-channel-workspace="media"><span>媒体曝光渠道</span><small>曝光录入专用</small></button>
  </div>
  <div class="channel-dashboard channel-hierarchy-pane ${ui.section==='hierarchy'?'active':''}" role="tabpanel">
    <div class="channel-overview">
      ${statButton('tier1', t1Count, '一级渠道')}
      ${statButton('tier2', t2Count, '二级渠道')}
      ${statButton('tier3', t3Count, '三级渠道')}
      ${statButton('tier4', t4Count, '四级渠道')}
      ${statButton('inactive', issueCount, '异常/停用/历史标签')}
    </div>
    <div class="channel-toolbar">
      <div class="fld"><label>${issueMode ? '搜索异常' : '搜索渠道'}</label><input id="ch-search" value="${esc(ui.q)}" placeholder="${issueMode ? '输入状态、来源、渠道或历史标签' : '输入一级、二级、三级或四级名称'}"></div>
      <div class="fld"><label>状态</label><select id="ch-status-filter">
        <option value="all" ${status==='all'?'selected':''}>全部状态</option>
        <option value="active" ${status==='active'?'selected':''}>只看启用</option>
        <option value="inactive" ${status==='inactive'?'selected':''}>只看异常/停用/历史标签</option>
      </select></div>
      <button type="button" class="toolbtn" data-ch-clear-filters>清除筛选</button>
    </div>
    <div class="channel-context-bar">
      <div><span class="channel-context-label">当前路径</span><div class="channel-breadcrumb">${breadcrumbHtml}</div></div>
      <span class="channel-context-help">选择左侧层级，右侧完成编辑与引用检查</span>
    </div>
    <div class="channel-manager">
      <div class="channel-tree-panel">
        <div class="channel-panel-head"><span class="title">${issueMode ? '待处理渠道' : '层级浏览'}</span><span class="meta">${issueMode ? '选择记录查看状态和关联' : '一级 → 二级 → 三级 → 四级'}</span><span class="grow"></span><span class="channel-mini-pill">${visibleKeys.length + shownIssueItems.length} 项</span></div>
        <div class="channel-tree">${issueMode ? (issueHtml || '<div class="channel-empty-state">暂无异常/历史标签</div>') : treeHtml}</div>
      </div>
      <div class="channel-detail-panel">
        <div class="channel-panel-head"><span class="title">${issueMode ? '处理详情' : '渠道详情'}</span><span class="meta">${issueMode ? '恢复、归位或清理历史标签' : '设置、归属与引用'}</span></div>
        <div class="channel-detail-body">${detailHtml}</div>
      </div>
    </div>
  </div>`;
  const addTier1Button = $('ch-add-t1');
  if(addTier1Button) addTier1Button.hidden = ui.section !== 'hierarchy';
  renderExposureChannelManager();
  window.DashboardModuleWorkspaces?.channels();
}

function channelDetailDisclosure(title, meta, content, opts={}){
  const open = opts.open ? ' open' : '';
  const tone = opts.tone ? ` ${opts.tone}` : '';
  return `<details class="channel-detail-disclosure${tone}"${open}>
    <summary><span><b>${esc(title)}</b><small>${esc(meta || '')}</small></span><span class="grow"></span><span class="channel-disclosure-chevron">›</span></summary>
    <div class="channel-detail-disclosure-body">${content}</div>
  </details>`;
}
function renderChannelDetailPanel(type, id, tier2Of, tier3Of, tier4Of){
  const d = state.data, m = maps();
  const status = (active, inherited=false) => `<span class="channel-mini-pill">${esc(channelStatusText(active, inherited))}</span>`;
  if(type === 'tier1'){
    const t1 = m.t1[id]; if(!t1) return '<div class="channel-empty-state">请选择一个渠道</div>';
    const p = channelTone('tier1', t1.id, t1.id);
    const active = channelEntityActive('tier1', t1, m);
    const t2s = tier2Of(t1.id);
    const t3s = t2s.flatMap(t2=>tier3Of(t2.id));
    const t4s = t3s.flatMap(a=>tier4Of(a.code));
    const refs = channelRefsTier1(t1.id);
    return `<div class="channel-detail-kicker">一级渠道</div>
      <div class="channel-detail-title"><span class="channel-dot" style="background:${active?p.dot:'#a89888'}"></span><b>${esc(t1.name)}</b>${status(active)}</div>
        <div class="channel-detail-grid">
          ${channelMetricButtonHtml('tier1', t1.id, 'tier2', t2s.length, '二级渠道')}
          ${channelMetricButtonHtml('tier1', t1.id, 'tier3', t3s.length, '三级渠道')}
          ${channelMetricButtonHtml('tier1', t1.id, 'tier4', t4s.length, '四级渠道')}
          ${channelRefMetricHtml('tier1', t1.id, refs)}
        </div>
      ${channelMetricPanelHtml('tier1', t1.id, tier2Of, tier3Of, tier4Of)}
      ${channelReferencePanelHtml('tier1', t1.id)}
      <div class="channel-detail-form channel-basic-settings" style="margin-top:12px">
        <div class="channel-form-heading"><b>基础设置</b><span>名称与统计口径</span></div>
        <div class="fld"><label>一级渠道名称</label><input data-ch-t1-name="${esc(t1.id)}" value="${esc(t1.name)}"></div>
        ${channelTrackingControlHtml('tier1', t1.id, t1, m)}
        <button type="button" class="btn small channel-primary-action" data-add-t2="${esc(t1.id)}">+ 新增二级渠道</button>
      </div>
      ${channelDetailDisclosure('下级渠道', `${t2s.length} 个二级渠道`, `<div class="channel-children-preview">${t2s.map(t2=>channelLabelHtml('tier2', t2.id)).join('') || '<span class="dim">暂无下级渠道</span>'}</div>`)}
      ${channelDetailDisclosure('更多操作', '升降级、停用与删除', `<div class="channel-soft-note">${refs || t2s.length ? '该一级渠道已有下级或业务引用,不可直接删除;可先停用,历史数据保留。' : '该一级渠道暂无下级和引用,可直接删除。'}</div><div class="channel-detail-actions"><button type="button" class="toolbtn small" data-demote-t1="${esc(t1.id)}">降级为二级</button><button type="button" class="toolbtn small" data-toggle-t1-active="${esc(t1.id)}">${t1.active===false?'恢复启用':'停用'}</button><button type="button" class="btn danger small" data-del-t1="${esc(t1.id)}">删除</button></div>`, {tone:'danger-zone'})}`;
  }
  if(type === 'tier2'){
    const t2 = m.t2[id]; if(!t2) return '<div class="channel-empty-state">请选择一个渠道</div>';
    const t1 = m.t1[t2.tier1_id];
    const tone = channelTone('tier2', t2.id, t2.tier1_id, t2.id);
    const active = channelEntityActive('tier2', t2, m);
    const t3s = tier3Of(t2.id);
    const t4s = t3s.flatMap(a=>tier4Of(a.code));
    const refs = channelRefsTier2(t2.id);
    const t2ParentOptions = `${t1 ? '' : '<option value="" selected>待分配: 请选择归属一级</option>'}` +
      d.channels.tier1.map(x=>`<option value="${esc(x.id)}" ${x.id===t2.tier1_id?'selected':''}>${esc(x.name)}</option>`).join('');
    return `<div class="channel-detail-kicker">二级渠道</div>
      <div class="channel-detail-title"><span class="channel-dot" style="background:${active?tone.dot:'#a89888'}"></span><b>${esc(t2.name)}</b>${status(active, t1?.active===false)}</div>
        <div class="channel-detail-grid">
          ${channelJumpMetricHtml('tier1', t1?.id, t1?.name || '-', '所属一级')}
          ${channelMetricButtonHtml('tier2', t2.id, 'tier3', t3s.length, '三级渠道')}
          ${channelMetricButtonHtml('tier2', t2.id, 'tier4', t4s.length, '四级渠道')}
          ${channelRefMetricHtml('tier2', t2.id, refs)}
        </div>
      ${channelMetricPanelHtml('tier2', t2.id, tier2Of, tier3Of, tier4Of)}
      ${channelReferencePanelHtml('tier2', t2.id)}
      <div class="channel-detail-form channel-basic-settings" style="margin-top:12px">
        <div class="channel-form-heading"><b>基础设置</b><span>名称、归属与统计口径</span></div>
        <div class="fld"><label>二级渠道名称</label><input data-ch-t2-name="${esc(t2.id)}" value="${esc(t2.name)}"></div>
        <div class="fld"><label>归属一级</label><select data-ch-t2-parent="${esc(t2.id)}">${t2ParentOptions}</select></div>
        ${channelTrackingControlHtml('tier2', t2.id, t2, m)}
        <div class="channel-detail-grid">
          <div class="fld"><label>编码前缀</label><input value="${esc(t2.code_prefix || 'GEN')}" readonly></div>
          <div class="fld"><label>引用状态</label><input value="${refs || t3s.length ? '已有下级/引用':'暂无引用'}" readonly></div>
        </div>
        <button type="button" class="btn small channel-primary-action" data-add-t3="${esc(t2.id)}">+ 新增三级渠道</button>
      </div>
      ${channelDetailDisclosure('下级渠道', `${t3s.length} 个三级渠道`, `<div class="channel-children-preview">${t3s.map(a=>activityLevelTagHtml(a, !channelEntityActive('tier3', a, m))).join('') || '<span class="dim">暂无下级渠道</span>'}</div>`)}
      ${channelDetailDisclosure('更多操作', '升级、降级、停用与删除', `<div class="channel-detail-actions"><button type="button" class="toolbtn small" data-promote-t2="${esc(t2.id)}">升级为一级</button><button type="button" class="toolbtn small" data-demote-t2="${esc(t2.id)}">降级为三级</button><button type="button" class="toolbtn small" data-toggle-t2-active="${esc(t2.id)}">${t2.active===false?'恢复启用':'停用'}</button><button type="button" class="btn danger small" data-del-t2="${esc(t2.id)}">删除</button></div>`, {tone:'danger-zone'})}`;
  }
  if(type === 'tier3'){
    const a = m.act[id]; if(!a) return '<div class="channel-empty-state">请选择一个渠道</div>';
    const t2 = m.t2[a.tier2_id], t1 = t2 ? m.t1[t2.tier1_id] : null;
    const tone = channelTone('tier3', a.code || a.name, t2?.tier1_id, t2?.id);
    const active = channelEntityActive('tier3', a, m);
    const usedByCustomers = d.customers.filter(c=>(c.activity_codes || []).includes(a.code)).length;
    const usedByLeads = (d.leads || []).filter(l=>l.activity_code === a.code).length;
    const t4s = tier4Of(a.code);
    const refs = channelRefsTier3(a.code);
    const demoteCandidates = tier3DemoteCandidates(a);
    const demoteOptions = demoteCandidates.map(x=>{
      const label = `${tier3PathLabel(x, m)}${x.tier2_id===a.tier2_id?'（同二级）':''}`;
      return `<option value="${esc(x.code)}">${esc(label)}</option>`;
    }).join('');
    const demoteReasons = [];
    if(usedByCustomers || usedByLeads) demoteReasons.push('已有客户或线索引用');
    if(t4s.length) demoteReasons.push('已有下属四级');
    if(!demoteCandidates.length) demoteReasons.push('暂无其他三级可挂靠');
    const demoteHint = demoteReasons.length ? `暂不可降级: ${demoteReasons.join('、')}` : '选择目标三级后,当前三级会转为该目标下的四级渠道。';
    const t3ParentOptions = `${t2 ? '' : '<option value="" selected>待分配: 请选择归属二级</option>'}` +
      d.channels.tier2.map(x=>`<option value="${esc(x.id)}" ${x.id===a.tier2_id?'selected':''}>${esc(m.t1[x.tier1_id]?.name || '未归属一级')} / ${esc(x.name)}</option>`).join('');
    return `<div class="channel-detail-kicker">三级渠道</div>
      <div class="channel-detail-title"><span class="channel-dot" style="background:${active?tone.dot:'#a89888'}"></span><b>${esc(a.name || a.code)}</b>${status(active, !channelEntityActive('tier2', t2, m))}</div>
      <div class="channel-detail-grid">
        ${channelMetricButtonHtml('tier3', a.code, 'customers', usedByCustomers, '关联客户')}
        ${channelMetricButtonHtml('tier3', a.code, 'leads', usedByLeads, '关联线索')}
        ${channelMetricButtonHtml('tier3', a.code, 'tier4', t4s.length, '四级渠道')}
        ${channelJumpMetricHtml('tier2', t2?.id, t2?.name || '-', '所属二级')}
        ${channelRefMetricHtml('tier3', a.code, refs)}
      </div>
      ${channelMetricPanelHtml('tier3', a.code, tier2Of, tier3Of, tier4Of)}
      ${channelReferencePanelHtml('tier3', a.code)}
      <div class="channel-detail-form channel-basic-settings" style="margin-top:12px">
        <div class="channel-form-heading"><b>基础设置</b><span>名称、归属与活动信息</span></div>
        <div class="fld"><label>三级渠道名称</label><input data-ch-t3-name="${esc(a.code)}" value="${esc(a.name || '')}"></div>
        <div class="fld"><label>归属二级（上一级）</label><select data-ch-t3-parent="${esc(a.code)}">${t3ParentOptions}</select></div>
        ${channelTrackingControlHtml('tier3', a.code, a, m)}
        <div class="channel-detail-grid">
          <div class="fld"><label>日期</label><input type="date" data-ch-t3-date="${esc(a.code)}" value="${esc(a.date || '')}"></div>
          <div class="fld"><label>编码</label><input value="${esc(a.code)}" readonly></div>
        </div>
        <div class="channel-primary-actions"><button type="button" class="btn small channel-primary-action" data-add-t4="${esc(a.code)}">+ 新增四级渠道</button><button type="button" class="toolbtn small" data-edit-act="${esc(a.code)}">去活动页编辑</button></div>
      </div>
      ${channelDetailDisclosure('下级渠道', `${t4s.length} 个四级渠道`, `<div class="channel-children-preview">${t4s.map(t4=>tier4TagHtml(t4)).join('') || '<span class="dim">暂无下级渠道</span>'}</div>`)}
      ${channelDetailDisclosure('更多操作', '升级、降级、停用与删除', `<div class="fld"><label>降级后归属三级（作为四级挂靠）</label><select data-ch-t3-demote-target="${esc(a.code)}" ${demoteCandidates.length?'':'disabled'}>${demoteCandidates.length ? demoteOptions : '<option value="">暂无可归属三级渠道</option>'}</select></div><div class="channel-soft-note">${esc(demoteHint)}</div><div class="channel-soft-note">${usedByCustomers || usedByLeads || t4s.length ? '已有下级或业务引用时不可删除,可先停用并保留历史关系。' : '暂无下级和引用,可以删除。'}</div><div class="channel-detail-actions"><button type="button" class="toolbtn small" data-promote-t3="${esc(a.code)}">升级为二级</button><button type="button" class="toolbtn small" data-demote-t3="${esc(a.code)}">降级为四级</button><button type="button" class="toolbtn small" data-toggle-t3-active="${esc(a.code)}">${a.active===false?'恢复启用':'停用'}</button><button type="button" class="btn danger small" data-del-t3="${esc(a.code)}">删除</button></div>`, {tone:'danger-zone'})}`;
  }
  if(type === 'tier4'){
    const t4 = m.t4[id]; if(!t4) return '<div class="channel-empty-state">请选择一个渠道</div>';
    const parent = m.act[t4.tier3_code];
    const t2 = parent ? m.t2[parent.tier2_id] : null;
    const tone = channelTone('tier4', t4.id || t4.name, t2?.tier1_id, parent?.code || t2?.id);
    const active = channelEntityActive('tier4', t4, m);
    const unclassified = !parent;
    const statusHtml = unclassified ? '<span class="channel-mini-pill">未启用、未分类</span>' : status(active, !channelEntityActive('tier3', parent, m));
    const refs = channelReferenceCount('tier4', t4.id) > 0;
    const draft = channelManagerUi().t4ParentDraft?.id === t4.id ? channelManagerUi().t4ParentDraft : null;
    const currentTier1 = draft ? (draft.tier1 || '') : (t2?.tier1_id || '');
    const currentTier2 = draft ? (draft.tier2 || '') : (parent?.tier2_id || '');
    const currentTier3 = draft ? (draft.tier3 || '') : (t4.tier3_code || '');
    const tier1Options = `<option value="" ${currentTier1?'':'selected'}>未启用、未分类</option>` + d.channels.tier1.slice().sort((a,b)=>(a.order||0)-(b.order||0)).map(x=>`<option value="${esc(x.id)}" ${x.id===currentTier1?'selected':''}>${esc(x.name)}</option>`).join('');
    const tier2List = currentTier1 ? d.channels.tier2.filter(x=>x.tier1_id===currentTier1).sort((a,b)=>(a.order||0)-(b.order||0)) : [];
    const tier2Options = `<option value="" ${currentTier2?'':'selected'}>${currentTier1 ? '不归属二级（未分类）' : '未启用、未分类'}</option>` + tier2List.map(x=>`<option value="${esc(x.id)}" ${x.id===currentTier2?'selected':''}>${esc(x.name)}</option>`).join('');
    const tier3List = currentTier2 ? d.activities.filter(a=>!isActivityLeaf(a) && a.tier2_id===currentTier2).sort((a,b)=>String(b.date || '').localeCompare(String(a.date || '')) || String(a.name || a.code).localeCompare(String(b.name || b.code), 'zh-CN')) : [];
    const parentOptions = `<option value="" ${currentTier3?'':'selected'}>${currentTier2 ? '不归属三级（未分类）' : '未启用、未分类'}</option>` + tier3List.map(a=>`<option value="${esc(a.code)}" ${a.code===currentTier3?'selected':''}>${esc(a.name || a.code)}</option>`).join('');
    return `<div class="channel-detail-kicker">四级渠道</div>
      <div class="channel-detail-title"><span class="channel-dot" style="background:${active?tone.dot:'#a89888'}"></span><b>${esc(t4.name || t4.id)}</b>${statusHtml}</div>
      <div class="channel-detail-grid">
        ${channelJumpMetricHtml('tier3', parent?.code, parent?.name || '-', '所属三级')}
        ${channelJumpMetricHtml('tier2', t2?.id, t2?.name || '-', '所属二级')}
        ${channelRefMetricHtml('tier4', t4.id, refs)}
      </div>
      ${channelReferencePanelHtml('tier4', t4.id)}
      <div class="channel-detail-form channel-basic-settings" style="margin-top:12px">
        <div class="channel-form-heading"><b>基础设置</b><span>名称、统计口径与逐级归属</span></div>
        <div class="fld"><label>四级渠道名称</label><input data-ch-t4-name="${esc(t4.id)}" value="${esc(t4.name || '')}"></div>
        ${channelTrackingControlHtml('tier4', t4.id, t4, m)}
        <div class="channel-detail-grid">
          <div class="fld"><label>归属一级</label><select data-ch-t4-tier1="${esc(t4.id)}">${tier1Options}</select></div>
          <div class="fld"><label>归属二级</label><select data-ch-t4-tier2="${esc(t4.id)}" ${currentTier1?'':'disabled'}>${tier2Options}</select></div>
        </div>
        <div class="fld"><label>归属三级</label><select data-ch-t4-parent="${esc(t4.id)}" ${currentTier2?'':'disabled'}>${parentOptions}</select></div>
        <div class="channel-soft-note">归属按一级 → 二级 → 三级逐级选择。选择“未启用、未分类”会清空归属并进入待处理列表;选择三级后自动保存四级归属。</div>
      </div>
      ${channelDetailDisclosure('更多操作', '升级、停用与删除', `<div class="channel-detail-actions"><button type="button" class="toolbtn small" data-promote-t4="${esc(t4.id)}">升级为三级</button><button type="button" class="toolbtn small" data-toggle-t4-active="${esc(t4.id)}">${t4.active===false?'恢复启用':'停用'}</button><button type="button" class="btn danger small" data-del-t4="${esc(t4.id)}">删除</button></div>`, {tone:'danger-zone'})}`;
  }
  return '<div class="channel-empty-state">请选择一个渠道</div>';
}

