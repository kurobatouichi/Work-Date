const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const root=path.resolve(__dirname,'..');
const url=process.env.DASHBOARD_URL||pathToFileURL(path.join(root,'index.html')).href;
const outputDir=path.join(__dirname,'executive-report-audit');
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

function review(id,month,actual,options={}){
  const targets={leads:100,valid_customers:50,opportunities:20,signed:10,revenue:1000000,cost_total:100000};
  const ratios=Object.fromEntries(Object.keys(targets).map(key=>[key,actual[key]/targets[key]]));
  return {id,month,tier1_id:'all',tier2_id:'all',tier3_code:'all',status:'final',owner:'吴涛',conclusion:options.conclusion||'线索未达目标，但营业额完成目标。',reasons:'有效线索转化仍有缺口。',actions:'加强重点线索跟进。',action_items:options.actions||[],snapshot:{captured_at:`${month}-30T12:00:00.000Z`,attribution_mode:'primary',actual,targets,ratios,top_channels:options.top||[]},updated_at:`${month}-30T12:00:00.000Z`};
}

(async()=>{
  fs.mkdirSync(outputDir,{recursive:true});
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{
    window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.__qaCopied=value;}}});
  });
  await page.goto(url);
  await page.waitForSelector('#performance-review-open',{state:'attached'});

  const previous=review('QA-REPORT-MAY','2026-05',{leads:50,valid_customers:20,opportunities:8,signed:3,revenue:1000000,cost_total:80000});
  const current=review('QA-REPORT-JUN','2026-06',{leads:60,valid_customers:25,opportunities:9,signed:4,revenue:1200000,cost_total:90000},{
    actions:[
      {id:'QA-ACTION-1',title:'完成重点线索复核',owner:'吴涛',due_date:'2026-07-15',priority:'high',status:'done'},
      {id:'QA-ACTION-2',title:'调整活动预算结构',owner:'市场活动',due_date:'2026-07-18',priority:'medium',status:'doing'}
    ],
    top:[
      {tier2_id:'T2-01-01',name:'官网渠道',leads:35,valid:18,opportunities:6,signed:3,revenue:800000,cost:20000},
      {tier2_id:'T2-04-03',name:'线下参展',leads:25,valid:7,opportunities:3,signed:1,revenue:400000,cost:70000}
    ]
  });
  await page.evaluate(({previous,current})=>{
    eventToday=()=> '2026-07-20';
    persist=()=>Promise.resolve();
    state.data.meta.performance_reviews=[previous,current];
    DashboardReviews.render();
    DashboardReviews.open(current.id);
  },{previous,current});
  await page.waitForSelector('#performance-review-modal.show');
  await page.locator(`[data-review-report="${current.id}"]`).click();
  await page.waitForSelector('#executive-report-modal.show');

  const factual=await page.evaluate(()=>({
    metrics:document.querySelectorAll('.executive-metric').length,
    text:document.getElementById('executive-report-body').textContent,
    layout:(()=>{const sheet=document.querySelector('.executive-report-sheet')?.getBoundingClientRect(),hero=document.querySelector('.executive-report-hero')?.getBoundingClientRect();return {position:getComputedStyle(document.querySelector('.executive-report-hero')).position,sheetLeft:sheet?.left,sheetRight:sheet?.right,heroLeft:hero?.left,heroRight:hero?.right};})(),
    report:DashboardExecutiveReport.build(state.data.meta.performance_reviews.find(item=>item.id==='QA-REPORT-JUN')),
    state:JSON.stringify(state.data.meta.performance_reviews.find(item=>item.id==='QA-REPORT-JUN'))
  }));
  assert(factual.metrics===6,'管理层简报没有显示六项核心指标');
  assert(factual.layout.position!=='fixed'&&factual.layout.heroLeft>=factual.layout.sheetLeft&&factual.layout.heroRight<=factual.layout.sheetRight,'管理层简报页眉脱离了简报主体');
  assert(/¥1,200,000/.test(factual.text)&&/120.0%/.test(factual.text),'营业额实际值或目标达成率显示错误');
  assert(/较上期 \+20.0%/.test(factual.text),'上月对比变化计算错误');
  assert(/1\/2/.test(factual.text)&&/1项逾期/.test(factual.text),'行动完成或逾期进度错误');
  assert(/官网渠道/.test(factual.text)&&/¥800,000/.test(factual.text),'主要渠道贡献没有进入简报');
  assert(factual.report.previous?.id==='QA-REPORT-MAY','没有匹配同渠道范围的上一期复盘');

  await page.evaluate(()=>{
    window.__qaAiRequest=null;
    const original=window.eventAiImportTest;
    original.readConfig=()=>({baseUrl:'https://mock.example/v1',apiKey:'QA-SECRET-KEY',model:'gpt-report-test',fallbackModel:'',dashboardFocus:'重点看经营结果和行动风险'});
    original.requestModelJson=async(config,path,makeOptions)=>{
      const options=makeOptions(config.model);window.__qaAiRequest={config,path,body:JSON.parse(options.body)};
      return {headline:'收入达标但线索转化仍需修复',conclusion:'营业额达到目标，线索与签约仍低于目标。',reasons:'有效线索不足。\n签约转化偏低。',recommendations:'优先复核重点线索。\n调整活动预算结构。',risk_note:'仍有1项行动逾期。'};
    };
  });
  await page.click('#executive-report-ai');
  await page.waitForSelector('.executive-ai-note');
  const ai=await page.evaluate(()=>({
    text:document.getElementById('executive-report-body').textContent,
    request:window.__qaAiRequest,
    review:state.data.meta.performance_reviews.find(item=>item.id==='QA-REPORT-JUN')
  }));
  assert(/收入达标但线索转化仍需修复/.test(ai.text)&&/AI撰写预览/.test(ai.text),'AI撰写结果没有进入预览');
  assert(ai.request.path==='/chat/completions'&&ai.request.body.model==='gpt-report-test','AI简报没有复用首页分析模型');
  const sent=JSON.stringify(ai.request.body);
  assert(/经营复盘冻结数据/.test(sent)&&/action_progress/.test(sent),'AI请求没有包含冻结汇总数据');
  assert(!/QA-SECRET-KEY/.test(sent)&&!/客户联系人/.test(sent),'AI请求正文泄露了密钥或客户明细');
  assert(ai.review.conclusion==='线索未达目标，但营业额完成目标。'&&!ai.review.ai,'AI结果被写回了原复盘');

  await page.click('#executive-report-copy');
  const copied=await page.evaluate(()=>window.__qaCopied||'');
  assert(/收入达标但线索转化仍需修复/.test(copied)&&/行动进度：已完成1\/2/.test(copied),'复制摘要没有使用当前AI预览或行动进度');

  const downloadPromise=page.waitForEvent('download');
  await page.click('#executive-report-export');
  const download=await downloadPromise,downloadPath=path.join(outputDir,'qa-executive-report.html');
  await download.saveAs(downloadPath);
  const exported=fs.readFileSync(downloadPath,'utf8');
  assert(/<!doctype html>/.test(exported)&&/收入达标但线索转化仍需修复/.test(exported),'独立HTML没有正确导出当前简报');
  assert(!/QA-SECRET-KEY/.test(exported),'导出简报包含API Key');

  await page.evaluate(()=>document.getElementById('toast')?.classList.remove('show'));
  await page.screenshot({path:path.join(outputDir,'desktop-executive-report.png'),fullPage:false});
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>document.querySelector('#executive-report-modal .modal-body').scrollTo(0,0));
  await page.waitForTimeout(250);
  const mobile=await page.evaluate(()=>{
    const modal=document.querySelector('#executive-report-modal .modal'),body=document.querySelector('#executive-report-modal .modal-body'),rect=modal.getBoundingClientRect();
    return {documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,viewportHeight:innerHeight,left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,bodyScrollWidth:body.scrollWidth,bodyClientWidth:body.clientWidth};
  });
  assert(mobile.documentWidth<=mobile.viewportWidth+1,'手机端管理层简报造成页面横向溢出');
  assert(mobile.left>=-1&&mobile.right<=mobile.viewportWidth+1&&mobile.top>=-1&&mobile.bottom<=mobile.viewportHeight+1,'手机端管理层简报弹窗越出视口');
  assert(mobile.bodyScrollWidth<=mobile.bodyClientWidth+1,'手机端简报主体横向溢出');
  await page.screenshot({path:path.join(outputDir,'mobile-executive-report.png'),fullPage:false});

  await browser.close();
  assert(!errors.length,`运行错误：${errors.join(' | ')}`);
  console.log(JSON.stringify({ok:true,reviewId:current.id,metrics:factual.metrics,aiModel:ai.request.body.model,download:download.suggestedFilename(),mobile,errors},null,2));
})().catch(error=>{console.error(error);process.exit(1);});
