const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const root=path.resolve(__dirname,'..');
const url=process.env.DASHBOARD_URL||pathToFileURL(path.join(root,'index.html')).href;
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

(async()=>{
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  await page.goto(url);
  await page.waitForSelector('#performance-review-open',{state:'attached'});
  await page.evaluate(()=>{
    eventToday=()=> '2026-07-20';
    persist=()=>Promise.resolve();
    state.data.meta.performance_reviews=[];
    DashboardReviews.render();
    window.__reviewAiRequests=[];
    eventAiImportTest.readConfig=()=>({baseUrl:'https://mock.example/v1',apiKey:'QA-SECRET',model:'qa-review-model',fallbackModel:'',dashboardFocus:'经营结果'});
    eventAiImportTest.requestModelJson=async(config,path,makeOptions)=>{
      const options=makeOptions(config.model),body=JSON.parse(options.body),system=body.messages[0].content,user=body.messages[1].content;
      window.__reviewAiRequests.push({path,body});
      if(system.includes('本次为“优化文案”')&&user.includes('目标字段：核心结论'))return {conclusion:'优化后的核心结论：营业额与线索目标表现需结合汇总数据判断。'};
      if(user.includes('目标字段：下月动作'))return {actions:'AI更新后的动作文本，不应覆盖已拆分行动项。'};
      return {conclusion:'本月经营结果已按目标达成率完成复盘。',reasons:'现有数据无法确认具体原因。',actions:'复核重点渠道的线索质量\n核对费用与营业额变化'};
    };
  });

  await page.click('[data-operations-open="performance-review-open"]');
  await page.waitForSelector('#performance-review-modal.show');
  await page.fill('#review-month','2026-06');
  const structure=await page.evaluate(()=>({
    aiButtons:document.querySelectorAll('[data-review-ai-mode="analysis"]').length,
    polishButtons:document.querySelectorAll('[data-review-ai-mode="polish"]').length,
    fields:[...document.querySelectorAll('[data-review-ai-field]')].map(button=>button.dataset.reviewAiField),
    footer:[...document.querySelectorAll('.review-editor-actions button')].map(button=>button.textContent.trim())
  }));
  assert(structure.aiButtons===3&&structure.polishButtons===3,'三个复盘字段没有同时提供AI分析和优化文案');
  assert(['conclusion','reasons','actions'].every(field=>structure.fields.filter(value=>value===field).length===2),'字段级AI按钮映射不完整');
  assert(structure.footer.includes('AI分析复盘')&&structure.footer.includes('规则草稿'),'底部AI分析或规则草稿入口缺失');

  await page.click('#review-ai-generate');
  await page.waitForFunction(()=>document.getElementById('review-ai-status')?.classList.contains('ready'));
  const full=await page.evaluate(()=>({
    conclusion:document.getElementById('review-conclusion').value,
    reasons:document.getElementById('review-reasons').value,
    actions:document.getElementById('review-actions').value,
    actionRows:[...document.querySelectorAll('.review-action-row .review-action-title')].map(input=>input.value),
    request:window.__reviewAiRequests[0],
    status:document.getElementById('review-ai-status').textContent
  }));
  assert(full.conclusion.includes('本月经营结果')&&full.reasons==='现有数据无法确认具体原因。','整份AI分析没有回填核心结论或偏差原因');
  assert(full.actionRows.length===2&&full.actionRows[0]==='复核重点渠道的线索质量','AI下月动作没有在空行动区自动拆分');
  assert(full.request.path==='/chat/completions'&&full.request.body.model==='qa-review-model','复盘AI没有复用首页分析模型');
  const sent=JSON.stringify(full.request.body),userMessage=full.request.body.messages[1].content,systemMessage=full.request.body.messages[0].content;
  assert(sent.includes('response_format')&&userMessage.includes('metrics')&&userMessage.includes('top_channels'),'AI请求没有使用结构化汇总快照');
  assert(systemMessage.includes('禁止补造数字')&&systemMessage.includes('不得把相关性写成因果')&&systemMessage.includes('严格只返回JSON'),'AI真实性和JSON约束不完整');
  assert(!/customer_name|contact_name|phone|email|客户名称|联系人明细|QA-SECRET/.test(userMessage),'AI请求正文包含密钥或客户联系明细');

  await page.click('#review-ai-actions');
  await page.waitForFunction(()=>document.getElementById('review-actions')?.value.includes('AI更新后的动作文本'));
  const actionProtection=await page.evaluate(()=>({text:document.getElementById('review-actions').value,rows:[...document.querySelectorAll('.review-action-row .review-action-title')].map(input=>input.value)}));
  assert(actionProtection.rows.length===2&&actionProtection.rows[0]==='复核重点渠道的线索质量','字段级AI分析覆盖了已有结构化行动项');

  await page.fill('#review-reasons','');
  const beforeEmpty=await page.evaluate(()=>window.__reviewAiRequests.length);
  await page.click('#review-polish-reasons');
  await page.waitForTimeout(80);
  const emptyPolish=await page.evaluate(()=>({requests:window.__reviewAiRequests.length,toast:document.getElementById('toast')?.textContent}));
  assert(emptyPolish.requests===beforeEmpty&&emptyPolish.toast.includes('请先填写偏差原因'),'空内容仍触发了AI文案优化');

  await page.click('#review-polish-conclusion');
  await page.waitForFunction(()=>document.getElementById('review-conclusion')?.value.includes('优化后的核心结论'));
  const polish=await page.evaluate(()=>({
    conclusion:document.getElementById('review-conclusion').value,
    request:window.__reviewAiRequests.at(-1),
    status:document.getElementById('review-ai-status').textContent
  }));
  assert(polish.conclusion.includes('优化后的核心结论')&&polish.request.body.messages[0].content.includes('不得新增任何结论'),'优化模式没有保持只润色约束');

  await page.fill('#review-reasons','现有数据无法确认具体原因。');
  await page.click('#review-polish-conclusion');
  await page.waitForFunction(()=>document.getElementById('review-ai-status')?.textContent.includes('保存后生效'));
  await page.click('#review-save');
  await page.waitForTimeout(100);
  const saved=await page.evaluate(()=>{
    const item=DashboardReviews.findReview('2026-06',{tier1:'all',tier2:'all',tier3:'all'});
    return {aiMeta:item?.ai_meta,conclusion:item?.conclusion,actionRows:item?.action_items?.length};
  });
  assert(saved.aiMeta?.mode==='polish'&&saved.aiMeta.fields?.[0]==='conclusion'&&saved.aiMeta.generated_at,'AI生成来源没有随用户保存复盘');
  assert(saved.conclusion.includes('优化后的核心结论')&&saved.actionRows===2,'AI结果或既有行动项没有正确保存');

  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>DashboardReviews.open('2026-06'));
  await page.waitForSelector('#performance-review-modal.show');
  await page.locator('#review-copy').scrollIntoViewIfNeeded();
  const mobile=await page.evaluate(()=>{
    const body=document.querySelector('#performance-review-modal .modal-body'),copy=document.getElementById('review-copy').getBoundingClientRect();
    return {documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,bodyScrollWidth:body.scrollWidth,bodyClientWidth:body.clientWidth,copyLeft:copy.left,copyRight:copy.right,buttons:[...document.querySelectorAll('.review-copy-tools')].every(row=>row.scrollWidth<=row.clientWidth+1)};
  });
  assert(mobile.documentWidth<=mobile.viewportWidth+1&&mobile.bodyScrollWidth<=mobile.bodyClientWidth+1,'手机端AI复盘弹窗发生横向溢出');
  assert(mobile.copyLeft>=-1&&mobile.copyRight<=mobile.viewportWidth+1&&mobile.buttons,'手机端字段级AI按钮越出复盘编辑区');

  await browser.close();
  assert(!errors.length,`运行错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,structure,requests:await Promise.resolve(4),saved,mobile,errors},null,2));
})().catch(error=>{console.error(error);process.exit(1);});
