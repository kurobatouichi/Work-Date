const assert=require('assert');
const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const metrics=require('../metrics-core');

(async()=>{
  assert.equal(metrics.dayDifference('2026-02-30','2026-03-04'),null);
  assert.equal(metrics.dayDifference('2024-02-29','2024-03-01'),1);
  assert.equal(metrics.revenueAttribution({customers:[{id:'bad',sign_date:'2026-02-30'}]}).missing_sign_date,1);
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1200,height:900}}),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{localStorage.clear();sessionStorage.clear();window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
    await page.route(/^https?:/,route=>route.abort());
    await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);
    await page.waitForSelector('#kpis .kpi');
    assert.equal(await page.locator('.dr-request-card').count(),0,'Hidden design cards rendered on homepage');
    await page.evaluate(()=>showView('projects'));
    assert.match(await page.locator('[data-pm-live-status]').innerText(),/本地保存/);
    await page.evaluate(()=>{
      window.DASHBOARD_CLOUD=true;
      window.__dashboardCloudRealtime={status:'offline'};
      window.dispatchEvent(new CustomEvent('dashboard:sync-status'));
    });
    assert.match(await page.locator('[data-pm-live-status]').innerText(),/已断开/);
    await page.evaluate(()=>{window.DASHBOARD_CLOUD=false;showView('design-requests');});
    await page.waitForSelector('.dr-request-card');
    const preservation=await page.evaluate(()=>{
      const card=document.querySelector('.dr-request-card');showView('dash');renderAll();
      return card.isConnected;
    });
    assert(preservation,'Hidden cards unnecessarily recreated');
    // Restore the full background path when switching from a body modal to a nested modal.
    await page.evaluate(()=>{
      const a=document.createElement('div');a.className='modal-mask show';a.id='qa-mask-a';
      a.innerHTML='<div role="dialog" aria-modal="true"><button>A</button></div>';document.body.append(a);
    });
    await page.waitForFunction(()=>document.querySelector('main').inert);
    await page.evaluate(()=>{
      document.getElementById('qa-mask-a').remove();
      const b=document.createElement('div');b.className='modal-mask show';b.id='qa-mask-b';
      b.innerHTML='<div role="dialog" aria-modal="true"><button id="qa-focus">B</button></div>';document.querySelector('.view.active').append(b);
    });
    await page.waitForFunction(()=>document.activeElement?.id==='qa-focus');
    assert.equal(await page.locator('#qa-focus').evaluate(node=>!!node.closest('[inert]')),false);
    await page.evaluate(()=>document.getElementById('qa-mask-b').remove());
    await page.waitForFunction(()=>!document.querySelector('main').inert);
    await page.close();

    const form=await browser.newPage();
    await form.route(/^https?:/,route=>route.abort());
    form.on('pageerror',error=>errors.push(error.message));
    await form.addInitScript(()=>{
      window.MARKET_SUPABASE_CONFIG={url:'https://qa.invalid',anonKey:'qa-only'};
      window.__submissions=0;
      window.fetch=async()=>{window.__submissions++;await new Promise(resolve=>window.__finish=resolve);return new Response(JSON.stringify({id:'qa-id',request_no:'QA-1',public_token:'qa'}));};
    });
    await form.goto(pathToFileURL(path.resolve(__dirname,'../public-design-request.html')).href);
    await form.evaluate(()=>{
      const section=document.querySelector('[data-project-fields]:not([hidden])');
      for(const el of document.querySelectorAll('[required]')){
        if(el.type==='radio')continue;
        if(el.tagName==='SELECT')el.selectedIndex=1;
        else el.value=el.type==='date'?'2026-10-01':'QA测试';
      }
      for(const el of section.querySelectorAll('[data-required]'))el.value='QA测试';
    });
    const file=name=>({name,mimeType:'text/plain',buffer:Buffer.from('QA')});
    await form.locator('#public-files').setInputFiles(Array.from({length:6},(_,i)=>file(`file-${i}.txt`)));
    assert.match(await form.locator('#public-error').innerText(),/最多选择 5/);
    await form.locator('#public-submit').click();assert.equal(await form.evaluate(()=>window.__submissions),0);
    await form.locator('#public-files').setInputFiles({name:'large.txt',mimeType:'text/plain',buffer:Buffer.alloc(5*1024*1024+1)});
    await form.locator('#public-submit').click();assert.match(await form.locator('#public-error').innerText(),/超过 5MB/);
    assert.equal(await form.evaluate(()=>window.__submissions),0);
    await form.locator('#public-files').setInputFiles(file('<img src=x onerror=alert(1)>.txt'));
    assert.equal(await form.locator('#public-file-list img').count(),0);
    assert.match(await form.locator('#public-file-list').innerText(),/<img/);
    await form.locator('#public-files').setInputFiles([]);
    await form.evaluate(()=>{const f=document.querySelector('form');f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
    assert.equal(await form.evaluate(()=>window.__submissions),1,'Double submit created two requests');
    await form.evaluate(()=>window.__finish());
    await form.waitForSelector('#public-success',{state:'visible'});
    assert.equal(await form.evaluate(()=>document.activeElement?.id),'public-success');
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({ok:true,checks:['invalid dates','lazy workspace rendering','sync status','nested modal focus','attachment count','attachment size','safe filenames','duplicate submission','success focus'],errors}));
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
