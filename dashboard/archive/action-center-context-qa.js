const path = require('path');
const {pathToFileURL} = require('url');
const {chromium} = require('./qa-browser');

const root = path.resolve(__dirname, '..');
const url = process.env.DASHBOARD_URL || pathToFileURL(path.join(root, 'index.html')).href;

function assert(condition, message){
  if(!condition) throw new Error(message);
}

(async()=>{
  const browser = await chromium.launch();
  const page = await browser.newPage({viewport:{width:1117,height:837}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.clear();sessionStorage.clear();});
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForSelector('#kpis .kpi',{timeout:60000});
  await page.evaluate(()=>{
    state.data.leads=state.data.leads||[];
    state.data.leads.push({
      id:'QA-ACTION-CONTEXT-LEAD',date:'2025-01-01',company:'行动中心上下文测试线索',
      status:'new',level:'B',owner:'QA',tier2_id:'',activity_code:'',demand_tags:[],
      demand_continents:[],demand_countries:[]
    });
    window.DashboardActions.render();
  });
  await page.click('[data-operations-open="action-center-open"]');
  await page.selectOption('#action-center-type','stale-lead');
  await page.evaluate(()=>{document.querySelector('#action-center-modal .modal-body').scrollTop=120;});
  await page.click('#action-center-list [data-action-open]');
  await page.waitForTimeout(120);
  const result=await page.evaluate(()=>{
    const modal=document.getElementById('action-center-modal');
    const panel=modal.querySelector('.modal');
    return {
      shown:modal.classList.contains('show'),
      context:modal.classList.contains('context-mode'),
      filter:document.getElementById('action-center-type').value,
      view:document.querySelector('.view.active')?.id,
      editor:document.querySelector('#view-entry-lead [data-entry-workspace-panel="editor"]')?.hidden===false,
      panelWidth:Math.round(panel.getBoundingClientRect().width),
      ariaModal:panel.getAttribute('aria-modal'),
      documentWidth:document.documentElement.scrollWidth,
      viewportWidth:innerWidth
    };
  });
  assert(result.shown&&result.context,'点击处理后行动中心没有保持上下文模式');
  assert(result.filter==='stale-lead','处理后事项类型筛选被重置');
  assert(result.view==='view-entry-lead'&&result.editor,'处理后没有打开对应线索编辑区');
  assert(result.panelWidth<=430,'上下文行动面板没有收窄');
  assert(result.ariaModal==='false','并列上下文面板错误地声明为模态窗口');
  assert(result.documentWidth<=result.viewportWidth,'上下文处理模式出现横向溢出');
  assert(errors.length===0,`页面运行错误：${errors.join(' | ')}`);
  await page.setViewportSize({width:390,height:844});
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForSelector('#kpis .kpi',{timeout:60000});
  await page.evaluate(()=>{
    state.data.leads=state.data.leads||[];
    state.data.leads.push({id:'QA-ACTION-CONTEXT-MOBILE',date:'2025-01-01',company:'移动端行动测试',status:'new',level:'B',owner:'QA',tier2_id:'',activity_code:'',demand_tags:[],demand_continents:[],demand_countries:[]});
    window.DashboardActions.render();
  });
  await page.click('[data-operations-open="action-center-open"]');
  await page.selectOption('#action-center-type','stale-lead');
  await page.click('#action-center-list [data-action-open]');
  await page.waitForTimeout(120);
  const mobile=await page.evaluate(()=>{
    const modal=document.getElementById('action-center-modal'),panel=modal.querySelector('.modal'),rect=panel.getBoundingClientRect();
    return {shown:modal.classList.contains('show'),context:modal.classList.contains('context-mode'),width:Math.round(rect.width),height:Math.round(rect.height),documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth};
  });
  assert(mobile.shown&&mobile.context,'手机端点击处理后行动中心没有保持');
  assert(mobile.width<=374&&mobile.height<=460,'手机端上下文面板尺寸异常');
  assert(mobile.documentWidth<=mobile.viewportWidth,'手机端上下文处理出现横向溢出');
  await browser.close();
  console.log(JSON.stringify({ok:true,desktop:result,mobile,errors},null,2));
})().catch(error=>{console.error(error);process.exit(1);});
