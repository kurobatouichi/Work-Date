const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const root=path.resolve(__dirname,'..');
const url=pathToFileURL(path.join(root,'index.html')).href;
function assert(condition,message){if(!condition)throw new Error(message);}

(async()=>{
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1396,height:1046}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.clear();sessionStorage.clear();});
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#exposure-ops-monthly',{state:'attached'});
  await page.evaluate(()=>{
    showView('entry-exp');
    window.setEntryWorkspaceMode?.('entry-exp','analysis');
    const channel=state.data.exposure_channels.find(item=>DashboardExposureOperations.roleForChannel(item));
    state.data.exposures.push(
      {id:'QA-CROSS-MONTH-AUG',date:'2026-08-31',month:'2026-08',channel_id:channel.id,posts:1,reads:11,interactions:1,follower_gain:0},
      {id:'QA-CROSS-MONTH-SEP',date:'2026-09-08',month:'2026-09',channel_id:channel.id,posts:1,reads:22,interactions:2,follower_gain:0}
    );
    state.data.meta=state.data.meta||{};
    state.data.meta.exposure_week_ranges=state.data.meta.exposure_week_ranges||{};
    delete state.data.meta.exposure_week_ranges['2026-08'];
    DashboardExposureOperations.open({month:'2026-08',week:'all',role:'all'});
  });
  await page.waitForSelector('#view-entry-exp [data-entry-view-mode="analysis"].active');
  await page.click('#exposure-ops-week-settings');
  await page.waitForSelector('#exposure-week-modal.show');

  const editor=await page.evaluate(()=>({
    guide:document.querySelector('.exposure-week-guide')?.textContent.trim(),
    monthLabel:document.querySelector('label[for="exposure-week-month"]')?.textContent.trim(),
    constrained:[...document.querySelectorAll('#exposure-week-rows input[type="date"]')].some(input=>input.hasAttribute('min')||input.hasAttribute('max')),
    crossMonth:DashboardExposureOperations.validateWeekRangeDraft('2026-08',[{start:'2026-08-31',end:'2026-09-08'}])
  }));
  assert(editor.guide.includes('日期区间可以跨月')&&!editor.guide.includes('不能重叠或跨月'),'跨月周期说明未更新');
  assert(editor.monthLabel==='周期归属月份'&&!editor.constrained,'日期控件仍被归属月份限制');
  assert(editor.crossMonth[0].start==='2026-08-31'&&editor.crossMonth[0].end==='2026-09-08','跨月周期校验未通过');

  await page.click('#exposure-week-add');
  const appended=await page.locator('[data-exposure-week-row]').last().evaluate(row=>({start:row.querySelector('[data-exposure-week-start]')?.value,end:row.querySelector('[data-exposure-week-end]')?.value}));
  assert(appended.start==='2026-09-01'&&appended.end==='2026-09-07','月末新增周期没有自动顺延到下月');

  let overlapBlocked=false,reversedBlocked=false;
  try{await page.evaluate(()=>DashboardExposureOperations.validateWeekRangeDraft('2026-08',[{start:'2026-08-30',end:'2026-09-03'},{start:'2026-09-03',end:'2026-09-09'}]));}catch(error){overlapBlocked=String(error).includes('日期重叠');}
  try{await page.evaluate(()=>DashboardExposureOperations.validateWeekRangeDraft('2026-08',[{start:'2026-09-08',end:'2026-08-31'}]));}catch(error){reversedBlocked=String(error).includes('不能晚于结束日期');}
  assert(overlapBlocked&&reversedBlocked,'跨月放开后重叠或倒序校验失效');

  while(await page.locator('[data-exposure-week-row]').count()>1)await page.locator('[data-exposure-week-remove]').last().click();
  const row=page.locator('[data-exposure-week-row]').first();
  await row.locator('[data-exposure-week-start]').fill('2026-08-31');
  await row.locator('[data-exposure-week-end]').fill('2026-09-08');
  await page.click('#exposure-week-save');
  await page.waitForFunction(()=>!document.getElementById('exposure-week-modal').classList.contains('show'));
  await page.selectOption('#exposure-ops-week','1');
  const result=await page.evaluate(()=>{
    const snapshot=DashboardExposureOperations.snapshot('2026-08','all',state.data,'1');
    return{
      stored:state.data.meta.exposure_week_ranges['2026-08'],
      period:snapshot.period,
      recordIds:state.data.exposures.filter(row=>['QA-CROSS-MONTH-AUG','QA-CROSS-MONTH-SEP'].includes(row.id)&&DashboardExposureOperations.rowWeek(row,'2026-08')==='1').map(row=>row.id),
      reads:snapshot.selected.current.reads,
      option:document.querySelector('#exposure-ops-week option[value="1"]')?.textContent.trim()
    };
  });
  assert(result.stored.length===1&&result.period.start==='2026-08-31'&&result.period.end==='2026-09-08'&&result.period.days===9,'跨月周期未正确保存');
  assert(result.recordIds.length===2&&result.reads>=33,'跨月周期没有包含下月曝光数据');
  assert(result.option.includes('08/31–09/08'),'周次下拉框未显示跨月日期');
  assert(errors.length===0,'页面运行错误: '+errors.join(' | '));
  console.log(JSON.stringify({editor,appended,period:result.period,recordIds:result.recordIds,option:result.option,errors},null,2));
  await browser.close();
})().catch(error=>{console.error(error);process.exit(1);});
