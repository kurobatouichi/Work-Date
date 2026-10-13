const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const {VERSION_SELECTOR,assertVersionMatchesSource}=require('./qa-contract');

const root=path.resolve(__dirname,'..');
const pagePath=path.join(root,'index.html');
const dashboardUrl=pathToFileURL(pagePath).href;
const publicUrl=pathToFileURL(path.join(root,'public-design-request.html')).href;
const output=path.join(__dirname,'design-request');
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

(async()=>{
  console.log('[design-qa] start');
  fs.mkdirSync(output,{recursive:true});
  console.log('[design-qa] output ready');
  const browser=await chromium.launch();
  console.log('[design-qa] browser ready');
  const report={ok:false,pool:{},form:{},responsive:[],errors:[]};
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  console.log('[design-qa] page ready');
  page.on('pageerror',error=>report.errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')report.errors.push(message.text());});
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
  console.log('[design-qa] init script ready');
  await page.goto(dashboardUrl,{waitUntil:'domcontentloaded',timeout:60000});
  console.log('[design-qa] dashboard loaded');
  await page.waitForSelector('#design-requests-root',{state:'attached'});
  await page.evaluate(()=>showView('design-requests'));
  await page.waitForSelector('.dr-kpi');
  console.log('[design-qa] pool ready');
  report.pool.initial=await page.evaluate(versionSelector=>({
    version:document.querySelector(versionSelector)?.textContent.trim(),
    seed:window.DESIGN_REQUEST_SEED?.length,
    rows:state.data.design_requests?.length,
    filteredRows:state.data.design_requests.filter(row=>String(row.due_date||'').slice(0,4)===String(new Date().getFullYear())).length,
    result:document.querySelector('.dr-result-count')?.textContent.trim(),
    kpis:[...document.querySelectorAll('.dr-kpi b')].map(node=>Number(node.textContent)),
    fixedHeaders:[...document.querySelectorAll('.dr-board-column>header')].filter(node=>getComputedStyle(node).position==='fixed').length,
    overflow:document.documentElement.scrollWidth-innerWidth
  }),VERSION_SELECTOR);
  assertVersionMatchesSource(report.pool.initial.version,pagePath,'设计需求版本号');
  assert(report.pool.initial.seed>0&&report.pool.initial.rows===report.pool.initial.seed,'历史设计需求没有完整加载');
  assert(report.pool.initial.result.includes(`${report.pool.initial.filteredRows} / ${report.pool.initial.rows}`),'当前年份筛选计数与已载入数据不一致');
  assert(report.pool.initial.kpis.length===8&&report.pool.initial.fixedHeaders===0&&report.pool.initial.overflow<=1,'需求池结构或列头布局错误');
  report.pool.standards=await page.evaluate(()=>{const root=getComputedStyle(document.documentElement),toast=document.getElementById('toast'),close=document.querySelector('.dr-category-manage-trigger'),style=getComputedStyle(close);return{goodSoft:root.getPropertyValue('--c-good-soft').trim(),warnSoft:root.getPropertyValue('--c-warn-soft').trim(),badSoft:root.getPropertyValue('--c-bad-soft').trim(),bodyFont:parseFloat(getComputedStyle(document.body).fontSize),toastRole:toast?.getAttribute('role'),toastLive:toast?.getAttribute('aria-live'),control:{width:parseFloat(style.width),height:parseFloat(style.height)},selfReference:[...document.styleSheets].flatMap(sheet=>{try{return[...sheet.cssRules]}catch(_){return[]}}).some(rule=>rule.cssText?.includes('--c-good-soft: var(--c-good-soft)'))};});
  assert(report.pool.standards.goodSoft==='#eaf7ef'&&report.pool.standards.warnSoft==='#fff5df'&&report.pool.standards.badSoft==='#fff0f2'&&!report.pool.standards.selfReference,'Apple 浅色语义色令牌无效');
  assert(report.pool.standards.bodyFont===14&&report.pool.standards.toastRole==='status'&&report.pool.standards.toastLive==='polite'&&report.pool.standards.control.width>=40&&report.pool.standards.control.height>=40,`全局字号、反馈或点击区域规范错误：${JSON.stringify(report.pool.standards)}`);

  report.pool.operations=await page.evaluate(()=>{const controls=[...document.querySelector('.dr-filter-row').children].map((node,index)=>{const box=node.getBoundingClientRect();return{index,left:box.left,right:box.right,top:box.top,bottom:box.bottom};}),overlaps=[];controls.forEach((left,index)=>controls.slice(index+1).forEach(right=>{if(Math.min(left.right,right.right)-Math.max(left.left,right.left)>1&&Math.min(left.bottom,right.bottom)-Math.max(left.top,right.top)>1)overlaps.push([left.index,right.index]);}));const wip=document.querySelector('.dr-kpi-wip').getBoundingClientRect(),limit=document.querySelector('.dr-wip-limit').getBoundingClientRect(),inputNode=document.getElementById('dr-wip-limit'),input=inputNode.getBoundingClientRect();return{timeFilter:!!document.querySelector('#dr-time'),designerFilter:!!document.querySelector('#dr-designer'),sort:document.querySelector('#dr-sort')?.value,exportButton:!!document.querySelector('#dr-export'),heroActions:[...document.querySelectorAll('.dr-hero-action')].map(node=>({display:getComputedStyle(node).display,height:node.getBoundingClientRect().height,icon:node.querySelector('svg')?.getBoundingClientRect().width})),boardSwitches:document.querySelectorAll('[data-dr-board-by]').length,filterOverlaps:overlaps,wip:{inputWidth:input.width,controlWidth:limit.width,value:inputNode.value,valueVisible:inputNode.scrollWidth<=inputNode.clientWidth,inside:limit.left>=wip.left&&limit.right<=wip.right&&limit.top>=wip.top&&limit.bottom<=wip.bottom,footer:getComputedStyle(document.querySelector('.dr-kpi-footer')).display}};});
  assert(report.pool.operations.timeFilter&&!report.pool.operations.designerFilter&&report.pool.operations.boardSwitches===2&&report.pool.operations.sort==='due_asc'&&report.pool.operations.exportButton,'时间筛选、排序、导出、设计师隐藏或看板分组入口错误');
  assert(!report.pool.operations.filterOverlaps.length&&report.pool.operations.wip.inside&&report.pool.operations.wip.inputWidth>=63&&report.pool.operations.wip.inputWidth<=66&&report.pool.operations.wip.controlWidth>=111&&report.pool.operations.wip.value==='12'&&report.pool.operations.wip.valueVisible&&report.pool.operations.wip.footer==='flex',`筛选栏重叠或在制负荷卡排版错误：${JSON.stringify(report.pool.operations)}`);
  await page.locator('#dr-wip-limit').fill('123');await page.locator('#dr-wip-limit').dispatchEvent('change');await page.waitForFunction(()=>state.data.meta.design_wip_limit===123&&document.querySelector('#dr-wip-limit')?.value==='123');
  report.pool.wipSaved=await page.evaluate(()=>{const input=document.querySelector('#dr-wip-limit');return{state:state.data.meta.design_wip_limit,value:input.value,valueVisible:input.scrollWidth<=input.clientWidth};});
  assert(report.pool.wipSaved.state===123&&report.pool.wipSaved.value==='123'&&report.pool.wipSaved.valueVisible,`在制上限保存或三位数显示错误：${JSON.stringify(report.pool.wipSaved)}`);
  await page.locator('#dr-wip-limit').fill('12');await page.locator('#dr-wip-limit').dispatchEvent('change');await page.waitForFunction(()=>state.data.meta.design_wip_limit===12);
  assert(report.pool.operations.heroActions.length>=4&&report.pool.operations.heroActions.every(item=>['flex','inline-flex'].includes(item.display)&&item.height>=40&&item.icon<=16.5),`顶部新增、状态、公开表单和刷新样式未统一：${JSON.stringify(report.pool.operations.heroActions)}`);
  await page.click('[data-dr-board-by="category"]');
  report.pool.categoryBoard=await page.evaluate(()=>{const wrap=document.querySelector('.dr-view-content');return{active:document.querySelector('[data-dr-board-by="category"]').classList.contains('active'),columns:document.querySelectorAll('[data-dr-category-column]').length,badges:document.querySelectorAll('.dr-category-badge').length,overflowX:getComputedStyle(wrap).overflowX,scrollable:wrap.scrollWidth>wrap.clientWidth};});
  assert(report.pool.categoryBoard.active&&report.pool.categoryBoard.columns>=8&&report.pool.categoryBoard.badges>0&&report.pool.categoryBoard.overflowX==='auto'&&report.pool.categoryBoard.scrollable,'按类目看板、色彩标签或横向浏览错误');
  await page.screenshot({path:path.join(output,'pool-category-board.png'),fullPage:false});
  await page.click('[data-dr-board-by="status"]');
  await page.click('[data-dr-view="calendar"]');
  report.pool.schedule=await page.evaluate(()=>({modes:document.querySelectorAll('[data-dr-schedule-mode]').length,week:!!document.querySelector('.dr-calendar-list')}));
  assert(report.pool.schedule.modes===2&&report.pool.schedule.week,'近 7 天排期入口错误');
  await page.click('[data-dr-schedule-mode="month"]');
  report.pool.month=await page.evaluate(()=>({days:document.querySelectorAll('.dr-month-day:not(.outside)').length,nav:!!document.querySelector('#dr-calendar-next')}));
  assert(report.pool.month.days>=28&&report.pool.month.nav,'月历排期渲染错误');
  await page.screenshot({path:path.join(output,'pool-month-calendar.png'),fullPage:false});
  await page.click('[data-dr-view="board"]');
  await page.click('#dr-category-manage');
  report.pool.categoryManager=await page.evaluate(()=>({rows:document.querySelectorAll('[data-dr-category-row]').length,colors:document.querySelectorAll('[data-dr-category-color]').length,add:!!document.querySelector('#dr-category-add'),save:!!document.querySelector('#dr-category-save')}));
  assert(report.pool.categoryManager.rows>=8&&report.pool.categoryManager.colors===report.pool.categoryManager.rows&&report.pool.categoryManager.add&&report.pool.categoryManager.save,'类目新增、修改或颜色管理入口错误');
  await page.screenshot({path:path.join(output,'pool-category-manager.png'),fullPage:false});
  const firstCategory=page.locator('[data-dr-category-row]').first(),firstCategoryState=await firstCategory.locator('[data-dr-category-name]').inputValue(),firstCategoryCount=await page.evaluate(name=>state.data.design_requests.filter(row=>row.category===name).length,await firstCategory.locator('[data-dr-category-name]').inputValue());
  await firstCategory.locator('[data-dr-category-name]').fill(`${firstCategoryState}（更新）`);
  await firstCategory.locator('[data-dr-category-color]').fill('#4455aa');
  await page.click('#dr-category-add');
  const addedCategory=page.locator('[data-dr-category-row]').last();await addedCategory.locator('[data-dr-category-name]').fill('专项设计');await addedCategory.locator('[data-dr-category-color]').fill('#198754');
  await page.click('#dr-category-save');await page.waitForSelector('.dr-category-modal',{state:'detached'});
  report.pool.categorySaved=await page.evaluate(({oldName,newName})=>({definitions:state.data.meta.design_request_categories.filter(item=>[newName,'专项设计'].includes(item.name)),oldRows:state.data.design_requests.filter(row=>row.category===oldName).length,renamedRows:state.data.design_requests.filter(row=>row.category===newName).length,options:[...document.querySelectorAll('#dr-category option')].map(option=>option.value)}),{oldName:firstCategoryState,newName:`${firstCategoryState}（更新）`});
  assert(report.pool.categorySaved.definitions.length===2&&!report.pool.categorySaved.oldRows&&report.pool.categorySaved.renamedRows===firstCategoryCount&&report.pool.categorySaved.options.includes('专项设计'),'类目新增、改名、改色或历史需求同步失败');

  await page.evaluate(()=>document.querySelector('[data-dr-view="table"]').click());
  await page.waitForSelector('.dr-table tbody tr');
  console.log('[design-qa] list ready');
  report.pool.detailFields=await page.evaluate(()=>({headers:[...document.querySelectorAll('.dr-detail-table th')].map(node=>node.textContent.trim()),first:[...document.querySelectorAll('.dr-detail-table tbody tr:first-child td')].map(node=>node.textContent.trim()),minWidth:document.querySelector('.dr-detail-table')?.scrollWidth,viewport:document.querySelector('.dr-table-wrap')?.clientWidth,sticky:getComputedStyle(document.querySelector('.dr-detail-table tbody td')).position}));
  assert(report.pool.detailFields.headers.join('|')==='设计需求|设计类目|设计项目|重要程度|需求方|项目进度|启动周期|执行日期|需求文档|响应|产出|结束时间|备注|设计师|月度|关联'&&report.pool.detailFields.first.length===16&&report.pool.detailFields.minWidth>report.pool.detailFields.viewport&&report.pool.detailFields.sticky==='sticky',`列表明细字段或横向浏览错误：${JSON.stringify(report.pool.detailFields)}`);
  await page.screenshot({path:path.join(output,'pool-detail-table.png'),fullPage:false});
  report.pool.listRows=await page.locator('.dr-table tbody tr').count();
  assert(report.pool.listRows===Math.min(200,report.pool.initial.filteredRows),'列表明细分页上限错误');
  await page.selectOption('#dr-sort','priority_asc');
  report.pool.sort=await page.evaluate(()=>({firstPriority:document.querySelector('.dr-detail-table tbody .dr-priority')?.textContent.trim(),saved:JSON.parse(localStorage.getItem('dashboard-design-request-preferences-v1')||'{}').sort}));
  assert(report.pool.sort.firstPriority==='P0'&&report.pool.sort.saved==='priority_asc',`重要程度排序或偏好保存错误：${JSON.stringify(report.pool.sort)}`);
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('#dr-export')]);
  report.pool.exportName=download.suggestedFilename();
  assert(new RegExp(`^设计需求池-\\d{4}-\\d{2}-\\d{2}-${report.pool.initial.filteredRows}条\\.csv$`).test(report.pool.exportName),`当前筛选导出文件名错误：${report.pool.exportName}`);
  await page.selectOption('#dr-priority','P0');
  report.pool.priority=await page.evaluate(()=>({count:document.querySelector('.dr-result-count')?.textContent.trim(),allP0:[...document.querySelectorAll('.dr-priority')].every(node=>node.textContent.trim()==='P0')}));
  assert(report.pool.priority.allP0&&/显示 \d+ \/ 304 条/.test(report.pool.priority.count),'优先级筛选未生效');
  await page.evaluate(()=>{document.querySelector('#dr-clear').click();document.querySelector('.dr-table tbody [data-dr-open]').click();});
  await page.waitForSelector('.dr-modal');
  console.log('[design-qa] detail ready');
  report.pool.detail=await page.evaluate(()=>{const modal=document.querySelector('.dr-modal'),button=document.getElementById('dr-delete-request'),modalBox=modal.getBoundingClientRect(),buttonBox=button?.getBoundingClientRect();return{id:[...state.data.design_requests].find(row=>row.title===document.querySelector('#dr-modal-title')?.textContent.trim())?.id,title:document.querySelector('#dr-modal-title')?.textContent.trim(),status:document.querySelector('#dr-edit-status')?.value,category:document.querySelector('#dr-edit-category')?.value,projectOptions:document.querySelectorAll('#dr-edit-project-code option').length,save:!!document.querySelector('#dr-save-edit'),headerPosition:getComputedStyle(document.querySelector('.dr-modal>header')).position,modalBox:{top:modalBox.top,bottom:modalBox.bottom},buttonBox:{top:buttonBox?.top,bottom:buttonBox?.bottom},viewport:innerHeight};});
  assert(report.pool.detail.id&&report.pool.detail.title&&report.pool.detail.status&&report.pool.detail.category&&report.pool.detail.projectOptions>1&&report.pool.detail.save&&report.pool.detail.headerPosition==='sticky'&&report.pool.detail.modalBox.top>=0&&report.pool.detail.modalBox.bottom<=report.pool.detail.viewport&&report.pool.detail.buttonBox.top>=0&&report.pool.detail.buttonBox.bottom<=report.pool.detail.viewport,'需求详情、项目关联、删除入口或弹窗可见区域错误');
  await page.waitForTimeout(260);
  await page.screenshot({path:path.join(output,'pool-desktop.png'),fullPage:false});
  const projectCode=await page.evaluate(()=>state.data.activities.find(item=>!isActivityLeaf(item))?.code||'');
  await page.selectOption('#dr-edit-category','专项设计');await page.selectOption('#dr-edit-project-code',projectCode);await page.click('#dr-save-edit');
  const reassigned=await page.evaluate(id=>{const row=state.data.design_requests.find(item=>String(item.id)===String(id));return{category:row?.category,projectCode:row?.project_code};},report.pool.detail.id);
  assert(reassigned.category==='专项设计'&&reassigned.projectCode===projectCode,'需求详情无法重新分配自定义类目或关联市场项目');
  report.pool.detail.reassigned=reassigned;
  await page.evaluate(id=>window.DashboardDesignRequests.open(id),report.pool.detail.id);
  const deleteControl=await page.evaluate(()=>{const button=document.getElementById('dr-delete-request'),box=button?.getBoundingClientRect();return{visible:!!button&&getComputedStyle(button).display!=='none',height:box?.height||0,label:button?.textContent.trim()||''};});
  assert(deleteControl.visible&&deleteControl.height>=40&&deleteControl.label==='删除需求',`设计需求删除入口不符合交互规范：${JSON.stringify(deleteControl)}`);
  let cancelledPrompt='';page.once('dialog',async dialog=>{cancelledPrompt=dialog.message();await dialog.dismiss();});await page.click('#dr-delete-request');
  const cancelDelete=await page.evaluate(id=>({exists:state.data.design_requests.some(item=>String(item.id)===String(id)),modal:!!document.querySelector('.dr-modal')}),report.pool.detail.id);
  assert(cancelledPrompt.includes(report.pool.detail.title)&&cancelledPrompt.includes('删除后')&&cancelDelete.exists&&cancelDelete.modal,'删除确认信息不完整或取消后误删');
  let acceptedPrompt='';page.once('dialog',async dialog=>{acceptedPrompt=dialog.message();await dialog.accept();});await page.click('#dr-delete-request');await page.waitForSelector('.dr-modal',{state:'detached'});
  report.pool.deleted=await page.evaluate(id=>({exists:state.data.design_requests.some(item=>String(item.id)===String(id)),rows:state.data.design_requests.length,result:document.querySelector('.dr-result-count')?.textContent.trim(),backup:readBackups().some(item=>item.label==='删除设计需求')}),report.pool.detail.id);
  assert(acceptedPrompt.includes(report.pool.detail.title)&&!report.pool.deleted.exists&&report.pool.deleted.rows===report.pool.initial.rows-1&&report.pool.deleted.result.includes(`${report.pool.initial.filteredRows-1} / ${report.pool.initial.rows-1}`)&&report.pool.deleted.backup,`设计需求删除、统计刷新或自动备份失败：${JSON.stringify(report.pool.deleted)}`);
  await page.close();

  const form=await browser.newPage({viewport:{width:1100,height:900}});
  form.on('pageerror',error=>report.errors.push(error.message));
  await form.addInitScript(()=>{window.DESIGN_REQUEST_FORCE_DEMO=true;});
  await form.goto(publicUrl,{waitUntil:'domcontentloaded',timeout:60000});
  await form.evaluate(()=>localStorage.removeItem('design-request-public-demo'));
  console.log('[design-qa] form ready');
  await form.click('#public-submit');
  report.form.validation=(await form.locator('#public-error').textContent()).trim();
  assert(report.form.validation==='请先完整填写当前项目带 * 的字段','公开表单必填校验未生效');
  await form.selectOption('[name="department"]','销售中心');
  await form.fill('[name="requester_name"]','QA需求人');
  await form.locator('.public-project-options label').filter({hasText:'业务宣发'}).click();
  await form.fill('[data-project-fields="业务宣发"] [name="title"]','QA公开设计需求');
  await form.fill('[name="campaign_headline"]','海外仓');
  await form.fill('[name="campaign_subheadline"]','美国本土一件代发');
  await form.fill('[name="business_highlights"]','美西美东覆盖\n本土快速出库');
  await form.fill('[name="due_date"]','2026-08-05');
  await form.fill('[data-project-fields="业务宣发"] [name="scene"]','公开表单回归测试');
  await form.click('#public-submit');
  await form.waitForSelector('#public-success:not([hidden])');
  console.log('[design-qa] form submitted');
  report.form.success=await form.evaluate(()=>({
    requestNo:document.querySelector('#public-request-no')?.textContent.trim(),
    stored:JSON.parse(localStorage.getItem('design-request-public-demo')||'[]').length,
    formHidden:document.querySelector('#design-request-form').hidden,
    formDisplay:getComputedStyle(document.querySelector('#design-request-form')).display,
    successDisplay:getComputedStyle(document.querySelector('#public-success')).display,
    overflow:document.documentElement.scrollWidth-innerWidth
  }));
  assert(/^DR-DEMO-/.test(report.form.success.requestNo)&&report.form.success.stored===1,'公开表单本地演示提交失败');
  assert(report.form.success.formHidden&&report.form.success.formDisplay==='none'&&report.form.success.successDisplay==='grid','成功回执与原表单没有正确互斥');
  assert(report.form.success.overflow<=1,'公开表单桌面端横向溢出');
  await form.screenshot({path:path.join(output,'public-success.png'),fullPage:false});
  await form.close();

  for(const viewport of [{name:'desktop',width:1440,height:1000},{name:'compact_desktop',width:1282,height:1046},{name:'comment_view',width:842,height:837},{name:'tablet',width:1092,height:1046},{name:'mobile',width:390,height:844}]){
    console.log(`[design-qa] responsive ${viewport.name}`);
    const responsive=await browser.newPage({viewport});
    await responsive.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;window.DESIGN_REQUEST_FORCE_DEMO=true;});
    await responsive.goto(dashboardUrl,{waitUntil:'domcontentloaded',timeout:60000});await responsive.evaluate(()=>showView('design-requests'));await responsive.waitForSelector('.dr-kpi');
    const pool=await responsive.evaluate(()=>{const controls=[...document.querySelector('.dr-filter-row').children].map((node,index)=>{const box=node.getBoundingClientRect();return{index,left:box.left,right:box.right,top:box.top,bottom:box.bottom};}),overlaps=[];controls.forEach((left,index)=>controls.slice(index+1).forEach(right=>{if(Math.min(left.right,right.right)-Math.max(left.left,right.left)>1&&Math.min(left.bottom,right.bottom)-Math.max(left.top,right.top)>1)overlaps.push([left.index,right.index]);}));const card=document.querySelector('.dr-kpi-wip').getBoundingClientRect(),limit=document.querySelector('.dr-wip-limit').getBoundingClientRect(),input=document.getElementById('dr-wip-limit');return{overflow:document.documentElement.scrollWidth-innerWidth,kpis:document.querySelectorAll('.dr-kpi').length,cards:document.querySelectorAll('.dr-request-card').length,filterOverlaps:overlaps,wipWidth:limit.width,wipHeight:limit.height,wipValue:input.value,wipValueVisible:input.scrollWidth<=input.clientWidth,wipInside:limit.left>=card.left&&limit.right<=card.right&&limit.top>=card.top&&limit.bottom<=card.bottom};});
    if(['compact_desktop','comment_view','mobile'].includes(viewport.name))await responsive.screenshot({path:path.join(output,`pool-${viewport.name}.png`),fullPage:false});
    await responsive.click('[data-dr-view="table"]');
    const detailTable=await responsive.evaluate(()=>({headers:document.querySelectorAll('.dr-detail-table th').length,documentOverflow:document.documentElement.scrollWidth-innerWidth,scrollable:document.querySelector('.dr-table-wrap').scrollWidth>document.querySelector('.dr-table-wrap').clientWidth,sticky:getComputedStyle(document.querySelector('.dr-detail-table tbody td')).position}));
    await responsive.goto(publicUrl,{waitUntil:'domcontentloaded',timeout:60000});await responsive.waitForSelector('#design-request-form');
    const publicForm=await responsive.evaluate(()=>({overflow:document.documentElement.scrollWidth-innerWidth,fields:document.querySelectorAll('#design-request-form :is(input,select,textarea)').length}));
    report.responsive.push({name:viewport.name,pool,detailTable,publicForm});
    assert(pool.overflow<=1&&pool.kpis===8&&pool.cards>0&&!pool.filterOverlaps.length&&pool.wipInside&&pool.wipWidth>=111&&pool.wipHeight>=39&&pool.wipHeight<=42&&pool.wipValue==='12'&&pool.wipValueVisible,`${viewport.name}需求池响应式、筛选栏或在制负荷布局错误：${JSON.stringify(pool)}`);
    assert(detailTable.headers===16&&detailTable.documentOverflow<=1&&detailTable.scrollable&&detailTable.sticky==='sticky',`${viewport.name}列表明细横向浏览错误`);
    assert(publicForm.overflow<=1&&publicForm.fields>=12,`${viewport.name}公开表单响应式错误`);
    await responsive.close();
  }

  assert(!report.errors.length,`浏览器错误：${report.errors.join(' | ')}`);
  report.ok=true;
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
  await browser.close();
})().catch(error=>{console.error(error);process.exit(1);});
