const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),{chromium}=require('./qa-browser');
(async()=>{const browser=await chromium.launch();try{
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;if(!sessionStorage.getItem('storage-test-init')){localStorage.clear();sessionStorage.setItem('storage-test-init','1');}});
 await page.goto('file://'+path.resolve(__dirname,'../index.html'));await page.waitForFunction(()=>window.DashboardDataRuntime?.status.ready);await page.waitForSelector('#data-recovery-gate',{state:'hidden'});
 assert.equal(await page.evaluate(()=>DashboardDataRuntime.status.backend),'indexedDB');assert.equal(await page.evaluate(()=>state.data.meta.schema_version),1);
 // Atomic snapshots and large payload do not write the legacy localStorage state.
 await page.evaluate(async()=>{state.data.meta.qa_blob='a'.repeat(6*1024*1024);await persist('大容量测试');});
 assert.equal(await page.evaluate(()=>localStorage.getItem('marketing-dashboard-v1')),null);
 assert(await page.evaluate(()=>DashboardDataRuntime.backups().length>0));
 await page.evaluate(()=>{state.filters.attributionMode='split';state.listUi.lead.q='测试偏好';DashboardLifecycle.savePrefs();});
 await page.reload();await page.waitForFunction(()=>window.DashboardDataRuntime?.status.ready);await page.waitForSelector('#data-recovery-gate',{state:'hidden'});
 assert.equal(await page.evaluate(()=>state.data.meta.qa_blob.length),6*1024*1024);assert.equal(await page.evaluate(()=>state.filters.attributionMode),'split');assert.equal(await page.evaluate(()=>state.listUi.lead.q),'测试偏好');
 const backup=await page.evaluate(()=>DashboardDataRuntime.backups().find(b=>!b.data.meta.qa_blob));assert(backup);await page.evaluate(async id=>{window.confirm=()=>true;await restoreBackup(id);},backup.id);assert.equal(await page.evaluate(()=>state.data.meta.qa_blob),undefined);
 const other=await context.newPage();await other.goto(page.url());await other.waitForFunction(()=>window.DashboardDataRuntime?.status.ready);await other.waitForSelector('#data-recovery-gate',{state:'hidden'});
 await page.evaluate(async()=>{state.data.meta.qa_window='first';await persist('窗口1');});
 assert.equal(await other.evaluate(async()=>{state.data.meta.qa_window='second';try{await persist('窗口2');return false;}catch(e){return e.message.includes('另一个窗口');}}),true);
 // Recovery blocks writes for corrupt state, retaining raw bytes.
 await page.evaluate(async()=>{const db=await new Promise(r=>{const q=indexedDB.open('marketing-dashboard-data-v1',1);q.onsuccess=()=>r(q.result);});await new Promise((r,j)=>{const t=db.transaction('records','readwrite');t.objectStore('records').put({data:{bad:'broken'},revision:99,fingerprint:'invalid'},'state');t.oncomplete=r;t.onerror=j;});db.close();});
 await other.close();await page.reload();await page.waitForSelector('#data-recovery-gate button');assert((await page.locator('#data-recovery-gate').textContent()).includes('完整性校验失败'));
 assert(await page.evaluate(()=>DashboardDataRuntime.recoveryText().includes('broken')));
 const valid=backup.data;await page.setInputFiles('#data-recovery-gate input',{name:'restore.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(valid))});await page.waitForSelector('#data-recovery-gate',{state:'hidden'});assert.equal(await page.evaluate(()=>state.data.meta.schema_version),1);
 const diag=await page.evaluate(()=>DashboardDiagnostics.report());assert(!JSON.stringify(diag).includes('qa_window'));assert(Array.isArray(diag.performance));assert.deepEqual(errors,[]);
 await page.screenshot({path:path.join(__dirname,'storage-runtime-desktop.png'),fullPage:false});
 console.log(JSON.stringify({pass:true,checks:['indexedDB','6MB-save','reload','filter-preferences','backup-restore','cross-window-conflict','corrupt-data-gate','raw-retention','JSON-recovery','diagnostic-privacy'],errors}));
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
