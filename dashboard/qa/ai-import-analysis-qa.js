const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const nodes=new Map(),storage=new Map();
function node(id){
  if(!nodes.has(id))nodes.set(id,{innerHTML:'',textContent:'',value:'',style:{},classList:{add(){},remove(){},toggle(){},contains(){return false;}},setAttribute(){},addEventListener(){}});
  return nodes.get(id);
}
const context=vm.createContext({console,URL,URLSearchParams,setInterval,clearInterval,
  setTimeout(){},clearTimeout(){},requestAnimationFrame:callback=>callback(),confirm:()=>true,
  localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},
  window:{addEventListener(){},DASHBOARD_CLOUD:true},
  document:{getElementById:node,querySelector:node,querySelectorAll:()=>[],addEventListener(){}}});
const run=script=>vm.runInContext(script,context);
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const app=read('dashboard-app.js');run(app.slice(0,app.lastIndexOf('\nload(); bind();')));
run(read('event-ai-import.js').replace('  bind();',''));
const importer=read('ai-import.js');
run(importer.slice(0,importer.indexOf("  ui.modules.addEventListener('click'"))+
  'window.testImport={work,parseTable,aiRows,makeRow,recalcAll,markBatchDuplicates,renderInspector,commitRows,saveDraft,restoreDraft,parseVisual,renderPdfImages,applyBatch,undoBatch,processSources};})();');
run(`toast=message=>window.lastNotice=message;renderAll=()=>{};persist=async()=>{};
  window.initialData={meta:{},channels:{tier1:[{id:'P',name:'市场'}],tier2:[{id:'T',name:'展会',tier1_id:'P'}],tier4:[]},
    activities:[],event_library:[],leads:[],customers:[{id:'C',name:'测试客户有限公司',short:'测试客户'}],revenues:[],
    exposure_channels:[{id:'E',name:'测试媒体',region:'国内'}],exposures:[]};
  state.data=clone(window.initialData);`);
const api=context.window.testImport;
let answer,calls=[];
context.window.eventAiImportTest.readConfig=()=>({baseUrl:'https://ai.invalid',apiKey:'fixture-only',model:'fixture',workbenchThreshold:.72});
context.window.eventAiImportTest.requestModelJson=async(_cfg,_url,build,parse)=>{
  calls.push(JSON.parse(build('fixture').body));
  return parse({choices:[{message:{content:JSON.stringify(typeof answer==='function'?answer(calls.at(-1)):answer)},finish_reason:'stop'}]});
};
const source=()=>({id:'SRC',name:'fixture.csv',kind:'csv',file:{text:async()=> '客户,2026-01,2026-02\n测试客户,100,0\n\n合计,100,0'}});
const record=(values,refs=[2])=>({source_rows:refs,values,confidence:.98,warnings:[],analysis_notes:['拆分月度金额'],evidence:['第2行，原始金额']});
function reset(module='revenue'){
  run('state.data=clone(window.initialData);clearAggCache();');
  Object.assign(api.work,{module,files:[],rows:[],busy:false,commitBusy:false,activeRowId:null,activeSourceId:null});calls=[];
}

(async()=>{
  reset();let file=source();
  answer={rows:[record({customer:'测试客户',month:'2026-01',amount:100}),record({customer:'测试客户',month:'2026-02',amount:0})],ignored:[{source_rows:[4],reason:'月度合计，避免重复'}]};
  const rows=await api.parseTable(file);
  assert.equal(calls.length,1,'普通表格也必须进入AI整理');
  assert.equal(file.coveredRows,2);assert.equal(file.totalRows,2);
  assert.equal(rows.length,2);assert.equal(rows[1].obj.amount,0);
  assert.equal(rows[0].fieldDiagnostics.month.reason,'AI分析整理，需结合来源依据核对');
  assert.equal(run('state.data.revenues.length'),0,'校对前不入库');
  assert.match(calls[0].messages[0].content,/绝不平均摊分/);
  assert.match(calls[0].messages[1].content,/"source_row":4/);
  api.work.files=[file];api.work.rows=rows;api.work.activeRowId=rows[0].id;
  rows[0].evidence=['<img src=x onerror=alert(1)>'];api.renderInspector();
  assert.match(node('ai-import-inspector').innerHTML,/AI引用依据/);
  assert.match(node('ai-import-inspector').innerHTML,/&lt;img/);
  assert.match(node('ai-import-inspector').innerHTML,/已忽略 1 项/);
  api.saveDraft();api.restoreDraft();assert.equal(api.work.files[0].ignored[0].rows[0],4);

  answer={rows:[record({customer:'测试客户',month:'2026-01',amount:100}),record({customer:'测试客户',month:'2026-02',amount:0})]};
  await assert.rejects(api.parseTable(source()),/来源核对不完整/,'多条输出不能掩盖漏行');
  answer={rows:[record({customer:'测试客户'},[99])]};await assert.rejects(api.parseTable(source()),/来源行号无效/);
  answer={rows:[record({customer:'测试客户'})],ignored:[{source_rows:[2,4],reason:'合计'}]};await assert.rejects(api.parseTable(source()),/冲突/);
  answer={rows:[],ignored:[{source_rows:[2,4],reason:'仅汇总，不含月度明细'}]};
  file=source();assert.equal((await api.parseTable(file)).length,0);api.work.files=[file];api.work.activeSourceId=file.id;api.work.activeRowId=null;api.renderInspector();assert.match(node('ai-import-inspector').innerHTML,/仅汇总/);

  for(const [module,values,header] of [
    ['activity',{name:'测试展会',start_date:'2026-09-01'},'活动名称,开始日期'],
    ['lead',{date:'2026-09-01',company:'测试公司',phone:'13800138000',customer_profile:'家具卖家'},'日期,公司'],
    ['exposure',{date:'2026-09-01',region:'国内',channel:'测试媒体',reads:123,visitors:7,title:'测试内容'},'日期,媒体渠道']]){
    reset(module);answer={rows:[record(values)]};file={...source(),file:{text:async()=>header+'\n测试,2026-09-01'}};
    const candidates=await api.parseTable(file);assert.equal(candidates.length,1);assert.equal(calls.length,1);assert.equal(candidates[0].error,'');
    assert.match(calls[0].messages[0].content,new RegExp(Object.keys(values)[0]));
    if(module==='exposure')assert.equal(candidates[0].obj.visitors,7);
  }

  reset();answer=request=>{
    const input=JSON.parse(request.messages[1].content.split('原始资料：\n')[1]);
    return{rows:input.rows.map(row=>record({customer:'测试客户',month:'2026-01',amount:1},[row.source_row]))};
  };
  file={...source(),file:{text:async()=> '客户,金额\n'+Array.from({length:35},()=> '测试客户,1').join('\n')}};
  assert.equal((await api.parseTable(file)).length,35);assert.equal(calls.length,2);assert.equal(file.coveredRows,35);
  const fullAnswer=answer;calls=[];answer=request=>calls.length===2?{rows:[]}:fullAnswer(request);
  api.work.files=[file];await api.processSources([file]);assert.equal(api.work.rows.length,0,'同一文件后续批次失败时不保留部分结果');assert.equal(file.status,'error');
  answer=fullAnswer;file={...source(),file:{text:async()=> '测试客户,2026-01,12'}};
  const headerless=await api.parseTable(file);assert.equal(headerless[0].sourceRow,1,'无表头不丢首行');
  await assert.rejects(api.aiRows(file,{text:'x'.repeat(120001)}),/未截断/);

  reset();file=source();
  const make=(amount,month='2026-01')=>api.makeRow(file,{customer:'测试客户',month,amount},2,{aiSource:true,confidence:.99,evidence:['原文']});
  api.work.rows=[make(100),make(20)];api.recalcAll();assert.equal(api.work.rows[1].duplicateAction,'skip');
  api.work.rows[1].duplicateAction='merge';api.recalcAll();assert.equal(api.work.rows[1].duplicateAction,'merge','重新校验保留明确的重复处理选择');
  await api.commitRows();assert.equal(run('state.data.revenues[0].amount'),120);
  assert.equal(api.work.commitBusy,false);

  reset();api.work.rows=[make(1e306),make(1e306)];api.work.rows[1].duplicateAction='merge';
  await api.commitRows();assert.equal(run('state.data.revenues.length'),0,'AI同月合并溢出撤销整批，不能转成零金额');
  assert.equal(api.work.commitBusy,false);

  for(const failure of ['commit','normalize','persist']){
    reset();api.work.rows=[make(42)];
    run('window.originalCommit=IMPORT_REGISTRY.revenue.commit;window.originalNormalize=normalizeData;window.originalPersist=persist;');
    if(failure==='commit')run('IMPORT_REGISTRY.revenue.commit=rows=>{window.originalCommit(rows);throw new Error("commit failed");};');
    if(failure==='normalize')run('normalizeData=()=>{throw new Error("normalize failed");};');
    if(failure==='persist')run('persist=async()=>{throw new Error("save failed");};');
    await api.commitRows();assert.equal(run('state.data.revenues.length'),0,failure+'回滚');assert.equal(api.work.commitBusy,false);
    run('IMPORT_REGISTRY.revenue.commit=window.originalCommit;normalizeData=window.originalNormalize;persist=window.originalPersist;');
  }
  reset();api.work.rows=[make(42)];run(`state.data.revenues.push({customer:'C',month:'2026-01',amount:9});`);
  await api.commitRows();assert.equal(run('state.data.revenues[0].amount'),9,'提交前识别新增的已有记录冲突');
  assert.match(make('abc').error,/金额/);assert.match(make(2,'2026-13').error,/月份/);
  for(const blank of ['', '   '])assert.match(make(blank).error,/金额/,'AI整理后的空金额仍不可入库');
  assert.match(make('Infinity').error,/金额/);assert.match(make('1e308').error,/金额/);
  assert.match(api.makeRow(file,{customer:'测试客户',month:'',amount:500},2).error,/月份/);
  assert.equal(api.makeRow(file,{customer:'测试客户有限公司',month:'2026-01',amount:500},2).error,'','客户全称匹配简称');

  reset();api.work.rows=[make(5,'')];node('ai-import-batch-field').value='month';node('ai-import-batch-input').value='2026-03';
  api.applyBatch();assert.equal(api.work.rows[0].error,'');api.undoBatch();assert.match(api.work.rows[0].error,/月份/);

  reset('activity');
  api.work.rows=[api.makeRow(source(),{name:'更新测试展会',start_date:'2026-09-01',venue:'旧场馆',tier1:'市场',tier2:'展会',target:10,cost_exh:99},2)];
  await api.commitRows();assert.equal(api.work.lastImported,1);
  run(`state.data.event_library[0].status='已报名';state.data.event_library[0].tasks=[{id:'task',title:'已有任务'}];state.data.activities[0].leads_actual=8;`);
  api.work.rows=[api.makeRow(source(),{name:'更新测试展会',start_date:'2026-09-01',venue:'新场馆'},2)];
  assert.equal(api.work.rows[0].duplicate.type,'existing');api.work.rows[0].duplicateAction='update';
  await api.commitRows();assert.equal(api.work.lastImported,1,'更新活动也应计入成功数量');assert.equal(run('state.data.event_library[0].venue'),'新场馆');
  assert.equal(run('state.data.activities.length'),1);assert.equal(run('state.data.activities[0].cost_exhibition'),99);assert.equal(run('state.data.activities[0].leads_actual'),8);
  assert.equal(run('state.data.event_library[0].status'),'已报名');assert.equal(run('state.data.event_library[0].tasks[0].title'),'已有任务');

  reset();let rendered=0;
  context.document.createElement=()=>({getContext:()=>({}),toDataURL:()=> 'data:image/jpeg;base64,fixture'});
  context.window.pdfjsLib={getDocument:()=>({promise:Promise.resolve({numPages:8,getPage:async()=>({getViewport:()=>({width:1,height:1}),render:()=>{rendered++;return{promise:Promise.resolve()};}})})})};
  const pdf={arrayBuffer:async()=>new ArrayBuffer(0)};
  assert.equal((await api.renderPdfImages(pdf)).length,8);assert.equal(rendered,8,'超过6页不丢页');
  context.window.pdfjsLib.getDocument=()=>({promise:Promise.resolve({numPages:31})});await assert.rejects(api.renderPdfImages(pdf),/不超过 30 页/);
  context.window.eventAiImportTest.extractPdf=async()=>({text:'客户月度资料'});
  context.window.eventAiImportTest.requestModelJson=async()=>{throw new Error('AI failed');};
  await assert.rejects(api.parseVisual({kind:'pdf',name:'fixture.pdf',file:pdf}),/AI failed/,'AI失败不伪装成PDF文字提取失败');
  console.log('PASS: four module analysis, source coverage, split/ignored rows, evidence escaping, drafts, duplicates, edits, atomic commit and PDF completeness');
})().catch(error=>{console.error(error);process.exitCode=1;});
