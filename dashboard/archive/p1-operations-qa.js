const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const {VERSION_SELECTOR,assertVersionMatchesSource}=require('./qa-contract');
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

(async()=>{
  const root=path.resolve(__dirname,'..'),pagePath=path.join(root,'index.html'),url=process.env.DASHBOARD_URL||pathToFileURL(pagePath).href;
  const browser=await chromium.launch(),page=await browser.newPage({viewport:{width:1396,height:1046}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});await page.goto(url);await page.waitForSelector('#kpis .kpi');
  const home=await page.evaluate(versionSelector=>({version:document.querySelector(versionSelector)?.textContent.trim(),tiers:[...document.querySelectorAll('[data-kpi-tier]')].map(node=>node.querySelector('.dashboard-kpi-tier-head b')?.textContent.trim()),cards:document.querySelectorAll('#kpis .kpi').length,projects:document.querySelectorAll('.market-project-portfolio').length}),VERSION_SELECTOR);
  assertVersionMatchesSource(home.version,pagePath);
  assert(home.cards===12&&home.tiers.join('|')==='经营结果|漏斗质量|资源与风险','P1首页三层记分卡未完成');
  assert(home.projects===0,'首页仍显示已取消的项目经营模块');

  const targets=await page.evaluate(()=>{const month=eventToday().slice(0,7);state.data.meta.performance_targets=[{id:'QA-P1-TARGET',month,tier1_id:'all',tier2_id:'all',tier3_code:'all',signed_target:10,revenue_target:1000000,valid_rate_target:.4,sign_rate_target:.05,exposure_target:1000000,design_on_time_target:.9}];DashboardTargets.render();const snapshot=DashboardTargets.collect(month,{tier1:'all',tier2:'all',tier3:'all'});return{count:snapshot.metrics.length,keys:snapshot.metrics.map(item=>item.key),validTarget:snapshot.metrics.find(item=>item.key==='valid_rate')?.target,summary:DashboardTargets.summary(month,{tier1:'all',tier2:'all',tier3:'all'}).primary_count,review:DashboardReviews.collect(month,{tier1:'all',tier2:'all',tier3:'all'})};});
  assert(targets.count===10&&targets.validTarget===.4&&targets.summary===2,'P1目标体系或核心达成口径错误');
  assert(['valid_rate','sign_rate','exposure','design_on_time_rate'].every(key=>Object.prototype.hasOwnProperty.call(targets.review.actual,key)),'月度复盘未冻结新增指标');

  const health=await page.evaluate(()=>{const issues=DashboardHealth.collect(state.data);return{modules:[...new Set(issues.map(item=>item.module))],options:[...document.querySelectorAll('#data-health-module option')].map(option=>option.textContent.trim())};});
  assert(['设计','投放','目标','复盘','系统'].every(module=>health.options.includes(module)),'数据健康中心缺少P1模块筛选');

  await page.evaluate(()=>{
    state.data.meta.dashboard_ai_analyses=[];persist=()=>Promise.resolve();eventAiImportTest.writeConfig({protocol:'chat',baseUrl:'https://mock.example/v1',apiKey:'qa-key',model:'qa-model',remember:false});
    window.__EVENT_AI_MOCK_FETCH=async()=>({ok:true,status:200,json:async()=>({choices:[{message:{content:JSON.stringify({summary:'线索100条，签约5个。',highlights:[{title:'线索',metric:'100',unit:'条',tone:'blue',detail:'当前汇总线索100条。'}],risks:[{title:'转化',metric:'5%',unit:'',tone:'amber',detail:'100条线索形成5个签约。'}],actions:[{priority:'高',action:'复盘漏斗',reason:'核对转化损耗'}],report:{overview:'线索100条。',acquisition:'当前渠道汇总。',conversion:'签约5个。',revenue:'使用汇总收入与投入。',risks:'需关注转化。',next_steps:['复盘漏斗']}})}}]})});
  });
  await page.click('#apple-ai-run');await page.waitForFunction(()=>document.querySelector('#apple-ai-status')?.textContent.includes('AI 分析完成'));
  const saved=await page.evaluate(()=>({count:state.data.meta.dashboard_ai_analyses?.length||0,evidence:appleInsightTest.evidenceSummary(),source:document.querySelector('#apple-ai-status')?.textContent.trim()}));
  assert(saved.count===1&&saved.evidence.includes('汇总：')&&!/客户名称|联系人|电话|邮箱/.test(saved.evidence),'首页AI结果未保存或证据摘要越过隐私边界');
  const stale=await page.evaluate(()=>{const row=state.data.activities.find(item=>Number(item.cost_labor)>=0);row.cost_labor=Number(row.cost_labor||0)+1;clearAggCache();appleInsightTest.renderInsights();return{source:document.querySelector('#apple-ai-status')?.textContent.trim(),notice:document.querySelector('#apple-ai-notice')?.textContent.trim()};});
  assert(stale.source==='AI分析已过期'&&stale.notice.includes('重新分析'),'数据变化后未标记历史AI结果过期');

  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(100);const mobile=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth,tiers:document.querySelectorAll('[data-kpi-tier]').length}));
  assert(mobile.width<=mobile.viewport+1&&mobile.tiers===3,'P1首页手机端出现横向溢出');
  await browser.close();assert(!errors.length,`页面错误：${errors.join(' | ')}`);console.log(JSON.stringify({ok:true,version:home.version,home:{tiers:home.tiers,projects:home.projects},targets:{count:targets.count},health:health.modules,saved,stale,mobile},null,2));
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
