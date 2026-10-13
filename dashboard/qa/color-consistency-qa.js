const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{chromium}=require('./qa-browser');
const phase=process.env.COLOR_PHASE||'after',out=path.join(__dirname,'color-'+phase);fs.mkdirSync(out,{recursive:true});
const original=fs.readFileSync(path.join(__dirname,'operating-overview-qa.js'),'utf8'),start=original.indexOf('Object.assign(state.filters'),end=original.indexOf("clearAggCache();showView('dash');renderAll();",start)+"clearAggCache();showView('dash');renderAll();".length,fixture=original.slice(start,end);
const views=['dash','entry-exp','region','eventlib','projects','design-requests','entry-act','promotion','entry-lead','entry-cust','entry-rev','channels'];
const report={phase,productionWrites:false,fixtureHash:require('node:crypto').createHash('sha256').update(fixture).digest('hex'),samples:[],layouts:[],screenshots:[],errors:[],contrast:[]};
async function settle(page){await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));}
async function capture(page,name){await page.evaluate(()=>scrollTo(0,0));await settle(page);await page.screenshot({path:path.join(out,name+'.png')});report.screenshots.push(name+'.png');}
async function inspect(page,view,theme){const result=await page.evaluate(({view,theme})=>{
 const visible=e=>!!e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
 const selectors=['body','body>header','.apple-topbar','#tabbar button.active','.view.active .btn:not(.ghost):not(.danger)','.view.active .toolbtn','.view.active .pm-button.primary','.view.active .dr-hero-action.primary','.apple-chart stop','.view.active .pr-badge.good','.view.active input','.view.active select','.view.active .card','#kpis .kpi:first-child','#kpis .kpi:first-child .val','#kpis .kpi:first-child .sub','#seg-money button.active','#kpis [data-revenue-view].active','#operating-results','.apple-ai-card','.apple-chart-line','.apple-chart-area','.apple-chart-dot','.view.active table th','.view.active table td','.studio-view-switch button[aria-pressed=true]','.pr-tabs .active','.studio-status.good','.ui-group-nav .active'];
 const samples=selectors.flatMap(selector=>{const e=[...document.querySelectorAll(selector)].find(visible);if(!e)return [];const s=getComputedStyle(e);return [{view,theme,selector,text:e.textContent?.trim().slice(0,70),color:s.color,bg:s.backgroundColor,border:s.borderTopColor,fill:s.fill,stroke:s.stroke,outline:s.outlineColor}];});
 const ctx=document.createElement('canvas').getContext('2d');const parse=v=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=v;ctx.fillRect(0,0,1,1);const [r,g,b,a]=ctx.getImageData(0,0,1,1).data;return [r,g,b,a/255];};
 const lum=c=>c.slice(0,3).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;}).reduce((v,x,i)=>v+x*[.2126,.7152,.0722][i],0);
 const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
 const background=e=>{const layers=[];for(let n=e;n;n=n.parentElement)layers.unshift(parse(getComputedStyle(n).backgroundColor));let c=[255,255,255];for(const l of layers){const alpha=l[3]??1;c=c.map((v,i)=>l[i]*alpha+v*(1-alpha));}return c;};
 const seen=new Set(),checks=[];
 for(const e of document.querySelectorAll('.view.active :is(p,label,small,td,th,button,h2,h3,b,span),.ai-import-shell :is(p,label,small,button),.modal-mask.show :is(p,label,small,button),.hdr-actions.show :is(button,span)')){
  if(!visible(e)||!e.textContent.trim()||e.children.length||e.closest('svg')||e.matches(':disabled')||e.closest('[aria-hidden=true]')||e.closest('[inert]'))continue;
  const s=getComputedStyle(e),fg=parse(s.color),bg=background(e),size=parseFloat(s.fontSize),weight=+s.fontWeight,key=[s.color,bg.join(','),size,weight].join('|');if(seen.has(key))continue;seen.add(key);
  const actual=fg.slice(0,3).map((x,i)=>x*(fg[3]??1)+bg[i]*(1-(fg[3]??1))),threshold=size>=24||(size>=18.66&&weight>=700)?3:4.5;
  checks.push({view,theme,text:e.textContent.trim().slice(0,65),class:e.className,fg:s.color,bg:bg.map(Math.round),ratio:+contrast(actual,bg).toFixed(2),threshold});
 }
 return {samples,contrast:checks,overflow:document.documentElement.scrollWidth-innerWidth,duplicates:[...document.querySelectorAll('[id]')].filter((e,i,es)=>es.findIndex(x=>x.id===e.id)!==i).length};
 },{view,theme});report.samples.push(...result.samples);report.contrast.push(...result.contrast);report.layouts.push({view,theme,width:page.viewportSize().width,overflow:result.overflow,duplicates:result.duplicates});}
(async()=>{const browser=await chromium.launch();try{
const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});page.on('pageerror',e=>report.errors.push(e.message));await page.addInitScript(()=>{localStorage.clear();sessionStorage.clear();window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.setItem('dashboard-theme','light');});await page.goto('file://'+path.resolve(__dirname,'../index.html'));await page.waitForSelector('#kpis .kpi');await page.evaluate(fixture);
report.version=await page.locator('.apple-version-badge').innerText();
for(const theme of ['light','dark'])for(const width of phase==='before'?[1440,390]:[1440,1180,900,680,390]){
 await page.setViewportSize({width,height:1000});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
 for(const view of views){await page.evaluate(v=>{showView(v);if(v.startsWith('entry-'))setEntryWorkspaceMode(v,'list');renderAll();if(v==='promotion')DashboardPromotion.render();},view);await settle(page);await inspect(page,view,theme);if(width===1440||width===390)await capture(page,`${view}-${theme}-${width}`);}
 await page.evaluate(()=>{showView('promotion');DashboardPromotion.open('P1','schedule');});await settle(page);await inspect(page,'promotion-detail',theme);if(width===1440||width===390)await capture(page,`promotion-detail-${theme}-${width}`);
}

if(phase==='after'){
 report.semantics=[];
 for(const theme of ['light','dark']){
  await page.evaluate(t=>{document.documentElement.dataset.theme=t;showView('dash');renderAll();},theme);await settle(page);
  const meaning=await page.evaluate(()=>{const css=getComputedStyle(document.documentElement),kpi=document.querySelector('#kpis .kpi'),line=document.querySelector('.apple-chart-line'),stop=document.querySelector('.apple-chart stop'),ai=document.querySelector('.apple-ai-card');return {surface:css.getPropertyValue('--c-surface').trim(),primary:css.getPropertyValue('--c-primary').trim(),kpi:getComputedStyle(kpi).backgroundColor,ai:getComputedStyle(ai).backgroundColor,line:line?getComputedStyle(line).stroke:null,stop:stop?getComputedStyle(stop).stopColor:null};});
  assert.equal(meaning.line,meaning.stop);assert.equal(meaning.kpi,meaning.ai);report.semantics.push({theme,...meaning});
  const probe=await page.evaluate(()=>{const host=document.createElement('section');host.className='card';host.id='color-probe';host.innerHTML='<button class="btn">主操作</button><button class="toolbtn">次操作</button><button class="btn danger">危险操作</button><button class="btn" disabled>不可用</button><input aria-label="验收输入"><table><tbody><tr><td>验收行</td></tr></tbody></table>';document.querySelector('.view.active').append(host);return true;});
  await page.locator('#color-probe input').focus();await page.locator('#color-probe td').hover();
  report.controls=report.controls||[];report.controls.push(await page.evaluate(()=>{const host=document.getElementById('color-probe'),input=getComputedStyle(host.querySelector('input'));return {theme:document.documentElement.dataset.theme,border:input.borderTopColor,focus:input.outlineColor,background:input.backgroundColor,hover:getComputedStyle(host.querySelector('td')).backgroundColor,buttons:[...host.querySelectorAll('button')].map(e=>({class:e.className,disabled:e.disabled,bg:getComputedStyle(e).backgroundColor,color:getComputedStyle(e).color,opacity:getComputedStyle(e).opacity}))};}));
  await page.evaluate(()=>document.getElementById('color-probe').remove());
 }
}

// Overlay/selection samples on the same fixture, no network or saves.
for(const theme of ['light','dark']){await page.setViewportSize({width:1440,height:1000});await page.evaluate(t=>{document.documentElement.dataset.theme=t;showView('dash');renderAll();document.getElementById('ai-workbench-open').click();},theme);await page.waitForSelector('#ai-import-modal[aria-hidden=false]');await inspect(page,'ai-console',theme);await capture(page,`ai-console-${theme}-1440`);await page.evaluate(()=>document.getElementById('ai-import-close').click());await settle(page);
 await page.evaluate(()=>{showView('entry-lead');setEntryWorkspaceMode('entry-lead','list');renderAll();DashboardStudio.refresh();});await page.waitForSelector('#studio-lead-cards [data-studio-detail]');await page.locator('#studio-lead-cards [data-studio-detail]').first().click();await page.waitForSelector('#studio-detail-mask.show');await inspect(page,'detail-drawer',theme);await capture(page,`detail-drawer-${theme}-1440`);await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.getElementById('main-content').inert);}
if(phase==='after'){
 assert(report.layouts.every(x=>x.overflow<=1&&x.duplicates===0));assert.deepEqual(report.errors,[]);
 await page.evaluate(()=>{showView('dash');state.filters.tier1='T1';state.filters.tier2='T2';clearAggCache();renderAll();});await capture(page,'dash-filtered-light-1440');report.filtered=await page.evaluate(()=>({core:totalAgg(aggregateByTier2()),overview:DashboardOperating.snapshot().totals}));assert.equal(report.filtered.core.leads,report.filtered.overview.leads);
 await page.evaluate(()=>{for(const k of ['leads','customers','revenues','activities','exposures','promotion_deliveries','promotion_projects','promotion_contents','promotion_followups','event_library'])state.data[k]=[];clearAggCache();renderAll();});for(const theme of ['light','dark'])for(const width of [1440,1180,900,680,390]){await page.setViewportSize({width,height:1000});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await inspect(page,'dash-empty',theme);if(width===1440||width===390)await capture(page,`dash-empty-${theme}-${width}`);}
 }
report.ok=report.errors.length===0;report.contrastFailures=report.contrast.filter(x=>x.ratio<x.threshold);report.colors=[...new Set(report.samples.map(x=>x.bg))];
}finally{await browser.close();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));}console.log(JSON.stringify({phase,ok:report.ok,layouts:report.layouts.length,samples:report.samples.length,contrastFailures:report.contrastFailures?.length}));})().catch(e=>{console.error(e);process.exitCode=1;});
