const path=require('path');
const fs=require('fs');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const {VERSION_SELECTOR,assertVersionMatchesSource}=require('./qa-contract');

const root=path.resolve(__dirname,'..');
const pagePath=path.join(root,'index.html');
const url=process.env.DASHBOARD_URL||pathToFileURL(pagePath).href;
const output=path.join(__dirname,'customer-contact-product');
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  const report={ok:false,viewports:[],errors:[]};

  for(const viewport of [{name:'desktop',width:1284,height:1046},{name:'mobile',width:390,height:844}]){
    const page=await browser.newPage({viewport:{width:viewport.width,height:viewport.height}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.clear();sessionStorage.clear();});
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
    await page.waitForSelector('#kpis .kpi');
    await page.evaluate(()=>showView('entry-cust'));
    await page.click('#view-entry-cust [data-entry-view-mode="editor"]');
    assert(await page.inputValue('#c-location-country')==='中国','新增客户的默认国家不是中国');
    await page.click('#view-entry-cust [data-entry-form-tab="products"]');
    await page.selectOption('#c-product-continent','美洲');
    await page.selectOption('#c-product-country','美国');
    await page.click('#c-product-pick');
    const emptyFeedback=await page.evaluate(()=>({
      hint:document.querySelector('#c-product-market-hint')?.textContent.trim(),
      error:document.querySelector('#c-product-market-hint')?.classList.contains('error'),
      focused:document.activeElement?.id
    }));
    assert(emptyFeedback.error&&emptyFeedback.focused==='c-product-select'&&emptyFeedback.hint.includes('请先'),'未选择产品时没有明确反馈');

    const product=await page.locator('#c-product-select option:not([value=""])').first().getAttribute('value');
    assert(product,'美国市场没有可用于专项测试的产品');
    await page.selectOption('#c-product-select',product);
    await page.click('#c-product-pick');
    assert(await page.locator('#c-product-selected .product-tag').filter({hasText:product}).count()===1,'选择产品后没有生成产品标签');

    await page.click('#view-entry-cust [data-entry-form-tab="profile"]');
    const suffix=`${viewport.name}-${Date.now()}`;
    const name=`QA联系人客户-${suffix}`;
    const contact=`林经理-${viewport.name}`;
    const contactInfo=`wx-${viewport.name}-26072208`;
    await page.fill('#c-name',name);
    await page.fill('#c-short',`QA-${viewport.name}`);
    await page.fill('#c-contact',contact);
    await page.fill('#c-contact-info',contactInfo);
    await page.click('#c-save');
    await page.waitForTimeout(120);
    assert(await page.inputValue('#c-location-country')==='中国','保存客户后表单没有恢复默认国家中国');

    const saved=await page.evaluate(name=>state.data.customers.find(customer=>customer.name===name),name);
    assert(saved?.contact===contact&&saved?.contact_info===contactInfo&&saved?.product?.includes(product),'联系人、联系方式或产品没有保存');
    await page.evaluate(id=>editCustomer(id),saved.id);
    const restored=await page.evaluate(()=>({contact:document.querySelector('#c-contact')?.value,contactInfo:document.querySelector('#c-contact-info')?.value,mode:document.querySelector('#view-entry-cust')?.dataset.entryWorkspaceMode}));
    assert(restored.mode==='editor'&&restored.contact===contact&&restored.contactInfo===contactInfo,'编辑客户时联系人信息没有回显');
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await page.waitForTimeout(80);
    await page.screenshot({path:path.join(output,`${viewport.name}-form.png`),fullPage:false});

    await page.click('#view-entry-cust [data-entry-view-mode="list"]');
    await page.fill('#cf-q',contactInfo);
    await page.waitForTimeout(80);
    const list=await page.evaluate(id=>{const row=document.querySelector(`#cust-list tr[data-cust-row="${CSS.escape(id)}"]`);return {visible:!!row?.offsetParent,text:row?.textContent||''};},saved.id);
    assert(list.visible&&list.text.includes(contact)&&list.text.includes(contactInfo),'客户列表未展示联系人或无法按联系方式筛选');

    await page.fill('#apple-global-search',contact);
    await page.waitForTimeout(80);
    const global=await page.locator('#apple-search-results').textContent();
    assert(global.includes(name)||global.includes(`QA-${viewport.name}`),'顶部全局搜索无法按联系人找到客户');
    const layout=await page.evaluate(versionSelector=>({overflow:document.documentElement.scrollWidth-innerWidth,version:document.querySelector(versionSelector)?.textContent.trim()}),VERSION_SELECTOR);
    assertVersionMatchesSource(layout.version,pagePath,`${viewport.name} 版本号`);
    assert(layout.overflow<=1,`客户页面边界错误：${JSON.stringify(layout)}`);
    await page.screenshot({path:path.join(output,`${viewport.name}.png`),fullPage:false});
    const legacyCountry=await page.evaluate(()=>{
      const id='QA-LEGACY-EMPTY-COUNTRY';
      state.data.customers.push({id,name:'QA历史空国家客户',product:[],activity_codes:[],channel_tags:[]});
      editCustomer(id);
      const value=document.querySelector('#c-location-country')?.value;
      state.data.customers=state.data.customers.filter(customer=>customer.id!==id);
      return value;
    });
    assert(legacyCountry==='','编辑历史空值客户时默认国家覆盖了原记录');
    report.viewports.push({name:viewport.name,emptyFeedback,product,saved:{contact:saved.contact,contact_info:saved.contact_info},restored,list,layout,legacyCountry});
    report.errors.push(...errors.map(error=>`${viewport.name}: ${error}`));
    await page.close();
  }

  await browser.close();
  report.ok=!report.errors.length;
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
  if(!report.ok)process.exitCode=1;
})().catch(error=>{console.error(error);process.exit(1);});
