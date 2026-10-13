const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const root=path.resolve(__dirname,'..');
const url=pathToFileURL(path.join(root,'public-design-request.html')).href;
const output=path.join(__dirname,'design-request-dynamic');
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

(async()=>{
  console.log('[dynamic-form-qa] start');
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  console.log('[dynamic-form-qa] browser ready');
  const page=await browser.newPage({viewport:{width:1280,height:1000}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.addInitScript(()=>{window.DESIGN_REQUEST_FORCE_DEMO=true;});
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
  await page.evaluate(()=>localStorage.removeItem('design-request-public-demo'));

  const base=await page.evaluate(()=>({sensitive:document.body.textContent.includes('敏感信息'),email:!!document.querySelector('[name="requester_email"]'),priority:!!document.querySelector('[name="priority"]'),types:[...document.querySelectorAll('[name="category"]')].map(node=>node.value),active:document.querySelector('[data-project-fields]:not([hidden])')?.dataset.projectFields}));
  assert(!base.sensitive&&!base.email&&!base.priority&&base.types.join('|')==='常规设计|名片设计|业务宣发'&&base.active==='常规设计','基础项目切换、邮箱、优先级或提醒没有按要求调整');
  console.log('[dynamic-form-qa] base ready');

  await page.locator('.public-project-options label').filter({hasText:'业务宣发'}).click();
  const campaign=await page.evaluate(()=>({active:document.querySelector('[data-project-fields]:not([hidden])')?.dataset.projectFields,required:[...document.querySelectorAll('[data-project-fields="业务宣发"] [required]')].map(node=>node.name),regularRequired:[...document.querySelectorAll('[data-project-fields="常规设计"] [required]')].map(node=>node.name)}));
  assert(campaign.active==='业务宣发'&&campaign.required.includes('campaign_headline')&&campaign.required.includes('business_highlights')&&!campaign.regularRequired.length,'业务宣发字段或动态必填错误');
  console.log('[dynamic-form-qa] campaign ready');

  await page.locator('.public-project-options label').filter({hasText:'名片设计'}).click();
  await page.locator('.public-choice-group').filter({hasText:'是否需要二维码'}).locator('label').filter({hasText:'是'}).click();
  const card=await page.evaluate(()=>({active:document.querySelector('[data-project-fields]:not([hidden])')?.dataset.projectFields,required:[...document.querySelectorAll('[data-project-fields="名片设计"] [required]')].map(node=>node.name),qrHidden:document.querySelector('[data-qr-field]').hidden,cardEmailRequired:document.querySelector('[name="card_email"]').required}));
  assert(card.active==='名片设计'&&card.required.includes('card_chinese_name')&&card.required.includes('production_format')&&!card.qrHidden&&!card.cardEmailRequired,'名片字段、二维码联动或可选邮箱错误');
  console.log('[dynamic-form-qa] card ready');

  await page.selectOption('[name="department"]','销售中心');
  await page.fill('[name="requester_name"]','QA需求人');
  await page.fill('[name="card_chinese_name"]','吴涛');
  await page.fill('[name="card_english_name"]','Tao Wu');
  await page.fill('[name="card_role"]','市场部经理');
  await page.fill('[name="card_phone"]','13800000000');
  await page.locator('.public-choice-group').filter({hasText:'制作文件'}).locator('label').filter({hasText:'手机社交'}).click();
  await page.fill('[name="due_date"]','2026-08-05');
  await page.click('#public-submit');
  await page.waitForSelector('#public-success:not([hidden])');
  const submitted=await page.evaluate(()=>{const row=JSON.parse(localStorage.getItem('design-request-public-demo')||'[]')[0];return{requestType:row?.request_type,category:row?.category,title:row?.title,priority:row?.priority,details:row?.request_details,successNote:document.querySelector('#public-success-note')?.textContent.trim()};});
  assert(submitted.requestType==='名片设计'&&submitted.category==='未分类'&&submitted.title==='名片设计 - 吴涛'&&submitted.priority==='P2'&&submitted.details.card_phone==='13800000000'&&!submitted.successNote.includes('邮箱'),'名片提交结构、后台类目或默认优先级错误');
  console.log('[dynamic-form-qa] submit ready');
  await page.screenshot({path:path.join(output,'desktop-card-success.png'),fullPage:false});

  const responsive=[];
  for(const viewport of [{name:'desktop',width:1280,height:1000},{name:'tablet',width:900,height:1000},{name:'mobile',width:390,height:844}]){
    const p=await browser.newPage({viewport});await p.addInitScript(()=>{window.DESIGN_REQUEST_FORCE_DEMO=true;});await p.goto(url,{waitUntil:'domcontentloaded'});await p.locator('.public-project-options label').filter({hasText:'业务宣发'}).click();
    const layout=await p.evaluate(()=>({overflow:document.documentElement.scrollWidth-innerWidth,visiblePanels:document.querySelectorAll('[data-project-fields]:not([hidden])').length,unnamed:[...document.querySelectorAll('input,select,textarea,button')].filter(node=>{const style=getComputedStyle(node),rect=node.getBoundingClientRect();if(style.display==='none'||rect.width===0||rect.height===0)return false;return !String(node.getAttribute('aria-label')||node.closest('label')?.textContent||node.textContent||'').trim();}).length}));
    responsive.push({name:viewport.name,...layout});assert(layout.overflow<=1&&layout.visiblePanels===1&&layout.unnamed===0,`${viewport.name} 动态表单响应式或可访问性错误`);await p.close();
    console.log(`[dynamic-form-qa] ${viewport.name} ready`);
  }
  for(const [name,category] of [['regular','常规设计'],['campaign','业务宣发'],['card','名片设计']]){
    const capture=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1});await capture.addInitScript(()=>{window.DESIGN_REQUEST_FORCE_DEMO=true;});await capture.goto(url,{waitUntil:'domcontentloaded'});
    if(category!=='常规设计')await capture.locator('.public-project-options label').filter({hasText:category}).click();
    await capture.screenshot({path:path.join(output,`${name}-mobile-full.png`),fullPage:true});await capture.close();
  }
  assert(!errors.length,`浏览器错误：${errors.join(' | ')}`);
  const report={ok:true,base,campaign,card,submitted,responsive,errors};fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
  await browser.close();
})().catch(error=>{console.error(error);process.exit(1);});
