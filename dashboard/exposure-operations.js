(function(){
  'use strict';

  const ROLE_ORDER=['short_video','copywriting','overseas'];
  const ROLE_META={
    all:{label:'全部媒体',icon:'layout-grid'},
    short_video:{label:'短视频',icon:'clapperboard'},
    copywriting:{label:'国内社媒',icon:'file-pen-line'},
    overseas:{label:'海外社媒',icon:'globe-2'}
  };
  const ROLE_BY_CHANNEL={
    'CH-CN-SPH':'short_video','CH-CN-DY':'short_video','CH-CN-XHS':'short_video',
    'CH-CN-WEB':'copywriting','CH-CN-BH':'copywriting','CH-CN-TT':'copywriting','CH-CN-WX':'copywriting',
    'CH-EN-FB':'overseas','CH-EN-X':'overseas','CH-EN-TT':'overseas','CH-EN-QR':'overseas',
    'CH-EN-YT':'overseas','CH-EN-LE':'overseas','CH-EN-L8':'overseas'
  };
  const ROLE_COLORS={short_video:'#1687f8',copywriting:'#46b990',overseas:'#8b7cf6'};
  const PLATFORM_COLORS=['#1687f8','#46b990','#8b7cf6','#f1a43c','#2fb9c6','#e36b78','#6e93f7','#77b65b','#a878dc','#ef8753'];
  const TARGET_KEYS=['reads','posts','interactions','follower_gain'];
  const ACTION_STATUS={todo:'待处理',doing:'进行中',done:'已完成'};
  const DEFAULT_AI_PROMPT='重点分析岗位贡献、平台效率、环比变化、目标差距、数据完整性和下月行动。';
  const ui={ready:false,mode:'monthly',role:'all',month:'',week:'all',busy:false,weekSaving:false,targetSaving:false,actionSaving:false,cache:new Map(),result:null,signature:'',editingTargets:false,promptDrafts:new Map()};

  const text=value=>String(value??'').trim();
  const number=value=>Number.isFinite(Number(value))?Number(value):0;
  const escapeHtml=value=>typeof esc==='function'?esc(value):text(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const count=value=>number(value).toLocaleString('zh-CN',{maximumFractionDigits:0});
  const pct=value=>value==null||!Number.isFinite(value)?'—':`${(value*100).toFixed(1)}%`;
  const signedPct=value=>value==null||!Number.isFinite(value)?'—':`${value>=0?'+':''}${(value*100).toFixed(1)}%`;
  const monthLabel=value=>/^\d{4}-\d{2}$/.test(text(value))?`${value.slice(0,4)}年${Number(value.slice(5,7))}月`:text(value);
  const isIsoDate=value=>{const normalized=text(value);if(!/^\d{4}-\d{2}-\d{2}$/.test(normalized))return false;const date=new Date(`${normalized}T00:00:00Z`);return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===normalized;};
  const refreshIcons=()=>requestAnimationFrame(()=>{try{window.lucide?.createIcons({attrs:{'aria-hidden':'true'}});}catch(_){}});
  const clone=value=>JSON.parse(JSON.stringify(value));

  function shiftMonth(value,delta){
    const [year,month]=text(value).split('-').map(Number),date=new Date(Date.UTC(year,month-1+delta,1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}`;
  }
  function daysInMonth(value){
    const [year,month]=text(value).split('-').map(Number);return new Date(Date.UTC(year,month,0)).getUTCDate();
  }
  function shiftDate(value,delta){
    if(!isIsoDate(value))return'';const date=new Date(`${value}T00:00:00Z`);date.setUTCDate(date.getUTCDate()+delta);return date.toISOString().slice(0,10);
  }
  function defaultCalendarWeekRanges(month){
    if(!/^\d{4}-\d{2}$/.test(text(month)))return [];
    const [year,monthNumber]=month.split('-').map(Number),last=daysInMonth(month),firstDay=new Date(Date.UTC(year,monthNumber-1,1)),mondayIndex=(firstDay.getUTCDay()+6)%7,ranges=[];
    let start=1,end=Math.min(last,1+(6-mondayIndex)),week=1;
    while(start<=last){
      ranges.push({week:String(week),start:`${month}-${String(start).padStart(2,'0')}`,end:`${month}-${String(end).padStart(2,'0')}`,days:end-start+1});
      start=end+1;end=Math.min(last,start+6);week+=1;
    }
    return ranges;
  }
  function customWeekRangeStore(data=state?.data,create=false){
    if(!data)return{};if(!data.meta){if(!create)return{};data.meta={};}
    if(!data.meta.exposure_week_ranges||typeof data.meta.exposure_week_ranges!=='object'||Array.isArray(data.meta.exposure_week_ranges)){if(!create)return{};data.meta.exposure_week_ranges={};}
    return data.meta.exposure_week_ranges;
  }
  function customWeekRanges(month,data=state?.data){
    const rows=customWeekRangeStore(data)?.[month];if(!Array.isArray(rows)||!rows.length)return [];
    const normalized=rows.map((row,index)=>({week:String(index+1),label:text(row?.label)||`第${index+1}周`,start:text(row?.start),end:text(row?.end)})).filter(row=>isIsoDate(row.start)&&isIsoDate(row.end)&&row.start<=row.end).sort((a,b)=>a.start.localeCompare(b.start));
    if(normalized.length!==rows.length||normalized.some((row,index)=>index>0&&row.start<=normalized[index-1].end))return [];
    return normalized.map((row,index)=>({...row,week:String(index+1),label:`第${index+1}周`,days:Math.round((Date.parse(`${row.end}T00:00:00Z`)-Date.parse(`${row.start}T00:00:00Z`))/86400000)+1}));
  }
  function calendarWeekRanges(month,data=state?.data){
    const custom=customWeekRanges(month,data);return custom.length?custom:defaultCalendarWeekRanges(month);
  }
  function hasCustomWeekRanges(month,data=state?.data){return customWeekRanges(month,data).length>0;}
  function weekRange(month,week='all'){
    const normalized=String(week),last=daysInMonth(month);
    if(normalized==='all')return{week:'all',start:`${month}-01`,end:`${month}-${String(last).padStart(2,'0')}`,days:last};
    return calendarWeekRanges(month).find(range=>range.week===normalized)||{week:normalized,start:'',end:'',days:0};
  }
  function weekLabel(month,week='all',{dates=false}={}){
    if(String(week)==='all')return '全部周';
    const range=weekRange(month,week),label=range.label||`第${week}周`;
    return dates&&range.start&&range.end?`${label} · ${range.start.slice(5).replace('-','/')}–${range.end.slice(5).replace('-','/')}`:label;
  }
  function periodLabel(month,week='all'){return `${monthLabel(month)} · ${weekLabel(month,week)}`;}
  function periodScopeLabel(month,week='all'){return `${monthLabel(month)} · ${weekLabel(month,week,{dates:true})}`;}
  function rowWeek(row,month=''){
    const date=text(row?.date);
    if(isIsoDate(date)){const rangeMonth=/^\d{4}-\d{2}$/.test(text(month))?text(month):date.slice(0,7);return calendarWeekRanges(rangeMonth).find(range=>date>=range.start&&date<=range.end)?.week||'';}
    const label=text(row?.week_label),match=label.match(/第([一二三四五六七八九十\d]+)周/),map={一:'1',二:'2',三:'3',四:'4',五:'5',六:'6',七:'7',八:'8',九:'9',十:'10'};
    return match?(map[match[1]]||match[1]):'';
  }
  function nextMonthEnd(value){
    const next=shiftMonth(value,1),[year,month]=next.split('-').map(Number),last=new Date(Date.UTC(year,month,0)).getUTCDate();
    return `${next}-${String(last).padStart(2,'0')}`;
  }
  function channels(data=state?.data){return data?.exposure_channels||[];}
  function channelMap(data=state?.data){return Object.fromEntries(channels(data).map(channel=>[channel.id,channel]));}
  function roleForChannel(channel){
    if(!channel)return '';
    if(ROLE_ORDER.includes(channel.ops_role))return channel.ops_role;
    if(ROLE_BY_CHANNEL[channel.id])return ROLE_BY_CHANNEL[channel.id];
    if(channel.region==='国外')return 'overseas';
    return '';
  }
  function roleForRow(row,map=channelMap()){return roleForChannel(map[row.channel_id]);}
  function roleOptions(selected=''){
    return `<option value=""${selected?'':' selected'}>暂不纳入岗位分析</option>`+ROLE_ORDER.map(role=>`<option value="${role}"${selected===role?' selected':''}>${ROLE_META[role].label}</option>`).join('');
  }
  function availableMonths(data=state?.data){
    return [...new Set((data?.exposures||[]).map(row=>row.month||text(row.date).slice(0,7)).filter(value=>/^\d{4}-\d{2}$/.test(value)))].sort();
  }
  function currentMonth(data=state?.data){
    const months=availableMonths(data);return months[months.length-1]||new Date().toISOString().slice(0,7);
  }
  function rowsFor(month,role='all',data=state?.data,week=ui.week){
    const map=channelMap(data);
    return (data?.exposures||[]).filter(row=>{
      const rowMonth=row.month||text(row.date).slice(0,7),rowRole=roleForRow(row,map);
      const inPeriod=week==='all'?rowMonth===month:rowWeek(row,month)===String(week);
      return inPeriod&&!!rowRole&&(role==='all'||rowRole===role);
    });
  }
  function aggregate(rows){
    const result={records:rows.length,reads:0,posts:0,interactions:0,follower_gain:0,visitors:0,images:0};
    rows.forEach(row=>{Object.keys(result).filter(key=>key!=='records').forEach(key=>{result[key]+=number(row[key]);});});
    result.exposure_per_post=result.posts?result.reads/result.posts:0;
    result.engagement_rate=result.reads?result.interactions/result.reads:0;
    result.followers_per_10k=result.reads?result.follower_gain/result.reads*10000:0;
    result.visitor_rate=result.reads?result.visitors/result.reads:0;
    const required=['reads','posts','interactions','follower_gain'],possible=Math.max(1,rows.length*required.length);
    result.coverage=rows.reduce((sum,row)=>sum+required.filter(key=>row[key]!==null&&row[key]!==undefined&&row[key]!=='').length,0)/possible;
    return result;
  }
  function targets(data=state?.data){
    if(!data)return [];
    data.meta=data.meta||{};data.meta.exposure_targets=Array.isArray(data.meta.exposure_targets)?data.meta.exposure_targets:[];
    return data.meta.exposure_targets;
  }
  function targetFor(month,role,data=state?.data){
    if(role!=='all')return targets(data).find(item=>item.month===month&&item.role===role)||null;
    const rows=ROLE_ORDER.map(key=>targetFor(month,key,data)).filter(Boolean);
    if(!rows.length)return null;
    return TARGET_KEYS.reduce((result,key)=>{result[key]=rows.reduce((sum,row)=>sum+number(row[key]),0);return result;},{month,role:'all',derived:true});
  }
  function scopedTarget(month,role,week='all',data=state?.data){
    const target=targetFor(month,role,data);if(!target||week==='all')return target;
    const factor=weekRange(month,week).days/daysInMonth(month);
    return TARGET_KEYS.reduce((result,key)=>{result[key]=number(target[key])*factor;return result;},{...target,derived:true,scope_week:String(week),scope_factor:factor});
  }
  function metricDelta(current,previous,key){
    const cur=number(current[key]),prev=number(previous[key]);
    if(!prev)return cur?null:0;
    return (cur-prev)/Math.abs(prev);
  }
  function channelSummaries(rows,map=channelMap()){
    const grouped=new Map();
    rows.forEach(row=>{
      const channel=map[row.channel_id]||{id:row.channel_id,name:row.channel_id};
      if(!grouped.has(row.channel_id))grouped.set(row.channel_id,{id:row.channel_id,name:channel.name||row.channel_id,role:roleForChannel(channel),reads:0,posts:0,interactions:0,follower_gain:0,visitors:0,records:0});
      const item=grouped.get(row.channel_id);item.records+=1;['reads','posts','interactions','follower_gain','visitors'].forEach(key=>item[key]+=number(row[key]));
    });
    return [...grouped.values()].map(item=>({...item,exposure_per_post:item.posts?item.reads/item.posts:0,engagement_rate:item.reads?item.interactions/item.reads:0,followers_per_10k:item.reads?item.follower_gain/item.reads*10000:0})).sort((a,b)=>b.reads-a.reads);
  }
  function roleSummary(month,role,data=state?.data,week=ui.week){
    const map=channelMap(data),currentRows=rowsFor(month,role,data,week),previousRows=rowsFor(shiftMonth(month,-1),role,data,week);
    const current=aggregate(currentRows),previous=aggregate(previousRows),target=scopedTarget(month,role,week,data),platforms=channelSummaries(currentRows,map),previousPlatforms=new Map(channelSummaries(previousRows,map).map(item=>[item.id,item]));
    platforms.forEach(item=>{const prior=previousPlatforms.get(item.id);item.previous=prior||null;item.delta={reads:prior?(prior.reads?metricDelta(item,prior,'reads'):item.reads?'from-zero':0):null};});
    return {role,label:ROLE_META[role]?.label||role,current,previous,target,platforms,delta:{reads:metricDelta(current,previous,'reads'),posts:metricDelta(current,previous,'posts'),interactions:metricDelta(current,previous,'interactions'),follower_gain:metricDelta(current,previous,'follower_gain'),exposure_per_post:metricDelta(current,previous,'exposure_per_post'),engagement_rate:metricDelta(current,previous,'engagement_rate')},attainment:target&&number(target.reads)>0?current.reads/number(target.reads):null};
  }
  function snapshot(month=ui.month||currentMonth(),role=ui.role,data=state?.data,week=ui.week){
    const selected=roleSummary(month,role,data,week),role_summaries=ROLE_ORDER.map(key=>roleSummary(month,key,data,week)),range=weekRange(month,week),previousMonth=shiftMonth(month,-1),previousRange=weekRange(previousMonth,week);
    const missingChannels=channels(data).filter(channel=>channel.active!==false&&!roleForChannel(channel)).map(channel=>({id:channel.id,name:channel.name}));
    const unassignedWeekRecords=week==='all'?0:(data?.exposures||[]).filter(row=>(row.month||text(row.date).slice(0,7))===month&&!rowWeek(row,month)).length;
    return {month,week:String(week),period:{label:periodLabel(month,week),start:range.start,end:range.end,days:range.days},previous_month:previousMonth,previous_period:{start:previousRange.start,end:previousRange.end},scope:{role,label:ROLE_META[role]?.label||role},selected,role_summaries,data_quality:{coverage:selected.current.coverage,missing_channel_assignments:missingChannels,unassigned_week_records:unassignedWeekRecords,records:selected.current.records},source_note:'只包含所选分析月份或自定义周周期内按岗位、平台汇总的数据，不包含客户、联系人或线索明细'};
  }
  function signature(value=snapshot()){return JSON.stringify(value);}
  function savedAnalyses(data=state?.data){
    if(!data)return [];
    data.meta=data.meta||{};data.meta.exposure_ai_analyses=Array.isArray(data.meta.exposure_ai_analyses)?data.meta.exposure_ai_analyses:[];
    return data.meta.exposure_ai_analyses;
  }
  function analysisKey(month,role,week=ui.week){return `${month}|${week}|${role}`;}
  function latestAnalysis(month=ui.month,role=ui.role,week=ui.week,data=state?.data){
    return savedAnalyses(data).filter(item=>item.month===month&&item.role===role&&String(item.week||'all')===String(week)&&item.result?._meta?.source==='ai').sort((a,b)=>text(b.generated_at).localeCompare(text(a.generated_at)))[0]||null;
  }
  function normalizeAi(raw,model,prompt=''){
    if(!text(raw?.headline)||!text(raw?.summary))throw new Error('AI返回缺少经营判断或事实总结');
    const defaultRole=ui.role!=='all'?ui.role:'',actions=(Array.isArray(raw?.actions)?raw.actions:[]).slice(0,6).map(item=>{const role=ROLE_ORDER.includes(item.role)?item.role:defaultRole;return {role,role_label:ROLE_META[role]?.label||text(item.role_label)||'岗位',platform:text(item.platform),action:text(item.action),metric:text(item.metric),target:text(item.target),deadline:/^\d{4}-\d{2}-\d{2}$/.test(text(item.deadline))?text(item.deadline):nextMonthEnd(ui.month),priority:['high','medium','low'].includes(item.priority)?item.priority:'medium'};}).filter(item=>item.role&&item.action);
    return {summary:text(raw.summary),headline:text(raw.headline),highlights:(Array.isArray(raw.highlights)?raw.highlights.map(text).filter(Boolean):[]).slice(0,5),risks:(Array.isArray(raw.risks)?raw.risks.map(text).filter(Boolean):[]).slice(0,5),actions,data_warnings:(Array.isArray(raw.data_warnings)?raw.data_warnings.map(text).filter(Boolean):[]).slice(0,5),_meta:{source:'ai',model,prompt:text(prompt),generated_at:new Date().toISOString()}};
  }
  function parseAi(payload){
    let value=payload?.choices?.[0]?.message?.content??payload?.output_text??payload;
    if(Array.isArray(value))value=value.map(item=>item?.text||item?.content||'').join('');
    if(value&&typeof value==='object')return value;
    value=text(value).replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
    try{return JSON.parse(value);}catch(_){const start=value.indexOf('{'),end=value.lastIndexOf('}');if(start>=0&&end>start)return JSON.parse(value.slice(start,end+1));throw new Error('AI返回内容不是有效JSON');}
  }
  function exposureAiConfig(){return window.eventAiImportTest?.readConfig?.('exposure')||{};}
  function defaultAiPrompt(){return text(window.DashboardAiPrompts?.read?.('exposure',exposureAiConfig().exposureFocus||DEFAULT_AI_PROMPT)||exposureAiConfig().exposureFocus||DEFAULT_AI_PROMPT);}
  function closeLayer(id){document.getElementById(id)?.classList.remove('show');}
  function openAiPrompt(){
    if(ui.busy)return;const config=exposureAiConfig();
    if(!config.baseUrl||!config.apiKey||!config.model){toast('请先配置品牌曝光分析模型');window.eventAiImportTest?.openConfig?.('exposure');return;}
    const modal=document.getElementById('exposure-ai-prompt-modal'),field=document.getElementById('exposure-ai-prompt-input'),scope=document.getElementById('exposure-ai-prompt-scope');if(!modal||!field)return;
    const scopeHint=modal.querySelector('.exposure-ai-prompt-scope span');if(scopeHint)scopeHint.textContent='只发送当前所选日期范围内按岗位、平台汇总的数据';
    field.value=ui.promptDrafts.get(analysisKey(ui.month,ui.role,ui.week))||ui.result?._meta?.prompt||defaultAiPrompt();if(scope)scope.textContent=`${periodScopeLabel(ui.month,ui.week)} · ${ROLE_META[ui.role].label}`;modal.classList.add('show');requestAnimationFrame(()=>field.focus());
  }
  async function runAi(customPrompt=''){
    if(ui.busy)return;const config=window.eventAiImportTest?.readConfig?.('exposure')||{};
    if(!config.baseUrl||!config.apiKey||!config.model){toast('请先配置品牌曝光分析模型');window.eventAiImportTest?.openConfig?.('exposure');return;}
    const facts=snapshot(),key=signature(facts),prompt=text(customPrompt)||defaultAiPrompt();ui.promptDrafts.set(analysisKey(facts.month,facts.scope.role,facts.week),prompt);window.DashboardAiPrompts?.save?.('exposure',prompt);
    const depthGuide={brief:'只输出最关键的1到2条亮点、风险和行动。',standard:'输出主要指标判断、岗位差异、风险和可执行行动。',deep:'完整分析岗位贡献、平台效率、环比、目标差距、数据质量和行动优先级。'}[config.exposureDepth]||'输出主要指标判断、岗位差异、风险和可执行行动。';
    const system=`你是市场部自媒体经营分析助手。分析范围可能是整月或自定义周周期，周周期可以跨月；只能使用用户提供的所选周期汇总数据，禁止补造数字、行业基准、因果关系或业务结果。曝光不等于询盘、客户或品牌影响力。必须区分数据为0与数据缺失；数据完整率低于80%的指标不得下确定性结论。不同平台的曝光口径可能不同，只比较趋势、结构和同口径效率。比率必须基于汇总分子和汇总分母，不得平均平台比率。每条结论必须包含数据证据；建议必须明确岗位、平台、指标、目标和截止日期。短视频岗位包括视频号、抖音、小红书；国内社媒岗位包括官网、百家号、今日头条、微信公众号；海外社媒包括Facebook、X/Twitter、TikTok、Quora、YouTube、LinkedIn、Lemon8。分析深度：${depthGuide} 本次分析补充要求：${prompt} 严格返回JSON：{"headline":"一句话管理判断","summary":"2到4句事实总结","highlights":["最多5条亮点"],"risks":["最多5条风险"],"actions":[{"role":"short_video|copywriting|overseas","role_label":"岗位名称","platform":"平台","action":"动作","metric":"指标","target":"目标","deadline":"YYYY-MM-DD","priority":"high|medium|low"}],"data_warnings":["数据警告"]}。`;
    ui.busy=true;render();
    try{
      const result=await window.eventAiImportTest.requestModelJson(config,'/chat/completions',model=>({method:'POST',body:JSON.stringify({model,temperature:.15,messages:[{role:'system',content:system},{role:'user',content:`所选周期岗位经营汇总：\n${JSON.stringify(facts)}`}],response_format:{type:'json_object'}})}),parseAi);
      ui.result=normalizeAi(result,config.model,prompt);ui.cache.set(key,ui.result);ui.signature=key;
      const list=savedAnalyses(),previous=clone(list),scopeKey=analysisKey(facts.month,facts.scope.role,facts.week),stored={id:`EAI-${facts.month}-${facts.week}-${facts.scope.role}`,key:scopeKey,month:facts.month,week:facts.week,role:facts.scope.role,facts_signature:key,result:clone(ui.result),generated_at:ui.result._meta.generated_at};
      const existing=list.find(item=>item.key===scopeKey||(facts.week==='all'&&item.month===facts.month&&item.role===facts.scope.role&&!item.week));if(existing)Object.assign(existing,stored);else list.push(stored);
      try{await Promise.resolve(typeof persist==='function'?persist('保存品牌曝光AI月度分析'):null);toast('AI月度经营分析已生成');}catch(error){state.data.meta.exposure_ai_analyses=previous;toast(`AI分析已生成，但最近结果保存失败：${error.message||error}`);}
    }catch(error){toast(`AI分析失败：${error.message||error}`);}finally{ui.busy=false;render();}
  }
  function deltaBadge(value,{points=false}={}){
    if(value==null)return '<span class="exposure-ops-delta neutral">无上期记录</span>';
    if(value==='from-zero')return '<span class="exposure-ops-delta up">上月为0</span>';
    const cls=value>0?'up':value<0?'down':'neutral',label=points?`${value>=0?'+':''}${(value*100).toFixed(2)}pp`:signedPct(value);
    return `<span class="exposure-ops-delta ${cls}">${value>0?'↑':value<0?'↓':'—'} ${label}</span>`;
  }
  function renderKpis(value){
    const current=value.selected.current,previous=value.selected.previous,attainment=value.selected.attainment;
    const cards=[
      ['eye','总曝光',count(current.reads),value.selected.delta.reads,'阅读·曝光合计'],
      ['send','总发布',count(current.posts),value.selected.delta.posts,'内容发布数量'],
      ['file-chart-column','单篇曝光',count(current.exposure_per_post),value.selected.delta.exposure_per_post,'总曝光 ÷ 总发布'],
      ['heart','互动率',pct(current.engagement_rate),current.engagement_rate-previous.engagement_rate,'互动量 ÷ 总曝光','points'],
      ['user-plus','粉丝增长',count(current.follower_gain),value.selected.delta.follower_gain,'本期粉丝净增长'],
      ['target',value.selected.target?'目标达成':'数据完整率',value.selected.target?pct(attainment):pct(current.coverage),null,value.selected.target?(value.week==='all'?'曝光月目标达成率':'按周期天数折算目标'):'核心字段有值比例']
    ];
    return `<div class="exposure-ops-kpis">${cards.map(([icon,label,metric,delta,note,type])=>`<div class="exposure-ops-kpi"><div class="exposure-ops-kpi-head"><span>${escapeHtml(label)}</span><i data-lucide="${icon}" aria-hidden="true"></i></div><b>${escapeHtml(metric)}</b>${delta==null?'<span class="exposure-ops-delta neutral">当前状态</span>':deltaBadge(delta,{points:type==='points'})}<small>${escapeHtml(note)}</small></div>`).join('')}</div>`;
  }
  function renderRoleChart(value){
    const rows=value.role_summaries,maxReads=Math.max(1,...rows.map(item=>item.current.reads)),maxPosts=Math.max(1,...rows.map(item=>item.current.posts));
    return `<section class="exposure-ops-panel"><div class="exposure-ops-panel-head"><div><span>岗位经营表现</span><small>曝光规模、发布量与互动质量</small></div><div class="exposure-ops-legend"><i class="reads"></i>曝光<i class="posts"></i>发布<i class="engagement"></i>互动率</div></div><div class="exposure-role-chart">${rows.map(item=>`<button type="button" class="exposure-role-chart-row" data-exposure-role-jump="${item.role}"><span class="role-name"><i style="background:${ROLE_COLORS[item.role]}"></i>${item.label}</span><div class="role-bars"><span class="role-bar reads" style="width:${Math.max(item.current.reads?4:0,item.current.reads/maxReads*100)}%"></span><span class="role-bar posts" style="width:${Math.max(item.current.posts?4:0,item.current.posts/maxPosts*100)}%"></span></div><span class="role-number"><b>${count(item.current.reads)}</b><small>${count(item.current.posts)}篇 · ${pct(item.current.engagement_rate)}</small></span></button>`).join('')}</div></section>`;
  }
  function renderBubbleChart(value){
    const platforms=value.selected.platforms.slice(0,10),width=620,height=300,pad={left:58,right:28,top:24,bottom:42};
    if(!platforms.length)return `<section class="exposure-ops-panel"><div class="exposure-ops-panel-head"><div><span>平台效率矩阵</span><small>单篇曝光 × 互动率</small></div></div><div class="exposure-ops-empty">当前月份暂无平台数据</div></section>`;
    const maxX=Math.max(1,...platforms.map(item=>item.exposure_per_post)),maxY=Math.max(.001,...platforms.map(item=>item.engagement_rate)),maxReads=Math.max(1,...platforms.map(item=>item.reads));
    const innerW=width-pad.left-pad.right,innerH=height-pad.top-pad.bottom;
    const circles=platforms.map((item,index)=>{
      const x=pad.left+(item.exposure_per_post/maxX)*innerW*.92+innerW*.04,y=pad.top+innerH-(item.engagement_rate/maxY)*innerH*.88-innerH*.04,r=8+Math.sqrt(item.reads/maxReads)*16,labelY=y-r-4;
      return `<g class="exposure-bubble"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${PLATFORM_COLORS[index%PLATFORM_COLORS.length]}" fill-opacity=".78"><title>${escapeHtml(item.name)} · 单篇曝光${count(item.exposure_per_post)} · 互动率${pct(item.engagement_rate)}</title></circle><text x="${x.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle">${escapeHtml(item.name)}</text></g>`;
    }).join('');
    return `<section class="exposure-ops-panel"><div class="exposure-ops-panel-head"><div><span>平台效率矩阵</span><small>气泡大小代表曝光规模</small></div></div><div class="exposure-bubble-wrap"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="平台单篇曝光和互动率矩阵"><line class="grid" x1="${pad.left}" y1="${pad.top+innerH/2}" x2="${width-pad.right}" y2="${pad.top+innerH/2}"></line><line class="grid" x1="${pad.left+innerW/2}" y1="${pad.top}" x2="${pad.left+innerW/2}" y2="${height-pad.bottom}"></line><line class="axis" x1="${pad.left}" y1="${height-pad.bottom}" x2="${width-pad.right}" y2="${height-pad.bottom}"></line><line class="axis" x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${height-pad.bottom}"></line>${circles}<text class="axis-label" x="${pad.left+innerW/2}" y="${height-8}" text-anchor="middle">单篇曝光</text><text class="axis-label" x="14" y="${pad.top+innerH/2}" transform="rotate(-90 14 ${pad.top+innerH/2})" text-anchor="middle">互动率</text></svg></div></section>`;
  }
  function renderContribution(value){
    const all=value.scope.role==='all',rows=all?value.role_summaries:value.selected.platforms.map(item=>({label:item.name,current:item,delta:item.delta,attainment:null,platforms:[]})),total=Math.max(1,value.selected.current.reads);
    return `<section class="exposure-ops-panel exposure-ops-table-panel"><div class="exposure-ops-panel-head"><div><span>${all?'岗位与平台贡献':'平台经营贡献'}</span><small>${all?'按岗位汇总核心渠道':'当前岗位的平台效率排名'}</small></div></div><div class="exposure-ops-table-scroll"><table><thead><tr><th>${all?'岗位':'平台'}</th><th>核心渠道</th><th>曝光贡献</th><th>环比</th><th>经营判断</th></tr></thead><tbody>${rows.map(item=>{
      const current=item.current,top=all?item.platforms[0]:item,share=current.reads/total,delta=item.delta?.reads,status=delta==null?'待积累':delta==='from-zero'?'新增增长':delta>=.1?'增长':delta<0?'需关注':'稳定',tone=delta==null?'neutral':delta==='from-zero'||delta>=.1?'good':delta<0?'bad':'normal';
      return `<tr><td><b>${escapeHtml(item.label||item.name)}</b></td><td>${escapeHtml(top?.name||'—')}</td><td><div class="exposure-contribution"><span><i style="width:${Math.min(100,share*100)}%"></i></span><b>${pct(share)}</b></div></td><td>${deltaBadge(delta)}</td><td><span class="exposure-ops-status ${tone}">${status}</span></td></tr>`;
    }).join('')}</tbody></table></div></section>`;
  }
  function savedActions(data=state?.data){data.meta=data.meta||{};data.meta.exposure_actions=Array.isArray(data.meta.exposure_actions)?data.meta.exposure_actions:[];return data.meta.exposure_actions;}
  function actionKey(month,item,week='all'){return `${month}${week==='all'?'':`|W${week}`}|${item.role}|${text(item.action)}`;}
  function renderActions(value,result){
    const saved=savedActions(),actions=(result?.actions||[]).slice(0,3);
    return `<section class="exposure-ops-panel exposure-ops-actions"><div class="exposure-ops-panel-head"><div><span>重点行动建议</span><small>确认后同步到经营行动中心</small></div><button class="toolbtn small" type="button" id="exposure-ops-sync-actions" ${actions.length?'':'disabled'}><i data-lucide="list-plus" aria-hidden="true"></i>同步到行动中心</button></div><div class="exposure-action-list">${actions.length?actions.map((item,index)=>{
      const found=saved.find(row=>row.key===actionKey(value.month,item,value.week));
      return `<div class="exposure-action-row"><span class="exposure-action-icon" style="--action-color:${ROLE_COLORS[item.role]||'#1687f8'}"><i data-lucide="${ROLE_META[item.role]?.icon||'circle'}"></i></span><div><b>${escapeHtml(item.action)}</b><small>${escapeHtml(item.role_label||ROLE_META[item.role]?.label||'岗位')} · ${escapeHtml(item.platform||'全部平台')} · ${escapeHtml(item.metric||'经营指标')} ${escapeHtml(item.target||'')}</small></div><span class="exposure-action-due">${escapeHtml(item.deadline||nextMonthEnd(value.month))}</span>${found?`<select data-exposure-action-status="${escapeHtml(found.id)}" aria-label="${escapeHtml(item.action)}状态">${Object.entries(ACTION_STATUS).map(([key,label])=>`<option value="${key}"${found.status===key?' selected':''}>${label}</option>`).join('')}</select>`:`<span class="exposure-action-new">待同步</span>`}</div>`;
    }).join(''):'<div class="exposure-ops-empty">当前没有可同步的行动建议</div>'}</div></section>`;
  }
  function renderAiCard(value,result,sourceMode){
    const source=sourceMode==='live'?'AI实时分析':sourceMode==='saved'?'最近一次AI分析':'等待分析';
    const cadence=value.week==='all'?'月度':'周度';
    return `<section class="exposure-ai-card${result?' is-clickable':''}" ${result?'role="button" tabindex="0" data-exposure-ai-report aria-label="查看AI${cadence}经营详细分析报告" title="查看详细分析报告"':'aria-disabled="true"'}><div class="exposure-ai-icon"><i data-lucide="bot" aria-hidden="true"></i></div><div class="exposure-ai-main"><div class="exposure-ai-heading"><b>AI${cadence}经营判断</b><span class="exposure-ai-source ${result?'ready':''}">${escapeHtml(source)}</span></div><h3>${escapeHtml(result?.headline||`尚未生成AI${cadence}经营分析`)}</h3><p>${escapeHtml(result?.summary||'点击“AI实时分析”填写本次分析要求，生成后此处会保留最近一次概要。')}</p>${result?'<span class="exposure-ai-open"><i data-lucide="file-search" aria-hidden="true"></i>查看详细分析报告</span>':''}</div></section>`;
  }
  function reportItems(title,items,tone=''){
    return `<section class="exposure-ai-report-section ${tone}"><h3>${escapeHtml(title)}</h3>${items?.length?`<ul>${items.map(item=>`<li>${escapeHtml(item)}</li>`).join('')}</ul>`:'<p>本次分析未返回相关内容。</p>'}</section>`;
  }
  function openAiReport(){
    const result=ui.result,modal=document.getElementById('exposure-ai-report-modal'),body=document.getElementById('exposure-ai-report-body'),meta=document.getElementById('exposure-ai-report-meta');if(!result||!modal||!body)return;
    const generated=result._meta?.generated_at?new Date(result._meta.generated_at).toLocaleString('zh-CN',{hour12:false}):'—',actions=result.actions||[];
    if(meta)meta.textContent=`${periodScopeLabel(ui.month,ui.week)} · ${ROLE_META[ui.role].label} · ${result._meta?.model||'AI模型'} · ${generated}`;
    body.innerHTML=`<section class="exposure-ai-report-lead"><span>管理判断</span><h2>${escapeHtml(result.headline)}</h2><p>${escapeHtml(result.summary)}</p></section><div class="exposure-ai-report-grid">${reportItems('经营亮点',result.highlights,'good')}${reportItems('风险与异常',result.risks,'warn')}${reportItems('数据警告',result.data_warnings,'data')}</div><section class="exposure-ai-report-actions"><div class="exposure-ai-report-title"><h3>重点行动建议</h3><span>${actions.length} 项</span></div>${actions.length?actions.map(item=>`<div><span class="exposure-ai-report-role">${escapeHtml(item.role_label||ROLE_META[item.role]?.label||'岗位')}</span><div><b>${escapeHtml(item.action)}</b><p>${escapeHtml(item.platform||'全部平台')} · ${escapeHtml(item.metric||'经营指标')} · ${escapeHtml(item.target||'未设置目标')}</p></div><time>${escapeHtml(item.deadline||nextMonthEnd(ui.month))}</time></div>`).join(''):'<p class="exposure-ai-report-empty">本次分析未返回行动建议。</p>'}</section>${result._meta?.prompt?`<section class="exposure-ai-report-prompt"><span>本次分析要求</span><p>${escapeHtml(result._meta.prompt)}</p></section>`:''}`;
    modal.classList.add('show');refreshIcons();
  }
  function render(){
    if(!ui.ready||typeof state==='undefined'||!state.data)return;
    const months=availableMonths();if(!ui.month||!months.includes(ui.month))ui.month=currentMonth();
    const weekRanges=calendarWeekRanges(ui.month);if(ui.week!=='all'&&!weekRanges.some(range=>range.week===ui.week))ui.week='all';
    const value=snapshot(),key=signature(value),liveResult=ui.cache.get(key)||null,stored=latestAnalysis(value.month,value.scope.role,value.week),result=liveResult||stored?.result||null,sourceMode=liveResult?'live':stored?'saved':'empty';ui.signature=key;ui.result=result;
    const monthSelect=document.getElementById('exposure-ops-month');if(monthSelect){monthSelect.innerHTML=months.slice().reverse().map(month=>`<option value="${month}"${month===ui.month?' selected':''}>${monthLabel(month)}</option>`).join('');}
    const weekSelect=document.getElementById('exposure-ops-week');if(weekSelect){weekSelect.innerHTML=['all',...weekRanges.map(range=>range.week)].map(week=>`<option value="${week}"${week===ui.week?' selected':''}>${weekLabel(ui.month,week,{dates:true})}</option>`).join('');}
    document.querySelectorAll('[data-exposure-ops-role]').forEach(button=>{const active=button.dataset.exposureOpsRole===ui.role;button.classList.toggle('active',active);button.setAttribute('aria-selected',String(active));});
    const content=document.getElementById('exposure-ops-content');if(!content)return;
    content.innerHTML=`${renderAiCard(value,result,sourceMode)}${renderKpis(value)}<div class="exposure-ops-grid charts">${renderRoleChart(value)}${renderBubbleChart(value)}</div><div class="exposure-ops-grid bottom">${renderContribution(value)}${renderActions(value,result)}</div>`;
    const button=document.getElementById('exposure-ops-ai');if(button){button.disabled=ui.busy;button.innerHTML=ui.busy?'<span class="exposure-ops-spinner"></span>分析中…':'<i data-lucide="sparkles" aria-hidden="true"></i>AI实时分析';}
    const scope=document.getElementById('exp-scope');if(scope&&ui.mode==='monthly')scope.textContent=`${periodScopeLabel(ui.month,ui.week)} · ${ROLE_META[ui.role].label}`;
    refreshIcons();
  }
  function setRole(role){if(!ROLE_META[role])return;ui.role=role;render();}
  function setMode(mode){
    ui.mode=mode==='detail'?'detail':'monthly';
    const monthly=document.getElementById('exposure-ops-monthly'),detail=document.getElementById('exposure-ops-detail');
    if(monthly)monthly.hidden=ui.mode!=='monthly';if(detail)detail.hidden=ui.mode!=='detail';
    document.querySelectorAll('[data-exposure-analysis-mode]').forEach(button=>{const active=button.dataset.exposureAnalysisMode===ui.mode;button.classList.toggle('active',active);button.setAttribute('aria-selected',String(active));});
    if(ui.mode==='monthly')render();else if(typeof renderExposureDash==='function')renderExposureDash();
  }
  function targetModalMarkup(){
    return `<div class="modal-mask" id="exposure-target-modal"><div class="modal exposure-target-modal" role="dialog" aria-modal="true" aria-labelledby="exposure-target-title"><div class="hd"><span id="exposure-target-title">设置岗位月度目标</span><span class="grow"></span><button class="toolbtn small" type="button" id="exposure-target-close">关闭</button></div><div class="modal-body"><div class="exposure-target-month"><div class="fld"><label for="exposure-target-month">目标月份</label><input type="month" id="exposure-target-month"></div><span>总媒体目标由三个岗位目标自动汇总，不需要重复填写。</span></div><div id="exposure-target-rows"></div><div class="formactions"><button class="btn" type="button" id="exposure-target-save">保存岗位目标</button><button class="btn ghost" type="button" id="exposure-target-cancel">取消</button></div></div></div></div>`;
  }
  function weekSettingsModalMarkup(){
    return `<div class="modal-mask exposure-week-modal" id="exposure-week-modal"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="exposure-week-title"><div class="hd"><div><span id="exposure-week-title">设置分析周周期</span><small>每个分析月份可配置不同的日期区间</small></div><span class="grow"></span><button class="toolbtn small exposure-ai-modal-close" type="button" id="exposure-week-close" aria-label="关闭周周期设置" title="关闭"><i data-lucide="x" aria-hidden="true"></i></button></div><div class="modal-body"><div class="exposure-week-month"><div class="fld"><label for="exposure-week-month">周期归属月份</label><input type="month" id="exposure-week-month"></div><div id="exposure-week-status" class="exposure-week-status"></div></div><div class="exposure-week-guide"><i data-lucide="calendar-range" aria-hidden="true"></i><span>系统按开始日期排序并依次标记第1周、第2周……；日期区间可以跨月，但不能重叠，结束日期不能早于开始日期。</span></div><div id="exposure-week-error" class="exposure-week-error" role="alert" aria-live="polite" hidden></div><div class="exposure-week-rows" id="exposure-week-rows"></div><button class="toolbtn exposure-week-add" type="button" id="exposure-week-add"><i data-lucide="plus" aria-hidden="true"></i>新增一个周期</button><div class="exposure-week-actions"><button class="toolbtn" type="button" id="exposure-week-reset"><i data-lucide="rotate-ccw" aria-hidden="true"></i>恢复默认自然周</button><span class="grow"></span><button class="btn ghost" type="button" id="exposure-week-cancel">取消</button><button class="btn" type="button" id="exposure-week-save">保存周期设置</button></div></div></div></div>`;
  }
  function aiModalMarkup(){
    return `<div class="modal-mask exposure-ai-prompt-modal" id="exposure-ai-prompt-modal"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="exposure-ai-prompt-title"><div class="hd"><span id="exposure-ai-prompt-title">设置本次AI分析要求</span><span class="grow"></span><button class="toolbtn small exposure-ai-modal-close" type="button" id="exposure-ai-prompt-close" aria-label="关闭提示词设置" title="关闭"><i data-lucide="x" aria-hidden="true"></i></button></div><div class="modal-body"><div class="exposure-ai-prompt-scope"><i data-lucide="calendar-search" aria-hidden="true"></i><div><b id="exposure-ai-prompt-scope">当前分析范围</b><span>只发送所选月份与周次内按岗位、平台汇总的数据</span></div></div><div class="fld exposure-ai-prompt-field"><label for="exposure-ai-prompt-input">本次分析提示词</label><textarea id="exposure-ai-prompt-input" rows="7" maxlength="1200" placeholder="例如：重点判断短视频发布下降的原因，并给出各平台下一阶段动作"></textarea><span class="hint">可修改本次分析重点。数据真实性、隐私、指标口径和JSON输出规则固定生效，不能被覆盖。</span></div><div class="exposure-ai-prompt-actions"><button class="toolbtn" type="button" id="exposure-ai-prompt-reset"><i data-lucide="rotate-ccw" aria-hidden="true"></i>恢复配置默认值</button><button class="btn" type="button" id="exposure-ai-prompt-run"><i data-lucide="sparkles" aria-hidden="true"></i>开始AI实时分析</button></div></div></div></div><div class="modal-mask exposure-ai-report-modal" id="exposure-ai-report-modal"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="exposure-ai-report-title"><div class="hd"><div><span id="exposure-ai-report-title">品牌曝光经营分析报告</span><small id="exposure-ai-report-meta"></small></div><span class="grow"></span><button class="toolbtn small exposure-ai-modal-close" type="button" id="exposure-ai-report-close" aria-label="关闭详细分析报告" title="关闭"><i data-lucide="x" aria-hidden="true"></i></button></div><div class="modal-body" id="exposure-ai-report-body"></div></div></div>`;
  }
  function renderTargetRows(month){
    const host=document.getElementById('exposure-target-rows');if(!host)return;
    host.innerHTML=ROLE_ORDER.map(role=>{const target=targetFor(month,role)||{};return `<section class="exposure-target-role"><div><i data-lucide="${ROLE_META[role].icon}"></i><b>${ROLE_META[role].label}</b></div><div class="fld"><label>曝光目标</label><input type="number" min="0" data-exposure-target-role="${role}" data-exposure-target-key="reads" value="${number(target.reads)||''}"></div><div class="fld"><label>发布目标</label><input type="number" min="0" data-exposure-target-role="${role}" data-exposure-target-key="posts" value="${number(target.posts)||''}"></div><div class="fld"><label>互动目标</label><input type="number" min="0" data-exposure-target-role="${role}" data-exposure-target-key="interactions" value="${number(target.interactions)||''}"></div><div class="fld"><label>增粉目标</label><input type="number" min="0" data-exposure-target-role="${role}" data-exposure-target-key="follower_gain" value="${number(target.follower_gain)||''}"></div></section>`;}).join('');refreshIcons();
  }
  function setWeekRangeError(message=''){
    const node=document.getElementById('exposure-week-error');if(!node)return;node.textContent=message;node.hidden=!message;
  }
  function weekRangeDraft(month){
    const rows=customWeekRanges(month);return clone(rows.length?rows:defaultCalendarWeekRanges(month));
  }
  function readWeekRangeDraft(){
    return [...document.querySelectorAll('#exposure-week-rows [data-exposure-week-row]')].map(row=>({start:text(row.querySelector('[data-exposure-week-start]')?.value),end:text(row.querySelector('[data-exposure-week-end]')?.value)}));
  }
  function renderWeekRangeRows(month,rows=weekRangeDraft(month)){
    const host=document.getElementById('exposure-week-rows'),status=document.getElementById('exposure-week-status');if(!host)return;
    host.innerHTML=rows.map((row,index)=>`<div class="exposure-week-row" data-exposure-week-row><div class="exposure-week-number"><span>${index+1}</span><b>第${index+1}周</b></div><div class="fld"><label>开始日期</label><input type="date" value="${escapeHtml(row.start)}" data-exposure-week-start></div><span class="exposure-week-arrow" aria-hidden="true">至</span><div class="fld"><label>结束日期</label><input type="date" value="${escapeHtml(row.end)}" data-exposure-week-end></div><button class="toolbtn small exposure-week-remove" type="button" data-exposure-week-remove aria-label="删除第${index+1}周" title="删除第${index+1}周"><i data-lucide="trash-2" aria-hidden="true"></i></button></div>`).join('');
    if(status)status.innerHTML=hasCustomWeekRanges(month)?`<b>自定义周期</b><span>${rows.length} 个周期，归入 ${monthLabel(month)} 分析</span>`:`<b>默认自然周</b><span>尚未为 ${monthLabel(month)} 保存自定义设置</span>`;
    setWeekRangeError('');refreshIcons();
  }
  function validateWeekRangeDraft(month,rows){
    if(!/^\d{4}-\d{2}$/.test(month))throw new Error('请选择要设置的月份');
    if(!rows.length)throw new Error('至少保留一个周周期');
    if(rows.length>8)throw new Error('单个月份最多设置 8 个周周期');
    const normalized=rows.map((row,index)=>{
      if(!isIsoDate(row.start)||!isIsoDate(row.end))throw new Error(`第${index+1}周需要填写完整的开始和结束日期`);
      if(row.start>row.end)throw new Error(`第${index+1}周的开始日期不能晚于结束日期`);
      return{start:row.start,end:row.end};
    }).sort((a,b)=>a.start.localeCompare(b.start));
    normalized.forEach((row,index)=>{if(index>0&&row.start<=normalized[index-1].end)throw new Error(`第${index}周与第${index+1}周日期重叠，请调整后保存`);});
    return normalized.map((row,index)=>({week:String(index+1),label:`第${index+1}周`,...row}));
  }
  function openWeekSettings(){
    const modal=document.getElementById('exposure-week-modal'),month=document.getElementById('exposure-week-month');if(!modal||!month)return;month.value=ui.month;renderWeekRangeRows(ui.month);modal.classList.add('show');requestAnimationFrame(()=>month.focus());
  }
  function addWeekRange(){
    const month=document.getElementById('exposure-week-month')?.value||ui.month,rows=readWeekRangeDraft();if(rows.length>=8){setWeekRangeError('单个月份最多设置 8 个周周期');return;}
    const previousEnd=rows.map(row=>row.end).filter(isIsoDate).sort().pop(),start=previousEnd?shiftDate(previousEnd,1):`${month}-01`,end=shiftDate(start,6);rows.push({start,end});renderWeekRangeRows(month,rows);document.querySelector('#exposure-week-rows [data-exposure-week-row]:last-child [data-exposure-week-start]')?.focus();
  }
  async function saveWeekRanges(){
    if(ui.weekSaving)return;
    const month=document.getElementById('exposure-week-month')?.value||'',button=document.getElementById('exposure-week-save');let normalized;
    try{normalized=validateWeekRangeDraft(month,readWeekRangeDraft());}catch(error){setWeekRangeError(error.message||String(error));return;}
    const store=customWeekRangeStore(state.data,true),previous=clone(store);store[month]=normalized;ui.weekSaving=true;button.disabled=true;button.setAttribute('aria-busy','true');button.textContent='正在保存…';
    try{await Promise.resolve(typeof persist==='function'?persist(`更新${monthLabel(month)}曝光分析周周期`):null);ui.month=month;if(ui.week!=='all'&&!normalized.some(row=>row.week===ui.week))ui.week='all';closeLayer('exposure-week-modal');render();toast(`${monthLabel(month)}周周期已保存`);}catch(error){state.data.meta.exposure_week_ranges=previous;setWeekRangeError(`周期保存失败：${error.message||error}`);}finally{ui.weekSaving=false;button.disabled=false;button.removeAttribute('aria-busy');button.textContent='保存周期';}
  }
  async function resetWeekRanges(){
    if(ui.weekSaving)return;
    const month=document.getElementById('exposure-week-month')?.value||'';if(!hasCustomWeekRanges(month)){renderWeekRangeRows(month,defaultCalendarWeekRanges(month));toast(`${monthLabel(month)}当前已使用默认自然周`);return;}
    if(!confirm(`确认恢复 ${monthLabel(month)} 的默认自然周？已保存的自定义日期区间将被移除。`))return;
    const store=customWeekRangeStore(state.data,true),previous=clone(store),button=document.getElementById('exposure-week-reset');delete store[month];ui.weekSaving=true;if(button){button.disabled=true;button.setAttribute('aria-busy','true');button.textContent='正在恢复…';}
    try{await Promise.resolve(typeof persist==='function'?persist(`恢复${monthLabel(month)}默认自然周`):null);ui.month=month;if(ui.week!=='all'&&!defaultCalendarWeekRanges(month).some(row=>row.week===ui.week))ui.week='all';renderWeekRangeRows(month,defaultCalendarWeekRanges(month));render();toast(`${monthLabel(month)}已恢复默认自然周`);}catch(error){state.data.meta.exposure_week_ranges=previous;setWeekRangeError(`恢复默认失败：${error.message||error}`);}finally{ui.weekSaving=false;if(button){button.disabled=false;button.removeAttribute('aria-busy');button.textContent='恢复默认自然周';}}
  }
  function openTargets(){
    const modal=document.getElementById('exposure-target-modal');if(!modal)return;document.getElementById('exposure-target-month').value=ui.month;renderTargetRows(ui.month);modal.classList.add('show');
  }
  async function saveTargets(){
    if(ui.targetSaving)return;
    const month=document.getElementById('exposure-target-month').value;if(!month){toast('请选择目标月份');return;}
    const list=targets(),previous=clone(list),now=new Date().toISOString();
    ROLE_ORDER.forEach(role=>{
      let row=list.find(item=>item.month===month&&item.role===role);if(!row){row={id:`EPT-${month}-${role}`,month,role};list.push(row);}
      TARGET_KEYS.forEach(key=>{row[key]=number(document.querySelector(`[data-exposure-target-role="${role}"][data-exposure-target-key="${key}"]`)?.value);});row.updated_at=now;
    });
    const button=document.getElementById('exposure-target-save');ui.targetSaving=true;if(button){button.disabled=true;button.setAttribute('aria-busy','true');button.textContent='正在保存…';}
    try{await Promise.resolve(typeof persist==='function'?persist('更新品牌曝光月度目标'):null);ui.month=month;document.getElementById('exposure-target-modal').classList.remove('show');render();toast('岗位月度目标已保存');}catch(error){state.data.meta.exposure_targets=previous;render();toast(`目标保存失败：${error.message||error}`);}finally{ui.targetSaving=false;if(button){button.disabled=false;button.removeAttribute('aria-busy');button.textContent='保存目标';}}
  }
  async function syncActions(){
    if(ui.actionSaving)return;
    const value=snapshot(),actions=(ui.result?.actions||[]).slice(0,3);if(!actions.length)return;
    const list=savedActions(),previous=clone(list),now=new Date().toISOString();let added=0;
    actions.forEach(item=>{const key=actionKey(value.month,item,value.week);if(list.some(row=>row.key===key))return;list.push({id:`EXA-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,6)}`,key,month:value.month,week:value.week,role:item.role,title:item.action,platform:item.platform||'',metric:item.metric||'',target:item.target||'',owner:item.role_label||ROLE_META[item.role]?.label||'',due_date:item.deadline||nextMonthEnd(value.month),priority:item.priority||'medium',status:'todo',created_at:now,updated_at:now});added++;});
    const button=document.getElementById('exposure-ops-sync-actions');ui.actionSaving=true;if(button){button.disabled=true;button.setAttribute('aria-busy','true');button.textContent='正在同步…';}
    try{await Promise.resolve(typeof persist==='function'?persist('同步品牌曝光经营行动'):null);window.DashboardActions?.render?.();render();toast(added?`已同步 ${added} 项行动`:'行动已存在，无需重复同步');}catch(error){state.data.meta.exposure_actions=previous;render();toast(`行动同步失败：${error.message||error}`);}finally{ui.actionSaving=false;if(button){button.disabled=false;button.removeAttribute('aria-busy');button.textContent='同步为行动';}}
  }
  async function updateActionStatus(id,status){
    if(ui.actionSaving)return;
    if(!ACTION_STATUS[status])return;const row=savedActions().find(item=>item.id===id);if(!row)return;const previous=row.status;row.status=status;row.updated_at=new Date().toISOString();
    ui.actionSaving=true;render();
    try{await Promise.resolve(typeof persist==='function'?persist(`更新品牌曝光行动状态：${row.title}`):null);window.DashboardActions?.render?.();render();toast(`行动已标记为${ACTION_STATUS[status]}`);}catch(error){row.status=previous;render();toast(`状态保存失败：${error.message||error}`);}finally{ui.actionSaving=false;render();}
  }
  function collectAlerts(data=state?.data){
    return savedActions(data).filter(item=>item.status!=='done').map(item=>({id:`ACT-exposure-${item.id}`,type:'exposure-action',priority:item.priority==='high'?'high':'medium',title:item.title,detail:`${periodLabel(item.month,item.week||'all')} · ${ROLE_META[item.role]?.label||item.role}${item.platform?` · ${item.platform}`:''}`,owner:item.owner||'',dueDate:item.due_date||'',view:'entry-exp',sourceId:item.id,month:item.month,week:item.week||'all',role:item.role}));
  }
  function open(options={}){
    if(typeof showView==='function')showView('entry-exp');window.setEntryWorkspaceMode?.('entry-exp','analysis');if(options.month)ui.month=options.month;const requestedWeek=String(options.week??'');if(requestedWeek==='all'||calendarWeekRanges(ui.month).some(range=>range.week===requestedWeek))ui.week=requestedWeek;if(options.role&&ROLE_META[options.role])ui.role=options.role;setMode('monthly');requestAnimationFrame(()=>document.getElementById('exposure-ops-monthly')?.scrollIntoView({behavior:'smooth',block:'start'}));
  }
  function bind(){
    document.getElementById('exposure-analysis-mode')?.addEventListener('click',event=>{const button=event.target.closest('[data-exposure-analysis-mode]');if(button)setMode(button.dataset.exposureAnalysisMode);});
    document.getElementById('exposure-ops-role-tabs')?.addEventListener('click',event=>{const button=event.target.closest('[data-exposure-ops-role]');if(button)setRole(button.dataset.exposureOpsRole);});
    document.getElementById('exposure-ops-role-tabs')?.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;const buttons=[...event.currentTarget.querySelectorAll('[data-exposure-ops-role]')],index=buttons.indexOf(document.activeElement);if(index<0)return;event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;buttons[next].focus();buttons[next].click();});
    document.getElementById('exposure-ops-month')?.addEventListener('change',event=>{ui.month=event.target.value;render();});
    document.getElementById('exposure-ops-week')?.addEventListener('change',event=>{const value=event.target.value;ui.week=value==='all'||calendarWeekRanges(ui.month).some(range=>range.week===value)?value:'all';render();});
    document.getElementById('exposure-ops-week-settings')?.addEventListener('click',openWeekSettings);
    document.getElementById('exposure-ops-ai')?.addEventListener('click',openAiPrompt);
    document.getElementById('exposure-ops-targets')?.addEventListener('click',openTargets);
    document.getElementById('exposure-ops-content')?.addEventListener('click',event=>{const role=event.target.closest('[data-exposure-role-jump]');if(role)setRole(role.dataset.exposureRoleJump);else if(event.target.closest('[data-exposure-ai-report]'))openAiReport();else if(event.target.closest('#exposure-ops-sync-actions'))syncActions();});
    document.getElementById('exposure-ops-content')?.addEventListener('keydown',event=>{if(!['Enter',' '].includes(event.key)||!event.target.matches('[data-exposure-ai-report]'))return;event.preventDefault();openAiReport();});
    document.getElementById('exposure-ops-content')?.addEventListener('change',event=>{if(event.target.matches('[data-exposure-action-status]'))updateActionStatus(event.target.dataset.exposureActionStatus,event.target.value);});
    document.getElementById('exposure-target-close')?.addEventListener('click',()=>document.getElementById('exposure-target-modal').classList.remove('show'));
    document.getElementById('exposure-target-cancel')?.addEventListener('click',()=>document.getElementById('exposure-target-modal').classList.remove('show'));
    document.getElementById('exposure-target-save')?.addEventListener('click',saveTargets);
    document.getElementById('exposure-target-month')?.addEventListener('change',event=>renderTargetRows(event.target.value));
    document.getElementById('exposure-target-modal')?.addEventListener('click',event=>{if(event.target.id==='exposure-target-modal')event.currentTarget.classList.remove('show');});
    document.getElementById('exposure-week-close')?.addEventListener('click',()=>closeLayer('exposure-week-modal'));
    document.getElementById('exposure-week-cancel')?.addEventListener('click',()=>closeLayer('exposure-week-modal'));
    document.getElementById('exposure-week-save')?.addEventListener('click',saveWeekRanges);
    document.getElementById('exposure-week-reset')?.addEventListener('click',resetWeekRanges);
    document.getElementById('exposure-week-add')?.addEventListener('click',addWeekRange);
    document.getElementById('exposure-week-month')?.addEventListener('change',event=>{const month=event.target.value;if(month)renderWeekRangeRows(month);});
    document.getElementById('exposure-week-rows')?.addEventListener('click',event=>{const button=event.target.closest('[data-exposure-week-remove]');if(!button)return;const month=document.getElementById('exposure-week-month')?.value||ui.month,rows=readWeekRangeDraft(),index=[...document.querySelectorAll('[data-exposure-week-remove]')].indexOf(button);if(rows.length<=1){setWeekRangeError('至少保留一个周周期');return;}rows.splice(index,1);renderWeekRangeRows(month,rows);});
    document.getElementById('exposure-week-rows')?.addEventListener('input',()=>setWeekRangeError(''));
    document.getElementById('exposure-week-modal')?.addEventListener('click',event=>{if(event.target.id==='exposure-week-modal')closeLayer('exposure-week-modal');});
    document.getElementById('exposure-ai-prompt-close')?.addEventListener('click',()=>closeLayer('exposure-ai-prompt-modal'));
    document.getElementById('exposure-ai-prompt-reset')?.addEventListener('click',()=>{const field=document.getElementById('exposure-ai-prompt-input');if(field){field.value=defaultAiPrompt();field.focus();}});
    document.getElementById('exposure-ai-prompt-run')?.addEventListener('click',()=>{const prompt=text(document.getElementById('exposure-ai-prompt-input')?.value);if(!prompt){toast('请填写本次分析要求');document.getElementById('exposure-ai-prompt-input')?.focus();return;}closeLayer('exposure-ai-prompt-modal');runAi(prompt);});
    document.getElementById('exposure-ai-report-close')?.addEventListener('click',()=>closeLayer('exposure-ai-report-modal'));
    ['exposure-ai-prompt-modal','exposure-ai-report-modal'].forEach(id=>document.getElementById(id)?.addEventListener('click',event=>{if(event.target.id===id)closeLayer(id);}));
    document.addEventListener('keydown',event=>{if(event.key!=='Escape')return;['exposure-target-modal','exposure-week-modal','exposure-ai-prompt-modal','exposure-ai-report-modal'].forEach(closeLayer);});
  }
  function init(){
    if(ui.ready)return;const kpis=document.getElementById('exp-kpis'),card=kpis?.closest('.card');if(!card)return;
    const header=card.querySelector(':scope > .hd'),detail=document.createElement('div'),monthly=document.createElement('div'),mode=document.createElement('div');
    mode.id='exposure-analysis-mode';mode.className='exposure-analysis-mode';mode.setAttribute('role','tablist');mode.setAttribute('aria-label','曝光分析模式');mode.innerHTML='<button type="button" class="active" role="tab" aria-selected="true" data-exposure-analysis-mode="monthly"><i data-lucide="calendar-range"></i>月度经营</button><button type="button" role="tab" aria-selected="false" data-exposure-analysis-mode="detail"><i data-lucide="chart-spline"></i>明细分析</button>';
    monthly.id='exposure-ops-monthly';monthly.className='exposure-ops-monthly';monthly.innerHTML=`<div class="exposure-ops-hero"><div><span class="exposure-ops-kicker">MEDIA OPERATIONS</span><h2>品牌曝光经营分析</h2><p>按月份、周次、岗位与平台复盘自媒体运营表现</p></div><div class="exposure-ops-controls"><div class="exposure-ops-filter"><label for="exposure-ops-month">分析月份</label><select id="exposure-ops-month"></select></div><div class="exposure-ops-filter"><label for="exposure-ops-week">分析周次</label><select id="exposure-ops-week"></select></div><button class="toolbtn" type="button" id="exposure-ops-week-settings"><i data-lucide="calendar-cog"></i>周周期设置</button><button class="toolbtn" type="button" id="exposure-ops-targets"><i data-lucide="target"></i>岗位目标</button><button class="btn" type="button" id="exposure-ops-ai"><i data-lucide="sparkles"></i>AI实时分析</button></div></div><div class="exposure-ops-role-tabs" id="exposure-ops-role-tabs" role="tablist" aria-label="岗位视角">${['all',...ROLE_ORDER].map((role,index)=>`<button type="button" role="tab" aria-selected="${index===0}" class="${index===0?'active':''}" data-exposure-ops-role="${role}"><i data-lucide="${ROLE_META[role].icon}"></i>${ROLE_META[role].label}</button>`).join('')}</div><div id="exposure-ops-content"></div>`;
    detail.id='exposure-ops-detail';detail.className='exposure-ops-detail';
    [...card.children].filter(child=>child!==header).forEach(child=>detail.appendChild(child));card.append(mode,monthly,detail);document.body.insertAdjacentHTML('beforeend',targetModalMarkup()+weekSettingsModalMarkup()+aiModalMarkup());
    ui.ready=true;bind();setMode('monthly');render();refreshIcons();
  }

  window.DashboardExposureOperations={init,render,open,setMode,setRole,snapshot,roleForChannel,roleOptions,collectAlerts,runAi,openAiPrompt,openAiReport,syncActions,updateActionStatus,calendarWeekRanges,defaultCalendarWeekRanges,customWeekRanges,hasCustomWeekRanges,weekRange,rowWeek,validateWeekRangeDraft};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
