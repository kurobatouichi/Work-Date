const fs=require('fs');
const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
(async()=>{
  const output=path.resolve(__dirname,'eventlib-screenshots');
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.addInitScript(()=>localStorage.clear());
  await page.goto(pathToFileURL(path.resolve(__dirname,'..','index.html')).href);
  await page.waitForSelector('#kpis .kpi');
  await page.evaluate(()=>{
    sessionStorage.setItem('event-ai-config-session-v1',JSON.stringify({protocol:'chat',baseUrl:'https://api.example.com/v1',apiKey:'demo',model:'gpt-search-demo',searchMode:'responses',remember:false}));
    window.__EVENT_AI_MOCK_FETCH=async(url)=>{if(String(url).endsWith('/responses')){const text=JSON.stringify({event:{name:'2026深圳物流展',start_date:'2026-11-12',end_date:'2026-11-14',organizer:'深圳物流协会',city:'深圳',venue:'深圳会展中心',type:'展会',format:'线下'},scale:{exhibitors:1200,visitors:50000,source:'活动官网'},schedule:[],history:[],confidence:{name:.96,organizer:.9},warnings:[]});return new Response(JSON.stringify({output:[{content:[{type:'output_text',text,annotations:[{type:'url_citation',url:'https://example.com/event',title:'活动官网'}]}]}]}),{status:200,headers:{'Content-Type':'application/json'}});}return new Response('{}',{status:404});};
    showView('eventlib');
  });
  await page.click('#event-add');
  await page.fill('#ev-name','2026深圳物流展');
  await page.click('#ev-ai-search');
  await page.waitForSelector('#event-import-preview.show');
  await page.waitForTimeout(250);
  await page.screenshot({path:path.join(output,'event-ai-search-final.png'),fullPage:false});
  await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
