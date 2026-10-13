const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

(async()=>{
  const root=path.resolve(__dirname,'..');
  const out=path.join(root,'qa','calendar-visual-audit');
  fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1440,height:1100}});
  const errors=[];
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(pathToFileURL(path.join(root,'index.html')).href);
  await page.waitForSelector('#kpis .kpi');
  await page.click('#tabbar [data-view="eventlib"]');
  await page.click('[data-event-section="calendar"]');
  const targetMonth=await page.evaluate(()=>{
    const fixture={id:'CAL-QA-ONLY',name:'跨境物流峰会',start_date:'2026-07-09',end_date:'2026-07-11',registration_deadline:'2026-07-03',status:'筹备中',tasks:[{id:'CAL-QA-TASK',title:'确认展位物料',due_date:'2026-07-06',status:'todo'}]};
    state.data.event_library=[...(state.data.event_library||[]).filter(x=>x.id!==fixture.id),fixture];
    state.eventUi.calendarMonth='2026-07';
    renderEventCalendar(state.data.event_library);
    return state.eventUi.calendarMonth;
  });
  await page.waitForSelector('#event-calendar-grid .event-calendar-day');
  await page.waitForTimeout(520);
  const base=await page.evaluate(()=>({
    title:document.querySelector('#event-calendar-title')?.textContent?.trim(),
    summary:document.querySelector('#event-calendar-summary')?.textContent?.replace(/\s+/g,' ').trim(),
    days:document.querySelectorAll('#event-calendar-grid .event-calendar-day').length,
    weekdays:document.querySelectorAll('#event-calendar-grid .event-calendar-weekday').length,
    weekends:document.querySelectorAll('#event-calendar-grid .event-calendar-day.weekend').length,
    chips:document.querySelectorAll('#event-calendar-grid .event-calendar-chip').length,
    types:[...document.querySelectorAll('#event-calendar-grid .event-calendar-chip')].map(x=>[...x.classList].find(c=>['start','end','deadline','task'].includes(c))).filter(Boolean),
    documentWidth:document.documentElement.scrollWidth,
    viewportWidth:innerWidth
  }));
  await page.screenshot({path:path.join(out,'desktop.png'),fullPage:false});
  await page.click('#event-calendar-next');
  const nextTitle=(await page.locator('#event-calendar-title').textContent()).trim();
  await page.click('#event-calendar-prev');
  const returnedTitle=(await page.locator('#event-calendar-title').textContent()).trim();
  const firstChip=page.locator('#event-calendar-grid .event-calendar-chip').first();
  if(await firstChip.count()){
    await firstChip.click();
    await page.waitForSelector('#event-detail-modal.show');
    await page.click('#event-detail-close');
  }
  await page.setViewportSize({width:1052,height:1046});
  await page.waitForTimeout(120);
  const medium=await page.evaluate(()=>({documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth}));
  await page.screenshot({path:path.join(out,'medium.png'),fullPage:false});
  await page.setViewportSize({width:390,height:844});
  await page.waitForTimeout(120);
  const mobile=await page.evaluate(()=>{const scroller=document.querySelector('.event-calendar-scroll');return {documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,calendarScrollWidth:scroller?.scrollWidth||0,calendarClientWidth:scroller?.clientWidth||0};});
  await page.screenshot({path:path.join(out,'mobile.png'),fullPage:false});
  await browser.close();
  const result={base,nextTitle,returnedTitle,medium,mobile,errors};
  console.log(JSON.stringify(result,null,2));
  const [targetYear,targetMonthNumber]=targetMonth.split('-').map(Number),nextDate=new Date(Date.UTC(targetYear,targetMonthNumber,1)),expectedTitle=`${targetYear}年${targetMonthNumber}月`,expectedNext=`${nextDate.getUTCFullYear()}年${nextDate.getUTCMonth()+1}月`;
  if(base.title!==expectedTitle||base.days!==42||base.weekdays!==7||base.weekends!==12||base.chips<1||base.documentWidth>base.viewportWidth||nextTitle!==expectedNext||returnedTitle!==expectedTitle||medium.documentWidth>medium.viewportWidth||mobile.documentWidth>mobile.viewportWidth||mobile.calendarScrollWidth<=mobile.calendarClientWidth||errors.length)process.exit(1);
})().catch(error=>{console.error(error);process.exit(1);});
