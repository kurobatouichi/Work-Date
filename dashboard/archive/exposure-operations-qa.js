const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const {VERSION_SELECTOR,assertVersionMatchesSource}=require('./qa-contract');

const root=path.resolve(__dirname,'..');
const pagePath=path.join(root,'index.html');
const url=process.env.DASHBOARD_URL||pathToFileURL(pagePath).href;
const output=path.join(__dirname,'exposure-operations');
function assert(condition,message){if(!condition)throw new Error(message);}

(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  const report={ok:false,checks:{},screenshots:{}};
  const page=await browser.newPage({viewport:{width:1440,height:1080}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.clear();sessionStorage.clear();});
  await page.goto(url);
  await page.waitForSelector('#exposure-ops-monthly',{state:'attached'});
  await page.evaluate(()=>showView('entry-exp'));
  await page.click('#view-entry-exp [data-entry-view-mode="analysis"]');
  await page.waitForSelector('#exposure-ops-content .exposure-ops-kpi');

  const initial=await page.evaluate(versionSelector=>{
    const api=window.DashboardExposureOperations;
    const value=api.snapshot('2026-06','all');
    const roleTotal=value.role_summaries.reduce((sum,row)=>sum+row.current.reads,0);
    const mappings=['CH-CN-SPH','CH-CN-DY','CH-CN-XHS','CH-CN-WEB','CH-CN-BH','CH-CN-TT','CH-CN-WX','CH-EN-FB','CH-EN-X','CH-EN-TT','CH-EN-QR','CH-EN-YT'].map(id=>[id,api.roleForChannel(state.data.exposure_channels.find(row=>row.id===id))]);
    return {version:document.querySelector(versionSelector)?.textContent.trim(),reads:value.selected.current.reads,roleTotal,records:value.selected.current.records,coverage:value.selected.current.coverage,nullReads:state.data.exposures.filter(row=>row.reads==null).length,roles:value.role_summaries.map(row=>({role:row.role,reads:row.current.reads,posts:row.current.posts,platforms:row.platforms.length})),roleLabels:[...document.querySelectorAll('[data-exposure-ops-role]')].map(node=>node.textContent.trim()),mappings,kpis:document.querySelectorAll('.exposure-ops-kpi').length,mode:document.querySelector('[data-exposure-analysis-mode].active')?.dataset.exposureAnalysisMode,workspace:document.getElementById('view-entry-exp').dataset.entryWorkspaceMode,overflow:document.documentElement.scrollWidth-innerWidth};
  },VERSION_SELECTOR);
  assertVersionMatchesSource(initial.version,pagePath);
  assert(initial.mode==='monthly'&&initial.workspace==='analysis','月度经营没有在曝光分析工作区激活');
  assert(initial.kpis===6&&initial.records>0&&initial.reads===initial.roleTotal,'全部媒体汇总未与三个岗位闭合');
  assert(initial.nullReads>0&&initial.coverage>0&&initial.coverage<1,'曝光缺失值仍被转换为0或完整率失真');
  assert(initial.roles.every(row=>row.platforms>0),'存在没有平台明细的岗位');
  assert(initial.mappings.slice(0,3).every(row=>row[1]==='short_video'),'短视频渠道归属错误');
  assert(initial.mappings.slice(3,7).every(row=>row[1]==='copywriting'),'国内社媒渠道归属错误');
  assert(initial.roleLabels.join('|')==='全部媒体|短视频|国内社媒|海外社媒'&&!initial.roleLabels.includes('文案策划'),'岗位名称未统一更新为国内社媒');
  assert(initial.mappings.slice(7).every(row=>row[1]==='overseas'),'海外社媒渠道归属错误');
  assert(initial.overflow<=1,'桌面端横向溢出');
  report.checks.initial=initial;

  const initialAi=await page.evaluate(()=>({source:document.querySelector('.exposure-ai-source')?.textContent.trim(),headline:document.querySelector('.exposure-ai-card h3')?.textContent.trim(),syncDisabled:document.getElementById('exposure-ops-sync-actions')?.disabled,localRule:document.querySelector('.exposure-ai-card')?.textContent.includes('本地规则')}));
  assert(initialAi.source==='等待分析'&&initialAi.syncDisabled&&!initialAi.localRule,'未调用AI时仍生成了本地规则结论');
  report.checks.initialAi=initialAi;

  await page.selectOption('#exposure-ops-month','2026-06');
  const defaultWeek=await page.evaluate(()=>({value:document.getElementById('exposure-ops-week')?.value,options:[...document.querySelectorAll('#exposure-ops-week option')].map(option=>option.textContent.trim())}));
  assert(defaultWeek.value==='all'&&defaultWeek.options.length===6&&defaultWeek.options[0]==='全部周'&&defaultWeek.options[5].includes('第5周'),'周次筛选默认值或选项不完整');
  await page.selectOption('#exposure-ops-week','2');
  const weekScope=await page.evaluate(()=>{
    const api=DashboardExposureOperations,weekly=api.snapshot('2026-06','all',state.data,'2'),monthly=api.snapshot('2026-06','all',state.data,'all'),range=api.weekRange('2026-06','2');
    const targetFactor=weekly.selected.target&&monthly.selected.target?weekly.selected.target.reads/monthly.selected.target.reads:null;
    return{week:weekly.week,range,records:weekly.selected.current.records,monthlyRecords:monthly.selected.current.records,allRowsMatch:(state.data.exposures||[]).filter(row=>(row.month||String(row.date||'').slice(0,7))==='2026-06'&&api.rowWeek(row)==='2').length>=weekly.selected.current.records,previous:weekly.previous_period,scope:document.getElementById('exp-scope')?.textContent.trim(),card:document.querySelector('.exposure-ai-heading b')?.textContent.trim(),targetFactor};
  });
  assert(weekScope.week==='2'&&weekScope.range.start==='2026-06-08'&&weekScope.range.end==='2026-06-14'&&weekScope.records>0&&weekScope.records<weekScope.monthlyRecords&&weekScope.allRowsMatch,'第2周没有按月内8日至14日过滤曝光数据');
  assert(weekScope.previous.start==='2026-05-04'&&weekScope.previous.end==='2026-05-10'&&weekScope.scope.includes('第2周')&&weekScope.card==='AI周度经营判断','周度对比范围或界面状态没有同步');
  if(weekScope.targetFactor!=null)assert(Math.abs(weekScope.targetFactor-7/30)<.0001,'周度目标没有按所占天数折算');
  report.checks.weekScope={defaultWeek,selected:weekScope};
  await page.selectOption('#exposure-ops-week','all');

  await page.evaluate(()=>{
    [['QA-WEEK-AUG-01','2026-08-01'],['QA-WEEK-AUG-05','2026-08-05'],['QA-WEEK-AUG-06','2026-08-06'],['QA-WEEK-AUG-13','2026-08-13'],['QA-WEEK-AUG-31','2026-08-31']].forEach(([id,date])=>state.data.exposures.push({id,date,month:'2026-08',channel_id:'CH-CN-SPH',region:'国内',type:'视频',posts:1,reads:1,interactions:0,follower_gain:0}));
    DashboardExposureOperations.render();
  });
  await page.selectOption('#exposure-ops-month','2026-08');
  const augustWeeks=await page.evaluate(()=>({
    options:[...document.querySelectorAll('#exposure-ops-week option')].map(option=>({value:option.value,label:option.textContent.trim()})),
    ranges:DashboardExposureOperations.calendarWeekRanges('2026-08'),
    first:DashboardExposureOperations.rowWeek({date:'2026-08-01'}),
    sunday:DashboardExposureOperations.rowWeek({date:'2026-08-02'}),
    monday:DashboardExposureOperations.rowWeek({date:'2026-08-03'}),
    last:DashboardExposureOperations.rowWeek({date:'2026-08-31'})
  }));
  assert(augustWeeks.options.length===7&&augustWeeks.options[1].label==='第1周 · 08/01–08/02'&&augustWeeks.options[6].label==='第6周 · 08/31–08/31','2026年8月没有按周一至周日生成6个自然周');
  assert(augustWeeks.ranges[1].start==='2026-08-03'&&augustWeeks.ranges[1].end==='2026-08-09'&&augustWeeks.first==='1'&&augustWeeks.sunday==='1'&&augustWeeks.monday==='2'&&augustWeeks.last==='6','月初月末或周一边界归属错误');
  report.checks.calendarWeeks=augustWeeks;

  await page.click('#exposure-ops-week-settings');
  await page.waitForSelector('#exposure-week-modal.show');
  const defaultEditor=await page.evaluate(()=>({month:document.getElementById('exposure-week-month')?.value,rows:document.querySelectorAll('[data-exposure-week-row]').length,status:document.getElementById('exposure-week-status')?.textContent.trim()}));
  assert(defaultEditor.month==='2026-08'&&defaultEditor.rows===6&&defaultEditor.status.includes('默认自然周'),'周周期设置没有载入当前月份默认自然周');
  while(await page.locator('[data-exposure-week-row]').count()>4)await page.locator('[data-exposure-week-remove]').last().click();
  const customRanges=[['2026-08-01','2026-08-05'],['2026-08-06','2026-08-12'],['2026-08-13','2026-08-20'],['2026-08-21','2026-08-31']];
  for(let index=0;index<customRanges.length;index++){
    const row=page.locator('[data-exposure-week-row]').nth(index);
    await row.locator('[data-exposure-week-start]').fill(customRanges[index][0]);
    await row.locator('[data-exposure-week-end]').fill(customRanges[index][1]);
  }
  report.screenshots.weekSettingsDesktop=path.join(output,'week-settings-desktop.png');
  await page.screenshot({path:report.screenshots.weekSettingsDesktop,fullPage:false});
  await page.click('#exposure-week-save');
  await page.waitForFunction(()=>!document.getElementById('exposure-week-modal').classList.contains('show'));
  const customWeekState=await page.evaluate(()=>({
    options:[...document.querySelectorAll('#exposure-ops-week option')].map(option=>option.textContent.trim()),
    ranges:DashboardExposureOperations.calendarWeekRanges('2026-08'),
    stored:state.data.meta.exposure_week_ranges?.['2026-08'],
    assignments:['2026-08-01','2026-08-05','2026-08-06','2026-08-12','2026-08-13','2026-08-20','2026-08-21','2026-08-31'].map(date=>DashboardExposureOperations.rowWeek({date})),
    period:DashboardExposureOperations.snapshot('2026-08','all',state.data,'2').period
  }));
  assert(customWeekState.options.length===5&&customWeekState.options[1]==='第1周 · 08/01–08/05'&&customWeekState.options[4]==='第4周 · 08/21–08/31','自定义周周期没有更新周次下拉框');
  assert(customWeekState.stored.length===4&&customWeekState.ranges[1].start==='2026-08-06'&&customWeekState.ranges[1].end==='2026-08-12'&&customWeekState.assignments.join('|')==='1|1|2|2|3|3|4|4','自定义周周期没有保存或日期归属错误');
  assert(customWeekState.period.start==='2026-08-06'&&customWeekState.period.end==='2026-08-12'&&customWeekState.period.days===7,'周度快照没有使用自定义日期范围');
  await page.click('#exposure-ops-week-settings');
  const reopened=await page.evaluate(()=>({rows:document.querySelectorAll('[data-exposure-week-row]').length,status:document.getElementById('exposure-week-status')?.textContent.trim(),first:document.querySelector('[data-exposure-week-start]')?.value,last:[...document.querySelectorAll('[data-exposure-week-end]')].at(-1)?.value}));
  assert(reopened.rows===4&&reopened.status.includes('自定义周期')&&reopened.first==='2026-08-01'&&reopened.last==='2026-08-31','重新打开后没有保留已保存的自定义周期');
  await page.locator('[data-exposure-week-row]').nth(1).locator('[data-exposure-week-start]').fill('2026-08-05');
  await page.click('#exposure-week-save');
  const overlap=await page.evaluate(()=>({open:document.getElementById('exposure-week-modal')?.classList.contains('show'),error:document.getElementById('exposure-week-error')?.textContent.trim(),hidden:document.getElementById('exposure-week-error')?.hidden}));
  assert(overlap.open&&!overlap.hidden&&overlap.error.includes('日期重叠'),'重叠周周期没有被明确拦截');
  await page.click('#exposure-week-cancel');
  await page.click('#exposure-ops-week-settings');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#exposure-week-reset');
  await page.waitForFunction(()=>!DashboardExposureOperations.hasCustomWeekRanges('2026-08'));
  const resetWeeks=await page.evaluate(()=>({ranges:DashboardExposureOperations.calendarWeekRanges('2026-08'),stored:state.data.meta.exposure_week_ranges?.['2026-08'],rows:document.querySelectorAll('[data-exposure-week-row]').length,status:document.getElementById('exposure-week-status')?.textContent.trim()}));
  assert(resetWeeks.ranges.length===6&&!resetWeeks.stored&&resetWeeks.rows===6&&resetWeeks.status.includes('默认自然周'),'恢复默认自然周没有清除自定义设置');
  await page.click('#exposure-week-close');
  report.checks.customWeekRanges={defaultEditor,customWeekState,reopened,overlap,resetWeeks};
  await page.evaluate(()=>{state.data.exposures=state.data.exposures.filter(row=>!String(row.id||'').startsWith('QA-WEEK-AUG-'));DashboardExposureOperations.render();});
  await page.selectOption('#exposure-ops-month','2026-06');

  await page.click('[data-exposure-analysis-mode="detail"]');
  await page.click('#ef-channel-trigger');
  await page.click('[data-exposure-channel="CH-CN-SPH"]');
  await page.click('[data-exposure-channel="CH-CN-DY"]');
  const channelMulti=await page.evaluate(()=>{
    const ids=selectedExposureChannelIds();
    const rows=filteredExposures();
    const expected=exposureKpis(rows).reads;
    const shown=Number((document.querySelector('#exp-kpis .exp-kpi .val')?.textContent||'0').replace(/,/g,''));
    const selected=[...document.querySelectorAll('[data-exposure-channel][aria-selected="true"]')].map(node=>node.dataset.exposureChannel);
    const scoped=[...exposureBaseCompareRows(),...exposureScopeRows({useWeek:false})].every(row=>ids.includes(row.channel_id));
    return {ids,summary:document.getElementById('ef-channel-summary')?.textContent.trim(),hidden:document.getElementById('ef-channel')?.value,selected,rows:rows.length,allMatched:rows.every(row=>ids.includes(row.channel_id)),scoped,expected,shown,scope:document.getElementById('exp-scope')?.textContent.trim(),menuOpen:!document.getElementById('ef-channel-menu')?.hidden};
  });
  assert(channelMulti.ids.join('|')==='CH-CN-SPH|CH-CN-DY'&&channelMulti.summary==='视频号、抖音'&&channelMulti.hidden==='multi','媒体渠道多选状态或摘要错误');
  assert(channelMulti.selected.length===2&&channelMulti.allMatched&&channelMulti.scoped&&channelMulti.expected===channelMulti.shown&&channelMulti.scope.includes('视频号、抖音')&&channelMulti.menuOpen,'媒体渠道多选没有统一应用到曝光分析');
  report.screenshots.channelMultiDesktop=path.join(output,'channel-multi-desktop.png');
  await page.screenshot({path:report.screenshots.channelMultiDesktop,fullPage:false});
  await page.click('[data-exposure-channel-all]');
  const channelAll=await page.evaluate(()=>({ids:selectedExposureChannelIds(),summary:document.getElementById('ef-channel-summary')?.textContent.trim(),hidden:document.getElementById('ef-channel')?.value,allSelected:document.querySelector('[data-exposure-channel-all]')?.getAttribute('aria-selected'),menuHidden:document.getElementById('ef-channel-menu')?.hidden}));
  assert(channelAll.ids.length===0&&channelAll.summary==='全部渠道'&&channelAll.hidden==='all'&&channelAll.allSelected==='true'&&channelAll.menuHidden,'全部渠道没有正确清空多选筛选');
  report.checks.channelMulti={selected:channelMulti,cleared:channelAll};
  await page.evaluate(()=>document.querySelector('[data-exposure-analysis-mode="monthly"]')?.click());

  await page.evaluate(()=>showView('channels'));
  await page.click('[data-channel-workspace="media"]');
  await page.click('[data-exp-region-toggle="domestic"]');
  await page.click('[data-exp-select="CH-CN-XHS"]');
  await page.waitForSelector('[data-exp-ch-role="CH-CN-XHS"]');
  await page.selectOption('[data-exp-ch-role="CH-CN-XHS"]','copywriting');
  await page.waitForTimeout(260);
  const roleOverride=await page.evaluate(()=>{const channel=state.data.exposure_channels.find(row=>row.id==='CH-CN-XHS');return{saved:channel.ops_role,resolved:DashboardExposureOperations.roleForChannel(channel)};});
  assert(roleOverride.saved==='copywriting'&&roleOverride.resolved==='copywriting','媒体渠道岗位归属没有保存或覆盖默认映射');
  await page.selectOption('[data-exp-ch-role="CH-CN-XHS"]','short_video');
  await page.waitForTimeout(260);
  report.checks.roleOverride=roleOverride;
  await page.evaluate(()=>showView('entry-exp'));
  await page.click('#view-entry-exp [data-entry-view-mode="analysis"]');

  await page.click('[data-exposure-ops-role="short_video"]');
  const shortVideo=await page.evaluate(()=>{const value=DashboardExposureOperations.snapshot('2026-06','short_video');return{active:document.querySelector('[data-exposure-ops-role].active')?.dataset.exposureOpsRole,reads:value.selected.current.reads,platforms:value.selected.platforms.map(row=>({name:row.name,delta:row.delta?.reads,previous:row.previous?.reads})),table:[...document.querySelectorAll('.exposure-ops-table-scroll tbody tr')].map(row=>row.textContent)};});
  assert(shortVideo.active==='short_video'&&shortVideo.reads>0&&shortVideo.platforms.length===3,'短视频岗位切换或平台汇总错误');
  assert(shortVideo.platforms.every(row=>row.previous>0&&typeof row.delta==='number')&&!shortVideo.table.some(row=>row.includes('无上月记录')),'岗位平台环比未按同一渠道计算');
  report.checks.shortVideo=shortVideo;

  await page.click('#exposure-ops-targets');
  await page.fill('#exposure-target-month','2026-06');
  const targetValues={short_video:300000,copywriting:120000,overseas:180000};
  for(const [role,value] of Object.entries(targetValues)){
    await page.fill(`[data-exposure-target-role="${role}"][data-exposure-target-key="reads"]`,String(value));
    await page.fill(`[data-exposure-target-role="${role}"][data-exposure-target-key="posts"]`,'20');
    await page.fill(`[data-exposure-target-role="${role}"][data-exposure-target-key="interactions"]`,'100');
    await page.fill(`[data-exposure-target-role="${role}"][data-exposure-target-key="follower_gain"]`,'30');
  }
  await page.click('#exposure-target-save');
  await page.waitForFunction(()=>!document.getElementById('exposure-target-modal').classList.contains('show'));
  await page.click('#exposure-ops-targets');
  await page.click('#exposure-target-save');
  const targets=await page.evaluate(()=>({rows:state.data.meta.exposure_targets.filter(row=>row.month==='2026-06').length,total:DashboardExposureOperations.snapshot('2026-06','all').selected.target.reads}));
  assert(targets.rows===3&&targets.total===600000,'岗位目标未按月份和岗位去重或总目标汇总错误');
  report.checks.targets=targets;

  await page.evaluate(()=>{
    window.__EXPOSURE_AI_REQUEST=null;
    window.eventAiImportTest.writeConfig({baseUrl:'https://qa.invalid/v1',apiKey:'qa-key',dashboardModel:'qa-dashboard-model',dashboardFallbackModel:'',exposureModel:'qa-exposure-model',exposureFallbackModel:'',exposureDepth:'deep',exposureFocus:'重点关注国内社媒平台效率',eventModel:'qa-event-model',availableModels:['qa-dashboard-model','qa-exposure-model','qa-event-model'],remember:false});
    window.__EVENT_AI_MOCK_FETCH=async(url,options)=>{window.__EXPOSURE_AI_REQUEST={url,body:JSON.parse(options.body)};return{ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({headline:'短视频保持领先，海外社媒需提升互动效率',summary:'仅依据月度岗位汇总数据生成。',highlights:['短视频曝光贡献最高'],risks:['海外社媒互动效率偏低'],actions:[{role:'short_video',role_label:'短视频',platform:'视频号',action:'复用高曝光选题结构',metric:'单篇曝光',target:'提升10%',deadline:'2026-07-31',priority:'medium'},{role:'copywriting',role_label:'国内社媒',platform:'今日头条',action:'增加高效主题发布频次',metric:'总曝光',target:'提升8%',deadline:'2026-07-31',priority:'medium'},{role:'overseas',role_label:'海外社媒',platform:'Facebook',action:'优化互动引导和发布时间',metric:'互动率',target:'提升0.2个百分点',deadline:'2026-07-31',priority:'high'}],data_warnings:['不同平台曝光口径可能不同']})}}]})};};
  });
  await page.click('#exposure-ops-ai');
  await page.waitForTimeout(220);
  const promptModal=await page.evaluate(()=>({open:document.getElementById('exposure-ai-prompt-modal')?.classList.contains('show'),value:document.getElementById('exposure-ai-prompt-input')?.value,scope:document.getElementById('exposure-ai-prompt-scope')?.textContent.trim()}));
  assert(promptModal.open&&promptModal.value==='重点关注国内社媒平台效率'&&promptModal.scope.includes('短视频'),'AI实时分析没有先打开当前范围的提示词编辑窗口');
  await page.fill('#exposure-ai-prompt-input','重点分析短视频发布效率，并给出平台级下月动作');
  report.screenshots.aiPrompt=path.join(output,'desktop-ai-prompt.png');
  await page.screenshot({path:report.screenshots.aiPrompt,fullPage:false});
  await page.click('#exposure-ai-prompt-run');
  await page.waitForFunction(()=>document.querySelector('.exposure-ai-source')?.textContent.includes('AI实时分析'));
  const ai=await page.evaluate(()=>{const request=window.__EXPOSURE_AI_REQUEST,body=JSON.stringify(request.body),user=request.body.messages[1].content,saved=state.data.meta.exposure_ai_analyses||[],config=window.eventAiImportTest.readConfig('exposure');return{model:request.body.model,configuredModel:config.model,hasGuardrails:body.includes('禁止补造数字')&&body.includes('数据完整率低于80%'),hasDepth:body.includes('完整分析岗位贡献'),hasFocus:body.includes('重点分析短视频发布效率，并给出平台级下月动作'),onlyAggregate:user.includes('role_summaries')&&user.includes('source_note'),leaksSensitive:/customer_name|contact_name|phone|email|客户名称|联系人明细/.test(user),source:document.querySelector('.exposure-ai-source')?.textContent.trim(),saved:saved.filter(row=>row.month==='2026-06'&&row.role==='short_video').length,cardText:document.querySelector('.exposure-ai-card')?.textContent.trim(),cardClickable:document.querySelector('.exposure-ai-card')?.getAttribute('role')};});
  assert(ai.model==='qa-exposure-model'&&ai.configuredModel==='qa-exposure-model'&&ai.hasGuardrails&&ai.hasDepth&&ai.hasFocus&&ai.onlyAggregate&&!ai.leaksSensitive&&ai.source==='AI实时分析'&&ai.saved===1,'品牌曝光独立AI模型、深度重点、提示词规范、最近结果或隐私边界不符合要求');
  assert(ai.cardClickable==='button'&&ai.cardText.includes('查看详细分析报告')&&!ai.cardText.includes('短视频曝光贡献最高')&&!ai.cardText.includes('不同平台曝光口径可能不同'),'AI概要卡没有保持精简或不能打开详细报告');
  report.checks.ai=ai;

  await page.click('[data-exposure-ai-report]');
  await page.waitForTimeout(220);
  const detailReport=await page.evaluate(()=>({open:document.getElementById('exposure-ai-report-modal')?.classList.contains('show'),headline:document.querySelector('.exposure-ai-report-lead h2')?.textContent.trim(),sections:[...document.querySelectorAll('.exposure-ai-report-section h3')].map(node=>node.textContent.trim()),actions:document.querySelectorAll('.exposure-ai-report-actions>div:not(.exposure-ai-report-title)').length,prompt:document.querySelector('.exposure-ai-report-prompt p')?.textContent.trim(),meta:document.getElementById('exposure-ai-report-meta')?.textContent.trim()}));
  assert(detailReport.open&&detailReport.headline.includes('短视频保持领先')&&detailReport.sections.join('|')==='经营亮点|风险与异常|数据警告'&&detailReport.actions===3&&detailReport.prompt.includes('重点分析短视频发布效率')&&detailReport.meta.includes('qa-exposure-model'),'AI详细报告内容、分析提示词或模型信息不完整');
  report.screenshots.aiReport=path.join(output,'desktop-ai-report.png');
  await page.screenshot({path:report.screenshots.aiReport,fullPage:false});
  await page.click('#exposure-ai-report-close');
  report.checks.detailReport=detailReport;

  const savedFallback=await page.evaluate(()=>{const target=state.data.meta.exposure_targets.find(row=>row.month==='2026-06'&&row.role==='short_video');target.reads+=1;DashboardExposureOperations.render();return{source:document.querySelector('.exposure-ai-source')?.textContent.trim(),headline:document.querySelector('.exposure-ai-card h3')?.textContent.trim(),syncDisabled:document.getElementById('exposure-ops-sync-actions')?.disabled};});
  assert(savedFallback.source==='最近一次AI分析'&&savedFallback.headline.includes('短视频保持领先')&&!savedFallback.syncDisabled,'数据签名变化后没有回显最近一次AI分析');
  report.checks.savedFallback=savedFallback;

  await page.waitForTimeout(60);
  const buttonAlignment=await page.evaluate(()=>['exposure-ops-targets','exposure-ops-sync-actions'].map(id=>{const button=document.getElementById(id),style=getComputedStyle(button),icon=button.querySelector('svg')?.getBoundingClientRect();return{id,display:style.display,alignItems:style.alignItems,iconWidth:icon?.width,iconHeight:icon?.height};}));
  assert(buttonAlignment.every(row=>row.display.includes('flex')&&row.alignItems==='center'&&row.iconWidth<=15.5&&row.iconHeight<=15.5),'岗位目标或同步行动按钮图文未对齐');
  report.checks.buttonAlignment=buttonAlignment;

  await page.click('#exposure-ops-sync-actions');
  await page.evaluate(()=>DashboardExposureOperations.syncActions());
  const actions=await page.evaluate(()=>({saved:state.data.meta.exposure_actions.length,unique:new Set(state.data.meta.exposure_actions.map(row=>row.key)).size,center:DashboardActions.collect(state.data).filter(row=>row.type==='exposure-action').length}));
  assert(actions.saved===3&&actions.unique===3&&actions.center===3,'品牌曝光行动未去重或未进入行动中心');
  report.checks.actions=actions;

  await page.click('[data-exposure-ops-role="all"]');
  await page.click('#exposure-ops-ai');
  await page.click('#exposure-ai-prompt-run');
  await page.waitForFunction(()=>document.querySelector('.exposure-ai-source')?.textContent.includes('AI实时分析'));
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.evaluate(()=>document.getElementById('toast')?.classList.remove('show'));
  await page.waitForTimeout(280);
  report.screenshots.desktop=path.join(output,'desktop.png');
  await page.screenshot({path:report.screenshots.desktop,fullPage:false});
  await page.setViewportSize({width:1024,height:1024});
  await page.waitForTimeout(160);
  report.screenshots.design=path.join(output,'design-1024.png');
  await page.screenshot({path:report.screenshots.design,fullPage:false});

  const mobile=await browser.newPage({viewport:{width:390,height:844}});
  const mobileErrors=[];
  mobile.on('pageerror',error=>mobileErrors.push(error.message));
  mobile.on('console',message=>{if(message.type()==='error')mobileErrors.push(message.text());});
  await mobile.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.clear();sessionStorage.clear();});
  await mobile.goto(url);await mobile.waitForSelector('#exposure-ops-monthly',{state:'attached'});await mobile.evaluate(()=>showView('entry-exp'));await mobile.click('#view-entry-exp [data-entry-view-mode="analysis"]');await mobile.waitForSelector('.exposure-ops-kpi');await mobile.waitForTimeout(280);
  const mobileState=await mobile.evaluate(()=>({overflow:document.documentElement.scrollWidth-innerWidth,mode:document.querySelector('[data-exposure-analysis-mode].active')?.dataset.exposureAnalysisMode,roleTabs:document.querySelectorAll('[data-exposure-ops-role]').length,visibleKpis:[...document.querySelectorAll('.exposure-ops-kpi')].filter(node=>node.offsetParent).length}));
  assert(mobileState.overflow<=1&&mobileState.mode==='monthly'&&mobileState.roleTabs===4&&mobileState.visibleKpis===6,'手机端月度经营布局或显示状态错误');
  await mobile.click('#exposure-ops-week-settings');await mobile.waitForTimeout(180);
  const mobileWeekModal=await mobile.evaluate(()=>{const modal=document.querySelector('#exposure-week-modal .modal')?.getBoundingClientRect(),rows=[...document.querySelectorAll('[data-exposure-week-row]')].map(row=>row.getBoundingClientRect()),dateWidths=[...document.querySelectorAll('#exposure-week-rows input[type="date"]')].map(input=>input.getBoundingClientRect().width);return{open:document.getElementById('exposure-week-modal')?.classList.contains('show'),width:modal?.width,height:modal?.height,overflow:document.documentElement.scrollWidth-innerWidth,rowsWithin:rows.every(row=>row.left>=0&&row.right<=innerWidth+1),minDateWidth:Math.min(...dateWidths)};});
  assert(mobileWeekModal.open&&Math.round(mobileWeekModal.width)===390&&Math.round(mobileWeekModal.height)===844&&mobileWeekModal.overflow<=1&&mobileWeekModal.rowsWithin&&mobileWeekModal.minDateWidth>=130,`手机端周周期设置尺寸、日期可见性或边界错误：${JSON.stringify(mobileWeekModal)}`);
  report.screenshots.mobileWeekSettings=path.join(output,'mobile-week-settings.png');await mobile.screenshot({path:report.screenshots.mobileWeekSettings,fullPage:false});await mobile.click('#exposure-week-close');
  await mobile.click('[data-exposure-analysis-mode="detail"]');await mobile.click('#ef-channel-trigger');await mobile.click('[data-exposure-channel="CH-CN-SPH"]');await mobile.click('[data-exposure-channel="CH-CN-DY"]');
  const mobileMulti=await mobile.evaluate(()=>{const menu=document.getElementById('ef-channel-menu')?.getBoundingClientRect();return{overflow:document.documentElement.scrollWidth-innerWidth,summary:document.getElementById('ef-channel-summary')?.textContent.trim(),selected:selectedExposureChannelIds(),menuLeft:menu?.left,menuRight:menu?.right,width:innerWidth};});
  assert(mobileMulti.overflow<=1&&mobileMulti.summary==='视频号、抖音'&&mobileMulti.selected.length===2&&mobileMulti.menuLeft>=0&&mobileMulti.menuRight<=mobileMulti.width+1,'手机端渠道多选菜单越界或状态错误');
  report.screenshots.channelMultiMobile=path.join(output,'channel-multi-mobile.png');
  await mobile.screenshot({path:report.screenshots.channelMultiMobile,fullPage:false});
  await mobile.click('[data-exposure-channel-all]');await mobile.click('[data-exposure-analysis-mode="monthly"]');
  report.screenshots.mobile=path.join(output,'mobile.png');
  await mobile.screenshot({path:report.screenshots.mobile,fullPage:false});
  await mobile.evaluate(()=>{window.eventAiImportTest.writeConfig({baseUrl:'https://qa.invalid/v1',apiKey:'qa-key',dashboardModel:'qa-dashboard-model',exposureModel:'qa-exposure-model',eventModel:'qa-event-model',exposureFocus:'重点分析移动端内容效率',availableModels:['qa-dashboard-model','qa-exposure-model','qa-event-model'],remember:false});});
  await mobile.click('#exposure-ops-ai');await mobile.waitForTimeout(220);
  const mobilePrompt=await mobile.evaluate(()=>{const modal=document.querySelector('#exposure-ai-prompt-modal .modal')?.getBoundingClientRect();return{open:document.getElementById('exposure-ai-prompt-modal')?.classList.contains('show'),value:document.getElementById('exposure-ai-prompt-input')?.value,width:modal?.width,height:modal?.height,overflow:document.documentElement.scrollWidth-innerWidth};});
  assert(mobilePrompt.open&&mobilePrompt.value==='重点分析移动端内容效率'&&Math.round(mobilePrompt.width)===390&&Math.round(mobilePrompt.height)===844&&mobilePrompt.overflow<=1,`手机端AI提示词窗口尺寸、默认值或边界错误：${JSON.stringify(mobilePrompt)}`);
  report.screenshots.mobileAiPrompt=path.join(output,'mobile-ai-prompt.png');await mobile.screenshot({path:report.screenshots.mobileAiPrompt,fullPage:false});await mobile.click('#exposure-ai-prompt-close');
  await mobile.evaluate(()=>{state.data.meta=state.data.meta||{};state.data.meta.exposure_ai_analyses=[{id:'EAI-mobile',key:'2026-06|all',month:'2026-06',role:'all',generated_at:'2026-07-22T05:00:00.000Z',result:{headline:'全媒体曝光结构需要优化',summary:'短视频贡献稳定，国内社媒与海外社媒需要提升发布效率。',highlights:['短视频贡献稳定'],risks:['国内社媒发布不足'],data_warnings:['平台口径存在差异'],actions:[{role:'copywriting',role_label:'国内社媒',platform:'微信公众号',action:'提高重点选题发布频次',metric:'发布量',target:'提升20%',deadline:'2026-07-31',priority:'medium'}],_meta:{source:'ai',model:'qa-exposure-model',prompt:'重点分析移动端内容效率',generated_at:'2026-07-22T05:00:00.000Z'}}}];DashboardExposureOperations.render();});
  await mobile.click('[data-exposure-ai-report]');await mobile.waitForTimeout(220);
  const mobileReport=await mobile.evaluate(()=>{const modal=document.querySelector('#exposure-ai-report-modal .modal')?.getBoundingClientRect();return{open:document.getElementById('exposure-ai-report-modal')?.classList.contains('show'),width:modal?.width,height:modal?.height,overflow:document.documentElement.scrollWidth-innerWidth,headline:document.querySelector('.exposure-ai-report-lead h2')?.textContent.trim()};});
  assert(mobileReport.open&&Math.round(mobileReport.width)===390&&Math.round(mobileReport.height)===844&&mobileReport.overflow<=1&&mobileReport.headline.includes('全媒体曝光结构'),`手机端AI详细报告尺寸、内容或边界错误：${JSON.stringify(mobileReport)}`);
  report.screenshots.mobileAiReport=path.join(output,'mobile-ai-report.png');await mobile.screenshot({path:report.screenshots.mobileAiReport,fullPage:false});await mobile.click('#exposure-ai-report-close');
  report.checks.mobile={...mobileState,weekModal:mobileWeekModal};
  report.checks.mobileMulti=mobileMulti;
  report.checks.mobileAi={prompt:mobilePrompt,report:mobileReport};
  report.errors=[...errors,...mobileErrors];
  assert(report.errors.length===0,`浏览器错误：${report.errors.join(' | ')}`);
  report.ok=true;
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
  console.log(JSON.stringify(report,null,2));
})().catch(error=>{console.error(error);process.exit(1);});
