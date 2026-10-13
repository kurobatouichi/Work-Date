const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('./qa-browser');

const output=path.join(__dirname,'customer-product-selection');
const url=pathToFileURL(path.resolve(__dirname,'../index.html')).href;

(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch();
  const report={ok:false,cases:[],layouts:[],errors:[]};
  try{
    for(const viewport of [{name:'desktop',width:1284,height:1046},{name:'mobile',width:390,height:844}]){
      const page=await browser.newPage({viewport:{width:viewport.width,height:viewport.height}});
      page.on('pageerror',error=>report.errors.push(error.message));
      page.on('console',message=>{if(message.type()==='error')report.errors.push(message.text());});
      await page.addInitScript(()=>{
        window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;
        if(!sessionStorage.getItem('qa-product-initialized')){
          localStorage.clear();
          sessionStorage.setItem('qa-product-initialized','1');
        }
      });
      await page.goto(url,{waitUntil:'domcontentloaded'});
      await page.evaluate(()=>showView('entry-cust'));
      await page.click('#view-entry-cust [data-entry-view-mode="editor"]');
      await page.click('#view-entry-cust [data-entry-form-tab="products"]');
      assert.equal(await page.locator('#c-product-pick').count(),0,'冗余添加按钮仍存在');
      assert(await page.locator('#c-product-select').isDisabled(),'未选国家时产品没有禁用');
      await page.selectOption('#c-product-continent','美洲');
      await page.selectOption('#c-product-country','美国');
      assert.deepEqual(await page.evaluate(()=>state.customerProductDraft),[],'选择国家自动加入了产品');
      await page.selectOption('#c-product-select','');
      assert.deepEqual(await page.evaluate(()=>state.customerProductDraft),[],'空选项加入了产品');
      const products=await page.locator('#c-product-select option').evaluateAll(options=>options.map(option=>option.value).filter(Boolean));
      assert(products.length>=3,'缺少美国市场产品');
      for(const product of products.slice(0,2)){
        await page.selectOption('#c-product-select',product);
        await page.waitForFunction(value=>state.customerProductDraft.includes(value),product);
        assert.equal(await page.locator('#c-product-select').inputValue(),'','选择后没有恢复空选项');
        assert.equal(await page.locator('#c-product-selected .product-tag').filter({hasText:product}).count(),1,'选择后没有立即加入标签');
        assert.equal(await page.locator('#c-product-select option').evaluateAll((options,value)=>options.filter(option=>option.value===value).length,product),0,'已选产品仍在待选列表');
      }
      assert.deepEqual(await page.evaluate(()=>state.customerProductDraft),products.slice(0,2));
      await page.locator('#c-product-selected .product-tag').filter({hasText:products[0]}).locator('[data-prod-remove]').click();
      await page.selectOption('#c-product-select',products[0]);
      assert.deepEqual(await page.evaluate(()=>state.customerProductDraft),[products[1],products[0]],'删除后无法重新添加');
      await page.locator('#c-product-select').dispatchEvent('change');
      assert.equal(await page.locator('#c-product-selected [data-prod-remove]').count(),2,'重复事件加入了额外标签');
      const custom=`QA自定义产品-${viewport.name}`;
      await page.fill('#c-product-new',custom);
      await page.click('#c-product-add');
      await page.waitForFunction(value=>state.customerProductDraft.includes(value)&&!document.querySelector('#c-product-add').disabled,custom);
      const selected=[products[1],products[0],custom];
      assert.deepEqual(await page.evaluate(()=>state.customerProductDraft),selected,'自定义新增破坏了已选产品');
      const name=`QA即选客户-${viewport.name}-${Date.now()}`;
      await page.click('#view-entry-cust [data-entry-form-tab="profile"]');
      await page.fill('#c-name',name);
      await page.click('#c-save');
      await page.waitForFunction(value=>state.data.customers.some(customer=>customer.name===value)&&state.customerProductDraft.length===0,name);
      const id=await page.evaluate(value=>state.data.customers.find(customer=>customer.name===value).id,name);
      assert.deepEqual(await page.evaluate(value=>state.data.customers.find(customer=>customer.id===value).product,id),selected,'保存客户没有保留已选产品');
      await page.waitForFunction(()=>!window.DashboardDataRuntime.status.pending);
      await page.reload({waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>window.DashboardDataRuntime.status.ready);
      assert.deepEqual(await page.evaluate(value=>state.data.customers.find(customer=>customer.id===value)?.product,id),selected,'刷新后产品丢失');
      await page.evaluate(value=>editCustomer(value),id);
      await page.click('#view-entry-cust [data-entry-form-tab="products"]');
      assert.deepEqual(await page.evaluate(()=>state.customerProductDraft),selected,'编辑没有回显产品');
      await page.selectOption('#c-product-select',products[2]);
      assert.deepEqual(await page.evaluate(()=>state.customerProductDraft),[...selected,products[2]],'编辑追加产品失败');
      // Form changes stay in the draft until the customer is saved.
      assert.deepEqual(await page.evaluate(value=>state.data.customers.find(customer=>customer.id===value).product,id),selected,'未保存的编辑覆盖了客户记录');
      await page.click('#c-save');
      await page.waitForFunction(()=>state.customerProductDraft.length===0);
      assert.deepEqual(await page.evaluate(value=>state.data.customers.find(customer=>customer.id===value).product,id),[...selected,products[2]]);
      await page.evaluate(value=>editCustomer(value),id);
      await page.click('#view-entry-cust [data-entry-form-tab="products"]');
      for(const width of viewport.name==='desktop'?[1284,1180,900,680]:[390]){
        await page.setViewportSize({width,height:viewport.height});
        for(const theme of ['light','dark']){
          await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
          const layout=await page.evaluate(()=>{
            const select=document.querySelector('#c-product-select'),rect=select.getBoundingClientRect();
            return {overflow:document.documentElement.scrollWidth-innerWidth,width:rect.width,disabled:select.disabled};
          });
          assert(layout.overflow<=1&&layout.width>100&&!layout.disabled,`产品选择器布局异常 ${width}/${theme}: ${JSON.stringify(layout)}`);
          report.layouts.push({viewportWidth:width,theme,...layout});
        }
      }
      await page.setViewportSize({width:viewport.width,height:viewport.height});
      await page.evaluate(()=>document.documentElement.dataset.theme='light');
      await page.locator('#c-product-picker').scrollIntoViewIfNeeded();
      await page.screenshot({path:path.join(output,`${viewport.name}.png`)});
      await page.click('#c-clear');
      assert.deepEqual(await page.evaluate(()=>state.customerProductDraft),[],'清空没有重置产品');
      assert(await page.locator('#c-product-select').isDisabled(),'清空后产品未禁用');
      report.cases.push({viewport:viewport.name,customerId:id,products:[...selected,products[2]],reload:true,custom:true,edit:true,clear:true});
      await page.close();
    }
    assert.deepEqual(report.errors,[],'页面发生脚本或控制台错误');
    report.ok=true;
  }finally{
    await browser.close();
    fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
  }
  console.log(JSON.stringify(report,null,2));
})().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
