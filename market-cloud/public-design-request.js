(function(){
  'use strict';
  const configSource=window.MARKET_SUPABASE_CONFIG||window.MARKET_CLOUD_CONFIG||{};
  const config={url:configSource.url||configSource.supabaseUrl||'',anonKey:configSource.anonKey||configSource.supabaseAnonKey||''};
  const cloudReady=()=>!window.DESIGN_REQUEST_FORCE_DEMO&&!!(config.url&&config.anonKey&&!String(config.url).includes('YOUR_'));
  const $=id=>document.getElementById(id);
  const form=$('design-request-form'),files=$('public-files'),fileList=$('public-file-list'),submit=$('public-submit'),error=$('public-error'),success=$('public-success');
  let dirty=false,submitting=false;
  const text=value=>value==null?'':String(value).trim();
  const safeName=value=>text(value).normalize('NFKC').replace(/[^\w.\-\u4e00-\u9fff]+/g,'-').replace(/^-+|-+$/g,'').slice(0,90)||'file';
  const api=path=>String(config.url||'').replace(/\/+$/,'')+path;

  function normalizeFormSemantics(){
    form?.querySelectorAll('input:not([type="hidden"]),select,textarea').forEach(control=>{
      if(!control.name&&control.id)control.name=control.id;
      if(!control.hasAttribute('autocomplete'))control.setAttribute('autocomplete','off');
      if(control.type==='email')control.spellcheck=false;
      const placeholder=control.getAttribute('placeholder');
      if(placeholder&&!/[。！？!?…]$/.test(placeholder))control.setAttribute('placeholder',placeholder.replace(/\.\.\.$/,'')+'…');
    });
    document.querySelectorAll('[data-lucide]').forEach(icon=>icon.setAttribute('aria-hidden','true'));
  }

  function headers(extra={}){return{apikey:config.anonKey||'',Authorization:`Bearer ${config.anonKey||''}`,...extra};}
  async function request(path,options={}){
    const response=await fetch(api(path),{...options,headers:headers(options.headers||{})});
    const raw=await response.text();let body={};try{body=raw?JSON.parse(raw):{};}catch(_){body={message:raw};}
    if(!response.ok)throw new Error(body.message||body.error_description||body.error||`请求失败 ${response.status}`);
    return body;
  }
  function selectedFiles(){return [...(files?.files||[])];}
  function renderFileList(){
    fileList?.replaceChildren(...selectedFiles().map(file=>{
      const item=document.createElement('span');item.title=item.textContent=file.name;return item;
    }));
  }
  function validateFiles(attachments){
    if(attachments.length>5)return '最多选择 5 个文件，请重新选择';
    const oversized=attachments.find(file=>file.size>5*1024*1024);
    return oversized?`${oversized.name} 超过 5MB，请更换文件`:'';
  }
  function activeCategory(){return form?.querySelector('[name="category"]:checked')?.value||'常规设计';}
  function activePanel(){return form?.querySelector(`[data-project-fields="${activeCategory()}"]`);}
  function fieldValue(panel,name){return text(panel?.querySelector(`[name="${name}"]`)?.value);}
  function radioValue(panel,name){return text(panel?.querySelector(`[name="${name}"]:checked`)?.value);}
  function renderProjectFields(){
    const category=activeCategory();
    form?.querySelectorAll('[data-project-fields]').forEach(panel=>{
      const active=panel.dataset.projectFields===category;panel.hidden=!active;
      panel.querySelectorAll('[data-required]').forEach(input=>{input.required=active;});
    });
    const qrField=form?.querySelector('[data-qr-field]'),needsQr=radioValue(activePanel(),'needs_qr');
    if(qrField)qrField.hidden=category!=='名片设计'||needsQr!=='是';
    error.textContent='';
    try{window.lucide?.createIcons({attrs:{'aria-hidden':'true'}});}catch(_){}
  }
  function requestDetails(panel,category){
    if(category==='业务宣发')return{campaign_headline:fieldValue(panel,'campaign_headline'),campaign_subheadline:fieldValue(panel,'campaign_subheadline'),business_highlights:fieldValue(panel,'business_highlights')};
    if(category==='名片设计')return{card_chinese_name:fieldValue(panel,'card_chinese_name'),card_english_name:fieldValue(panel,'card_english_name'),card_role:fieldValue(panel,'card_role'),card_phone:fieldValue(panel,'card_phone'),card_email:fieldValue(panel,'card_email'),needs_qr:radioValue(panel,'needs_qr'),production_format:radioValue(panel,'production_format'),qr_content:fieldValue(panel,'qr_content')};
    return{};
  }
  function payload(){
    const category=activeCategory(),panel=activePanel(),common=new FormData(form);
    const data={department:text(common.get('department')),requester_name:text(common.get('requester_name')),category,title:fieldValue(panel,'title'),due_date:text(common.get('due_date')),scene:fieldValue(panel,'scene'),requirement_doc:fieldValue(panel,'requirement_doc'),reference_links:text(common.get('reference_links')),output_format:fieldValue(panel,'output_format'),notes:text(common.get('notes')),request_details:requestDetails(panel,category)};
    if(category==='名片设计')data.title=`名片设计 - ${data.request_details.card_chinese_name||data.requester_name}`;
    if(category==='业务宣发')data.requirement_doc=data.request_details.business_highlights;
    return data;
  }
  function validate(data){
    const invalid=form?.querySelector(':invalid');
    if(!data.department||!data.requester_name||!data.category||!data.title||!data.due_date||invalid){
      error.textContent='请先完整填写当前项目带 * 的字段';invalid?.focus();return false;
    }
    return true;
  }
  async function uploadAttachments(result,attachments){
    if(!cloudReady()||!result?.id||!attachments.length)return[];
    const uploaded=[];
    for(const file of attachments){
      const path=`public/${result.id}/${Date.now()}-${Math.random().toString(36).slice(2,7)}-${safeName(file.name)}`;
      const response=await fetch(api(`/storage/v1/object/design-request-files/${path.split('/').map(encodeURIComponent).join('/')}`),{method:'POST',headers:headers({'Content-Type':file.type||'application/octet-stream','x-upsert':'false'}),body:file});
      if(!response.ok)throw new Error(`${file.name} 上传失败`);
      uploaded.push({name:file.name,type:file.type||'application/octet-stream',size:file.size,path});
    }
    if(uploaded.length)await request('/rest/v1/rpc/attach_design_request_files',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({payload:{id:result.id,public_token:result.public_token,attachments:uploaded}})});
    return uploaded;
  }
  function demoSubmit(data,attachments){
    const id=`DR-DEMO-${new Date().toISOString().slice(0,10).replace(/-/g,'')}-${Math.random().toString(36).slice(2,6).toUpperCase()}`;
    const stored=JSON.parse(localStorage.getItem('design-request-public-demo')||'[]');stored.unshift({...data,id,request_no:id,request_type:data.category,category:'未分类',priority:'P2',status:'pending_review',created_at:new Date().toISOString(),attachment_names:attachments.map(file=>file.name)});localStorage.setItem('design-request-public-demo',JSON.stringify(stored.slice(0,20)));return{request_no:id,id,public_token:'demo'};
  }
  function showSuccess(result,warning=''){dirty=false;submitting=false;form.hidden=true;success.hidden=false;success.tabIndex=-1;success.focus();$('public-request-no').textContent=result.request_no||'DR-UNKNOWN';$('public-success-note').textContent=warning||'设计团队会根据需求完整度完成审核和排期，可使用需求编号跟进进度。';try{window.lucide?.createIcons({attrs:{'aria-hidden':'true'}});}catch(_){} }
  function reset(){dirty=false;submitting=false;form.reset();files.value='';renderFileList();error.textContent='';form.hidden=false;success.hidden=true;submit.disabled=false;submit.removeAttribute('aria-busy');submit.innerHTML='<i data-lucide="send"></i><span>提交需求</span>';renderProjectFields();}

  form?.addEventListener('input',()=>{dirty=true;});
  form?.addEventListener('change',event=>{dirty=true;if(event.target.name==='category'||event.target.name==='needs_qr')renderProjectFields();});
  form?.addEventListener('submit',async event=>{
    event.preventDefault();if(submitting)return;error.textContent='';const data=payload(),attachments=selectedFiles();if(!validate(data))return;
    error.textContent=validateFiles(attachments);if(error.textContent){files.focus();return;}
    submitting=true;submit.disabled=true;submit.setAttribute('aria-busy','true');submit.innerHTML='<i data-lucide="loader-circle"></i><span>正在提交…</span>';
    try{
      let result,warning='';
      if(cloudReady()){result=await request('/rest/v1/rpc/submit_design_request',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({payload:data})});try{await uploadAttachments(result,attachments);}catch(uploadError){warning=`需求已提交，但附件上传未完成：${uploadError.message||uploadError}。请在需求池补充受控文件链接。`;}}
      else{result=demoSubmit(data,attachments);warning='当前为本地演示模式，正式云端页面会把需求写入独立云端需求表。';}
      showSuccess(result,warning);
    }catch(err){submitting=false;error.textContent=err.message||'提交失败，请检查网络后重试';submit.disabled=false;submit.removeAttribute('aria-busy');submit.innerHTML='<i data-lucide="send"></i><span>提交需求</span>';try{window.lucide?.createIcons({attrs:{'aria-hidden':'true'}});}catch(_){} }
  });
  files?.addEventListener('change',()=>{error.textContent=validateFiles(selectedFiles());renderFileList();});
  $('public-new-request')?.addEventListener('click',reset);
  window.addEventListener('beforeunload',event=>{if(!dirty)return;event.preventDefault();event.returnValue='';});
  normalizeFormSemantics();
  renderProjectFields();
})();
