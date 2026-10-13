const fs=require('fs');
const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const {VERSION_SELECTOR,assertSourcesShareVersion,assertVersionMatchesSource}=require('./qa-contract');

const workspace=path.resolve(__dirname,'../..');
const localPagePath=path.join(workspace,'dashboard/index.html');
const cloudPagePath=path.join(workspace,'market-cloud/index.html');
const localUrl=pathToFileURL(localPagePath).href+'#view=entry-lead';
const cloudUrl=pathToFileURL(cloudPagePath).href+'#view=entry-lead';
const output=path.join(__dirname,'cloud-lead-form-parity');
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

async function mockCloud(page){
  await page.addInitScript(()=>{
    localStorage.setItem('marketing-dashboard-cloud-session-v1',JSON.stringify({
      access_token:'qa-access-token',refresh_token:'qa-refresh-token',expires_at:Math.floor(Date.now()/1000)+3600,
      user:{id:'qa-editor',email:'qa-editor@example.com'}
    }));
  });
  await page.route('https://qa-example.supabase.co/**',async route=>{
    const request=route.request(),url=request.url(),method=request.method();
    if(url.includes('/rpc/dashboard_current_access'))return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({role:'editor',display_name:'QA编辑',permissions:['view','edit_dashboard','review_design','create_design']})});
    if(url.includes('/dashboard_state')&&method==='GET')return route.fulfill({status:200,contentType:'application/json',body:'[]'});
    if(url.includes('/dashboard_state')&&method==='POST'){
      const payload=request.postDataJSON();
      return route.fulfill({status:201,contentType:'application/json',body:JSON.stringify([{data:payload.data,updated_at:'2026-08-05T10:00:00.000Z'}])});
    }
    if(url.includes('/dashboard_state')&&method==='PATCH')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify([{updated_at:'2026-08-05T10:00:01.000Z'}])});
    return route.fulfill({status:200,contentType:'application/json',body:'[]'});
  });
}

async function inspect(page,{cloud,viewport}){
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.setItem('dashboard-theme','light');});
  if(cloud)await mockCloud(page);
  await page.goto(cloud?cloudUrl:localUrl,{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForFunction(()=>document.querySelector('#view-entry-lead')?.dataset.entryWorkspaceReady==='true',{timeout:60000});
  if(cloud)await page.waitForFunction(()=>!document.getElementById('cloud-auth')?.classList.contains('show'),{timeout:60000});
  await page.evaluate(()=>showView('entry-lead'));
  await page.waitForSelector('#view-entry-lead [data-entry-workspace-panel="editor"] .entry-form-tabs [data-entry-form-tab]',{state:'attached'});
  await page.waitForSelector('#view-entry-lead.active [data-entry-view-mode="editor"]',{state:'visible'});
  await page.click('#view-entry-lead [data-entry-view-mode="editor"]');
  await page.waitForSelector('#view-entry-lead [data-entry-workspace-panel="editor"]:not([hidden])');
  await page.waitForTimeout(120);
  const result=await page.evaluate(versionSelector=>{
    const section=document.getElementById('view-entry-lead'),editor=section.querySelector('[data-entry-workspace-panel="editor"]'),tabs=editor.querySelector('.entry-form-tabs'),actions=editor.querySelector('.formactions'),box=node=>{const rect=node?.getBoundingClientRect();return rect?{x:rect.x,y:rect.y,width:rect.width,height:rect.height,right:rect.right,bottom:rect.bottom}:null;};
    const countryDefault=document.getElementById('l-location-country')?.value||'';document.getElementById('l-location-country').value='美国';clearLeadForm();const countryAfterClear=document.getElementById('l-location-country')?.value||'';
    const tempLead={id:'QA-COUNTRY-KEEP',date:'2026-08-01',year:2026,activity_code:'',tier2_id:null,company:'QA编辑保留国家',location_country:'美国',type:'货代同行',level:'B',status:'new',demand_tags:[],demand_countries:[],demand_continents:[]};state.data.leads=state.data.leads||[];state.data.leads.push(tempLead);editLead(tempLead.id);const countryWhileEditing=document.getElementById('l-location-country')?.value||'';state.data.leads=state.data.leads.filter(row=>row.id!==tempLead.id);clearLeadForm();
    const tabRows=[...tabs.querySelectorAll('[data-entry-form-tab]')].map(button=>({
      id:button.dataset.entryFormTab,label:button.querySelector('.entry-form-tab-label')?.textContent.trim(),note:button.querySelector('.entry-form-tab-note')?.textContent.trim(),selected:button.getAttribute('aria-selected')
    }));
    const panels=[...editor.querySelectorAll('[data-entry-form-panel]')].map(panel=>({
      id:panel.dataset.entryFormPanel,hidden:panel.hidden,fields:[...panel.querySelectorAll(':scope>.fld')].map(field=>field.querySelector('label')?.textContent.trim()||field.id).filter(Boolean)
    }));
    const style=getComputedStyle(editor),tabsStyle=getComputedStyle(tabs),actionsStyle=getComputedStyle(actions);
    return{
      version:document.querySelector(versionSelector)?.textContent.trim(),cloud:window.DASHBOARD_CLOUD===true,role:document.body.dataset.cloudRole||'',mode:section.dataset.entryWorkspaceMode,country:{default:countryDefault,afterClear:countryAfterClear,whileEditing:countryWhileEditing},
      viewModes:[...section.querySelectorAll('[data-entry-view-mode]')].map(button=>button.textContent.trim()),title:editor.querySelector(':scope>.hd')?.childNodes[0]?.textContent.trim(),
      tabs:tabRows,panels,activePanels:panels.filter(panel=>!panel.hidden).map(panel=>panel.id),
      actions:[...actions.querySelectorAll('button')].map(button=>button.textContent.trim()),importLabel:actions.querySelector('.tool-kicker')?.textContent.trim(),
      structure:{editor:box(editor),tabs:box(tabs),actions:box(actions),borderRadius:style.borderRadius,tabsDisplay:tabsStyle.display,actionsDisplay:actionsStyle.display},
      overflow:document.documentElement.scrollWidth-innerWidth,editorOverflow:editor.scrollWidth-editor.clientWidth,
      unnamed:[...editor.querySelectorAll('input,select,textarea,button')].filter(node=>{const rect=node.getBoundingClientRect(),computed=getComputedStyle(node);if(computed.display==='none'||rect.width===0||rect.height===0)return false;return !String(node.getAttribute('aria-label')||node.closest('label')?.textContent||node.closest('.fld')?.querySelector('label')?.textContent||node.textContent||'').trim();}).length
    };
  },VERSION_SELECTOR);
  assert(!errors.length,`${viewport.name} ${cloud?'云端':'本地'}页面错误：${errors.join(' | ')}`);
  return result;
}

(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch(),report=[];
  const version=assertSourcesShareVersion([localPagePath,cloudPagePath]);
  for(const viewport of [{name:'desktop',width:1117,height:837},{name:'compact',width:782,height:837},{name:'mobile',width:390,height:844}]){
    const localPage=await browser.newPage({viewport}),cloudPage=await browser.newPage({viewport});
    const local=await inspect(localPage,{cloud:false,viewport}),cloud=await inspect(cloudPage,{cloud:true,viewport});
    const normalize=value=>JSON.stringify(value);
    assertVersionMatchesSource(local.version,localPagePath,`${viewport.name} 本地版本号`);
    assertVersionMatchesSource(cloud.version,cloudPagePath,`${viewport.name} 云端版本号`);
    assert(!local.cloud&&cloud.cloud&&cloud.role==='editor',`${viewport.name}: 云端模拟登录或编辑权限未生效`);
    assert(local.mode==='editor'&&cloud.mode==='editor'&&local.title==='新增 / 编辑 线索'&&cloud.title===local.title,`${viewport.name}: 录入线索工作区未正确打开`);
    assert(local.country.default==='中国'&&cloud.country.default==='中国'&&local.country.afterClear==='中国'&&cloud.country.afterClear==='中国',`${viewport.name}: 新增或清空线索后的默认国家不是中国`);
    assert(local.country.whileEditing==='美国'&&cloud.country.whileEditing==='美国',`${viewport.name}: 编辑已有线索时国家被默认值覆盖 ${JSON.stringify({local:local.country,cloud:cloud.country})}`);
    assert(normalize(cloud.viewModes)===normalize(local.viewModes)&&normalize(cloud.tabs)===normalize(local.tabs)&&normalize(cloud.panels)===normalize(local.panels),`${viewport.name}: 云端线索表单分段结构与本地不一致`);
    assert(normalize(cloud.actions)===normalize(local.actions)&&cloud.importLabel===local.importLabel,`${viewport.name}: 云端线索保存或导入操作区与本地不一致`);
    assert(cloud.tabs.length===3&&cloud.tabs.map(tab=>tab.label).join('|')==='来源归属|客户资料|需求跟进'&&cloud.activePanels.join('|')==='source',`${viewport.name}: 云端三段表单结构错误`);
    assert(cloud.actions.join('|')==='保存线索|清空表单|模板|AI智能导入'&&cloud.importLabel==='导入工具',`${viewport.name}: 云端表单操作入口不完整`);
    assert(local.overflow<=1&&cloud.overflow<=1&&local.editorOverflow<=1&&cloud.editorOverflow<=1&&!local.unnamed&&!cloud.unnamed,`${viewport.name}: 表单溢出或可访问名称错误 ${JSON.stringify({local:{overflow:local.overflow,editorOverflow:local.editorOverflow,unnamed:local.unnamed},cloud:{overflow:cloud.overflow,editorOverflow:cloud.editorOverflow,unnamed:cloud.unnamed}})}`);
    assert(Math.abs(local.structure.editor.width-cloud.structure.editor.width)<=3&&Math.abs(local.structure.tabs.width-cloud.structure.tabs.width)<=3&&local.structure.tabsDisplay===cloud.structure.tabsDisplay&&local.structure.actionsDisplay===cloud.structure.actionsDisplay,`${viewport.name}: 云端表单版式尺寸与本地不一致 ${JSON.stringify({local:local.structure,cloud:cloud.structure})}`);
    if(viewport.name==='desktop'){
      await localPage.screenshot({path:path.join(output,'local-desktop.png'),fullPage:false});
      await cloudPage.screenshot({path:path.join(output,'cloud-desktop.png'),fullPage:false});
    }
    report.push({viewport:viewport.name,local,cloud});
    await localPage.close();await cloudPage.close();
  }
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({ok:true,version,report},null,2));
  await browser.close();
  console.log(JSON.stringify({ok:true,report:path.join(output,'report.json'),screenshots:['local-desktop.png','cloud-desktop.png']},null,2));
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
