const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('./qa-browser');

(async()=>{
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route(/^https?:/,route=>route.abort());
    await page.addInitScript(()=>{localStorage.clear();sessionStorage.clear();window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
    await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);
    await page.waitForFunction(()=>!!window.DashboardAiImport);
    await page.evaluate(()=>{
      state.data.customers=[{id:'QA-C',name:'测试客户有限公司',short:'测试客户'}];state.data.revenues=[];
      window.__aiCalls=0;
      window.eventAiImportTest.readConfig=()=>({baseUrl:'https://fixture.invalid',apiKey:'fixture-only',model:'fixture'});
      window.eventAiImportTest.requestModelJson=async(_cfg,_url,build,parse)=>{
        const request=JSON.parse(build('fixture').body);window.__aiCalls++;
        window.__request=request;
        const content={rows:['2026-01','2026-02'].map((month,index)=>({source_rows:[2],values:{customer:'测试客户',month,amount:index?0:12000},confidence:.96,warnings:[],analysis_notes:['将横向月份拆分为逐月记录；万元换算为元'],evidence:['第2行：2026年1月1.2万元，2月0元']})),ignored:[{source_rows:[4],reason:'年度合计，与月度数据重复'}]};
        return parse({choices:[{message:{content:JSON.stringify(content)},finish_reason:'stop'}]});
      };
      DashboardAiImport.open('revenue');
    });
    await page.locator('#ai-import-file').setInputFiles({name:'客户营业额.csv',mimeType:'text/csv',buffer:Buffer.from('客户,2026-01（万元）,2026-02\n测试客户,1.2,0\n\n年度合计,1.2,0')});
    await page.locator('#ai-import-start').click();
    await page.waitForFunction(()=>DashboardAiImport.state.stage==='review'&&!DashboardAiImport.state.busy);
    assert.equal(await page.locator('#ai-import-table tbody tr').count(),2);
    assert.equal(await page.evaluate(()=>window.__aiCalls),1);
    assert.equal(await page.evaluate(()=>state.data.revenues.length),0);
    assert.match(await page.locator('#ai-import-inspector').innerText(),/整理动作/);
    assert.match(await page.locator('#ai-import-inspector').innerText(),/AI引用依据/);
    assert.match(await page.locator('#ai-import-sources').innerText(),/2\/2/);
    const amount=page.locator('[data-ai-field="amount"]').first();await amount.fill('13000');await amount.dispatchEvent('change');
    assert.equal(await page.evaluate(()=>DashboardAiImport.state.rows[0].obj.amount),13000);
    await page.screenshot({path:path.join(__dirname,'ai-import-analysis-desktop.png')});
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:path.join(__dirname,'ai-import-analysis-mobile.png')});
    const overlaps=await page.locator('.ai-import-batch').evaluate(el=>{
      const boxes=[...el.children].filter(child=>getComputedStyle(child).display!=='none').map(child=>child.getBoundingClientRect());
      return boxes.some((a,index)=>boxes.slice(index+1).some(b=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top));
    });assert.equal(overlaps,false,'手机批量修改控件不重叠');
    const overflow=await page.locator('.ai-import-shell').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth}));
    assert(overflow.scroll<=overflow.width+1,JSON.stringify(overflow));
    await page.setViewportSize({width:1280,height:900});
    await page.locator('#ai-import-confirm').click();
    await page.waitForFunction(()=>DashboardAiImport.state.stage==='success');
    assert.deepEqual(await page.evaluate(()=>state.data.revenues.map(row=>row.amount)),[13000,0]);
    const xlsxRows=await page.evaluate(()=>parseXLSXSheetRows('<worksheet><sheetData><row r="3"><c r="A3" t="inlineStr"><is><t>客户</t></is></c></row><row r="8"><c r="A8" t="inlineStr"><is><t>测试客户</t></is></c></row></sheetData></worksheet>',[]).map(row=>row.sourceRow));
    assert.deepEqual(xlsxRows,[3,8]);
    assert.deepEqual(errors,[]);
    console.log('PASS: upload, AI analysis, review evidence, single edit, explicit commit, zero values, Excel source positions, desktop/mobile layout');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
