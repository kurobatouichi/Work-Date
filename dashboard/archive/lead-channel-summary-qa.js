const fs=require('fs');
const path=require('path');
const {chromium}=require('./qa-browser');
const {VERSION_SELECTOR,assertVersionMatchesSource}=require('./qa-contract');

function assert(condition,message){if(!condition)throw new Error(message);}

(async()=>{
  const pagePath=path.resolve(__dirname,'..','index.html');
  const url=`file://${pagePath}#view=entry-lead`;
  const output=path.join(__dirname,'lead-channel-summary');
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  const results=[];
  for(const viewport of [
    {name:'reference',width:1536,height:1024},
    {name:'desktop',width:1117,height:837},
    {name:'compact',width:782,height:837},
    {name:'mobile',width:390,height:844}
  ]){
    const page=await browser.newPage({viewport:{width:viewport.width,height:viewport.height}});
    const errors=[];
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
    await page.goto(url);
    await page.waitForFunction(()=>typeof state!=='undefined'&&!!state.data&&typeof renderAll==='function');
    await page.evaluate(()=>{
      if((state.data.leads||[]).length) return;
      const counts=[46,28,19,12,7],tier1=state.data.channels.tier1.filter(row=>row.active!==false).slice(0,5);
      state.data.leads=tier1.flatMap((channel,channelIndex)=>{
        const tier2=state.data.channels.tier2.find(row=>row.tier1_id===channel.id);
        return Array.from({length:counts[channelIndex]||0},(_,index)=>{
          const status=index%9===0?'converted':index%5===0?'opportunity':index%3===0?'valid':'new';
          const day=String(28-Math.min(24,index%25)).padStart(2,'0');
          return{id:`QA-LS-${channelIndex}-${index}`,date:`2026-06-${day}`,tier2_id:tier2?.id||'',company:`${channel.name}线索${index+1}`,status,level:['A','B','C'][index%3],owner:index%4===0?'吴涛':'市场部',is_opportunity:['opportunity','converted'].includes(status),customer_id:status==='converted'?`QA-C-${channelIndex}-${index}`:''};
        });
      });
      state.filters.rangeMode='all';
      state.listUi.leadSummary={...defaultListUi().leadSummary,rangeMode:'follow'};
      renderAll();
    });
    await page.waitForSelector('#lead-summary-table tbody tr');
    await page.waitForTimeout(180);
    const initial=await page.evaluate(versionSelector=>{
      const section=document.getElementById('view-entry-lead'),summary=leadSummaryRows();
      const rows=[...document.querySelectorAll('#lead-summary-table tbody tr[data-lead-summary-drilldown]')];
      const total=summary.groups.reduce((sum,row)=>sum+row.total,0);
      const wrap=document.querySelector('.lead-summary-table-scroll');
      return{
        version:document.querySelector(versionSelector)?.textContent.trim(),
        mode:section?.dataset.entryWorkspaceMode,
        labels:[...section.querySelectorAll('[data-entry-view-mode]')].map(node=>node.textContent.trim()),
        summaryVisible:!!section.querySelector('[data-entry-workspace-panel="summary"]')?.offsetParent,
        detailVisible:!!section.querySelector('[data-entry-workspace-panel="list"]')?.offsetParent,
        leadCount:summary.leads.length,
        total,
        sourceCount:(state.data.leads||[]).length,
        groupCount:summary.groups.length,
        renderedRows:rows.length,
        countText:document.getElementById('lead-summary-count')?.textContent.trim(),
        overflow:document.documentElement.scrollWidth-innerWidth,
        internalScroll:wrap ? wrap.scrollWidth-wrap.clientWidth : 0,
        hasExport:!!document.querySelector('[data-export-table="lead-summary-table"]'),
        firstId:summary.groups.find(row=>row.total>0&&row.id!=='__unclassified')?.id||''
      };
    },VERSION_SELECTOR);
    assertVersionMatchesSource(initial.version,pagePath,`${viewport.name} 版本号`);
    assert(initial.mode==='summary'&&initial.summaryVisible&&!initial.detailVisible,`${viewport.name}: 渠道汇总没有成为默认视图 ${JSON.stringify(initial)}`);
    assert(initial.labels.join('|')==='渠道汇总|线索明细|录入线索',`${viewport.name}: 三模式命名或顺序错误 ${initial.labels.join('|')}`);
    assert(initial.leadCount===initial.sourceCount&&initial.total===initial.leadCount,`${viewport.name}: 汇总与逐条线索池没有对齐 ${JSON.stringify(initial)}`);
    assert(initial.groupCount===initial.renderedRows&&initial.countText.includes(`${initial.leadCount} 条线索`)&&initial.hasExport,`${viewport.name}: 汇总渲染不完整 ${JSON.stringify(initial)}`);
    assert(initial.overflow<=1,`${viewport.name}: 页面产生横向溢出 ${initial.overflow}px`);
    if(viewport.name==='reference'){
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.screenshot({path:path.join(output,'reference-implementation.png'),fullPage:false});
    }
    if(viewport.name==='desktop'&&initial.firstId){
      await page.locator(`[data-lead-summary-open="${initial.firstId}"]`).click();
      await page.waitForTimeout(80);
      const drill=await page.evaluate(id=>({
        mode:document.getElementById('view-entry-lead')?.dataset.entryWorkspaceMode,
        tier1:state.listUi.lead.tier1,
        rangeMode:state.listUi.lead.rangeMode,
        owner:state.listUi.lead.owner,
        count:document.getElementById('lead-count')?.textContent.trim(),
        detailVisible:!!document.querySelector('[data-entry-workspace-panel="list"]')?.offsetParent,
        detailHidden:document.querySelector('[data-entry-workspace-panel="list"]')?.hidden,
        detailDisplay:getComputedStyle(document.querySelector('[data-entry-workspace-panel="list"]')).display,
        sectionActive:document.getElementById('view-entry-lead')?.classList.contains('active')
      }),initial.firstId);
      assert(drill.mode==='list'&&!drill.detailHidden&&drill.detailDisplay!=='none'&&drill.tier1===initial.firstId,`渠道钻取没有带筛选进入明细 ${JSON.stringify(drill)}`);
      await page.click('#view-entry-lead [data-entry-view-mode="summary"]');
      assert(await page.locator('#view-entry-lead').evaluate(node=>node.dataset.entryWorkspaceMode==='summary'),'无法返回渠道汇总');
    }
    assert(!errors.length,`${viewport.name}: 浏览器错误 ${errors.join(' | ')}`);
    results.push({viewport:viewport.name,initial});
    await page.close();
  }
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({url,results},null,2));
  await browser.close();
  console.log(JSON.stringify({ok:true,report:path.join(output,'report.json'),screenshots:['reference-implementation.png']},null,2));
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
