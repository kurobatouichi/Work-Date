const fs=require('fs');
const path=require('path');
const {chromium}=require('./qa-browser');
const {readSourceVersion}=require('./qa-contract');

function assert(condition,message){if(!condition)throw new Error(message);}
const csvCell=value=>/[",\n]/.test(String(value??''))?`"${String(value??'').replace(/"/g,'""')}"`:String(value??'');
const csv=rows=>'\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\n')+'\n';

(async()=>{
  const url='file:///Users/tata/WorkBuddy/%E5%B7%A5%E4%BD%9C%E7%A9%BA%E9%97%B4/dashboard/index.html';
  const output=path.join(__dirname,'ai-import-workbench');
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  const results=[];
  const viewports=[
    {name:'reference',width:1536,height:1024},
    {name:'desktop',width:1117,height:837},
    {name:'comment',width:842,height:837},
    {name:'compact',width:782,height:837},
    {name:'mobile',width:390,height:844}
  ];

  for(const viewport of viewports){
    const page=await browser.newPage({viewport:{width:viewport.width,height:viewport.height}});
    const errors=[];
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{localStorage.clear();sessionStorage.clear();window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
    await page.goto(url);
    await page.waitForFunction(()=>typeof state!=='undefined'&&!!state.data&&!!window.DashboardAiImport);
    const fixture=await page.evaluate(()=>{
      const t1=state.data.channels.tier1.find(row=>row.active!==false);
      const t2=state.data.channels.tier2.find(row=>row.active!==false&&row.tier1_id===t1?.id)||state.data.channels.tier2.find(row=>row.active!==false);
      const alternateTier1=state.data.channels.tier1.find(row=>row.active!==false&&row.id!==t1?.id&&state.data.channels.tier2.some(child=>child.active!==false&&child.tier1_id===row.id));
      const alternateTier2=state.data.channels.tier2.find(row=>row.active!==false&&row.tier1_id===alternateTier1?.id);
      const act=state.data.activities.find(row=>row.active!==false&&row.tier2_id===t2?.id)||state.data.activities.find(row=>row.active!==false);
      const customer=state.data.customers[0];
      const exposure=state.data.exposure_channels.find(row=>row.active!==false);
      return{tier1:t1?.name||'',tier2:t2?.name||'',alternateTier1:alternateTier1?.name||'',alternateTier2:alternateTier2?.name||'',activity:act?.name||act?.code||'',customer:customer?.short||customer?.name||'',exposure:exposure?.name||'',exposureRegion:exposure?.region||'国内'};
    });
    assert(fixture.tier1&&fixture.tier2&&fixture.alternateTier1&&fixture.alternateTier2&&fixture.activity&&fixture.customer&&fixture.exposure,`${viewport.name}: 缺少四模块或级联渠道测试基础数据 ${JSON.stringify(fixture)}`);

    const navigation=await page.evaluate(()=>{
      const button=document.getElementById('ai-workbench-open'),region=document.querySelector('#tabbar [data-view="region"]'),config=document.getElementById('event-ai-config-open');
      const items=[...document.querySelectorAll('#tabbar>:is(button,.nav-entry-group)')];
      return{label:button?.textContent.trim(),visible:!!button?.offsetParent,order:items.indexOf(button),regionOrder:items.indexOf(region),independentConfig:!!config,primaryNav:items.length,overflow:document.documentElement.scrollWidth-innerWidth};
    });
    assert(navigation.label==='AI控制台'&&navigation.visible&&navigation.order===navigation.regionOrder+1&&!navigation.independentConfig&&navigation.primaryNav===7&&navigation.overflow<=1,`${viewport.name}: AI控制台一级导航位置或边界错误 ${JSON.stringify(navigation)}`);
    await page.click('#ai-workbench-open');
    await page.waitForSelector('#ai-import-modal.show');
    const navigationOpen=await page.evaluate(()=>({module:window.DashboardAiImport.state.module,active:document.querySelector('[data-ai-import-module="lead"]')?.classList.contains('active'),expanded:document.getElementById('ai-workbench-open')?.getAttribute('aria-expanded'),currentView:document.querySelector('.view.active')?.id}));
    assert(navigationOpen.module==='lead'&&navigationOpen.active&&navigationOpen.expanded==='true'&&navigationOpen.currentView,`${viewport.name}: 导航入口未打开默认市场线索工作台 ${JSON.stringify(navigationOpen)}`);
    await page.evaluate(()=>window.DashboardAiImport.close());
    assert(await page.locator('#ai-workbench-open').getAttribute('aria-expanded')==='false',`${viewport.name}: 工作台关闭后导航仍保持打开状态`);

    if(viewport.name==='reference'){
      await page.evaluate(()=>window.DashboardAiImport.open('lead'));
      const uploadInput=await page.evaluate(()=>{
        const drop=document.getElementById('ai-import-drop');
        const dragData=new DataTransfer();
        dragData.items.add(new File(['日期,公司名称\n2027-12-01,拖拽物流公司'], '拖拽线索.csv', {type:'text/csv',lastModified:1}));
        drop.dispatchEvent(new DragEvent('dragenter',{bubbles:true,cancelable:true,dataTransfer:dragData}));
        const dragging=drop.classList.contains('dragging');
        drop.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dragData}));

        const imageData=new DataTransfer();
        imageData.items.add(new File([new Uint8Array([137,80,78,71])], '粘贴截图.png', {type:'image/png',lastModified:2}));
        drop.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:imageData}));

        const tableData=new DataTransfer();
        tableData.setData('text/plain','日期\t公司名称\t联系人\n2027-12-02\t粘贴表格物流公司\tAmy');
        drop.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:tableData}));
        return{dragging,dragCleared:!drop.classList.contains('dragging'),files:window.DashboardAiImport.state.files.map(item=>({name:item.name,kind:item.kind})),status:document.getElementById('ai-import-drop-status').textContent};
      });
      assert(uploadInput.dragging&&uploadInput.dragCleared&&uploadInput.files.length===3&&uploadInput.files.some(item=>item.name==='拖拽线索.csv'&&item.kind==='csv')&&uploadInput.files.some(item=>item.name==='粘贴截图.png'&&item.kind==='image')&&uploadInput.files.some(item=>item.name.startsWith('粘贴表格-')&&item.kind==='csv')&&uploadInput.status.includes('已粘贴'),`拖拽或粘贴没有进入统一文件队列 ${JSON.stringify(uploadInput)}`);
      await page.evaluate(()=>window.DashboardAiImport.reset());
      await page.screenshot({path:path.join(output,'upload-reference.png'),fullPage:false});
      await page.evaluate(()=>{
        const tableData=new DataTransfer();
        tableData.setData('text/plain','日期\t公司名称\t联系人\n2027-12-02\t粘贴表格物流公司\tAmy');
        document.getElementById('ai-import-drop').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:tableData}));
      });
      await page.click('#ai-import-start');
      await page.waitForFunction(()=>!document.getElementById('ai-import-review-stage').hidden);
      const pastedTable=await page.evaluate(()=>({rows:window.DashboardAiImport.state.rows.length,company:window.DashboardAiImport.state.rows[0]?.values.company,contact:window.DashboardAiImport.state.rows[0]?.values.contact,error:window.DashboardAiImport.state.rows[0]?.error}));
      assert(pastedTable.rows===1&&pastedTable.company==='粘贴表格物流公司'&&pastedTable.contact==='Amy'&&!pastedTable.error,`Excel单元格粘贴没有完成确定性解析 ${JSON.stringify(pastedTable)}`);
      await page.evaluate(()=>window.DashboardAiImport.reset());

      const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlQFZkAAAAASUVORK5CYII=','base64');
      await page.evaluate(fixture=>{
        window.eventAiImportTest.writeConfig({baseUrl:'https://qa.invalid/v1',apiKey:'qa-key',workbenchModel:'qa-workbench',workbenchDepth:'deep',workbenchThreshold:.85});
        window.__EVENT_AI_MOCK_FETCH=()=>new Promise(resolve=>{window.__AI_PROGRESS_RELEASE=()=>resolve({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({rows:[{source_row:1,values:{date:'2027-11-19',company:'进度测试物流公司',contact:'Emily',phone:'13800001999',tier1:fixture.tier1,tier2:fixture.tier2,activity:fixture.activity,demand:'美国清关'},confidence:.93,warnings:[]}]})}}]})});});
        window.DashboardAiImport.open('lead');
      },fixture);
      await page.setInputFiles('#ai-import-file',{name:'进度测试截图.png',mimeType:'image/png',buffer:png});
      await page.click('#ai-import-start');
      await page.waitForFunction(()=>!document.getElementById('ai-import-processing-stage').hidden&&window.DashboardAiImport.state.progressStage==='AI结构化提取');
      await page.waitForTimeout(700);
      const progress=await page.evaluate(()=>({value:window.DashboardAiImport.state.progressValue,percent:document.getElementById('ai-import-meter-percent').textContent,aria:document.querySelector('.ai-import-meter').getAttribute('aria-valuenow'),stage:document.getElementById('ai-import-processing-stage-label').textContent,detail:document.getElementById('ai-import-processing-detail').textContent,elapsed:document.getElementById('ai-import-processing-elapsed').textContent,eta:document.getElementById('ai-import-processing-eta').textContent,logs:[...document.querySelectorAll('#ai-import-processing-log li')].map(node=>node.textContent.trim())}));
      assert(progress.value>0&&progress.value<100&&Number(progress.aria)<100&&progress.stage==='AI结构化提取'&&progress.detail.includes('进度测试截图')&&progress.elapsed.includes('已用时')&&progress.eta.includes('预计')&&progress.logs.length>=2,`运行中进度、ETA或处理动态不完整 ${JSON.stringify(progress)}`);
      await page.screenshot({path:path.join(output,'processing-reference.png'),fullPage:false});
      await page.evaluate(()=>window.__AI_PROGRESS_RELEASE());
      await page.waitForFunction(()=>!document.getElementById('ai-import-review-stage').hidden);
      const completedProgress=await page.evaluate(()=>({value:window.DashboardAiImport.state.progressValue,percent:document.getElementById('ai-import-meter-percent').textContent,eta:document.getElementById('ai-import-processing-eta').textContent}));
      assert(completedProgress.value===100&&completedProgress.percent==='100%'&&completedProgress.eta==='已完成',`复核页生成后进度没有正确完成 ${JSON.stringify(completedProgress)}`);
      await page.evaluate(()=>window.DashboardAiImport.close());

      await page.evaluate(()=>{
        window.__EVENT_AI_MOCK_FETCH=async()=>{throw new Error('QA模拟模型服务超时');};
        window.DashboardAiImport.open('lead');
      });
      await page.setInputFiles('#ai-import-file',{name:'失败原因测试.png',mimeType:'image/png',buffer:png});
      await page.click('#ai-import-start');
      await page.waitForFunction(()=>!document.getElementById('ai-import-review-stage').hidden);
      await page.click('.ai-import-file-state.error');
      const failure=await page.evaluate(()=>({status:document.querySelector('.ai-import-file-state.error')?.textContent.trim(),detail:document.querySelector('.ai-import-failure')?.textContent||'',retry:!!document.querySelector('[data-ai-retry-source]')}));
      assert(failure.status==='识别失败'&&failure.detail.includes('QA模拟模型服务超时')&&failure.detail.includes('失败阶段')&&failure.detail.includes('建议处理')&&failure.retry,`识别失败原因没有可点击展开 ${JSON.stringify(failure)}`);
      await page.screenshot({path:path.join(output,'failure-reference.png'),fullPage:false});
      await page.evaluate(fixture=>{window.__EVENT_AI_MOCK_FETCH=async()=>({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({rows:[{source_row:1,values:{date:'2027-11-20',company:'重试成功物流公司',tier1:fixture.tier1,tier2:fixture.tier2},confidence:.94,warnings:[]}]})}}]})});},fixture);
      await page.click('[data-ai-retry-source]');
      await page.waitForFunction(()=>!document.getElementById('ai-import-review-stage').hidden&&window.DashboardAiImport.state.files[0]?.status==='done');
      const retry=await page.evaluate(()=>({rows:window.DashboardAiImport.state.rows.length,status:window.DashboardAiImport.state.files[0]?.status,company:window.DashboardAiImport.state.rows[0]?.values.company}));
      assert(retry.rows===1&&retry.status==='done'&&retry.company==='重试成功物流公司',`失败文件重新识别没有恢复 ${JSON.stringify(retry)}`);
      await page.evaluate(()=>window.DashboardAiImport.close());
    }

    const samples={
      activity:csv([
        ['活动名称','活动品牌','开始日期','结束日期','报名截止','活动类型','活动形式','届数','举办周期','主办方','承办/协办单位','举办国家','举办省份','举办城市','举办区县','场馆','官方网站','报名链接','目标行业','目标观众','活动简介','展览面积','展商数','观众数','专业观众占比','覆盖国家','规模数据来源','一级渠道','二级渠道','目标线索','有效客户数','商机','展会付出','差旅','人力','活动复盘备注'],
        [`QA智能导入活动-${viewport.name}`,'IM GLOBAL 测试系列','2027-11-18','2027-11-20','2027-10-31','展会','线下','第8届','每年一届','测试主办方','测试协办方','中国','广东','深圳','福田区','深圳会展中心','https://event.example','https://event.example/register','跨境物流','货代与跨境卖家','活动库完整字段回归样例','12000','360','18000','78','12','活动官网',fixture.tier1,fixture.tier2,'60','20','5','20000','3000','2000','自动回归样例']
      ]),
      lead:csv([
        ['日期','一级渠道','二级渠道','三级渠道/市场活动','公司名称','联系人','电话','产品需求','跟进人'],
        ['2027-11-01',fixture.tier1,fixture.tier2,fixture.activity,`海桥供应链-${viewport.name}-1`,'张伟','13800001001','数码配件','吴涛'],
        ['2027-11-02',fixture.tier1,fixture.tier2,fixture.activity,`海桥供应链-${viewport.name}-2`,'陈敏','13800001002','清关T11','吴涛'],
        ['2027-11-03',fixture.tier1,fixture.tier2,fixture.activity,`海桥供应链-${viewport.name}-3`,'王芳','13800001003','','吴涛'],
        ['2027-11-04',fixture.tier1,fixture.tier2,fixture.activity,`海桥供应链-${viewport.name}-4`,'李明','13800001004','海外仓','吴涛'],
        ['2027-11-05',fixture.tier1,fixture.tier2,fixture.activity,`海桥供应链-${viewport.name}-5`,'赵敏','13800001005','','吴涛'],
        ['2027-11-05',fixture.tier1,fixture.tier2,fixture.activity,`海桥供应链-${viewport.name}-5`,'赵敏','13800001005','','吴涛']
      ]),
      revenue:csv([
        ['客户简称','月份','金额'],
        [fixture.customer,'2027-11','123456.78']
      ]),
      exposure:csv([
        ['统计时间','区域分类','媒体渠道','发布数量','阅读/曝光/覆盖数量','点赞量&评论&互动','归属人'],
        ['2027年11月8日 星期一','国内','公众号','2','3580','126','市场部'],
        ['2027年11月9日 星期二','国内','未建档媒体','1','120','8','市场部']
      ])
    };

    const moduleReports={};
    for(const module of ['activity','lead','revenue','exposure']){
      await page.evaluate(module=>{
        const mapping={activity:['entry-act','act-import'],lead:['entry-lead','lead-import'],revenue:['entry-rev','rev-import'],exposure:['entry-exp','exp-import']};
        showView(mapping[module][0]);document.getElementById(mapping[module][1]).click();
      },module);
      await page.waitForSelector('#ai-import-modal.show');
      assert(await page.locator(`[data-ai-import-module="${module}"]`).evaluate(node=>node.classList.contains('active')),`${viewport.name}/${module}: 页面入口没有预选当前模块`);
      await page.setInputFiles('#ai-import-file',{name:`qa-${module}.csv`,mimeType:'text/csv',buffer:Buffer.from(samples[module])});
      await page.click('#ai-import-start');
      await page.waitForFunction(()=>!document.getElementById('ai-import-review-stage').hidden);
      await page.waitForSelector('#ai-import-table tbody tr');
      const report=await page.evaluate(()=>{
        const head=document.querySelector('.ai-import-head');
        const titleGroup=head?.firstElementChild;
        const actions=document.querySelector('.ai-import-head-actions');
        const close=document.getElementById('ai-import-close');
        const headStyle=head?getComputedStyle(head):null;
        const actionsStyle=actions?getComputedStyle(actions):null;
        return({
        module:window.DashboardAiImport.state.module,
        rows:window.DashboardAiImport.state.rows.length,
        errors:window.DashboardAiImport.state.rows.filter(row=>row.status==='error').length,
        review:window.DashboardAiImport.state.rows.filter(row=>row.status==='review').length,
        duplicates:window.DashboardAiImport.state.rows.filter(row=>row.status==='duplicate').length,
        eligible:window.DashboardAiImport.state.rows.filter(row=>row.selected&&!row.error&&(!row.warning||row.reviewAccepted)&&(!row.duplicate||row.duplicateAction!=='skip')).length,
        modalWidth:document.getElementById('ai-import-modal').getBoundingClientRect().width,
        shellWidth:document.querySelector('.ai-import-shell').getBoundingClientRect().width,
        documentOverflow:document.documentElement.scrollWidth-innerWidth,
        tableInternalOverflow:document.querySelector('.ai-import-table-scroll').scrollWidth-document.querySelector('.ai-import-table-scroll').clientWidth,
        footerVisible:!!document.querySelector('.ai-import-footer')?.offsetParent,
        headVisible:!!document.querySelector('.ai-import-head')?.offsetParent,
        headTop:head?.getBoundingClientRect().top,
        headLeft:head?.getBoundingClientRect().left,
        headWidth:head?.getBoundingClientRect().width,
        headHeight:head?.getBoundingClientRect().height,
        titleWidth:titleGroup?.getBoundingClientRect().width,
        actionsLeft:actions?.getBoundingClientRect().left,
        actionsWidth:actions?.getBoundingClientRect().width,
        closeLeft:close?.getBoundingClientRect().left,
        closeWidth:close?.getBoundingClientRect().width,
        headDisplay:headStyle?.display,
        headPosition:headStyle?.position,
        actionsDisplay:actionsStyle?.display,
        actionsMarginLeft:actionsStyle?.marginLeft,
        actionsPosition:actionsStyle?.position,
        moduleLabel:document.querySelector('.ai-import-eyebrow')?.textContent.trim()
        ,activityFields:window.DashboardAiImport.state.module==='activity'?[...document.querySelectorAll('#ai-import-table thead th')].map(node=>node.textContent.trim()):[]
        ,activityObject:window.DashboardAiImport.state.module==='activity'?window.DashboardAiImport.state.rows[0]?.obj:null
      });});
      assert(report.module===module&&report.rows>0&&report.errors===(module==='exposure'?1:0),`${viewport.name}/${module}: 本地解析或模块切换失败 ${JSON.stringify(report)}`);
      assert(report.documentOverflow<=1&&report.modalWidth<=viewport.width+1&&report.shellWidth<=viewport.width+1,`${viewport.name}/${module}: 工作台产生页面级横向溢出 ${JSON.stringify(report)}`);
      assert(report.footerVisible,`${viewport.name}/${module}: 确认操作栏不可见`);
      assert(report.headVisible&&report.headTop>=-1,`${viewport.name}/${module}: 工作台标题区离开视口 ${JSON.stringify(report)}`);
      assert(report.headHeight<=76,`${viewport.name}/${module}: 工作台标题区高度未压缩 ${JSON.stringify(report)}`);
      assert(viewport.width<=680||report.closeLeft>viewport.width*.72,`${viewport.name}/${module}: 关闭按钮没有位于标题右侧 ${JSON.stringify(report)}`);
      moduleReports[module]=report;

      if(module==='activity'){
        const record=report.activityObject||{},event=record.event_library||{},operation=record.activity||{};
        assert(report.activityFields.includes('活动品牌/系列')&&report.activityFields.includes('主办方')&&report.activityFields.includes('目标观众/客户')&&report.activityFields.includes('展览面积（㎡）')&&report.activityFields.includes('活动日程')&&report.activityFields.includes('历届公开数据'),`${viewport.name}/activity: AI控制台没有展示活动库完整字段 ${JSON.stringify(report.activityFields)}`);
        assert(event.brand==='IM GLOBAL 测试系列'&&event.start_date==='2027-11-18'&&event.end_date==='2027-11-20'&&event.registration_deadline==='2027-10-31'&&event.organizer==='测试主办方'&&event.country==='中国'&&event.city==='深圳'&&event.website==='https://event.example'&&event.audience==='货代与跨境卖家'&&event.scale?.area===12000&&event.scale?.professional_pct===78&&operation.target===60&&operation.cost_exhibition===20000&&operation.cost_travel===3000,`${viewport.name}/activity: 活动库字段或经营字段映射不一致 ${JSON.stringify(record)}`);
      }

      if(viewport.name==='reference'&&module==='activity'){
        const rollbackBefore=await page.evaluate(()=>{
          window.__AI_IMPORT_QA_PERSIST=window.persist;
          window.__AI_IMPORT_QA_CLOUD=window.DASHBOARD_CLOUD;
          window.DASHBOARD_CLOUD=true;
          window.persist=()=>Promise.reject(new Error('QA模拟云端保存失败'));
          return state.data.activities.length;
        });
        await page.click('#ai-import-confirm');
        await page.waitForFunction(before=>state.data.activities.length===before&&document.getElementById('toast')?.textContent.includes('已撤销本次更改'),rollbackBefore);
        const rollback=await page.evaluate(before=>({
          rows:state.data.activities.length,
          reviewVisible:!document.getElementById('ai-import-review-stage').hidden,
          successHidden:document.getElementById('ai-import-success-stage').hidden,
          message:document.getElementById('toast')?.textContent||'',
          before
        }),rollbackBefore);
        assert(rollback.rows===rollback.before&&rollback.reviewVisible&&rollback.successHidden,`${viewport.name}/activity: 云端保存失败没有完整回滚 ${JSON.stringify(rollback)}`);
        moduleReports.activity.rollback=rollback;
        await page.evaluate(()=>{window.persist=window.__AI_IMPORT_QA_PERSIST;window.DASHBOARD_CLOUD=window.__AI_IMPORT_QA_CLOUD;delete window.__AI_IMPORT_QA_PERSIST;delete window.__AI_IMPORT_QA_CLOUD;});
        const commitBefore=await page.evaluate(()=>({events:state.data.event_library.length,activities:state.data.activities.length}));
        await page.click('#ai-import-confirm');
        await page.waitForFunction(()=>!document.getElementById('ai-import-success-stage').hidden);
        const committed=await page.evaluate(({events,activities})=>{
          const event=state.data.event_library.find(item=>item.name==='QA智能导入活动-reference'&&item.start_date==='2027-11-18');
          const activity=state.data.activities.find(item=>item.name==='QA智能导入活动-reference'&&item.date==='2027-11-18');
          return{eventDelta:state.data.event_library.length-events,activityDelta:state.data.activities.length-activities,event,activity,linked:!!(event&&activity&&(event.channel_codes||[]).includes(activity.code))};
        },commitBefore);
        assert(committed.eventDelta===1&&committed.activityDelta===1&&committed.linked&&committed.event?.organizer==='测试主办方'&&committed.event?.scale?.professional_pct===78&&committed.activity?.target===60,`${viewport.name}/activity: 确认导入后活动档案、经营记录或关联编码不一致 ${JSON.stringify(committed)}`);
        moduleReports.activity.committed={eventDelta:committed.eventDelta,activityDelta:committed.activityDelta,linked:committed.linked};
      }

      if(module==='lead'){
        assert(report.rows===6&&report.duplicates===1&&report.eligible===5,`${viewport.name}/lead: 重复识别结果不正确 ${JSON.stringify(report)}`);
        const semantic=await page.evaluate(()=>{const row=window.DashboardAiImport.state.rows[0];return{profile:row.values.customer_profile,demand:row.values.demand,objProfile:row.obj.customer_profile,objDemand:row.obj.demand,demandDiagnostic:row.fieldDiagnostics.demand,profileDiagnostic:row.fieldDiagnostics.customer_profile,headers:[...document.querySelectorAll('#ai-import-table thead th')].map(node=>node.textContent.trim())};});
        assert(semantic.profile==='数码配件'&&!semantic.demand&&semantic.objProfile==='数码配件'&&!semantic.objDemand&&semantic.demandDiagnostic.status==='standardized'&&semantic.demandDiagnostic.reason.includes('移至客户画像')&&semantic.profileDiagnostic.status==='standardized'&&semantic.headers.includes('客户画像 / 主营品类')&&semantic.headers.includes('适配产品需求'),`${viewport.name}/lead: 客户画像与公司产品需求未正确分流 ${JSON.stringify(semantic)}`);
        await page.selectOption('#ai-import-batch-field','tier2');
        let cascade=await page.evaluate(()=>({options:[...document.querySelectorAll('#ai-import-batch-input option')].slice(1).map(option=>option.value),expected:state.data.channels.tier2.filter(row=>row.active!==false&&state.data.channels.tier1.find(parent=>parent.name===window.DashboardAiImport.state.rows[0].values.tier1)?.id===row.tier1_id).map(row=>row.name),disabled:document.getElementById('ai-import-batch-input').disabled}));
        assert(!cascade.disabled&&JSON.stringify(cascade.options.sort())===JSON.stringify(cascade.expected.sort()),`${viewport.name}/lead: 二级渠道批量选项没有按一级渠道过滤 ${JSON.stringify(cascade)}`);
        await page.evaluate(()=>{const input=document.getElementById('ai-import-fill-blanks');input.checked=false;input.dispatchEvent(new Event('change',{bubbles:true}));});
        await page.selectOption('#ai-import-batch-field','tier1');
        await page.selectOption('#ai-import-batch-input',fixture.alternateTier1);
        await page.click('#ai-import-apply-batch');
        cascade=await page.evaluate(()=>({tier1:window.DashboardAiImport.state.rows.map(row=>row.values.tier1),tier2:window.DashboardAiImport.state.rows.map(row=>row.values.tier2),activity:window.DashboardAiImport.state.rows.map(row=>row.values.activity)}));
        assert(cascade.tier1.every(value=>value===fixture.alternateTier1)&&cascade.tier2.every(value=>!value)&&cascade.activity.every(value=>!value),`${viewport.name}/lead: 批量修改一级渠道后未清空失效的二级或三级渠道 ${JSON.stringify(cascade)}`);
        await page.selectOption('#ai-import-batch-field','tier2');
        cascade=await page.evaluate(()=>({options:[...document.querySelectorAll('#ai-import-batch-input option')].slice(1).map(option=>option.value),expected:state.data.channels.tier2.filter(row=>row.active!==false&&state.data.channels.tier1.find(parent=>parent.name===window.DashboardAiImport.state.rows[0].values.tier1)?.id===row.tier1_id).map(row=>row.name),disabled:document.getElementById('ai-import-batch-input').disabled}));
        assert(!cascade.disabled&&cascade.options.includes(fixture.alternateTier2)&&JSON.stringify(cascade.options.sort())===JSON.stringify(cascade.expected.sort()),`${viewport.name}/lead: 更换一级渠道后未刷新对应二级渠道 ${JSON.stringify(cascade)}`);
        await page.selectOption('#ai-import-batch-input',fixture.alternateTier2);
        await page.click('#ai-import-apply-batch');
        assert(await page.evaluate(value=>window.DashboardAiImport.state.rows.every(row=>row.values.tier2===value),fixture.alternateTier2),`${viewport.name}/lead: 级联二级渠道未批量写入`);
        await page.locator('[data-ai-row][data-ai-field="tier1"]').first().selectOption(fixture.tier1);
        await page.selectOption('#ai-import-batch-field','tier2');
        cascade=await page.evaluate(()=>({disabled:document.getElementById('ai-import-batch-input').disabled,placeholder:document.querySelector('#ai-import-batch-input option')?.textContent,rowTier2:window.DashboardAiImport.state.rows[0].values.tier2,rowActivity:window.DashboardAiImport.state.rows[0].values.activity}));
        assert(cascade.disabled&&cascade.placeholder.includes('统一一级渠道')&&!cascade.rowTier2&&!cascade.rowActivity,`${viewport.name}/lead: 混合一级渠道时未锁定二级批量选择或未清理单行子渠道 ${JSON.stringify(cascade)}`);
        await page.evaluate(fixture=>{window.DashboardAiImport.state.rows.forEach(row=>{row.values.tier1=fixture.tier1;row.values.tier2=fixture.tier2;row.values.activity=fixture.activity;});window.DashboardAiImport.recalculate();},fixture);
        await page.click('#ai-import-settings>summary');
        await page.check('#ai-import-exclude-duplicates');
        await page.click('#ai-import-apply-rules');
        let rules=await page.evaluate(()=>({selected:window.DashboardAiImport.state.rows.filter(row=>row.selected).length,eligible:document.getElementById('ai-import-confirm').textContent,open:document.getElementById('ai-import-settings').open,badge:document.getElementById('ai-import-settings-badge').textContent}));
        assert(rules.selected===5&&rules.eligible.includes('5 条')&&!rules.open&&rules.badge==='1',`${viewport.name}/lead: 剔除疑似重复规则失效 ${JSON.stringify(rules)}`);
        await page.click('#ai-import-settings>summary');
        await page.click('#ai-import-select-all-reset');
        rules=await page.evaluate(()=>({selected:window.DashboardAiImport.state.rows.filter(row=>row.selected).length,badgeHidden:document.getElementById('ai-import-settings-badge').hidden}));
        assert(rules.selected===6&&rules.badgeHidden,`${viewport.name}/lead: 导入设置恢复全选失效 ${JSON.stringify(rules)}`);
        await page.click('#ai-import-settings>summary');
        await page.selectOption('#ai-import-select-preset','ready');
        let selection=await page.evaluate(()=>window.DashboardAiImport.state.rows.filter(row=>row.selected).length);
        assert(selection===5,`${viewport.name}/lead: 选择可直接导入数量不正确 ${selection}`);
        await page.click('#ai-import-settings>summary');
        await page.selectOption('#ai-import-select-preset','duplicates');
        selection=await page.evaluate(()=>window.DashboardAiImport.state.rows.filter(row=>row.selected).length);
        assert(selection===1,`${viewport.name}/lead: 选择疑似重复数量不正确 ${selection}`);
        await page.click('#ai-import-settings>summary');
        await page.selectOption('#ai-import-select-preset','none');
        selection=await page.evaluate(()=>window.DashboardAiImport.state.rows.filter(row=>row.selected).length);
        assert(selection===0,`${viewport.name}/lead: 清空选择失败 ${selection}`);
        await page.click('#ai-import-settings>summary');
        await page.selectOption('#ai-import-select-preset','all');
        await page.evaluate(()=>{const input=document.getElementById('ai-import-fill-blanks');input.checked=true;input.dispatchEvent(new Event('change',{bubbles:true}));});
        await page.selectOption('#ai-import-batch-field','demand');
        await page.selectOption('#ai-import-batch-input','清转派');
        await page.click('#ai-import-apply-batch');
        const batch=await page.evaluate(()=>({filled:window.DashboardAiImport.state.rows.filter(row=>row.values.demand==='清转派').length,undoDisabled:document.getElementById('ai-import-undo').disabled}));
        assert(batch.filled===4&&!batch.undoDisabled,`${viewport.name}/lead: 批量仅填空白或撤销入口失效 ${JSON.stringify(batch)}`);
        await page.click('#ai-import-undo');
        if(viewport.name==='reference'){
          await page.screenshot({path:path.join(output,'implementation-reference.png'),fullPage:false});
          await page.click('#ai-import-draft');
          assert(await page.evaluate(()=>!!localStorage.getItem('dashboard-ai-import-draft-v1')),'草稿没有写入本地存储');
        }
      }
      if(module==='exposure'){
        const normalized=await page.evaluate(()=>{const row=window.DashboardAiImport.state.rows[0];return{date:row?.values.date,channel:row?.values.channel,dateSource:row?.fieldDiagnostics?.date?.sourceValue,dateStatus:row?.fieldDiagnostics?.date?.status,channelSource:row?.fieldDiagnostics?.channel?.sourceValue,channelStatus:row?.fieldDiagnostics?.channel?.status,option:document.querySelector('[data-ai-field="channel"] option:checked')?.textContent||'',diagnostics:document.querySelector('.ai-import-diagnostics')?.textContent||''};});
        assert(normalized.date==='2027-11-08'&&normalized.channel&&normalized.channel!=='公众号'&&normalized.dateSource.includes('星期一')&&normalized.dateStatus==='standardized'&&normalized.channelSource==='公众号'&&normalized.channelStatus==='standardized'&&normalized.option.includes(normalized.channel)&&normalized.diagnostics.includes(`公众号 → ${normalized.channel}`)&&normalized.diagnostics.includes('已标准化'),`${viewport.name}/exposure: 中文日期或渠道同义词未正确标准化 ${JSON.stringify(normalized)}`);
        await page.locator('[data-ai-row-open]').nth(1).locator('td').last().click();
        const unmatched=await page.evaluate(()=>{const row=window.DashboardAiImport.state.rows[1];return{status:row?.status,error:row?.error,source:row?.fieldDiagnostics?.channel?.sourceValue,diagnosticStatus:row?.fieldDiagnostics?.channel?.status,option:document.querySelectorAll('[data-ai-field="channel"]')[1]?.selectedOptions?.[0]?.textContent||'',inspector:document.querySelector('.ai-import-diagnostics')?.textContent||'',eligible:document.getElementById('ai-import-confirm')?.textContent||''};});
        assert(unmatched.status==='error'&&unmatched.error.includes('未建档媒体')&&unmatched.source==='未建档媒体'&&unmatched.diagnosticStatus==='unmatched_option'&&unmatched.option.includes('未匹配：未建档媒体')&&unmatched.inspector.includes('未匹配选项')&&unmatched.eligible.includes('1 条'),`${viewport.name}/exposure: 未匹配渠道没有显示原值或仍被计入可导入 ${JSON.stringify(unmatched)}`);
        await page.click('#ai-import-settings>summary');
        await page.check('#ai-import-exclude-issues');
        await page.click('#ai-import-apply-rules');
        const issueRule=await page.evaluate(()=>({selected:window.DashboardAiImport.state.rows.filter(row=>row.selected).length,errorSelected:window.DashboardAiImport.state.rows[1]?.selected,confirm:document.getElementById('ai-import-confirm').textContent}));
        assert(issueRule.selected===1&&!issueRule.errorSelected&&issueRule.confirm.includes('1 条'),`${viewport.name}/exposure: 剔除异常规则失效 ${JSON.stringify(issueRule)}`);
      }
      await page.evaluate(()=>{window.DashboardAiImport.reset();window.DashboardAiImport.close();});
    }

    if(viewport.name==='reference'){
      const exclusionRows=[
        ['统计时间','区域分类','媒体渠道','发布数量','阅读/曝光/覆盖数量'],
        ...Array.from({length:12},(_,index)=>[`2099-01-${String(index+1).padStart(2,'0')}`,fixture.exposureRegion,fixture.exposure,'1',String(100+index)]),
        ...Array.from({length:362},()=>['2099-01-01',fixture.exposureRegion,fixture.exposure,'1','100'])
      ];
      await page.evaluate(()=>window.DashboardAiImport.open('exposure'));
      await page.setInputFiles('#ai-import-file',{name:'qa-374-rows.csv',mimeType:'text/csv',buffer:Buffer.from(csv(exclusionRows))});
      await page.click('#ai-import-start');
      await page.waitForFunction(()=>!document.getElementById('ai-import-review-stage').hidden);
      await page.click('#ai-import-settings>summary');
      await page.screenshot({path:path.join(output,'settings-reference.png'),fullPage:false});
      await page.check('#ai-import-exclude-duplicates');
      await page.click('#ai-import-apply-rules');
      const exclusion=await page.evaluate(()=>({rows:window.DashboardAiImport.state.rows.length,duplicates:window.DashboardAiImport.state.rows.filter(row=>row.duplicate).length,selected:window.DashboardAiImport.state.rows.filter(row=>row.selected).length,count:document.getElementById('ai-import-selected-count').textContent,toast:document.getElementById('toast')?.textContent||''}));
      assert(exclusion.rows===374&&exclusion.duplicates===362&&exclusion.selected===12&&exclusion.count.includes('12 条')&&exclusion.toast.includes('剔除 362 条'),`374 条真实规模剔除重复逻辑失效 ${JSON.stringify(exclusion)}`);
      await page.evaluate(()=>window.DashboardAiImport.close());

      await page.evaluate(fixture=>{
        window.eventAiImportTest.writeConfig({baseUrl:'https://qa.invalid/v1',apiKey:'qa-key',eventModel:'qa-event',dashboardModel:'qa-dashboard',exposureModel:'qa-exposure',workbenchModel:'qa-workbench',workbenchFallbackModel:'qa-workbench-backup',workbenchDepth:'deep',workbenchThreshold:.85});
        window.__EVENT_AI_MOCK_FETCH=async()=>({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({rows:[{source_row:1,values:{date:'2027-11-19',company:'截图识别物流公司',contact:'Emily',phone:'13800001999',tier1:fixture.tier1,tier2:fixture.tier2,activity:fixture.activity,demand:'美国清关'},confidence:.93,warnings:[]}]})}}]})});
        window.DashboardAiImport.open('lead');
      },fixture);
      const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlQFZkAAAAASUVORK5CYII=','base64');
      await page.setInputFiles('#ai-import-file',{name:'客户截图.png',mimeType:'image/png',buffer:png});
      await page.click('#ai-import-start');
      await page.waitForFunction(()=>!document.getElementById('ai-import-review-stage').hidden);
      const visual=await page.evaluate(()=>({rows:window.DashboardAiImport.state.rows.length,status:window.DashboardAiImport.state.rows[0]?.status,company:window.DashboardAiImport.state.rows[0]?.values.company,preview:!!document.querySelector('.ai-import-evidence img'),request:window.DashboardAiImport.state.lastAiRequest||null,config:window.eventAiImportTest.readConfig('workbench')}));
      assert(visual.rows===1&&visual.status==='ready'&&visual.company==='截图识别物流公司'&&visual.preview&&visual.config.model==='qa-workbench'&&visual.config.fallbackModel==='qa-workbench-backup'&&visual.config.workbenchDepth==='deep'&&visual.config.workbenchThreshold===.85,`视觉AI识别或AI控制台配置回读失败 ${JSON.stringify(visual)}`);
      await page.evaluate(()=>window.DashboardAiImport.close());

      await page.evaluate(fixture=>{
        window.__EVENT_AI_MOCK_FETCH=async()=>({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({rows:[{source_row:1,values:{date:'2027-11-20',company:'低置信度物流公司',contact:'Alex',phone:'13800002000',tier1:fixture.tier1,tier2:fixture.tier2,activity:fixture.activity,demand:'美国清关'},confidence:.8,warnings:[]}]})}}]})});
        window.DashboardAiImport.open('lead');
      },fixture);
      await page.setInputFiles('#ai-import-file',{name:'低置信度客户截图.png',mimeType:'image/png',buffer:png});
      await page.click('#ai-import-start');
      await page.waitForFunction(()=>!document.getElementById('ai-import-review-stage').hidden);
      const strictReview=await page.evaluate(()=>({status:window.DashboardAiImport.state.rows[0]?.status,warning:window.DashboardAiImport.state.rows[0]?.warning,eligible:window.DashboardAiImport.state.rows.filter(row=>row.selected&&!row.error&&(!row.warning||row.reviewAccepted)&&(!row.duplicate||row.duplicateAction!=='skip')).length}));
      assert(strictReview.status==='review'&&strictReview.warning.includes('低于 85%')&&strictReview.eligible===0,`85%阈值没有拦截80%置信度记录 ${JSON.stringify(strictReview)}`);
      await page.evaluate(()=>window.DashboardAiImport.close());
    }

    assert(!errors.length,`${viewport.name}: 浏览器控制台错误 ${errors.join(' | ')}`);
    results.push({viewport:viewport.name,moduleReports});
    await page.close();
  }

  const comparison=await browser.newPage({viewport:{width:1536,height:1080},deviceScaleFactor:1});
  await comparison.goto(require('url').pathToFileURL(path.join(output,'comparison.html')).href);
  await comparison.waitForFunction(()=>[...document.images].every(image=>image.complete&&image.naturalWidth>0));
  await comparison.screenshot({path:path.join(output,'comparison.png'),fullPage:true});
  const version=readSourceVersion(path.join(__dirname,'..','index.html'));
  await comparison.close();
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({version,url,results,comparison:path.join(output,'comparison.png')},null,2));
  await browser.close();
  console.log(JSON.stringify({ok:true,report:path.join(output,'report.json'),screenshot:path.join(output,'implementation-reference.png'),comparison:path.join(output,'comparison.png')},null,2));
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
