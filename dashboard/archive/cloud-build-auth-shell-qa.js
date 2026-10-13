const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');

const cloudRoot=path.resolve(__dirname,'../../market-cloud');
const url=pathToFileURL(path.join(cloudRoot,'index.html')).href;
const assert=(condition,message)=>{if(!condition)throw new Error(message);};

(async()=>{
  const browser=await chromium.launch();
  const results=[];
  for(const viewport of [{name:'desktop',width:1440,height:1000},{name:'mobile',width:390,height:844}]){
    const page=await browser.newPage({viewport});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.stack||error.message));
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.waitForSelector('#cloud-auth.show',{timeout:30000});
    const result=await page.evaluate(()=>{
      const mask=document.getElementById('cloud-auth'),form=document.getElementById('cloud-login-form'),rect=form?.getBoundingClientRect();
      const source=window.MARKET_SUPABASE_CONFIG||window.MARKET_CLOUD_CONFIG||{};
      return {
        cloud:window.DASHBOARD_CLOUD===true,
        configured:Boolean(source.url||source.supabaseUrl)&&Boolean(source.anonKey||source.supabaseAnonKey),
        loginVisible:Boolean(mask?.classList.contains('show')&&form?.offsetParent),
        emailType:document.getElementById('cloud-email')?.type,
        passwordType:document.getElementById('cloud-password')?.type,
        resetRemoved:!document.getElementById('btn-reset'),
        accountMenu:Boolean(document.getElementById('cloud-account')),
        documentWidth:document.documentElement.scrollWidth,
        viewportWidth:innerWidth,
        formLeft:rect?.left,
        formRight:rect?.right
      };
    });
    assert(result.cloud&&result.configured&&result.loginVisible,'云端模式、config.js 或登录遮罩未正确加载');
    assert(result.emailType==='email'&&result.passwordType==='password','登录字段类型不正确');
    assert(result.resetRemoved&&result.accountMenu,'云端账号工具或本地重置保护未生效');
    assert(result.documentWidth<=result.viewportWidth+1&&result.formLeft>=-1&&result.formRight<=result.viewportWidth+1,'登录页超出视口');
    assert(!errors.length,`${viewport.name}: ${errors.join(' | ')}`);
    results.push({name:viewport.name,...result,errors});
    await page.close();
  }
  await browser.close();
  console.log(JSON.stringify({ok:true,results},null,2));
})().catch(error=>{console.error(error.stack||error);process.exit(1);});
