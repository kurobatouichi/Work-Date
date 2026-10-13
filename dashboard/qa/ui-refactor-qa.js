const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');const {chromium}=require('./qa-browser');
const documentVersion='V26100901';
const root=path.resolve(__dirname,'..'),checks=[],screenshots=[];let seq=0;
async function capture(page,name){const file=`ui-refactor-${String(++seq).padStart(2,'0')}-${name}.png`;await page.mouse.move(page.viewportSize().width-5,65);await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));await page.screenshot({path:path.join(__dirname,file)});screenshots.push({name,file,width:page.viewportSize().width});}
async function nav(page,view){const group=await page.evaluate(view=>window.DashboardNavigation.groups.find(group=>group.views.includes(view)).id,view);if(await page.locator('#ui-group-nav').isVisible())await page.locator(`#ui-group-nav [data-ui-group="${group}"]`).click();const target=page.locator(`#tabbar [data-view="${view}"]`);if(!await target.isVisible())await page.locator(`[data-ui-collapse="${group}"]`).click();await target.click();await page.waitForFunction(view=>document.querySelector('.view.active')?.id==='view-'+view,view);}
(async()=>{const browser=await chromium.launch();let page;try{
 page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{localStorage.clear();sessionStorage.clear();localStorage.setItem('dashboard-theme','light');window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
 await page.goto(pathToFileURL(path.join(root,'index.html')).href);await page.waitForSelector('#kpis .kpi');
 assert.equal(await page.locator('#tabbar [data-view]').count(),12);assert.equal(await page.locator('[data-nav-group]').count(),4);assert.equal(await page.locator('#ui-group-nav button').count(),4);
 await nav(page,'entry-lead');await page.locator('#view-entry-lead [data-entry-view-mode="list"]').click();
 assert(await page.locator('.ui-empty-art').first().isVisible());assert((await page.locator('#ui-breadcrumbs').innerText()).includes('客户转化'));
 await capture(page,'empty-desktop');
 await page.evaluate(()=>{const a=state.data.activities.find(r=>r.year===2026)||state.data.activities[0];state.data.leads=Array.from({length:12},(_,i)=>({id:'UI-L-'+i,company:'重构验收示例公司'+i,date:'2026-10-07',year:2026,status:'new',level:'B',owner:'示例人员',tier2_id:a?.tier2_id,activity_code:a?.code}));clearAggCache();renderAll();});
 await page.locator('[data-bulk-row="lead"]').first().check();await page.locator('[data-bulk-row="lead"]').nth(1).check();
 assert(await page.locator('[data-bulk-toolbar="lead"]').isVisible());
 const exported=await page.evaluate(()=>buildTableCsv('lead-list',{selectedKind:'lead'}));assert.equal(exported.rowCount,2);assert(!exported.csv.includes('重构验收示例公司9'));
 await capture(page,'leads-desktop');
 const download=page.waitForEvent('download');await page.locator('[data-bulk-export="lead"]').click();assert((await download).suggestedFilename().endsWith('.csv'));
 page.on('dialog',d=>d.accept());await page.locator('[data-bulk-delete="lead"]').click();await page.waitForFunction(()=>state.data.leads.length===10&&DashboardUndo.pending());
 const deletedIds=await page.evaluate(()=>state.data.leads.map(r=>r.id));
 // A later unrelated change must survive the deletion undo.
 await page.evaluate(()=>{state.data.leads.find(r=>r.id==='UI-L-11').owner='后续修改保留';});
 await page.locator('#ui-undo-apply').click();await page.waitForFunction(()=>state.data.leads.length===12&&!DashboardUndo.pending());assert.equal(await page.evaluate(()=>state.data.leads.find(r=>r.id==='UI-L-11').owner),'后续修改保留');
 // Failed persistence rolls back only the attempted restore and keeps a retry entry.
 await page.evaluate(()=>deleteLead('UI-L-0'));await page.waitForFunction(()=>state.data.leads.length===11);
 await page.evaluate(()=>{window.__UI_PERSIST=persist;persist=()=>Promise.reject(new Error('QA撤销保存失败'));});
 assert.equal(await page.evaluate(()=>DashboardUndo.undo()),false);assert.equal(await page.evaluate(()=>state.data.leads.length),11);assert(await page.evaluate(()=>!!DashboardUndo.pending()));
 await page.evaluate(()=>{persist=window.__UI_PERSIST;delete window.__UI_PERSIST;});assert.equal(await page.evaluate(()=>DashboardUndo.undo()),true);
 // Existing keys and removed dependencies are protected.
 await page.evaluate(()=>deleteLead('UI-L-1'));await page.evaluate(()=>state.data.leads.push({id:'UI-L-1',company:'后来新增的同键记录'}));
 assert.equal(await page.evaluate(()=>DashboardUndo.undo()),false);assert.equal(await page.evaluate(()=>state.data.leads.find(r=>r.id==='UI-L-1').company),'后来新增的同键记录');await page.evaluate(()=>DashboardUndo.clear());
 await page.evaluate(()=>{state.data.customers=[{id:'UI-C',name:'示例客户'}];state.data.revenues=[{customer:'UI-C',month:'2026-10',amount:0}];renderAll();});
 await page.evaluate(()=>deleteRevenueCustomer('UI-C'));await page.evaluate(()=>state.data.customers=[]);assert.equal(await page.evaluate(()=>DashboardUndo.undo()),false);assert.equal(await page.evaluate(()=>state.data.revenues.length),0);await page.evaluate(()=>DashboardUndo.clear());
 // Other supported collections, pending-save guard and actual keyboard undo.
 await page.evaluate(()=>{state.data.customers=[{id:'UI-RESTORE-C',name:'撤销示例客户',activity_codes:[]}];});
 await page.evaluate(()=>deleteCustomer('UI-RESTORE-C'));assert.equal(await page.evaluate(()=>state.data.customers.length),0);
 await page.evaluate(()=>{window.__dashboardCloudPending=true;});assert.equal(await page.evaluate(()=>DashboardUndo.undo()),false);await page.evaluate(()=>{window.__dashboardCloudPending=false;document.activeElement.blur();});
 await page.keyboard.press('Control+z');await page.waitForFunction(()=>state.data.customers.some(r=>r.id==='UI-RESTORE-C')&&!DashboardUndo.pending());
 await page.evaluate(()=>{state.data.exposures.push({id:'UI-RESTORE-E',date:'2026-10-07',month:'2026-10',channel_id:state.data.exposure_channels[0].id,posts:1,reads:22,interactions:2,follower_gain:0});});
 await page.evaluate(()=>deleteExposure('UI-RESTORE-E'));assert.equal(await page.evaluate(()=>DashboardUndo.undo()),true);assert(await page.evaluate(()=>state.data.exposures.some(r=>r.id==='UI-RESTORE-E')));
 await page.evaluate(()=>deleteCustomer('UI-RESTORE-C'));await page.evaluate(()=>{window.DASHBOARD_CLOUD=true;});assert.equal(await page.evaluate(()=>DashboardUndo.undo()),false);assert.equal(await page.evaluate(()=>DashboardUndo.pending()),null);await page.evaluate(()=>{window.DASHBOARD_CLOUD=false;});
 await page.evaluate(()=>{state.data.leads=state.data.leads.filter(r=>r.id!=='UI-L-2');state.data.leads.push({id:'UI-L-2',company:'到期示例'});});await page.evaluate(()=>deleteLead('UI-L-2'));await page.evaluate(()=>{window.__UI_NOW=Date.now;Date.now=()=>window.__UI_NOW()+31000;});assert.equal(await page.evaluate(()=>DashboardUndo.undo()),false);await page.evaluate(()=>{Date.now=window.__UI_NOW;delete window.__UI_NOW;});
 await page.locator('#lf-q').fill('后续筛选');await page.locator('#lf-clear').click();await page.waitForFunction(()=>DashboardUndo.pending()?.kind==='filter');await page.locator('#ui-undo-apply').click();await page.waitForFunction(()=>state.listUi.lead.q==='后续筛选');
 await page.locator('#lf-clear').click();await page.waitForFunction(()=>DashboardUndo.pending()?.kind==='filter');await page.locator('#lf-q').fill('新的筛选');assert.equal(await page.evaluate(()=>DashboardUndo.undo()),false);await page.evaluate(()=>DashboardUndo.clear());await page.locator('#lf-clear').click();
 await page.locator('#ui-undo-dismiss').click();
 // Text editing keeps native slash, question mark and undo behavior.
 await page.locator('#lf-q').focus();await page.keyboard.type('?');assert.equal(await page.locator('#ui-shortcuts-modal').evaluate(n=>n.classList.contains('show')),false);
 await page.locator('#lf-q').fill('');await page.locator('body').click({position:{x:1420,y:80}});await page.keyboard.press('?');await page.waitForSelector('#ui-shortcuts-modal.show');
 await page.keyboard.press('Control+k');assert(!(await page.locator('#apple-global-search').evaluate(n=>n===document.activeElement)));assert(await page.locator('#ui-shortcuts-modal [aria-current="location"]').count()===0);
 await capture(page,'shortcuts-desktop');await page.keyboard.press('Escape');await page.waitForSelector('#ui-shortcuts-modal.show',{state:'hidden'});
 await page.keyboard.press('Alt+2');await page.waitForFunction(()=>DashboardNavigation.current()==='execution');await page.keyboard.press('Alt+3');await page.waitForFunction(()=>DashboardNavigation.current()==='conversion');
 await page.evaluate(()=>document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'¡',code:'Digit1',altKey:true,bubbles:true})));await page.waitForFunction(()=>DashboardNavigation.current()==='analysis');
 await nav(page,'entry-lead');await page.keyboard.press('Alt+n');await page.waitForFunction(()=>document.getElementById('view-entry-lead').dataset.entryWorkspaceMode==='editor');assert((await page.locator('#ui-breadcrumbs').innerText()).includes('录入线索'));
 await page.locator('#view-entry-lead [data-entry-view-mode="list"]').click();await page.keyboard.press('/');assert.equal(await page.locator('#lf-q').evaluate(n=>document.activeElement===n),true);
 const views=await page.locator('#tabbar [data-view]').evaluateAll(nodes=>nodes.map(n=>n.dataset.view));
 for(const width of [1440,1181,1180,901,900,681,680,390]){
   await page.setViewportSize({width,height:width<681?844:1000});
   for(const view of views){await nav(page,view);await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(ok)));const row=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,group:DashboardNavigation.current(),ids:[...document.querySelectorAll('[id]')].map(n=>n.id),active:document.querySelector('.view.active')?.id}));assert(row.scrollWidth<=width+1,`${view} overflow at ${width}`);assert.equal(new Set(row.ids).size,row.ids.length);checks.push({view,width,group:row.group,active:row.active});}
 }
 await page.setViewportSize({width:390,height:844});await nav(page,'entry-lead');await page.locator('#view-entry-lead [data-entry-view-mode="list"]').click();
 await page.locator('[data-bulk-row="lead"]').first().check();await page.locator('[data-bulk-row="lead"]').nth(1).check();
 const mobile=await page.evaluate(()=>{const a=document.querySelector('[data-bulk-toolbar="lead"]').getBoundingClientRect(),b=document.getElementById('ui-group-nav').getBoundingClientRect();const ancestors=[];for(let n=document.querySelector('[data-bulk-toolbar="lead"]');n;n=n.parentElement){const s=getComputedStyle(n);ancestors.push({tag:n.tagName,id:n.id,cls:n.className,position:s.position,transform:s.transform,filter:s.filter,backdrop:s.backdropFilter,contain:s.contain});}return{barBottom:a.bottom,navTop:b.top,ancestors};});assert(mobile.barBottom<=mobile.navTop,'Bulk bar overlaps bottom navigation '+JSON.stringify(mobile));
 await capture(page,'leads-mobile-light');await page.locator('#theme-toggle').click();await capture(page,'leads-mobile-dark');
 await page.locator('#ui-shortcuts-open').click();await page.locator('#ui-mobile-ai').click();await page.waitForSelector('#ai-import-modal.show');await page.waitForSelector('#ai-import-modal .ui-context-breadcrumbs');await page.keyboard.press('Escape');
 await page.setViewportSize({width:1440,height:1000});await nav(page,'entry-lead');await capture(page,'leads-desktop-dark');
 await page.evaluate(()=>{state.data.leads=[];renderAll();});await capture(page,'empty-desktop-dark');
 // A genuinely pending lazy resource shows a local skeleton and clears it on ready.
 const regionPage=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});await regionPage.addInitScript(()=>{localStorage.clear();localStorage.setItem('dashboard-theme','light');window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
 let release;const gate=new Promise(ok=>release=ok);await regionPage.route('**/vendor/world-geo.js',async route=>{await gate;await route.continue();});await regionPage.goto(pathToFileURL(path.join(root,'index.html')).href);await regionPage.waitForSelector('#kpis .kpi');await nav(regionPage,'region');await regionPage.waitForSelector('#view-region>.ui-loading:not([hidden])');assert.equal(await regionPage.locator('#view-region').getAttribute('aria-busy'),'true');await capture(regionPage,'region-loading-desktop');release();await regionPage.waitForFunction(()=>DashboardResources.status('region').status==='ready');await regionPage.waitForSelector('#view-region>.ui-loading:not([hidden])',{state:'hidden'});await regionPage.close();
 assert.deepEqual(errors,[]);fs.writeFileSync(path.join(__dirname,'ui-refactor-result.json'),JSON.stringify({version:documentVersion,checks,screenshots,behavior:['group-navigation','deep-links','bulk-selected-csv','delete-undo','undo-preserves-later-edit','undo-save-failure-retry','undo-key-conflict','undo-dependency-conflict','undo-expiry','customer-keyboard-undo','exposure-undo','undo-pending-save-guard','undo-session-guard','filter-reset-undo','filter-conflict','keyboard-input-guard','mac-option-physical-key','modal-shortcuts-guard','breadcrumbs','mobile-tools','mobile-bulk-safe-area','real-resource-skeleton'],errors,productionWrites:false},null,2));console.log(JSON.stringify({pass:true,layouts:checks.length,screenshots:screenshots.length,errors}));
 }catch(error){if(page)await page.screenshot({path:path.join(__dirname,'ui-refactor-failed.png')}).catch(()=>{});throw error;}finally{await browser.close();}})().catch(error=>{console.error(error.stack);process.exitCode=1;});
