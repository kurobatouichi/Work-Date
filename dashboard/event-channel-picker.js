(() => {
  'use strict';

  let selectedCodes = [];
  let pendingChannels = [];
  const originalEventChannelLabel = eventChannelLabel;

  function sorted(list){ return (list||[]).slice().sort((a,b)=>(a.order??999)-(b.order??999)||String(a.name||'').localeCompare(String(b.name||''),'zh-CN')); }
  function option(value,label,selected=false){ return `<option value="${esc(value)}" ${selected?'selected':''}>${esc(label)}</option>`; }
  function tier3Parent(code){ return state.data.activities.find(a=>!isActivityLeaf(a)&&a.code===code); }
  function tier4ByCode(code){ return String(code||'').startsWith('T4:')?(state.data.channels.tier4||[]).find(x=>x.id===String(code).slice(3)):null; }

  eventChannelLabel = function(code){
    const m=maps(), t4=tier4ByCode(code);
    if(t4){
      const parent=tier3Parent(t4.tier3_code), t2=m.t2[parent?.tier2_id], t1=m.t1[t2?.tier1_id];
      return [t1?.name,t2?.name,parent?.name,t4.name].filter(Boolean).join(' › ')||code;
    }
    const leaf=state.data.activities.find(a=>a.code===code&&isActivityLeaf(a));
    if(leaf){
      const parent=tier3Parent(leaf.tier3_parent_code), t2=m.t2[parent?.tier2_id||leaf.tier2_id], t1=m.t1[t2?.tier1_id], node=(state.data.channels.tier4||[]).find(x=>x.id===leaf.tier4_id);
      return [t1?.name,t2?.name,parent?.name,node?.name||leaf.name].filter(Boolean).join(' › ')||code;
    }
    const pending=pendingChannels.find(x=>x.code===code);
    if(pending){
      const t2=m.t2[pending.tier2_id], t1=m.t1[t2?.tier1_id];
      return [t1?.name,t2?.name,pending.name].filter(Boolean).join(' › ')||code;
    }
    return originalEventChannelLabel(code);
  };

  function renderTier1(){
    const el=$('ev-channel-tier1'), current=el.value;
    const items=sorted(state.data.channels.tier1).filter(x=>x.active!==false);
    el.innerHTML='<option value="">请选择一级渠道</option>'+items.map(x=>option(x.id,x.name,x.id===current)).join('');
  }
  function renderTier2(){
    const t1=$('ev-channel-tier1').value, el=$('ev-channel-tier2'), current=el.value;
    const items=sorted(state.data.channels.tier2).filter(x=>x.active!==false&&x.tier1_id===t1);
    el.disabled=!t1; el.innerHTML=option('',t1?'请选择二级渠道':'请先选择一级渠道')+items.map(x=>option(x.id,x.name,x.id===current)).join('');
    if(!items.some(x=>x.id===current)) el.value='';
    if($('ev-channel-create')) $('ev-channel-create').disabled=!el.value;
  }
  function renderTier3(){
    const t2=$('ev-channel-tier2').value, el=$('ev-channel-tier3'), current=el.value;
    if($('ev-channel-create')) $('ev-channel-create').disabled=!t2;
    const items=[...state.data.activities.filter(a=>!isActivityLeaf(a)&&a.active!==false&&a.tier2_id===t2),...pendingChannels.filter(a=>a.tier2_id===t2)].sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||String(a.name||'').localeCompare(String(b.name||''),'zh-CN'));
    el.disabled=!t2; el.innerHTML=option('',t2?'请选择三级渠道':'请先选择二级渠道')+items.map(x=>option(x.code,x.name||x.code,x.code===current)).join('');
    if(!items.some(x=>x.code===current)) el.value='';
  }
  function renderTier4(){
    const t3=$('ev-channel-tier3').value, el=$('ev-channel-tier4'), current=el.value;
    const items=sorted(state.data.channels.tier4).filter(x=>x.active!==false&&x.tier3_code===t3);
    el.disabled=!t3; el.innerHTML=option('',t3?'不细分四级（关联三级渠道）':'请先选择三级渠道')+items.map(x=>option(x.id,x.name||x.id,x.id===current)).join('');
    if(!items.some(x=>x.id===current)) el.value='';
    $('ev-channel-add').disabled=!t3;
  }
  function renderSelected(){
    const root=$('ev-channel-checks');
    if(!selectedCodes.length){ root.innerHTML='<span class="event-channel-selected-empty">尚未关联市场渠道</span>'; return; }
    root.innerHTML=selectedCodes.map((code,index)=>{const pending=pendingChannels.some(x=>x.code===code);return `<span class="event-channel-selected-item ${index===0?'primary':''} ${pending?'pending':''}"><input type="checkbox" value="${esc(code)}" checked hidden><span class="role">${pending?'待创建':index===0?'主执行':'协同'}</span>${esc(eventChannelLabel(code))}<button type="button" data-event-channel-remove="${esc(code)}" aria-label="移除关联">×</button></span>`;}).join('');
  }
  function initialize(codes=[]){
    pendingChannels=[];
    selectedCodes=[...new Set((codes||[]).filter(Boolean))];
    $('ev-channel-tier1').value=''; $('ev-channel-tier2').value=''; $('ev-channel-tier3').value=''; $('ev-channel-tier4').value='';
    renderTier1(); renderTier2(); renderTier3(); renderTier4(); renderSelected();
  }
  function addSelected(){
    const tier3=$('ev-channel-tier3').value, tier4=$('ev-channel-tier4').value;
    if(!tier3){ toast('请依次选择一级、二级和三级渠道'); return; }
    const code=tier4?`T4:${tier4}`:tier3;
    if(selectedCodes.includes(code)){ toast('该渠道已经关联'); return; }
    selectedCodes.push(code); renderSelected(); toast('已添加渠道关联');
  }
  function createPendingChannel(){
    const tier2Id=$('ev-channel-tier2').value, name=String($('ev-name').value||'').trim(), date=String($('ev-start').value||'').trim();
    if(!tier2Id){toast('请先选择一级和二级渠道');$('ev-channel-tier2').focus();return;}
    if(!name){toast('请先填写活动名称');$('ev-name').focus();return;}
    if(!date){toast('请先选择活动开始日期');$('ev-start').focus();return;}
    const existing=[...state.data.activities.filter(a=>!isActivityLeaf(a)),...pendingChannels].find(a=>a.tier2_id===tier2Id&&String(a.name||'').trim()===name&&String(a.date||'')===date);
    if(existing){$('ev-channel-tier3').value=existing.code;renderTier4();if(!selectedCodes.includes(existing.code)){selectedCodes.push(existing.code);renderSelected();}toast('已找到同名同日期渠道并完成关联');return;}
    const tier2=state.data.channels.tier2.find(x=>x.id===tier2Id), month=date.slice(0,7).replace('-',''), used=new Set([...state.data.activities,...pendingChannels].map(x=>String(x.code||'')).filter(Boolean));
    const draft={code:uniqueActivityCodeFromUsed(month,[name],used),seq:null,tier2_id:tier2Id,tier2_raw:tier2?.name||null,date,year:Number(date.slice(0,4)),name,active:true,lead_count_mode:'auto',target:0,leads_actual:0,valid_customers:0,opportunities:0,signed:0,partners:0,cost_exhibition:0,cost_travel:0,cost_labor:0};
    pendingChannels.push(draft);renderTier3();$('ev-channel-tier3').value=draft.code;renderTier4();selectedCodes.push(draft.code);renderSelected();renderEventDraftTables();toast('活动渠道已加入草稿，保存活动后同步到市场渠道');
  }
  function commitPending(codes=[]){
    const allowed=new Set(codes||selectedCodes), commits=pendingChannels.filter(x=>allowed.has(x.code)&&!state.data.activities.some(a=>a.code===x.code));
    commits.forEach(x=>state.data.activities.push(clone(x)));
    if(commits.length) clearMapsCache();
    pendingChannels=[];
    return commits.length;
  }

  const openEditorBase=openEventEditor;
  openEventEditor=function(id=null){
    openEditorBase(id);
    const event=id?(state.data.event_library||[]).find(x=>x.id===id):null;
    initialize(event?.channel_codes||[]);
  };

  $('ev-channel-tier1').addEventListener('change',()=>{ $('ev-channel-tier2').value='';$('ev-channel-tier3').value='';$('ev-channel-tier4').value='';renderTier2();renderTier3();renderTier4(); });
  $('ev-channel-tier2').addEventListener('change',()=>{ $('ev-channel-tier3').value='';$('ev-channel-tier4').value='';renderTier3();renderTier4(); });
  $('ev-channel-tier3').addEventListener('change',()=>{ $('ev-channel-tier4').value='';renderTier4(); });
  $('ev-channel-add').addEventListener('click',addSelected);
  $('ev-channel-create').addEventListener('click',createPendingChannel);
  $('ev-channel-checks').addEventListener('click',e=>{ const button=e.target.closest('[data-event-channel-remove]'); if(!button)return; selectedCodes=selectedCodes.filter(x=>x!==button.dataset.eventChannelRemove);renderSelected(); });

  window.eventChannelPicker={initialize,selected:()=>selectedCodes.slice(),draftChannels:()=>pendingChannels.map(x=>clone(x)),createPendingChannel,commitPending};
  window.eventChannelPickerTest=window.eventChannelPicker;
  // 云端未登录时数据尚未加载，登录完成后会由 renderAll 统一渲染。
  if(typeof state!=='undefined'&&state.data)renderEventLibrary();
})();
