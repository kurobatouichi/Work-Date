const fs = require('fs');
const path = require('path');
const {pathToFileURL} = require('url');
const {chromium} = require('./qa-browser');

const root = path.resolve(__dirname, '..');
const url = pathToFileURL(path.join(root, 'index.html')).href;

function assert(condition, message){
  if(!condition) throw new Error(message);
}
function addIsoDays(value, amount){
  const date=new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate()+amount);
  return date.toISOString().slice(0,10);
}

async function dragPointer(page, locator, side, deltaX, deltaY=0){
  const box=await locator.boundingBox();
  assert(box, '甘特色块不可见，无法模拟拖动');
  const handle=side==='start'||side==='end'?locator.locator(`[data-pm-resize="${side}"]`):null;
  const handleBox=handle?await handle.boundingBox():null;
  const x=handleBox?handleBox.x+handleBox.width/2:box.x+box.width/2;
  const y=handleBox?handleBox.y+handleBox.height/2:box.y+box.height/2;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+deltaX,y+deltaY,{steps:5});
  await page.mouse.up();
}

(async()=>{
  const browser = await chromium.launch();
  const page = await browser.newPage({viewport:{width:1396,height:1046}});
  const errors = [];
  let detailLayout = null;
  page.on('pageerror', error=>errors.push(error.message));
  page.on('console', message=>{ if(message.type()==='error') errors.push(message.text()); });
  await page.addInitScript(()=>{
    window.DASHBOARD_SKIP_NOTION_BOOTSTRAP = true;
    try{ localStorage.clear(); sessionStorage.clear(); }catch(_){}
  });
  await page.goto(url, {waitUntil:'domcontentloaded'});
  await page.waitForSelector('#kpis .kpi');

  await page.evaluate(()=>{
    state.data.projects = [];
    state.data.project_tasks = [];
    state.data.event_library = [{
      id:'event-new',
      name:'2026 最新市场活动',
      owner:'吴涛',
      start_date:'2026-11-20',
      end_date:'2026-11-22',
      tasks:[]
    },{
      id:'event-qa',
      name:'2026 展会活动试点',
      owner:'吴涛',
      start_date:'2026-09-10',
      end_date:'2026-09-12',
      tasks:[{
        id:'event-task-qa',
        title:'完成展会报名',
        owner:'文案策划',
        start_date:'2026-08-25',
        due_date:'2026-08-30',
        status:'todo',
        priority:'high',
        note:'活动库原任务'
      }]
    },{
      id:'event-old',
      name:'2024 历史市场活动',
      owner:'吴涛',
      start_date:'2024-09-03',
      end_date:'2024-09-05',
      tasks:[]
    }];
    normalizeData();
    showView('projects');
    renderAll();
  });
  await page.waitForSelector('#view-projects.active .pm-empty-state');
  assert(await page.locator('.pm-empty-state h3').textContent()==='开一个新的市场项目管理', '空状态标题未更新');
  assert(await page.locator('.pm-empty-state p').count()===0, '空状态仍显示活动库说明');
  assert(await page.locator('.pm-hero [data-pm-new-project]').count()===1, '项目页右侧缺少新增项目入口');
  assert(await page.locator('button.pm-kpi[data-pm-kpi-detail]').count()===4, '4张指标卡没有全部改为可点击按钮');
  const emptyDetails=[
    ['active','进行中项目','目前没有进行中的项目'],
    ['tasks','整体任务','目前还没有项目任务'],
    ['overdue','逾期任务','当前没有逾期任务'],
    ['blocked','阻塞项目','当前没有阻塞项目']
  ];
  for(const [type,title,empty] of emptyDetails){
    await page.click(`[data-pm-kpi-detail="${type}"]`);
    assert(await page.locator('#pm-detail-modal-title').textContent()===title, `${title}明细弹窗标题错误`);
    assert(await page.locator('.pm-detail-empty b').textContent()===empty, `${title}空状态错误`);
    await page.click('.pm-detail-modal [data-pm-close-modal]');
  }

  await page.click('.pm-hero [data-pm-new-project]');
  assert(await page.locator('#pm-project-modal-title').textContent()==='新增项目', '项目弹窗仍使用展会限定标题');
  assert(!await page.locator('[data-pm-form="project"] select[name="event_id"]').getAttribute('required'), '关联市场活动仍为必填');
  const eventOptionIds=await page.locator('[data-pm-form="project"] select[name="event_id"] option').evaluateAll(options=>options.map(option=>option.value).filter(Boolean));
  assert(JSON.stringify(eventOptionIds.slice(0,3))===JSON.stringify(['event-new','event-qa','event-old']), `市场活动没有按日期倒序: ${JSON.stringify(eventOptionIds)}`);
  await page.fill('[data-pm-event-query]', '历史');
  const filteredEventIds=await page.locator('[data-pm-form="project"] select[name="event_id"] option').evaluateAll(options=>options.filter(option=>option.value&&!option.hidden&&!option.disabled).map(option=>option.value));
  assert(JSON.stringify(filteredEventIds)===JSON.stringify(['event-old']), `市场活动搜索未生效: ${JSON.stringify(filteredEventIds)}`);
  await page.fill('[data-pm-event-query]', '');
  await page.fill('[data-pm-form="project"] input[name="name"]', '2026 官网改版项目');
  await page.fill('[data-pm-form="project"] input[name="start_date"]', '2026-08-01');
  await page.fill('[data-pm-form="project"] input[name="end_date"]', '2026-09-30');
  await page.click('[data-pm-form="project"] button[type="submit"]');
  await page.waitForFunction(()=>state.data.projects.length===1 && !document.querySelector('[data-pm-form="project"]'));
  const unlinkedProject=await page.evaluate(()=>state.data.projects[0]);
  assert(unlinkedProject.event_id===''&&unlinkedProject.event_ids.length===0, '独立项目被错误关联市场活动');
  assert(unlinkedProject.type==='market', '独立项目没有使用通用市场项目类型');
  assert(await page.locator('.pm-project-summary .pm-eyebrow').textContent()==='市场项目', '项目摘要仍使用展会限定文案');
  await page.evaluate(()=>{state.data.projects=[];DashboardProjects.ui.projectId='';DashboardProjects.render();});
  await page.waitForSelector('.pm-empty-state');
  await page.click('.pm-hero [data-pm-new-project]');
  await page.fill('[data-pm-form="project"] input[name="name"]', '2026 展会活动项目');
  await page.selectOption('[data-pm-form="project"] select[name="event_id"]', 'event-qa');
  await page.fill('[data-pm-form="project"] input[name="owner"]', '吴涛');
  await page.fill('[data-pm-form="project"] textarea[name="goal"]', '依据往届数据明确目标客户画像，完成展前物料与邀约准备；展中记录高意向客户和关键反馈；展后完成线索分级、销售交接、成本核算与项目复盘，并沉淀下一届可以直接复用的执行方法。');
  await page.click('[data-pm-form="project"] button[type="submit"]');
  await page.waitForFunction(()=>state.data.projects.length===1 && !document.querySelector('[data-pm-form="project"]'));

  const project = await page.evaluate(()=>state.data.projects[0]);
  assert(project.event_id==='event-qa', '项目没有关联活动');
  assert(project.start_date==='2026-09-10'&&project.end_date==='2026-09-12', '项目没有继承活动日期');
  assert(await page.locator('[data-pm-export-gantt]').count()===1&&await page.locator('[data-pm-export-progress]').count()===1, '项目摘要没有显示甘特图和进度导出入口');
  const ganttDownloadPromise=page.waitForEvent('download');
  await page.click('[data-pm-export-gantt]');
  const ganttDownload=await ganttDownloadPromise, ganttPath=await ganttDownload.path(), ganttContent=ganttPath?fs.readFileSync(ganttPath,'utf8'):'';
  assert(ganttDownload.suggestedFilename().endsWith('-甘特图.svg'), `甘特图导出文件名错误: ${ganttDownload.suggestedFilename()}`);
  assert(ganttContent.includes('<svg')&&ganttContent.includes('2026 展会活动项目')&&ganttContent.includes('完成展会报名'), '甘特图导出内容不完整');
  const progressDownloadPromise=page.waitForEvent('download');
  await page.click('[data-pm-export-progress]');
  const progressDownload=await progressDownloadPromise, progressPath=await progressDownload.path(), progressContent=progressPath?fs.readFileSync(progressPath,'utf8'):'';
  assert(progressDownload.suggestedFilename().endsWith('-项目进度.csv'), `项目进度导出文件名错误: ${progressDownload.suggestedFilename()}`);
  assert(progressContent.includes('项目名称,2026 展会活动项目')&&progressContent.includes('完成展会报名')&&progressContent.includes('一级任务'), '项目进度导出内容不完整');
  assert(await page.locator('.pm-goal.is-collapsed').count()===1, '较长项目说明没有默认折叠');
  assert(await page.locator('[data-pm-toggle-goal]').getAttribute('aria-expanded')==='false', '项目说明折叠状态错误');
  await page.click('[data-pm-toggle-goal]');
  assert(await page.locator('.pm-goal.is-collapsed').count()===0, '项目说明无法展开');
  assert(await page.locator('[data-pm-toggle-goal]').getAttribute('aria-expanded')==='true', '项目说明展开状态没有同步');
  await page.click('[data-pm-toggle-goal]');

  await page.click('[data-pm-kpi-detail="active"]');
  assert(await page.locator('.pm-detail-item[data-pm-detail-project]').count()===1, '进行中项目明细没有显示项目');
  await page.click('.pm-detail-item[data-pm-detail-project]');
  assert(await page.locator('#pm-project-modal-title').textContent()==='编辑项目', '项目明细点击后没有进入项目编辑');
  assert(await page.locator('[data-pm-form="project"] input[name="name"]').inputValue()==='2026 展会活动项目', '项目明细打开了错误项目');
  await page.click('[data-pm-form="project"] [data-pm-close-modal]');

  await page.click('.pm-project-title-button');
  assert(await page.locator('#pm-project-modal-title').textContent()==='编辑项目', '点击项目标题没有打开编辑弹窗');
  await page.click('[data-pm-form="project"] [data-pm-close-modal]');

  await page.click('[data-pm-add-task]');
  const taskCategories=await page.locator('[data-pm-form="task"] select[name="category"] option').allTextContents();
  assert(JSON.stringify(taskCategories)===JSON.stringify(['未分类','策划准备','内容制作','设计物料','渠道推广','执行落地','线索跟进','数据复盘','其他']), `任务类别选项错误: ${JSON.stringify(taskCategories)}`);
  assert(await page.locator('[data-pm-template-select]').count()===1, '新增任务没有任务模板选择');
  assert((await page.locator('[data-pm-template-select] option').first().textContent()).includes('模板库暂无内容'), '空任务模板库没有正确提示');
  await page.fill('[data-pm-form="task"] input[name="title"]', '确认展位物料');
  await page.selectOption('[data-pm-form="task"] select[name="category"]', '设计物料');
  await page.fill('[data-pm-form="task"] input[name="owner"]', '视觉设计');
  await page.fill('[data-pm-form="task"] input[name="start_date"]', '2026-08-20');
  const linkedDueDate=await page.locator('[data-pm-form="task"] input[name="due_date"]').evaluate(input=>({min:input.min,value:input.value}));
  assert(linkedDueDate.min==='2026-08-20', `截止日期没有以开始日期作为最早可选日期: ${JSON.stringify(linkedDueDate)}`);
  assert(linkedDueDate.value==='2026-08-20', `空白截止日期没有定位到开始日期: ${JSON.stringify(linkedDueDate)}`);
  await page.fill('[data-pm-form="task"] input[name="due_date"]', '2026-08-24');
  await page.selectOption('[data-pm-form="task"] select[name="status"]', 'doing');
  await page.fill('[data-pm-form="task"] input[name="progress"]', '50');
  await page.click('[data-pm-add-subtask]');
  await page.fill('[data-pm-subtask-row]:nth-child(1) [data-pm-subtask-title]', '确认画面尺寸');
  await page.fill('[data-pm-subtask-row]:nth-child(1) [data-pm-subtask-start]', '2026-08-20');
  await page.fill('[data-pm-subtask-row]:nth-child(1) [data-pm-subtask-due]', '2026-08-22');
  await page.check('[data-pm-subtask-row]:nth-child(1) [data-pm-subtask-done]');
  await page.click('[data-pm-add-subtask]');
  await page.fill('[data-pm-subtask-row]:nth-child(2) [data-pm-subtask-title]', '完成物料打样');
  await page.fill('[data-pm-subtask-row]:nth-child(2) [data-pm-subtask-start]', '2026-08-23');
  assert(await page.locator('[data-pm-subtask-row]:nth-child(2) [data-pm-subtask-due]').getAttribute('min')==='2026-08-23', '子任务截止日期没有跟随子任务开始日期');
  await page.fill('[data-pm-subtask-row]:nth-child(2) [data-pm-subtask-due]', '2026-08-24');
  await page.check('[data-pm-save-template]');
  await page.fill('[data-pm-template-name]', '展位物料标准任务');
  await page.screenshot({path:path.join(root,'qa','project-management-task-modal-desktop.png'),fullPage:false});
  await page.click('[data-pm-form="task"] button[type="submit"]');
  await page.waitForFunction(()=>state.data.project_tasks.length===1 && !document.querySelector('[data-pm-form="task"]'));
  assert(await page.evaluate(()=>state.data.project_tasks[0]?.category)==='设计物料', '项目任务类别没有保存');
  assert(await page.evaluate(()=>state.data.project_tasks[0]?.subtasks?.length)===2, '项目任务子任务没有保存');
  assert(await page.evaluate(()=>state.data.project_tasks[0]?.subtasks?.filter(item=>item.done).length)===1, '子任务完成状态没有保存');
  assert(await page.evaluate(()=>state.data.project_tasks[0]?.subtasks?.[0]?.start_date)==='2026-08-20', '子任务开始日期没有保存');
  assert(await page.evaluate(()=>state.data.project_tasks[0]?.subtasks?.[1]?.due_date)==='2026-08-24', '子任务截止日期没有保存');
  assert(await page.evaluate(()=>state.data.task_templates?.length)===1, '新任务没有保存到任务模板库');

  await page.click('[data-pm-add-task]');
  const templateId=await page.evaluate(()=>state.data.task_templates[0].id);
  await page.selectOption('[data-pm-template-select]', templateId);
  assert(await page.locator('[data-pm-form="task"] input[name="title"]').inputValue()==='确认展位物料', '任务模板没有带入任务名称');
  assert(await page.locator('[data-pm-form="task"] select[name="category"]').inputValue()==='设计物料', '任务模板没有带入类别');
  assert(await page.locator('[data-pm-subtask-row]').count()===2, '任务模板没有带入子任务');
  assert(await page.locator('[data-pm-subtask-done]:checked').count()===1, '任务模板没有带入子任务状态');
  assert((await page.locator('[data-pm-subtask-start]').evaluateAll(inputs=>inputs.map(input=>input.value))).every(value=>!value), '任务模板错误带入了历史子任务日期');
  await page.click('[data-pm-form="task"] [data-pm-close-modal]');

  await page.locator('[data-pm-edit-task="event-task-qa"]').first().click();
  await page.waitForSelector('[data-pm-form="task"] .pm-readonly-note');
  assert(await page.locator('[data-pm-form="task"] input[name="due_date"]').getAttribute('min')==='2026-08-25', '编辑任务时截止日期没有继承开始日期下限');
  await page.fill('[data-pm-form="task"] input[name="title"]', '完成展会报名并确认回执');
  await page.selectOption('[data-pm-form="task"] select[name="category"]', '策划准备');
  await page.selectOption('[data-pm-form="task"] select[name="status"]', 'done');
  await page.fill('[data-pm-form="task"] input[name="progress"]', '100');
  await page.click('[data-pm-add-subtask]');
  await page.fill('[data-pm-subtask-row] [data-pm-subtask-title]', '归档报名回执');
  await page.click('[data-pm-form="task"] button[type="submit"]');
  await page.waitForFunction(()=>state.data.event_library.find(event=>event.id==='event-qa')?.tasks?.[0]?.status==='done' && !document.querySelector('[data-pm-form="task"]'));

  const writeback = await page.evaluate(()=>({
    eventTask:state.data.event_library.find(event=>event.id==='event-qa')?.tasks?.[0],
    projectTasks:state.data.project_tasks,
    templates:state.data.task_templates,
    projectCount:state.data.projects.length
  }));
  assert(writeback.eventTask.title==='完成展会报名并确认回执', '活动任务标题没有回写活动库');
  assert(writeback.eventTask.category==='策划准备', '活动任务类别没有回写活动库');
  assert(writeback.eventTask.progress===100, '活动任务进度没有回写活动库');
  assert(writeback.eventTask.subtasks?.[0]?.title==='归档报名回执', '活动任务子任务没有回写活动库');
  assert(writeback.projectTasks[0].category==='设计物料', '项目任务类别保存后丢失');
  assert(writeback.templates[0]?.name==='展位物料标准任务', '任务模板保存后丢失');
  assert(writeback.projectTasks.length===1, '活动任务被错误复制进项目任务数组');

  await page.evaluate(()=>{
    state.data.projects[0].health='blocked';
    DashboardProjects.render();
  });
  await page.click('[data-pm-kpi-detail="tasks"]');
  assert(await page.locator('.pm-detail-item[data-pm-detail-task]').count()===2, '整体任务明细没有显示项目任务和活动任务');
  detailLayout=await page.evaluate(()=>{
    const modal=document.querySelector('.pm-detail-modal'), header=modal?.querySelector(':scope > header');
    const modalRect=modal?.getBoundingClientRect(), headerRect=header?.getBoundingClientRect(), style=header?getComputedStyle(header):null;
    return {
      parentClass:header?.parentElement?.className||'',
      directMatch:!!header?.matches('.pm-modal>header'),
      modalRect:modalRect?{x:modalRect.x,y:modalRect.y,width:modalRect.width,height:modalRect.height}:null,
      headerRect:headerRect?{x:headerRect.x,y:headerRect.y,width:headerRect.width,height:headerRect.height}:null,
      headerStyle:style?{position:style.position,display:style.display,top:style.top,bottom:style.bottom,left:style.left,right:style.right,width:style.width,height:style.height}:null
    };
  });
  await page.screenshot({path:path.join(root,'qa','project-management-detail-desktop.png'),fullPage:false});
  const eventDetail=page.locator('.pm-detail-item[data-pm-task-source="event"]');
  assert((await eventDetail.locator('.pm-detail-copy small').textContent()).includes('活动任务'), '活动任务明细没有保留来源信息');
  assert((await eventDetail.locator('.pm-detail-copy small').textContent()).includes('策划准备'), '活动任务明细没有显示任务类别');
  await eventDetail.click();
  assert(await page.locator('[data-pm-form="task"] .pm-readonly-note').count()===1, '活动任务明细没有打开活动原任务编辑');
  await page.click('[data-pm-form="task"] [data-pm-close-modal]');

  await page.click('[data-pm-kpi-detail="overdue"]');
  assert(await page.locator('.pm-detail-item[data-pm-detail-task]').count()===1, '逾期任务明细数量错误');
  await page.click('.pm-detail-item[data-pm-detail-task]');
  assert(await page.locator('[data-pm-form="task"] input[name="title"]').inputValue()==='确认展位物料', '逾期明细打开了错误任务');
  await page.click('[data-pm-form="task"] [data-pm-close-modal]');

  await page.click('[data-pm-kpi-detail="blocked"]');
  assert(await page.locator('.pm-detail-item[data-pm-detail-project]').count()===1, '阻塞项目明细数量错误');
  await page.click('.pm-detail-item[data-pm-detail-project]');
  assert(await page.locator('[data-pm-form="project"] select[name="health"]').inputValue()==='blocked', '阻塞项目明细打开了错误项目');
  await page.click('[data-pm-form="project"] [data-pm-close-modal]');

  await page.click('[data-pm-view="tasks"]');
  await page.waitForSelector('.pm-task-list');
  assert(await page.locator('.pm-task-row').count()===2, '任务清单没有同时显示项目任务和活动任务');
  const categoryCells=await page.locator('.pm-task-category').allTextContents();
  assert(categoryCells.includes('设计物料')&&categoryCells.includes('策划准备'), `任务清单没有显示类别: ${JSON.stringify(categoryCells)}`);
  assert((await page.locator('.pm-task-row').filter({hasText:'确认展位物料'}).locator('.pm-task-title small').textContent()).includes('1/2 子任务'), '任务清单没有显示子任务进度');
  const categoryFilterOptions=await page.locator('[data-pm-category-filter] option').allTextContents();
  assert(JSON.stringify(categoryFilterOptions)===JSON.stringify(['全部类别','未分类','策划准备','内容制作','设计物料','渠道推广','执行落地','线索跟进','数据复盘','其他']), `任务类别筛选选项错误: ${JSON.stringify(categoryFilterOptions)}`);
  await page.selectOption('[data-pm-category-filter]', '设计物料');
  assert(await page.locator('.pm-task-row').count()===1, '任务类别筛选不生效');
  await page.selectOption('[data-pm-status-filter]', 'done');
  assert(await page.locator('.pm-task-row').count()===0, '任务类别没有与状态筛选叠加生效');
  await page.selectOption('[data-pm-status-filter]', 'all');
  await page.selectOption('[data-pm-category-filter]', 'all');
  assert(await page.locator('.pm-task-row').count()===2, '清除任务类别筛选后任务没有恢复');
  await page.selectOption('[data-pm-status-filter]', 'done');
  assert(await page.locator('.pm-task-row').count()===1, '任务状态筛选不生效');
  await page.selectOption('[data-pm-status-filter]', 'all');
  await page.fill('[data-pm-query]', '展位物料');
  assert(await page.locator('.pm-task-row').count()===1, '任务关键词筛选不生效');
  await page.fill('[data-pm-query]', '');
  await page.fill('[data-pm-query]', '设计物料');
  assert(await page.locator('.pm-task-row').count()===1, '按任务类别搜索不生效');
  await page.fill('[data-pm-query]', '');
  await page.fill('[data-pm-query]', '完成物料打样');
  assert(await page.locator('.pm-task-row').count()===1, '按子任务名称搜索不生效');
  await page.fill('[data-pm-query]', '');
  await page.click('[data-pm-view="gantt"]');
  await page.selectOption('[data-pm-category-filter]', '策划准备');
  assert(await page.locator('.pm-task-bar').count()===1, '甘特时间线没有应用任务类别筛选');
  await page.selectOption('[data-pm-category-filter]', 'all');
  const projectTaskId=await page.evaluate(()=>state.data.project_tasks[0].id);
  const subtaskToggle=page.locator(`[data-pm-task-row="${projectTaskId}"] [data-pm-toggle-subtasks]`);
  assert(await subtaskToggle.count()===1, '有子任务的甘特父任务没有折叠入口');
  assert(await subtaskToggle.getAttribute('aria-expanded')==='false', '子任务默认没有折叠');
  assert(await page.locator('[data-pm-gantt-subtask]').count()===0, '甘特子任务在折叠状态仍然显示');
  const bulkExpand=page.locator('[data-pm-expand-all-subtasks]'), bulkCollapse=page.locator('[data-pm-collapse-all-subtasks]');
  const expectedBulkSubtasks=await page.evaluate(()=>DashboardProjects.projectTasks(state.data.projects[0],state.data).reduce((sum,task)=>sum+(Array.isArray(task.subtasks)?task.subtasks.length:0),0));
  assert(await bulkExpand.count()===1&&await bulkCollapse.count()===1, '甘特表头缺少展开全部/收起全部子任务按钮');
  assert(await bulkExpand.isEnabled()&&await bulkCollapse.isDisabled(), '甘特表头批量按钮初始状态错误');
  await bulkExpand.click();
  assert(await page.locator('[data-pm-gantt-subtask]').count()===expectedBulkSubtasks, '展开全部子任务没有展开所有子任务');
  assert(await bulkExpand.isDisabled()&&await bulkCollapse.isEnabled(), '展开全部后批量按钮状态没有同步');
  await bulkCollapse.click();
  assert(await page.locator('[data-pm-gantt-subtask]').count()===0, '收起全部子任务没有收起所有子任务');
  await subtaskToggle.click();
  assert(await page.locator('[data-pm-gantt-subtask]').count()===2, '展开后没有显示全部甘特子任务');
  assert(await page.locator('.pm-subtask-bar').count()===2, '展开后的子任务没有甘特进度条');
  const parentRow=page.locator(`[data-pm-task-row="${projectTaskId}"]`).first();
  assert((await parentRow.getAttribute('class')).includes('pm-gantt-parent-row')&&await parentRow.getAttribute('aria-level')==='1', '一级任务没有明确的层级标记');
  assert(await parentRow.locator('.pm-parent-bar').count()===1, '一级任务没有使用主任务甘特条样式');
  const subtaskRows=page.locator('[data-pm-gantt-subtask]');
  assert(await subtaskRows.first().getAttribute('aria-level')==='2'&&await subtaskRows.first().getAttribute('class').then(value=>value.includes('pm-gantt-subtask-row')), '二级子任务没有明确的层级标记');
  assert(await page.locator('.pm-subtask-bar').first().evaluate(node=>getComputedStyle(node).height).then(value=>parseFloat(value)<25), '二级子任务甘特条没有使用更轻的层级尺寸');
  assert(await page.locator('.pm-level-swatch.parent').count()===1&&await page.locator('.pm-level-swatch.child').count()===1, '甘特图没有显示一级/二级任务图例');
  assert(await page.locator('.pm-legend-swatch').count()===0&&!((await page.locator('.pm-gantt-legend').textContent())||'').includes('冷色')&&!((await page.locator('.pm-gantt-legend').textContent())||'').includes('暖色'), '甘特图图例仍显示冷色/暖色说明');
  assert(await page.locator('[data-pm-gantt-subtask]').allTextContents().then(rows=>rows.some(text=>text.includes('确认画面尺寸'))&&rows.some(text=>text.includes('完成物料打样'))), '甘特子任务名称显示错误');
  assert(await subtaskToggle.getAttribute('aria-expanded')==='true', '子任务展开状态没有同步');
  await page.click('.pm-scale-switch [data-pm-scale="day"]');
  await page.waitForSelector('.pm-scale-switch [data-pm-scale="day"].is-active');
  const frozenColumn=await page.evaluate(()=>{
    const scroll=document.querySelector('.pm-gantt-scroll'), head=document.querySelector('.pm-gantt-head-label'), label=document.querySelector('.pm-gantt-label');
    scroll.scrollLeft=Math.min(560,scroll.scrollWidth-scroll.clientWidth);
    const scrollRect=scroll.getBoundingClientRect(), headRect=head.getBoundingClientRect(), labelRect=label.getBoundingClientRect();
    return {scrollLeft:scroll.scrollLeft,headLeft:headRect.left,labelLeft:labelRect.left,scrollLeftEdge:scrollRect.left,headPosition:getComputedStyle(head).position,labelPosition:getComputedStyle(label).position};
  });
  assert(frozenColumn.scrollLeft>0, '甘特时间线没有产生横向滚动');
  assert(Math.abs(frozenColumn.headLeft-frozenColumn.scrollLeftEdge)<=1&&Math.abs(frozenColumn.labelLeft-frozenColumn.scrollLeftEdge)<=1, `任务与里程碑列没有冻结: ${JSON.stringify(frozenColumn)}`);
  assert(frozenColumn.headPosition==='sticky'&&frozenColumn.labelPosition==='sticky', '任务冻结列没有使用 sticky 定位');
  assert(await page.locator('.pm-scale-switch [data-pm-scale]').count()===3, '甘特时间粒度没有显示日、周、月三个选项');
  await page.click('.pm-scale-switch [data-pm-scale="day"]');
  const dayScale = await page.evaluate(()=>({
    active:document.querySelector('.pm-scale-switch [data-pm-scale="day"]')?.classList.contains('is-active'),
    pressed:document.querySelector('.pm-scale-switch [data-pm-scale="day"]')?.getAttribute('aria-pressed'),
    columns:document.querySelectorAll('.pm-gantt-period').length,
    weekendColumns:document.querySelectorAll('.pm-gantt-period.is-weekend').length,
    saturdayColumns:document.querySelectorAll('.pm-gantt-period.is-saturday').length,
    sundayColumns:document.querySelectorAll('.pm-gantt-period.is-sunday').length,
    weekendBands:document.querySelectorAll('.pm-gantt-weekend-band').length,
    firstLabel:document.querySelector('.pm-gantt-period b')?.textContent||'',
    firstSubLabel:document.querySelector('.pm-gantt-period small')?.textContent||'',
    columnSize:getComputedStyle(document.querySelector('.pm-gantt')).getPropertyValue('--pm-column-size').trim()
  }));
  assert(dayScale.active&&dayScale.pressed==='true', '甘特日视图切换不生效');
  assert(dayScale.weekendColumns===dayScale.saturdayColumns+dayScale.sundayColumns&&dayScale.saturdayColumns>0&&dayScale.sundayColumns>0, `日视图没有单独区分周六周日: ${JSON.stringify(dayScale)}`);
  assert(dayScale.weekendBands>=dayScale.weekendColumns, `日视图周末背景区间缺失: ${JSON.stringify(dayScale)}`);
  assert(dayScale.columns>=14&&/^\d{1,2}\/\d{1,2}$/.test(dayScale.firstLabel)&&/^周[日一二三四五六]$/.test(dayScale.firstSubLabel), `甘特日视图日期列错误: ${JSON.stringify(dayScale)}`);
  assert(dayScale.columnSize==='52px', `桌面日视图列宽错误: ${dayScale.columnSize}`);
  const activityBoundaryVisual=await page.evaluate(()=>({
    startLine:document.querySelector('.pm-gantt-head-track .pm-event-boundary-line.pm-event-boundary-start')?.className||'',
    endLine:document.querySelector('.pm-gantt-head-track .pm-event-boundary-line.pm-event-boundary-end')?.className||'',
    startLabel:document.querySelector('.pm-gantt-head-track .pm-event-boundary-label.pm-event-boundary-start')?.getAttribute('aria-label')||'',
    endLabel:document.querySelector('.pm-gantt-head-track .pm-event-boundary-label.pm-event-boundary-end')?.getAttribute('aria-label')||'',
    trackLines:document.querySelectorAll('.pm-gantt-track .pm-event-boundary-line').length
  }));
  assert(activityBoundaryVisual.startLine&&activityBoundaryVisual.endLine&&activityBoundaryVisual.startLabel.includes('活动开始')&&activityBoundaryVisual.endLabel.includes('活动结束')&&activityBoundaryVisual.trackLines>0, `活动开始/结束边界没有完整显示: ${JSON.stringify(activityBoundaryVisual)}`);
  const previousPublicHolidays=await page.evaluate(()=>state.data.meta?.public_holidays||null);
  await page.evaluate(()=>{
    state.data.meta=state.data.meta||{};
    state.data.meta.public_holidays=[{date:'2026-08-27',name:'测试法定节假日'}];
    DashboardProjects.render();
  });
  await page.waitForSelector('.pm-gantt-period[data-pm-holiday="测试法定节假日"]');
  const holidayVisual=await page.evaluate(()=>{
    const holiday=document.querySelector('.pm-gantt-period[data-pm-holiday="测试法定节假日"]');
    const saturday=document.querySelector('.pm-gantt-period.is-saturday');
    const band=document.querySelector('.pm-gantt-weekend-band.is-holiday');
    return {holidayClass:holiday?.className||'',holidayBg:holiday?getComputedStyle(holiday).backgroundColor:'',saturdayBg:saturday?getComputedStyle(saturday).backgroundColor:'',bandClass:band?.className||'',title:holiday?.getAttribute('title')||''};
  });
  assert(holidayVisual.holidayClass.includes('is-holiday')&&holidayVisual.bandClass.includes('is-holiday'), `法定节假日没有生成独立色块: ${JSON.stringify(holidayVisual)}`);
  assert(holidayVisual.holidayBg!==holidayVisual.saturdayBg&&holidayVisual.title.includes('测试法定节假日'), `法定节假日颜色或提示没有与周末区分: ${JSON.stringify(holidayVisual)}`);
  await page.evaluate(previous=>{
    state.data.meta=state.data.meta||{};
    if(previous) state.data.meta.public_holidays=previous; else delete state.data.meta.public_holidays;
    DashboardProjects.render();
  },previousPublicHolidays);
  await page.click('.pm-scale-switch [data-pm-scale="month"]');
  await page.waitForSelector('.pm-scale-switch [data-pm-scale="month"].is-active');
  assert(await page.locator('.pm-scale-switch [data-pm-scale="month"].is-active').count()===1, '甘特月视图切换不生效');
  await page.click('.pm-scale-switch [data-pm-scale="week"]');
  await page.waitForSelector('.pm-scale-switch [data-pm-scale="week"].is-active');
  await page.click('.pm-scale-switch [data-pm-scale="day"]');
  await page.waitForSelector('.pm-scale-switch [data-pm-scale="day"].is-active');

  await page.evaluate(()=>{
    const scroll=document.querySelector('.pm-gantt-scroll');
    if(scroll) scroll.scrollLeft=0;
  });
  const coolBar=page.locator(`[data-pm-gantt-bar][data-pm-gantt-task-id="${projectTaskId}"][data-pm-gantt-subtask-id=""]`).first();
  assert(await coolBar.getAttribute('class').then(value=>value.includes('pm-density-cool')), '1–2 个子任务的父任务没有使用冷色层级');
  const coolBarStyle=await coolBar.getAttribute('style');
  assert(/--pm-bar-color:/.test(coolBarStyle||''), '冷色父任务没有写入色阶变量');
  const warmPalette=await page.evaluate(()=>{
    const task=state.data.project_tasks[0];
    task.subtasks.push({id:'qa-warm-subtask',title:'临时暖色子任务',done:false,start_date:'2026-08-24',due_date:'2026-08-24'});
    DashboardProjects.ui.expandedSubtaskTasks.add(`${task.source||'project'}:${task.event_id||''}:${task.id}`);
    DashboardProjects.render();
    const bar=document.querySelector(`[data-pm-gantt-bar][data-pm-gantt-task-id="${task.id}"][data-pm-gantt-subtask-id=""]`);
    const result={className:bar?.className||'',style:bar?.getAttribute('style')||''};
    task.subtasks=task.subtasks.filter(item=>item.id!=='qa-warm-subtask');
    DashboardProjects.render();
    return result;
  });
  assert(warmPalette.className.includes('pm-density-warm')&&/--pm-bar-color:/.test(warmPalette.style), '3 个以上子任务的父任务没有使用暖色层级');

  const ganttDayWidth=await coolBar.evaluate(bar=>{
    const track=bar.closest('.pm-gantt-track'), gantt=bar.closest('.pm-gantt');
    return track.getBoundingClientRect().width/Math.max(1,Number(gantt.dataset.pmGanttTotalDays));
  });
  await page.setViewportSize({width:1396,height:700});
  await coolBar.scrollIntoViewIfNeeded();
  const viewportBeforeMove=await coolBar.evaluate(bar=>{
    const scroll=bar.closest('.pm-gantt-scroll');
    scroll.scrollLeft=Math.min(160,Math.max(0,scroll.scrollWidth-scroll.clientWidth));
    bar.focus({preventScroll:true});
    const rect=bar.getBoundingClientRect();
    return {pageScrollTop:document.scrollingElement.scrollTop,ganttScrollLeft:scroll.scrollLeft,barTop:rect.top};
  });
  assert(viewportBeforeMove.pageScrollTop>0&&viewportBeforeMove.ganttScrollLeft>0, `排期位置保持测试没有建立纵向和横向滚动: ${JSON.stringify(viewportBeforeMove)}`);
  const projectBeforeMove=await page.evaluate(()=>({start:state.data.project_tasks[0].start_date,end:state.data.project_tasks[0].due_date}));
  await dragPointer(page,coolBar,'move',ganttDayWidth);
  await page.waitForFunction(()=>!DashboardProjects.ui.busy);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert(await page.locator('[data-pm-modal-backdrop]').count()===0, '拖动甘特色块后误打开了任务编辑弹窗');
  const projectAfterMove=await page.evaluate(()=>({start:state.data.project_tasks[0].start_date,end:state.data.project_tasks[0].due_date}));
  assert(projectAfterMove.start===addIsoDays(projectBeforeMove.start,1)&&projectAfterMove.end===addIsoDays(projectBeforeMove.end,1), `整体拖动没有保持任务时长并平移一天: ${JSON.stringify({projectBeforeMove,projectAfterMove})}`);
  const viewportAfterMove=await page.locator(`[data-pm-gantt-bar][data-pm-gantt-task-id="${projectTaskId}"][data-pm-gantt-subtask-id=""]`).first().evaluate(bar=>{const scroll=bar.closest('.pm-gantt-scroll');return {pageScrollTop:document.scrollingElement.scrollTop,ganttScrollLeft:scroll.scrollLeft,barTop:bar.getBoundingClientRect().top,focused:document.activeElement===bar};});
  assert(Math.abs(viewportAfterMove.pageScrollTop-viewportBeforeMove.pageScrollTop)<=2, `调整排期后页面纵向位置发生跳动: ${JSON.stringify({viewportBeforeMove,viewportAfterMove})}`);
  assert(Math.abs(viewportAfterMove.ganttScrollLeft-viewportBeforeMove.ganttScrollLeft)<=2, `调整排期后甘特横向位置发生跳动: ${JSON.stringify({viewportBeforeMove,viewportAfterMove})}`);
  assert(Math.abs(viewportAfterMove.barTop-viewportBeforeMove.barTop)<=2&&viewportAfterMove.focused, `调整排期后当前任务没有保持在原视口位置: ${JSON.stringify({viewportBeforeMove,viewportAfterMove})}`);

  const movedBar=page.locator(`[data-pm-gantt-bar][data-pm-gantt-task-id="${projectTaskId}"][data-pm-gantt-subtask-id=""]`).first();
  const resizeStartDayWidth=await movedBar.evaluate(bar=>{const track=bar.closest('.pm-gantt-track'),gantt=bar.closest('.pm-gantt');return track.getBoundingClientRect().width/Math.max(1,Number(gantt.dataset.pmGanttTotalDays));});
  await dragPointer(page,movedBar,'start',-resizeStartDayWidth);
  await page.waitForFunction(()=>!DashboardProjects.ui.busy);
  const projectAfterStartResize=await page.evaluate(()=>({start:state.data.project_tasks[0].start_date,end:state.data.project_tasks[0].due_date}));
  assert(projectAfterStartResize.start===addIsoDays(projectAfterMove.start,-1)&&projectAfterStartResize.end===projectAfterMove.end, `左手柄没有只调整开始日期: ${JSON.stringify({projectAfterMove,projectAfterStartResize})}`);
  const resizedBar=page.locator(`[data-pm-gantt-bar][data-pm-gantt-task-id="${projectTaskId}"][data-pm-gantt-subtask-id=""]`).first();
  const resizeEndDayWidth=await resizedBar.evaluate(bar=>{const track=bar.closest('.pm-gantt-track'),gantt=bar.closest('.pm-gantt');return track.getBoundingClientRect().width/Math.max(1,Number(gantt.dataset.pmGanttTotalDays));});
  await dragPointer(page,resizedBar,'end',resizeEndDayWidth);
  await page.waitForFunction(()=>!DashboardProjects.ui.busy);
  const projectAfterEndResize=await page.evaluate(()=>({start:state.data.project_tasks[0].start_date,end:state.data.project_tasks[0].due_date}));
  assert(projectAfterEndResize.start===projectAfterStartResize.start&&projectAfterEndResize.end===addIsoDays(projectAfterStartResize.end,1), `右手柄没有只调整截止日期: ${JSON.stringify({projectAfterStartResize,projectAfterEndResize})}`);

  const subtaskBefore=await page.evaluate(()=>({...state.data.project_tasks[0].subtasks[0]}));
  const subtaskBar=page.locator(`[data-pm-gantt-bar][data-pm-gantt-task-id="${projectTaskId}"][data-pm-gantt-subtask-id="${subtaskBefore.id}"]`).first();
  const subtaskDayWidth=await subtaskBar.evaluate(bar=>{const track=bar.closest('.pm-gantt-track'),gantt=bar.closest('.pm-gantt');return track.getBoundingClientRect().width/Math.max(1,Number(gantt.dataset.pmGanttTotalDays));});
  await dragPointer(page,subtaskBar,'move',subtaskDayWidth);
  await page.waitForFunction(()=>!DashboardProjects.ui.busy);
  const subtaskAfter=await page.evaluate(id=>({...state.data.project_tasks[0].subtasks.find(item=>item.id===id)}),subtaskBefore.id);
  assert(subtaskAfter.start_date===addIsoDays(subtaskBefore.start_date,1)&&subtaskAfter.due_date===addIsoDays(subtaskBefore.due_date,1), `子任务拖动没有回写嵌套排期: ${JSON.stringify({subtaskBefore,subtaskAfter})}`);

  const crossParentTargetId='qa-cross-parent-target';
  await page.evaluate(targetId=>{
    const project=state.data.projects[0];
    state.data.project_tasks.push({id:targetId,project_id:project.id,title:'跨任务接收目标',category:'其他',owner:'吴涛',priority:'medium',status:'todo',progress:0,start_date:'2026-08-20',due_date:'2026-08-28',note:'',subtasks:[],created_at:new Date().toISOString(),updated_at:new Date().toISOString()});
    DashboardProjects.render();
  },crossParentTargetId);
  const crossParentBar=page.locator(`[data-pm-gantt-bar][data-pm-gantt-task-id="${projectTaskId}"][data-pm-gantt-subtask-id="${subtaskBefore.id}"]`).first();
  const crossParentTarget=page.locator(`[data-pm-task-row="${crossParentTargetId}"]`).first();
  const crossParentBarBox=await crossParentBar.boundingBox(), crossParentTargetBox=await crossParentTarget.boundingBox();
  assert(crossParentBarBox&&crossParentTargetBox, '跨任务移动测试元素不可见');
  await dragPointer(page,crossParentBar,'move',0,(crossParentTargetBox.y+crossParentTargetBox.height/2)-(crossParentBarBox.y+crossParentBarBox.height/2));
  await page.waitForFunction(()=>!DashboardProjects.ui.busy);
  const crossParentResult=await page.evaluate(({sourceId,targetId,subtaskId})=>({
    source:state.data.project_tasks.find(task=>task.id===sourceId)?.subtasks||[],
    target:state.data.project_tasks.find(task=>task.id===targetId)?.subtasks||[]
  }),{sourceId:projectTaskId,targetId:crossParentTargetId,subtaskId:subtaskBefore.id});
  assert(!crossParentResult.source.some(item=>item.id===subtaskBefore.id)&&crossParentResult.target.some(item=>item.id===subtaskBefore.id), `子任务未能移动到目标一级任务: ${JSON.stringify(crossParentResult)}`);
  assert(crossParentResult.target.find(item=>item.id===subtaskBefore.id)?.start_date===subtaskAfter.start_date&&crossParentResult.target.find(item=>item.id===subtaskBefore.id)?.due_date===subtaskAfter.due_date, '跨任务移动时子任务排期发生意外变化');
  assert(await page.locator(`[data-pm-task-row="${crossParentTargetId}"] [data-pm-toggle-subtasks]`).getAttribute('aria-expanded')==='true', '子任务移动到收起的目标任务后没有自动展开');
  assert(await page.locator(`[data-pm-gantt-bar][data-pm-gantt-task-id="${crossParentTargetId}"][data-pm-gantt-subtask-id="${subtaskBefore.id}"]`).count()===1, '移动后的子任务甘特条没有显示在目标任务下');
  assert(await page.locator(`[data-pm-gantt-bar][data-pm-gantt-task-id="${crossParentTargetId}"][data-pm-gantt-subtask-id="${subtaskBefore.id}"]`).evaluate(bar=>document.activeElement===bar), '移动后的子任务没有保持焦点');
  await page.evaluate(({targetId,sourceId,subtaskId})=>{
    const source=state.data.project_tasks.find(task=>task.id===sourceId);
    const target=state.data.project_tasks.find(task=>task.id===targetId);
    const moved=target?.subtasks?.find(item=>item.id===subtaskId);
    if(source&&moved) source.subtasks.push(moved);
    state.data.project_tasks=state.data.project_tasks.filter(task=>task.id!==targetId);
    DashboardProjects.ui.expandedSubtaskTasks.delete(`project::${targetId}`);
    DashboardProjects.render();
  },{targetId:crossParentTargetId,sourceId:projectTaskId,subtaskId:subtaskBefore.id});

  const eventBefore=await page.evaluate(()=>({...state.data.event_library.find(event=>event.id==='event-qa').tasks[0]}));
  const eventBar=page.locator('[data-pm-gantt-bar][data-pm-gantt-source="event"][data-pm-gantt-subtask-id=""]').first();
  const eventDayWidth=await eventBar.evaluate(bar=>{const track=bar.closest('.pm-gantt-track'),gantt=bar.closest('.pm-gantt');return track.getBoundingClientRect().width/Math.max(1,Number(gantt.dataset.pmGanttTotalDays));});
  await dragPointer(page,eventBar,'move',eventDayWidth);
  await page.waitForFunction(()=>!DashboardProjects.ui.busy);
  const eventAfter=await page.evaluate(()=>({...state.data.event_library.find(event=>event.id==='event-qa').tasks[0]}));
  assert(eventAfter.start_date===addIsoDays(eventBefore.start_date,1)&&eventAfter.due_date===addIsoDays(eventBefore.due_date,1), `活动任务拖动没有回写活动库: ${JSON.stringify({eventBefore,eventAfter})}`);

  await page.setViewportSize({width:1396,height:1046});
  await page.evaluate(()=>window.scrollTo(0,0));
  const desktop = await page.evaluate(()=>({
    viewport:innerWidth,
    documentWidth:document.documentElement.scrollWidth,
    bars:document.querySelectorAll('.pm-task-bar').length,
    todayLines:document.querySelectorAll('.pm-today-line').length,
    milestone:document.querySelectorAll('.pm-event-boundary-label.pm-event-boundary-start').length,
    kpis:[...document.querySelectorAll('.pm-kpi b')].map(node=>node.textContent.trim())
  }));
  assert(desktop.documentWidth<=desktop.viewport+1, '项目页桌面端出现页面级横向溢出');
  assert(desktop.bars===4&&desktop.todayLines>=4&&desktop.milestone===1, '甘特图关键元素或子任务进度条缺失');
  await page.screenshot({path:path.join(root,'qa','project-management-desktop.png'),fullPage:false});

  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{ showView('projects'); DashboardProjects.render(); });
  await page.waitForSelector('#view-projects.active .pm-gantt-scroll');
  const mobile = await page.evaluate(()=>{
    const scroll=document.querySelector('.pm-gantt-scroll');
    const category=document.querySelector('[data-pm-category-filter]')?.getBoundingClientRect();
    const owner=document.querySelector('[data-pm-owner-filter]')?.getBoundingClientRect();
    return {
      viewport:innerWidth,
      documentWidth:document.documentElement.scrollWidth,
      timelineScrollable:scroll.scrollWidth>scroll.clientWidth,
      dayColumnSize:getComputedStyle(document.querySelector('.pm-gantt')).getPropertyValue('--pm-column-size').trim(),
      categoryFilterVisible:!!category&&category.width>0&&category.height>0,
      ownerFilterWider:!!category&&!!owner&&owner.width>category.width*1.8,
      subtaskRows:document.querySelectorAll('[data-pm-gantt-subtask]').length,
      modalCount:document.querySelectorAll('[data-pm-modal-backdrop]').length
    };
  });
  assert(mobile.documentWidth<=mobile.viewport+1, '项目页移动端出现页面级横向溢出');
  assert(mobile.timelineScrollable, '移动端甘特时间线不能横向滚动');
  assert(mobile.dayColumnSize==='48px', `移动端日视图列宽错误: ${mobile.dayColumnSize}`);
  assert(mobile.categoryFilterVisible, '移动端没有显示任务类别筛选');
  assert(mobile.ownerFilterWider, '移动端负责人筛选没有单独占一行');
  assert(mobile.subtaskRows===2, '移动端没有保留展开的甘特子任务');
  assert(mobile.modalCount===0, '保存后仍残留项目弹窗');
  await page.screenshot({path:path.join(root,'qa','project-management-mobile.png'),fullPage:false});
  await page.click('[data-pm-kpi-detail="tasks"]');
  await page.screenshot({path:path.join(root,'qa','project-management-detail-mobile.png'),fullPage:false});
  await page.click('.pm-detail-modal [data-pm-close-modal]');
  await page.click('[data-pm-add-task]');
  assert(await page.locator('[data-pm-form="task"] select[name="category"]').isVisible(), '手机端新增任务没有显示任务类别');
  assert(await page.locator('[data-pm-template-select]').isVisible(), '手机端新增任务没有显示任务模板');
  assert(await page.locator('[data-pm-add-subtask]').isVisible(), '手机端新增任务没有显示新增子任务入口');
  await page.click('[data-pm-add-subtask]');
  assert(await page.locator('[data-pm-subtask-start]').isVisible()&&await page.locator('[data-pm-subtask-due]').isVisible(), '手机端子任务没有显示开始和截止日期');
  await page.screenshot({path:path.join(root,'qa','project-management-task-modal-mobile.png'),fullPage:false});
  await page.click('[data-pm-form="task"] [data-pm-close-modal]');

  await page.setViewportSize({width:1396,height:1046});
  await page.evaluate(()=>{ showView('projects'); DashboardProjects.render(); });
  await page.click('[data-pm-edit-project]');
  page.once('dialog', dialog=>dialog.accept());
  await page.click('[data-pm-archive-project]');
  await page.waitForFunction(()=>state.data.projects[0].status==='archived' && !!document.querySelector('.pm-empty-state'));
  assert(await page.locator('.pm-project-summary').count()===0, '归档项目仍显示在当前工作区');

  assert(errors.length===0, '页面运行错误: '+errors.join(' | '));
  console.log(JSON.stringify({
    project:{id:project.id,eventId:project.event_id,start:project.start_date,end:project.end_date},
    eventTaskWriteback:{title:writeback.eventTask.title,category:writeback.eventTask.category,status:writeback.eventTask.status,progress:writeback.eventTask.progress},
    projectTaskCount:writeback.projectTasks.length,
    taskTemplateCount:writeback.templates.length,
    desktop,
    frozenColumn,
    detailLayout,
    mobile,
    screenshots:['qa/project-management-desktop.png','qa/project-management-mobile.png','qa/project-management-detail-desktop.png','qa/project-management-detail-mobile.png','qa/project-management-task-modal-desktop.png','qa/project-management-task-modal-mobile.png'],
    errors
  },null,2));
  await browser.close();
})().catch(error=>{
  console.error(error);
  process.exit(1);
});
