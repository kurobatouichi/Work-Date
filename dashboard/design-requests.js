(function(){
  'use strict';

  const STATUS = {
    pending_review:{label:'待审核',tone:'pending'},
    need_more_info:{label:'待补充',tone:'pending'},
    scheduled:{label:'已排期',tone:'scheduled'},
    in_progress:{label:'设计中',tone:'active'},
    waiting_confirm:{label:'待确认',tone:'confirm'},
    revision:{label:'修改中',tone:'revision'},
    completed:{label:'完成交付',tone:'done'},
    paused:{label:'暂停',tone:'muted'},
    cancelled:{label:'取消',tone:'muted'},
    legacy_unrecorded:{label:'历史未补录',tone:'muted'},
    project_contact:{label:'项目对接',tone:'active'},
    analysis:{label:'分析与调研',tone:'active'},
    positioning:{label:'定位与定调',tone:'active'},
    ideation:{label:'创意构思',tone:'active'},
    demo:{label:'设计 DEMO',tone:'active'},
    refinement:{label:'设计收拢',tone:'active'},
    production:{label:'设计落地',tone:'active'}
  };
  const BOARD = [
    {key:'pending',label:'待审核',statuses:['pending_review','need_more_info','legacy_unrecorded']},
    {key:'scheduled',label:'已排期',statuses:['scheduled']},
    {key:'active',label:'设计中',statuses:['in_progress','project_contact','analysis','positioning','ideation','demo','refinement','production']},
    {key:'confirm',label:'待确认',statuses:['waiting_confirm','revision']},
    {key:'done',label:'完成交付',statuses:['completed']}
  ];
  const STATUS_OPTIONS = [
    ['pending_review','待审核'],['need_more_info','待补充'],['scheduled','已排期'],['in_progress','设计中'],
    ['waiting_confirm','待确认'],['revision','修改中'],['completed','完成交付'],['paused','暂停'],['cancelled','取消']
  ];
  const STAGE_OPTIONS = [['待审核','待审核'],['项目对接','项目对接'],['设计分析｜调研','分析与调研'],['设计定位｜定调','定位与定调'],['设计创意构思','创意构思'],['设计DEMO','设计 DEMO'],['设计收拢','设计收拢'],['设计落地','设计落地'],['需求方确认','需求方确认'],['完成交付','完成交付']];
  const PRIORITY_OPTIONS = [['P0','P0 重要且紧急'],['P1','P1 紧急不重要'],['P2','P2 重要不紧急'],['P3','P3 不紧急不重要']];
  const REQUEST_TYPES = ['常规设计','名片设计','业务宣发','内部专项'];
  const VIEW_OPTIONS = [
    {key:'board',label:'需求看板',icon:'kanban'},
    {key:'table',label:'列表明细',icon:'table-2'},
    {key:'list',label:'紧凑列表',icon:'list'},
    {key:'calendar',label:'日历',icon:'calendar-days'},
    {key:'gallery',label:'画廊',icon:'layout-grid'},
    {key:'timeline',label:'时间线',icon:'gantt-chart'}
  ];
  const SORT_OPTIONS = [
    ['due_asc','截止时间 · 由近到远'],['priority_asc','重要程度 · P0 优先'],['updated_desc','最近更新'],
    ['created_desc','最近创建'],['status_asc','项目进度']
  ];
  const PREFERENCE_KEY = 'dashboard-design-request-preferences-v1';
  const CATEGORY_COLORS = ['#2f7de1','#18a6a3','#7a67d8','#e8892f','#d85768','#32936f','#b06acb','#6b7f99','#a57542','#2782a7','#8b6f47','#4f7b5f'];
  const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
  const text = value => value == null ? '' : String(value).trim();
  const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
  const html = value => text(value).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const dateKey = value => text(value).slice(0,10);
  const localDateKey = value => { const d=value instanceof Date?value:new Date(value||Date.now());return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  const today = () => localDateKey(new Date());
  const dateLabel = value => { const raw=dateKey(value); if(!raw)return '未设定'; const m=raw.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m?`${m[2]}月${m[3]}日`:raw; };
  const isUuid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text(value));
  const isClosed = row => ['completed','cancelled','paused'].includes(text(row.status));
  const isOverdue = row => !isClosed(row) && dateKey(row.due_date) && dateKey(row.due_date) < today();
  const pct = value => value == null ? '—' : `${(Number(value)*100).toFixed(1)}%`;
  const safeSeed = () => {
    try {
      const node=document.getElementById('design-request-seed');
      if(node?.textContent) return JSON.parse(node.textContent);
      return Array.isArray(window.DESIGN_REQUEST_SEED)?window.DESIGN_REQUEST_SEED:[];
    } catch(_) { return Array.isArray(window.DESIGN_REQUEST_SEED)?window.DESIGN_REQUEST_SEED:[]; }
  };
  const ensureLocal = () => {
    if(typeof state === 'undefined' || !state?.data) return [];
    if(!Array.isArray(state.data.design_requests)) state.data.design_requests = clone(safeSeed());
    return state.data.design_requests;
  };

  function readPreferences(){try{return JSON.parse(localStorage.getItem(PREFERENCE_KEY)||'{}')||{};}catch(_){return {};}}
  const preferences=readPreferences();
  const currentYear=()=>new Date().getFullYear();
  const ui = {view:VIEW_OPTIONS.some(item=>item.key===preferences.view)?preferences.view:'board',boardBy:preferences.boardBy==='category'?'category':'status',scheduleMode:preferences.scheduleMode==='month'?'month':'week',sort:SORT_OPTIONS.some(item=>item[0]===preferences.sort)?preferences.sort:'due_asc',calendarMonth:today().slice(0,7),time:'year',timeStart:'',timeEnd:'',q:'',status:'all',category:'all',department:'all',priority:'all',selectedId:'',categoryManager:false,categoryDraft:[],importer:null,intake:null,remoteRows:null,remoteLoaded:false,busy:false,initialized:false,modalReturnFocus:null};
  function savePreferences(){try{localStorage.setItem(PREFERENCE_KEY,JSON.stringify({view:ui.view,boardBy:ui.boardBy,scheduleMode:ui.scheduleMode,sort:ui.sort}));}catch(_){}}
  const root = () => document.getElementById('design-requests-root');
  const cloudMode = () => !!window.DASHBOARD_CLOUD && typeof cloudRequest === 'function';
  const accessCan = permission => !cloudMode() || !window.DashboardAccess || window.DashboardAccess.can(permission);
  const seedRows = () => safeSeed();
  const rows = () => cloudMode() && ui.remoteLoaded ? (ui.remoteRows||[]) : ensureLocal();
  function marketProjects(){return (state?.data?.activities||[]).filter(item=>!(typeof isActivityLeaf==='function'&&isActivityLeaf(item))).slice().sort((a,b)=>text(a.name).localeCompare(text(b.name),'zh-CN'));}
  function matchProjectCode(value){const raw=text(value),key=normalizeHeader(raw);if(!raw)return '';return marketProjects().find(item=>text(item.code)===raw||normalizeHeader(item.name)===key)?.code||'';}
  function projectName(code){return marketProjects().find(item=>text(item.code)===text(code))?.name||'';}
  function projectOptions(selected=''){return [['','未关联市场项目'],...marketProjects().map(item=>[item.code,`${item.name||item.code} · ${item.code}`])];}
  function emptyIntakeDraft(){return {title:'',request_type:'常规设计',category:'未分类',department:'',requester_name:'',project:'',project_code:'',priority:'P2',status:'pending_review',stage:'待审核',planned_start:'',due_date:'',designer:'',scene:'',requirement_doc:'',reference_links:'',output_format:'',notes:''};}
  function emptyIntake(){return {mode:'manual',busy:false,draft:emptyIntakeDraft(),sourceText:'',sourceFile:null,sourceLabel:'',sourceImage:'',warnings:[],analyzed:false,error:''};}
  function requestNo(prefix='INTERNAL'){return `DR-${prefix}-${today().replace(/-/g,'')}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2,6).toUpperCase()}`;}

  async function refreshRemote({quiet=false}={}){
    if(!cloudMode()) return rows();
    ui.busy=true;render();
    try{
      const result=await cloudRequest('/rest/v1/design_requests?select=*&order=created_at.desc&limit=1000',{headers:{Accept:'application/json'}});
      ui.remoteRows=Array.isArray(result)?result:[];ui.remoteLoaded=true;
      if(!quiet)window.toast?.('设计需求已从云端刷新');
    }catch(error){ if(!quiet)window.toast?.(`设计需求刷新失败：${error.message||error}`); }
    finally{ui.busy=false;render();window.DashboardActions?.render();}
    return ui.remoteRows||[];
  }

  function emptyImporter(){return {open:true,stage:'empty',busy:false,fileName:'',fileSize:0,sheets:[],selectedSheets:[],rows:[],error:'',commitError:'',progress:null};}
  function normalizeHeader(value){return text(value).replace(/[\s·•\/（）()【】\[\]：:，,。._\-|｜]/g,'').toLowerCase();}
  function importDate(value,defaultYear=2026){
    const raw=text(value);if(!raw)return '';
    if(/^\d+(\.\d+)?$/.test(raw)){const serial=Number(raw);if(serial>20000&&serial<80000)return new Date((serial-25569)*86400000).toISOString().slice(0,10);}
    let match=raw.match(/^(20\d{2})[年\/.\-](\d{1,2})[月\/.\-](\d{1,2})/);if(match)return `${match[1]}-${match[2].padStart(2,'0')}-${match[3].padStart(2,'0')}`;
    match=raw.match(/^(\d{1,2})月(\d{1,2})日/);if(match)return `${defaultYear}-${match[1].padStart(2,'0')}-${match[2].padStart(2,'0')}`;
    return '';
  }
  function importPriority(value){const match=text(value).match(/P[0-3]/i);return match?match[0].toUpperCase():'P2';}
  function importStatus(value){
    const raw=text(value);if(!raw)return 'pending_review';
    if(raw.includes('完成交付'))return 'completed';if(raw.includes('待审核'))return 'pending_review';if(raw.includes('待补充'))return 'need_more_info';if(raw.includes('排期'))return 'scheduled';if(raw.includes('确认'))return 'waiting_confirm';if(raw.includes('修改'))return 'revision';if(raw.includes('暂停'))return 'paused';if(raw.includes('取消'))return 'cancelled';if(raw.includes('项目对接'))return 'project_contact';if(raw.includes('分析')||raw.includes('调研'))return 'analysis';if(raw.includes('定位')||raw.includes('定调'))return 'positioning';if(raw.includes('构思'))return 'ideation';if(raw.includes('DEMO'))return 'demo';if(raw.includes('收拢'))return 'refinement';if(raw.includes('落地'))return 'production';return 'in_progress';
  }
  function importStage(value){const raw=text(value);return raw||'待审核';}
  function importCount(value){const raw=text(value);if(!raw)return null;const parsed=Number(raw.replace(/,/g,''));return Number.isFinite(parsed)?parsed:null;}
  function importHash(parts){let hash=2166136261;for(const char of parts.map(text).join('|')){hash^=char.charCodeAt(0);hash=Math.imul(hash,16777619);}return (hash>>>0).toString(36).toUpperCase();}
  function importId(prefix,parts){return `DR-XLS-${prefix}-${importHash(parts)}`;}
  function xmlWorkbookSheets(entries){
    const workbookXml=entries['xl/workbook.xml'],relsXml=entries['xl/_rels/workbook.xml.rels'];if(!workbookXml)throw new Error('Excel 文件缺少工作簿信息');
    const workbook=new DOMParser().parseFromString(workbookXml,'text/xml'),rels=relsXml?new DOMParser().parseFromString(relsXml,'text/xml'):null,targets={};
    Array.from(rels?.getElementsByTagName('Relationship')||[]).forEach(node=>{targets[node.getAttribute('Id')]=node.getAttribute('Target');});
    return Array.from(workbook.getElementsByTagName('sheet')).map((node,index)=>{let relation=node.getAttribute('r:id');if(!relation)for(const attr of Array.from(node.attributes))if(attr.name.endsWith(':id'))relation=attr.value;let target=targets[relation]||`worksheets/sheet${index+1}.xml`;target=target.replace(/^\//,'').replace(/^xl\//,'').replace(/^\.\//,'');return {name:node.getAttribute('name')||`工作表${index+1}`,path:`xl/${target}`};});
  }
  function xmlSheetRows(entries,path,sharedStrings){
    const source=entries[path];if(!source)return [];
    const xml=new DOMParser().parseFromString(source,'text/xml');
    return Array.from(xml.getElementsByTagName('row')).map(row=>{const values=[];Array.from(row.getElementsByTagName('c')).forEach(cell=>{const type=cell.getAttribute('t'),ref=cell.getAttribute('r'),valueNode=cell.getElementsByTagName('v')[0],inlineNode=cell.getElementsByTagName('is')[0];let value='';if(inlineNode)value=Array.from(inlineNode.getElementsByTagName('t')).map(node=>node.textContent||'').join('');else if(valueNode){const raw=valueNode.textContent||'';value=type==='s'?(sharedStrings[Number(raw)]||''):type==='b'?(raw==='1'?'TRUE':'FALSE'):raw;}const match=text(ref).match(/^([A-Z]+)/);let index=-1;if(match){index=0;for(const char of match[1])index=index*26+char.charCodeAt(0)-64;index--;}if(index>=0){while(values.length<=index)values.push('');values[index]=value;}else values.push(value);});return values;});
  }
  function findHeaderRow(matrix,kind){
    const required=kind==='pool'?['设计需求','设计类目','重要程度','启动周期']:['设计项目','需求部门','创建人','创建时间'];
    for(let index=0;index<Math.min(12,matrix.length);index++){const normalized=matrix[index].map(normalizeHeader);if(required.every(label=>normalized.includes(normalizeHeader(label))))return index;}
    return -1;
  }
  function rowObject(headers,values){const result={};headers.forEach((header,index)=>{const key=text(header);if(key)result[key]=values[index]??'';});return result;}
  function sourceValue(row,aliases){for(const alias of aliases){const exact=Object.keys(row).find(key=>normalizeHeader(key)===normalizeHeader(alias));if(exact&&text(row[exact]))return row[exact];}return '';}
  function compactObject(value){return Object.fromEntries(Object.entries(value).filter(([,item])=>item!==''&&item!=null));}
  function poolImportRow(source,rowNumber,fileName,sheetName){
    const planned=importDate(sourceValue(source,['启动周期'])),due=importDate(sourceValue(source,['执行日期'])),completed=importDate(sourceValue(source,['结束时间'])),stage=sourceValue(source,['项目进度']),title=sourceValue(source,['设计需求']),month=text(sourceValue(source,['月度'])),relation=text(sourceValue(source,['关联']));
    const warnings=[];if(!title)warnings.push('缺少需求名称');if(sourceValue(source,['执行日期'])&&!due)warnings.push('执行日期无法识别');
    const category=text(sourceValue(source,['设计类目']))||'未分类',project=text(sourceValue(source,['设计项目'])),department=text(sourceValue(source,['需求方']))||'未填写';
    return {request_no:importId('POOL',[title,planned,due,category,project,department]),source:'document_import_pool',title:text(title),request_type:'历史需求',category,project,project_code:matchProjectCode(project)||null,priority:importPriority(sourceValue(source,['重要程度'])),department,requester_name:'',requester_email:null,status:importStatus(stage),stage:importStage(stage),planned_start:planned||null,due_date:due||null,requirement_doc:text(sourceValue(source,['需求文档'])),scene:null,reference_links:null,output_format:null,request_details:{import_source:{file:fileName,sheet:sheetName,row:rowNumber+2},source_fields:{month,relation}},notes:text(sourceValue(source,['备注'])),designer:text(sourceValue(source,['设计师'])),month,relation,rework_rounds:0,response_count:importCount(sourceValue(source,['响应'])),output_count:importCount(sourceValue(source,['产出'])),completed_at:completed||null,attachments:[],created_at:planned?`${planned}T09:00:00+08:00`:null,updated_at:completed?`${completed}T18:00:00+08:00`:null,_source_sheet:sheetName,_source_row:rowNumber+2,_warnings:warnings};
  }
  function intakeImportRow(source,rowNumber,fileName,sheetName){
    const requestType=text(sourceValue(source,['设计项目']))||'常规设计',created=importDate(sourceValue(source,['创建时间'])),delivery=importDate(sourceValue(source,['交付时间'])),deadlineRaw=text(sourceValue(source,['时限要求'])),deadline=importDate(deadlineRaw),progress=sourceValue(source,['项目进度']),title=sourceValue(source,['设计需求']);
    const warnings=[];if(!title)warnings.push('缺少设计需求');if(deadlineRaw&&!deadline)warnings.push(`时限“${deadlineRaw.slice(0,18)}”需人工确认`);if(!created)warnings.push('创建时间缺失');
    const relation=text(sourceValue(source,['关联'])),details=compactObject({card_chinese_name:text(sourceValue(source,['中文名'])),card_english_name:text(sourceValue(source,['英文名'])),card_role:text(sourceValue(source,['职能岗位'])),card_phone:text(sourceValue(source,['手机号'])),card_email:text(sourceValue(source,['企业邮箱'])),needs_qr:text(sourceValue(source,['是否需要二维码'])),qr_content:text(sourceValue(source,['企业二维码'])),production_format:text(sourceValue(source,['制作文件'])),campaign_headline:text(sourceValue(source,['主标题（业务名称 8字内）','主标题'])),campaign_subheadline:text(sourceValue(source,['副标题（核心卖点 16字内）','副标题'])),business_highlights:text(sourceValue(source,['业务亮点（以点罗列 区分主次 3点内）','业务亮点'])),source_creator:text(sourceValue(source,['创建人'])),source_deadline:deadlineRaw,source_files:text(sourceValue(source,['相关文件'])),source_fields:{relation},import_source:{file:fileName,sheet:sheetName,row:rowNumber+2}});
    const department=text(sourceValue(source,['需求部门']))||'未填写',requester=text(sourceValue(source,['需求方']))||text(sourceValue(source,['创建人']))||'未填写';
    return {request_no:importId('INTAKE',[title,created,requestType,department,requester,details.card_chinese_name]),source:'document_import_intake',title:text(title),request_type:requestType,category:'未分类',project:'',priority:'P2',department,requester_name:requester,requester_email:null,status:importStatus(progress),stage:importStage(progress),planned_start:created||null,due_date:deadline||delivery||null,requirement_doc:text(sourceValue(source,['设计要求（请提供相关设计信息、文案）','设计要求'])),scene:text(sourceValue(source,['详细说明（请描述使用场景）','宣发场景','详细说明'])),reference_links:text(sourceValue(source,['意向参考链接'])),output_format:text(sourceValue(source,['制作文件'])),request_details:details,notes:text(sourceValue(source,['意向参考图'])),designer:text(sourceValue(source,['设计师'])),relation,rework_rounds:0,response_count:null,output_count:null,completed_at:delivery||null,attachments:[],created_at:created?`${created}T09:00:00+08:00`:null,updated_at:delivery?`${delivery}T18:00:00+08:00`:null,_source_sheet:sheetName,_source_row:rowNumber+2,_warnings:warnings};
  }
  async function parseDesignWorkbook(file){
    if(!/\.xlsx$/i.test(file.name))throw new Error('请上传 .xlsx 格式的设计需求源文档');
    if(file.size>20*1024*1024)throw new Error('Excel 文件不能超过 20MB');
    if(typeof readZipFromBuffer!=='function')throw new Error('当前页面未加载 Excel 解析能力');
    const entries=await readZipFromBuffer(await file.arrayBuffer(),new TextDecoder('utf-8')),sharedXml=entries['xl/sharedStrings.xml'],sharedStrings=sharedXml?Array.from(new DOMParser().parseFromString(sharedXml,'text/xml').getElementsByTagName('si')).map(node=>Array.from(node.getElementsByTagName('t')).map(item=>item.textContent||'').join('')):[];
    const parsedSheets=[];for(const sheet of xmlWorkbookSheets(entries)){const matrix=xmlSheetRows(entries,sheet.path,sharedStrings),poolHeader=findHeaderRow(matrix,'pool'),intakeHeader=findHeaderRow(matrix,'intake'),kind=poolHeader>=0?'pool':intakeHeader>=0?'intake':'';if(!kind){parsedSheets.push({name:sheet.name,kind:'unsupported',count:0,sourceCount:0,skipped:0,headers:[],mappings:[],rows:[]});continue;}const headerIndex=kind==='pool'?poolHeader:intakeHeader,headers=matrix[headerIndex].map(text),sourceRows=matrix.slice(headerIndex+1).filter(values=>values.some(value=>text(value))),records=sourceRows.map((values,index)=>{const source=rowObject(headers,values),sourceRow=headerIndex+index+1;return kind==='pool'?poolImportRow(source,sourceRow,file.name,sheet.name):intakeImportRow(source,sourceRow,file.name,sheet.name);}).filter(row=>row.title);const occurrences=new Map();records.forEach(row=>{const count=(occurrences.get(row.request_no)||0)+1;occurrences.set(row.request_no,count);if(count>1)row.request_no=`${row.request_no}-${importHash([row._source_sheet,row._source_row])}`;});const targetMap=kind==='pool'?['设计需求→需求标题','设计类目→运营类目','设计项目→所属项目','重要程度→优先级','需求方→需求部门','项目进度→状态/阶段','启动周期→计划开始','执行日期→截止日期','需求文档→需求说明','响应→响应数','产出→产出数','结束时间→完成时间','备注→内部备注','设计师→设计师','月度→来源月份','关联→关联信息']:['设计项目→需求类型','需求部门→需求部门','创建人→创建人','需求方→需求方','创建时间→提交时间','设计需求→需求标题','设计要求→需求说明','详细说明→使用场景','意向参考图→参考资料','意向参考链接→参考链接','名片字段→项目详情','制作文件→交付形式','时限要求→期望时限','项目进度→状态/阶段','交付时间→完成时间','设计师→设计师','宣发字段→项目详情','关联→关联信息'];parsedSheets.push({name:sheet.name,kind,count:records.length,sourceCount:sourceRows.length,skipped:sourceRows.length-records.length,headers:headers.filter(Boolean),mappings:targetMap,rows:records});}
    const supported=parsedSheets.filter(sheet=>sheet.kind!=='unsupported');if(!supported.length)throw new Error('没有识别到“设计需求池”或“设计需求对接表”的表头');return parsedSheets;
  }
  function importSelectedRows(){const importer=ui.importer;if(!importer)return [];return importer.sheets.filter(sheet=>importer.selectedSheets.includes(sheet.name)).flatMap(sheet=>sheet.rows).map(row=>{const existing=rows().find(item=>text(item.request_no)===text(row.request_no));return {...row,_operation:existing?'update':'create'};});}
  function cleanImportRow(row){
    const allowed=['request_no','source','title','request_type','category','project','project_code','priority','department','requester_name','requester_email','status','stage','planned_start','due_date','requirement_doc','scene','reference_links','output_format','request_details','notes','designer','rework_rounds','response_count','output_count','completed_at','attachments','created_at'];
    return Object.fromEntries(allowed.filter(key=>key!=='created_at'||row.created_at).map(key=>[key,row[key]??null]));
  }
  function exportSafeRow(row){
    const allowed=['request_no','source','title','request_type','category','project','project_code','priority','department','requester_name','requester_email','status','stage','planned_start','due_date','requirement_doc','scene','reference_links','output_format','request_details','notes','designer','rework_rounds','response_count','output_count','completed_at','attachments','created_at','updated_at'];
    const result=Object.fromEntries(allowed.map(key=>[key,clone(row?.[key]??null)]));
    result.attachments=Array.isArray(result.attachments)?result.attachments.map(file=>({name:text(file?.name)||'附件',path:text(file?.path),size:number(file?.size)||null,type:text(file?.type)||null,uploaded_at:text(file?.uploaded_at)||null})):[];
    return result;
  }
  async function exportRows({refresh=true}={}){
    if(cloudMode()&&refresh)await refreshRemote({quiet:true});
    return rows().map(exportSafeRow);
  }
  async function importRows(sourceRows,{persistLocal=false}={}){
    if(!accessCan('create_design'))throw new Error('当前账号没有导入设计需求的权限');
    const source=Array.isArray(sourceRows)?sourceRows:[],prepared=source.filter(row=>text(row?.title)).map(row=>({...row,request_no:text(row.request_no)||requestNo('IMPORT'),source:text(row.source)||'json_import',attachments:Array.isArray(row.attachments)?row.attachments:[]}));
    if(!prepared.length)return {total:0,added:0,updated:0,cloud:cloudMode(),stateChanged:false};
    if(cloudMode()){
      if(!ui.remoteLoaded)await refreshRemote({quiet:true});
      const existing=new Set(rows().map(row=>text(row.request_no)).filter(Boolean)),payload=prepared.map(cleanImportRow);
      for(let index=0;index<payload.length;index+=150){
        await cloudRequest('/rest/v1/design_requests?on_conflict=request_no',{method:'POST',headers:{'Content-Type':'application/json','Prefer':'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(payload.slice(index,index+150))});
      }
      await refreshRemote({quiet:true});
      const updated=prepared.filter(row=>existing.has(text(row.request_no))).length;
      return {total:prepared.length,added:prepared.length-updated,updated,cloud:true,stateChanged:false};
    }
    const target=ensureLocal(),previousData=persistLocal?clone(state.data):null,byNo=new Map(target.map((row,index)=>[text(row.request_no),index])),before=target.length;
    prepared.forEach(row=>{const key=text(row.request_no),payload=cleanImportRow(row),index=byNo.get(key);if(index==null){target.push({...payload,id:key});byNo.set(key,target.length-1);}else target[index]={...target[index],...payload};});
    if(persistLocal&&typeof persist==='function'){
      try{await Promise.resolve(persist('导入设计需求数据'));}
      catch(error){state.data=previousData;if(typeof normalizeData==='function')normalizeData();render();throw error;}
    }
    return {total:prepared.length,added:target.length-before,updated:prepared.length-(target.length-before),cloud:false,stateChanged:true};
  }
  function importErrorMessage(error){
    const raw=text(error?.message||error)||'未知错误';
    if(/request_details|request_type|schema cache|column .* does not exist|could not find .* column/i.test(raw))return `云端设计需求表结构未升级。请在 Supabase 重新执行最新版 supabase-schema.sql 后刷新重试。原始错误：${raw}`;
    if(/row-level security|permission denied|42501/i.test(raw))return `当前账号没有写入设计需求的权限，请检查 design_requests 的 RLS 策略。原始错误：${raw}`;
    if(/登录已过期|尚未登录|401/.test(raw))return '登录状态已失效，请重新登录后再导入。';
    return raw;
  }
  function rememberModalTrigger(){if(document.activeElement instanceof HTMLElement)ui.modalReturnFocus=document.activeElement;}
  function takeModalTrigger(){const trigger=ui.modalReturnFocus;ui.modalReturnFocus=null;return trigger;}
  function restoreModalTrigger(trigger=takeModalTrigger()){requestAnimationFrame(()=>{const live=trigger?.id?document.getElementById(trigger.id):trigger;if(live instanceof HTMLElement&&!live.inert)live.focus({preventScroll:true});});}
  function setDesignModalAccessibility(overlay,{initialFocus}={}){if(!overlay)return;const alreadyActive=window.DashboardModalAccessibility?.active?.()===overlay;window.DashboardModalAccessibility?.activate?.(overlay);if(alreadyActive)return;const focus=()=>{const target=typeof initialFocus==='function'?initialFocus():overlay.querySelector('[data-modal-initial-focus],button:not([disabled]),input:not([type="hidden"]):not([disabled]),select:not([disabled]),textarea:not([disabled])');if(target instanceof HTMLElement)target.focus({preventScroll:true});};focus();requestAnimationFrame(focus);setTimeout(focus,0);}
  function clearDesignModalAccessibility(overlay){if(overlay)overlay.style.display='none';if(overlay)window.DashboardModalAccessibility?.deactivate?.(overlay);}
  function disposeDesignModal(overlay){if(!overlay)return;overlay.style.display='none';window.DashboardModalAccessibility?.deactivate?.(overlay);overlay.remove();}
  function openSourceImport(){if(!accessCan('create_design'))return window.toast?.('当前账号没有导入设计需求的权限');rememberModalTrigger();ui.importer=emptyImporter();render();}
  function closeSourceImport(){if(ui.importer?.busy)return;const overlay=document.querySelector('[data-dr-import-backdrop]'),trigger=takeModalTrigger();ui.importer=null;clearDesignModalAccessibility(overlay);render();restoreModalTrigger(trigger);}
  async function readSourceFile(file){
    if(!file)return;ui.importer=ui.importer||emptyImporter();Object.assign(ui.importer,{busy:true,stage:'reading',fileName:file.name,fileSize:file.size,error:'',commitError:'',progress:null});render();
    try{const sheets=await parseDesignWorkbook(file),selected=sheets.filter(sheet=>sheet.kind!=='unsupported').map(sheet=>sheet.name);Object.assign(ui.importer,{busy:false,stage:'preview',sheets,selectedSheets:selected,rows:sheets.flatMap(sheet=>sheet.rows)});}
    catch(error){Object.assign(ui.importer,{busy:false,stage:'error',error:error.message||String(error),sheets:[],selectedSheets:[],rows:[]});}
    render();
  }
  async function commitSourceImport(){
    if(!accessCan('create_design'))return window.toast?.('当前账号没有导入设计需求的权限');
    if(ui.importer?.busy)return;
    const selected=importSelectedRows().filter(row=>row.title);if(!cloudMode()){window.toast?.('源文档导入仅在云端版本开放');return;}if(!selected.length){window.toast?.('没有可导入的需求');return;}
    const total=selected.length,batches=Math.ceil(total/150);Object.assign(ui.importer,{busy:true,commitError:'',progress:{done:0,total,batch:0,batches}});render();
    try{
      const payload=selected.map(cleanImportRow);
      for(let index=0,batch=1;index<payload.length;index+=150,batch++){
        await cloudRequest('/rest/v1/design_requests?on_conflict=request_no',{method:'POST',headers:{'Content-Type':'application/json','Prefer':'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(payload.slice(index,index+150))});
        if(ui.importer){ui.importer.progress={done:Math.min(index+150,total),total,batch,batches};render();}
      }
      await refreshRemote({quiet:true});const fileName=ui.importer?.fileName||'源文档',overlay=document.querySelector('[data-dr-import-backdrop]'),trigger=takeModalTrigger();ui.importer=null;clearDesignModalAccessibility(overlay);render();restoreModalTrigger(trigger);window.toast?.(`源文档导入完成：${fileName}，共 ${total} 条`);
    }catch(error){if(ui.importer)Object.assign(ui.importer,{busy:false,commitError:importErrorMessage(error),progress:null});render();window.toast?.(`源文档导入失败：${importErrorMessage(error)}`);}
  }

  function categoryId(name,index=0){let hash=0;for(const char of text(name))hash=(hash*31+char.charCodeAt(0))>>>0;return `DRCAT-${hash.toString(36)}-${index}`;}
  function categoryDefinitions(list=rows()){
    const saved=Array.isArray(state?.data?.meta?.design_request_categories)?state.data.meta.design_request_categories:[];
    const result=saved.map((item,index)=>({id:text(item.id)||categoryId(item.name,index),name:text(item.name),color:/^#[0-9a-f]{6}$/i.test(text(item.color))?text(item.color):CATEGORY_COLORS[index%CATEGORY_COLORS.length]})).filter(item=>item.name);
    const known=new Set(result.map(item=>item.name));
    optionsFor('category',list).forEach(name=>{if(!known.has(name)){result.push({id:categoryId(name,result.length),name,color:CATEGORY_COLORS[result.length%CATEGORY_COLORS.length]});known.add(name);}});
    return result;
  }
  function categoryDefinition(name,list=rows()){return categoryDefinitions(list).find(item=>item.name===text(name))||{name:text(name)||'未分类',color:'#6b7f99'};}
  function categoryBadge(row){const item=categoryDefinition(row.category);return `<span class="dr-category-badge" style="--dr-category-color:${item.color}">${html(item.name)}</span>`;}
  function timeMatch(row){
    const key=dateKey(row.due_date);if(!key)return false;
    const year=currentYear(),start=ui.time==='previous_year'?`${year-1}-01-01`:ui.time==='custom'?(ui.timeStart?`${ui.timeStart}-01`:''):`${year}-01-01`,end=ui.time==='previous_year'?`${year-1}-12-31`:ui.time==='custom'?(ui.timeEnd?`${ui.timeEnd}-31`:''):`${year}-12-31`;
    return (!start||key>=start)&&(!end||key<=end);
  }

  function sortRows(list){
    const priorityRank={P0:0,P1:1,P2:2,P3:3},statusRank=Object.keys(STATUS).reduce((map,key,index)=>(map[key]=index,map),{});
    const compareText=(a,b)=>text(a).localeCompare(text(b),'zh-CN',{numeric:true});
    const compareMissingLast=(a,b)=>{const left=text(a),right=text(b);if(!left&&!right)return 0;if(!left)return 1;if(!right)return -1;return compareText(left,right);};
    const compareNewestFirst=(a,b)=>{const left=text(a),right=text(b);if(!left&&!right)return 0;if(!left)return 1;if(!right)return -1;return compareText(right,left);};
    return list.slice().sort((a,b)=>{
      let result=0;
      if(ui.sort==='priority_asc')result=(priorityRank[text(a.priority)]??9)-(priorityRank[text(b.priority)]??9)||compareMissingLast(a.due_date,b.due_date);
      else if(ui.sort==='updated_desc')result=compareNewestFirst(a.updated_at||a.created_at,b.updated_at||b.created_at);
      else if(ui.sort==='created_desc')result=compareNewestFirst(a.created_at,b.created_at);
      else if(ui.sort==='status_asc')result=(statusRank[text(a.status)]??99)-(statusRank[text(b.status)]??99)||compareMissingLast(a.due_date,b.due_date);
      else result=compareMissingLast(a.due_date,b.due_date);
      return result||compareText(a.title||a.request_no,b.title||b.request_no);
    });
  }

  function filtered(){
    const query=ui.q.toLowerCase();
    return sortRows(rows().filter(row=>{
      const hay=[row.request_no,row.title,row.project,row.department,row.requester_name,row.designer,row.category].map(text).join(' ').toLowerCase();
      return (!query||hay.includes(query)) && (ui.status==='all'||text(row.status)===ui.status) && (ui.category==='all'||text(row.category)===ui.category) && (ui.department==='all'||text(row.department)===ui.department) && (ui.priority==='all'||text(row.priority)===ui.priority) && timeMatch(row);
    }));
  }
  function optionsFor(field,list=rows()){
    return [...new Set(list.map(row=>text(row[field])).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
  }
  function metrics(list){
    const open=list.filter(row=>!isClosed(row));
    const base={all:list.length,open:open.length,pending:list.filter(row=>['pending_review','need_more_info','legacy_unrecorded'].includes(text(row.status))).length,active:list.filter(row=>['in_progress','project_contact','analysis','positioning','ideation','demo','refinement','production','scheduled'].includes(text(row.status))).length,due:list.filter(row=>{const d=dateKey(row.due_date),t=new Date();if(!d||isClosed(row))return false;const end=new Date(t);end.setDate(end.getDate()+3);return d>=today()&&d<=localDateKey(end);}).length,overdue:list.filter(isOverdue).length,completed:list.filter(row=>text(row.status)==='completed').length,rework:list.filter(row=>number(row.rework_rounds)>0).length};
    const wipLimit=Math.max(1,Math.min(999,Math.round(number(state?.data?.meta?.design_wip_limit)||12)));
    const delivery=window.DashboardMetrics?.designDelivery?.(list,{asOf:today(),wipLimit})||{};
    return {...base,delivery};
  }
  function statusBadge(row){const info=STATUS[text(row.status)]||STATUS.in_progress;return `<span class="dr-status ${info.tone}">${html(info.label)}</span>`;}
  function priorityBadge(row){const key=['P0','P1','P2','P3'].includes(text(row.priority))?text(row.priority):'P2';return `<span class="dr-priority ${key.toLowerCase()}">${key}</span>`;}
  function card(row){
    const overdue=isOverdue(row);
    return `<button type="button" class="dr-request-card ${overdue?'overdue':''}" data-dr-open="${html(row.id)}"><div class="dr-card-title"><b>${html(row.title||'未命名需求')}</b>${priorityBadge(row)}</div><div class="dr-card-tags">${categoryBadge(row)}${statusBadge(row)}</div><div class="dr-card-meta"><span>${html(row.department||'未填写')} · ${html(row.requester_name||'需求方未填')}</span></div><div class="dr-card-foot"><span>${row.due_date?`截止 ${html(dateLabel(row.due_date))}`:'未设截止'}</span><span>${html(row.designer||'待分配')}</span></div>${overdue?'<div class="dr-overdue"><i data-lucide="triangle-alert"></i>已超期</div>':''}</button>`;
  }
  function selectOptions(current,values,emptyLabel){return `<option value="all">${html(emptyLabel)}</option>${values.map(v=>`<option value="${html(v)}"${v===current?' selected':''}>${html(v)}</option>`).join('')}`;}
  function filters(list){
    const statusSelect=`<option value="all">全部状态</option>${STATUS_OPTIONS.map(([value,label])=>`<option value="${value}"${value===ui.status?' selected':''}>${label}</option>`).join('')}`;
    const year=currentYear(),timeSelect=`<option value="year"${ui.time==='year'?' selected':''}>${year}年全年</option><option value="previous_year"${ui.time==='previous_year'?' selected':''}>${year-1}年全年</option><option value="custom"${ui.time==='custom'?' selected':''}>自定义</option>`;
    const disabled=ui.time==='custom'?'':' disabled';
    return `<div class="dr-filter-row"><label class="dr-search"><i data-lucide="search"></i><input id="dr-q" aria-label="搜索设计需求" value="${html(ui.q)}" placeholder="搜索需求标题、编号、部门或需求方"></label><select id="dr-status" aria-label="状态筛选">${statusSelect}</select><select id="dr-time" aria-label="交付时间筛选">${timeSelect}</select><label class="dr-time-month"><span>开始</span><input type="month" id="dr-time-start" aria-label="自定义开始月份" value="${html(ui.timeStart)}"${disabled}></label><label class="dr-time-month"><span>结束</span><input type="month" id="dr-time-end" aria-label="自定义结束月份" value="${html(ui.timeEnd)}"${disabled}></label><select id="dr-category" aria-label="类目筛选">${selectOptions(ui.category,categoryDefinitions(list).map(item=>item.name),'全部类目')}</select>${accessCan('edit_dashboard')?'<button class="dr-category-manage-trigger" type="button" id="dr-category-manage" aria-label="管理设计需求类目"><i data-lucide="settings-2"></i></button>':'<span></span>'}<select id="dr-department" aria-label="部门筛选">${selectOptions(ui.department,optionsFor('department',list),'全部部门')}</select><select id="dr-priority" aria-label="优先级筛选">${selectOptions(ui.priority,['P0','P1','P2','P3'],'全部优先级')}</select><button class="toolbtn small" type="button" id="dr-clear"><i data-lucide="x"></i>清除</button></div>`;
  }
  function workspaceTools(visible,total){
    const sortOptions=SORT_OPTIONS.map(([value,label])=>`<option value="${value}"${ui.sort===value?' selected':''}>${label}</option>`).join('');
    return `<div class="dr-workspace-actions"><span class="dr-result-count" aria-live="polite">显示 ${visible} / ${total} 条</span><label class="dr-sort-control"><span>排序</span><select id="dr-sort" aria-label="设计需求排序">${sortOptions}</select></label><button class="toolbtn dr-export-current" type="button" id="dr-export" ${visible?'':'disabled'}><i data-lucide="download"></i>导出当前结果</button></div>`;
  }
  function kpis(stats){
    const d=stats.delivery||{},cycle=d.median_cycle_days==null?'—':`${d.median_cycle_days}天`,backlog=d.median_backlog_age_days==null?'—':`${d.median_backlog_age_days}天`;
    const onTimeHint=d.completed?`日期覆盖 ${pct(d.on_time_coverage)}`:'当前筛选暂无交付',cycleHint=d.completed?`周期覆盖 ${pct(d.cycle_coverage)}`:'当前筛选暂无交付',backlogHint=d.active?`${d.backlog_over_30_days||0} 项积压超过30天`:'当前筛选暂无待办';
    return `<div class="dr-kpis"><div class="dr-kpi"><span>待审核</span><b>${stats.pending}</b><small>含待补充与历史未补录</small></div><div class="dr-kpi dr-kpi-wip ${d.wip_over_limit?'danger':''}"><span>在制负荷</span><b>${d.wip??0}<em>/ ${d.wip_limit??12}</em></b><div class="dr-kpi-footer"><small>${d.wip_over_limit?`超上限 ${d.wip_over_limit} 项`:`使用率 ${pct(d.wip_utilization)}`}</small><label class="dr-wip-limit"><span>上限</span><input id="dr-wip-limit" type="number" min="1" max="999" step="1" value="${d.wip_limit??12}" aria-label="设计在制上限" ${accessCan('edit_dashboard')?'':'disabled'}></label></div></div><div class="dr-kpi success"><span>准时交付率</span><b>${pct(d.on_time_rate)}</b><small>${onTimeHint}</small></div><div class="dr-kpi"><span>中位交付周期</span><b>${cycle}</b><small>${cycleHint}</small></div><div class="dr-kpi ${d.rework_rate>.2?'warning':''}"><span>返工率</span><b>${pct(d.rework_rate)}</b><small>${d.rework_rate==null?`修改轮次覆盖 ${pct(d.rework_coverage)}`:`${d.reworked||0} 项返工 · 覆盖 ${pct(d.rework_coverage)}`}</small></div><div class="dr-kpi ${d.backlog_over_30_days?'warning':''}"><span>积压中位时长</span><b>${backlog}</b><small>${backlogHint}</small></div><div class="dr-kpi warning"><span>3天内到期</span><b>${stats.due}</b><small>需要优先排期</small></div><div class="dr-kpi danger"><span>已超期</span><b>${stats.overdue}</b><small>${d.active?`占未关闭需求 ${pct(d.overdue_rate)}`:'当前筛选暂无待办'}</small></div></div>`;
  }
  function statusBoard(list){
    return `<div class="dr-board">${BOARD.map(column=>{const items=list.filter(row=>column.statuses.includes(text(row.status)));return `<section class="dr-board-column" data-dr-column="${column.key}"><header><span><i class="dr-column-dot ${column.key}"></i>${column.label}</span><b>${items.length}</b></header><div class="dr-board-list">${items.slice(0,30).map(card).join('')||'<div class="dr-empty-mini">暂无需求</div>'}</div>${items.length>30?`<footer>还有 ${items.length-30} 条，请用筛选查看</footer>`:''}</section>`;}).join('')}</div>`;
  }
  function categoryBoard(list){
    const categories=categoryDefinitions(rows());
    return `<div class="dr-board dr-category-board" style="--dr-board-columns:${Math.max(1,categories.length)}">${categories.map(item=>{const items=list.filter(row=>text(row.category)===item.name);return `<section class="dr-board-column" data-dr-category-column="${html(item.id)}"><header style="--dr-category-color:${item.color}"><span><i class="dr-column-dot category"></i>${html(item.name)}</span><b>${items.length}</b></header><div class="dr-board-list">${items.slice(0,30).map(card).join('')||'<div class="dr-empty-mini">暂无需求</div>'}</div>${items.length>30?`<footer>还有 ${items.length-30} 条，请用筛选查看</footer>`:''}</section>`;}).join('')}</div>`;
  }
  function board(list){return ui.boardBy==='category'?categoryBoard(list):statusBoard(list);}
  function boardToolbar(){return `<div class="dr-subview-toolbar board"><div><span class="section-kicker">看板分组</span><b>${ui.boardBy==='category'?'按类目查看需求分布':'按状态查看推进阶段'}</b></div><div class="dr-subview-switch" role="tablist" aria-label="需求看板分组方式"><button type="button" data-dr-board-by="status" class="${ui.boardBy==='status'?'active':''}">按状态</button><button type="button" data-dr-board-by="category" class="${ui.boardBy==='category'?'active':''}">按类目</button></div></div>`;}
  function detailSourceField(row,key){const details=row?.request_details&&typeof row.request_details==='object'?row.request_details:{};return text(details?.source_fields?.[key]);}
  function tableMonth(row){const explicit=text(row.month)||detailSourceField(row,'month');if(explicit)return explicit;const date=dateKey(row.planned_start||row.created_at||row.due_date);return date?`${Number(date.slice(5,7))}月`:'—';}
  function tableCount(value){return value==null||value===''?'—':html(value);}
  function tableText(value,{className='',fallback='—'}={}){const content=text(value);return `<span class="dr-table-text ${className}"${content?` title="${html(content)}"`:''}>${html(content||fallback)}</span>`;}
  function listView(list){
    const headers=['设计需求','设计类目','设计项目','重要程度','需求方','项目进度','启动周期','执行日期','需求文档','响应','产出','结束时间','备注','设计师','月度','关联'];
    return `<div class="dr-table-wrap" aria-label="设计需求列表明细"><table class="dr-table dr-detail-table"><colgroup><col class="demand"><col class="category"><col class="project"><col class="priority"><col class="requester"><col class="progress"><col class="date"><col class="date"><col class="document"><col class="count"><col class="count"><col class="date"><col class="notes"><col class="designer"><col class="month"><col class="relation"></colgroup><thead><tr>${headers.map(label=>`<th data-dr-field="${html(label)}">${html(label)}</th>`).join('')}</tr></thead><tbody>${list.slice(0,200).map(row=>{const relation=text(row.relation)||detailSourceField(row,'relation');return `<tr class="${isOverdue(row)?'is-overdue':''}" data-dr-row="${html(row.id)}"><td><button class="dr-link" data-dr-open="${html(row.id)}"><b title="${html(row.title||'未命名需求')}">${html(row.title||'未命名需求')}</b><small>${html(row.request_no||row.id||'')}</small></button></td><td>${categoryBadge(row)}</td><td>${tableText(row.project)}</td><td>${priorityBadge(row)}</td><td>${tableText(row.department||row.requester_name||'未填写')}${row.requester_name&&row.requester_name!==row.department?`<small>${html(row.requester_name)}</small>`:''}</td><td>${tableText(row.stage||STATUS[text(row.status)]?.label)}</td><td>${row.planned_start?html(dateLabel(row.planned_start)):'—'}</td><td>${row.due_date?html(dateLabel(row.due_date)):'—'}${isOverdue(row)?'<small class="dr-overdue-text">已超期</small>':''}</td><td>${tableText(row.requirement_doc,{className:'long'})}</td><td class="dr-table-number">${tableCount(row.response_count)}</td><td class="dr-table-number">${tableCount(row.output_count)}</td><td>${row.completed_at?html(dateLabel(row.completed_at)):'—'}</td><td>${tableText(row.notes,{className:'long'})}</td><td>${tableText(row.designer,{fallback:'待分配'})}</td><td>${html(tableMonth(row))}</td><td>${tableText(relation,{className:'relation'})}</td></tr>`;}).join('')||`<tr><td colspan="${headers.length}"><div class="dr-empty">没有符合条件的需求</div></td></tr>`}</tbody></table></div>`;
  }
  function csvCell(value){
    const raw=text(value),safe=/^[=+\-@]/.test(raw)?`'${raw}`:raw;
    return `"${safe.replace(/"/g,'""')}"`;
  }
  function exportCurrentRows(){
    const list=filtered();if(!list.length){window.toast?.('当前筛选没有可导出的设计需求');return;}
    const headers=['设计需求','设计类目','设计项目','重要程度','需求方','项目进度','启动周期','执行日期','需求文档','响应','产出','结束时间','备注','设计师','月度','关联'];
    const data=list.map(row=>[row.title,row.category,row.project,row.priority,row.department||row.requester_name,row.stage||STATUS[text(row.status)]?.label,row.planned_start,row.due_date,row.requirement_doc,row.response_count,row.output_count,row.completed_at,row.notes,row.designer,tableMonth(row),row.relation||detailSourceField(row,'relation')]);
    const csv='\uFEFF'+[headers,...data].map(values=>values.map(csvCell).join(',')).join('\n')+'\n',url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),link=document.createElement('a');
    link.href=url;link.download=`设计需求池-${today()}-${list.length}条.csv`;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),500);window.toast?.(`已导出当前筛选的 ${list.length} 条设计需求`);
  }
  function loadingState(){return '<div class="dr-loading-layer" role="status" aria-live="polite"><div class="dr-loading-copy"><span class="dr-loading-spinner" aria-hidden="true"></span><b>正在更新设计需求</b></div><div class="dr-loading-skeleton" aria-hidden="true"><i></i><i></i><i></i></div></div>';}
  function compactListView(list){
    return `<div class="dr-compact-list">${list.slice(0,250).map(row=>`<button type="button" class="dr-compact-row ${isOverdue(row)?'overdue':''}" data-dr-open="${html(row.id)}"><span class="dr-compact-title"><b>${html(row.title||'未命名需求')}</b><small>${html(row.request_no||row.id||'')}</small></span>${categoryBadge(row)}${statusBadge(row)}${priorityBadge(row)}<span class="dr-compact-owner">${html(row.department||'未填写')}<small>${html(row.requester_name||'需求方未填')}</small></span><time>${row.due_date?html(dateLabel(row.due_date)):'未设截止'}</time><i data-lucide="chevron-right"></i></button>`).join('')||'<div class="dr-empty">没有符合条件的需求</div>'}</div>`;
  }
  function galleryView(list){
    return `<div class="dr-gallery">${list.slice(0,120).map(row=>{const category=categoryDefinition(row.category);return `<button type="button" class="dr-gallery-card ${isOverdue(row)?'overdue':''}" data-dr-open="${html(row.id)}" style="--dr-category-color:${category.color}"><div class="dr-gallery-cover"><span>${html((row.request_type||'设计需求').slice(0,8))}</span><i data-lucide="palette"></i></div><div class="dr-gallery-body"><div><b>${html(row.title||'未命名需求')}</b>${priorityBadge(row)}</div><p>${html(text(row.scene||row.requirement_doc||row.notes).slice(0,72)||'暂无需求说明')}</p><div>${categoryBadge(row)}${statusBadge(row)}</div><footer><span>${html(row.department||'未填写')}</span><time>${row.due_date?html(dateLabel(row.due_date)):'未设截止'}</time></footer></div></button>`;}).join('')||'<div class="dr-empty">没有符合条件的需求</div>'}</div>`;
  }
  function timelineView(list){
    const scheduled=list.filter(row=>dateKey(row.planned_start)||dateKey(row.due_date)).slice().sort((a,b)=>dateKey(a.planned_start||a.created_at||a.due_date).localeCompare(dateKey(b.planned_start||b.created_at||b.due_date))).slice(0,120);
    if(!scheduled.length)return '<div class="dr-empty">当前筛选下没有可排列的时间信息</div>';
    const dates=scheduled.flatMap(row=>[dateKey(row.planned_start||row.created_at),dateKey(row.due_date)]).filter(Boolean).sort(),start=new Date(dates[0]),end=new Date(dates[dates.length-1]),span=Math.max(1,Math.round((end-start)/86400000)+1),months=[];
    for(let cursor=new Date(start.getFullYear(),start.getMonth(),1);cursor<=end;cursor=new Date(cursor.getFullYear(),cursor.getMonth()+1,1))months.push(new Date(cursor));
    const offset=date=>Math.max(0,Math.min(100,((new Date(date)-start)/86400000)/span*100));
    return `<div class="dr-timeline"><header><span>需求</span><div>${months.map(month=>`<b>${month.getFullYear()}年${month.getMonth()+1}月</b>`).join('')}</div></header><div class="dr-timeline-rows">${scheduled.map(row=>{const from=dateKey(row.planned_start||row.created_at||row.due_date),to=dateKey(row.due_date||from),left=offset(from),width=Math.max(2,offset(to)-left+1.5),category=categoryDefinition(row.category);return `<button type="button" class="dr-timeline-row" data-dr-open="${html(row.id)}"><span><b>${html(row.title)}</b><small>${html(row.department||'未填写')} · ${html(row.designer||'待分配')}</small></span><div><i style="left:${left}%;width:${width}%;--dr-category-color:${category.color}"><em>${html(row.due_date?dateLabel(row.due_date):'待排期')}</em></i></div></button>`;}).join('')}</div></div>`;
  }
  function scheduleToolbar(){return `<div class="dr-subview-toolbar schedule"><div class="dr-subview-switch" role="tablist" aria-label="交付排期显示方式"><button type="button" data-dr-schedule-mode="week" class="${ui.scheduleMode==='week'?'active':''}">近 7 天</button><button type="button" data-dr-schedule-mode="month" class="${ui.scheduleMode==='month'?'active':''}">月历</button></div>${ui.scheduleMode==='month'?`<div class="dr-month-nav"><button type="button" id="dr-calendar-prev" aria-label="上个月"><i data-lucide="chevron-left"></i></button><b>${html(ui.calendarMonth.replace('-',' 年 '))} 月</b><button type="button" id="dr-calendar-next" aria-label="下个月"><i data-lucide="chevron-right"></i></button></div>`:''}</div>`;}
  function weekSchedule(list){
    const start=new Date(),end=new Date(start);end.setDate(start.getDate()+6);const startKey=localDateKey(start),endKey=localDateKey(end);
    const items=list.filter(row=>{const key=dateKey(row.due_date);return key>=startKey&&key<=endKey&&!isClosed(row);}).sort((a,b)=>dateKey(a.due_date).localeCompare(dateKey(b.due_date)));
    return `<div class="dr-calendar"><div class="dr-calendar-head"><div><span class="section-kicker">未来 7 天</span><h3>${html(dateLabel(startKey))} - ${html(dateLabel(endKey))}</h3></div><span class="pill">${items.length} 项</span></div><div class="dr-calendar-list">${items.map(row=>`<button type="button" class="dr-calendar-row ${isOverdue(row)?'overdue':''}" data-dr-open="${html(row.id)}"><time>${html(dateLabel(row.due_date))}</time><span><b>${html(row.title)}</b><small>${html(row.department||'')} · ${html(row.category||'未分类')}</small></span>${statusBadge(row)}</button>`).join('')||'<div class="dr-empty">未来 7 天暂无交付事项</div>'}</div></div>`;
  }
  function monthSchedule(list){
    const [year,month]=ui.calendarMonth.split('-').map(Number),first=new Date(year,month-1,1),days=new Date(year,month,0).getDate(),leading=(first.getDay()+6)%7,cells=[];
    for(let index=0;index<leading;index++)cells.push('<div class="dr-month-day outside" aria-hidden="true"></div>');
    for(let day=1;day<=days;day++){const key=`${ui.calendarMonth}-${String(day).padStart(2,'0')}`,items=list.filter(row=>dateKey(row.due_date)===key&&!isClosed(row));cells.push(`<div class="dr-month-day ${key===today()?'today':''}"><header><time datetime="${key}">${day}</time><span>${items.length||''}</span></header><div>${items.slice(0,3).map(row=>`<button type="button" data-dr-open="${html(row.id)}" style="--dr-category-color:${categoryDefinition(row.category).color}">${html(row.title)}</button>`).join('')}${items.length>3?`<small>还有 ${items.length-3} 项</small>`:''}</div></div>`);}
    while(cells.length%7)cells.push('<div class="dr-month-day outside" aria-hidden="true"></div>');
    return `<div class="dr-month-calendar"><div class="dr-weekdays">${['一','二','三','四','五','六','日'].map(day=>`<span>周${day}</span>`).join('')}</div><div class="dr-month-grid">${cells.join('')}</div></div>`;
  }
  function calendarView(list){return `<div class="dr-calendar-shell">${scheduleToolbar()}${ui.scheduleMode==='month'?monthSchedule(list):weekSchedule(list)}</div>`;
  }
  function viewContent(list){if(ui.view==='board')return boardToolbar()+board(list);if(ui.view==='table')return listView(list);if(ui.view==='list')return compactListView(list);if(ui.view==='calendar')return calendarView(list);if(ui.view==='gallery')return galleryView(list);return timelineView(list);}
  function viewTabs(){return `<div class="dr-view-tabs" role="tablist" aria-label="设计需求布局">${VIEW_OPTIONS.map(item=>`<button type="button" data-dr-view="${item.key}" class="${ui.view===item.key?'active':''}" role="tab" aria-selected="${ui.view===item.key}"><i data-lucide="${item.icon}"></i>${item.label}</button>`).join('')}</div>`;}
  function aiJson(content){
    if(Array.isArray(content))content=content.map(item=>item?.text||'').join('');
    const source=text(content).replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
    try{return JSON.parse(source);}catch(_){const start=source.indexOf('{'),end=source.lastIndexOf('}');if(start>=0&&end>start)return JSON.parse(source.slice(start,end+1));throw new Error('AI没有返回有效JSON');}
  }
  function normalizeIntakeDraft(value={}){
    const requestType=REQUEST_TYPES.includes(text(value.request_type))?text(value.request_type):'内部专项',priority=['P0','P1','P2','P3'].includes(text(value.priority))?text(value.priority):'P2',status=STATUS[text(value.status)]?text(value.status):'pending_review';
    const project=text(value.project),projectCode=text(value.project_code)||matchProjectCode(project);
    return {...emptyIntakeDraft(),title:text(value.title),request_type:requestType,category:text(value.category)||'未分类',department:text(value.department),requester_name:text(value.requester_name),project:project||projectName(projectCode),project_code:projectCode,priority,status,stage:text(value.stage)||STATUS[status]?.label||'待审核',planned_start:importDate(value.planned_start)||'',due_date:importDate(value.due_date)||'',designer:text(value.designer),scene:text(value.scene),requirement_doc:text(value.requirement_doc),reference_links:text(value.reference_links),output_format:text(value.output_format),notes:text(value.notes)};
  }
  async function readIntakeFile(file){
    if(!file)return null;if(file.size>20*1024*1024)throw new Error('文件不能超过20MB');
    const name=text(file.name),type=text(file.type);
    if(/^image\/(jpeg|png|webp)$/i.test(type)||/\.(jpe?g|png|webp)$/i.test(name)){const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('图片读取失败'));reader.readAsDataURL(file);});return {label:name,text:'请读取图片中的设计需求文字、用途、尺寸、截止时间和交付要求。',image:dataUrl};}
    if(/application\/pdf/i.test(type)||/\.pdf$/i.test(name)){const result=await window.eventAiImportTest?.extractPdf?.(file,name);if(!result)throw new Error('PDF解析组件未就绪');return {label:result.label,text:result.text,image:''};}
    if(/\.(docx|xlsx|txt|md|csv)$/i.test(name)||/text\//i.test(type)){
      if(/\.docx$/i.test(name)){if(typeof readZipFromBuffer!=='function')throw new Error('DOCX解析组件未就绪');const entries=await readZipFromBuffer(await file.arrayBuffer(),new TextDecoder('utf-8')),xml=entries['word/document.xml'];if(!xml)throw new Error('DOCX中未读取到正文');const doc=new DOMParser().parseFromString(xml,'text/xml'),paragraphs=Array.from(doc.getElementsByTagName('w:p')).map(node=>Array.from(node.getElementsByTagName('w:t')).map(item=>item.textContent||'').join('')).filter(Boolean);return {label:name,text:paragraphs.join('\n'),image:''};}
      if(/\.xlsx$/i.test(name)){if(typeof parseXLSX!=='function')throw new Error('Excel解析组件未就绪');const table=await parseXLSX(await file.arrayBuffer());return {label:name,text:JSON.stringify(table.slice(0,1000)).slice(0,120000),image:''};}
      return {label:name,text:(await file.text()).slice(0,120000),image:''};
    }
    throw new Error('支持 PNG/JPG/WebP、PDF、DOCX、XLSX、TXT、Markdown 和 CSV');
  }
  async function analyzeIntake(){
    if(!ui.intake||ui.intake.busy)return;const config=window.eventAiImportTest?.readConfig?.('dashboard')||{};
    if(!config.baseUrl||!config.apiKey||!config.model){window.toast?.('请先配置首页分析模型');window.eventAiImportTest?.openConfig?.('dashboard');return;}
    let source=text(document.getElementById('dr-intake-source')?.value||ui.intake.sourceText),label='粘贴的文字',image='';
    try{ui.intake.busy=true;ui.intake.error='';render();if(ui.intake.sourceFile){const fileResult=await readIntakeFile(ui.intake.sourceFile);source=[source,fileResult.text].filter(Boolean).join('\n\n');label=fileResult.label;image=fileResult.image;}if(source.length<8&&!image)throw new Error('请输入需求文字或上传文件');
      const system=`你是设计需求结构化助手。只能依据用户提供的文字、图片或文档提取需求，不得编造产品信息、截止日期、优先级或已确认结论。优先级无明确证据时返回P2；日期无法确认时留空。请严格返回JSON：{"title":"","request_type":"常规设计|名片设计|业务宣发|内部专项","category":"","department":"","requester_name":"","project":"","priority":"P0|P1|P2|P3","planned_start":"YYYY-MM-DD或空","due_date":"YYYY-MM-DD或空","scene":"","requirement_doc":"","reference_links":"","output_format":"","notes":"","warnings":["需人工确认的内容"]}。`;
      const user=image?[{type:'text',text:`来源：${label}\n\n${source.slice(0,120000)}`},{type:'image_url',image_url:{url:image}}]:`来源：${label}\n\n${source.slice(0,120000)}`;
      const result=await window.eventAiImportTest.requestModelJson(config,'/chat/completions',model=>({method:'POST',body:JSON.stringify({model,temperature:0,messages:[{role:'system',content:system},{role:'user',content:user}],response_format:{type:'json_object'}})}),payload=>aiJson(payload?.choices?.[0]?.message?.content));
      ui.intake.draft=normalizeIntakeDraft(result);ui.intake.warnings=Array.isArray(result.warnings)?result.warnings.map(text).filter(Boolean).slice(0,8):[];ui.intake.sourceLabel=label;ui.intake.sourceImage=image;ui.intake.sourceText=source;ui.intake.analyzed=true;window.toast?.('AI需求解析完成，请确认后保存');
    }catch(error){ui.intake.error=error.message||String(error);window.toast?.(`AI解析失败：${ui.intake.error}`);}finally{ui.intake.busy=false;render();}
  }
  function syncIntakeDraft(){if(!ui.intake)return;document.querySelectorAll('[data-dr-intake-field]').forEach(field=>{ui.intake.draft[field.dataset.drIntakeField]=field.value;});const source=document.getElementById('dr-intake-source');if(source)ui.intake.sourceText=source.value;}
  function openIntake(mode='manual'){if(!accessCan('create_design'))return window.toast?.('当前账号没有新增设计需求的权限');rememberModalTrigger();ui.intake=emptyIntake();ui.intake.mode=mode;render();}
  function closeIntake(){if(ui.intake?.busy)return;const overlay=document.querySelector('[data-dr-intake-backdrop]'),trigger=takeModalTrigger();ui.intake=null;clearDesignModalAccessibility(overlay);render();restoreModalTrigger(trigger);}
  function intakeField(label,key,{type='text',options=[],wide=false,placeholder=''}={}){const value=ui.intake?.draft?.[key]??'';if(options.length)return `<label class="${wide?'wide':''}">${label}<select data-dr-intake-field="${key}">${options.map(option=>{const pair=Array.isArray(option)?option:[option,option];return `<option value="${html(pair[0])}"${pair[0]===value?' selected':''}>${html(pair[1])}</option>`;}).join('')}</select></label>`;if(type==='textarea')return `<label class="${wide?'wide':''}">${label}<textarea data-dr-intake-field="${key}" placeholder="${html(placeholder)}">${html(value)}</textarea></label>`;return `<label class="${wide?'wide':''}">${label}<input type="${type}" data-dr-intake-field="${key}" value="${html(value)}" placeholder="${html(placeholder)}"></label>`;}
  function intakeModal(){
    if(!ui.intake)return '';const d=ui.intake.draft,categories=categoryDefinitions(rows()).map(item=>item.name),warnings=ui.intake.warnings||[];
    const manual=`<div class="dr-intake-form">${intakeField('需求标题 *','title',{wide:true,placeholder:'一句话说清要做什么'})}${intakeField('需求类型','request_type',{options:REQUEST_TYPES})}${intakeField('运营类目','category',{options:categories})}${intakeField('需求部门 *','department',{placeholder:'例：销售中心'})}${intakeField('需求方 *','requester_name',{placeholder:'填写姓名'})}${intakeField('关联市场项目','project_code',{options:projectOptions(d.project_code)})}${intakeField('优先级','priority',{options:PRIORITY_OPTIONS})}${intakeField('业务状态','status',{options:STATUS_OPTIONS})}${intakeField('设计阶段','stage',{options:STAGE_OPTIONS})}${intakeField('计划开始','planned_start',{type:'date'})}${intakeField('期望交付','due_date',{type:'date'})}${intakeField('设计师','designer',{placeholder:'可以后补'})}${intakeField('使用场景','scene',{type:'textarea',wide:true,placeholder:'使用在哪里、面向谁'})}${intakeField('设计要求','requirement_doc',{type:'textarea',wide:true,placeholder:'尺寸、文案、视觉方向、必须元素'})}${intakeField('参考链接','reference_links',{wide:true})}${intakeField('交付形式','output_format',{placeholder:'PNG / JPG / 源文件等'})}${intakeField('内部备注','notes',{type:'textarea',wide:true})}</div>`;
    const ai=`<div class="dr-intake-ai"><div class="dr-intake-source"><label><span>粘贴内部需求文字</span><textarea id="dr-intake-source" placeholder="例：下周展会需要一套海报和社媒图，尺寸为……">${html(ui.intake.sourceText)}</textarea></label><div class="dr-intake-upload ${ui.intake.sourceFile?'ready':''}" id="dr-intake-upload"><input id="dr-intake-file" type="file" hidden accept="image/png,image/jpeg,image/webp,.pdf,.docx,.xlsx,.txt,.md,.csv"><i data-lucide="${ui.intake.sourceFile?'file-check-2':'cloud-upload'}"></i><div><b>${html(ui.intake.sourceFile?.name||'上传图片或文档')}</b><small>PNG / JPG / PDF / DOCX / XLSX / TXT / MD / CSV，最大 20MB</small></div><button type="button" class="toolbtn small" id="dr-intake-file-choose">${ui.intake.sourceFile?'更换文件':'选择文件'}</button></div><button type="button" class="btn dr-ai-analyze" id="dr-intake-analyze" ${ui.intake.busy?'disabled':''}><i data-lucide="sparkles"></i>${ui.intake.busy?'正在解析…':'AI 解析需求'}</button>${ui.intake.error?`<p class="dr-intake-error">${html(ui.intake.error)}</p>`:''}</div><div class="dr-intake-result ${ui.intake.analyzed?'ready':''}"><header><div><span class="section-kicker">${ui.intake.analyzed?'AI 解析结果':'待解析'}</span><h3>${ui.intake.analyzed?'核对字段后再保存':'解析后会生成结构化需求'}</h3></div>${ui.intake.sourceLabel?`<small>${html(ui.intake.sourceLabel)}</small>`:''}</header>${ui.intake.analyzed?manual:'<div class="dr-intake-placeholder"><i data-lucide="scan-text"></i><p>AI 只负责提取字段，不会直接新增需求。</p></div>'}${warnings.length?`<div class="dr-intake-warnings">${warnings.map(item=>`<span><i data-lucide="triangle-alert"></i>${html(item)}</span>`).join('')}</div>`:''}</div></div>`;
    return `<div class="dr-modal-backdrop" data-dr-intake-backdrop><section class="dr-intake-modal" role="dialog" aria-modal="true" aria-labelledby="dr-intake-title"><header><div><span class="section-kicker">内部需求录入</span><h2 id="dr-intake-title">新增设计需求</h2><p>手动录入，或从文字、图片和文档中使用 AI 提取字段。</p></div><button type="button" class="dr-icon-btn" data-dr-intake-close aria-label="关闭新增需求"><i data-lucide="x"></i></button></header><div class="dr-intake-tabs" role="tablist"><button type="button" data-dr-intake-mode="manual" class="${ui.intake.mode==='manual'?'active':''}"><i data-lucide="square-pen"></i>手动录入</button><button type="button" data-dr-intake-mode="ai" class="${ui.intake.mode==='ai'?'active':''}"><i data-lucide="sparkles"></i>AI 解析</button></div><div class="dr-intake-body">${ui.intake.mode==='manual'?manual:ai}</div><footer><button type="button" class="toolbtn" data-dr-intake-close>取消</button><button type="button" class="btn" id="dr-intake-save" ${ui.intake.busy?'disabled':''}><i data-lucide="save"></i>确认新增</button></footer></section></div>`;
  }
  function intakeRecord(){syncIntakeDraft();const d=normalizeIntakeDraft(ui.intake.draft);if(d.project_code)d.project=projectName(d.project_code)||d.project;if(!d.title||!d.department||!d.requester_name)throw new Error('请填写需求标题、需求部门和需求方');return {...d,request_no:requestNo(ui.intake.mode==='ai'?'AI':'INTERNAL'),source:ui.intake.mode==='ai'?'internal_ai':'internal_manual',requester_email:null,rework_rounds:0,response_count:null,output_count:null,completed_at:null,attachments:[],request_details:{internal_capture:{mode:ui.intake.mode,source_label:ui.intake.sourceLabel||'',ai_warnings:ui.intake.warnings||[]}},created_at:new Date().toISOString(),updated_at:new Date().toISOString()};}
  async function saveIntake(){if(!accessCan('create_design'))return window.toast?.('当前账号没有新增设计需求的权限');if(!ui.intake||ui.intake.busy)return;let previousData=null;try{const record=intakeRecord();ui.intake.busy=true;render();if(cloudMode()){const payload=cleanImportRow(record),saved=await cloudRequest('/rest/v1/design_requests?select=*',{method:'POST',headers:{'Content-Type':'application/json','Prefer':'return=representation'},body:JSON.stringify(payload)});if(Array.isArray(saved)&&saved[0])ui.remoteRows=[saved[0],...(ui.remoteRows||[])];else await refreshRemote({quiet:true});}else{previousData=clone(state.data);const local={...record,id:record.request_no};ensureLocal().unshift(local);await Promise.resolve(typeof persist==='function'?persist('新增内部设计需求'):null);}const overlay=document.querySelector('[data-dr-intake-backdrop]'),trigger=takeModalTrigger();ui.intake=null;clearDesignModalAccessibility(overlay);render();restoreModalTrigger(trigger);window.toast?.('内部设计需求已新增');}catch(error){if(previousData){state.data=previousData;if(typeof normalizeData==='function')normalizeData();}if(ui.intake)ui.intake.busy=false;render();window.toast?.(`新增失败：${error.message||error}`);}}
  function projectDetails(row){
    const details=row?.request_details&&typeof row.request_details==='object'?row.request_details:{};
    const requestType=text(row.request_type)||(['常规设计','名片设计','业务宣发'].includes(text(row.category))?text(row.category):'');
    const item=(label,value)=>value?`<div class="full"><span>${html(label)}</span><p>${html(value)}</p></div>`:'';
    if(requestType==='业务宣发')return `${item('主标题',details.campaign_headline)}${item('副标题',details.campaign_subheadline)}${item('业务亮点',details.business_highlights)}${item('宣发场景',row.scene)}`;
    if(requestType==='名片设计')return `${item('中文名',details.card_chinese_name)}${item('英文名',details.card_english_name)}${item('职能岗位',details.card_role)}${item('手机号',details.card_phone)}${item('名片邮箱',details.card_email)}${item('是否需要二维码',details.needs_qr)}${item('二维码内容',details.qr_content)}${item('制作文件',details.production_format)}`;
    return `${item('详细说明（使用场景）',row.scene)}${item('设计要求',row.requirement_doc)}${item('期望交付形式',row.output_format)}`;
  }
  function categoryManager(){
    if(!ui.categoryManager)return '';
    const list=ui.categoryDraft;
    return `<div class="dr-modal-backdrop" data-dr-category-backdrop><section class="dr-category-modal" role="dialog" aria-modal="true" aria-labelledby="dr-category-title"><header><div><span class="section-kicker">设计需求设置</span><h2 id="dr-category-title">类目与颜色</h2><p>修改类目会同步更新该类目的现有需求。</p></div><button type="button" class="dr-icon-btn" data-dr-category-close aria-label="关闭类目管理"><i data-lucide="x"></i></button></header><div class="dr-category-editor">${list.map(item=>{const count=rows().filter(row=>text(row.category)===item.originalName).length;return `<div class="dr-category-edit-row" data-dr-category-row="${html(item.id)}"><input type="color" data-dr-category-color value="${html(item.color)}" aria-label="${html(item.name)}颜色"><input data-dr-category-name maxlength="60" value="${html(item.name)}" aria-label="类目名称"><span>${count} 条需求</span><button type="button" data-dr-category-delete aria-label="删除${html(item.name)}"><i data-lucide="trash-2"></i></button></div>`;}).join('')}</div><footer><button type="button" class="toolbtn" id="dr-category-add"><i data-lucide="plus"></i>新增类目</button><button type="button" class="btn" id="dr-category-save"><i data-lucide="save"></i>保存类目设置</button></footer></section></div>`;
  }
  function sourceSheetLabel(sheet){return sheet.kind==='pool'?'历史需求池':sheet.kind==='intake'?'需求下单记录':'暂不支持';}
  function sourceImportModal(){
    const importer=ui.importer;if(!importer)return '';
    const selectedRows=importSelectedRows(),warningRows=selectedRows.filter(row=>row._warnings?.length),creates=selectedRows.filter(row=>row._operation==='create').length,updates=selectedRows.length-creates;
    const sheetCards=importer.sheets.map(sheet=>`<label class="dr-import-sheet ${sheet.kind==='unsupported'?'unsupported':''}"><input type="checkbox" aria-label="导入${html(sheet.name)}" data-dr-import-sheet="${html(sheet.name)}" ${importer.selectedSheets.includes(sheet.name)?'checked':''} ${sheet.kind==='unsupported'?'disabled':''}><span class="dr-import-sheet-icon"><i data-lucide="table-2"></i></span><span><b>${html(sheet.name)}</b><small>${sourceSheetLabel(sheet)} · ${sheet.count} 条 · ${sheet.headers.length} 个字段${sheet.skipped?` · 跳过 ${sheet.skipped} 行空标题`:''}</small></span><em>${sheet.kind==='unsupported'?'未识别':'已识别'}</em></label>`).join('');
    const mappingSheets=importer.sheets.filter(sheet=>importer.selectedSheets.includes(sheet.name));
    const mappings=mappingSheets.map(sheet=>`<section class="dr-import-mapping-card"><header><div><b>${html(sheet.name)}</b><small>${sourceSheetLabel(sheet)}</small></div><span>${sheet.mappings.length} 组映射</span></header><div>${sheet.mappings.map(item=>{const [from,to]=item.split('→');return `<span><i>${html(from)}</i><svg aria-hidden="true" viewBox="0 0 16 16"><path d="M3 8h9M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg><b>${html(to)}</b></span>`;}).join('')}</div></section>`).join('');
    const preview=selectedRows.slice(0,12).map(row=>`<tr><td><span class="dr-import-source-line">${html(row._source_sheet)} · ${row._source_row} 行</span></td><td><b>${html(row.title)}</b><small>${html(row.request_no)}</small></td><td>${html(row.request_type||'历史需求')}</td><td>${html(row.category||'未分类')}</td><td>${html(row.department||'未填写')}</td><td>${row.due_date?html(dateLabel(row.due_date)):'—'}</td><td>${row._warnings?.length?`<span class="dr-import-warning"><i data-lucide="triangle-alert"></i>${html(row._warnings.join('；'))}</span>`:`<span class="dr-import-ready">${row._operation==='update'?'更新':'新增'}</span>`}</td></tr>`).join('');
    const body=importer.stage==='empty'?`<div class="dr-import-empty"><div class="dr-import-drop" id="dr-import-drop"><span><i data-lucide="sheet"></i></span><h3>上传设计需求源文档</h3><p>支持当前《2026-IMG设计需求池管理与状态跟踪》Excel 格式。系统会自动识别工作表、表头和字段，不会直接写入。</p><button type="button" class="btn" id="dr-import-choose"><i data-lucide="upload"></i>选择 Excel 文件</button><small>仅支持 .xlsx，单个文件最大 20MB</small></div><div class="dr-import-flow"><span><b>01</b>识别来源表</span><i data-lucide="chevron-right"></i><span><b>02</b>提取并映射字段</span><i data-lucide="chevron-right"></i><span><b>03</b>预览确认</span><i data-lucide="chevron-right"></i><span><b>04</b>写入云端</span></div></div>`:importer.stage==='error'?`<div class="dr-import-error"><i data-lucide="file-warning"></i><h3>源文档解析失败</h3><p>${html(importer.error)}</p><button type="button" class="toolbtn" id="dr-import-reselect">重新选择文件</button></div>`:importer.stage==='reading'?`<div class="dr-import-reading"><span class="dr-import-spinner"></span><h3>正在读取源文档</h3><p>识别工作表、表头和字段结构，请稍候。</p></div>`:`<div class="dr-import-preview"><div class="dr-import-file"><span><i data-lucide="file-spreadsheet"></i></span><div><b>${html(importer.fileName)}</b><small>${(importer.fileSize/1024/1024).toFixed(2)} MB · ${importer.sheets.length} 个工作表 · 已自动识别源文档结构</small></div><button type="button" class="toolbtn small" id="dr-import-reselect">更换文件</button></div><div class="dr-import-steps"><span class="done"><i data-lucide="check"></i>读取文档</span><span class="done"><i data-lucide="check"></i>识别字段</span><span class="active"><b>3</b>预览确认</span><span><b>4</b>写入云端</span></div><section class="dr-import-section"><header><div><span class="section-kicker">来源工作表</span><h3>选择需要提取的内容</h3></div><small>可同时导入两种不同结构</small></header><div class="dr-import-sheets">${sheetCards}</div></section><section class="dr-import-section"><header><div><span class="section-kicker">字段提取</span><h3>源字段与需求池字段映射</h3></div><small>按源文档表头自动匹配</small></header><div class="dr-import-mappings">${mappings||'<div class="dr-import-empty-inline">请选择至少一个已识别工作表</div>'}</div></section><section class="dr-import-section"><header><div><span class="section-kicker">导入预览</span><h3>确认提取结果</h3></div><small>仅展示前 12 条</small></header><div class="dr-import-summary"><span><b>${selectedRows.length}</b>提取记录</span><span class="good"><b>${creates}</b>新增</span><span class="update"><b>${updates}</b>同源更新</span><span class="warn"><b>${warningRows.length}</b>需关注</span></div><div class="dr-import-table-wrap"><table class="dr-import-table"><thead><tr><th>源位置</th><th>需求标题</th><th>需求类型</th><th>运营类目</th><th>部门</th><th>日期</th><th>处理结果</th></tr></thead><tbody>${preview||'<tr><td colspan="7"><div class="dr-empty">没有可预览的数据</div></td></tr>'}</tbody></table></div>${warningRows.length?'<p class="dr-import-note"><i data-lucide="info"></i>无法识别的自然语言时限会保留在项目详情中，导入后可在需求详情里补充日期。</p>':''}</section></div>`;
    const progress=importer.progress,feedback=importer.commitError?`<div class="dr-import-feedback error" role="alert"><i data-lucide="circle-alert"></i><span><b>写入失败，可修复后直接重试</b><small>${html(importer.commitError)}</small></span></div>`:importer.busy&&progress?`<div class="dr-import-feedback progress" role="status" aria-live="polite"><span class="dr-import-spinner small"></span><span><b>正在分批写入云端</b><small>已完成 ${progress.done} / ${progress.total} 条 · 第 ${Math.min(progress.batch+1,progress.batches)} / ${progress.batches} 批</small></span></div>`:'';
    return `<div class="dr-modal-backdrop" data-dr-import-backdrop><section class="dr-import-modal" role="dialog" aria-modal="true" aria-labelledby="dr-import-title"><header><div><span class="section-kicker">云端数据导入</span><h2 id="dr-import-title">导入设计需求源文档</h2><p>读取原始 Excel，完成来源识别、字段提取和内容预览后再写入云端。</p></div><button type="button" class="dr-icon-btn" data-dr-import-close aria-label="关闭源文档导入"><i data-lucide="x"></i></button></header><input type="file" id="dr-import-file" hidden accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">${body}${feedback}<footer><span>点击确认后将直接开始写入，已有同源记录会更新。</span><button type="button" class="toolbtn" data-dr-import-close ${importer.busy?'disabled':''}>取消</button>${importer.stage==='preview'?`<button type="button" class="btn" id="dr-import-commit" ${selectedRows.length&&!importer.busy?'':'disabled'}><i data-lucide="cloud-upload"></i>${importer.busy&&progress?`正在写入 ${progress.done} / ${progress.total}`:`确认导入 ${selectedRows.length} 条`}</button>`:''}</footer></section></div>`;
  }
  function mountImportPortal(el){
    document.querySelectorAll('body>[data-dr-import-backdrop]').forEach(disposeDesignModal);
    const overlay=el.querySelector('[data-dr-import-backdrop]');if(!overlay)return;
    document.body.appendChild(overlay);setDesignModalAccessibility(overlay,{initialFocus:()=>overlay.querySelector('#dr-import-choose,#dr-import-reselect,[data-dr-import-close]')});
    overlay.addEventListener('click',event=>{if(event.target.closest('#dr-import-choose')||event.target.closest('#dr-import-reselect')){overlay.querySelector('#dr-import-file')?.click();return;}if(event.target.closest('#dr-import-commit')){commitSourceImport();return;}if(event.target.closest('[data-dr-import-close]')||event.target.matches('[data-dr-import-backdrop]'))closeSourceImport();});
    overlay.addEventListener('change',event=>{if(event.target.id==='dr-import-file'){const file=event.target.files?.[0];event.target.value='';if(file)readSourceFile(file);return;}if(event.target.matches('[data-dr-import-sheet]')){const name=event.target.dataset.drImportSheet;if(event.target.checked){if(!ui.importer.selectedSheets.includes(name))ui.importer.selectedSheets.push(name);}else ui.importer.selectedSheets=ui.importer.selectedSheets.filter(item=>item!==name);render();}});
    overlay.addEventListener('dragover',event=>{const drop=event.target.closest('#dr-import-drop');if(!drop)return;event.preventDefault();drop.classList.add('dragging');});
    overlay.addEventListener('dragleave',event=>event.target.closest('#dr-import-drop')?.classList.remove('dragging'));
    overlay.addEventListener('drop',event=>{const drop=event.target.closest('#dr-import-drop');if(!drop)return;event.preventDefault();drop.classList.remove('dragging');const file=event.dataTransfer?.files?.[0];if(file)readSourceFile(file);});
  }
  function mountIntakePortal(el){
    document.querySelectorAll('body>[data-dr-intake-backdrop]').forEach(disposeDesignModal);const overlay=el.querySelector('[data-dr-intake-backdrop]');if(!overlay)return;document.body.appendChild(overlay);setDesignModalAccessibility(overlay,{initialFocus:()=>overlay.querySelector('[data-dr-intake-field="title"],[data-dr-intake-close]')});
    overlay.addEventListener('input',event=>{if(event.target.matches('[data-dr-intake-field]'))ui.intake.draft[event.target.dataset.drIntakeField]=event.target.value;if(event.target.id==='dr-intake-source')ui.intake.sourceText=event.target.value;});
    overlay.addEventListener('change',event=>{if(event.target.matches('[data-dr-intake-field]'))ui.intake.draft[event.target.dataset.drIntakeField]=event.target.value;if(event.target.id==='dr-intake-file'){ui.intake.sourceFile=event.target.files?.[0]||null;render();}});
    overlay.addEventListener('click',event=>{const mode=event.target.closest('[data-dr-intake-mode]');if(mode){syncIntakeDraft();ui.intake.mode=mode.dataset.drIntakeMode;render();return;}if(event.target.closest('#dr-intake-file-choose')){overlay.querySelector('#dr-intake-file')?.click();return;}if(event.target.closest('#dr-intake-analyze')){syncIntakeDraft();analyzeIntake();return;}if(event.target.closest('#dr-intake-save')){saveIntake();return;}if(event.target.closest('[data-dr-intake-close]')||event.target.matches('[data-dr-intake-backdrop]'))closeIntake();});
    overlay.addEventListener('dragover',event=>{const upload=event.target.closest('#dr-intake-upload');if(upload){event.preventDefault();upload.classList.add('dragging');}});overlay.addEventListener('dragleave',event=>event.target.closest('#dr-intake-upload')?.classList.remove('dragging'));overlay.addEventListener('drop',event=>{const upload=event.target.closest('#dr-intake-upload');if(!upload)return;event.preventDefault();upload.classList.remove('dragging');ui.intake.sourceFile=event.dataTransfer?.files?.[0]||null;render();});
  }
  function mountCategoryPortal(el){
    document.querySelectorAll('body>[data-dr-category-backdrop]').forEach(disposeDesignModal);
    const overlay=el.querySelector('[data-dr-category-backdrop]');if(!overlay)return;
    document.body.appendChild(overlay);setDesignModalAccessibility(overlay,{initialFocus:()=>overlay.querySelector('[data-dr-category-name],[data-dr-category-close]')});
    overlay.addEventListener('click',event=>{if(event.target.closest('[data-dr-category-close]')||event.target.matches('[data-dr-category-backdrop]')){closeCategoryManager();return;}if(event.target.closest('#dr-category-add')){addCategory();return;}const deleteCategoryButton=event.target.closest('[data-dr-category-delete]');if(deleteCategoryButton){deleteCategory(deleteCategoryButton.closest('[data-dr-category-row]')?.dataset.drCategoryRow);return;}if(event.target.closest('#dr-category-save'))saveCategoryManager();});
  }
  function mountDetailPortal(el){
    document.querySelectorAll('body>[data-dr-close-modal]').forEach(disposeDesignModal);
    const overlay=el.querySelector('[data-dr-close-modal]');if(!overlay)return;
    document.body.appendChild(overlay);mountProjectEditor(rows().find(row=>String(row.id)===String(ui.selectedId)));setDesignModalAccessibility(overlay,{initialFocus:()=>overlay.querySelector('#dr-edit-status,[data-dr-close-modal]')});
    overlay.addEventListener('click',event=>{if(event.target.closest('button[data-dr-close-modal]')||event.target.matches('[data-dr-close-modal]')){closeSelectedRequest();return;}if(event.target.closest('#dr-save-edit')){saveSelected();return;}if(event.target.closest('#dr-delete-request')){deleteSelected();return;}const file=event.target.closest('[data-dr-file]');if(file)downloadFile(file.dataset.drFile,file.dataset.drFileName);});
  }
  function detail(row){
    if(!row)return '';
    const canEdit=accessCan('review_design')&&(!cloudMode()||isUuid(row.id));
    const canDelete=accessCan('delete_design')&&(!cloudMode()||isUuid(row.id));
    const attachmentList=Array.isArray(row.attachments)&&row.attachments.length?`<div class="dr-attachments">${row.attachments.map(file=>`<button class="dr-attachment" type="button" data-dr-file="${html(file.path||'')}" data-dr-file-name="${html(file.name||'附件')}"><i data-lucide="paperclip"></i>${html(file.name||'附件')}</button>`).join('')}</div>`:'<span class="dr-muted">暂无附件</span>';
    const requestType=text(row.request_type)||(['常规设计','名片设计','业务宣发'].includes(text(row.category))?text(row.category):'历史需求');
    const actions=canEdit||canDelete?`<div class="dr-detail-actions">${canEdit?`<button class="btn" id="dr-save-edit" ${ui.busy?'disabled':''}><i data-lucide="save"></i>保存修改</button>`:''}${canDelete?`<button class="toolbtn danger" id="dr-delete-request" ${ui.busy?'disabled':''}><i data-lucide="trash-2"></i>删除需求</button>`:''}</div>`:'<div class="dr-readonly-note"><i data-lucide="lock-keyhole"></i>当前记录为只读，或尚未同步到云端</div>';
    return `<div class="dr-modal-backdrop" data-dr-close-modal><section class="dr-modal" role="dialog" aria-modal="true" aria-labelledby="dr-modal-title"><header><div><span class="section-kicker">设计需求详情</span><h2 id="dr-modal-title">${html(row.title||'未命名需求')}</h2><span class="dr-modal-no">${html(row.request_no||row.id||'')}</span></div><button type="button" class="dr-icon-btn" data-dr-close-modal aria-label="关闭"><i data-lucide="x"></i></button></header><div class="dr-detail-grid"><div class="dr-detail-main"><div class="dr-detail-section"><h3>需求信息</h3><div class="dr-info-grid"><div><span>需求部门</span><b>${html(row.department||'未填写')}</b></div><div><span>需求方</span><b>${html(row.requester_name||'未填写')}</b></div><div><span>需求类型</span><b>${html(requestType)}</b></div><div><span>运营类目</span><b>${html(row.category||'未分类')}</b></div><div><span>提交时间</span><b>${html(dateKey(row.created_at)||'历史导入')}</b></div>${projectDetails(row)}<div class="full"><span>参考链接</span><p>${html(row.reference_links||'未填写')}</p></div></div></div><div class="dr-detail-section"><h3>交付资料</h3>${attachmentList}${row.output_format?`<p class="dr-detail-note">交付形式：${html(row.output_format)}</p>`:''}</div></div><aside class="dr-detail-aside"><div class="dr-edit-fields"><label>业务状态<select id="dr-edit-status">${STATUS_OPTIONS.map(x=>`<option value="${x[0]}"${x[0]===row.status?' selected':''}>${x[1]}</option>`).join('')}</select></label><label>设计阶段<select id="dr-edit-stage">${STAGE_OPTIONS.map(x=>`<option value="${html(x[0])}"${x[0]===row.stage?' selected':''}>${html(x[1])}</option>`).join('')}</select></label><label>需求类目<select id="dr-edit-category">${categoryDefinitions(rows()).map(item=>`<option value="${html(item.name)}"${item.name===row.category?' selected':''}>${html(item.name)}</option>`).join('')}</select></label><label>优先级<select id="dr-edit-priority">${PRIORITY_OPTIONS.map(x=>`<option value="${x[0]}"${x[0]===row.priority?' selected':''}>${x[1]}</option>`).join('')}</select></label><label>设计师<input id="dr-edit-designer" value="${html(row.designer)}" placeholder="填写设计师"></label><label>截止日期<input id="dr-edit-due" type="date" value="${html(dateKey(row.due_date))}"></label><label>修改轮次<input id="dr-edit-rework" type="number" min="0" step="1" value="${number(row.rework_rounds)}"></label><label class="full">内部备注<textarea id="dr-edit-notes">${html(row.notes)}</textarea></label></div><div class="dr-detail-meta"><div><span>当前状态</span>${statusBadge(row)}</div><div><span>历史来源</span><b>${html(row.source==='history_pool'?'Excel历史导入':row.source==='public_form'?'公开表单':row.source||'内部录入')}</b></div></div>${actions}</aside></div></section></div>`;
  }
  function mountProjectEditor(row){
    if(!row)return;const priority=document.getElementById('dr-edit-priority')?.closest('label');if(!priority||document.getElementById('dr-edit-project-code'))return;
    const selected=text(row.project_code)||matchProjectCode(row.project),label=document.createElement('label');label.textContent='关联市场项目';
    const select=document.createElement('select');select.id='dr-edit-project-code';select.innerHTML=projectOptions(selected).map(option=>`<option value="${html(option[0])}"${option[0]===selected?' selected':''}>${html(option[1])}</option>`).join('');label.appendChild(select);priority.before(label);
  }
  function render(){
    const el=root();if(!el||!el.closest('.view.active'))return;
    document.querySelectorAll('body>:is([data-dr-import-backdrop],[data-dr-intake-backdrop],[data-dr-category-backdrop],[data-dr-close-modal])').forEach(disposeDesignModal);
    if(typeof state==='undefined'||!state?.data){
      el.innerHTML=`<div class="apple-section-hero dr-hero"><div><span class="apple-eyebrow">设计运营</span><h2>设计需求池</h2><p>正在连接云端并读取设计需求，请稍候。</p></div><div class="apple-section-actions"><span class="dr-hero-action"><i data-lucide="cloud"></i>云端同步中</span></div></div><section class="dr-workspace" aria-busy="true">${loadingState()}</section>`;
      try{window.lucide?.createIcons({attrs:{'aria-hidden':'true'}});}catch(_){}
      return;
    }
    const all=rows(),list=filtered(),stats=metrics(list);
    el.innerHTML=`<div class="apple-section-hero dr-hero"><div><span class="apple-eyebrow">设计运营</span><h2>设计需求池</h2><p>公开下单自动进入待审核，设计团队在这里完成排期、交付与返工追踪。</p></div><div class="apple-section-actions"><span class="dr-hero-action"><i data-lucide="cloud"></i>${cloudMode()?(ui.remoteLoaded?'云端已同步':'云端待刷新'):'本地历史基线'}</span><a class="dr-hero-action" href="public-design-request.html" target="_blank" rel="noopener"><i data-lucide="external-link"></i>打开公开表单</a><button class="dr-hero-action" type="button" id="dr-refresh" ${ui.busy?'disabled':''}><i data-lucide="refresh-cw"></i>刷新</button>${accessCan('create_design')?'<button class="dr-hero-action primary" type="button" id="dr-add-request"><i data-lucide="plus"></i>新增需求</button>':''}${cloudMode()&&accessCan('create_design')?'<button class="dr-hero-action" type="button" id="dr-import-source" '+(ui.busy?'disabled':'')+'><i data-lucide="sheet"></i>导入源文档</button>':''}</div></div>${kpis(stats)}<section class="dr-workspace" aria-busy="${ui.busy}"><div class="dr-workspace-head">${viewTabs()}${workspaceTools(list.length,all.length)}</div>${filters(all)}<div class="dr-view-content">${viewContent(list)}${ui.busy?loadingState():''}</div></section>${ui.selectedId?detail(all.find(row=>String(row.id)===String(ui.selectedId))):''}${categoryManager()}${sourceImportModal()}${intakeModal()}`;
    mountImportPortal(el);mountIntakePortal(el);mountCategoryPortal(el);mountDetailPortal(el);try{window.lucide?.createIcons({attrs:{'aria-hidden':'true'}});}catch(_){}
  }

  function openRequest(id){
    const row=rows().find(item=>String(item.id)===String(id)||text(item.request_no)===text(id));
    if(!row)return false;
    rememberModalTrigger();ui.selectedId=String(row.id);render();return true;
  }
  function closeSelectedRequest(){const overlay=document.querySelector('[data-dr-close-modal]'),trigger=takeModalTrigger();ui.selectedId='';clearDesignModalAccessibility(overlay);render();restoreModalTrigger(trigger);}
  async function saveSelected(){
    if(!accessCan('review_design'))return window.toast?.('当前账号没有审核设计需求的权限');
    const row=rows().find(item=>String(item.id)===String(ui.selectedId));if(!row)return;
    const isCloud=cloudMode(),previousData=isCloud?null:clone(state.data);
    const projectCode=text(document.getElementById('dr-edit-project-code')?.value),patch={status:document.getElementById('dr-edit-status')?.value||row.status,stage:document.getElementById('dr-edit-stage')?.value||row.stage,category:document.getElementById('dr-edit-category')?.value||row.category,project_code:projectCode||null,project:projectCode?projectName(projectCode):text(row.project),priority:document.getElementById('dr-edit-priority')?.value||row.priority,designer:text(document.getElementById('dr-edit-designer')?.value),due_date:document.getElementById('dr-edit-due')?.value||null,rework_rounds:Math.max(0,number(document.getElementById('dr-edit-rework')?.value)),notes:text(document.getElementById('dr-edit-notes')?.value)};
    if(patch.status==='completed'&&!row.completed_at)patch.completed_at=new Date().toISOString();
    if(!isCloud){Object.assign(row,patch);row.updated_at=new Date().toISOString();}
    ui.busy=true;render();
    try{
      if(isCloud){
        if(!isUuid(row.id))throw new Error('请先同步历史需求');
        await cloudRequest(`/rest/v1/design_requests?id=eq.${encodeURIComponent(row.id)}`,{method:'PATCH',headers:{'Content-Type':'application/json','Prefer':'return=minimal'},body:JSON.stringify(patch)});
        Object.assign(row,patch);
      }else await Promise.resolve(typeof persist==='function'?persist('更新设计需求'):null);
      if(isCloud&&Array.isArray(state?.data?.design_requests)){const localRow=state.data.design_requests.find(item=>String(item.id)===String(row.id)||text(item.request_no)===text(row.request_no));if(localRow)Object.assign(localRow,patch);}
      const overlay=document.querySelector('[data-dr-close-modal]'),trigger=takeModalTrigger();ui.selectedId='';clearDesignModalAccessibility(overlay);render();restoreModalTrigger(trigger);window.toast?.('设计需求已保存');return;
    }catch(error){if(previousData){state.data=previousData;if(typeof normalizeData==='function')normalizeData();}window.toast?.(`保存失败：${error.message||error}`);}finally{ui.busy=false;render();}
  }
  async function deleteSelected(){
    if(!accessCan('delete_design'))return window.toast?.('当前账号没有删除设计需求的权限');
    const row=rows().find(item=>String(item.id)===String(ui.selectedId));if(!row)return;
    if(cloudMode()&&!isUuid(row.id))return window.toast?.('该历史需求尚未同步到云端，无法删除');
    const attachments=Array.isArray(row.attachments)?row.attachments.filter(file=>text(file?.path)):[],source=cloudMode()?'云端删除后无法撤销':'删除前会自动保留一份本地备份';
    const message=`确认删除设计需求「${row.title||'未命名需求'}」？\n\n编号：${row.request_no||row.id||'未填写'}\n附件：${attachments.length} 个\n\n删除后将从需求看板、列表、排期和统计中移除。${source}。`;
    if(!window.confirm(message))return;
    const previousData=cloudMode()?null:clone(state.data);ui.busy=true;render();
    try{
      let cleanupFailures=0;
      if(cloudMode()){
        const deleted=await cloudRequest(`/rest/v1/design_requests?id=eq.${encodeURIComponent(row.id)}&select=id,request_no`,{method:'DELETE',headers:{Accept:'application/json','Prefer':'return=representation'}});
        if(!Array.isArray(deleted)||!deleted.some(item=>String(item.id)===String(row.id)))throw new Error('云端未返回已删除记录，请检查管理员权限后重试');
        for(const file of attachments){try{await cloudRequest(`/storage/v1/object/design-request-files/${file.path.split('/').map(encodeURIComponent).join('/')}`,{method:'DELETE'});}catch(error){cleanupFailures++;console.warn('design request attachment cleanup failed',file.path,error);}}
        ui.remoteRows=(ui.remoteRows||[]).filter(item=>String(item.id)!==String(row.id));
        if(Array.isArray(state?.data?.design_requests))state.data.design_requests=state.data.design_requests.filter(item=>String(item.id)!==String(row.id)&&text(item.request_no)!==text(row.request_no));
      }else{
        state.data.design_requests=ensureLocal().filter(item=>String(item.id)!==String(row.id));
        await Promise.resolve(typeof persist==='function'?persist('删除设计需求'):null);
      }
      const overlay=document.querySelector('[data-dr-close-modal]'),trigger=takeModalTrigger();ui.selectedId='';clearDesignModalAccessibility(overlay);ui.busy=false;
      if(typeof renderAll==='function')renderAll();else render();
      restoreModalTrigger(trigger);
      window.DashboardActions?.render();
      window.toast?.(cleanupFailures?`设计需求已删除，但有 ${cleanupFailures} 个附件未能自动清理`:'设计需求已删除');
    }catch(error){if(previousData){state.data=previousData;if(typeof normalizeData==='function')normalizeData();}ui.busy=false;render();window.toast?.(`删除失败：${error.message||error}`);}
  }
  async function downloadFile(path,name){
    if(!path||!cloudMode())return;
    try{const res=await fetch(cloudApiUrl(`/storage/v1/object/authenticated/design-request-files/${path.split('/').map(encodeURIComponent).join('/')}`),{headers:cloudAuthHeaders({Accept:'application/octet-stream'})});if(!res.ok)throw new Error(`下载失败 ${res.status}`);const blob=await res.blob(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name||'附件';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(error){window.toast?.(`附件下载失败：${error.message||error}`);}
  }
  function openCategoryManager(){if(!accessCan('edit_dashboard'))return window.toast?.('当前账号没有管理类目的权限');rememberModalTrigger();ui.categoryDraft=categoryDefinitions(rows()).map(item=>({...item,originalName:item.name}));ui.categoryManager=true;render();}
  function syncCategoryDraft(){
    document.querySelectorAll('[data-dr-category-row]').forEach(row=>{const item=ui.categoryDraft.find(entry=>entry.id===row.dataset.drCategoryRow);if(!item)return;item.name=text(row.querySelector('[data-dr-category-name]')?.value);item.color=text(row.querySelector('[data-dr-category-color]')?.value)||item.color;});
  }
  function closeCategoryManager(){const overlay=document.querySelector('[data-dr-category-backdrop]'),trigger=takeModalTrigger();ui.categoryManager=false;ui.categoryDraft=[];clearDesignModalAccessibility(overlay);render();restoreModalTrigger(trigger);}
  function addCategory(){syncCategoryDraft();const id=`DRCAT-CUSTOM-${Date.now().toString(36)}`;ui.categoryDraft.push({id,name:'新类目',originalName:'',color:CATEGORY_COLORS[ui.categoryDraft.length%CATEGORY_COLORS.length]});render();}
  function deleteCategory(id){syncCategoryDraft();const item=ui.categoryDraft.find(entry=>entry.id===id);if(!item)return;const count=rows().filter(row=>text(row.category)===item.originalName).length;if(count){window.toast?.(`“${item.name}”仍有 ${count} 条需求，请先在需求详情中调整类目`);return;}ui.categoryDraft=ui.categoryDraft.filter(entry=>entry.id!==id);render();}
  async function saveCategoryManager(){
    if(!accessCan('edit_dashboard'))return window.toast?.('当前账号没有管理类目的权限');
    syncCategoryDraft();const names=ui.categoryDraft.map(item=>item.name);if(names.some(name=>!name)){window.toast?.('类目名称不能为空');return;}if(new Set(names).size!==names.length){window.toast?.('类目名称不能重复');return;}
    const mappings=ui.categoryDraft.filter(item=>item.originalName&&item.originalName!==item.name).map(item=>({from:item.originalName,to:item.name})),localRows=ensureLocal(),previousMeta=clone(state.data.meta.design_request_categories||[]),previousRows=clone(localRows);
    state.data.meta.design_request_categories=ui.categoryDraft.map(({id,name,color})=>({id,name,color}));
    localRows.forEach(row=>{const match=mappings.find(item=>text(row.category)===item.from);if(match)row.category=match.to;});
    try{
      if(cloudMode()){
        for(const mapping of mappings)await cloudRequest(`/rest/v1/design_requests?category=eq.${encodeURIComponent(mapping.from)}`,{method:'PATCH',headers:{'Content-Type':'application/json','Prefer':'return=minimal'},body:JSON.stringify({category:mapping.to})});
        await refreshRemote({quiet:true});
      }
      await Promise.resolve(typeof persist==='function'?persist('更新设计需求类目设置'):null);const overlay=document.querySelector('[data-dr-category-backdrop]'),trigger=takeModalTrigger();ui.categoryManager=false;ui.categoryDraft=[];const selectedMapping=mappings.find(item=>item.from===ui.category);if(selectedMapping)ui.category=selectedMapping.to;clearDesignModalAccessibility(overlay);render();restoreModalTrigger(trigger);window.toast?.('类目设置已保存');
    }catch(error){state.data.meta.design_request_categories=previousMeta;state.data.design_requests=previousRows;render();window.toast?.(`类目保存失败：${error.message||error}`);}
  }
  async function saveWipLimit(value){
    if(!accessCan('edit_dashboard'))return window.toast?.('当前账号没有调整在制上限的权限');
    const next=Math.max(1,Math.min(999,Math.round(number(value)||12))),previous=number(state?.data?.meta?.design_wip_limit)||12;
    state.data.meta=state.data.meta||{};state.data.meta.design_wip_limit=next;render();
    try{await Promise.resolve(typeof persist==='function'?persist('更新设计在制上限'):null);window.toast?.(`设计在制上限已调整为 ${next} 项`);}catch(error){state.data.meta.design_wip_limit=previous;render();window.toast?.(`在制上限保存失败：${error.message||error}`);}
  }
  function shiftCalendarMonth(delta){const [year,month]=ui.calendarMonth.split('-').map(Number),date=new Date(year,month-1+delta,1);ui.calendarMonth=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;render();}
  function bind(){
    const el=root();if(!el||ui.initialized)return;ui.initialized=true;
    el.addEventListener('input',event=>{if(event.target.id==='dr-q'){ui.q=event.target.value;render();}});
    el.addEventListener('change',event=>{const map={"dr-status":'status',"dr-time":'time',"dr-category":'category',"dr-department":'department',"dr-priority":'priority'};if(map[event.target.id]){ui[map[event.target.id]]=event.target.value;if(event.target.id==='dr-time'&&ui.time==='custom'&&!ui.timeStart&&!ui.timeEnd){const year=currentYear();ui.timeStart=`${year}-01`;ui.timeEnd=`${year}-12`;}render();return;}if(event.target.id==='dr-time-start'||event.target.id==='dr-time-end'){ui.time= 'custom';ui.timeStart=document.getElementById('dr-time-start')?.value||'';ui.timeEnd=document.getElementById('dr-time-end')?.value||'';if(ui.timeStart&&ui.timeEnd&&ui.timeStart>ui.timeEnd)[ui.timeStart,ui.timeEnd]=[ui.timeEnd,ui.timeStart];render();return;}if(event.target.id==='dr-sort'){ui.sort=event.target.value;savePreferences();render();return;}if(event.target.id==='dr-wip-limit'){saveWipLimit(event.target.value);return;}if(event.target.id==='dr-import-file'){const file=event.target.files?.[0];event.target.value='';if(file)readSourceFile(file);return;}if(event.target.matches('[data-dr-import-sheet]')){const name=event.target.dataset.drImportSheet;if(event.target.checked){if(!ui.importer.selectedSheets.includes(name))ui.importer.selectedSheets.push(name);}else ui.importer.selectedSheets=ui.importer.selectedSheets.filter(item=>item!==name);render();}});
    el.addEventListener('click',event=>{
      const tab=event.target.closest('[data-dr-view]');if(tab){ui.view=tab.dataset.drView;savePreferences();render();return;}
      const boardBy=event.target.closest('[data-dr-board-by]');if(boardBy){ui.boardBy=boardBy.dataset.drBoardBy;savePreferences();render();return;}
      const scheduleMode=event.target.closest('[data-dr-schedule-mode]');if(scheduleMode){ui.scheduleMode=scheduleMode.dataset.drScheduleMode;savePreferences();render();return;}
      const open=event.target.closest('[data-dr-open]');if(open){ui.selectedId=open.dataset.drOpen;render();return;}
      if(event.target.closest('button[data-dr-close-modal]')){closeSelectedRequest();return;}
      if(event.target.closest('#dr-clear')){Object.assign(ui,{q:'',status:'all',time:'year',timeStart:'',timeEnd:'',category:'all',department:'all',priority:'all'});render();return;}
      if(event.target.closest('#dr-export')){exportCurrentRows();return;}
      if(event.target.closest('#dr-category-manage')){openCategoryManager();return;}
      if(event.target.closest('[data-dr-category-close]')){closeCategoryManager();return;}
      if(event.target.closest('#dr-category-add')){addCategory();return;}
      const deleteCategoryButton=event.target.closest('[data-dr-category-delete]');if(deleteCategoryButton){deleteCategory(deleteCategoryButton.closest('[data-dr-category-row]')?.dataset.drCategoryRow);return;}
      if(event.target.closest('#dr-category-save')){saveCategoryManager();return;}
      if(event.target.closest('#dr-calendar-prev')){shiftCalendarMonth(-1);return;}
      if(event.target.closest('#dr-calendar-next')){shiftCalendarMonth(1);return;}
      if(event.target.closest('#dr-refresh')){refreshRemote();return;}
      if(event.target.closest('#dr-add-request')){openIntake('manual');return;}
      if(event.target.closest('#dr-import-source')){openSourceImport();return;}
      if(event.target.closest('#dr-import-choose')||event.target.closest('#dr-import-reselect')){document.getElementById('dr-import-file')?.click();return;}
      if(event.target.closest('#dr-import-commit')){commitSourceImport();return;}
      if(event.target.closest('[data-dr-import-close]')){closeSourceImport();return;}
      if(event.target.closest('#dr-save-edit')){saveSelected();return;}
      if(event.target.closest('#dr-delete-request')){deleteSelected();return;}
      const file=event.target.closest('[data-dr-file]');if(file){downloadFile(file.dataset.drFile,file.dataset.drFileName);return;}
      if(event.target.matches('[data-dr-category-backdrop]')){closeCategoryManager();return;}
      if(event.target.matches('[data-dr-import-backdrop]')){closeSourceImport();return;}
      if(event.target.classList.contains('dr-modal-backdrop')){closeSelectedRequest();}
    });
    el.addEventListener('dragover',event=>{if(event.target.closest('#dr-import-drop')){event.preventDefault();event.target.closest('#dr-import-drop').classList.add('dragging');}});
    el.addEventListener('dragleave',event=>{event.target.closest('#dr-import-drop')?.classList.remove('dragging');});
    el.addEventListener('drop',event=>{const drop=event.target.closest('#dr-import-drop');if(!drop)return;event.preventDefault();drop.classList.remove('dragging');const file=event.dataTransfer?.files?.[0];if(file)readSourceFile(file);});
  }
  async function init(){bind();ensureLocal();if(cloudMode()&&!ui.remoteLoaded)await refreshRemote({quiet:true});render();}
  function activeRender(){if(!root())return;if(!ui.initialized)bind();render();}
  window.DashboardDesignRequests={init,render:activeRender,refresh:refreshRemote,seedRows,rows:()=>rows(),summary:(list=filtered())=>metrics(list),open:openRequest,openSourceImport,readSourceFile,parseDesignWorkbook,importSelectedRows,exportRows,importRows};
})();
