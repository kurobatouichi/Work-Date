(function(){
  'use strict';
  const runtime=window.DashboardDataRuntime;let timer=0,checkpointTimer=0;
  const scope=()=>window.DASHBOARD_CLOUD?(typeof cloudSession!=='undefined'?cloudSession?.user?.id||'signed-out':'signed-out'):'local';
  const prefsKey=()=>`dashboard-preferences-v1:${scope()}`;
  const sections=['filters','listUi','valueUi','eventUi','exposureRegionUi'];
  function prune(value,template){
    if(Array.isArray(template))return Array.isArray(value)?value.filter(v=>typeof v==='string'&&v.length<100).slice(0,20):template;
    if(template&&typeof template==='object')return Object.fromEntries(Object.keys(template).map(k=>[k,prune(value?.[k],template[k])]));
    if(typeof value===typeof template&&(typeof value!=='string'||value.length<=300))return value;
    return template;
  }
  function readPrefs(){try{const raw=JSON.parse(localStorage.getItem(prefsKey())||'{}');for(const key of sections)if(raw[key])state[key]=prune(raw[key],state[key]);}catch(_){} }
  function savePrefs(){
    if(window.DASHBOARD_SNAPSHOT||scope()==='signed-out')return;
    try{localStorage.setItem(prefsKey(),JSON.stringify(Object.fromEntries(sections.map(k=>[k,state[k]]))));}catch(_){/* UI preferences never block business saves. */}
  }
  function downloadText(name,text){const url=URL.createObjectURL(new Blob([text],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  const exportDraft=()=>downloadText('market-unsaved-draft.json',JSON.stringify(runtime.draft()||state.data,null,2));
  function gate(message,busy=false){
    let node=document.getElementById('data-recovery-gate');if(!node){node=document.createElement('div');node.id='data-recovery-gate';node.className='data-recovery-gate';document.body.append(node);}
    node.replaceChildren();const box=document.createElement('section');box.setAttribute('role',busy?'status':'alertdialog');box.setAttribute('aria-label','本地数据恢复');
    const heading=document.createElement('h2');heading.textContent=busy?'正在读取本地数据':'数据未能安全载入';box.append(heading);
    const p=document.createElement('p');p.textContent=message;box.append(p);
    if(!busy){
      const exportButton=document.createElement('button');exportButton.className='toolbtn';exportButton.textContent='导出原始数据';exportButton.onclick=()=>downloadText('market-recovery-original.json',runtime.recoveryText());box.append(exportButton);
      const label=document.createElement('label');label.className='btn';label.textContent='选择 JSON 备份恢复';const input=document.createElement('input');input.type='file';input.accept='.json,application/json';input.hidden=true;
      input.onchange=async()=>{try{const parsed=JSON.parse(await input.files[0].text()),next=await runtime.recover(parsed.data||parsed);state.data=next;normalizeData();await runtime.save(state.data,'恢复后结构检查');document.getElementById('data-recovery-gate').remove();renderAll();window.dispatchEvent(new Event('dashboard:local-ready'));}catch(e){p.textContent='恢复失败：'+e.message;}finally{input.value='';}};label.append(input);box.append(label);
      const retry=document.createElement('button');retry.className='toolbtn';retry.textContent='重新读取';retry.onclick=()=>location.reload();box.append(retry);
    }
    node.append(box);return node;
  }
  async function start(){
    if(window.DASHBOARD_CLOUD||window.DASHBOARD_SNAPSHOT)return;
    const blocker=gate('读取完整数据与备份后进入工作台。',true);
    try{
      state.data=await runtime.open(state.data);normalizeData();
      await runtime.save(state.data,'启动数据版本检查');readPrefs();window.__dashboardFirstRender=false;renderAll();blocker.remove();
      window.dispatchEvent(new Event('dashboard:local-ready'));
      navigator.storage?.persist?.().catch(()=>{});
      checkpointTimer=setInterval(()=>runtime.checkpoint(state.data).catch(e=>DashboardDiagnostics.record('checkpoint',e)),15*60*1000);
    }catch(e){runtime.fail(e);gate(e.message+'。原数据保留，请导出后使用完整备份恢复。');}
  }
  window.addEventListener('dashboard:storage-error',e=>{toast(e.detail?.message||'数据未保存，请导出草稿后检查空间或其他窗口');});
  const busy=document.createElement('div');busy.id='local-storage-status';busy.setAttribute('role','status');busy.hidden=true;document.body.append(busy);
  window.addEventListener('dashboard:storage-busy',()=>{busy.hidden=!runtime.status.pending;busy.textContent=runtime.status.pending?'正在保存到本机数据库…':'';});
  window.addEventListener('beforeunload',e=>{if(runtime.status.pending){e.preventDefault();e.returnValue='';}});
  document.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(savePrefs,400);});
  document.addEventListener('change',()=>{clearTimeout(timer);timer=setTimeout(savePrefs,100);});
  document.addEventListener('dashboard:view-change',savePrefs);
  let defaultPrefs;
  window.addEventListener('dashboard:cloud-ready',()=>{if(defaultPrefs)for(const k of sections)state[k]=structuredClone(defaultPrefs[k]);else defaultPrefs=Object.fromEntries(sections.map(k=>[k,structuredClone(state[k])]));readPrefs();renderAll();});
  window.addEventListener('pagehide',()=>{savePrefs();clearInterval(checkpointTimer);});
  const diagnosticsButton=document.createElement('button');diagnosticsButton.className='toolbtn';diagnosticsButton.id='dashboard-diagnostics-export';diagnosticsButton.textContent='导出诊断';diagnosticsButton.onclick=()=>downloadText('market-diagnostics.json',JSON.stringify(DashboardDiagnostics.report(),null,2));
  const draftButton=document.createElement('button');draftButton.className='toolbtn';draftButton.id='dashboard-draft-export';draftButton.textContent='导出未保存草稿';draftButton.onclick=exportDraft;
  document.querySelector('body>header .hdr-actions')?.append(diagnosticsButton,draftButton);
  const host=document.querySelector('#view-dash .hd')||document.querySelector('#backup-modal .hd');if(!diagnosticsButton.isConnected)host?.append(diagnosticsButton,draftButton);
  for(const [name,selector] of [['最近查看','.recent-views-panel'],['待办提醒','.todo-reminder-panel']]){
    const button=document.createElement('button');button.className='toolbtn';button.textContent=name;button.setAttribute('aria-expanded','false');
    button.onclick=e=>{e.stopPropagation();const panel=document.querySelector(selector);if(!panel)return;const open=!panel.classList.contains('utility-open');document.querySelectorAll('.utility-open').forEach(p=>p.classList.remove('utility-open'));panel.classList.toggle('utility-open',open);button.setAttribute('aria-expanded',String(open));};document.querySelector('body>header .hdr-actions')?.append(button);
  }
  document.addEventListener('click',e=>{if(!e.target.closest('.utility-open'))document.querySelectorAll('.utility-open').forEach(p=>p.classList.remove('utility-open'));});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelectorAll('.utility-open').forEach(p=>p.classList.remove('utility-open'));});
  window.DashboardLifecycle={start,readPrefs,savePrefs,exportDraft};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
