(function(){
  'use strict';
  const BUCKET='event-sources';

  function enabled(){ return !!window.DASHBOARD_CLOUD; }
  function safeSegment(value){ return String(value||'file').normalize('NFKC').replace(/[^\w.\-\u4e00-\u9fff]+/g,'-').replace(/\.\.+/g,'-').replace(/^[.-]+|[.-]+$/g,'').slice(0,100)||'file'; }
  function encodePath(path){ const parts=String(path||'').split('/');if(parts.length!==3||parts.some(p=>!p||p==='.'||p==='..'||/[\\\u0000-\u001f]/.test(p)))throw new Error('附件路径无效');return parts.map(encodeURIComponent).join('/'); }
  function canWrite(){if(window.DashboardAccess&&!window.DashboardAccess.can('edit_dashboard'))throw new Error('当前权限不可修改活动附件');}
  function dataUrlBlob(dataUrl){
    const [head,body]=String(dataUrl||'').split(',');
    if(!body) throw new Error('附件内容无效');
    const mime=(head.match(/^data:([^;]+)/)||[])[1]||'application/octet-stream';
    const binary=atob(body), bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
    return new Blob([bytes],{type:mime});
  }
  async function request(path,options={},retry=true){
    if(typeof cloudConfigReady!=='function'||!cloudConfigReady()) throw new Error('Supabase 配置未完成');
    if(!cloudSession) throw new Error('尚未登录');
    const res=await fetch(cloudApiUrl(path),{...options,headers:cloudAuthHeaders(options.headers||{})});
    if(res.status===401&&retry&&cloudSession?.refresh_token){ await cloudRefreshSession(); return request(path,options,false); }
    if(!res.ok){ const text=await res.text(); let body={};try{body=JSON.parse(text);}catch(_){body={message:text};}throw new Error(body.message||body.error||`附件请求失败 ${res.status}`); }
    return res;
  }
  async function uploadPending(eventId,files){
    if(!enabled()) return files;
    canWrite();
    const actor=safeSegment(cloudSession?.user?.id||'team');
    const uploaded=[];
    for(const file of files||[]){
      if(file.storage_path||!file.data_url){uploaded.push(file);continue;}
      const path=`${actor}/${safeSegment(eventId)}/${safeSegment(file.id)}-${safeSegment(file.name)}`;
      const blob=dataUrlBlob(file.data_url);
      await request(`/storage/v1/object/${BUCKET}/${encodePath(path)}`,{method:'POST',headers:{'Content-Type':file.type||blob.type,'x-upsert':'false'},body:blob});
      uploaded.push({id:file.id,name:file.name,type:file.type||blob.type,size:file.size,uploaded_at:file.uploaded_at||new Date().toISOString(),storage_bucket:BUCKET,storage_path:path,uploaded_by:cloudSession?.user?.email||''});
    }
    return uploaded;
  }
  async function remove(files){
    if(!enabled()) return;
    canWrite();
    const prefixes=(files||[]).map(file=>file?.storage_path).filter(Boolean);
    prefixes.forEach(encodePath);
    if(!prefixes.length)return;
    await request(`/storage/v1/object/${BUCKET}`,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({prefixes})});
  }
  async function download(file){
    if(file?.data_url){ const a=document.createElement('a');a.href=file.data_url;a.download=file.name||'附件';a.click();return; }
    if(!file?.storage_path) throw new Error('附件地址不存在');
    if(file.storage_bucket&&file.storage_bucket!==BUCKET)throw new Error('附件存储桶无效');
    const res=await request(`/storage/v1/object/authenticated/${file.storage_bucket||BUCKET}/${encodePath(file.storage_path)}`);
    const blob=await res.blob(), url=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=url;a.download=file.name||'附件';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  window.DashboardCloudFiles={enabled,uploadPending,remove,download,bucket:BUCKET};
})();
