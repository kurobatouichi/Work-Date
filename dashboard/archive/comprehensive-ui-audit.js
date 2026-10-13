const path = require('path');
const fs = require('fs');
const {pathToFileURL} = require('url');
const {chromium} = require('./qa-browser');

const root = path.resolve(__dirname, '..');
const url = process.env.DASHBOARD_URL || pathToFileURL(path.join(root, 'index.html')).href;
const outputDir = path.join(__dirname, 'comprehensive-ui-audit');
const views = ['dash','eventlib','design-requests','entry-act','entry-lead','entry-cust','entry-rev','entry-exp','channels','region'];
const viewports = [
  {name:'desktop',width:1440,height:1000},
  {name:'tablet',width:900,height:1000},
  {name:'mobile',width:390,height:844}
];

function assert(condition, message){
  if(!condition) throw new Error(message);
}

async function openView(page,view){
  await page.evaluate(next=>showView(next),view);
  if(view==='region')await page.waitForFunction(()=>window.DashboardResources?.status('region').status==='ready'&&window.regionDashboardTest);
}

(async()=>{
  fs.mkdirSync(outputDir,{recursive:true});
  const browser = await chromium.launch();
  const report={url,viewports:[],errors:[]};

  for(const viewport of viewports){
    const page = await browser.newPage({viewport:{width:viewport.width,height:viewport.height}});
    const runtimeErrors=[];
    page.on('pageerror',error=>runtimeErrors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')runtimeErrors.push(message.text());});
    await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.clear();sessionStorage.clear();});
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
    await page.waitForFunction(()=>document.querySelectorAll('#kpis .kpi').length>0,{timeout:60000});
    await page.evaluate(()=>showView('dash'));
    await page.waitForSelector('#kpis .kpi',{state:'visible',timeout:60000});
    const viewportResult={name:viewport.name,width:viewport.width,height:viewport.height,views:[],runtimeErrors};

    for(const view of views){
      await openView(page,view);
      await page.waitForTimeout(280);
      const result=await page.evaluate(view=>{
        const active=document.querySelector(`#view-${view}`);
        const visible=el=>{
          if(!el||!el.isConnected)return false;
          const style=getComputedStyle(el),rect=el.getBoundingClientRect();
          return style.display!=='none'&&style.visibility!=='hidden'&&Number(style.opacity)>0&&rect.width>0&&rect.height>0;
        };
        const textName=el=>{
          const id=el.id,explicit=id?document.querySelector(`label[for="${CSS.escape(id)}"]`):null;
          const wrapping=el.closest('label'),fieldLabel=el.closest('.fld')?.querySelector(':scope>label');
          return String(el.getAttribute('aria-label')||el.getAttribute('title')||explicit?.textContent||wrapping?.textContent||fieldLabel?.textContent||el.textContent||'').trim();
        };
        const controls=[...active.querySelectorAll('input:not([type="hidden"]),select,textarea,button,a[href],[role="button"],[tabindex="0"]')].filter(visible);
        const unnamed=controls.filter(el=>!textName(el)).map(el=>({tag:el.tagName,id:el.id||'',className:String(el.className||'').slice(0,80)}));
        const hasExpandedTarget=el=>{if(!el.matches('input[type="checkbox"],input[type="radio"]'))return false;const label=el.closest('label')||document.querySelector(`label[for="${CSS.escape(el.id||'__none__')}"]`);if(!label)return false;const rect=label.getBoundingClientRect();return rect.width>=40&&rect.height>=28;};
        const smallControls=controls.filter(el=>!hasExpandedTarget(el)&&!el.closest('.leaflet-control-attribution')).map(el=>{const r=el.getBoundingClientRect();return {name:textName(el).slice(0,40),tag:el.tagName,id:el.id||'',width:Math.round(r.width),height:Math.round(r.height)};}).filter(x=>x.width<28||x.height<28);
        const textNodes=[...active.querySelectorAll('h1,h2,h3,h4,p,span,label,small,b,strong,button,a,th,td,option,summary')].filter(el=>visible(el)&&String(el.textContent||'').trim());
        const fontRows=textNodes.map(el=>({size:parseFloat(getComputedStyle(el).fontSize)||0,text:String(el.textContent||'').trim().replace(/\s+/g,' ').slice(0,55),tag:el.tagName,className:String(el.className||'').slice(0,80)}));
        const tinyText=fontRows.filter(x=>x.size<10&&!/deerflow|version-badge|rank-badge|leaflet-control-attribution/.test(x.className));
        const all=[...active.querySelectorAll('*')].filter(visible);
        const hasScrollContainer=el=>{let node=el.parentElement;while(node&&node!==active){const style=getComputedStyle(node);if(['auto','scroll','hidden','clip'].includes(style.overflowX))return true;node=node.parentElement;}return false;};
        const clipped=all.map(el=>{const r=el.getBoundingClientRect();return {el,r,overflowX:getComputedStyle(el).overflowX};}).filter(x=>x.r.right>innerWidth+1&&x.overflowX==='visible'&&!hasScrollContainer(x.el)).slice(0,20).map(x=>({tag:x.el.tagName,id:x.el.id||'',className:String(x.el.className||'').slice(0,80),right:Math.round(x.r.right)}));
        const fixed=[...document.querySelectorAll('body *')].filter(el=>visible(el)&&getComputedStyle(el).position==='fixed'&&el!==document.querySelector('body>header'));
        const fields=[...active.querySelectorAll('input:not([type="hidden"]),select,textarea')].filter(visible);
        const obstructed=[];
        fields.forEach(field=>{const a=field.getBoundingClientRect();fixed.forEach(layer=>{if(layer===field||layer.contains(field)||field.contains(layer))return;const b=layer.getBoundingClientRect(),overlap=Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));if(overlap>Math.min(a.width*a.height*.25,400))obstructed.push({field:field.id||field.name||field.tagName,layer:layer.id||String(layer.className||'').slice(0,60)});});});
        return {
          view,
          title:active.querySelector(':scope>.apple-section-hero h2,:scope>.apple-view-heading h2,:scope>.geo-head h2,:scope>.eventlib-head h2')?.textContent?.trim()||'',
          nav:document.querySelector(`#tabbar [data-view="${view}"]`)?.textContent?.trim()||'',
          documentWidth:document.documentElement.scrollWidth,
          viewportWidth:innerWidth,
          unnamed,
          smallControls:smallControls.slice(0,30),
          tinyTextCount:tinyText.length,
          tinyText:tinyText.sort((a,b)=>a.size-b.size).slice(0,30),
          minFont:fontRows.length?Math.min(...fontRows.map(x=>x.size)):null,
          clipped,
          obstructed:[...new Map(obstructed.map(x=>[`${x.field}|${x.layer}`,x])).values()],
          controlCount:controls.length
        };
      },view);
      viewportResult.views.push(result);
      await page.screenshot({path:path.join(outputDir,`${viewport.name}-${view}.png`),fullPage:false});
    }
    report.viewports.push(viewportResult);
    await page.close();
  }

  await browser.close();
  fs.writeFileSync(path.join(outputDir,'report.json'),JSON.stringify(report,null,2));
  const failures=[];
  report.viewports.forEach(viewport=>{
    if(viewport.runtimeErrors.length)failures.push(`${viewport.name}: ${viewport.runtimeErrors.join(' | ')}`);
    viewport.views.forEach(view=>{
      if(view.documentWidth>view.viewportWidth+1)failures.push(`${viewport.name}/${view.view}: 页面横向溢出 ${view.documentWidth-view.viewportWidth}px`);
      if(view.unnamed.length)failures.push(`${viewport.name}/${view.view}: ${view.unnamed.length} 个可见控件缺少可访问名称`);
      if(view.clipped.length)failures.push(`${viewport.name}/${view.view}: ${view.clipped.length} 个元素越过视口`);
      if(view.obstructed.length)failures.push(`${viewport.name}/${view.view}: ${view.obstructed.length} 个表单控件被固定层遮挡`);
    });
  });
  console.log(JSON.stringify({ok:failures.length===0,failures,summary:report.viewports.map(v=>({viewport:v.name,views:v.views.map(x=>({view:x.view,title:x.title,nav:x.nav,minFont:x.minFont,tinyText:x.tinyTextCount,smallControls:x.smallControls.length,unnamed:x.unnamed.length,clipped:x.clipped.length,obstructed:x.obstructed.length}))}))},null,2));
  assert(!failures.length,failures.join('\n'));
})().catch(error=>{
  console.error(error);
  process.exit(1);
});
