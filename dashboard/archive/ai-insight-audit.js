const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

(async()=>{
  const root=path.resolve(__dirname,'..');
  const out=path.join(root,'qa','ai-insight-audit');
  fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:1100}});
  const errors=[];
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(pathToFileURL(path.join(root,'index.html')).href);
  await page.waitForSelector('#apple-ai-list .apple-ai-item');
  const localStatus=await page.locator('#apple-ai-status').textContent();
  await page.evaluate(()=>{
    window.eventAiImportTest.writeConfig({protocol:'chat',baseUrl:'https://mock.example/v1',fallbackUrl:'',apiKey:'test-key',model:'test-model',searchMode:'responses',remember:false});
    window.__AI_INSIGHT_REQUESTS=[];
    window.__EVENT_AI_MOCK_FETCH=async(url,options)=>{
      window.__AI_INSIGHT_REQUESTS.push({url,body:JSON.parse(options.body)});
      return {ok:true,status:200,json:async()=>({choices:[{message:{content:JSON.stringify({
        summary:'当前范围的获客量较高，但需继续追踪签约转化。',
        highlights:[{title:'核心渠道',metric:'3,075',unit:'条线索',tone:'blue',detail:'该渠道在当前范围线索量居首。'},{title:'签约转化',metric:'0.9%',unit:'',tone:'amber',detail:'需检查有效线索到商机的损耗。'},{title:'归因收入',metric:'¥1,530,396',unit:'',tone:'green',detail:'建议持续回填后续营业额。'}],
        risks:[{title:'转化风险',metric:'0.9%',unit:'',tone:'amber',detail:'转化率偏低。'}],
        actions:[{priority:'高',action:'复盘销售跟进',reason:'签约转化偏低'}],
        report:{overview:'整体线索量保持增长。',acquisition:'线下活动为主要获客来源。',conversion:'签约转化需要提升。',revenue:'收入需持续回填。',risks:'转化过程存在损耗。',next_steps:['复盘高线索渠道','检查 CRM 跟进完整性']}
      })}}]})};
    };
  });
  await page.click('#apple-ai-run');
  await page.waitForFunction(()=>document.querySelector('#apple-ai-status')?.textContent.includes('AI 分析完成'));
  const cumulativeBody=await page.evaluate(()=>JSON.stringify(window.__AI_INSIGHT_REQUESTS[0].body));
  await page.click('#apple-ai-report-open');
  await page.waitForSelector('#apple-report-modal.show');
  await page.waitForTimeout(260);
  const reportText=await page.locator('#apple-report-body').textContent();
  const savedAnalysis=await page.evaluate(()=>({count:state.data.meta.dashboard_ai_analyses?.length||0,scope:state.data.meta.dashboard_ai_analyses?.[0]?.scope_key||'',signature:state.data.meta.dashboard_ai_analyses?.[0]?.facts_signature||''}));
  await page.screenshot({path:path.join(out,'desktop-report.png'),fullPage:false});
  await page.click('#apple-report-close');
  await page.selectOption('#f-range-mode','custom');
  await page.click('#dashboard-filter-more-toggle');
  await page.fill('#f-range-start','2026-01');
  await page.fill('#f-range-end','2026-06');
  await page.locator('#f-range-end').dispatchEvent('change');
  await page.waitForFunction(()=>document.querySelector('#apple-ai-status')?.textContent.includes('本地洞察'));
  await page.click('#apple-ai-run');
  await page.waitForFunction(()=>window.__AI_INSIGHT_REQUESTS.length===2);
  await page.waitForFunction(()=>document.querySelector('#apple-ai-status')?.textContent.includes('AI 分析完成'));
  const customBody=await page.evaluate(()=>JSON.stringify(window.__AI_INSIGHT_REQUESTS[1].body));
  await page.click('#methodology-open');
  await page.waitForSelector('#methodology-modal.show');
  await page.waitForTimeout(260);
  const methodologyText=await page.locator('#methodology-modal').textContent();
  const longMethodologyVisible=await page.locator('#view-dash').evaluate(el=>el.textContent.includes('收入只取客户营业额明细表'));
  await page.screenshot({path:path.join(out,'desktop-methodology.png'),fullPage:false});
  await page.click('#methodology-close');
  const widths=[];
  for(const viewport of [{width:1052,height:1046},{width:390,height:844}]){
    await page.setViewportSize(viewport);
    await page.waitForTimeout(100);
    widths.push(await page.evaluate(()=>({documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth})));
  }
  await page.screenshot({path:path.join(out,'mobile-card.png'),fullPage:false});
  const result={localStatus,requestCount:await page.evaluate(()=>window.__AI_INSIGHT_REQUESTS.length),cumulativeHasAll:cumulativeBody.includes('\\"time_label\\":\\"累计\\"'),customHasRange:customBody.includes('2026-01 至 2026-06'),reportSections:['核心结论','获客与渠道','转化漏斗','收入与投入','风险提示','下一步行动'].every(x=>reportText.includes(x)),methodologySections:['数据来源','时间归属','线索与转化','客户与收入','渠道层级','归因规则','成本指标'].every(x=>methodologyText.includes(x)),longMethodologyVisible,widths,errors};
  const savedOk=savedAnalysis.count===1&&savedAnalysis.scope&&savedAnalysis.signature,evidenceOk=reportText.includes('数据证据');
  await browser.close();
  console.log(JSON.stringify(result,null,2));
  if(localStatus.trim()!=='本地洞察'||!savedOk||!evidenceOk||result.requestCount!==2||!result.cumulativeHasAll||!result.customHasRange||!result.reportSections||!result.methodologySections||result.longMethodologyVisible||widths.some(x=>x.documentWidth>x.viewportWidth)||errors.length)process.exit(1);
})().catch(error=>{console.error(error);process.exit(1);});
