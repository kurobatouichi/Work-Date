(() => {
  'use strict';

  const SESSION_KEY = 'event-ai-config-session-v1';
  const LOCAL_KEY = 'event-ai-config-local-v1';
  const DURATION_KEY = 'event-ai-duration-history-v1';
  const DEFAULT_DASHBOARD_FOCUS = '优先分析渠道贡献、转化漏斗、投入产出、异常风险和下一步可执行动作。';
  const DEFAULT_EXPOSURE_FOCUS = '重点分析岗位贡献、平台效率、环比变化、目标差距、数据完整性和下月行动。';
  const DEFAULT_PROMOTION_PROJECT_PROMPT = ()=>window.DashboardPromotion?.prompts.project||'总结宣发项目执行、内容渠道表现、反馈、数据缺口和后续复盘动作。';
  const DEFAULT_PROMOTION_CHANNEL_PROMPT = ()=>window.DashboardPromotion?.prompts.channel||'总结选中渠道的执行、频次、曝光、反馈和优化动作，不将项目级签约归因给该渠道。';
  const MAX_SOURCE_CHARS = 120000;
  const MAX_PDF_BYTES = 20 * 1024 * 1024;
  const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
  const CLOUD_AI_CONFIG_TABLE = 'dashboard_ai_configs';
  const FIELD_LABELS = {
    name:'活动名称', brand:'活动品牌/系列', start_date:'开始日期', end_date:'结束日期',
    registration_deadline:'报名截止', type:'活动类型', format:'活动形式', edition:'届数', cycle:'举办周期',
    organizer:'主办方', coorganizer:'承办/协办单位', country:'举办国家/地区', province:'举办省份/州', city:'城市/平台', district:'举办区/县', venue:'场馆/地址',
    website:'官方网站', register_url:'报名链接', industries:'目标行业', audience:'目标观众/客户',
    description:'活动简介', scale_area:'展览面积（㎡）', scale_exhibitors:'展商数', scale_visitors:'观众数',
    scale_professional_pct:'专业观众占比', scale_countries:'覆盖国家/地区', scale_source:'规模数据来源',
    schedule:'活动日程', history:'历届公开数据', source:'信息来源'
  };
  const FIELD_TYPES = {
    start_date:'date', end_date:'date', registration_deadline:'date',
    scale_area:'number', scale_exhibitors:'number', scale_visitors:'number',
    scale_professional_pct:'number', scale_countries:'number', schedule:'textarea', history:'textarea'
  };
  const EVENT_FIELDS = Object.entries(FIELD_LABELS).map(([key,label])=>({
    key,label,type:FIELD_TYPES[key]||'text',required:key==='name'||key==='start_date'
  }));
  const EDITOR_FIELDS = {
    name:'ev-name',brand:'ev-brand',start_date:'ev-start',end_date:'ev-end',registration_deadline:'ev-deadline',
    type:'ev-type',format:'ev-format',edition:'ev-edition',cycle:'ev-cycle',organizer:'ev-organizer',
    coorganizer:'ev-coorganizer',country:'ev-country',province:'ev-province',city:'ev-city',district:'ev-district',venue:'ev-venue',website:'ev-website',register_url:'ev-register-url',
    industries:'ev-industries',audience:'ev-audience',description:'ev-description',scale_source:'ev-scale-source',source:'ev-source'
  };
  const stateAi = {sourceType:'url', sourceText:'', sourceLabel:'', sourceImage:'', uploadedFile:null, tableRows:null, batchEvents:null, batchStats:null, result:null, duplicate:null, busy:false,saving:false,lastModel:'',lastModelSwitched:false,lastServiceUrl:'',returnToEditor:false,returnToDetail:false,enrichTargetId:null,progressTimer:null,progressStarted:0,progressEstimate:0,progressValue:0,progressCap:0,progressStage:''};

  let activeConfigScope = 'event';
  let cloudConfigCache = null;
  let cloudConfigUpdatedAt = '';
  let cloudConfigLoading = null;
  let cloudConfigOwner = '';
  let cloudConfigRevision = 0;
  let cloudConfigDirty = false;
  let cloudConfigSaving = false;
  let cloudLoggedOut = false;
  function cloudUserId(){return !cloudLoggedOut&&typeof cloudSession!=='undefined'?cloudSession?.user?.id||'':'';}
  function clearCloudConfig(){
    cloudConfigCache=null;cloudConfigUpdatedAt='';cloudConfigLoading=null;cloudConfigRevision++;cloudConfigDirty=false;
  }
  function syncCloudOwner(){
    const owner=cloudUserId();
    if(owner!==cloudConfigOwner){clearCloudConfig();cloudConfigOwner=owner;}
    return owner;
  }
  function removeStoredAiConfig(){
    try{sessionStorage.removeItem(SESSION_KEY);}catch(_){}
    try{localStorage.removeItem(LOCAL_KEY);}catch(_){}
  }
  function configEdited(){
    if(!window.DASHBOARD_CLOUD)return;
    syncCloudOwner();cloudConfigRevision++;cloudConfigDirty=true;
    setAiStatus('有修改尚未保存到云端；点击“保存到云端”或“保存并完成”。');
  }
  function cleanBaseUrl(v){ return String(v || '').trim().replace(/\/+$/, '').replace(/\/(?:chat\/completions|responses|models)$/i,''); }
  function aiProxyConfig(){
    const raw=window.MARKET_AI_PROXY_CONFIG||{},protocol=window.location?.protocol||'';
    const baseUrl=cleanBaseUrl(raw.baseUrl||'');
    return{enabled:raw.enabled===true&&!!baseUrl&&/^https?:$/.test(protocol),force:raw.force===true,baseUrl};
  }
  function normalizeConfig(value={}){
    const proxy=aiProxyConfig(),storedBaseUrl=cleanBaseUrl(value.baseUrl);
    const baseUrl=proxy.enabled&&(proxy.force||!storedBaseUrl)?proxy.baseUrl:storedBaseUrl;
    const eventModel=String(value.eventModel||value.modules?.event?.model||value.model||'');
    const dashboardModel=String(value.dashboardModel||value.modules?.dashboard?.model||value.model||eventModel||'');
    const exposureModel=String(value.exposureModel||value.modules?.exposure?.model||dashboardModel||eventModel||'');
    const workbenchModel=String(value.workbenchModel||value.modules?.workbench?.model||dashboardModel||eventModel||'');
    const promotionModel=String(value.promotionModel||value.modules?.promotion?.model||dashboardModel||eventModel||'');
    let promotionFallbackModel=String(value.promotionFallbackModel||value.modules?.promotion?.fallbackModel||value.dashboardFallbackModel||'');
    let eventFallbackModel=String(value.eventFallbackModel||value.modules?.event?.fallbackModel||'');
    let dashboardFallbackModel=String(value.dashboardFallbackModel||value.modules?.dashboard?.fallbackModel||'');
    let exposureFallbackModel=String(value.exposureFallbackModel||value.modules?.exposure?.fallbackModel||dashboardFallbackModel||'');
    let workbenchFallbackModel=String(value.workbenchFallbackModel||value.modules?.workbench?.fallbackModel||dashboardFallbackModel||'');
    const hasFallbackService=!!cleanBaseUrl(value.fallbackUrl);
    if(!hasFallbackService&&eventFallbackModel===eventModel)eventFallbackModel='';
    if(!hasFallbackService&&dashboardFallbackModel===dashboardModel)dashboardFallbackModel='';
    if(!hasFallbackService&&exposureFallbackModel===exposureModel)exposureFallbackModel='';
    if(!hasFallbackService&&workbenchFallbackModel===workbenchModel)workbenchFallbackModel='';
    if(!hasFallbackService&&promotionFallbackModel===promotionModel)promotionFallbackModel='';
    const eventSearchMode=String(value.eventSearchMode||value.modules?.event?.searchMode||value.searchMode||'responses');
    const availableModels=[...new Set((Array.isArray(value.availableModels)?value.availableModels:[]).map(x=>String(x||'').trim()).filter(Boolean))];
    const fallbackAvailableModels=[...new Set((Array.isArray(value.fallbackAvailableModels)?value.fallbackAvailableModels:[]).map(x=>String(x||'').trim()).filter(Boolean))];
    return {
      protocol:value.protocol||'chat',baseUrl,fallbackUrl:cleanBaseUrl(value.fallbackUrl),apiKey:String(value.apiKey||''),fallbackKey:String(value.fallbackKey||''),remember:!!value.remember,
      promotionModel,promotionFallbackModel,promotionDepth:['brief','standard','deep'].includes(value.promotionDepth)?value.promotionDepth:'standard',promotionProjectPrompt:String(value.promotionProjectPrompt||DEFAULT_PROMOTION_PROJECT_PROMPT()),promotionChannelPrompt:String(value.promotionChannelPrompt||DEFAULT_PROMOTION_CHANNEL_PROMPT()),eventModel,eventFallbackModel,dashboardModel,dashboardFallbackModel,exposureModel,exposureFallbackModel,workbenchModel,workbenchFallbackModel,availableModels,fallbackAvailableModels,verifiedAt:String(value.verifiedAt||''),fallbackVerifiedAt:String(value.fallbackVerifiedAt||''),eventSearchMode:eventSearchMode==='chat'?'chat':'responses',dashboardDepth:['brief','standard','deep'].includes(value.dashboardDepth)?value.dashboardDepth:'standard',dashboardFocus:String(value.dashboardFocus||DEFAULT_DASHBOARD_FOCUS),exposureDepth:['brief','standard','deep'].includes(value.exposureDepth)?value.exposureDepth:'standard',exposureFocus:String(value.exposureFocus||DEFAULT_EXPOSURE_FOCUS),workbenchDepth:['fast','standard','deep'].includes(value.workbenchDepth)?value.workbenchDepth:'standard',workbenchThreshold:[.6,.72,.85].includes(Number(value.workbenchThreshold))?Number(value.workbenchThreshold):.72,
      model:eventModel,fallbackModel:eventFallbackModel,searchMode:eventSearchMode==='chat'?'chat':'responses'
    };
  }
  function readStoredConfig(){
    let stored=null;
    for(const store of [sessionStorage, localStorage]){
      try{ const x=JSON.parse(store.getItem(store===sessionStorage?SESSION_KEY:LOCAL_KEY)||'null'); if(x&&typeof x==='object'){stored=x;break;} }catch(_e){}
    }
    return stored;
  }
  function readConfig(scope='event'){
    if(window.DASHBOARD_CLOUD)syncCloudOwner();
    const stored=window.DASHBOARD_CLOUD?cloudConfigCache:readStoredConfig();
    const config=normalizeConfig(stored||{});
    if(scope==='all')return config;
    if(scope==='dashboard')return {...config,model:config.dashboardModel,fallbackModel:config.dashboardFallbackModel};
    if(scope==='exposure')return {...config,model:config.exposureModel,fallbackModel:config.exposureFallbackModel};
    if(scope==='promotion')return {...config,model:config.promotionModel,fallbackModel:config.promotionFallbackModel};
    if(scope==='workbench')return {...config,model:config.workbenchModel,fallbackModel:config.workbenchFallbackModel};
    return {...config,model:config.eventModel,fallbackModel:config.eventFallbackModel,searchMode:config.eventSearchMode};
  }
  function configFromForm(){
    const current=readConfig('all');
    const next=normalizeConfig({...current,promotionModel:$('event-ai-promotion-model').value,promotionFallbackModel:$('event-ai-promotion-fallback-model').value,promotionDepth:$('event-ai-promotion-depth').value,promotionProjectPrompt:$('event-ai-promotion-project-prompt').value.trim()||DEFAULT_PROMOTION_PROJECT_PROMPT(),promotionChannelPrompt:$('event-ai-promotion-channel-prompt').value.trim()||DEFAULT_PROMOTION_CHANNEL_PROMPT(),protocol:$('event-ai-protocol').value,baseUrl:$('event-ai-base-url').value,fallbackUrl:$('event-ai-fallback-url').value,apiKey:$('event-ai-key').value.trim(),fallbackKey:$('event-ai-fallback-key').value.trim(),eventModel:$('event-ai-model').value,eventFallbackModel:$('event-ai-fallback-model').value,dashboardModel:$('event-ai-dashboard-model').value,dashboardFallbackModel:$('event-ai-dashboard-fallback-model').value,exposureModel:$('event-ai-exposure-model').value,exposureFallbackModel:$('event-ai-exposure-fallback-model').value,workbenchModel:$('event-ai-workbench-model').value,workbenchFallbackModel:$('event-ai-workbench-fallback-model').value,eventSearchMode:$('event-ai-search-mode').value||'responses',dashboardDepth:$('event-ai-dashboard-depth').value||'standard',dashboardFocus:$('event-ai-dashboard-focus').value.trim()||DEFAULT_DASHBOARD_FOCUS,exposureDepth:$('event-ai-exposure-depth').value||'standard',exposureFocus:$('event-ai-exposure-focus').value.trim()||DEFAULT_EXPOSURE_FOCUS,workbenchDepth:$('event-ai-workbench-depth').value||'standard',workbenchThreshold:Number($('event-ai-workbench-threshold').value)||.72,remember:$('event-ai-remember').checked});
    if(next.baseUrl!==current.baseUrl||next.apiKey!==current.apiKey||next.protocol!==current.protocol){next.verifiedAt='';next.availableModels=[];}
    if(next.fallbackUrl!==current.fallbackUrl||next.fallbackKey!==current.fallbackKey||next.protocol!==current.protocol){next.fallbackVerifiedAt='';next.fallbackAvailableModels=[];}
    return next;
  }
  function writeConfig(config){
    config=normalizeConfig(config);
    if(window.DASHBOARD_CLOUD){
      if(!syncCloudOwner())return;
      cloudConfigCache={...config,remember:false};cloudConfigRevision++;cloudConfigDirty=true;
    }else{
      sessionStorage.setItem(SESSION_KEY,JSON.stringify(config));
      if(config.remember)localStorage.setItem(LOCAL_KEY,JSON.stringify(config));else localStorage.removeItem(LOCAL_KEY);
    }
    renderAiReady(config);
  }
  function cloudConfigEnabled(){
    return !!(window.DASHBOARD_CLOUD&&typeof cloudRequest==='function'&&!!cloudUserId());
  }
  function cloudConfigError(error){
    const code=String(error?.code||''),message=String(error?.message||error||'未知错误');
    if(['42P01','PGRST205'].includes(code)||/relation .*does not exist|could not find.*dashboard_ai_configs.*schema cache/i.test(message))return '云端尚未安装 AI 配置表，请先执行交付包中的 ai-config-migration.sql';
    if(code==='42501'||error?.status===403||/permission|policy|权限/i.test(message))return '当前账号没有保存 AI 配置的权限，请重新登录或检查数据库 RLS 策略';
    if(error?.status===401||/登录已过期|尚未登录/i.test(message))return '登录已过期，请重新登录后再保存';
    return message;
  }
  function renderCloudConfigState(message='',kind=''){
    const el=$('event-ai-security');if(!el)return;
    if(!window.DASHBOARD_CLOUD){el.textContent='主、备用 API Key 和各板块 AI 参数仅保存在当前浏览器；未勾选“记住”时，关闭会话后自动清除。';el.className='event-ai-security';return;}
    el.textContent=message||'云端模式：主备地址、API Key、模型及各板块参数保存到当前登录账号；换电脑登录同一账号后自动读取。浏览器存储不再写入配置副本。';
    el.className='event-ai-security'+(kind?' '+kind:'');
  }
  async function loadCloudConfig({silent=false}={}){
    const userId=syncCloudOwner();
    if(!cloudConfigEnabled()||cloudConfigDirty)return null;
    if(cloudConfigLoading)return cloudConfigLoading;
    const revision=cloudConfigRevision;
    const pending=(async()=>{
      try{
        if(!silent)renderCloudConfigState('正在从云端读取当前账号的 AI 配置…');
        const rows=await cloudRequest(`/rest/v1/${CLOUD_AI_CONFIG_TABLE}?user_id=eq.${encodeURIComponent(userId)}&select=config,updated_at&limit=1`,{headers:{Accept:'application/json'}});
        if(syncCloudOwner()!==userId||revision!==cloudConfigRevision)return null;
        if(!Array.isArray(rows))throw new Error('云端配置返回格式不正确，请重试');
        if(rows[0]?.config){
          cloudConfigCache=normalizeConfig({...rows[0].config,remember:false});cloudConfigUpdatedAt=String(rows[0].updated_at||'');cloudConfigDirty=false;
          removeStoredAiConfig();populateConfig();
          renderCloudConfigState(`已从云端同步当前账号的 AI 配置${cloudConfigUpdatedAt?` · ${new Date(cloudConfigUpdatedAt).toLocaleString('zh-CN',{hour12:false})}`:''}`,'good');
          return cloudConfigCache;
        }
        cloudConfigCache=null;populateConfig();
        renderCloudConfigState('当前账号还没有云端 AI 配置。填写后保存；如本机有旧配置，可点击“载入本机旧配置”核对后保存到当前账号。');
        return null;
      }catch(error){
        if(syncCloudOwner()!==userId||revision!==cloudConfigRevision)return null;
        const reason=cloudConfigError(error);renderCloudConfigState(`云端读取失败：${reason}。尚未获得可跨设备使用的配置。`,'bad');if(!silent)setAiStatus(`云端配置读取失败：${reason}`,'bad');return null;
      }
    })();
    cloudConfigLoading=pending;
    try{return await pending;}finally{if(cloudConfigLoading===pending)cloudConfigLoading=null;}
  }
  async function saveCloudConfig(config){
    const userId=syncCloudOwner(),revision=cloudConfigRevision;
    if(!cloudConfigEnabled())throw new Error('云端登录尚未完成，请重新登录后再保存');
    const payload={user_id:userId,config:normalizeConfig({...config,remember:false}),updated_by:userId};
    const rows=await cloudRequest(`/rest/v1/${CLOUD_AI_CONFIG_TABLE}?on_conflict=user_id&select=config,updated_at`,{method:'POST',headers:{'Content-Type':'application/json','Prefer':'resolution=merge-duplicates,return=representation'},body:JSON.stringify(payload)});
    if(syncCloudOwner()!==userId)throw new Error('账号已切换，原账号的保存结果不会载入当前页面');
    if(!Array.isArray(rows)||!rows[0]?.config||!rows[0]?.updated_at)throw new Error('云端未返回保存确认，请重试；尚不能确认跨设备同步');
    removeStoredAiConfig();
    const saved=normalizeConfig({...rows[0].config,remember:false});
    if(revision===cloudConfigRevision){cloudConfigCache=saved;cloudConfigUpdatedAt=String(rows[0].updated_at);cloudConfigDirty=false;cloudConfigRevision++;}
    return saved;
  }
  async function saveConfigFromForm({closeAfter=false,part='all',scope=activeConfigScope}={}){
    if(cloudConfigSaving)return false;
    const userId=syncCloudOwner(),form=configFromForm(),current=readConfig('all');
    const promptKeys={dashboard:['dashboardFocus'],exposure:['exposureFocus'],promotion:['promotionProjectPrompt','promotionChannelPrompt']}[scope]||[];
    const heldControls=part==='all'?[]:[...$('event-ai-drawer').querySelectorAll('input,select,textarea')].filter(el=>part==='prompts'?el.tagName!=='TEXTAREA':el.tagName==='TEXTAREA').map(el=>({el,value:el.value,checked:el.checked}));
    const sharedKeys=['protocol','baseUrl','fallbackUrl','apiKey','fallbackKey','remember','verifiedAt','fallbackVerifiedAt','availableModels','fallbackAvailableModels'];
    const moduleKeys={dashboard:['dashboardModel','dashboardFallbackModel','dashboardDepth'],exposure:['exposureModel','exposureFallbackModel','exposureDepth'],promotion:['promotionModel','promotionFallbackModel','promotionDepth'],event:['eventModel','eventFallbackModel','eventSearchMode'],workbench:['workbenchModel','workbenchFallbackModel','workbenchDepth','workbenchThreshold']}[scope]||[];
    const c=part==='prompts'?normalizeConfig({...current,...Object.fromEntries(promptKeys.map(key=>[key,form[key]]))}):part==='configuration'?normalizeConfig({...current,...Object.fromEntries([...sharedKeys,...moduleKeys].map(key=>[key,form[key]]))}):form;
    cloudConfigSaving=true;$('event-ai-save').disabled=true;$('event-ai-done').disabled=true;
    try{
      writeConfig(c);
      if(window.DASHBOARD_CLOUD){
        setAiStatus('正在保存 AI 配置到云端…');
        await saveCloudConfig(c);
        if(syncCloudOwner()!==userId)return false;
        renderCloudConfigState('AI 配置已保存到当前账号，可在其他电脑登录后自动同步；浏览器存储副本已清除。','good');
        if(!cloudConfigDirty)populateConfig();
        heldControls.forEach(({el,value,checked})=>{el.value=value;if(el.type==='checkbox')el.checked=checked;});
        if(part==='prompts'){if(form.baseUrl!==c.baseUrl||form.apiKey!==c.apiKey||form.protocol!==c.protocol)setConnectionState('primary','待验证');if(form.fallbackUrl!==c.fallbackUrl||form.fallbackKey!==c.fallbackKey||form.protocol!==c.protocol)setConnectionState('fallback','待验证');}
        setAiStatus(cloudConfigDirty?'提交的配置已保存；当前还有新修改，请再次保存。':'已保存到云端，同一账号可跨电脑使用。',cloudConfigDirty?'':'good');
      }else setAiStatus(part==='prompts'?'所选模块提示词已保存到本机。':'连接与模型配置已保存到本机；保存不代表连接验证成功。','good');
      renderModelCatalog();
      window.DashboardAIConsole?.saved(part,scope);
      if(closeAfter&&!cloudConfigDirty)closeConfig();
      return part==='all'?!cloudConfigDirty:true;
    }catch(error){
      if(window.DASHBOARD_CLOUD&&syncCloudOwner()!==userId)return false;
      const reason=cloudConfigError(error);
      renderCloudConfigState(`云端保存失败：${reason}。当前填写内容仅暂留本页，刷新或关闭后不会保留，请重试。`,'bad');
      setAiStatus(`未保存到云端：${reason}`,'bad');return false;
    }finally{cloudConfigSaving=false;$('event-ai-save').disabled=false;$('event-ai-done').disabled=false;}
  }
  function importLegacyConfig(){
    if(!cloudConfigEnabled())return;
    const legacy=readStoredConfig();if(!legacy)return;
    writeConfig(legacy);populateConfig();
    setAiStatus('已载入本机旧配置，尚未上传。请核对其是否属于当前账号，再点击“保存到云端”。');
  }
  function logoutCloudConfig(){
    cloudLoggedOut=true;cloudConfigOwner='';clearCloudConfig();removeStoredAiConfig();populateConfig();$('event-ai-key').type='password';$('event-ai-fallback-key').type='password';closeConfig();
    renderCloudConfigState('已退出登录，AI 配置已从本页清除。');
  }
  function renderAiReady(config=readConfig('all')){
    config=normalizeConfig(config);
    const connectionReady=!!(config.baseUrl&&(config.apiKey||canUseProxyWithoutClientKey(config.baseUrl)&&config.verifiedAt)),eventReady=connectionReady&&!!config.eventModel,dashboardReady=connectionReady&&!!config.dashboardModel,exposureReady=connectionReady&&!!config.exposureModel,promotionReady=connectionReady&&!!config.promotionModel,workbenchReady=connectionReady&&!!config.workbenchModel;
    $('event-ai-dot').classList.toggle('ready',eventReady&&dashboardReady&&exposureReady&&workbenchReady&&promotionReady);
    $('event-ai-dot').title=`AI控制台${workbenchReady?'已就绪':'未完成'} · 首页AI${dashboardReady?'已就绪':'未完成'} · 品牌曝光AI${exposureReady?'已就绪':'未完成'} · 活动库AI${eventReady?'已就绪':'未完成'}`;
    const promotionStatus=$('event-ai-promotion-ready');if(promotionStatus){promotionStatus.textContent=promotionReady?`主 ${config.promotionModel}${config.promotionFallbackModel?` · 备 ${config.promotionFallbackModel}`:''}`:'待配置';promotionStatus.classList.toggle('ready',promotionReady);}
    const dashboardStatus=$('event-ai-dashboard-ready'),exposureStatus=$('event-ai-exposure-ready'),eventStatus=$('event-ai-event-ready'),workbenchStatus=$('event-ai-workbench-ready');
    if(dashboardStatus){dashboardStatus.textContent=dashboardReady?`主 ${config.dashboardModel}${config.dashboardFallbackModel?` · 备 ${config.dashboardFallbackModel}`:''}`:'待配置';dashboardStatus.title=dashboardStatus.textContent;dashboardStatus.classList.toggle('ready',dashboardReady);}
    if(exposureStatus){exposureStatus.textContent=exposureReady?`主 ${config.exposureModel}${config.exposureFallbackModel?` · 备 ${config.exposureFallbackModel}`:''}`:'待配置';exposureStatus.title=exposureStatus.textContent;exposureStatus.classList.toggle('ready',exposureReady);}
    if(eventStatus){eventStatus.textContent=eventReady?`主 ${config.eventModel}${config.eventFallbackModel?` · 备 ${config.eventFallbackModel}`:''}`:'待配置';eventStatus.title=eventStatus.textContent;eventStatus.classList.toggle('ready',eventReady);}
    if(workbenchStatus){workbenchStatus.textContent=workbenchReady?`主 ${config.workbenchModel}${config.workbenchFallbackModel?` · 备 ${config.workbenchFallbackModel}`:''}`:'待配置';workbenchStatus.title=workbenchStatus.textContent;workbenchStatus.classList.toggle('ready',workbenchReady);}
  }
  function setModelOptions(id,models,selected,allowEmpty=false){
    const el=$(id);if(!el)return;
    const values=[...new Set((models||[]).filter(Boolean))];
    if(selected&&!values.includes(selected))values.unshift(selected);
    const empty=allowEmpty?'<option value="">不设置备用模型</option>':'';
    el.innerHTML=values.length?empty+values.map(x=>`<option value="${esc(x)}" ${x===selected?'selected':''}>${esc(x)}</option>`).join(''):`<option value="">${allowEmpty?'不设置备用模型':'请先读取模型'}</option>`;
    el.value=selected||'';
  }
  function modelAssignment(config,scope){
    const primary=scope==='promotion'?config.promotionModel:scope==='dashboard'?config.dashboardModel:scope==='exposure'?config.exposureModel:scope==='workbench'?config.workbenchModel:config.eventModel,fallback=scope==='promotion'?config.promotionFallbackModel:scope==='dashboard'?config.dashboardFallbackModel:scope==='exposure'?config.exposureFallbackModel:scope==='workbench'?config.workbenchFallbackModel:config.eventFallbackModel;
    return `主 ${primary||'待配置'}${fallback?` · 备 ${fallback}`:' · 未设备用'}`;
  }
  function combinedModels(config){return [...new Set([...(config.availableModels||[]),...(config.fallbackAvailableModels||[])])];}
  function setConnectionState(kind,message,state=''){
    const el=$(kind==='fallback'?'event-ai-fallback-state':'event-ai-primary-state');if(!el)return;el.textContent=message;el.className='event-ai-connection-state'+(state?' '+state:'');
  }
  function renderModelCatalog(config=readConfig('all')){
    const box=$('event-ai-model-catalog'),models=combinedModels(config);if(!box)return;
    box.hidden=!models.length;if(!models.length)return;
    $('event-ai-model-count').textContent=`主 ${config.availableModels.length} 个 · 备用 ${config.fallbackAvailableModels.length} 个`;
    $('event-ai-model-verified').textContent=config.verifiedAt||config.fallbackVerifiedAt?'连接已验证':'尚未验证';
    const shown=models.slice(0,16);$('event-ai-model-chips').innerHTML=shown.map(model=>`<span class="event-ai-model-chip" title="${esc(model)}">${esc(model)}</span>`).join('')+(models.length>shown.length?`<span class="event-ai-model-chip">另有 ${models.length-shown.length} 个</span>`:'');
    $('event-ai-model-auto').innerHTML=`<b>当前配置</b><br>AI控制台：${esc(modelAssignment(config,'workbench'))}<br>首页：${esc(modelAssignment(config,'dashboard'))}<br>品牌曝光：${esc(modelAssignment(config,'exposure'))}<br>活动库：${esc(modelAssignment(config,'event'))}<br>渠道宣发：${esc(modelAssignment(config,'promotion'))}`;
  }
  function chooseBackup(models,primary,current=''){
    if(current&&current!==primary&&models.includes(current))return current;
    return models.find(model=>model!==primary)||'';
  }
  function syncFallbackSelection(scope,autoPick=false){
    const primary=$(scope==='promotion'?'event-ai-promotion-model':scope==='dashboard'?'event-ai-dashboard-model':scope==='exposure'?'event-ai-exposure-model':scope==='workbench'?'event-ai-workbench-model':'event-ai-model'),fallback=$(scope==='promotion'?'event-ai-promotion-fallback-model':scope==='dashboard'?'event-ai-dashboard-fallback-model':scope==='exposure'?'event-ai-exposure-fallback-model':scope==='workbench'?'event-ai-workbench-fallback-model':'event-ai-fallback-model');if(!primary||!fallback)return;
    if(!cleanBaseUrl($('event-ai-fallback-url')?.value)&&fallback.value===primary.value)fallback.value=autoPick?[...fallback.options].map(x=>x.value).find(value=>value&&value!==primary.value)||'':'';
  }
  function updatePrimaryUrlUi({changed=false}={}){
    const input=$('event-ai-base-url'),hint=$('event-ai-base-url-hint'),reset=$('event-ai-proxy-reset'),proxy=aiProxyConfig();
    if(!input)return;
    const usingProxy=proxy.enabled&&cleanBaseUrl(input.value)===proxy.baseUrl;
    input.readOnly=proxy.enabled&&proxy.force;
    input.title=input.readOnly?'当前部署已强制使用同源代理，地址由服务端配置':'';
    if(reset){reset.hidden=!proxy.enabled;reset.disabled=!proxy.enabled||usingProxy||input.readOnly;}
    if(hint){
      hint.classList.toggle('proxy',usingProxy);hint.classList.toggle('custom',proxy.enabled&&!usingProxy);
      hint.textContent=input.readOnly?'当前部署已强制使用同源代理，真实上游地址由服务端配置。':usingProxy?'正在使用同源代理，浏览器不会直接跨域连接上游。':'已使用自定义地址；若为外部域名，服务端必须在实际 GET/POST 响应中允许当前看板域名跨域。';
    }
    if(changed){configEdited();setConnectionState('primary','待验证');setAiStatus('主连接地址已更改，请重新验证后保存。');}
  }
  function populateConfig(){
    const c=readConfig('all');
    const proxy=aiProxyConfig(),baseInput=$('event-ai-base-url');
    if(window.DASHBOARD_CLOUD){
      $('event-ai-save').textContent='保存到云端';$('event-ai-done').textContent=window.DashboardAIConsole?'保存全部并返回':'保存并完成';
      $('event-ai-key').placeholder='保存到当前云端账号';
    }
    if($('event-ai-cloud-tools'))$('event-ai-cloud-tools').hidden=!window.DASHBOARD_CLOUD;
    if($('event-ai-migrate'))$('event-ai-migrate').hidden=!window.DASHBOARD_CLOUD||!readStoredConfig();
    $('event-ai-protocol').value=c.protocol||'chat'; baseInput.value=c.baseUrl||''; $('event-ai-fallback-url').value=c.fallbackUrl||''; $('event-ai-key').value=c.apiKey||''; $('event-ai-fallback-key').value=c.fallbackKey||''; $('event-ai-remember').checked=!!c.remember;if($('event-ai-remember-row'))$('event-ai-remember-row').hidden=!!window.DASHBOARD_CLOUD;updatePrimaryUrlUi();
    $('event-ai-search-mode').value=c.eventSearchMode||'responses';$('event-ai-dashboard-depth').value=c.dashboardDepth||'standard';$('event-ai-dashboard-focus').value=c.dashboardFocus||DEFAULT_DASHBOARD_FOCUS;$('event-ai-exposure-depth').value=c.exposureDepth||'standard';$('event-ai-exposure-focus').value=c.exposureFocus||DEFAULT_EXPOSURE_FOCUS;$('event-ai-workbench-depth').value=c.workbenchDepth||'standard';$('event-ai-workbench-threshold').value=String(c.workbenchThreshold||.72);
    $('event-ai-promotion-depth').value=c.promotionDepth;$('event-ai-promotion-project-prompt').value=c.promotionProjectPrompt;$('event-ai-promotion-channel-prompt').value=c.promotionChannelPrompt;
    const fallbackModels=c.fallbackUrl?c.fallbackAvailableModels:c.availableModels;
    setModelOptions('event-ai-promotion-model',c.availableModels,c.promotionModel);setModelOptions('event-ai-promotion-fallback-model',fallbackModels,c.promotionFallbackModel,true);setModelOptions('event-ai-model',c.availableModels,c.eventModel);setModelOptions('event-ai-fallback-model',fallbackModels,c.eventFallbackModel,true);setModelOptions('event-ai-dashboard-model',c.availableModels,c.dashboardModel);setModelOptions('event-ai-dashboard-fallback-model',fallbackModels,c.dashboardFallbackModel,true);setModelOptions('event-ai-exposure-model',c.availableModels,c.exposureModel);setModelOptions('event-ai-exposure-fallback-model',fallbackModels,c.exposureFallbackModel,true);setModelOptions('event-ai-workbench-model',c.availableModels,c.workbenchModel);setModelOptions('event-ai-workbench-fallback-model',fallbackModels,c.workbenchFallbackModel,true);
    setConnectionState('primary',c.verifiedAt?'已验证':c.baseUrl&&c.apiKey?'待验证':'未配置',c.verifiedAt?'good':'');setConnectionState('fallback',c.fallbackVerifiedAt?'已验证':c.fallbackUrl||c.fallbackKey?'待验证':'未配置',c.fallbackVerifiedAt?'good':'');
    if(c.baseUrl&&c.apiKey) setAiStatus(`${proxy.enabled&&c.baseUrl===proxy.baseUrl?'同源代理已启用':'连接配置已保存'} · ${[c.workbenchModel&&'AI控制台',c.dashboardModel&&'首页',c.exposureModel&&'品牌曝光',c.eventModel&&'活动库',c.promotionModel&&'渠道宣发'].filter(Boolean).join('、')||'尚未选择板块模型'}`,'good');
    else setAiStatus('尚未完成基础连接');
    if(window.DASHBOARD_CLOUD)setAiStatus(cloudConfigDirty?'有配置尚未保存到云端。':cloudConfigUpdatedAt?'已从云端载入当前账号配置。':'尚未载入云端配置。',cloudConfigUpdatedAt&&!cloudConfigDirty?'good':'');
    renderAiReady(c);renderModelCatalog(c);
  }
  function setAiStatus(message,kind='') { const el=$('event-ai-status'); el.textContent=message; el.className='event-ai-status'+(kind?' '+kind:''); }
  function setConfigScope(scope='event'){
    activeConfigScope=['connection','dashboard','exposure','event','workbench','promotion'].includes(scope)?scope:'event';
    document.querySelectorAll('[data-ai-config-scope]').forEach(button=>{const active=button.dataset.aiConfigScope===activeConfigScope;button.classList.toggle('active',active);button.setAttribute('aria-selected',String(active));});
    document.querySelectorAll('[data-ai-config-pane]').forEach(pane=>pane.classList.toggle('active',pane.dataset.aiConfigPane===activeConfigScope));
    const labels={promotion:'渠道宣发总结模型与默认提示词',connection:'共用API连接与密钥',dashboard:'首页经营分析参数',exposure:'品牌曝光月度经营分析参数',event:'活动库解析与搜索参数',workbench:'AI控制台智能导入参数'};if($('event-ai-config-context'))$('event-ai-config-context').textContent=labels[activeConfigScope];window.DashboardAIConsole?.scope(activeConfigScope);
  }
  function openConfig(scope='event'){
    populateConfig();const c=readConfig('all'),target=['workbench','promotion'].includes(scope)?scope:aiConfigReady({...c,model:c.eventModel})?scope:'connection';setConfigScope(target);
    if(window.DASHBOARD_CLOUD&&!cloudConfigDirty)loadCloudConfig();
    if(window.DashboardAIConsole){window.DashboardAIConsole.present(scope);}else{$('event-ai-backdrop').classList.add('show'); $('event-ai-drawer').classList.add('open');} $('ai-import-config')?.setAttribute('aria-expanded','true');
  }
  function closeConfig(){ if(window.DASHBOARD_CLOUD&&cloudConfigDirty&&cloudUserId())writeConfig(configFromForm()); $('event-ai-backdrop').classList.remove('show'); $('event-ai-drawer').classList.remove('open'); $('ai-import-config')?.setAttribute('aria-expanded','false'); window.DashboardAIConsole?.dismiss(); }

  async function aiFetch(url,options){
    if(typeof window.__EVENT_AI_MOCK_FETCH === 'function') return window.__EVENT_AI_MOCK_FETCH(url,options);
    return fetch(url,options);
  }
  async function localAiProxy(baseUrl){
    const location=window.location||{};
    if(typeof window.__EVENT_AI_MOCK_FETCH==='function'||(!['127.0.0.1','localhost'].includes(location.hostname)&&location.protocol!=='file:')||!/^https?:\/\//.test(baseUrl))return '';
    const origin=location.protocol==='file:'?'http://127.0.0.1:4173':location.origin;
    try{
      const response=await fetch(`${origin}/api/opencode/status`,{signal:AbortSignal.timeout(1500)}),info=await response.json();
      return response.ok&&info.service==='market-ai-local-proxy'&&info.upstreams?.includes(baseUrl)?`${origin}/api/opencode/v1`:'';
    }catch(_){return '';}
  }
  function canUseProxyWithoutClientKey(baseUrl){
    const normalized=cleanBaseUrl(baseUrl),protocol=window.location?.protocol||'';
    return (protocol==='file:' || /^https?:$/.test(protocol))&&normalized.startsWith('/api/opencode/');
  }
  function aiConfigReady(config){return !!(config?.baseUrl&&(config.apiKey||canUseProxyWithoutClientKey(config.baseUrl))&&config.model);}
  const GO_BASE_URL='https://opencode.ai/zen/go/v1';
  function goProxyUrl(baseUrl){
    if(cleanBaseUrl(baseUrl)!==GO_BASE_URL)return '';
    if(window.location?.protocol==='file:')return 'http://127.0.0.1:4173/api/opencode/go/v1';
    return aiProxyConfig().enabled?'/api/opencode/go/v1':'';
  }
  function requestSession(){return window.crypto?.randomUUID?.()||`market-${Date.now()}-${Math.random().toString(36).slice(2)}`;}
  async function requestJson(baseUrl,path,config,options={}){
    baseUrl=cleanBaseUrl(baseUrl);
    const pageProtocol=window.location?.protocol||'';
    if(pageProtocol==='file:'&&baseUrl.startsWith('/api/opencode/'))baseUrl=`http://127.0.0.1:4173${baseUrl}`;
    const apiKey=String(config.routeApiKey??config.apiKey??'').trim(),goProxy=goProxyUrl(baseUrl),proxy=goProxy||await localAiProxy(baseUrl);
    const requestUrl=(proxy||baseUrl)+path;
    const headers={Accept:'application/json',...(apiKey?{Authorization:`Bearer ${apiKey}`}:{ } ),...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{}),...(proxy&&!goProxy?{'X-Market-AI-Upstream':baseUrl}:{}),...(baseUrl===GO_BASE_URL?{'x-opencode-session':config.requestSession||requestSession()}:{})};
    const response=await aiFetch(requestUrl,{...options,signal:options.signal||AbortSignal.timeout(120000),headers});
    let payload=null,invalidJson=false; try{ payload=await response.json(); }catch(_e){invalidJson=true;}
    if(!response.ok){
      const reason=payload?.error?.message||payload?.message||payload?.error||'';
      throw new Error(`HTTP ${response.status}${reason?`：${reason}`:''}`);
    }
    if(invalidJson)throw new Error(requestUrl.includes('/api/opencode')?'代理接口返回了网页，当前部署不支持此代理路由。请部署包含新版 _worker.js 的完整交付包。':'接口返回的不是 JSON 数据，请确认填写的是 API 地址（通常以 /v1 结尾），而非渠道网站首页。');
    return payload;
  }
  function friendlyAiRequestError(error,baseUrl){
    const message=String(error?.message||error||'');
    if(/请在看板 AI 配置中填写该渠道的 API Key/i.test(message))return '代理已连通，但没有可用 API Key；请在页面填写 Key，或在 Cloudflare Secret 中配置 OPENCODE_API_KEY。';
    if(error?.name==='TimeoutError'||error?.name==='AbortError')return '连接验证超时，请检查该渠道的网络与服务状态后重试。';
    if(!/^HTTP \d+/.test(message)&&/Failed to fetch|Load failed|NetworkError|fetch/i.test(message)){
      const protocol=window.location?.protocol||'';
      if(protocol==='file:')return '当前打开的是本地 file 页面；请先启动本机代理并用 http://127.0.0.1:4173/index.html 打开，或直接打开已部署的云端地址。';
      if(goProxyUrl(baseUrl))return 'OpenCode Go 备用代理未能完成请求；请确认已部署支持备用路由的新版包。主连接无需修改。';
      if(String(baseUrl).startsWith('/api/opencode/'))return '同源代理无法连通，请检查服务端的 OPENCODE_UPSTREAM 或 Nginx 反向代理配置';
      return '浏览器未能完成请求，请检查网络、证书和跨域设置；跨域响应需允许当前来源，并在 Allow-Headers 中明确列出 Authorization。';
    }
    return `${message}\n请求地址：${cleanBaseUrl(baseUrl)}/models`;
  }
  function modelRoutes(config){
    const proxyRoute=baseUrl=>canUseProxyWithoutClientKey(baseUrl);
    const routes=[];if(config.baseUrl&&(config.apiKey||proxyRoute(config.baseUrl))&&config.model)routes.push({baseUrl:cleanBaseUrl(config.baseUrl),apiKey:config.apiKey,model:config.model,switched:false,serviceIndex:0,modelIndex:0});
    if(config.fallbackUrl&&config.fallbackKey&&config.fallbackModel)routes.push({baseUrl:cleanBaseUrl(config.fallbackUrl),apiKey:config.fallbackKey,model:config.fallbackModel,switched:true,serviceIndex:1,modelIndex:1});
    else if(!config.fallbackUrl&&config.baseUrl&&config.apiKey&&config.fallbackModel&&config.fallbackModel!==config.model)routes.push({baseUrl:cleanBaseUrl(config.baseUrl),apiKey:config.apiKey,model:config.fallbackModel,switched:true,serviceIndex:0,modelIndex:1});
    return routes;
  }
  async function requestModelJson(config,path,makeOptions,parsePayload=null){
    config={...config,requestSession:config.requestSession||requestSession()};
    const routes=modelRoutes(config);if(!routes.length)throw new Error('未配置可用的主模型或备用模型');let lastError;
    for(const route of routes){
      try{const options=makeOptions(route.model);const payload=await requestJson(route.baseUrl,path,{...config,model:route.model,routeApiKey:route.apiKey},options),result=parsePayload?parsePayload(payload,route):payload;stateAi.lastModel=route.model;stateAi.lastModelSwitched=route.switched;stateAi.lastServiceUrl=route.baseUrl;return result;}
      catch(error){lastError=error;}
    }
    throw new Error(`主模型和备用模型均调用失败：${lastError?.message||'请求失败'}`);
  }
  function textModels(data){return (Array.isArray(data?.data)?data.data:Array.isArray(data)?data:[]).map(x=>typeof x==='string'?x:x?.id).filter(Boolean).filter(x=>!/image|dall|whisper|tts|audio|embedding|rerank/i.test(x));}
  function setPrimaryModelOptions(config,models){
    config.eventModel=models.includes(config.eventModel)?config.eventModel:models[0];config.dashboardModel=models.includes(config.dashboardModel)?config.dashboardModel:models[0];config.exposureModel=models.includes(config.exposureModel)?config.exposureModel:models[0];config.workbenchModel=models.includes(config.workbenchModel)?config.workbenchModel:models[0];config.promotionModel=models.includes(config.promotionModel)?config.promotionModel:models[0];config.availableModels=models;
    setModelOptions('event-ai-promotion-model',models,config.promotionModel);setModelOptions('event-ai-model',models,config.eventModel);setModelOptions('event-ai-dashboard-model',models,config.dashboardModel);setModelOptions('event-ai-exposure-model',models,config.exposureModel);setModelOptions('event-ai-workbench-model',models,config.workbenchModel);
  }
  function setFallbackModelOptions(config,models){
    config.eventFallbackModel=models.includes(config.eventFallbackModel)?config.eventFallbackModel:models[0]||'';config.dashboardFallbackModel=models.includes(config.dashboardFallbackModel)?config.dashboardFallbackModel:models[0]||'';config.exposureFallbackModel=models.includes(config.exposureFallbackModel)?config.exposureFallbackModel:models[0]||'';config.workbenchFallbackModel=models.includes(config.workbenchFallbackModel)?config.workbenchFallbackModel:models[0]||'';config.promotionFallbackModel=models.includes(config.promotionFallbackModel)?config.promotionFallbackModel:models[0]||'';config.fallbackAvailableModels=models;
    setModelOptions('event-ai-promotion-fallback-model',models,config.promotionFallbackModel,true);setModelOptions('event-ai-fallback-model',models,config.eventFallbackModel,true);setModelOptions('event-ai-dashboard-fallback-model',models,config.dashboardFallbackModel,true);setModelOptions('event-ai-exposure-fallback-model',models,config.exposureFallbackModel,true);setModelOptions('event-ai-workbench-fallback-model',models,config.workbenchFallbackModel,true);
  }
  function connectionForm(){const current=readConfig('all');return {...configFromForm(),dashboardFocus:current.dashboardFocus,exposureFocus:current.exposureFocus,promotionProjectPrompt:current.promotionProjectPrompt,promotionChannelPrompt:current.promotionChannelPrompt};}
  async function refreshConnection(kind='primary'){
    const requestOwner=cloudUserId();
    const fallback=kind==='fallback',config=connectionForm(),baseUrl=fallback?config.fallbackUrl:config.baseUrl,apiKey=fallback?config.fallbackKey:config.apiKey,button=$(fallback?'event-ai-fallback-refresh':'event-ai-refresh');
    if(!baseUrl||(!apiKey&&!canUseProxyWithoutClientKey(baseUrl))){setConnectionState(kind,'配置不完整','bad');setAiStatus(`请先填写${fallback?'备用':'主'} API URL和API Key`,'bad');return;}
    const unchanged=()=>{if(window.DASHBOARD_CLOUD&&cloudUserId()!==requestOwner)return false;const latest=connectionForm();return latest.protocol===config.protocol&&(fallback?latest.fallbackUrl===baseUrl&&latest.fallbackKey===apiKey:latest.baseUrl===baseUrl&&latest.apiKey===apiKey);};
    setConnectionState(kind,'验证中');setAiStatus(`正在验证${fallback?'备用':'主'}连接并读取模型…`);button.disabled=true;
    try{
      const data=await requestJson(baseUrl,'/models',{...config,routeApiKey:apiKey},{method:'GET',signal:AbortSignal.timeout(20000)}),models=textModels(data);if(!models.length)throw new Error('接口可连接，但没有检测到文字分析模型');
      if(!unchanged())return;
      Object.assign(config,connectionForm());
      const now=new Date().toISOString();if(fallback){setFallbackModelOptions(config,models);config.fallbackVerifiedAt=now;}else{setPrimaryModelOptions(config,models);config.verifiedAt=now;if(!config.fallbackUrl){config.promotionFallbackModel=chooseBackup(models,config.promotionModel,config.promotionFallbackModel);config.eventFallbackModel=chooseBackup(models,config.eventModel,config.eventFallbackModel);config.dashboardFallbackModel=chooseBackup(models,config.dashboardModel,config.dashboardFallbackModel);config.exposureFallbackModel=chooseBackup(models,config.exposureModel,config.exposureFallbackModel);config.workbenchFallbackModel=chooseBackup(models,config.workbenchModel,config.workbenchFallbackModel);setFallbackModelOptions(config,models);}}
      writeConfig(config);renderModelCatalog(config);setConnectionState(kind,'已验证','good');setAiStatus(`${fallback?'备用':'主'}连接有效 · 检测到 ${models.length} 个文字模型（仅验证模型列表）${window.DASHBOARD_CLOUD?' · 尚未保存到云端，请点击保存':''}`,'good');
    }catch(error){if(unchanged()){config[fallback?'fallbackVerifiedAt':'verifiedAt']='';writeConfig({...connectionForm(),[fallback?'fallbackVerifiedAt':'verifiedAt']:''});renderModelCatalog();setConnectionState(kind,'验证失败','bad');setAiStatus(`${fallback?'备用':'主'}连接失败：${friendlyAiRequestError(error,baseUrl)}`,'bad');}}
    finally{button.disabled=false;}
  }
  function refreshModels(){return refreshConnection('primary');}
  function refreshFallbackModels(){return refreshConnection('fallback');}

  function estimateDuration(){
    let history={}; try{history=JSON.parse(localStorage.getItem(DURATION_KEY)||'{}')||{};}catch(_e){}
    if(Number(history[stateAi.sourceType])>0) return Math.max(12000,Math.min(180000,Number(history[stateAi.sourceType])));
    const defaults={url:45000,file:40000,text:25000,search:60000}; let estimate=defaults[stateAi.sourceType]||35000;
    if(stateAi.sourceType==='file'){
      const file=stateAi.uploadedFile||$('event-import-file').files?.[0], size=file?.size||0, isPdf=/pdf/i.test(file?.type||'')||/\.pdf$/i.test(file?.name||'');
      estimate+=Math.min(isPdf?60000:30000,size/1024/1024*(isPdf?5000:3000));
    }
    if(stateAi.sourceType==='text') estimate+=Math.min(30000,($('event-import-text').value||'').length/200);
    return estimate;
  }
  function recordDuration(){
    const duration=Date.now()-stateAi.progressStarted; if(duration<1000)return;
    let history={}; try{history=JSON.parse(localStorage.getItem(DURATION_KEY)||'{}')||{};}catch(_e){}
    const old=Number(history[stateAi.sourceType]); history[stateAi.sourceType]=old?Math.round(old*.65+duration*.35):duration;
    try{localStorage.setItem(DURATION_KEY,JSON.stringify(history));}catch(_e){}
  }
  function formatSeconds(ms){return `${Math.max(0,Math.ceil(ms/1000))}秒`;}
  function renderProgress(detail=''){
    const elapsed=Math.max(0,Date.now()-stateAi.progressStarted), remaining=stateAi.progressEstimate-elapsed;
    $('event-import-meter').classList.add('show'); $('event-import-meter-bar').style.width=`${stateAi.progressValue}%`; $('event-import-meter-percent').textContent=`${stateAi.progressValue}%`; $('event-import-meter-stage').textContent=stateAi.progressStage; $('event-import-meter-detail').textContent=detail;
    $('event-import-meter-elapsed').textContent=`已用时 ${formatSeconds(elapsed)}`; $('event-import-meter-eta').textContent=remaining>0?`预计剩余 ${formatSeconds(remaining)}`:'预计时间已到 · 正在等待模型';
  }
  function tickProgress(){
    const elapsed=Date.now()-stateAi.progressStarted, ideal=Math.round(4+Math.min(1,elapsed/stateAi.progressEstimate)*88);
    stateAi.progressValue=Math.min(stateAi.progressCap,Math.max(stateAi.progressValue,ideal)); renderProgress(stateAi.progressStage==='读取活动资料'?'正在提取可分析内容':'模型响应速度取决于第三方服务');
  }
  function startProgress(){
    if(stateAi.progressTimer)clearInterval(stateAi.progressTimer); stateAi.progressStarted=Date.now(); stateAi.progressEstimate=estimateDuration(); stateAi.progressValue=3; stateAi.progressCap=24; stateAi.progressStage='读取活动资料'; $('event-import-meter').classList.remove('bad'); renderProgress('正在读取网页或文件'); stateAi.progressTimer=setInterval(tickProgress,500);
  }
  function setProgressPhase(value,cap,stage,detail){stateAi.progressValue=Math.max(stateAi.progressValue,value);stateAi.progressCap=cap;stateAi.progressStage=stage;renderProgress(detail);}
  function finishProgress(success,error=''){
    if(stateAi.progressTimer)clearInterval(stateAi.progressTimer);stateAi.progressTimer=null;
    if(success){stateAi.progressValue=100;stateAi.progressStage='解析完成';renderProgress('字段已经提取并完成校验');$('event-import-meter-eta').textContent='已完成';recordDuration();}
    else{$('event-import-meter').classList.add('bad');stateAi.progressStage='解析已停止';renderProgress(error||'请检查资料或配置后重试');$('event-import-meter-eta').textContent='已停止';}
  }
  function resetProgress(){if(stateAi.progressTimer)clearInterval(stateAi.progressTimer);stateAi.progressTimer=null;$('event-import-meter').classList.remove('show','bad');$('event-import-meter-bar').style.width='0%';$('event-import-meter-percent').textContent='0%';}
  function importUrl(){return $('event-import-url').value.trim();}
  function validImportUrl(url=importUrl()){return /^https?:\/\//i.test(url);}
  function parseFeishuUrl(value=importUrl()){
    try{
      const url=new URL(value), host=url.hostname.toLowerCase(), match=url.pathname.match(/\/base\/([A-Za-z0-9_-]+)/);
      if(!/(^|\.)feishu\.cn$/.test(host)||!match)return null;
      const tableId=url.searchParams.get('table')||'', viewId=url.searchParams.get('view')||'';
      return {url:url.href,host,appToken:match[1],tableId,viewId};
    }catch(_e){return null;}
  }
  function feishuEndpoint(){return String(window.MARKET_FEISHU_CONFIG?.endpoint||window.FEISHU_IMPORT_ENDPOINT||'').trim();}
  function renderFeishuDetection(){
    const info=parseFeishuUrl(), box=$('event-feishu-detect'), button=$('event-import-read-url'), search=$('event-import-search-url');
    if(!box||!button)return null;
    box.classList.toggle('show',!!info); button.textContent=info?'读取飞书表格':'直接读取'; if(search)search.style.display=info?'none':'';
    if(!info)return null;
    $('event-feishu-meta').textContent=`应用 ${info.appToken} · 数据表 ${info.tableId||'未指定'} · 视图 ${info.viewId||'默认视图'}`;
    const state=$('event-feishu-state'), ready=!!feishuEndpoint(); state.textContent=ready?'云端连接已配置':'等待云端授权'; state.className='event-feishu-state'+(ready?' ready':'');
    return info;
  }
  async function readFeishuSource(info=parseFeishuUrl()){
    if(!info)throw new Error('这不是有效的飞书多维表格链接');
    if(!info.tableId)throw new Error('飞书链接缺少数据表参数 table，请复制当前数据表的完整链接');
    const endpoint=feishuEndpoint();
    if(!endpoint)throw new Error('已识别飞书多维表格，但云端读取接口尚未配置。请先配置飞书企业自建应用，并将接口地址写入 MARKET_FEISHU_CONFIG.endpoint');
    const fetcher=typeof window.__EVENT_FEISHU_MOCK_FETCH==='function'?window.__EVENT_FEISHU_MOCK_FETCH:fetch;
    const response=await fetcher(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:info.url,app_token:info.appToken,table_id:info.tableId,view_id:info.viewId})});
    let payload=null;try{payload=await response.json();}catch(_e){}
    if(!response.ok)throw new Error(payload?.message||payload?.error?.message||`飞书接口返回 HTTP ${response.status}`);
    const records=Array.isArray(payload?.records)?payload.records:Array.isArray(payload?.data?.items)?payload.data.items:[];
    const text=String(payload?.text||payload?.content||'').trim()||(records.length?JSON.stringify(records.map(x=>x.fields||x),null,2):'');
    if(text.length<2)throw new Error('飞书表格读取成功，但当前视图没有可导入的记录');
    return {text,label:`飞书多维表格 · ${info.tableId} · ${records.length||payload?.record_count||'已读取'}条记录`,feishu:info};
  }
  function showUrlFallback(reason='浏览器受到跨域、登录验证或动态渲染限制'){
    const box=$('event-url-fallback'); if(!box)return;
    box.classList.add('show'); $('event-url-fallback-reason').textContent=`${reason}。建议先用AI联网检索；登录页、微信文章或扫描资料可改用上传内容或粘贴正文。`;
  }
  function hideUrlFallback(){ $('event-url-fallback')?.classList.remove('show'); }
  function resetImport(){
    if(stateAi.saving){toast('活动数据正在保存，请稍候');return false;}
    resetProgress();
    stateAi.sourceText=''; stateAi.sourceLabel=''; stateAi.sourceImage=''; stateAi.uploadedFile=null; stateAi.tableRows=null; stateAi.batchEvents=null; stateAi.batchStats=null; stateAi.result=null; stateAi.duplicate=null; stateAi.busy=false;stateAi.lastModel='';stateAi.lastModelSwitched=false;stateAi.lastServiceUrl='';
    if($('event-import-file'))$('event-import-file').value=''; renderUploadStatus(); if($('event-import-paste-target'))$('event-import-paste-target').textContent='';
    $('event-import-drop')?.classList.remove('dragging','has-file');
    $('event-import-preview').classList.remove('show'); $('event-batch-preview')?.classList.remove('show'); $('event-import-duplicate').classList.remove('show'); $('event-import-duplicate').innerHTML=''; $('event-import-sources').classList.remove('show'); $('event-import-sources').innerHTML=''; $('event-import-apply').style.display='none'; $('event-import-analyze').style.display='';
    $('event-import-apply').textContent=stateAi.enrichTargetId?'确认补齐当前活动':'带入活动表单';
    hideUrlFallback(); renderFeishuDetection();
    setImportMessage('选择资料来源后开始解析.'); setImportStep(0);return true;
  }
  function updateImportModeUi(){
    const enriching=!!stateAi.enrichTargetId;
    $('event-import-title').textContent=enriching?'AI补齐活动资料':'智能导入活动';
    $('event-import-apply').textContent=enriching?'确认补齐当前活动':'带入活动表单';
  }
  function openImport(){ stateAi.returnToEditor=false; stateAi.returnToDetail=false; stateAi.enrichTargetId=null; resetImport(); updateImportModeUi(); $('event-import-modal').classList.add('show'); }
  function closeImport(){
    if(stateAi.saving){toast('活动数据正在保存，请稍候');return false;}
    const restoreEditor=stateAi.returnToEditor, restoreDetail=stateAi.returnToDetail?stateAi.enrichTargetId:null;
    $('event-import-modal').classList.remove('show');
    stateAi.returnToEditor=false; stateAi.returnToDetail=false; stateAi.enrichTargetId=null; updateImportModeUi();
    if(restoreEditor)$('event-editor-modal').classList.add('show'); else if(restoreDetail)openEventDetail(restoreDetail);
    return true;
  }
  function setImportMessage(message,bad=false){ const el=$('event-import-message'); el.textContent=message; el.className='event-import-message'+(bad?' bad':''); }
  function setImportStep(step){ document.querySelectorAll('[data-import-step]').forEach(el=>{ const n=Number(el.dataset.importStep); el.classList.toggle('done',n<step); el.classList.toggle('active',n===step); }); }
  function switchSource(type){ if(stateAi.saving){toast('活动数据正在保存，请稍候');return;} stateAi.sourceType=type; document.querySelectorAll('[data-event-import-source]').forEach(x=>x.classList.toggle('active',x.dataset.eventImportSource===type)); document.querySelectorAll('[data-event-import-pane]').forEach(x=>x.classList.toggle('active',x.dataset.eventImportPane===type)); resetImport(); stateAi.sourceType=type; }

  function htmlToText(html){
    const doc=new DOMParser().parseFromString(html,'text/html'); doc.querySelectorAll('script,style,noscript,svg,nav,footer').forEach(x=>x.remove());
    return String(doc.body?.innerText||doc.body?.textContent||'').replace(/\n{3,}/g,'\n\n').replace(/[ \t]{2,}/g,' ').trim();
  }
  async function readUrlSource(){
    const url=importUrl(); if(!validImportUrl(url)) throw new Error('请输入以 http:// 或 https:// 开头的活动网址');
    const feishu=parseFeishuUrl(url); if(feishu)return readFeishuSource(feishu);
    const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),15000);
    try{
      const response=await aiFetch(url,{method:'GET',signal:controller.signal,credentials:'omit'}); if(!response.ok) throw new Error(`网页返回 HTTP ${response.status}`);
      const contentType=response.headers?.get?.('content-type')||'';
      if(/application\/pdf/i.test(contentType)){ const blob=await response.blob(); return extractPdf(blob,url); }
      const text=htmlToText(await response.text()); if(text.length<80) throw new Error('网页正文过少，可能需要登录或由JavaScript加载');
      return {text,label:url};
    }catch(error){ if(error.name==='AbortError') throw new Error('网页读取超时，可能需要登录或响应过慢'); throw new Error(`${error.message}；浏览器可能被跨域、登录验证或动态渲染限制`); }
    finally{ clearTimeout(timer); }
  }
  async function extractPdf(file,label=file?.name||'活动PDF'){
    if(!file) throw new Error('请选择PDF文件'); if(file.size>MAX_PDF_BYTES) throw new Error('PDF超过20MB，请压缩后重试');
    if(!window.pdfjsLib?.getDocument||!window.pdfjsWorker)await window.DashboardResources?.loadPdf();
    const pdfjs=window.pdfjsLib; if(!pdfjs?.getDocument||!window.pdfjsWorker) throw new Error('PDF解析组件加载失败');
    const data=new Uint8Array(await file.arrayBuffer()), pdf=await pdfjs.getDocument({data}).promise, pages=[],sparsePages=[];
    for(let i=1;i<=pdf.numPages;i++){ const page=await pdf.getPage(i), content=await page.getTextContent(), text=content.items.map(x=>x.str).join(' ').trim(); if(text) pages.push(`第${i}页\n${text}`);if(text.length<20)sparsePages.push(i); }
    const joined=pages.join('\n\n'); if(joined.length<80) throw new Error('没有提取到足够文字，该PDF可能是扫描版；当前版本暂不支持OCR');
    return {text:joined,label:`${label} · ${pdf.numPages}页`,sparsePages};
  }
  async function readImage(file){
    if(!file) throw new Error('请选择活动图片');
    if(file.size>MAX_IMAGE_BYTES) throw new Error('图片超过10MB，请压缩后重试');
    if(!/^image\/(jpeg|png|webp)$/i.test(file.type)) throw new Error('仅支持JPG、PNG或WebP图片');
    const dataUrl=await new Promise((resolve,reject)=>{ const reader=new FileReader(); reader.onload=()=>resolve(reader.result); reader.onerror=()=>reject(new Error('图片读取失败')); reader.readAsDataURL(file); });
    return {text:'请读取这张活动资料图片中的文字、日程、主办方和规模信息。',label:file.name,imageDataUrl:dataUrl};
  }
  function isActivityTableFile(file){const name=String(file?.name||''),type=String(file?.type||'');return /text\/csv/i.test(type)||/spreadsheetml/i.test(type)||/\.(csv|xlsx)$/i.test(name);}
  function normalizeTableRows(rows){
    return (Array.isArray(rows)?rows:[]).map((cells,index)=>({row:index+1,cells:(Array.isArray(cells)?cells:[cells]).map(x=>String(x??'').trim()).reduce((a,x,i,all)=>{if(x||all.slice(i+1).some(Boolean))a.push(x);return a;},[])})).filter(x=>x.cells.some(Boolean));
  }
  async function readActivityTableFile(file){
    if(!file)throw new Error('请选择Excel或CSV文件');
    if(file.size>15*1024*1024)throw new Error('活动数据表超过15MB，请拆分或压缩后重试');
    const name=String(file.name||''), rows=/\.csv$/i.test(name)||/text\/csv/i.test(file.type||'')?parseCSV(await file.text()):await parseXLSX(await file.arrayBuffer()), normalized=normalizeTableRows(rows);
    if(normalized.length<2)throw new Error('表格中没有足够的活动数据');
    return {text:JSON.stringify(normalized.slice(0,1000)),label:`活动数据表 · ${name} · ${normalized.length}行`,tableRows:normalized,fileName:name};
  }
  async function readUploadedFile(file){
    if(!file) throw new Error('请选择PDF、图片、Excel或CSV文件');
    const name=String(file.name||''), type=String(file.type||'');
    if(isActivityTableFile(file))return readActivityTableFile(file);
    if(/application\/pdf/i.test(type)||/\.pdf$/i.test(name)) return extractPdf(file);
    if(/^image\/(jpeg|png|webp)$/i.test(type)||/\.(jpe?g|png|webp)$/i.test(name)) return readImage(file);
    throw new Error('仅支持PDF、JPG、JPEG、PNG、WebP、Excel或CSV文件');
  }
  function supportedUploadFile(file){
    const type=String(file?.type||''),name=String(file?.name||'');
    return isActivityTableFile(file)||/application\/pdf/i.test(type)||/\.pdf$/i.test(name)||/^image\/(jpeg|png|webp)$/i.test(type)||/\.(jpe?g|png|webp)$/i.test(name);
  }
  function uploadKind(file){return isActivityTableFile(file)?'活动数据表':/application\/pdf/i.test(file?.type||'')||/\.pdf$/i.test(file?.name||'')?'PDF':'图片';}
  function renderUploadStatus(file=stateAi.uploadedFile||$('event-import-file')?.files?.[0]){
    const el=$('event-import-file-status'); if(!el)return;
    el.classList.toggle('ready',!!file); el.textContent=file?`已就绪：${file.name||`粘贴的${uploadKind(file)}`} · ${(file.size/1024/1024).toFixed(file.size>1024*1024?1:2)}MB`:'尚未选择或粘贴文件';
    $('event-import-drop')?.classList.toggle('has-file',!!file);
  }
  function acceptUploadedFile(file,method='选择'){
    if(!file)return false;
    if(!supportedUploadFile(file)){setImportMessage('文件格式不支持，请使用PDF、图片、Excel或CSV。',true);return false;}
    const kind=uploadKind(file),limit=kind==='PDF'?MAX_PDF_BYTES:kind==='活动数据表'?15*1024*1024:MAX_IMAGE_BYTES;
    if(file.size>limit){setImportMessage(`${kind}超过${kind==='PDF'?'20':kind==='活动数据表'?'15':'10'}MB，请压缩或拆分后重试。`,true);return false;}
    stateAi.uploadedFile=file; $('event-import-file').value=''; if($('event-import-paste-target'))$('event-import-paste-target').textContent=''; renderUploadStatus(file);
    setImportMessage(`${method}成功：${file.name||`剪贴板${uploadKind(file)}`}。可以开始AI解析。`); setImportStep(0); return true;
  }
  function clipboardFiles(clipboardData){
    const files=[...(clipboardData?.files||[])];
    for(const item of [...(clipboardData?.items||[])]){if(item.kind==='file'){const file=item.getAsFile?.();if(file&&!files.includes(file))files.push(file);}}
    return files;
  }
  function handleUploadPaste(event){
    const files=clipboardFiles(event.clipboardData),file=files.find(supportedUploadFile);
    if(file){event.preventDefault();acceptUploadedFile(file,'粘贴');return;}
    if(files.length){event.preventDefault();setImportMessage('剪贴板里有文件，但不是支持的PDF、图片、Excel或CSV格式。',true);return;}
    const text=String(event.clipboardData?.getData?.('text/plain')||'').trim();
    if(text){
      event.preventDefault();
      if(/^file:\/\//i.test(text)||/\.(pdf|jpe?g|png|webp)$/i.test(text)){setImportMessage('浏览器只读取到了文件路径，无法访问文件内容；请使用“选择文件”，或重新复制文件本身后粘贴。',true);return;}
      switchSource('text'); $('event-import-text').value=text; setImportMessage('检测到剪贴板文字，已自动放入“粘贴活动介绍”。');
      return;
    }
    event.preventDefault();setImportMessage('浏览器没有提供可读取的剪贴板文件。请将文件直接拖入此处，或点击选择文件。',true);
  }
  function handleUploadDrop(event){
    event.preventDefault(); $('event-import-drop').classList.remove('dragging');
    const files=[...(event.dataTransfer?.files||[])],file=files.find(supportedUploadFile);
    if(file)acceptUploadedFile(file,'拖入'); else setImportMessage('拖入的内容不是支持的PDF、图片、Excel或CSV格式。',true);
  }
  function fileImportActive(){
    return stateAi.sourceType==='file'&&$('event-import-modal')?.classList.contains('show');
  }
  function transferHasFiles(transfer){
    return [...(transfer?.types||[])].includes('Files')||Number(transfer?.files?.length)>0||[...(transfer?.items||[])].some(item=>item.kind==='file');
  }
  function bindUploadSurface(){
    const drop=$('event-import-drop'),input=$('event-import-file'),pasteTarget=$('event-import-paste-target');
    input.addEventListener('change',()=>{const file=input.files?.[0];if(file)acceptUploadedFile(file,'选择');else renderUploadStatus();});
    pasteTarget.addEventListener('paste',handleUploadPaste);
    pasteTarget.addEventListener('input',()=>{pasteTarget.textContent='';});
    drop.addEventListener('click',event=>{if(event.target.closest('button,input,label,[contenteditable="true"]'))return;input.click();});
    drop.addEventListener('keydown',event=>{if(event.target!==drop||!['Enter',' '].includes(event.key))return;event.preventDefault();input.click();});
    drop.addEventListener('dragenter',event=>{if(!transferHasFiles(event.dataTransfer))return;event.preventDefault();drop.classList.add('dragging');});
    drop.addEventListener('dragover',event=>{if(!transferHasFiles(event.dataTransfer))return;event.preventDefault();event.dataTransfer.dropEffect='copy';drop.classList.add('dragging');});
    drop.addEventListener('dragleave',event=>{if(!drop.contains(event.relatedTarget))drop.classList.remove('dragging');});
    drop.addEventListener('drop',handleUploadDrop);
    document.addEventListener('paste',event=>{if(fileImportActive()&&!event.defaultPrevented)handleUploadPaste(event);});
    document.addEventListener('dragover',event=>{if(fileImportActive()&&transferHasFiles(event.dataTransfer)){event.preventDefault();event.dataTransfer.dropEffect='copy';drop.classList.add('dragging');}});
    document.addEventListener('drop',event=>{if(fileImportActive()&&!event.defaultPrevented&&transferHasFiles(event.dataTransfer))handleUploadDrop(event);});
    window.addEventListener('dragend',()=>drop.classList.remove('dragging'));
  }
  async function acquireSource(){
    if(stateAi.sourceType==='url') return readUrlSource();
    if(stateAi.sourceType==='file') return readUploadedFile(stateAi.uploadedFile||$('event-import-file').files?.[0]);
    if(stateAi.sourceType==='search'){ const query=$('event-search-query').value.trim(); if(query.length<2)throw new Error('请输入活动名称或搜索关键词'); return {text:`联网搜索活动：${query}`,label:`AI搜索：${query}`,searchQuery:query}; }
    const text=$('event-import-text').value.trim(); if(text.length<40) throw new Error('请粘贴至少40个字的活动介绍'); return {text,label:'粘贴的活动介绍'};
  }

  const SYSTEM_PROMPT=`你是市场活动资料整理助手。只从用户提供的资料中提取明确出现的客观信息，不补写、不推测，不决定是否参加，不填写预算、负责人、内部评分或推荐等级。严格输出JSON，不要Markdown。日期使用YYYY-MM-DD。结构：{"event":{"name":"","brand":"","start_date":"","end_date":"","registration_deadline":"","type":"","format":"","edition":"","cycle":"","organizer":"","coorganizer":"","country":"","province":"","city":"","district":"","venue":"","website":"","register_url":"","industries":"","audience":"","description":"","source":""},"scale":{"area":null,"exhibitors":null,"visitors":null,"professional_pct":null,"countries":null,"source":""},"schedule":[{"date":"","time":"","stage":"","topic":"","speaker":"","location":"","relevance":"中"}],"history":[{"edition":"","area":null,"exhibitors":null,"visitors":null,"source":""}],"confidence":{},"warnings":[]}. 没有依据的字段用空字符串或null。`;
  function parseJsonContent(content){
    if(Array.isArray(content)) content=content.map(x=>x?.text||'').join('');
    const text=String(content||'').trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
    try{return JSON.parse(text);}catch(_e){ const a=text.indexOf('{'),b=text.lastIndexOf('}'); if(a>=0&&b>a)return JSON.parse(text.slice(a,b+1)); throw new Error('模型没有返回有效JSON'); }
  }
  async function normalizeGeoAddress(address){
    const config=readConfig('workbench');
    if(!aiConfigReady(config))return{queries:[],warning:'AI控制台尚未配置'};
    const system='你是中文地址标准化助手。只整理用户给出的地址，不生成、不猜测经纬度，不编造缺失的门牌或建筑。输出严格JSON：{"normalizedAddress":"","queries":[""],"warning":""}。queries按“大厦/园区优先、完整道路门牌其次”给出最多3个适合地理编码检索的地址，并保留国家、省、市、区上下文。';
    const result=await requestModelJson(config,'/chat/completions',model=>({method:'POST',body:JSON.stringify({model,temperature:0,messages:[{role:'system',content:system},{role:'user',content:`请整理这个地址：${String(address||'').slice(0,800)}`}],response_format:{type:'json_object'}})}),payload=>parseJsonContent(payload?.choices?.[0]?.message?.content));
    const queries=[...new Set([result?.normalizedAddress,...(Array.isArray(result?.queries)?result.queries:[])].map(value=>String(value||'').trim()).filter(value=>value.length>=4&&value.length<=500))].slice(0,3);
    return{normalizedAddress:String(result?.normalizedAddress||'').trim(),queries,warning:String(result?.warning||'').trim()};
  }
  async function callAnalyzer(source,imageDataUrl=''){
    const config=readConfig(); if(!aiConfigReady(config)) throw new Error('请先在AI配置中填写接口、API Key并选择文字模型');
    const userContent=imageDataUrl?[{type:'text',text:`资料来源：${stateAi.sourceLabel}\n\n${source.slice(0,MAX_SOURCE_CHARS)}`},{type:'image_url',image_url:{url:imageDataUrl}}]:`资料来源：${stateAi.sourceLabel}\n\n${source.slice(0,MAX_SOURCE_CHARS)}`;
    return requestModelJson(config,'/chat/completions',model=>({method:'POST',body:JSON.stringify({model,temperature:0,messages:[{role:'system',content:SYSTEM_PROMPT},{role:'user',content:userContent}],response_format:{type:'json_object'}})}),payload=>parseJsonContent(payload?.choices?.[0]?.message?.content));
  }
  const BATCH_PROMPT=`你是活动数据表清洗助手。输入是带原始行号的二维表格，可能包含标题、说明、空行、多行表头、合并单元格残留和无关内容。请识别每一条真实市场活动，不得把说明文字当活动，不得编造缺失事实。日期统一为YYYY-MM-DD；无法确认的日期留空。严格输出JSON，不要Markdown。结构：{"events":[{"source_row":1,"event":{"name":"","brand":"","start_date":"","end_date":"","registration_deadline":"","type":"","format":"","edition":"","cycle":"","organizer":"","coorganizer":"","country":"","province":"","city":"","district":"","venue":"","website":"","register_url":"","industries":"","audience":"","description":"","source":""},"scale":{"area":null,"exhibitors":null,"visitors":null,"professional_pct":null,"countries":null,"source":""},"schedule":[],"history":[],"warnings":[]}],"ignored_rows":[{"row":1,"reason":"说明行"}]}. 活动名称或开始日期缺失时仍可输出，但必须在warnings中说明。`;
  async function callBatchAnalyzer(rows){
    const config=readConfig(); if(!aiConfigReady(config))throw new Error('请先完成AI配置，或取消“使用AI智能整理表格”后按标准表头导入');
    return requestModelJson(config,'/chat/completions',model=>({method:'POST',body:JSON.stringify({model,temperature:0,messages:[{role:'system',content:BATCH_PROMPT},{role:'user',content:`文件：${stateAi.sourceLabel}\n\n表格行：\n${JSON.stringify(rows).slice(0,MAX_SOURCE_CHARS)}`}],response_format:{type:'json_object'}})}),payload=>parseJsonContent(payload?.choices?.[0]?.message?.content));
  }
  const SEARCH_PROMPT=`${SYSTEM_PROMPT}\n你必须使用联网搜索，只提取当前可验证的公开活动信息。优先活动官网、主办方、政府/协会和权威媒体。JSON根节点必须额外包含sources数组，每项为{"title":"来源标题","url":"https://..."}。没有来源链接时不要输出活动字段。`;
  function normalizeSources(list){ const seen=new Set(); return (Array.isArray(list)?list:[]).map(x=>typeof x==='string'?{title:x,url:x}:x).filter(x=>/^https?:\/\//i.test(x?.url||'')).filter(x=>{if(seen.has(x.url))return false;seen.add(x.url);return true;}).slice(0,12); }
  function responseTextAndSources(payload){
    const texts=[],sources=[];
    if(typeof payload?.output_text==='string')texts.push(payload.output_text);
    for(const item of payload?.output||[]){ for(const content of item?.content||[]){ if(typeof content?.text==='string')texts.push(content.text); for(const a of content?.annotations||[]){ const c=a?.url_citation||a; if(c?.url)sources.push({title:c.title||c.url,url:c.url}); } } }
    return {text:texts.join('\n').trim(),sources:normalizeSources(sources)};
  }
  async function callResponsesSearch(config,query){
    let lastError;
    for(const route of modelRoutes(config))for(const toolType of ['web_search','web_search_preview']){
      try{
        const body={model:route.model,tools:[{type:toolType}],input:`${SEARCH_PROMPT}\n\n搜索关键词：${query}`};
        const payload=await requestJson(route.baseUrl,'/responses',{...config,model:route.model,routeApiKey:route.apiKey},{method:'POST',body:JSON.stringify(body)}), extracted=responseTextAndSources(payload), parsed=parseJsonContent(extracted.text);
        parsed.sources=normalizeSources([...(parsed.sources||[]),...extracted.sources]); if(!parsed.sources.length)throw new Error('搜索结果没有返回可验证的来源链接'); stateAi.lastModel=route.model;stateAi.lastModelSwitched=route.switched;stateAi.lastServiceUrl=route.baseUrl;return parsed;
      }catch(error){lastError=error;}
    }
    throw new Error(`当前接口或模型不支持Responses Web Search：${lastError?.message||'请求失败'}`);
  }
  async function callChatSearch(config,query){
    return requestModelJson(config,'/chat/completions',model=>({method:'POST',body:JSON.stringify({model,temperature:0,messages:[{role:'system',content:SEARCH_PROMPT},{role:'user',content:`请联网搜索并整理活动：${query}`}],response_format:{type:'json_object'}})}),payload=>{const parsed=parseJsonContent(payload?.choices?.[0]?.message?.content);parsed.sources=normalizeSources(parsed.sources);if(!parsed.sources.length)throw new Error('模型没有返回来源链接；请确认所选模型支持内置联网搜索');return parsed;});
  }
  async function callWebSearch(query){ const config=readConfig(); if(!config.baseUrl||!config.apiKey||!config.model)throw new Error('请先完成AI配置'); return config.searchMode==='chat'?callChatSearch(config,query):callResponsesSearch(config,query); }
  function normalizeResult(raw){
    const event=raw?.event||{}, scale=raw?.scale||{};
    return {event:{...event},scale:{...scale},schedule:Array.isArray(raw?.schedule)?raw.schedule:[],history:Array.isArray(raw?.history)?raw.history:[],confidence:raw?.confidence||{},warnings:Array.isArray(raw?.warnings)?raw.warnings:[],sources:normalizeSources(raw?.sources)};
  }
  const TABLE_ALIASES={name:['活动名称','展会名称','会议名称','event','name'],brand:['活动品牌','活动系列','系列'],start_date:['开始日期','活动日期','开展日期','开始时间','日期'],end_date:['结束日期','闭展日期','结束时间'],registration_deadline:['报名截止','报名截止日期'],type:['活动类型','类型'],format:['活动形式','形式','线上线下'],edition:['届数','届次'],cycle:['举办周期','周期'],organizer:['主办方','主办单位','组织单位'],coorganizer:['承办方','协办方','承办/协办单位'],country:['举办国家','国家','国家/地区'],province:['举办省份','省份','州'],city:['城市','举办城市','平台'],district:['举办区县','区县','地区'],venue:['场馆','地址','举办地点','活动地点'],website:['官网','官方网站','活动链接','网址'],register_url:['报名链接','注册链接'],industries:['目标行业','行业'],audience:['目标观众','目标客户','受众'],description:['活动简介','活动介绍','备注'],scale_exhibitors:['展商数','参展商数'],scale_visitors:['观众数','参会人数','活动规模'],scale_area:['展览面积','面积'],scale_professional_pct:['专业观众占比','专业观众比例'],scale_countries:['覆盖国家','覆盖国家/地区'],scale_source:['规模数据来源','数据来源'],schedule:['活动日程','会议日程','议程'],history:['历届公开数据','历届数据','历史数据'],source:['信息来源','资料来源']};
  function headerKey(value){return String(value||'').toLowerCase().replace(/[\s·•_（）()\-\/]/g,'');}
  function localTableExtract(rows){
    const aliasMap=new Map();Object.entries(TABLE_ALIASES).forEach(([key,list])=>list.forEach(x=>aliasMap.set(headerKey(x),key)));
    let best={score:0,index:-1,map:{}};
    rows.slice(0,30).forEach((row,index)=>{const map={};row.cells.forEach((cell,col)=>{const key=aliasMap.get(headerKey(cell));if(key&&!Object.values(map).includes(key))map[col]=key;});const score=Object.keys(map).length+(Object.values(map).includes('name')?3:0)+(Object.values(map).includes('start_date')?3:0);if(score>best.score)best={score,index,map};});
    if(best.score<6||!Object.values(best.map).includes('name'))throw new Error('没有识别到可靠表头，请勾选“使用AI智能整理表格”后重试');
    const events=[];rows.slice(best.index+1).forEach(row=>{const flat={};Object.entries(best.map).forEach(([col,key])=>flat[key]=row.cells[Number(col)]||'');if(!Object.values(flat).some(Boolean))return;const scale={area:flat.scale_area?cellNumber(flat.scale_area):null,exhibitors:flat.scale_exhibitors?cellNumber(flat.scale_exhibitors):null,visitors:flat.scale_visitors?cellNumber(flat.scale_visitors):null,professional_pct:flat.scale_professional_pct?cellNumber(flat.scale_professional_pct):null,countries:flat.scale_countries?cellNumber(flat.scale_countries):null,source:flat.scale_source||''};['scale_area','scale_exhibitors','scale_visitors','scale_professional_pct','scale_countries','scale_source'].forEach(key=>delete flat[key]);flat.start_date=cellDate(flat.start_date)||'';flat.end_date=cellDate(flat.end_date)||flat.start_date;flat.registration_deadline=cellDate(flat.registration_deadline)||'';events.push({source_row:row.row,event:flat,scale,schedule:[],history:[],warnings:[]});});
    return {events,ignored_rows:rows.slice(0,best.index+1).map(x=>({row:x.row,reason:'标题或表头'}))};
  }
  function normalizeBatch(raw,fileName=''){
    const input=Array.isArray(raw?.events)?raw.events:[], now=new Date().toISOString();
    return input.map((item,index)=>{const normalized=normalizeResult(item),event=normalized.event||{},row=Number(item?.source_row)||index+1;event.start_date=cellDate(event.start_date)||'';event.end_date=cellDate(event.end_date)||event.start_date;event.registration_deadline=cellDate(event.registration_deadline)||'';return {...event,id:safeId('EVT'),status:event.status||'已收集',scale:normalized.scale,schedule:normalized.schedule,history:normalized.history,tasks:[],channel_codes:[],source:event.source||fileName,source_system:'file',source_record_id:`${fileName}#${row}`,source_updated_at:now,updated_at:now,_source_row:row,_warnings:[...(item?.warnings||[]),...(normalized.warnings||[])]};});
  }
  function modelUsageLabel(){return stateAi.lastModel?` · 使用模型 ${stateAi.lastModel}${stateAi.lastModelSwitched?'（已自动切换）':''}`:'';}
  function batchExisting(event){const norm=x=>String(x||'').toLowerCase().replace(/[\s·•\-_（）()]/g,'');return (state.data.event_library||[]).find(x=>(event.source_record_id&&x.source_record_id===event.source_record_id)||(norm(x.name)===norm(event.name)&&event.start_date&&x.start_date===event.start_date));}
  function batchAction(event){
    if(!String(event.name||'').trim()||!event.start_date)return {kind:'bad',label:'需修正',note:[!event.name?'缺少活动名称':'',!event.start_date?'缺少开始日期':''].filter(Boolean).join('、')};
    const existing=batchExisting(event);if(!existing)return {kind:'add',label:'新增',note:''};
    const empty=v=>v==null||v===''||(Array.isArray(v)&&!v.length),fillable=Object.entries(event).some(([key,value])=>!key.startsWith('_')&&!['id','updated_at','source_record_id','source_system','source_updated_at'].includes(key)&&!empty(value)&&empty(existing[key]));
    return fillable?{kind:'update',label:'补充',note:'只补充现有空字段'}:{kind:'skip',label:'跳过',note:'活动已存在且没有新增字段'};
  }
  function renderBatchPreview(events,fileName){
    const rows=events.map(event=>({event,action:batchAction(event)})),stats={total:rows.length,add:0,update:0,skip:0,bad:0};rows.forEach(x=>stats[x.action.kind]++);stateAi.batchEvents=events;stateAi.batchStats=stats;
    $('event-import-preview').classList.remove('show');$('event-batch-preview').classList.add('show');$('event-batch-file').textContent=fileName;
    $('event-batch-summary').innerHTML=`<div class="event-batch-stat"><span>识别活动</span><b>${stats.total}</b></div><div class="event-batch-stat add"><span>新增</span><b>${stats.add}</b></div><div class="event-batch-stat update"><span>补充</span><b>${stats.update}</b></div><div class="event-batch-stat skip"><span>跳过 / 需修正</span><b>${stats.skip+stats.bad}</b></div>`;
    $('event-batch-rows').innerHTML=rows.map(({event,action})=>`<tr class="${action.kind==='bad'?'bad':''}"><td><span class="event-batch-action ${action.kind}">${action.label}</span></td><td><b>${esc(event.name||'-')}</b></td><td>${esc(event.start_date||'-')}${event.end_date&&event.end_date!==event.start_date?` 至 ${esc(event.end_date)}`:''}</td><td>${esc(event.city||'-')}</td><td>${esc(event.organizer||'-')}</td><td>第${event._source_row}行</td><td>${esc([action.note,...(event._warnings||[])].filter(Boolean).join('；')||'-')}</td></tr>`).join('');
    $('event-import-apply').textContent='确认批量导入';$('event-import-apply').style.display=stats.add+stats.update?'':'none';$('event-import-analyze').style.display='none';setImportStep(3);setImportMessage(`表格整理完成：新增 ${stats.add}，补充 ${stats.update}，跳过 ${stats.skip}，需修正 ${stats.bad}。${modelUsageLabel()}`);
  }
  function previewValue(v){ if(Array.isArray(v)) return v.length?`${v.length}条`:'-'; if(v==null||v==='') return '-'; return String(v); }
  function confidenceFor(key){ const c=Number(stateAi.result?.confidence?.[key]); if(Number.isFinite(c)) return c; return .8; }
  function confidenceLabel(c){ return c>=.85?['高','high']:c>=.6?['待确认','medium']:['低','']; }
  function flatFields(result){
    const e=result.event||{},s=result.scale||{};
    return {...e,scale_area:s.area,scale_exhibitors:s.exhibitors,scale_visitors:s.visitors,scale_professional_pct:s.professional_pct,scale_countries:s.countries,scale_source:s.source,schedule:result.schedule,history:result.history};
  }
  function importBlank(value){ return value==null||value===''||(Array.isArray(value)&&value.length===0); }
  function currentImportValue(event,key){
    if(!event)return null;
    if(key.startsWith('scale_')) return (event.scale||{})[key.slice(6)];
    if(key==='schedule'||key==='history') return event[key]||[];
    return event[key];
  }
  function enrichmentMissingCount(event){
    const keys=['brand','registration_deadline','type','format','edition','cycle','organizer','coorganizer','city','venue','website','register_url','industries','audience','description','scale_area','scale_exhibitors','scale_visitors','scale_professional_pct','scale_countries','scale_source','schedule','history'];
    return keys.filter(key=>importBlank(currentImportValue(event,key))).length;
  }
  function findDuplicate(event){
    const norm=x=>String(x||'').toLowerCase().replace(/[\s·•\-_（）()]/g,'');
    return (state.data.event_library||[]).find(x=>(norm(x.name)===norm(event.name)&&norm(event.name))||(x.start_date===event.start_date&&norm(x.brand)===norm(event.brand)&&norm(event.brand)));
  }
  function renderImportPreview(){
    const fields=flatFields(stateAi.result), entries=Object.entries(fields).filter(([k,v])=>FIELD_LABELS[k]&&((Array.isArray(v)&&v.length)||(!Array.isArray(v)&&v!==''&&v!=null)));
    const enrichEvent=stateAi.enrichTargetId?(state.data.event_library||[]).find(x=>x.id===stateAi.enrichTargetId):null;
    $('event-import-original').textContent=stateAi.sourceImage?'图片由所选视觉模型直接识别。':stateAi.sourceText.slice(0,MAX_SOURCE_CHARS); $('event-import-source-label').textContent=stateAi.sourceLabel; $('event-import-field-count').textContent=`${entries.length}个字段`;
    const image=$('event-import-image-preview'); image.classList.toggle('show',!!stateAi.sourceImage); if(stateAi.sourceImage)image.src=stateAi.sourceImage;else image.removeAttribute('src');
    let fillable=0, kept=0;
    $('event-import-fields').innerHTML=entries.map(([key,value])=>{
      const c=confidenceFor(key),[label,cls]=confidenceLabel(c), current=currentImportValue(enrichEvent,key), existing=!!enrichEvent&&!importBlank(current);
      if(enrichEvent){ if(existing)kept++; else fillable++; }
      const currentNote=existing?`<small>当前：${esc(previewValue(current))} · 保留原值</small>`:'';
      return `<label class="event-import-field${existing?' existing':''}"><input type="checkbox" data-event-import-field="${esc(key)}" ${existing?'disabled':'checked'}><span class="label">${esc(FIELD_LABELS[key])}</span><span class="value">${esc(previewValue(value))}${currentNote}</span>${enrichEvent?`<span class="event-fill-state${existing?' keep':''}">${existing?'不覆盖':'可补齐'}</span>`:`<span class="event-confidence ${cls}">${label}</span>`}</label>`;
    }).join('')||'<div class="eventlib-empty"><b>没有提取到可用字段</b>请检查原始资料或更换模型。</div>';
    if(enrichEvent)$('event-import-field-count').textContent=`可补齐 ${fillable} · 保留 ${kept}`;
    stateAi.duplicate=enrichEvent?null:findDuplicate(stateAi.result.event); const dup=$('event-import-duplicate');
    if(stateAi.duplicate){ dup.classList.add('show'); dup.innerHTML=`检测到可能重复的活动「${esc(stateAi.duplicate.name)}」。<label style="margin-left:8px"><select id="event-import-duplicate-action"><option value="merge">补充现有活动</option><option value="new">仍然新建</option></select></label>`; } else {dup.classList.remove('show');dup.innerHTML='';}
    const sourceBox=$('event-import-sources'), sources=stateAi.result.sources||[]; sourceBox.classList.toggle('show',sources.length>0); sourceBox.innerHTML=sources.length?`<b>联网搜索来源（${sources.length}）</b>${sources.map(x=>`<a class="event-import-source-link" href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title||x.url)} · ${esc(x.url)}</a>`).join('')}`:'';
    $('event-import-preview').classList.add('show'); $('event-import-apply').style.display=enrichEvent&&!fillable?'none':''; $('event-import-analyze').style.display='none'; setImportStep(3);
    const warning=stateAi.result.warnings?.filter(Boolean).join('；');
    setImportMessage(warning?`解析完成，需要注意：${warning}${modelUsageLabel()}`:enrichEvent?(fillable?`找到 ${fillable} 项可补内容。已有字段已锁定，不会覆盖；请勾选后确认补齐。${modelUsageLabel()}`:'本次搜索没有找到可补齐的新字段，当前已有信息不会被改动。'+modelUsageLabel()):`解析完成。请核对字段后带入活动表单。${modelUsageLabel()}`);
  }
  async function analyzeImport(){
    if(stateAi.busy)return; stateAi.busy=true;stateAi.lastModel='';stateAi.lastModelSwitched=false;stateAi.lastServiceUrl=''; $('event-import-analyze').disabled=true; $('event-import-apply').style.display='none'; $('event-import-preview').classList.remove('show');
    startProgress();
    try{
      setImportStep(1); setImportMessage('正在读取资料…');
      let source;
      try{ source=await acquireSource(); }
      catch(readError){
        const url=importUrl(), config=readConfig();
        if(stateAi.sourceType!=='url'||!validImportUrl(url)) throw readError;
        if(parseFeishuUrl(url)) throw readError;
        showUrlFallback(readError.message);
        if(!config.baseUrl||!config.apiKey||!config.model) throw new Error(`${readError.message}。AI配置尚未完成，请配置后点击“AI搜索网址”，或改用上传内容、粘贴正文。`);
        source={text:`浏览器未能直接读取网页，已改用AI联网检索：${url}`,label:`AI搜索兜底：${url}`,searchQuery:url,fallbackUrl:url};
        setImportMessage('网页直读受限，已自动切换AI联网检索并核对公开来源…');
      }
      stateAi.sourceText=source.text; stateAi.sourceLabel=source.label; stateAi.sourceImage=source.imageDataUrl||'';
      if(source.tableRows){
        stateAi.tableRows=source.tableRows;setProgressPhase(25,92,'AI清洗活动表格','正在识别表头、筛除说明行并整理活动');setImportStep(2);setImportMessage('正在清洗表格并匹配活动字段…');
        const useAi=$('event-import-table-ai')?.checked!==false, raw=useAi?await callBatchAnalyzer(source.tableRows):localTableExtract(source.tableRows), events=normalizeBatch(raw,source.fileName||source.label);
        if(!events.length)throw new Error('没有从表格中识别出可导入的活动');
        finishProgress(true);renderBatchPreview(events,source.fileName||source.label);return;
      }
      const isSearch=!!source.searchQuery;
      setProgressPhase(25,92,isSearch?'AI联网搜索':'AI结构化分析',isSearch?'正在检索官网、主办方和公开资料':stateAi.sourceImage?'正在识别图片内容':'正在提取活动字段'); setImportStep(2); setImportMessage(isSearch?'正在联网搜索活动并核对来源…':stateAi.sourceImage?'正在调用视觉模型识别图片并提取活动字段…':'正在调用文字模型提取活动字段…');
      stateAi.result=normalizeResult(isSearch?await callWebSearch(source.searchQuery):await callAnalyzer(source.text,source.imageDataUrl));
      if(source.fallbackUrl&&!stateAi.result.event.website) stateAi.result.event.website=source.fallbackUrl;
      else if(isSearch&&!stateAi.result.event.website&&stateAi.result.sources[0]?.url) stateAi.result.event.website=stateAi.result.sources[0].url;
      finishProgress(true); renderImportPreview();
    }
    catch(error){ const feishu=stateAi.sourceType==='url'&&parseFeishuUrl(); if(stateAi.sourceType==='url'&&validImportUrl()&&!feishu)showUrlFallback(error.message); if(feishu){const status=$('event-feishu-state');status.textContent='需要完成授权';status.className='event-feishu-state bad';} finishProgress(false,error.message);setImportStep(0);setImportMessage(feishu?error.message:`${error.message}。可使用下方替代方案继续，不需要重新填写网址。`,true); }
    finally{ stateAi.busy=false; $('event-import-analyze').disabled=false; }
  }
  async function readUrlOnly(){
    hideUrlFallback();
    const isFeishu=!!parseFeishuUrl();
    try{ setImportStep(1); setImportMessage(isFeishu?'正在通过云端接口读取飞书多维表格…':'正在读取网页…'); const source=await readUrlSource(); stateAi.sourceText=source.text;stateAi.sourceLabel=source.label;setImportMessage(`${isFeishu?'飞书表格':'网页'}读取成功，共 ${source.text.length} 个字符。可以开始AI解析。`); }
    catch(error){setImportStep(0);setImportMessage(`${error.message}${isFeishu?'':'。请选择下方替代方案继续。'}`,true);if(validImportUrl()&&!isFeishu)showUrlFallback(error.message);if(isFeishu){const state=$('event-feishu-state');state.textContent='需要完成授权';state.className='event-feishu-state bad';}}
  }
  function searchFromUrl(){
    const url=importUrl(); if(!validImportUrl(url)){setImportMessage('请输入以 http:// 或 https:// 开头的活动网址',true);return;}
    const config=readConfig(); if(!config.baseUrl||!config.apiKey||!config.model){showUrlFallback('AI配置尚未完成');setImportMessage('请先完成AI配置，再使用AI搜索网址；当前网址会保留。',true);openConfig();return;}
    switchSource('search'); $('event-search-query').value=url; analyzeImport();
  }
  function useUrlFallback(type){
    if(type==='search'){searchFromUrl();return;}
    const url=importUrl(); switchSource(type);
    if(type==='text'){const input=$('event-import-text');if(!input.value)input.value=`资料来源：${url}\n\n`;input.focus();}
    else if(type==='file')$('event-import-file').focus();
  }
  function searchFromEventName(){
    const name=$('ev-name').value.trim(); if(name.length<2){toast('请先填写活动名称');return;}
    const config=readConfig(); if(!config.baseUrl||!config.apiKey||!config.model){toast('请先完成AI配置');openConfig();return;}
    const city=$('ev-city').value.trim(), year=($('ev-start').value||'').slice(0,4), query=[name,city,year].filter(Boolean).join(' ');
    openImport(); stateAi.returnToEditor=true; $('event-editor-modal').classList.remove('show'); switchSource('search'); stateAi.returnToEditor=true; $('event-search-query').value=query; analyzeImport();
  }
  function searchToEnrichEvent(){
    const target=(state.data.event_library||[]).find(x=>x.id===state.eventUi.openId); if(!target)return;
    const config=readConfig(); if(!config.baseUrl||!config.apiKey||!config.model){toast('请先完成AI配置');openConfig();return;}
    const year=(target.start_date||'').slice(0,4), query=[target.name,target.city,year,'主办方 官网 日程 规模'].filter(Boolean).join(' ');
    resetImport(); stateAi.enrichTargetId=target.id; stateAi.returnToDetail=true; stateAi.sourceType='search'; updateImportModeUi();
    $('event-detail-modal').classList.remove('show'); $('event-import-modal').classList.add('show');
    document.querySelectorAll('[data-event-import-source]').forEach(x=>x.classList.toggle('active',x.dataset.eventImportSource==='search'));
    document.querySelectorAll('[data-event-import-pane]').forEach(x=>x.classList.toggle('active',x.dataset.eventImportPane==='search'));
    $('event-search-query').value=query; analyzeImport();
  }
  function selected(key){ return !!document.querySelector(`[data-event-import-field="${key}"]:checked`); }
  function setEditorField(key,value){ const id=EDITOR_FIELDS[key]; if(id&&selected(key)&&value!=null&&value!=='') eventEditorValue(id,value); }
  async function persistImportChange(before,label,{busyText='正在保存…',failurePrefix='导入保存失败'}={}){
    const button=$('event-import-apply'),idleText=button.textContent,locked=['event-import-close','event-import-reset','event-import-config'].map(id=>$(id)).filter(Boolean);
    stateAi.saving=true;button.disabled=true;button.setAttribute('aria-busy','true');button.textContent=busyText;locked.forEach(control=>control.disabled=true);
    try{
      await Promise.resolve(typeof persist==='function'?persist(label):null);
      return true;
    }catch(error){
      const reason=error?.message||String(error||'未知错误');
      state.data=before;
      try{normalizeData();renderAll();}catch(renderError){console.error('活动导入回滚后刷新失败',renderError);}
      setImportStep(3);setImportMessage(`${failurePrefix}：${reason}。已撤销本次更改，请核对后重试。`,true);
      toast(`${failurePrefix}：${reason}，已撤销本次更改`);
      return false;
    }finally{
      stateAi.saving=false;button.disabled=false;button.removeAttribute('aria-busy');button.textContent=idleText;locked.forEach(control=>control.disabled=false);
    }
  }
  async function applyImport(){
    if(stateAi.busy)return;
    if(stateAi.batchEvents){
      const valid=stateAi.batchEvents.filter(event=>{const kind=batchAction(event).kind;return kind==='add'||kind==='update';}).map(event=>{const clean=clone(event);delete clean._source_row;delete clean._warnings;return clean;});
      if(!valid.length){toast('没有可写入的活动');return;}
      const before=clone(state.data),merged=mergeEventLibrary(state.data.event_library||[],valid);state.data.event_library=merged.events;
      stateAi.busy=true;
      try{
        if(!await persistImportChange(before,'批量导入活动数据表',{busyText:'正在写入…',failurePrefix:'活动批量导入失败'}))return;
        $('event-import-modal').classList.remove('show');stateAi.batchEvents=null;renderAll();toast(`活动批量导入完成：新增 ${merged.stats.added}，补充 ${merged.stats.updated}，跳过 ${merged.stats.unchanged}`);
      }finally{stateAi.busy=false;}
      return;
    }
    if(!stateAi.result)return;
    if(stateAi.enrichTargetId){
      const targetId=stateAi.enrichTargetId, target=(state.data.event_library||[]).find(x=>x.id===targetId); if(!target)return;
      const before=clone(state.data);
      const e=stateAi.result.event||{},s=stateAi.result.scale||{}, changed=[];
      Object.entries(e).forEach(([key,value])=>{if(selected(key)&&importBlank(target[key])&&!importBlank(value)){target[key]=value;changed.push(key);}});
      target.scale=target.scale||{};
      [['scale_area','area'],['scale_exhibitors','exhibitors'],['scale_visitors','visitors'],['scale_professional_pct','professional_pct'],['scale_countries','countries'],['scale_source','source']].forEach(([field,key])=>{if(selected(field)&&importBlank(target.scale[key])&&!importBlank(s[key])){target.scale[key]=s[key];changed.push(field);}});
      if(selected('schedule')&&importBlank(target.schedule)&&stateAi.result.schedule?.length){target.schedule=clone(stateAi.result.schedule);changed.push('schedule');}
      if(selected('history')&&importBlank(target.history)&&stateAi.result.history?.length){target.history=clone(stateAi.result.history);changed.push('history');}
      const sources=stateAi.result.sources||[];
      if(sources.length&&changed.length){
        const old=String(target.attachments||'').split(/\n+/).filter(Boolean), links=sources.map(x=>`${x.title||'AI搜索来源'}：${x.url}`);
        target.attachments=[...new Set([...old,...links])].join('\n');
      }
      target.ai_enriched_at=new Date().toISOString(); target.ai_enriched_fields=[...new Set([...(target.ai_enriched_fields||[]),...changed])]; target.updated_at=target.ai_enriched_at;
      if(!changed.length){state.data=before;normalizeData();closeImport();toast('没有选择可补齐字段，活动未修改');return;}
      stateAi.busy=true;
      try{
        if(!await persistImportChange(before,'AI补齐活动资料',{busyText:'正在保存…',failurePrefix:'AI补齐保存失败'}))return;
        stateAi.returnToDetail=false;stateAi.enrichTargetId=null;$('event-import-modal').classList.remove('show');updateImportModeUi();renderAll();openEventDetail(targetId);toast(`AI已补齐 ${changed.length} 项资料，原有内容未覆盖`);
      }finally{stateAi.busy=false;}
      return;
    }
    const action=$('event-import-duplicate-action')?.value||'new', target=stateAi.duplicate&&action==='merge'?stateAi.duplicate.id:null;
    const returnToEditor=stateAi.returnToEditor; closeImport(); if(!returnToEditor)openEventEditor(target); const e=stateAi.result.event||{},s=stateAi.result.scale||{};
    Object.entries(e).forEach(([k,v])=>setEditorField(k,v));
    if(selected('scale_area'))eventEditorValue('ev-area',s.area??''); if(selected('scale_exhibitors'))eventEditorValue('ev-exhibitors',s.exhibitors??''); if(selected('scale_visitors'))eventEditorValue('ev-visitors',s.visitors??''); if(selected('scale_professional_pct'))eventEditorValue('ev-professional',s.professional_pct??''); if(selected('scale_countries'))eventEditorValue('ev-countries',s.countries??''); if(selected('scale_source'))eventEditorValue('ev-scale-source',s.source||stateAi.sourceLabel);
    if(selected('schedule'))state.eventScheduleDraft=clone(stateAi.result.schedule||[]); if(selected('history'))state.eventHistoryDraft=clone(stateAi.result.history||[]); renderEventDraftTables();
    if(!eventEditorValue) return; const sources=stateAi.result.sources||[]; if(!$('ev-source').value)eventEditorValue('ev-source',sources[0]?.url||stateAi.sourceLabel); if(sources.length){const old=$('ev-attachments').value.trim(),links=sources.map(x=>`${x.title||'搜索来源'}：${x.url}`).join('\n');eventEditorValue('ev-attachments',[old,links].filter(Boolean).join('\n'));} stateAi.returnToEditor=false; toast('AI提取结果已带入，请核对后保存活动');
  }

  function bind(){
    const nameInput=$('ev-name'); if(nameInput&&!$('ev-ai-search')){const row=document.createElement('div');row.className='event-name-ai-row';nameInput.parentNode.insertBefore(row,nameInput);row.appendChild(nameInput);const button=document.createElement('button');button.className='toolbtn';button.type='button';button.id='ev-ai-search';button.textContent='AI搜索';row.appendChild(button);}
    $('event-import-config').onclick=()=>{if(closeImport())openConfig('event');}; $('apple-ai-config').onclick=()=>openConfig('dashboard'); $('event-ai-config-close').onclick=closeConfig; $('event-ai-done').onclick=()=>window.DASHBOARD_CLOUD?saveConfigFromForm({closeAfter:true}):closeConfig(); $('event-ai-backdrop').onclick=closeConfig;
    $('event-ai-scope-tabs').onclick=e=>{const button=e.target.closest('[data-ai-config-scope]');if(button)setConfigScope(button.dataset.aiConfigScope);};
    document.querySelectorAll('[data-ai-config-jump]').forEach(button=>button.addEventListener('click',()=>setConfigScope(button.dataset.aiConfigJump)));
    $('event-ai-key-toggle').onclick=()=>{ const input=$('event-ai-key'),show=input.type==='password'; input.type=show?'text':'password'; $('event-ai-key-toggle').textContent=show?'隐藏':'显示'; };
    $('event-ai-base-url').addEventListener('input',()=>updatePrimaryUrlUi({changed:true}));
    for(const [id,kind] of [['event-ai-key','primary'],['event-ai-fallback-url','fallback'],['event-ai-fallback-key','fallback']])$(id).addEventListener('input',()=>{setConnectionState(kind,'待验证');setAiStatus('连接配置已更改，请重新验证。');});
    $('event-ai-protocol').addEventListener('change',()=>{setConnectionState('primary','待验证');setConnectionState('fallback','待验证');});
    $('event-ai-proxy-reset').onclick=()=>{const proxy=aiProxyConfig();if(!proxy.enabled||proxy.force)return;$('event-ai-base-url').value=proxy.baseUrl;updatePrimaryUrlUi({changed:true});$('event-ai-base-url').focus();};
    $('event-ai-fallback-key-toggle').onclick=()=>{const input=$('event-ai-fallback-key'),show=input.type==='password';input.type=show?'text':'password';$('event-ai-fallback-key-toggle').textContent=show?'隐藏':'显示';};
    $('event-ai-refresh').onclick=refreshModels;$('event-ai-fallback-refresh').onclick=refreshFallbackModels; $('event-ai-dashboard-model').addEventListener('change',()=>syncFallbackSelection('dashboard',true)); $('event-ai-exposure-model').addEventListener('change',()=>syncFallbackSelection('exposure',true)); $('event-ai-model').addEventListener('change',()=>syncFallbackSelection('event',true)); $('event-ai-workbench-model').addEventListener('change',()=>syncFallbackSelection('workbench',true)); $('event-ai-dashboard-fallback-model').addEventListener('change',()=>syncFallbackSelection('dashboard')); $('event-ai-exposure-fallback-model').addEventListener('change',()=>syncFallbackSelection('exposure')); $('event-ai-fallback-model').addEventListener('change',()=>syncFallbackSelection('event')); $('event-ai-workbench-fallback-model').addEventListener('change',()=>syncFallbackSelection('workbench')); $('event-ai-save').onclick=()=>saveConfigFromForm();
    $('event-smart-import').onclick=openImport; $('event-import-close').onclick=closeImport; $('event-import-modal').addEventListener('click',e=>{if(e.target.id==='event-import-modal')closeImport();});
    $('event-import-source-tabs').onclick=e=>{const b=e.target.closest('[data-event-import-source]');if(b)switchSource(b.dataset.eventImportSource);}; $('event-import-url').addEventListener('input',renderFeishuDetection); $('event-import-url').addEventListener('paste',()=>setTimeout(renderFeishuDetection)); $('event-import-read-url').onclick=readUrlOnly; $('event-import-search-url').onclick=searchFromUrl; $('event-url-fallback').onclick=e=>{const b=e.target.closest('[data-event-url-fallback]');if(b)useUrlFallback(b.dataset.eventUrlFallback);}; $('event-import-analyze').onclick=analyzeImport; $('event-import-reset').onclick=resetImport; $('event-import-apply').onclick=applyImport;
    bindUploadSurface();
    $('ev-ai-search').onclick=searchFromEventName; $('event-detail-ai-complete').onclick=searchToEnrichEvent;
    $('event-ai-drawer').addEventListener('input',configEdited);
    $('event-ai-drawer').addEventListener('change',configEdited);
    if($('event-ai-migrate'))$('event-ai-migrate').onclick=importLegacyConfig;
    if($('event-ai-cloud-retry'))$('event-ai-cloud-retry').onclick=()=>{if(cloudConfigDirty){setAiStatus('有未保存修改，请先保存到云端，再重新读取。');return;}loadCloudConfig();};
    $('event-ai-promotion-model').addEventListener('change',()=>syncFallbackSelection('promotion',true));$('event-ai-promotion-fallback-model').addEventListener('change',()=>syncFallbackSelection('promotion'));$('event-ai-promotion-reset-prompts').onclick=()=>{$('event-ai-promotion-project-prompt').value=DEFAULT_PROMOTION_PROJECT_PROMPT();$('event-ai-promotion-channel-prompt').value=DEFAULT_PROMOTION_CHANNEL_PROMPT();configEdited();};
    populateConfig();renderCloudConfigState();
    if(window.DASHBOARD_CLOUD){window.addEventListener('dashboard:cloud-ready',()=>{cloudLoggedOut=false;syncCloudOwner();if(!cloudConfigDirty){populateConfig();loadCloudConfig();}});window.addEventListener('dashboard:cloud-logout',logoutCloudConfig);if(cloudConfigEnabled())loadCloudConfig();}
  }

  window.DashboardEventImportSchema={fields:EVENT_FIELDS.map(field=>({...field})),fieldLabels:{...FIELD_LABELS},tableAliases:JSON.parse(JSON.stringify(TABLE_ALIASES)),systemPrompt:SYSTEM_PROMPT,batchPrompt:BATCH_PROMPT};
  window.eventAiImportTest={state:stateAi,readConfig,writeConfig,loadCloudConfig,saveCloudConfig,cloudConfigError,openConfig,setConfigScope,populateConfig,saveConfigFromForm,normalizeResult,normalizeGeoAddress,extractPdf,readImage,readUploadedFile,readActivityTableFile,localTableExtract,normalizeBatch,renderBatchPreview,renderImportPreview,findDuplicate,openImport,applyImport,readUrlSource,parseFeishuUrl,readFeishuSource,renderFeishuDetection,searchFromUrl,searchToEnrichEvent,enrichmentMissingCount,acceptUploadedFile,handleUploadPaste,handleUploadDrop,modelRoutes,requestModelJson,aiProxyConfig,aiConfigReady};
  bind();
})();
