/*
 * Project management workspace.
 *
 * This module deliberately keeps event-library tasks in their original record.
 * Only project-owned tasks live in data.project_tasks, so the event library
 * remains the source of truth for activity work.
 */
(function projectManagementModule(){
  'use strict';

  const root = () => document.getElementById('project-management-root');
  const getState = () => {
    try { return typeof state !== 'undefined' ? state : window.state; } catch (_) { return window.state; }
  };
  const pick = (id) => {
    if(typeof $ === 'function') return $(id);
    return document.getElementById(id);
  };
  const cloneValue = (value) => {
    try { if(typeof clone === 'function') return clone(value); } catch (_) {}
    try { return JSON.parse(JSON.stringify(value)); } catch (_) { return value; }
  };
  const escapeHtml = (value) => {
    try { if(typeof esc === 'function') return esc(value); } catch (_) {}
    return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  };
  const makeId = (prefix) => {
    try { if(typeof safeId === 'function') return safeId(prefix); } catch (_) {}
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,7)}`;
  };
  const today = () => {
    try { if(typeof eventToday === 'function') return eventToday(); } catch (_) {}
    return new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
  };
  const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
  const dateObject = (value) => {
    if(!validDate(value)) return null;
    const [year,month,day] = String(value).split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day));
  };
  const dateString = (value) => {
    const d = value instanceof Date ? value : dateObject(value);
    return d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0,10) : '';
  };
  const addDays = (value, amount) => {
    const d = dateObject(value) || dateObject(today());
    d.setUTCDate(d.getUTCDate() + Number(amount || 0));
    return dateString(d);
  };
  const diffDays = (start, end) => {
    const a = dateObject(start), b = dateObject(end);
    return a && b ? Math.round((b.getTime() - a.getTime()) / 86400000) : 0;
  };
  const minDate = (values, fallback) => {
    const list = values.filter(validDate).sort();
    return list[0] || fallback;
  };
  const maxDate = (values, fallback) => {
    const list = values.filter(validDate).sort();
    return list[list.length - 1] || fallback;
  };
  const labelDate = (value, options={}) => {
    if(!validDate(value)) return '未排期';
    const d = dateObject(value);
    if(options.month) return `${d.getUTCFullYear()}年${d.getUTCMonth()+1}月`;
    return `${d.getUTCMonth()+1}月${d.getUTCDate()}日`;
  };
  const statusLabel = (status) => ({planning:'筹备中',active:'执行中',at_risk:'有风险',completed:'已完成',archived:'已归档'}[status] || status || '未开始');
  const taskStatusLabel = (status) => ({todo:'待处理',doing:'进行中',done:'已完成'}[status] || '待处理');
  const priorityLabel = (priority) => ({high:'高',medium:'中',low:'低'}[priority] || '中');
  const sourceLabel = (task) => task.source === 'event' ? '活动任务' : '项目任务';
  const TASK_CATEGORIES = Object.freeze(['未分类','策划准备','内容制作','设计物料','渠道推广','执行落地','线索跟进','数据复盘','其他']);
  // 内置中国大陆法定节假日锚点；数据层可用 meta.public_holidays 覆盖或补充。
  const BUILTIN_PUBLIC_HOLIDAYS = Object.freeze({
    '2025-01-01':'元旦','2025-01-29':'春节','2025-04-04':'清明节','2025-05-01':'劳动节','2025-05-31':'端午节','2025-10-01':'国庆节','2025-10-06':'中秋节',
    '2026-01-01':'元旦','2026-02-17':'春节','2026-04-05':'清明节','2026-05-01':'劳动节','2026-06-19':'端午节','2026-09-25':'中秋节','2026-10-01':'国庆节',
    '2027-01-01':'元旦','2027-02-06':'春节','2027-04-05':'清明节','2027-05-01':'劳动节','2027-06-09':'端午节','2027-09-15':'中秋节','2027-10-01':'国庆节'
  });
  const publicHolidayMap = (data) => {
    const holidays={...BUILTIN_PUBLIC_HOLIDAYS}, custom=data?.meta?.public_holidays;
    const add=(item,key='')=>{
      const row=typeof item==='string'?{date:item,name:'法定节假日'}:item&&typeof item==='object'?item:{};
      const start=String(row.date||row.start_date||key||'').slice(0,10), end=String(row.end_date||row.date||start).slice(0,10), name=String(row.name||row.label||row.title||'法定节假日').trim()||'法定节假日';
      if(!validDate(start)) return;
      let cursor=dateObject(start), last=dateObject(validDate(end)&&end>=start?end:start);
      while(cursor&&last&&cursor<=last){ holidays[dateString(cursor)]=name; cursor.setUTCDate(cursor.getUTCDate()+1); }
    };
    if(Array.isArray(custom)) custom.forEach(item=>add(item));
    else if(custom&&typeof custom==='object') Object.entries(custom).forEach(([date,item])=>add(item,date));
    return holidays;
  };
  const normalizeTaskCategory = (value) => String(value || '').trim() || '未分类';
  const taskCategoryOptions = (value) => {
    const current=normalizeTaskCategory(value), options=TASK_CATEGORIES.includes(current)?TASK_CATEGORIES:[current,...TASK_CATEGORIES];
    return options.map(category=>`<option value="${escapeHtml(category)}" ${category===current?'selected':''}>${escapeHtml(category)}</option>`).join('');
  };
  const taskCategoryFilterOptions = (tasks, selected='all') => {
    const present=[...new Set((tasks||[]).map(task=>normalizeTaskCategory(task.category)))];
    const custom=present.filter(category=>!TASK_CATEGORIES.includes(category)).sort((a,b)=>a.localeCompare(b,'zh-CN'));
    const options=[...TASK_CATEGORIES,...custom];
    if(selected!=='all'&&!options.includes(selected)) options.unshift(selected);
    return `<option value="all" ${selected==='all'?'selected':''}>全部类别</option>${options.map(category=>`<option value="${escapeHtml(category)}" ${selected===category?'selected':''}>${escapeHtml(category)}</option>`).join('')}`;
  };
  const normalizeProjectStatus = (value) => {
    const status = String(value || '').trim();
    if(status === 'risk') return 'at_risk';
    return ['planning','active','at_risk','completed','archived'].includes(status) ? status : 'planning';
  };
  const normalizeTaskStatus = (value) => {
    const status = String(value || '').trim();
    return ['todo','doing','done'].includes(status) ? status : 'todo';
  };
  const normalizeSubtasks = (value) => (Array.isArray(value)?value:[]).map(item=>{
    const row=typeof item==='string'?{title:item}:item&&typeof item==='object'?item:{};
    const title=String(row.title||row.name||'').trim();
    if(!title) return null;
    const startDate=validDate(row.start_date)?row.start_date:'', dueDate=validDate(row.due_date)&&(!startDate||row.due_date>=startDate)?row.due_date:startDate;
    return {id:String(row.id||makeId('SUBTASK')),title,done:row.done===true||row.status==='done',start_date:startDate,due_date:dueDate};
  }).filter(Boolean);
  const normalizeTaskTemplate = (template) => {
    const row=template&&typeof template==='object'&&!Array.isArray(template)?template:{};
    if(!row.id) row.id=makeId('TASK-TPL');
    row.id=String(row.id);
    row.name=String(row.name||row.title||'未命名模板').trim()||'未命名模板';
    row.title=String(row.title||row.name).trim()||row.name;
    row.category=normalizeTaskCategory(row.category||row.task_category);
    row.owner=String(row.owner||'').trim();
    row.priority=['high','medium','low'].includes(String(row.priority||''))?String(row.priority):'medium';
    row.note=String(row.note||'').trim();
    row.subtasks=normalizeSubtasks(row.subtasks).map(subtask=>({...subtask,start_date:'',due_date:''}));
    row.created_at=row.created_at||new Date().toISOString();
    row.updated_at=row.updated_at||row.created_at;
    return row;
  };
  const subtaskStats = (task) => {
    const subtasks=normalizeSubtasks(task?.subtasks), done=subtasks.filter(item=>item.done).length;
    return {subtasks,done,total:subtasks.length,label:subtasks.length?`${done}/${subtasks.length} 子任务`:''};
  };
  const normalizeProject = (project) => {
    const row = project && typeof project === 'object' && !Array.isArray(project) ? project : {};
    if(!row.id) row.id = makeId('PRJ');
    row.id = String(row.id);
    row.name = String(row.name || row.title || '未命名市场项目').trim() || '未命名市场项目';
    row.type = String(row.type || 'market');
    row.event_id = String(row.event_id || row.eventId || '').trim();
    row.event_ids = Array.isArray(row.event_ids) ? row.event_ids.map(String).filter(Boolean) : [];
    if(row.event_id && !row.event_ids.includes(row.event_id)) row.event_ids.unshift(row.event_id);
    if(!row.event_id && row.event_ids[0]) row.event_id = row.event_ids[0];
    row.owner = String(row.owner || '').trim();
    row.start_date = validDate(row.start_date) ? row.start_date : '';
    row.end_date = validDate(row.end_date) ? row.end_date : '';
    row.status = normalizeProjectStatus(row.status);
    row.health = ['normal','risk','blocked'].includes(String(row.health || '')) ? String(row.health) : (row.status === 'at_risk' ? 'risk' : 'normal');
    row.goal = String(row.goal || '').trim();
    row.note = String(row.note || '').trim();
    row.created_at = row.created_at || new Date().toISOString();
    row.updated_at = row.updated_at || row.created_at;
    return row;
  };
  const normalizeProjectTask = (task) => {
    const row = task && typeof task === 'object' && !Array.isArray(task) ? task : {};
    if(!row.id) row.id = makeId('PRJ-TASK');
    row.id = String(row.id);
    row.project_id = String(row.project_id || row.projectId || '').trim();
    row.title = String(row.title || row.name || '未命名任务').trim() || '未命名任务';
    row.category = normalizeTaskCategory(row.category || row.task_category);
    row.owner = String(row.owner || '').trim();
    row.start_date = validDate(row.start_date) ? row.start_date : '';
    row.due_date = validDate(row.due_date) ? row.due_date : '';
    row.status = normalizeTaskStatus(row.status);
    row.priority = ['high','medium','low'].includes(String(row.priority || '')) ? String(row.priority) : 'medium';
    row.progress = Math.max(0, Math.min(100, Number.isFinite(Number(row.progress)) ? Number(row.progress) : (row.status === 'done' ? 100 : row.status === 'doing' ? 50 : 0)));
    row.note = String(row.note || '').trim();
    row.subtasks = normalizeSubtasks(row.subtasks);
    row.created_at = row.created_at || new Date().toISOString();
    row.updated_at = row.updated_at || row.created_at;
    return row;
  };

  const ensureData = () => {
    const current = getState();
    if(!current) return null;
    current.data = current.data && typeof current.data === 'object' && !Array.isArray(current.data) ? current.data : {};
    const data = current.data;
    if(!Array.isArray(data.projects)) data.projects = [];
    if(!Array.isArray(data.project_tasks)) data.project_tasks = [];
    if(!Array.isArray(data.task_templates)) data.task_templates = [];
    if(!Array.isArray(data.event_library)) data.event_library = [];
    data.projects = data.projects.map(normalizeProject);
    data.project_tasks = data.project_tasks.map(normalizeProjectTask).filter(task => task.project_id);
    data.task_templates = data.task_templates.map(normalizeTaskTemplate);
    data.event_library.forEach(event => {
      if(!event || typeof event !== 'object') return;
      if(!event.id) event.id = makeId('EVT');
      event.id = String(event.id);
      event.tasks = Array.isArray(event.tasks) ? event.tasks : [];
      event.tasks.forEach(task => {
        if(!task || typeof task !== 'object') return;
        if(!task.id) task.id = makeId('EVT-TASK');
        task.id = String(task.id);
        task.status = normalizeTaskStatus(task.status);
        task.priority = ['high','medium','low'].includes(String(task.priority || '')) ? String(task.priority) : 'medium';
        task.title = String(task.title || task.name || '未命名任务').trim() || '未命名任务';
        task.category = normalizeTaskCategory(task.category || task.task_category);
        task.owner = String(task.owner || '').trim();
        task.due_date = validDate(task.due_date) ? task.due_date : '';
        task.start_date = validDate(task.start_date) ? task.start_date : '';
        task.subtasks = normalizeSubtasks(task.subtasks);
      });
    });
    return data;
  };

  const ui = {
    projectId: '',
    view: 'gantt',
    scale: 'week',
    status: 'all',
    category: 'all',
    owner: 'all',
    query: '',
    modal: null,
    editingId: '',
    editingSource: '',
    editingEventId: '',
    detailType: '',
    sourceEventId: '',
    expandedGoalProjectId: '',
    expandedSubtaskTasks: new Set(),
    ganttInteraction: null,
    suppressGanttClickUntil: 0,
    viewportRestoreToken: 0,
    busy: false,
    boundRoot: null
  };

  const ganttBarSelector = (bar) => {
    if(!bar) return '';
    const taskId=String(bar.dataset.pmGanttTaskId||''), subtaskId=String(bar.dataset.pmGanttSubtaskId||''), source=String(bar.dataset.pmGanttSource||'project'), eventId=String(bar.dataset.pmGanttEventId||'');
    if(!taskId) return '';
    const safe=(value)=>{try{return CSS.escape(value);}catch(_){return value.replace(/["\\]/g,'\\$&');}};
    return `[data-pm-gantt-bar][data-pm-gantt-task-id="${safe(taskId)}"][data-pm-gantt-subtask-id="${safe(subtaskId)}"][data-pm-gantt-source="${safe(source)}"][data-pm-gantt-event-id="${safe(eventId)}"]`;
  };
  const captureProjectViewport = () => {
    const target=root(), page=target?.querySelector('.pm-page[data-pm-project-id]'), scroll=target?.querySelector('.pm-gantt-scroll'), gantt=scroll?.querySelector('.pm-gantt'), track=scroll?.querySelector('.pm-gantt-head-track'), label=scroll?.querySelector('.pm-gantt-head-label'), scrolling=document.scrollingElement;
    if(!page || !scroll || !gantt || !track || scroll.clientWidth<=0 || track.getBoundingClientRect().width<=0) return null;
    const rangeStart=gantt.dataset.pmGanttRangeStart, totalDays=Math.max(1,Number(gantt.dataset.pmGanttTotalDays)||1), trackWidth=track.getBoundingClientRect().width, labelWidth=label?.getBoundingClientRect().width||0, visibleTrackWidth=Math.max(0,scroll.clientWidth-labelWidth), anchorOffset=visibleTrackWidth/2, startDate=dateObject(rangeStart), activeBar=document.activeElement?.closest?.('[data-pm-gantt-bar]');
    return {
      projectId:String(page.dataset.pmProjectId||''),view:String(page.dataset.pmView||''),scale:String(page.dataset.pmScale||''),pageScrollTop:Number(scrolling?.scrollTop||window.scrollY||0),pageScrollLeft:Number(scrolling?.scrollLeft||window.scrollX||0),rawScrollLeft:scroll.scrollLeft,
      anchorTime:startDate?startDate.getTime()+((scroll.scrollLeft+anchorOffset)/Math.max(1,trackWidth))*totalDays*86400000:null,
      barSelector:ganttBarSelector(activeBar),barTop:activeBar?.getBoundingClientRect().top??null
    };
  };
  const restoreProjectViewport = (snapshot, project) => {
    if(!snapshot || !project || snapshot.projectId!==String(project.id) || snapshot.view!=='gantt' || ui.view!=='gantt') return;
    const token=++ui.viewportRestoreToken;
    const apply=()=>{
      if(token!==ui.viewportRestoreToken) return;
      const target=root(), scroll=target?.querySelector('.pm-gantt-scroll'), gantt=scroll?.querySelector('.pm-gantt'), track=scroll?.querySelector('.pm-gantt-head-track'), label=scroll?.querySelector('.pm-gantt-head-label'), scrolling=document.scrollingElement;
      if(!scroll || !gantt || !track || !scrolling) return;
      scrolling.scrollLeft=snapshot.pageScrollLeft;
      scrolling.scrollTop=snapshot.pageScrollTop;
      const startDate=dateObject(gantt.dataset.pmGanttRangeStart), totalDays=Math.max(1,Number(gantt.dataset.pmGanttTotalDays)||1), trackWidth=track.getBoundingClientRect().width, labelWidth=label?.getBoundingClientRect().width||0, visibleTrackWidth=Math.max(0,scroll.clientWidth-labelWidth);
      if(startDate&&Number.isFinite(snapshot.anchorTime)&&trackWidth>0){
        const anchorDays=(snapshot.anchorTime-startDate.getTime())/86400000;
        const targetTrackX=anchorDays/totalDays*trackWidth;
        scroll.scrollLeft=Math.max(0,Math.min(scroll.scrollWidth-scroll.clientWidth,targetTrackX-visibleTrackWidth/2));
      }else scroll.scrollLeft=Math.max(0,Math.min(scroll.scrollWidth-scroll.clientWidth,snapshot.rawScrollLeft));
      if(snapshot.barSelector){
        const bar=target.querySelector(snapshot.barSelector);
        if(bar){
          if(Number.isFinite(snapshot.barTop)) scrolling.scrollTop+=bar.getBoundingClientRect().top-snapshot.barTop;
          try{bar.focus({preventScroll:true});}catch(_){ }
        }
      }
    };
    apply();
    requestAnimationFrame(apply);
  };

  const selectedProject = (data) => {
    const projects = data?.projects || [];
    const current = projects.find(project => project.id === ui.projectId && project.status !== 'archived');
    if(current) return current;
    const first = projects.find(project => project.status !== 'archived');
    ui.projectId = first?.id || '';
    return first || null;
  };
  const eventForProject = (project, data) => {
    if(!project) return null;
    const ids = project.event_ids?.length ? project.event_ids : (project.event_id ? [project.event_id] : []);
    return (data?.event_library || []).find(event => ids.includes(String(event.id))) || null;
  };
  const eventsForProject = (project, data) => {
    if(!project) return [];
    const ids = project.event_ids?.length ? project.event_ids : (project.event_id ? [project.event_id] : []);
    return (data?.event_library || []).filter(event => ids.includes(String(event.id)));
  };
  const projectTasks = (project, data) => {
    if(!project) return [];
    const rows = (data?.project_tasks || []).filter(task => String(task.project_id) === String(project.id)).map(task => ({...task, source:'project'}));
    eventsForProject(project, data).forEach(event => (event.tasks || []).forEach(task => {
      rows.push({
        ...task,
        source:'event',
        event_id:event.id,
        event_task_id:task.id,
        project_id:project.id,
        owner:task.owner || event.owner || project.owner || '',
        title:task.title || '未命名活动任务',
        category:normalizeTaskCategory(task.category || task.task_category),
        start_date:task.start_date || '',
        due_date:task.due_date || '',
        status:normalizeTaskStatus(task.status),
        priority:task.priority || 'medium',
        note:task.note || ''
      });
    }));
    return rows;
  };
  const findTask = (project, data, id, source='', eventId='') => projectTasks(project,data).find(task=>
    String(task.id)===String(id) &&
    (!source || task.source===source) &&
    (source!=='event' || !eventId || String(task.event_id)===String(eventId))
  );
  const allOwners = (data) => {
    const values = [];
    (data?.projects || []).forEach(project => values.push(project.owner));
    (data?.project_tasks || []).forEach(task => values.push(task.owner));
    (data?.event_library || []).forEach(event => { values.push(event.owner); (event.tasks || []).forEach(task => values.push(task.owner)); });
    const metaOwners = data?.meta?.lead_owners;
    if(Array.isArray(metaOwners)) metaOwners.forEach(owner => values.push(typeof owner === 'object' ? owner.name : owner));
    return [...new Set(values.map(value => String(value || '').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
  };
  const taskFiltered = (tasks) => tasks.filter(task => {
    if(ui.status !== 'all' && task.status !== ui.status) return false;
    if(ui.category !== 'all' && normalizeTaskCategory(task.category) !== ui.category) return false;
    if(ui.owner !== 'all' && String(task.owner || '') !== ui.owner) return false;
    if(ui.query && !`${task.title} ${normalizeTaskCategory(task.category)} ${task.owner} ${task.note} ${sourceLabel(task)} ${normalizeSubtasks(task.subtasks).map(item=>item.title).join(' ')}`.toLowerCase().includes(ui.query.toLowerCase())) return false;
    return true;
  });
  const isOverdue = (task) => validDate(task.due_date) && task.status !== 'done' && task.due_date < today();
  const taskExpansionKey = (task) => `${task.source||'project'}:${task.event_id||''}:${task.id||''}`;
  const ganttPalette = Object.freeze({
    cool:['#79a9cf','#4d8fc4','#2f70a7'],
    warm:['#e3aa6a','#c87c3d','#a9552d']
  });
  const ganttBarColor = (density='status', toneIndex=0) => {
    if(density==='cool'||density==='warm') return ganttPalette[density][toneIndex%ganttPalette[density].length];
    return '';
  };
  const taskProgressValue = (task) => {
    const fallback = task?.status === 'done' ? 100 : task?.status === 'doing' ? 50 : 0;
    return Math.max(0,Math.min(100,Number.isFinite(Number(task?.progress)) ? Number(task.progress) : fallback));
  };
  const exportFileStem = (value) => String(value || '市场项目').trim().replace(/[\\/:*?"<>|\s]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80) || '市场项目';
  const csvCell = (value) => {
    const text = String(value == null ? '' : value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g,'""')}"` : text;
  };
  const downloadExportFile = (filename, body, mime) => {
    const blob = new Blob([body],{type:mime});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const exportTaskRows = (tasks) => {
    const rows=[];
    (tasks||[]).forEach(task=>{
      const subtasks=normalizeSubtasks(task.subtasks);
      rows.push({level:1,parent:'',title:task.title,source:sourceLabel(task),category:normalizeTaskCategory(task.category),owner:task.owner||'',start:task.start_date||'',end:task.due_date||'',status:task.status,progress:taskProgressValue(task),priority:task.priority,note:task.note||'',task});
      subtasks.forEach((subtask,index)=>{
        const start=validDate(subtask.start_date)?subtask.start_date:(task.start_date||'');
        const end=validDate(subtask.due_date)?subtask.due_date:(validDate(subtask.start_date)?subtask.start_date:(task.due_date||''));
        rows.push({level:2,parent:task.title,title:subtask.title,source:'子任务',category:normalizeTaskCategory(task.category),owner:task.owner||'',start,end,status:subtask.done?'done':'todo',progress:subtask.done?100:0,priority:task.priority,note:'',task,subtask,index});
      });
    });
    return rows;
  };
  const exportProjectProgress = () => {
    const data=ensureData(), project=selectedProject(data);
    if(!project) return;
    const tasks=projectTasks(project,data), stats=projectStats(project,data), rows=exportTaskRows(tasks);
    const lines=[
      ['项目名称',project.name],
      ['项目状态',statusLabel(project.status)],
      ['项目负责人',project.owner||''],
      ['项目周期',project.start_date&&project.end_date?`${project.start_date} 至 ${project.end_date}`:(project.start_date||project.end_date||'未排期')],
      ['任务进度',`${stats.progress}%`],
      ['任务完成',`${stats.completed}/${stats.total}`],
      [],
      ['层级','父任务','任务名称','来源','任务类别','负责人','开始日期','截止日期','状态','进度','优先级','备注'],
      ...rows.map(row=>[row.level===1?'一级任务':'二级子任务',row.parent,row.title,row.source,row.category,row.owner,row.start,row.end,taskStatusLabel(row.status),`${row.progress}%`,priorityLabel(row.priority),row.note])
    ];
    const csv='\uFEFF'+lines.map(row=>row.map(csvCell).join(',')).join('\n')+'\n';
    downloadExportFile(`${exportFileStem(project.name)}-项目进度.csv`,csv,'text/csv;charset=utf-8');
    notify('项目进度已导出');
  };
  const exportProjectGantt = () => {
    const data=ensureData(), project=selectedProject(data);
    if(!project) return;
    const tasks=projectTasks(project,data), rows=exportTaskRows(tasks), stats=projectStats(project,data), range=projectDates(project,data,tasks), columns=timelineColumns(range.start,range.end,publicHolidayMap(data)), totalDays=Math.max(1,diffDays(range.start,range.end)+1);
    const labelWidth=300, columnWidth=ui.scale==='day'?58:ui.scale==='month'?122:96, trackWidth=Math.max(columnWidth,columns.length*columnWidth), width=labelWidth+trackWidth+32, headerY=78, headerHeight=46, rowHeight=46, footerHeight=40, rowsHeight=Math.max(rowHeight,rows.length*rowHeight), height=headerY+headerHeight+rowsHeight+footerHeight;
    const trackX=16+labelWidth, svgText=(value)=>escapeHtml(value), text=(x,y,value,size=12,fill='#24364b',weight=500,anchor='start')=>`<text x="${x}" y="${y}" font-family="-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${svgText(value)}</text>`;
    const parts=[`<?xml version="1.0" encoding="UTF-8"?>`,`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,`<rect width="100%" height="100%" fill="#ffffff"/>`,text(16,30,project.name,18,'#24364b',760),text(16,52,`${statusLabel(project.status)} · ${stats.progress}% · ${stats.completed}/${stats.total} 项完成`,11,'#536277',550),text(width-16,31,`${stats.progress}%`,22,'#277ed7',760,'end'),text(width-16,51,`${labelDate(range.start)} 至 ${labelDate(range.end)} · ${ui.scale==='day'?'日':ui.scale==='month'?'月':'周'}视图`,10,'#8b98a8',500,'end')];
    parts.push(`<rect x="16" y="${headerY}" width="${labelWidth}" height="${headerHeight}" fill="#f8fafc" stroke="#e2e8ef"/>`,text(30,headerY+28,'任务 / 里程碑',10,'#8b98a8',760));
    columns.forEach((column,index)=>{
      const x=trackX+index*columnWidth, fill=column.holidayLabel?'#f5e8ff':column.dayClass==='is-saturday'?'#eef7ff':column.dayClass==='is-sunday'?'#fff4e6':'#f8fafc', textColor=column.holidayLabel?'#8051a8':column.isWeekend?'#8a6a3d':'#536277', subColor=column.holidayLabel?'#986bc0':column.isWeekend?'#a77b45':'#8b98a8';
      parts.push(`<rect x="${x}" y="${headerY}" width="${columnWidth}" height="${headerHeight}" fill="${fill}" stroke="#e2e8ef"/>`,text(x+columnWidth/2,headerY+20,column.label,10,textColor,700,'middle'),text(x+columnWidth/2,headerY+35,column.holidayLabel||column.subLabel,8,subColor,600,'middle'));
    });
    rows.forEach((row,index)=>{
      const y=headerY+headerHeight+index*rowHeight, fill=index%2?'#fbfdff':'#ffffff', start=validDate(row.start)?row.start:range.start, end=validDate(row.end)?row.end:start, geometry=ganttGeometry(range.start,totalDays,start,end), x=trackX+geometry.left/100*trackWidth, barWidth=Math.max(24,geometry.width/100*trackWidth), color=row.level===2?(row.progress>=100?'#9bc8b3':(row.index%2?'#a8c5df':'#83a9cf')):(row.progress>=100?'#77b89f':isOverdue(row.task)?'#cb5e63':(row.task.source==='event'?'#6eafa0':'#4d8fc4'));
      parts.push(`<rect x="16" y="${y}" width="${labelWidth+trackWidth}" height="${rowHeight}" fill="${fill}" stroke="#edf1f4"/>`);
      if(row.level===1) parts.push(`<rect x="25" y="${y+14}" width="17" height="17" rx="5" fill="#277ed7"/><text x="33.5" y="${y+26.5}" font-family="sans-serif" font-size="8" font-weight="800" fill="#fff" text-anchor="middle">1</text>`);
      else parts.push(`<rect x="38" y="${y+15}" width="15" height="15" rx="5" fill="#e5ebf1"/><text x="45.5" y="${y+25.5}" font-family="sans-serif" font-size="7" font-weight="800" fill="#8b98a8" text-anchor="middle">2</text>`);
      parts.push(text(row.level===1?52:64,y+22,row.title,10,row.level===1?'#24364b':'#536277',row.level===1?740:580),text(row.level===1?52:64,y+36,`${row.category}${row.owner?' · '+row.owner:''}`,8,'#8b98a8',500));
      parts.push(`<rect x="${x.toFixed(1)}" y="${y+12}" width="${barWidth.toFixed(1)}" height="${row.level===1?22:17}" rx="${row.level===1?6:5}" fill="${color}" opacity="${row.level===1?1:.84}"/>`,text(x+8,y+(row.level===1?27:24),`${row.progress}%`,8,'#fff',700));
    });
    eventsForProject(project,data).forEach(event=>{
      [['start_date','活动开始','#b77820'],['end_date','活动结束','#6d6cc8']].forEach(([field,label,color])=>{
        if(!validDate(event?.[field])) return;
        const dayCenterOffset=ui.scale==='day'?0.5:0;
        const x=trackX+Math.max(0,Math.min(trackWidth,(diffDays(range.start,event[field])+dayCenterOffset)/totalDays*trackWidth));
        parts.push(`<line x1="${x.toFixed(1)}" y1="${headerY}" x2="${x.toFixed(1)}" y2="${headerY+headerHeight+rowsHeight}" stroke="${color}" stroke-width="1.4" stroke-dasharray="5 4"/><circle cx="${x.toFixed(1)}" cy="${headerY+8}" r="3.5" fill="${color}"/>`,text(x+6,headerY+13,`${event.name||'市场活动'} · ${label}`,8,color,700));
      });
    });
    parts.push(text(16,height-14,`导出时间 ${new Date().toLocaleString('zh-CN',{hour12:false})} · 数据来自当前项目`,9,'#8b98a8',500),'</svg>');
    downloadExportFile(`${exportFileStem(project.name)}-甘特图.svg`,parts.join(''),'image/svg+xml;charset=utf-8');
    notify('项目甘特图已导出');
  };
  const ganttGeometry = (rangeStart, totalDays, start, end) => {
    const left=Math.max(0,Math.min(100,(diffDays(rangeStart,start)/totalDays)*100));
    const width=Math.max(1.8,Math.min(100-left,((Math.max(0,diffDays(start,end))+1)/totalDays)*100));
    return {left,width};
  };
  const clampDateToRange = (value, rangeStart, rangeEnd) => {
    if(!validDate(value)) return rangeStart;
    return value<rangeStart?rangeStart:value>rangeEnd?rangeEnd:value;
  };
  const ganttDateFromPointer = (interaction, event) => {
    const rect=interaction.track.getBoundingClientRect(), usable=Math.max(1,rect.width), ratio=Math.max(0,Math.min(1,(event.clientX-rect.left)/usable));
    return addDays(interaction.rangeStart, Math.round(ratio*(interaction.totalDays-1)));
  };
  const ganttParentDescriptor = (row) => {
    if(!row) return null;
    return {row,taskId:String(row.dataset.pmTaskRow||''),source:String(row.dataset.pmTaskSource||'project'),eventId:String(row.dataset.pmEventId||'')};
  };
  const findGanttParentRow = (taskId, source='project', eventId='') => {
    const target=root();
    return [...(target?.querySelectorAll('.pm-gantt-parent-row')||[])].find(row=>String(row.dataset.pmTaskRow||'')===String(taskId||'')&&String(row.dataset.pmTaskSource||'project')===String(source||'project')&&String(row.dataset.pmEventId||'')===String(eventId||''))||null;
  };
  const ganttDropTargetFromPoint = (event) => {
    const node=document.elementFromPoint(event.clientX,event.clientY);
    const parentRow=node?.closest?.('.pm-gantt-parent-row');
    if(parentRow) return ganttParentDescriptor(parentRow);
    const subtaskRow=node?.closest?.('.pm-gantt-subtask-row');
    if(!subtaskRow) return null;
    const row=findGanttParentRow(subtaskRow.dataset.pmParentTask||'',subtaskRow.dataset.pmParentSource||'project',subtaskRow.dataset.pmParentEventId||'');
    return ganttParentDescriptor(row);
  };
  const sameGanttParent = (interaction, target) => !!target && String(interaction.taskId||'')===String(target.taskId||'') && String(interaction.source||'project')===String(target.source||'project') && String(interaction.eventId||'')===String(target.eventId||'');
  const updateGanttDropTarget = (interaction, event) => {
    if(!interaction.subtaskId) return;
    let target=ganttDropTargetFromPoint(event);
    if(sameGanttParent(interaction,target)) target=null;
    if(interaction.dropTarget?.row===target?.row) return;
    interaction.dropTarget?.row?.classList.remove('is-drop-target');
    interaction.dropTarget=target;
    target?.row?.classList.add('is-drop-target');
  };
  const clearGanttDropTarget = (interaction) => {
    interaction?.dropTarget?.row?.classList.remove('is-drop-target');
    if(interaction) interaction.dropTarget=null;
  };
  const projectStats = (project, data) => {
    const tasks = projectTasks(project,data), completed = tasks.filter(task => task.status === 'done').length;
    const progressTotal = tasks.reduce((sum,task)=>{
      const fallback = task.status === 'done' ? 100 : task.status === 'doing' ? 50 : 0;
      const value = Number.isFinite(Number(task.progress)) ? Number(task.progress) : fallback;
      return sum + Math.max(0,Math.min(100,value));
    },0);
    return {tasks, completed, total:tasks.length, progress:tasks.length ? Math.round(progressTotal / tasks.length) : 0, overdue:tasks.filter(isOverdue).length, blocked:project?.health === 'blocked' ? 1 : 0};
  };
  const projectDates = (project, data, tasks) => {
    const events = eventsForProject(project,data);
    const values = [project?.start_date, project?.end_date, ...events.flatMap(event=>[event.start_date,event.end_date,event.registration_deadline]), ...tasks.flatMap(task=>[task.start_date,task.due_date,...normalizeSubtasks(task.subtasks).flatMap(subtask=>[subtask.start_date,subtask.due_date])])].filter(validDate);
    const fallbackStart = addDays(today(), -7), fallbackEnd = addDays(today(), 28);
    let start = minDate(values, fallbackStart), end = maxDate(values, fallbackEnd);
    if(start > end) [start,end] = [end,start];
    if(ui.scale !== 'day' && diffDays(start,end) < 14){ start=addDays(start,-7); end=addDays(end,14); }
    const pad = ui.scale === 'day' ? 3 : ui.scale === 'month' ? 14 : 7;
    return {start:addDays(start,-pad),end:addDays(end,pad)};
  };
  const timelineColumns = (start,end,holidays={}) => {
    const result=[];
    if(ui.scale === 'month'){
      let cursor=dateObject(start), last=dateObject(end);
      cursor.setUTCDate(1);
      while(cursor<=last){
        const monthStart=dateString(cursor), monthEnd=dateString(new Date(Date.UTC(cursor.getUTCFullYear(),cursor.getUTCMonth()+1,0)));
        result.push({start:monthStart,end:monthEnd,label:labelDate(monthStart,{month:true}),subLabel:`${cursor.getUTCFullYear()}年`});
        cursor.setUTCMonth(cursor.getUTCMonth()+1);
      }
    }else if(ui.scale === 'week'){
      let cursor=dateObject(start), last=dateObject(end);
      const day=cursor.getUTCDay() || 7; cursor.setUTCDate(cursor.getUTCDate() - day + 1);
      while(cursor<=last){
        const weekStart=dateString(cursor), weekEnd=dateString(new Date(cursor.getTime()+6*86400000));
        result.push({start:weekStart,end:weekEnd,label:`${cursor.getUTCMonth()+1}/${cursor.getUTCDate()}`,subLabel:`第${isoWeek(cursor)}周`});
        cursor.setUTCDate(cursor.getUTCDate()+7);
      }
    }else{
      let cursor=dateObject(start), last=dateObject(end);
      const weekdays=['周日','周一','周二','周三','周四','周五','周六'];
      while(cursor<=last){
        const value=dateString(cursor);
        const dayOfWeek=cursor.getUTCDay();
        const holidayLabel=String(holidays[value]||'').trim();
        result.push({start:value,end:value,label:`${cursor.getUTCMonth()+1}/${cursor.getUTCDate()}`,subLabel:weekdays[dayOfWeek],holidayLabel,isHoliday:!!holidayLabel,isWeekend:dayOfWeek===0||dayOfWeek===6,dayClass:dayOfWeek===6?'is-saturday':dayOfWeek===0?'is-sunday':''});
        cursor.setUTCDate(cursor.getUTCDate()+1);
      }
    }
    return result;
  };
  const isoWeek = (date) => {
    const d = date instanceof Date ? new Date(date.getTime()) : dateObject(date);
    if(!d) return '';
    d.setUTCHours(0,0,0,0); d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7));
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(),0,1));
    return Math.ceil((((d-yearStart)/86400000)+1)/7);
  };

  const icon = (name) => `<i data-lucide="${escapeHtml(name)}" aria-hidden="true"></i>`;
  const refreshIcons = () => {
    try { window.lucide?.createIcons?.({attrs:{'aria-hidden':'true','stroke-width':1.7}}); } catch (_) {}
  };
  const notify = (message) => { try { if(typeof toast === 'function') toast(message); else window.toast?.(message); } catch (_) {} };
  const persist = async (before, label, mutate, opts={}) => {
    const current = getState();
    if(!current?.data) return false;
    try {
      mutate(current.data);
      ensureData();
      const fn = typeof persistStateChange === 'function' ? persistStateChange : null;
      if(fn){
        const ok = await fn(before, label, {failurePrefix:opts.failurePrefix || '项目保存失败'});
        if(!ok) return false;
      }else if(typeof window.persist === 'function'){
        await Promise.resolve(window.persist(label));
      }
      return true;
    }catch(error){
      current.data = before;
      try { if(typeof normalizeData === 'function') normalizeData(); } catch (_) {}
      notify(`${opts.failurePrefix || '项目保存失败'}：${error?.message || error}`);
      return false;
    }
  };

  const renderEmpty = () => {
    return `<div class="pm-empty-state">${icon('folder-plus')}<h3>开一个新的市场项目管理</h3></div>`;
  };
  const renderKpis = (data) => {
    const projects=(data?.projects||[]).filter(project=>project.status!=='archived');
    const stats=projects.map(project=>projectStats(project,data));
    const overdue=stats.reduce((sum,item)=>sum+item.overdue,0), blocked=projects.filter(project=>project.health==='blocked').length;
    const active=projects.filter(project=>['planning','active','at_risk'].includes(project.status)).length;
    const total=stats.reduce((sum,item)=>sum+item.total,0), completed=stats.reduce((sum,item)=>sum+item.completed,0);
    return `<div class="pm-kpis"><button type="button" class="pm-kpi" data-pm-kpi-detail="active" aria-haspopup="dialog" aria-label="查看进行中项目明细"><span>进行中项目</span><b>${active}</b><small>点击查看项目</small></button><button type="button" class="pm-kpi" data-pm-kpi-detail="tasks" aria-haspopup="dialog" aria-label="查看整体任务明细"><span>整体任务</span><b>${total}</b><small>${completed} 项已完成</small></button><button type="button" class="pm-kpi ${overdue?'is-alert':''}" data-pm-kpi-detail="overdue" aria-haspopup="dialog" aria-label="查看逾期任务明细"><span>逾期任务</span><b>${overdue}</b><small>${overdue?'需要尽快跟进':'当前没有逾期'}</small></button><button type="button" class="pm-kpi ${blocked?'is-alert':''}" data-pm-kpi-detail="blocked" aria-haspopup="dialog" aria-label="查看阻塞项目明细"><span>阻塞项目</span><b>${blocked}</b><small>${blocked?'存在关键风险':'当前暂无阻塞'}</small></button></div>`;
  };
  const renderToolbar = (data, project) => {
    const projects=(data?.projects||[]).filter(item=>item.status!=='archived');
    const owners=allOwners(data);
    const categories=taskCategoryFilterOptions(projectTasks(project,data),ui.category);
    return `<div class="pm-toolbar"><div class="pm-project-picker"><label for="pm-project-select">当前项目</label><select id="pm-project-select" data-pm-project-select>${projects.length?projects.map(item=>`<option value="${escapeHtml(item.id)}" ${item.id===project?.id?'selected':''}>${escapeHtml(item.name)}</option>`).join(''):'<option value="">暂无项目</option>'}</select></div><div class="pm-toolbar-actions"><button class="pm-button pm-button-primary" type="button" data-pm-new-project>${icon('plus')}新增项目</button>${project?`<button class="pm-button" type="button" data-pm-add-task>${icon('list-plus')}新增任务</button><button class="pm-icon-button" type="button" data-pm-edit-project title="编辑项目" aria-label="编辑项目">${icon('pencil')}</button>`:''}</div></div><div class="pm-filterbar"><div class="pm-view-switch" role="tablist" aria-label="项目视图"><button type="button" data-pm-view="gantt" role="tab" aria-selected="${ui.view==='gantt'}" class="${ui.view==='gantt'?'is-active':''}">${icon('gantt-chart')}甘特时间线</button><button type="button" data-pm-view="tasks" role="tab" aria-selected="${ui.view==='tasks'}" class="${ui.view==='tasks'?'is-active':''}">${icon('list-checks')}任务清单</button></div>${ui.view==='gantt'?`<div class="pm-scale-switch" role="group" aria-label="时间粒度"><button type="button" data-pm-scale="day" aria-pressed="${ui.scale==='day'}" class="${ui.scale==='day'?'is-active':''}">日</button><button type="button" data-pm-scale="week" aria-pressed="${ui.scale==='week'}" class="${ui.scale==='week'?'is-active':''}">周</button><button type="button" data-pm-scale="month" aria-pressed="${ui.scale==='month'}" class="${ui.scale==='month'?'is-active':''}">月</button></div>`:''}<label class="pm-search">${icon('search')}<input type="search" data-pm-query value="${escapeHtml(ui.query)}" placeholder="搜索任务、类别、负责人"></label><select data-pm-status-filter aria-label="任务状态"><option value="all" ${ui.status==='all'?'selected':''}>全部状态</option><option value="todo" ${ui.status==='todo'?'selected':''}>待处理</option><option value="doing" ${ui.status==='doing'?'selected':''}>进行中</option><option value="done" ${ui.status==='done'?'selected':''}>已完成</option></select><select data-pm-category-filter aria-label="任务类别">${categories}</select><select data-pm-owner-filter aria-label="任务负责人"><option value="all">全部负责人</option>${owners.map(owner=>`<option value="${escapeHtml(owner)}" ${ui.owner===owner?'selected':''}>${escapeHtml(owner)}</option>`).join('')}</select></div>`;
  };
  const renderProjectSummary = (project,data) => {
    if(!project) return '';
    const stats=projectStats(project,data), event=eventForProject(project,data), healthLabel={normal:'正常',risk:'有风险',blocked:'已阻塞'}[project.health]||'正常';
    const eventDate=event ? `${event.start_date||''}${event.end_date&&event.end_date!==event.start_date?' 至 '+event.end_date:''}` : '';
    const meta=[event?`${icon('calendar')} ${escapeHtml(event.name)}${eventDate?` · ${escapeHtml(eventDate)}`:''}`:'',project.owner?`${icon('user-round')} ${escapeHtml(project.owner)}`:''].filter(Boolean).join(' · ');
    const goalLong=project.goal.length>60, goalExpanded=ui.expandedGoalProjectId===project.id;
    const goal=project.goal?`<div class="pm-goal-wrap"><p id="pm-project-goal-${escapeHtml(project.id)}" class="pm-goal ${goalLong&&!goalExpanded?'is-collapsed':''}">${escapeHtml(project.goal)}</p>${goalLong?`<button type="button" class="pm-goal-toggle" data-pm-toggle-goal="${escapeHtml(project.id)}" aria-expanded="${goalExpanded}" aria-controls="pm-project-goal-${escapeHtml(project.id)}">${icon(goalExpanded?'chevron-up':'chevron-down')}${goalExpanded?'收起项目说明':'展开项目说明'}</button>`:''}</div>`:'';
    return `<section class="pm-project-summary"><div class="pm-summary-main"><div class="pm-eyebrow">市场项目</div><div class="pm-title-row"><h2><button type="button" class="pm-project-title-button" data-pm-edit-project aria-label="编辑项目：${escapeHtml(project.name)}">${escapeHtml(project.name)}</button></h2><span class="pm-status pm-status-${escapeHtml(project.status)}">${escapeHtml(statusLabel(project.status))}</span><span class="pm-health pm-health-${escapeHtml(project.health)}">${escapeHtml(healthLabel)}</span></div>${meta?`<p class="pm-summary-meta">${meta}</p>`:''}${goal}</div><div class="pm-summary-progress"><div class="pm-summary-progress-head"><span>任务进度</span><b>${stats.progress}%</b></div><div class="pm-progress-track"><i style="width:${stats.progress}%"></i></div><small>${stats.completed}/${stats.total} 项完成${stats.overdue?` · <em>${stats.overdue} 项逾期</em>`:''}</small><div class="pm-summary-export-actions" role="group" aria-label="导出当前项目"><button type="button" class="pm-summary-export-button" data-pm-export-gantt title="导出当前项目甘特图">${icon('file-chart-column')}导出甘特图</button><button type="button" class="pm-summary-export-button" data-pm-export-progress title="导出当前项目进度明细">${icon('table-2')}导出进度</button></div></div></section>`;
  };
  const renderTimeline = (project,data) => {
    const rawTasks=projectTasks(project,data), tasks=taskFiltered(rawTasks), range=projectDates(project,data,rawTasks), holidays=publicHolidayMap(data), columns=timelineColumns(range.start,range.end,holidays), totalDays=Math.max(1,diffDays(range.start,range.end)+1), columnSize=ui.scale==='day'?52:ui.scale==='month'?180:120;
    const event=eventForProject(project,data), todayPos=Math.max(0,Math.min(100,(diffDays(range.start,today())/totalDays)*100));
    const eventBoundaryOffset=ui.scale==='day'?0.5:0;
    const eventBoundaries=eventsForProject(project,data).flatMap(activity=>[['start_date','start','活动开始','flag'],['end_date','end','活动结束','circle-check-big']].filter(([field])=>validDate(activity?.[field])).map(([field,type,label,iconName])=>({date:activity[field],type,label,iconName,eventName:activity.name||'市场活动',left:Math.max(0,Math.min(100,((diffDays(range.start,activity[field])+eventBoundaryOffset)/totalDays)*100))})));
    const eventBoundaryLines=eventBoundaries.map(boundary=>`<span class="pm-event-boundary-line pm-event-boundary-${boundary.type}" style="left:${boundary.left}%" aria-hidden="true"></span>`).join('');
    const eventBoundaryLabels=eventBoundaries.map(boundary=>`<span class="pm-event-boundary-label pm-event-boundary-${boundary.type}" style="left:${boundary.left}%" title="${escapeHtml(boundary.eventName)} · ${escapeHtml(boundary.label)}：${escapeHtml(boundary.date)}" role="img" aria-label="${escapeHtml(boundary.eventName)} · ${escapeHtml(boundary.label)}：${escapeHtml(boundary.date)}">${icon(boundary.iconName)}<small>${escapeHtml(boundary.label)}</small></span>`).join('');
    const columnHeaders=columns.map(column=>`<div class="pm-gantt-period ${column.isWeekend?'is-weekend':''} ${column.isHoliday?'is-holiday':''} ${column.dayClass||''}" ${column.holidayLabel?`data-pm-holiday="${escapeHtml(column.holidayLabel)}" title="法定节假日：${escapeHtml(column.holidayLabel)}" aria-label="${escapeHtml(column.label)} ${escapeHtml(column.subLabel)}，法定节假日：${escapeHtml(column.holidayLabel)}"`:''}><b>${escapeHtml(column.label)}</b><small>${escapeHtml(column.subLabel)}</small></div>`).join('');
    const weekendBands=ui.scale==='day'?columns.map((column,index)=>column.isWeekend||column.isHoliday?`<span class="pm-gantt-weekend-band ${column.isWeekend?'is-weekend':''} ${column.isHoliday?'is-holiday':''} ${column.dayClass||''}" ${column.holidayLabel?`title="法定节假日：${escapeHtml(column.holidayLabel)}"`:''} style="left:${index/columns.length*100}%;width:${100/columns.length}%" aria-hidden="true"></span>`:'').join(''):'';
    const expandableTasks=tasks.filter(task=>subtaskStats(task).total>0), allSubtasksExpanded=expandableTasks.length>0&&expandableTasks.every(task=>ui.expandedSubtaskTasks.has(taskExpansionKey(task)));
    const ganttHeadLabel=`<div class="pm-gantt-head-label"><div class="pm-gantt-head-label-main"><span>任务 / 里程碑</span><small>${expandableTasks.length?`${expandableTasks.length} 项含子任务`:'暂无子任务'}</small></div><div class="pm-gantt-bulk-actions" role="group" aria-label="批量控制子任务"><button type="button" class="pm-gantt-bulk-button" data-pm-expand-all-subtasks ${!expandableTasks.length||allSubtasksExpanded?'disabled':''} aria-pressed="${allSubtasksExpanded}" title="展开当前视图中的全部子任务">${icon('chevrons-down')}展开全部</button><button type="button" class="pm-gantt-bulk-button" data-pm-collapse-all-subtasks ${!expandableTasks.length||!allSubtasksExpanded?'disabled':''} aria-pressed="${!allSubtasksExpanded}" title="收起当前视图中的全部子任务">${icon('chevrons-up')}收起全部</button></div></div>`;
    const renderBar = ({title,start,end,status,overdue,source,eventId,taskId,subtaskId='',density='status',toneIndex=0,child=false}) => {
      const geometry=ganttGeometry(range.start,totalDays,start,end), color=ganttBarColor(density,toneIndex), densityClass=density==='status'?'':`pm-density-${density}`, childClass=child?'pm-subtask-bar':'pm-parent-bar';
      const style=`left:${geometry.left}%;width:${geometry.width}%;${color?`--pm-bar-color:${color};`:''}`;
      return `<button type="button" class="pm-task-bar ${childClass} ${densityClass} pm-task-${escapeHtml(status)} ${overdue?'is-overdue':''}" style="${style}" data-pm-gantt-bar data-pm-gantt-task-id="${escapeHtml(taskId)}" data-pm-gantt-subtask-id="${escapeHtml(subtaskId)}" data-pm-gantt-source="${escapeHtml(source)}" data-pm-gantt-event-id="${escapeHtml(eventId||'')}" data-pm-gantt-start="${escapeHtml(start)}" data-pm-gantt-end="${escapeHtml(end)}" data-pm-gantt-title="${escapeHtml(title)}" data-pm-edit-task="${escapeHtml(taskId)}" data-pm-task-source="${escapeHtml(source)}" data-pm-event-id="${escapeHtml(eventId||'')}" aria-grabbed="false" aria-label="调整排期：${escapeHtml(title)}" title="${escapeHtml(title)} · ${escapeHtml(start)} 至 ${escapeHtml(end)}"><span class="pm-task-bar-handle pm-task-bar-handle-start" data-pm-resize="start" aria-hidden="true"></span><span class="pm-task-bar-label">${escapeHtml(title)}</span><span class="pm-task-bar-handle pm-task-bar-handle-end" data-pm-resize="end" aria-hidden="true"></span></button>`;
    };
    let expandedChildCount=0;
    const rows=tasks.length ? tasks.map(task=>{
      const start=validDate(task.start_date)?task.start_date:(validDate(task.due_date)?task.due_date:range.start), end=validDate(task.due_date)?task.due_date:start;
      const child=subtaskStats(task), childMeta=child.total?` · ${child.done}/${child.total} 子任务`:'', expansionKey=taskExpansionKey(task);
      const childQueryMatch=!!ui.query&&child.subtasks.some(subtask=>subtask.title.toLowerCase().includes(ui.query.toLowerCase()));
      const expanded=child.total>0&&(ui.expandedSubtaskTasks.has(expansionKey)||childQueryMatch);
      if(expanded) expandedChildCount+=child.total;
      const toggle=child.total?`<button type="button" class="pm-subtask-toggle" data-pm-toggle-subtasks="${escapeHtml(expansionKey)}" aria-expanded="${expanded}" aria-label="${expanded?'收起':'展开'}「${escapeHtml(task.title)}」的 ${child.total} 个子任务" title="${expanded?'收起子任务':'展开子任务'}">${icon(expanded?'chevron-down':'chevron-right')}<span>${child.total}</span></button>`:'';
      const parentGeometry=ganttGeometry(range.start,totalDays,start,end);
      const parentBar=renderBar({title:task.title,start,end,status:task.status,overdue:isOverdue(task),source:task.source,eventId:task.event_id,taskId:task.id,density:child.total>=3?'warm':child.total?'cool':'status'});
      const parentRow=`<div class="pm-gantt-row pm-gantt-parent-row ${child.total?'has-subtasks':''} ${expanded?'is-expanded':''} ${isOverdue(task)?'is-overdue':''}" data-pm-task-row="${escapeHtml(task.id)}" data-pm-task-source="${escapeHtml(task.source)}" data-pm-event-id="${escapeHtml(task.event_id||'')}" data-pm-level="1" aria-level="1"><div class="pm-gantt-label"><span class="pm-level-marker pm-level-parent" aria-hidden="true">1</span>${toggle}<span class="pm-source-dot pm-source-${task.source}"></span><div><b title="${escapeHtml(task.title)}">${escapeHtml(task.title)}</b><small>${escapeHtml(sourceLabel(task))} · ${escapeHtml(normalizeTaskCategory(task.category))}${task.owner?` · ${escapeHtml(task.owner)}`:''}${childMeta}</small></div><button type="button" class="pm-row-action" data-pm-edit-task="${escapeHtml(task.id)}" data-pm-task-source="${escapeHtml(task.source)}" data-pm-event-id="${escapeHtml(task.event_id||'')}" title="编辑任务" aria-label="编辑任务">${icon('pencil')}</button></div><div class="pm-gantt-track" style="--pm-columns:${columns.length};--pm-column-size:${columnSize}px">${weekendBands}${eventBoundaryLines}<div class="pm-today-line" style="left:${todayPos}%" aria-hidden="true"></div>${event && event.start_date===task.due_date?`<span class="pm-event-marker" style="left:${parentGeometry.left}%" title="活动日期">${icon('flag')}</span>`:''}${parentBar}</div></div>`;
      const childRows=expanded?child.subtasks.map(subtask=>{
        const inherited=!validDate(subtask.start_date)&&!validDate(subtask.due_date), childStart=validDate(subtask.start_date)?subtask.start_date:start, childEnd=validDate(subtask.due_date)?subtask.due_date:(validDate(subtask.start_date)?subtask.start_date:end);
        const overdue=!subtask.done&&validDate(childEnd)&&childEnd<today(), state=subtask.done?'done':'todo', dateMeta=inherited?'继承父任务排期':`${labelDate(childStart)} 至 ${labelDate(childEnd)}`;
        const childBar=renderBar({title:subtask.title,start:childStart,end:childEnd,status:state,overdue,density:child.total>=3?'warm':'cool',toneIndex:child.subtasks.indexOf(subtask),source:task.source,eventId:task.event_id,taskId:task.id,subtaskId:subtask.id,child:true});
        return `<div class="pm-gantt-row pm-gantt-subtask-row ${overdue?'is-overdue':''}" data-pm-gantt-subtask="${escapeHtml(subtask.id)}" data-pm-parent-task="${escapeHtml(task.id)}" data-pm-parent-source="${escapeHtml(task.source)}" data-pm-parent-event-id="${escapeHtml(task.event_id||'')}" data-pm-level="2" aria-level="2"><div class="pm-gantt-label"><span class="pm-level-marker pm-level-child" aria-hidden="true">2</span><span class="pm-subtask-branch">${icon('corner-down-right')}</span><span class="pm-subtask-check ${subtask.done?'is-done':''}">${icon(subtask.done?'circle-check-big':'circle')}</span><div><b title="${escapeHtml(subtask.title)}">${escapeHtml(subtask.title)}</b><small>子任务 · ${escapeHtml(dateMeta)}${subtask.done?' · 已完成':''}</small></div><button type="button" class="pm-row-action" data-pm-edit-task="${escapeHtml(task.id)}" data-pm-task-source="${escapeHtml(task.source)}" data-pm-event-id="${escapeHtml(task.event_id||'')}" title="编辑所属任务" aria-label="编辑子任务：${escapeHtml(subtask.title)}">${icon('pencil')}</button></div><div class="pm-gantt-track" style="--pm-columns:${columns.length};--pm-column-size:${columnSize}px">${weekendBands}${eventBoundaryLines}<div class="pm-today-line" style="left:${todayPos}%" aria-hidden="true"></div>${childBar}</div></div>`;
      }).join(''):'';
      return parentRow+childRows;
    }).join('') : `<div class="pm-gantt-no-results">${icon('inbox')}没有符合筛选条件的任务</div>`;
    return `<div class="pm-gantt-shell"><div class="pm-gantt-scroll"><div class="pm-gantt pm-gantt-${escapeHtml(ui.scale)}" data-pm-gantt-range-start="${escapeHtml(range.start)}" data-pm-gantt-range-end="${escapeHtml(range.end)}" data-pm-gantt-total-days="${totalDays}" style="--pm-columns:${columns.length};--pm-column-size:${columnSize}px"><div class="pm-gantt-head">${ganttHeadLabel}<div class="pm-gantt-head-track">${columnHeaders}${weekendBands}${eventBoundaryLines}<div class="pm-today-line" style="left:${todayPos}%" aria-label="今天"></div>${eventBoundaryLabels}</div></div><div class="pm-gantt-body">${rows}</div></div></div><div class="pm-gantt-legend"><span><i class="pm-legend-dot project"></i>项目任务</span><span><i class="pm-legend-dot event"></i>活动任务</span><span><i class="pm-level-swatch parent"></i>一级任务</span><span><i class="pm-level-swatch child"></i>二级子任务</span><span><i class="pm-legend-holiday"></i>法定节假日</span><span><i class="pm-legend-event-start"></i>活动开始</span><span><i class="pm-legend-event-end"></i>活动结束</span><span><i class="pm-legend-line"></i>今天</span><span class="pm-legend-hint">共 ${tasks.length} 项任务${expandedChildCount?` · 展开 ${expandedChildCount} 个子任务`:''} · ${labelDate(range.start)} 至 ${labelDate(range.end)}</span></div></div>`;
  };
  const renderTaskList = (project,data) => {
    const tasks=taskFiltered(projectTasks(project,data));
    return `<div class="pm-task-list"><div class="pm-task-list-head"><span>任务</span><span>类别</span><span>来源</span><span>负责人</span><span>截止日期</span><span>状态</span><span>优先级</span><span></span></div>${tasks.length?tasks.map(task=>{const child=subtaskStats(task), detail=[task.note,child.label].filter(Boolean).join(' · ');return `<div class="pm-task-row ${isOverdue(task)?'is-overdue':''}" data-pm-task-row="${escapeHtml(task.id)}"><div class="pm-task-title"><span class="pm-source-dot pm-source-${task.source}"></span><div><b>${escapeHtml(task.title)}</b><small>${escapeHtml(detail)}</small></div></div><span class="pm-task-category">${escapeHtml(normalizeTaskCategory(task.category))}</span><span class="pm-task-source">${escapeHtml(sourceLabel(task))}</span><span>${escapeHtml(task.owner||'未分配')}</span><span class="${isOverdue(task)?'pm-overdue':''}">${escapeHtml(task.due_date||'未排期')}</span><span><em class="pm-task-status pm-task-status-${escapeHtml(task.status)}">${escapeHtml(taskStatusLabel(task.status))}</em></span><span>${escapeHtml(priorityLabel(task.priority))}</span><button class="pm-row-action" type="button" data-pm-edit-task="${escapeHtml(task.id)}" data-pm-task-source="${escapeHtml(task.source)}" data-pm-event-id="${escapeHtml(task.event_id||'')}" aria-label="编辑任务" title="编辑任务">${icon('ellipsis')}</button></div>`;}).join(''):`<div class="pm-task-no-results">${icon('inbox')}没有符合筛选条件的任务</div>`}</div>`;
  };

  const kpiDetailRows = (data, type) => {
    const projects=(data?.projects||[]).filter(project=>project.status!=='archived');
    if(type==='active') return projects.filter(project=>['planning','active','at_risk'].includes(project.status));
    if(type==='blocked') return projects.filter(project=>project.health==='blocked');
    const seen=new Set(), tasks=[];
    projects.forEach(project=>projectTasks(project,data).forEach(task=>{
      const key=`${project.id}:${task.source}:${task.event_id||''}:${task.id}`;
      if(seen.has(key)) return;
      seen.add(key);
      tasks.push({...task,detail_project:project});
    }));
    tasks.sort((a,b)=>String(a.due_date||'9999-12-31').localeCompare(String(b.due_date||'9999-12-31')) || String(a.title||'').localeCompare(String(b.title||''),'zh-CN'));
    return type==='overdue' ? tasks.filter(isOverdue) : tasks;
  };
  const kpiDetailModal = (data, type) => {
    const config={
      active:{title:'进行中项目',empty:'目前没有进行中的项目',icon:'folder-kanban',kind:'project'},
      tasks:{title:'整体任务',empty:'目前还没有项目任务',icon:'list-checks',kind:'task'},
      overdue:{title:'逾期任务',empty:'当前没有逾期任务',icon:'calendar-check-2',kind:'task'},
      blocked:{title:'阻塞项目',empty:'当前没有阻塞项目',icon:'shield-check',kind:'project'}
    }[type] || {title:'明细',empty:'暂无明细',icon:'inbox',kind:'task'};
    const rows=kpiDetailRows(data,type);
    const content=rows.length ? rows.map(row=>{
      if(config.kind==='project'){
        const health={normal:'正常',risk:'有风险',blocked:'已阻塞'}[row.health]||'正常';
        const meta=[row.owner||'未分配负责人',row.start_date&&row.end_date?`${row.start_date} 至 ${row.end_date}`:(row.start_date||row.end_date||'未排期')].filter(Boolean).join(' · ');
        return `<button type="button" class="pm-detail-item" data-pm-detail-project="${escapeHtml(row.id)}" aria-label="编辑项目：${escapeHtml(row.name)}"><span class="pm-detail-leading">${icon('folder-kanban')}</span><span class="pm-detail-copy"><b>${escapeHtml(row.name)}</b><small>${escapeHtml(meta)}</small></span><span class="pm-detail-badges"><em class="pm-status pm-status-${escapeHtml(row.status)}">${escapeHtml(statusLabel(row.status))}</em>${row.health!=='normal'?`<em class="pm-health pm-health-${escapeHtml(row.health)}">${escapeHtml(health)}</em>`:''}</span>${icon('chevron-right')}</button>`;
      }
      const project=row.detail_project, child=subtaskStats(row), meta=[project?.name||'未命名项目',normalizeTaskCategory(row.category),sourceLabel(row),row.owner||'未分配负责人',child.label,row.due_date?`截止 ${row.due_date}`:'未排期'].filter(Boolean).join(' · ');
      return `<button type="button" class="pm-detail-item ${isOverdue(row)?'is-overdue':''}" data-pm-detail-task="${escapeHtml(row.id)}" data-pm-detail-project-id="${escapeHtml(project?.id||row.project_id||'')}" data-pm-task-source="${escapeHtml(row.source)}" data-pm-event-id="${escapeHtml(row.event_id||'')}" aria-label="编辑任务：${escapeHtml(row.title)}"><span class="pm-detail-leading">${icon(row.source==='event'?'calendar-days':'circle-check-big')}</span><span class="pm-detail-copy"><b>${escapeHtml(row.title)}</b><small>${escapeHtml(meta)}</small></span><span class="pm-detail-badges"><em class="pm-task-status pm-task-status-${escapeHtml(row.status)}">${escapeHtml(taskStatusLabel(row.status))}</em></span>${icon('chevron-right')}</button>`;
    }).join('') : `<div class="pm-detail-empty">${icon(config.icon)}<b>${escapeHtml(config.empty)}</b></div>`;
    return `<div class="pm-modal-backdrop" data-pm-modal-backdrop><div class="pm-modal pm-detail-modal" role="dialog" aria-modal="true" aria-labelledby="pm-detail-modal-title"><header><div><span class="pm-eyebrow">项目明细</span><h3 id="pm-detail-modal-title">${escapeHtml(config.title)}</h3></div><span class="pm-modal-count">${rows.length} 项</span><button type="button" class="pm-icon-button" data-pm-close-modal aria-label="关闭">${icon('x')}</button></header><div class="pm-detail-list">${content}</div><footer><span></span><button type="button" class="pm-button pm-button-primary" data-pm-close-modal>关闭</button></footer></div></div>`;
  };

  const projectModal = (data, project) => {
    const editing=!!project;
    const events=(data?.event_library||[]).map((event,index)=>({event,index})).sort((a,b)=>{
      const dateA=String(a.event?.start_date||a.event?.end_date||'');
      const dateB=String(b.event?.start_date||b.event?.end_date||'');
      if(dateA!==dateB){
        if(!dateA) return 1;
        if(!dateB) return -1;
        return dateB.localeCompare(dateA);
      }
      return a.index-b.index;
    }).map(item=>item.event);
    const currentIds=project?.event_ids?.length?project.event_ids:(project?.event_id?[project.event_id]:(ui.sourceEventId?[ui.sourceEventId]:[]));
    return `<div class="pm-modal-backdrop" data-pm-modal-backdrop><div class="pm-modal" role="dialog" aria-modal="true" aria-labelledby="pm-project-modal-title"><header><div><span class="pm-eyebrow">项目设置</span><h3 id="pm-project-modal-title">${editing?'编辑项目':'新增项目'}</h3></div><button type="button" class="pm-icon-button" data-pm-close-modal aria-label="关闭">${icon('x')}</button></header><form data-pm-form="project"><div class="pm-form-grid"><label class="pm-field pm-field-wide"><span>项目名称 *</span><input name="name" required value="${escapeHtml(project?.name||'')}" placeholder="例如：2026 官网改版计划"></label><div class="pm-field pm-field-wide pm-event-field"><span>关联市场活动（可选）</span><div class="pm-event-picker-row"><label class="pm-event-search">${icon('search')}<input type="search" data-pm-event-query placeholder="搜索活动名称、日期或负责人" autocomplete="off" aria-label="搜索市场活动"></label><select name="event_id" aria-label="关联市场活动"><option value="">不关联市场活动（独立项目）</option>${events.map(event=>`<option value="${escapeHtml(event.id)}" data-pm-event-search="${escapeHtml(`${event.name||''} ${event.start_date||''} ${event.end_date||''} ${event.owner||''} ${event.city||''}`.toLowerCase())}" ${currentIds.includes(String(event.id))?'selected':''}>${escapeHtml(event.name||'未命名活动')} · ${escapeHtml(event.start_date||'未排期')}</option>`).join('')}</select></div><small data-pm-event-search-result>按日期倒序显示</small></div><label class="pm-field"><span>项目负责人</span><input name="owner" value="${escapeHtml(project?.owner||'')}" placeholder="负责人姓名"></label><label class="pm-field"><span>开始日期</span><input type="date" name="start_date" value="${escapeHtml(project?.start_date||'')}"></label><label class="pm-field"><span>结束日期</span><input type="date" name="end_date" value="${escapeHtml(project?.end_date||'')}"></label><label class="pm-field"><span>项目状态</span><select name="status"><option value="planning" ${project?.status==='planning'?'selected':''}>筹备中</option><option value="active" ${project?.status==='active'?'selected':''}>执行中</option><option value="at_risk" ${project?.status==='at_risk'?'selected':''}>有风险</option><option value="completed" ${project?.status==='completed'?'selected':''}>已完成</option><option value="archived" ${project?.status==='archived'?'selected':''}>已归档</option></select></label><label class="pm-field"><span>项目健康度</span><select name="health"><option value="normal" ${project?.health==='normal'?'selected':''}>正常</option><option value="risk" ${project?.health==='risk'?'selected':''}>有风险</option><option value="blocked" ${project?.health==='blocked'?'selected':''}>已阻塞</option></select></label><label class="pm-field pm-field-wide"><span>项目目标</span><textarea name="goal" rows="2" placeholder="例如：按期完成核心交付并沉淀复盘结果">${escapeHtml(project?.goal||'')}</textarea></label></div><footer>${editing?`<button type="button" class="pm-button pm-button-danger" data-pm-archive-project="${escapeHtml(project.id)}">${icon('archive')}归档项目</button>`:''}<span></span><button type="button" class="pm-button" data-pm-close-modal>取消</button><button type="submit" class="pm-button pm-button-primary">${icon('check')}${editing?'保存修改':'创建项目'}</button></footer></form></div></div>`;
  };
  const renderSubtaskRow = (subtask={}, defaults={}) => {
    const row=normalizeSubtasks([subtask])[0]||{id:makeId('SUBTASK'),title:'',done:false,start_date:'',due_date:''};
    const fallbackStart=validDate(defaults.start_date)?defaults.start_date:'', startDate=validDate(row.start_date)?row.start_date:fallbackStart;
    const fallbackDue=validDate(defaults.due_date)&&(!startDate||defaults.due_date>=startDate)?defaults.due_date:startDate;
    const dueDate=validDate(row.due_date)&&(!startDate||row.due_date>=startDate)?row.due_date:fallbackDue;
    return `<div class="pm-subtask-row" data-pm-subtask-row data-pm-subtask-id="${escapeHtml(row.id)}"><div class="pm-subtask-main"><input type="checkbox" data-pm-subtask-done ${row.done?'checked':''} aria-label="标记子任务完成"><input type="text" data-pm-subtask-title maxlength="120" value="${escapeHtml(row.title)}" placeholder="输入子任务名称" aria-label="子任务名称"><button type="button" class="pm-row-action" data-pm-remove-subtask aria-label="删除子任务" title="删除子任务">${icon('trash-2')}</button></div><div class="pm-subtask-dates"><label><span>开始</span><input type="date" data-pm-subtask-start value="${escapeHtml(startDate)}" aria-label="子任务开始日期"></label><label><span>截止</span><input type="date" data-pm-subtask-due min="${escapeHtml(startDate)}" value="${escapeHtml(dueDate)}" aria-label="子任务截止日期"></label></div></div>`;
  };
  const renderSubtaskEditor = (subtasks=[], defaults={}) => {
    const rows=normalizeSubtasks(subtasks);
    return rows.length?rows.map(row=>renderSubtaskRow(row,defaults)).join(''):`<div class="pm-subtask-empty" data-pm-subtask-empty>还没有子任务，可按执行步骤继续拆分。</div>`;
  };
  const taskTemplateOptions = (templates=[]) => {
    const rows=[...templates].sort((a,b)=>String(b.updated_at||'').localeCompare(String(a.updated_at||''))||String(a.name||'').localeCompare(String(b.name||''),'zh-CN'));
    return `<option value="">${rows.length?'不使用模板':'模板库暂无内容，可在保存任务时加入'}</option>${rows.map(template=>`<option value="${escapeHtml(template.id)}">${escapeHtml(template.name)}</option>`).join('')}`;
  };
  const collectSubtasks = (form) => [...form.querySelectorAll('[data-pm-subtask-row]')].map(row=>{
    const startDate=String(row.querySelector('[data-pm-subtask-start]')?.value||''), rawDue=String(row.querySelector('[data-pm-subtask-due]')?.value||'');
    return {id:String(row.dataset.pmSubtaskId||makeId('SUBTASK')),title:String(row.querySelector('[data-pm-subtask-title]')?.value||'').trim(),done:!!row.querySelector('[data-pm-subtask-done]')?.checked,start_date:validDate(startDate)?startDate:'',due_date:validDate(rawDue)&&(!validDate(startDate)||rawDue>=startDate)?rawDue:(validDate(startDate)?startDate:'')};
  }).filter(row=>row.title);
  const validateSubtaskDates = (form) => {
    const invalid=[...form.querySelectorAll('[data-pm-subtask-row]')].find(row=>{
      const start=row.querySelector('[data-pm-subtask-start]')?.value||'', due=row.querySelector('[data-pm-subtask-due]')?.value||'';
      return validDate(start)&&validDate(due)&&start>due;
    });
    if(!invalid) return true;
    const title=String(invalid.querySelector('[data-pm-subtask-title]')?.value||'未命名子任务').trim()||'未命名子任务';
    notify(`子任务「${title}」的截止日期不能早于开始日期`);
    invalid.querySelector('[data-pm-subtask-due]')?.focus();
    return false;
  };
  const syncSubtaskDateRange = (control) => {
    const row=control?.closest('[data-pm-subtask-row]'), start=row?.querySelector('[data-pm-subtask-start]'), due=row?.querySelector('[data-pm-subtask-due]');
    if(!start || !due) return;
    const startValue=validDate(start.value)?start.value:'';
    if(startValue) due.min=startValue;
    else due.removeAttribute('min');
    if(startValue&&(!validDate(due.value)||due.value<startValue)) due.value=startValue;
  };
  const syncTaskDateRange = (control) => {
    const form=control?.closest('[data-pm-form="task"]'), start=form?.elements.namedItem('start_date'), due=form?.elements.namedItem('due_date');
    if(!start || !due) return;
    const startValue=validDate(start.value)?start.value:'';
    if(startValue) due.min=startValue;
    else due.removeAttribute('min');
    if(startValue && (!validDate(due.value) || due.value<startValue)) due.value=startValue;
  };
  const taskModal = (data, project, task) => {
    const editing=!!task, eventTask=editing&&task.source==='event', event=eventTask?(data?.event_library||[]).find(item=>String(item.id)===String(task.event_id)):null;
    const taskStart=validDate(task?.start_date)?task.start_date:'', taskDue=validDate(task?.due_date)&&(!taskStart||task.due_date>=taskStart)?task.due_date:taskStart;
    const templatePanel=!editing?`<section class="pm-task-template-panel pm-field-wide"><div class="pm-form-section-head"><div><b>${icon('copy')}任务模板</b><small>可快速带入常用任务，也可把本次任务保存进模板库。</small></div></div><label class="pm-field"><span>从模板创建</span><select data-pm-template-select aria-label="选择任务模板">${taskTemplateOptions(data?.task_templates||[])}</select></label><div class="pm-template-save"><label class="pm-check-field"><input type="checkbox" name="save_template" value="1" data-pm-save-template><span>保存后加入任务模板库</span></label><input type="text" name="template_name" data-pm-template-name maxlength="80" placeholder="模板名称" aria-label="任务模板名称" disabled></div></section>`:'';
    const subtaskPanel=`<section class="pm-subtask-panel pm-field-wide"><div class="pm-form-section-head"><div><b>${icon('list-tree')}子任务</b><small>设置每一步的名称、完成状态和排期，保存后可在甘特图展开查看。</small></div><button type="button" class="pm-button" data-pm-add-subtask>${icon('plus')}新增子任务</button></div><div class="pm-subtask-list" data-pm-subtask-list>${renderSubtaskEditor(task?.subtasks,{start_date:taskStart,due_date:taskDue})}</div></section>`;
    return `<div class="pm-modal-backdrop" data-pm-modal-backdrop><div class="pm-modal pm-task-modal" role="dialog" aria-modal="true" aria-labelledby="pm-task-modal-title"><header><div><span class="pm-eyebrow">${eventTask?'活动任务':'项目任务'}</span><h3 id="pm-task-modal-title">${editing?'编辑任务':'新增项目任务'}</h3></div><button type="button" class="pm-icon-button" data-pm-close-modal aria-label="关闭">${icon('x')}</button></header><form data-pm-form="task" data-pm-task-source="${eventTask?'event':'project'}" data-pm-task-id="${escapeHtml(task?.id||'')}" data-pm-event-id="${escapeHtml(task?.event_id||'')}" data-pm-event-task-id="${escapeHtml(task?.event_task_id||'')}"><div class="pm-form-grid">${templatePanel}<label class="pm-field pm-field-wide"><span>任务名称 *</span><input name="title" required maxlength="120" value="${escapeHtml(task?.title||'')}" placeholder="例如：确认展位画面与物料尺寸"></label>${eventTask?`<div class="pm-readonly-note pm-field-wide">${icon('link-2')}此任务来自「${escapeHtml(event?.name||'活动库')}」，保存后会直接回写活动原任务。</div>`:''}<label class="pm-field pm-field-wide"><span>任务类别</span><select name="category">${taskCategoryOptions(task?.category)}</select></label><label class="pm-field"><span>负责人</span><input name="owner" value="${escapeHtml(task?.owner||project?.owner||'')}" placeholder="负责人姓名"></label><label class="pm-field"><span>优先级</span><select name="priority"><option value="high" ${task?.priority==='high'?'selected':''}>高</option><option value="medium" ${!task||task?.priority==='medium'?'selected':''}>中</option><option value="low" ${task?.priority==='low'?'selected':''}>低</option></select></label><label class="pm-field"><span>开始日期</span><input type="date" name="start_date" value="${escapeHtml(taskStart)}"></label><label class="pm-field"><span>截止日期</span><input type="date" name="due_date" min="${escapeHtml(taskStart)}" value="${escapeHtml(taskDue)}"></label><label class="pm-field"><span>状态</span><select name="status"><option value="todo" ${!task||task?.status==='todo'?'selected':''}>待处理</option><option value="doing" ${task?.status==='doing'?'selected':''}>进行中</option><option value="done" ${task?.status==='done'?'selected':''}>已完成</option></select></label><label class="pm-field"><span>进度</span><input type="number" name="progress" min="0" max="100" step="5" value="${escapeHtml(task?.progress ?? (task?.status==='done'?100:task?.status==='doing'?50:0))}"></label>${subtaskPanel}<label class="pm-field pm-field-wide"><span>备注</span><textarea name="note" rows="3" maxlength="1000" placeholder="补充执行说明或阻塞原因">${escapeHtml(task?.note||'')}</textarea></label></div><footer>${editing?`<button type="button" class="pm-button pm-button-danger" data-pm-delete-task="${escapeHtml(task.id)}" data-pm-task-source="${escapeHtml(task.source)}" data-pm-event-id="${escapeHtml(task.event_id||'')}">${icon('trash-2')}删除</button>`:''}<span></span><button type="button" class="pm-button" data-pm-close-modal>取消</button><button type="submit" class="pm-button pm-button-primary">${icon('check')}保存任务</button></footer></form></div></div>`;
  };
  const openModal = (type, id='', source='', eventId='') => {
    const data=ensureData(), project=selectedProject(data), selectedTask=id?findTask(project,data,id,source,eventId):null;
    ui.modal=type; ui.editingId=id || ''; ui.editingSource=source || ''; ui.editingEventId=eventId || '';
    const target=root(); if(!target) return;
    target.insertAdjacentHTML('beforeend', type==='project'?projectModal(data, id?(data.projects||[]).find(item=>String(item.id)===String(id)):null):taskModal(data,project,selectedTask));
    refreshIcons();
    const focus=target.querySelector('[data-pm-modal-backdrop] input[name="title"], [data-pm-modal-backdrop] input[name="name"], [data-pm-modal-backdrop] select'); focus?.focus();
  };
  const openKpiDetail = (type) => {
    if(!['active','tasks','overdue','blocked'].includes(type)) return;
    const data=ensureData(), target=root();
    if(!data || !target) return;
    ui.modal='details'; ui.detailType=type;
    target.insertAdjacentHTML('beforeend',kpiDetailModal(data,type));
    refreshIcons();
    target.querySelector('.pm-detail-item, [data-pm-close-modal]')?.focus();
  };
  const closeModal = () => { root()?.querySelector('[data-pm-modal-backdrop]')?.remove(); ui.modal=null; ui.editingId=''; ui.editingSource=''; ui.editingEventId=''; ui.detailType=''; ui.sourceEventId=''; };
  const filterProjectEvents = (input) => {
    const field=input?.closest('.pm-event-field'), select=field?.querySelector('select[name="event_id"]'), result=field?.querySelector('[data-pm-event-search-result]');
    if(!select) return;
    const query=String(input.value||'').trim().toLowerCase();
    let visible=0;
    [...select.options].forEach(option=>{
      if(!option.value){option.hidden=false;option.disabled=false;return;}
      const match=!query||String(option.dataset.pmEventSearch||option.textContent||'').includes(query);
      option.hidden=!match;option.disabled=!match;if(match)visible++;
    });
    if(result) result.textContent=query?(visible?`找到 ${visible} 个活动`:'没有匹配活动，可直接创建独立项目'):'按日期倒序显示';
  };
  const applyTaskTemplate = (select) => {
    const form=select?.closest('[data-pm-form="task"]'), data=ensureData();
    if(!form || !select.value) return;
    const template=(data?.task_templates||[]).find(item=>String(item.id)===String(select.value));
    if(!template){notify('该任务模板已不存在，请重新选择');select.value='';return;}
    const set=(name,value)=>{const field=form.elements.namedItem(name);if(field)field.value=value||'';};
    set('title',template.title);set('category',normalizeTaskCategory(template.category));set('owner',template.owner);set('priority',template.priority);set('note',template.note);
    const list=form.querySelector('[data-pm-subtask-list]'), startDate=form.elements.namedItem('start_date')?.value||'', dueDate=form.elements.namedItem('due_date')?.value||'';
    const templateSubtasks=normalizeSubtasks(template.subtasks).map(subtask=>({...subtask,id:makeId('SUBTASK'),start_date:'',due_date:''}));
    if(list) list.innerHTML=renderSubtaskEditor(templateSubtasks,{start_date:startDate,due_date:dueDate});
    refreshIcons();
    form.elements.namedItem('title')?.focus();
    notify(`已带入模板「${template.name}」，可继续调整`);
  };
  const toggleTaskTemplateSave = (checkbox) => {
    const form=checkbox?.closest('[data-pm-form="task"]'), name=form?.querySelector('[data-pm-template-name]');
    if(!name) return;
    name.disabled=!checkbox.checked;
    if(checkbox.checked && !String(name.value||'').trim()) name.value=String(form.elements.namedItem('title')?.value||'').trim();
    if(checkbox.checked) name.focus();
  };

  const saveProject = async (form) => {
    if(ui.busy) return;
    const data=ensureData(), values=Object.fromEntries(new FormData(form).entries()), event=(data.event_library||[]).find(item=>String(item.id)===String(values.event_id));
    if(!String(values.name||'').trim()){ notify('项目名称不能为空'); return; }
    if(values.event_id && !event){ notify('关联的市场活动不存在，请重新选择'); return; }
    if(values.start_date && values.end_date && values.start_date>values.end_date){ notify('结束日期不能早于开始日期'); return; }
    const existing=ui.editingId?(data.projects||[]).find(item=>String(item.id)===String(ui.editingId)):null;
    const duplicate=values.event_id?(data.projects||[]).find(item=>item.status!=='archived'&&String(item.id)!==String(existing?.id||'')&&(item.event_ids?.length?item.event_ids:[item.event_id]).filter(Boolean).map(String).includes(String(values.event_id))):null;
    if(values.status!=='archived'&&duplicate){notify(`该活动已纳入项目「${duplicate.name}」，请直接进入原项目管理`);return;}
    const before=cloneValue(data);
    ui.busy=true;
    const ok=await persist(before,existing?'更新项目':'创建项目',current=>{
      const now=new Date().toISOString();
      const record=existing || {id:makeId('PRJ'),type:'market',created_at:now};
      record.name=String(values.name||'').trim(); record.event_id=String(values.event_id||''); record.event_ids=record.event_id?[record.event_id]:[]; record.owner=String(values.owner||'').trim(); record.start_date=String(values.start_date||'').slice(0,10); record.end_date=String(values.end_date||'').slice(0,10); record.status=normalizeProjectStatus(values.status); record.health=['normal','risk','blocked'].includes(values.health)?values.health:'normal'; record.goal=String(values.goal||'').trim(); record.updated_at=now;
      if(!record.start_date && validDate(event?.start_date)) record.start_date=event.start_date;
      if(!record.end_date && validDate(event?.end_date||event?.start_date)) record.end_date=event.end_date||event.start_date;
      const index=current.projects.findIndex(item=>String(item.id)===String(record.id)); if(index>=0)current.projects[index]=record;else current.projects.unshift(record);
      ui.projectId=record.id;
    }, {failurePrefix:'项目保存失败'});
    ui.busy=false;
    if(ok){ closeModal(); render(); notify(existing?'项目已更新':'项目已创建'); }
  };
  const saveTask = async (form) => {
    if(ui.busy) return;
    const data=ensureData(), project=selectedProject(data), values=Object.fromEntries(new FormData(form).entries()), source=form.dataset.pmTaskSource==='event'?'event':'project', taskId=form.dataset.pmTaskId||'';
    if(!project || !String(values.title||'').trim()){ notify('任务名称不能为空'); return; }
    if(values.start_date && values.due_date && values.start_date>values.due_date){ notify('截止日期不能早于开始日期'); return; }
    if(!validateSubtaskDates(form)) return;
    const subtasks=collectSubtasks(form), saveTemplate=values.save_template==='1', templateName=String(values.template_name||'').trim();
    if(saveTemplate&&!templateName){notify('请填写任务模板名称');form.querySelector('[data-pm-template-name]')?.focus();return;}
    const before=cloneValue(data); ui.busy=true;
    const ok=await persist(before,source==='event'?'更新活动任务':taskId?'更新项目任务':'新增项目任务',current=>{
      const now=new Date().toISOString(), status=normalizeTaskStatus(values.status), progress=Math.max(0,Math.min(100,Number(values.progress)||0));
      if(source==='event'){
        const event=(current.event_library||[]).find(item=>String(item.id)===String(form.dataset.pmEventId));
        const task=(event?.tasks||[]).find(item=>String(item.id)===String(form.dataset.pmEventTaskId));
        if(!task) throw new Error('活动任务不存在，可能已被其他成员删除');
        Object.assign(task,{title:String(values.title||'').trim(),category:normalizeTaskCategory(values.category),owner:String(values.owner||'').trim(),priority:values.priority,status,start_date:String(values.start_date||'').slice(0,10),due_date:String(values.due_date||'').slice(0,10),progress,note:String(values.note||'').trim(),subtasks,completed_at:status==='done'?(task.completed_at||now):null,updated_at:now});
      }else{
        const record=taskId?(current.project_tasks||[]).find(item=>String(item.id)===String(taskId)):null;
        if(record) Object.assign(record,{title:String(values.title||'').trim(),category:normalizeTaskCategory(values.category),owner:String(values.owner||'').trim(),priority:values.priority,status,start_date:String(values.start_date||'').slice(0,10),due_date:String(values.due_date||'').slice(0,10),progress,note:String(values.note||'').trim(),subtasks,completed_at:status==='done'?(record.completed_at||now):null,updated_at:now});
        else current.project_tasks.unshift({id:makeId('PRJ-TASK'),project_id:project.id,title:String(values.title||'').trim(),category:normalizeTaskCategory(values.category),owner:String(values.owner||'').trim(),priority:values.priority,status,start_date:String(values.start_date||'').slice(0,10),due_date:String(values.due_date||'').slice(0,10),progress,note:String(values.note||'').trim(),subtasks,created_at:now,updated_at:now});
        if(saveTemplate){
          const existing=(current.task_templates||[]).find(item=>String(item.name||'').trim().toLowerCase()===templateName.toLowerCase());
          const template=existing||{id:makeId('TASK-TPL'),created_at:now};
          const templateSubtasks=subtasks.map(subtask=>({id:makeId('SUBTASK'),title:subtask.title,done:subtask.done,start_date:'',due_date:''}));
          Object.assign(template,{name:templateName,title:String(values.title||'').trim(),category:normalizeTaskCategory(values.category),owner:String(values.owner||'').trim(),priority:values.priority,note:String(values.note||'').trim(),subtasks:templateSubtasks,updated_at:now});
          if(!existing) current.task_templates.unshift(template);
        }
      }
    }, {failurePrefix:source==='event'?'活动任务保存失败':'项目任务保存失败'});
    ui.busy=false;
    if(ok){ closeModal(); render(); notify(source==='event'?'活动任务已同步':'项目任务已保存'); }
  };
  const saveGanttRange = async (interaction, start, end) => {
    if(ui.busy) return false;
    const data=ensureData(), project=selectedProject(data);
    if(!project || !validDate(start) || !validDate(end) || start>end) return false;
    const movingSubtask=!!interaction.subtaskId, movingToAnotherTask=movingSubtask&&!!interaction.dropTarget&&!sameGanttParent(interaction,interaction.dropTarget);
    const before=cloneValue(data);
    ui.busy=true;
    const ok=await persist(before,'调整任务排期',current=>{
      const now=new Date().toISOString();
      const findRecord=(source,eventId,taskId)=>{
        if(source==='event'){
          const event=(current.event_library||[]).find(item=>String(item.id)===String(eventId||''));
          return (event?.tasks||[]).find(item=>String(item.id)===String(taskId||''))||null;
        }
        return (current.project_tasks||[]).find(item=>String(item.id)===String(taskId||'')&&String(item.project_id)===String(project.id))||null;
      };
      const sourceTask=findRecord(interaction.source,interaction.eventId,interaction.taskId);
      if(!sourceTask) throw new Error('任务不存在，可能已被其他成员删除');
      if(movingSubtask){
        if(!Array.isArray(sourceTask.subtasks)) sourceTask.subtasks=[];
        const subtaskIndex=sourceTask.subtasks.findIndex(item=>String(item?.id||'')===String(interaction.subtaskId));
        if(subtaskIndex<0) throw new Error('子任务不存在，可能已被其他成员删除');
        const subtask=sourceTask.subtasks[subtaskIndex];
        let targetTask=sourceTask;
        if(movingToAnotherTask){
          targetTask=findRecord(interaction.dropTarget.source,interaction.dropTarget.eventId,interaction.dropTarget.taskId);
          if(!targetTask) throw new Error('目标任务不存在，可能已被其他成员删除');
          sourceTask.subtasks.splice(subtaskIndex,1);
          if(!Array.isArray(targetTask.subtasks)) targetTask.subtasks=[];
          if(targetTask.subtasks.some(item=>String(item?.id||'')===String(subtask.id||''))) subtask.id=makeId('SUBTASK');
          targetTask.subtasks.push(subtask);
        }
        subtask.start_date=start;
        subtask.due_date=end;
        sourceTask.updated_at=now;
        targetTask.updated_at=now;
      }else{
        sourceTask.start_date=start;
        sourceTask.due_date=end;
        sourceTask.updated_at=now;
      }
      const projectRecord=(current.projects||[]).find(item=>String(item.id)===String(project.id));
      if(projectRecord) projectRecord.updated_at=now;
    }, {failurePrefix:'任务排期保存失败'});
    ui.busy=false;
    if(ok){
      if(movingToAnotherTask){
        const target=interaction.dropTarget;
        ui.expandedSubtaskTasks.add(`${target.source||'project'}:${target.eventId||''}:${target.taskId||''}`);
        // 让重绘前的活动元素携带新父任务标识，视口恢复时可继续聚焦刚移动的子任务。
        if(interaction.bar){
          interaction.bar.dataset.pmGanttTaskId=String(target.taskId||'');
          interaction.bar.dataset.pmGanttSource=String(target.source||'project');
          interaction.bar.dataset.pmGanttEventId=String(target.eventId||'');
        }
      }
      render();
      notify(movingToAnotherTask?'子任务已移动并更新排期':'任务排期已更新');
    }
    return ok;
  };
  const updateGanttBarPreview = (interaction, start, end) => {
    const bar=interaction.bar, geometry=ganttGeometry(interaction.rangeStart,interaction.totalDays,start,end), title=bar.dataset.pmGanttTitle||'任务';
    bar.style.left=`${geometry.left}%`;
    bar.style.width=`${geometry.width}%`;
    bar.dataset.pmGanttStart=start;
    bar.dataset.pmGanttEnd=end;
    bar.title=`${title} · ${start} 至 ${end}`;
    bar.setAttribute('aria-label',`调整排期：${title}，${start} 至 ${end}`);
    interaction.previewStart=start;
    interaction.previewEnd=end;
  };
  const beginGanttInteraction = (event) => {
    const bar=event.target.closest('[data-pm-gantt-bar]');
    if(!bar || ui.busy || ui.ganttInteraction) return;
    const track=bar.closest('.pm-gantt-track'), gantt=bar.closest('.pm-gantt');
    const start=bar.dataset.pmGanttStart, end=bar.dataset.pmGanttEnd;
    if(!track || !gantt || !validDate(start) || !validDate(end)) return;
    const interaction={
      bar,track,pointerId:event.pointerId,mode:event.target.closest('[data-pm-resize]')?.dataset.pmResize==='start'?'resize-start':event.target.closest('[data-pm-resize]')?.dataset.pmResize==='end'?'resize-end':'move',
      originX:event.clientX,originY:event.clientY,originDate:'',moved:false,rangeStart:gantt.dataset.pmGanttRangeStart,rangeEnd:gantt.dataset.pmGanttRangeEnd,
      totalDays:Math.max(1,Number(gantt.dataset.pmGanttTotalDays)||1),initialStart:start,initialEnd:end,previewStart:start,previewEnd:end,
      taskId:bar.dataset.pmGanttTaskId,subtaskId:bar.dataset.pmGanttSubtaskId||'',source:bar.dataset.pmGanttSource||'project',eventId:bar.dataset.pmGanttEventId||''
    };
    interaction.originDate=ganttDateFromPointer(interaction,event);
    ui.ganttInteraction=interaction;
    try{ bar.setPointerCapture(event.pointerId); }catch(_){ }
  };
  const moveGanttInteraction = (event) => {
    const interaction=ui.ganttInteraction;
    if(!interaction || interaction.pointerId!==event.pointerId) return;
    const deltaPx=event.clientX-interaction.originX, deltaPy=event.clientY-interaction.originY, distance=Math.hypot(deltaPx,deltaPy);
    if(!interaction.moved && (interaction.subtaskId?distance:Math.abs(deltaPx))<4) return;
    interaction.moved=true;
    event.preventDefault();
    const trackRect=interaction.track.getBoundingClientRect();
    const pixelsPerDay=trackRect.width/Math.max(1,interaction.totalDays-1);
    const deltaDays=Math.round(deltaPx/Math.max(1,pixelsPerDay));
    let start=interaction.initialStart, end=interaction.initialEnd;
    if(interaction.mode==='resize-start'){
      start=clampDateToRange(addDays(interaction.initialStart,deltaDays),interaction.rangeStart,interaction.initialEnd);
    }else if(interaction.mode==='resize-end'){
      end=clampDateToRange(addDays(interaction.initialEnd,deltaDays),interaction.initialStart,interaction.rangeEnd);
    }else{
      const duration=Math.max(0,diffDays(interaction.initialStart,interaction.initialEnd));
      start=addDays(interaction.initialStart,deltaDays);
      if(start<interaction.rangeStart) start=interaction.rangeStart;
      end=addDays(start,duration);
      if(end>interaction.rangeEnd){ end=interaction.rangeEnd; start=addDays(end,-duration); }
      start=clampDateToRange(start,interaction.rangeStart,interaction.rangeEnd);
      end=clampDateToRange(end,start,interaction.rangeEnd);
    }
    updateGanttBarPreview(interaction,start,end);
    updateGanttDropTarget(interaction,event);
    interaction.bar.classList.add('is-dragging');
    interaction.bar.setAttribute('aria-grabbed','true');
  };
  const endGanttInteraction = (event, cancelled=false) => {
    const interaction=ui.ganttInteraction;
    if(!interaction || interaction.pointerId!==event.pointerId) return;
    try{ if(interaction.bar.hasPointerCapture(event.pointerId)) interaction.bar.releasePointerCapture(event.pointerId); }catch(_){ }
    ui.ganttInteraction=null;
    interaction.bar.classList.remove('is-dragging');
    interaction.bar.setAttribute('aria-grabbed','false');
    if(cancelled){ clearGanttDropTarget(interaction); if(interaction.moved) render(); return; }
    if(!interaction.moved) return;
    ui.suppressGanttClickUntil=Date.now()+350;
    const dropTarget=interaction.dropTarget;
    clearGanttDropTarget(interaction);
    void saveGanttRange({...interaction,dropTarget},interaction.previewStart,interaction.previewEnd);
  };
  const deleteTask = async (id, source='', eventId='') => {
    const data=ensureData(), project=selectedProject(data), task=findTask(project,data,id,source,eventId);
    if(!task) return;
    if(task.source==='event'){ notify('活动原有任务请回到活动库删除，项目页仅支持编辑'); return; }
    if(!window.confirm || window.confirm(`确认删除项目任务「${task.title}」？`)){
      const before=cloneValue(data), ok=await persist(before,'删除项目任务',current=>{current.project_tasks=current.project_tasks.filter(item=>String(item.id)!==String(id));},{failurePrefix:'项目任务删除失败'});
      if(ok){closeModal();render();notify('项目任务已删除');}
    }
  };
  const archiveProject = async (id) => {
    const data=ensureData(), project=(data?.projects||[]).find(item=>String(item.id)===String(id));
    if(!project) return;
    if(window.confirm && !window.confirm(`确认归档项目「${project.name}」？项目任务和活动关联会保留。`)) return;
    const before=cloneValue(data), ok=await persist(before,'归档项目',current=>{
      const row=current.projects.find(item=>String(item.id)===String(id));
      if(row){row.status='archived';row.updated_at=new Date().toISOString();}
    },{failurePrefix:'项目归档失败'});
    if(ok){ui.projectId='';closeModal();render();notify('项目已归档');}
  };

  const syncStatus = () => {
    if(window.DASHBOARD_SNAPSHOT)return ['只读快照','仅供查看'];
    if(!window.DASHBOARD_CLOUD)return ['本地保存','数据保存在当前浏览器'];
    const live=window.__dashboardCloudRealtime||{};
    const labels={online:'云端实时同步',connecting:'正在连接云端',reconnecting:'正在重新连接',offline:'实时连接已断开',error:'实时连接异常',pending:'有待同步更新',conflict:'同步存在冲突',paused:'同步已暂停'};
    return [labels[live.status]||'云端连接待确认',live.detail||'保存结果请查看提示'];
  };
  const updateSyncStatus = () => {
    const node=root()?.querySelector('[data-pm-live-status]');if(!node)return;
    const [label,detail]=syncStatus();node.querySelector('span').textContent=label;node.querySelector('small').textContent=detail;
  };
  window.addEventListener('dashboard:sync-status',updateSyncStatus);

  const render = () => {
    const target=root(), viewport=captureProjectViewport(), data=ensureData();
    ui.viewportRestoreToken+=1;
    if(!target || !data || !target.closest('.view.active')) return;
    const project=selectedProject(data);
    if(!ui.boundRoot) bind();
    target.innerHTML=`<div class="pm-page" data-pm-project-id="${escapeHtml(project?.id||'')}" data-pm-view="${escapeHtml(ui.view)}" data-pm-scale="${escapeHtml(ui.scale)}"><div class="pm-hero"><div><span class="pm-eyebrow">市场执行</span><h1>项目管理</h1></div><div class="pm-hero-actions">${!project?`<button class="pm-button pm-button-primary" type="button" data-pm-new-project>${icon('plus')}新增项目</button>`:''}<div class="pm-live-status" data-pm-live-status role="status">${icon('radio')}<span>${escapeHtml(syncStatus()[0])}</span><small>${escapeHtml(syncStatus()[1])}</small></div></div></div>${renderKpis(data)}${!project?renderEmpty():`${renderToolbar(data,project)}${renderProjectSummary(project,data)}<section class="pm-workspace" aria-live="polite">${ui.view==='gantt'?renderTimeline(project,data):renderTaskList(project,data)}</section><div class="pm-project-footnote">${icon('info')}活动任务直接回写活动库；项目新增任务保存在项目任务中。${project.updated_at?`最近更新 ${escapeHtml(String(project.updated_at).slice(0,16).replace('T',' '))}`:''}</div>`}</div>`;
    if(ui.modal){
      const editingProject=ui.modal==='project' && ui.editingId ? (data.projects||[]).find(item=>String(item.id)===String(ui.editingId)) : null;
      const modalHtml=ui.modal==='project'
        ? projectModal(data,editingProject)
        : ui.modal==='task'
          ? taskModal(data,project,findTask(project,data,ui.editingId,ui.editingSource,ui.editingEventId))
          : kpiDetailModal(data,ui.detailType);
      target.insertAdjacentHTML('beforeend',modalHtml);
    }
    refreshIcons();
    restoreProjectViewport(viewport,project);
  };
  const bind = () => {
    const target=root(); if(!target || target===ui.boundRoot) return;
    ui.boundRoot=target;
    target.addEventListener('click', event => {
      if(event.target.matches('[data-pm-modal-backdrop]')){closeModal();return;}
      if(Date.now()<ui.suppressGanttClickUntil && event.target.closest('[data-pm-gantt-bar]')){
        event.preventDefault();
        event.stopPropagation();
        ui.suppressGanttClickUntil=0;
        return;
      }
      const button=event.target.closest('button'); if(!button || !target.contains(button)) return;
      if(button.matches('[data-pm-kpi-detail]')){openKpiDetail(button.dataset.pmKpiDetail);return;}
      if(button.matches('[data-pm-detail-project]')){
        const projectId=button.dataset.pmDetailProject;
        closeModal();ui.projectId=projectId;render();openModal('project',projectId);return;
      }
      if(button.matches('[data-pm-detail-task]')){
        const projectId=button.dataset.pmDetailProjectId, taskId=button.dataset.pmDetailTask, source=button.dataset.pmTaskSource, eventId=button.dataset.pmEventId;
        closeModal();ui.projectId=projectId;render();openModal('task',taskId,source,eventId);return;
      }
      if(button.matches('[data-pm-new-project]')){openModal('project');return;}
      if(button.matches('[data-pm-add-task]')){openModal('task');return;}
      if(button.matches('[data-pm-toggle-goal]')){const id=String(button.dataset.pmToggleGoal||'');ui.expandedGoalProjectId=ui.expandedGoalProjectId===id?'':id;render();target.querySelector(`[data-pm-toggle-goal="${CSS.escape(id)}"]`)?.focus();return;}
      if(button.matches('[data-pm-toggle-subtasks]')){const key=String(button.dataset.pmToggleSubtasks||'');if(ui.expandedSubtaskTasks.has(key))ui.expandedSubtaskTasks.delete(key);else ui.expandedSubtaskTasks.add(key);render();target.querySelector(`[data-pm-toggle-subtasks="${CSS.escape(key)}"]`)?.focus();return;}
      if(button.matches('[data-pm-expand-all-subtasks]')||button.matches('[data-pm-collapse-all-subtasks]')){
        const data=ensureData(), project=selectedProject(data), expand=button.matches('[data-pm-expand-all-subtasks]'), tasks=taskFiltered(projectTasks(project,data));
        tasks.forEach(task=>{if(!subtaskStats(task).total)return;const key=taskExpansionKey(task);if(expand)ui.expandedSubtaskTasks.add(key);else ui.expandedSubtaskTasks.delete(key);});
        render();
        target.querySelector(expand?'[data-pm-expand-all-subtasks]':'[data-pm-collapse-all-subtasks]')?.focus();
        return;
      }
      if(button.matches('[data-pm-add-subtask]')){const form=button.closest('[data-pm-form="task"]'),list=form?.querySelector('[data-pm-subtask-list]');if(!list)return;const startDate=form.elements.namedItem('start_date')?.value||'',dueDate=form.elements.namedItem('due_date')?.value||'';list.querySelector('[data-pm-subtask-empty]')?.remove();list.insertAdjacentHTML('beforeend',renderSubtaskRow({},{start_date:startDate,due_date:dueDate}));refreshIcons();list.querySelector('[data-pm-subtask-row]:last-child [data-pm-subtask-title]')?.focus();return;}
      if(button.matches('[data-pm-remove-subtask]')){const row=button.closest('[data-pm-subtask-row]'),list=row?.parentElement;row?.remove();if(list&&!list.querySelector('[data-pm-subtask-row]'))list.innerHTML=renderSubtaskEditor([]);return;}
      if(button.matches('[data-pm-edit-project]')){openModal('project',selectedProject(ensureData())?.id||'');return;}
      if(button.matches('[data-pm-export-gantt]')){exportProjectGantt();return;}
      if(button.matches('[data-pm-export-progress]')){exportProjectProgress();return;}
      if(button.matches('[data-pm-edit-task]')){openModal('task',button.dataset.pmEditTask,button.dataset.pmTaskSource,button.dataset.pmEventId);return;}
      if(button.matches('[data-pm-delete-task]')){deleteTask(button.dataset.pmDeleteTask,button.dataset.pmTaskSource,button.dataset.pmEventId);return;}
      if(button.matches('[data-pm-archive-project]')){archiveProject(button.dataset.pmArchiveProject);return;}
      if(button.matches('[data-pm-close-modal]')){closeModal();return;}
      if(button.matches('[data-pm-view]')){ui.view=button.dataset.pmView==='tasks'?'tasks':'gantt';render();return;}
      if(button.matches('[data-pm-scale]')){ui.scale=['day','week','month'].includes(button.dataset.pmScale)?button.dataset.pmScale:'week';render();return;}
    });
    target.addEventListener('pointerdown', beginGanttInteraction);
    target.addEventListener('pointermove', moveGanttInteraction, {passive:false});
    target.addEventListener('pointerup', event=>endGanttInteraction(event,false));
    target.addEventListener('pointercancel', event=>endGanttInteraction(event,true));
    target.addEventListener('change', event => {
      const control=event.target;
      if(control.matches('[data-pm-subtask-start]')){syncSubtaskDateRange(control);return;}
      if(control.matches('[data-pm-form="task"] input[name="start_date"]')){syncTaskDateRange(control);return;}
      if(control.matches('[data-pm-project-select]')){ui.projectId=control.value;ui.query='';ui.status='all';ui.category='all';ui.owner='all';ui.expandedGoalProjectId='';ui.expandedSubtaskTasks.clear();render();return;}
      if(control.matches('[data-pm-status-filter]')){ui.status=control.value;render();return;}
      if(control.matches('[data-pm-category-filter]')){ui.category=normalizeTaskCategory(control.value);render();return;}
      if(control.matches('[data-pm-owner-filter]')){ui.owner=control.value;render();return;}
      if(control.matches('[data-pm-template-select]')){applyTaskTemplate(control);return;}
      if(control.matches('[data-pm-save-template]')){toggleTaskTemplateSave(control);return;}
    });
    target.addEventListener('input', event => {
      if(event.target.matches('[data-pm-subtask-start]')){syncSubtaskDateRange(event.target);return;}
      if(event.target.matches('[data-pm-form="task"] input[name="start_date"]')){syncTaskDateRange(event.target);return;}
      if(event.target.matches('[data-pm-event-query]')){if(!event.isComposing)filterProjectEvents(event.target);return;}
      if(event.target.matches('[data-pm-query]')){if(event.isComposing)return;ui.query=event.target.value;render();const search=target.querySelector('[data-pm-query]');search?.focus();search?.setSelectionRange(ui.query.length,ui.query.length);}
    });
    target.addEventListener('submit', event => { const form=event.target.closest('[data-pm-form]');if(!form)return;event.preventDefault();if(form.dataset.pmForm==='project')saveProject(form);else if(form.dataset.pmForm==='task')saveTask(form); });
    document.addEventListener('keydown', event => {if(event.key==='Escape' && root()?.querySelector('[data-pm-modal-backdrop]'))closeModal();});
  };
  const refresh = (payload) => {
    const current=getState();
    if(payload && current){
      const record=payload.data || payload.record?.data || payload.new?.data || payload.payload?.data;
      if(record && typeof record==='object') current.data=record;
      else if(payload.projects || payload.project_tasks || payload.event_library){ current.data={...current.data,...payload}; }
    }
    ensureData(); render();
  };
  const handleRealtimePatch = (payload) => refresh(payload);
  const open = (projectId, options={}) => {
    if(projectId && typeof projectId==='object'){options=projectId;projectId=options.projectId || options.id || '';}
    if(projectId)ui.projectId=String(projectId);
    ui.sourceEventId=String(options?.eventId || options?.event_id || '');
    try{if(typeof showView==='function')showView('projects');}catch (_){}
    render();
    if(!projectId && ui.sourceEventId) openModal('project');
  };
  const openForEvent = (eventId) => {
    const id=String(eventId||''), data=ensureData(), existing=(data?.projects||[]).find(project=>project.status!=='archived'&&(project.event_ids?.length?project.event_ids:[project.event_id]).map(String).includes(id));
    return existing ? open(existing.id) : open('', {eventId:id});
  };

  window.DashboardProjects={ensureData,render,bind,refresh,open,openForEvent,handleRealtimePatch,projectTasks,ui};
  if(document.readyState!=='loading') bind(); else document.addEventListener('DOMContentLoaded',bind,{once:true});
})();
