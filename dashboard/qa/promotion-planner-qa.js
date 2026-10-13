const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('./qa-browser');
const out=path.join(__dirname,'promotion-planner');fs.mkdirSync(out,{recursive:true});
const report={pass:false,productionWrites:false,checks:[],captures:[],errors:[]};
const settle=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
(async()=>{const browser=await chromium.launch();try{
 const p=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});p.on('pageerror',e=>report.errors.push(e.message));p.on('dialog',d=>d.accept());
 await p.addInitScript(()=>{localStorage.clear();sessionStorage.clear();window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
 await p.goto('file://'+path.resolve(__dirname,'../index.html')+'#view=promotion');await p.waitForFunction(()=>window.DashboardPromotion&&state.data);
 await p.evaluate(()=>{
  state.data.promotion_projects=[{id:'P',name:'T01产品专项传播 · 隔离验收',category:'product',status:'running',start_date:'2026-10-01',end_date:'2026-11-30',product_names:[],event_ids:[],activity_codes:[],lead_ids:[],customer_ids:[],goal:'统一产品说明，跟踪多渠道执行与真实反馈'}];
  state.data.promotion_contents=[{id:'C',project_id:'P',title:'T01清关服务与适用场景',formats:['图文','视频'],selling_points:'基于已确认服务信息制作图文和视频',asset_url:''}];
  state.data.promotion_deliveries=[
   {id:'D1',project_id:'P',content_id:'C',format:'图文',channel_name:'产品公众号 · 验收',channel_type:'owned',planned_date:'2026-10-08',actual_date:'2026-10-08',planned_count:1,actual_count:1,target_exposure:1500,actual_exposure:1200,status:'published',feedback:'关注服务范围与资料要求'},
   {id:'D2',project_id:'P',content_id:'C',format:'图文',channel_name:'同行社群 · 验收',channel_type:'community',planned_date:'2026-10-15',planned_count:3,target_exposure:2000,status:'ready'},
   {id:'D3',project_id:'P',content_id:'C',format:'视频',channel_name:'产品视频号 · 验收',channel_type:'owned',planned_date:'2026-10-22',planned_count:1,target_exposure:3000,status:'planned'},
   {id:'D4',project_id:'P',content_id:'C',format:'图文',channel_name:'行业平台 · 验收',channel_type:'platform',planned_date:'2026-11-03',planned_count:1,target_exposure:0,actual_exposure:0,status:'cancelled'}
  ].map(d=>({...d,exposure_ids:[],lead_ids:[],customer_ids:[],product_names:[],published_url:''}));
  state.data.promotion_followups=[{id:'F',project_id:'P',title:'整理咨询问题并补充内容说明',due_date:'2026-10-20',status:'todo'}];
  state.columnUi['pr-deliveries']={hidden:{1:true},order:[4,0,1,2,3,5,6,7]};DashboardPromotion.open('P');
 });await settle(p);
 assert.equal(await p.locator('#pr-deliveries tbody tr[data-pr-delivery]').count(),4);
 assert.equal(await p.evaluate(()=>state.columnUi['pr-deliveries'].plannerVersion),1);
 // Restore visible columns for screenshots after exercising the legacy preference migration.
 await p.evaluate(()=>{state.columnUi['pr-deliveries']={hidden:{},order:Array.from({length:10},(_,i)=>i),plannerVersion:1};DashboardPromotion.render();});
 const baseline=await p.evaluate(()=>JSON.stringify(DashboardPromotion.workbookFor(state.data.promotion_projects).map(s=>({...s,rows:s.rows.filter(r=>r[0]!=='导出时间')}))));
 await p.locator('#pr-plan-channel').selectOption('owned');assert.equal(await p.locator('#pr-deliveries tbody tr[data-pr-delivery]').count(),2);
 await p.locator('[data-pr-action=plan-mode][data-mode=calendar]').click();assert.equal(await p.locator('.pr-calendar-item').count(),2);
 assert.equal(await p.evaluate(()=>JSON.stringify(DashboardPromotion.workbookFor(state.data.promotion_projects).map(s=>({...s,rows:s.rows.filter(r=>r[0]!=='导出时间')})))),baseline,'视图筛选不改变全项目导出');
 await p.locator('[data-pr-action=plan-clear]').click();assert.equal(await p.locator('.pr-calendar-item').count(),3);
 await p.locator('[data-pr-action=plan-month][data-step="1"]').click();assert.equal(await p.locator('.pr-calendar-item').count(),1);
 await p.locator('[data-pr-action=plan-month][data-step="-1"]').click();
 await p.locator('.pr-calendar-item[data-id=D2]').click();await p.waitForSelector('#pr-plan-detail.show');assert.match(await p.locator('#pr-plan-detail').innerText(),/待回填/);
 await p.locator('#pr-plan-detail [data-pr-action=edit]').click();await p.waitForSelector('#pr-editor.show');
 await p.locator('#pr-form [name=planned_date]').fill('2026-11-16');await p.locator('#pr-save').click();await p.waitForSelector('#pr-editor.show',{state:'hidden'});
 assert.equal(await p.evaluate(()=>state.data.promotion_deliveries.find(d=>d.id==='D2').planned_date),'2026-11-16');assert.equal(await p.locator('.pr-calendar-item[data-id=D2]').count(),0);
 await p.locator('[data-pr-action=plan-month][data-step="1"]').click();assert.equal(await p.locator('.pr-calendar-item[data-id=D2]').count(),1);
 await p.locator('.pr-calendar-item[data-id=D2]').click();await p.locator('#pr-plan-detail [data-pr-action=track]').click();await p.waitForSelector('#pr-editor.show');
 await p.locator('#pr-form [name=stat_date]').fill('2026-10-12');await p.locator('#pr-form [name=actual_exposure]').fill('0');await p.locator('#pr-form [name=consultations]').fill('0');await p.locator('#pr-form [name=feedback]').fill('暂未获得咨询，继续核对渠道反馈');await p.locator('#pr-save').click();await p.waitForSelector('#pr-editor.show',{state:'hidden'});
 assert.equal(await p.evaluate(()=>state.data.promotion_deliveries.find(d=>d.id==='D2').tracking.length),1);
 await p.locator('.pr-calendar-item[data-id=D2]').click();assert.match(await p.locator('#pr-plan-detail').innerText(),/暂未获得咨询/);await p.keyboard.press('Escape');await settle(p);assert.equal(await p.evaluate(()=>document.activeElement.dataset.id),'D2');
 await p.locator('#promotion-root [data-pr-action=plan-review]').click();assert(await p.locator('#pr-channel-stats').isVisible());assert(await p.locator('#pr-followups').isVisible());
 assert.equal(await p.evaluate(()=>DashboardActions.collect(state.data).filter(x=>x.type==='promotion-followup'&&x.projectId==='P').length),1);
 await p.locator('[data-pr-tab=schedule]').click();
 if(await p.locator('#ui-undo-dismiss').isVisible())await p.locator('#ui-undo-dismiss').click();
 await p.waitForTimeout(1800);
 for(const theme of ['light','dark'])for(const width of [1440,1180,900,680,390]){
  await p.setViewportSize({width,height:1000});await p.evaluate(t=>document.documentElement.dataset.theme=t,theme);
  for(const mode of ['table','calendar']){
   await p.locator(`[data-pr-action=plan-mode][data-mode=${mode}]`).click();if(mode==='calendar')await p.locator('#pr-plan-month').fill('2026-10');await settle(p);
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${theme}/${width}/${mode} overflow`);
   await p.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0);});await p.mouse.move(0,0);await settle(p);const name=`${mode}-${theme}-${width}.png`;await p.screenshot({path:path.join(out,name),fullPage:true});report.captures.push(name);
  }
 }
 await p.setViewportSize({width:1440,height:1000});await p.evaluate(()=>document.documentElement.dataset.theme='light');await p.locator('.pr-calendar-item[data-id=D1]').click();await p.screenshot({path:path.join(out,'detail-desktop.png'),fullPage:false});await p.keyboard.press('Escape');await settle(p);
 await p.evaluate(()=>{window.DASHBOARD_SNAPSHOT=true;DashboardPromotion.render();});await p.locator('.pr-calendar-item[data-id=D1]').click();assert.equal(await p.locator('#pr-plan-detail [data-pr-action=edit]').count(),0);assert.equal(await p.locator('#pr-plan-detail [data-pr-action=track]').count(),0);await p.keyboard.press('Escape');await settle(p);await p.evaluate(()=>{window.DASHBOARD_SNAPSHOT=false;});
 await p.locator('#pr-plan-q').fill('没有匹配的搜索');assert(await p.locator('.pr-plan-empty').isVisible());await p.locator('[data-pr-action=plan-mode][data-mode=table]').click();assert.match(await p.locator('#pr-deliveries').innerText(),/暂无记录/);
 await p.evaluate(()=>{state.data.promotion_deliveries=[];DashboardPromotion.render();});assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 report.checks=['legacy-columns','table-calendar-shared-filter','project-export-scope','month-switch','edit-reschedule-save','zero-vs-missing','tracking-history','focus-return','review-action-link','readonly','empty','five-widths-light-dark'];assert.deepEqual(report.errors,[]);report.pass=true;
 }finally{await browser.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));}console.log(JSON.stringify(report));})().catch(e=>{console.error(e);process.exitCode=1;});
