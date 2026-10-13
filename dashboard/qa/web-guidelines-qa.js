const fs=require('fs');
const path=require('path');
const {pathToFileURL}=require('url');
const {chromium}=require('./qa-browser');
const {VERSION_SELECTOR,assertVersionFormat,readSourceVersion}=require('./qa-contract');

const root=path.resolve(process.env.WEB_QA_ROOT||path.join(__dirname,'..'));
const expectedVersion=readSourceVersion(path.join(root,'index.html'));
if(process.env.WEB_QA_VERSION){
  assert(assertVersionFormat(process.env.WEB_QA_VERSION,'WEB_QA_VERSION')===expectedVersion,'WEB_QA_VERSION 与当前源码版本不一致');
}
const cloudRoot=path.basename(root)==='market-cloud';
const reportDir=path.join(__dirname,cloudRoot?'web-guidelines-cloud':'web-guidelines');
fs.mkdirSync(reportDir,{recursive:true});

function assert(condition,message){if(!condition)throw new Error(message);}
function fileUrl(name,hash=''){return pathToFileURL(path.join(root,name)).href+hash;}

const pages=[
  {name:'dashboard',file:'index.html',ready:cloudRoot?'#cloud-login-form':'#kpis .kpi'},
  {name:'public-form',file:'public-design-request.html',ready:'#design-request-form'}
];
const viewports=[
  {name:'desktop',width:1396,height:1046},
  {name:'mobile',width:390,height:844}
];

(async()=>{
  const browser=await chromium.launch();
  const report={root,expectedVersion,generatedAt:new Date().toISOString(),checks:[]};
  for(const spec of pages){
    for(const viewport of viewports){
      const page=await browser.newPage({viewport});
      const runtimeErrors=[];
      page.on('console',message=>{if(message.type()==='error')runtimeErrors.push(message.text());});
      page.on('pageerror',error=>runtimeErrors.push(error.message));
      await page.addInitScript(()=>{
        window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;
        try{localStorage.clear();sessionStorage.clear();}catch(_){}
      });
      await page.goto(fileUrl(spec.file),{waitUntil:'domcontentloaded'});
      await page.waitForSelector(spec.ready);
      await page.waitForTimeout(180);
      const result=await page.evaluate(versionSelector=>{
        const visible=node=>node.getClientRects().length>0&&!node.closest('[hidden]');
        const labelText=node=>{
          const explicit=node.id?document.querySelector(`label[for="${CSS.escape(node.id)}"]`):null;
          return node.getAttribute('aria-label')||node.getAttribute('aria-labelledby')||explicit?.textContent||node.closest('label')?.textContent||'';
        };
        const summary=node=>({tag:node.tagName.toLowerCase(),id:node.id||'',name:node.name||'',type:node.type||'',text:(node.textContent||'').trim().replace(/\s+/g,' ').slice(0,60)});
        const fields=[...document.querySelectorAll('input:not([type="hidden"]),select,textarea')].filter(node=>!node.hidden&&getComputedStyle(node).display!=='none');
        const buttons=[...document.querySelectorAll('button')];
        const images=[...document.querySelectorAll('img')];
        const placeholders=fields.filter(node=>node.placeholder).map(node=>({id:node.id||node.name,value:node.placeholder}));
        const skip=document.querySelector('a.skip-link[href="#main-content"]');
        const modal=document.querySelector('.modal,.dr-modal,.auth-mask,.public-form-card');
        const heading=document.querySelector('h1,h2');
        const firstInteractive=document.querySelector('button,a[href],input,select,textarea');
        return {
          version:document.querySelector(versionSelector)?.textContent.trim()||'',
          mainId:document.querySelector('main')?.id||'',
          skipLink:Boolean(skip),
          skipText:skip?.textContent.trim()||'',
          themeColor:document.querySelector('meta[name="theme-color"]')?.content||'',
          colorScheme:getComputedStyle(document.documentElement).colorScheme,
          overflow:document.documentElement.scrollWidth-innerWidth,
          missingLabel:fields.filter(node=>!labelText(node).trim()).map(summary),
          missingName:fields.filter(node=>!node.name).map(summary),
          missingAutocomplete:fields.filter(node=>!node.hasAttribute('autocomplete')).map(summary),
          emailSpellcheck:fields.filter(node=>node.type==='email'&&node.spellcheck!==false).map(summary),
          missingButtonType:buttons.filter(node=>!node.hasAttribute('type')).map(summary),
          unnamedButtons:buttons.filter(node=>!(node.getAttribute('aria-label')||node.getAttribute('aria-labelledby')||node.title||(node.textContent||'').trim())).map(summary),
          badImages:images.filter(node=>!node.hasAttribute('alt')||!node.hasAttribute('width')||!node.hasAttribute('height')).map(summary),
          badPlaceholders:placeholders.filter(item=>!/[。！？!?…]$/.test(item.value)),
          touchAction:firstInteractive?getComputedStyle(firstInteractive).touchAction:'',
          overscroll:modal?getComputedStyle(modal).overscrollBehavior:'',
          headingWrap:heading?getComputedStyle(heading).textWrap:'',
          headingWrapStyle:heading?getComputedStyle(heading).textWrapStyle:'',
          headingScrollMargin:heading?getComputedStyle(heading).scrollMarginTop:'',
          visibleHeadings:[...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(visible).length
        };
      },VERSION_SELECTOR);
      assert(result.mainId==='main-content',`${spec.name}/${viewport.name}: main 缺少稳定锚点`);
      assert(result.skipLink&&result.skipText,`${spec.name}/${viewport.name}: 缺少 Skip Link`);
      assert(result.themeColor,`${spec.name}/${viewport.name}: 缺少 theme-color`);
      assert(result.colorScheme!=='normal',`${spec.name}/${viewport.name}: color-scheme 未声明`);
      assert(result.overflow<=1,`${spec.name}/${viewport.name}: 横向溢出 ${result.overflow}px`);
      assert(!result.missingLabel.length,`${spec.name}/${viewport.name}: 无标签控件 ${JSON.stringify(result.missingLabel.slice(0,5))}`);
      assert(!result.missingName.length,`${spec.name}/${viewport.name}: 缺少 name ${JSON.stringify(result.missingName.slice(0,5))}`);
      assert(!result.missingAutocomplete.length,`${spec.name}/${viewport.name}: 缺少 autocomplete ${JSON.stringify(result.missingAutocomplete.slice(0,5))}`);
      assert(!result.emailSpellcheck.length,`${spec.name}/${viewport.name}: 邮箱仍启用拼写检查`);
      assert(!result.missingButtonType.length,`${spec.name}/${viewport.name}: 按钮缺少 type ${JSON.stringify(result.missingButtonType.slice(0,5))}`);
      assert(!result.unnamedButtons.length,`${spec.name}/${viewport.name}: 存在无名按钮 ${JSON.stringify(result.unnamedButtons.slice(0,5))}`);
      assert(!result.badImages.length,`${spec.name}/${viewport.name}: 图片缺少替代文本或尺寸 ${JSON.stringify(result.badImages)}`);
      assert(!result.badPlaceholders.length,`${spec.name}/${viewport.name}: 占位文案未使用省略号 ${JSON.stringify(result.badPlaceholders.slice(0,5))}`);
      assert(result.touchAction==='manipulation',`${spec.name}/${viewport.name}: 触控反馈未标准化`);
      assert(result.overscroll==='contain',`${spec.name}/${viewport.name}: 弹窗或表单滚动链未限制`);
      assert(result.headingWrap==='balance'||result.headingWrapStyle==='balance',`${spec.name}/${viewport.name}: 标题未启用平衡换行`);
      assert(parseFloat(result.headingScrollMargin)>0,`${spec.name}/${viewport.name}: 标题缺少滚动边距`);
      if(spec.name==='dashboard')assert(result.version===expectedVersion,`${spec.name}/${viewport.name}: 版本号为 ${result.version}`);
      assert(!runtimeErrors.length,`${spec.name}/${viewport.name}: 控制台错误 ${runtimeErrors.join(' | ')}`);
      report.checks.push({page:spec.name,viewport:viewport.name,...result,runtimeErrors});
      await page.screenshot({path:path.join(reportDir,`${spec.name}-${viewport.name}.png`),fullPage:false});
      await page.close();
    }
  }

  if(!cloudRoot){
    const deepLink=await browser.newPage({viewport:viewports[0]});
    await deepLink.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;});
    await deepLink.goto(fileUrl('index.html','#view=design-requests'),{waitUntil:'domcontentloaded'});
    await deepLink.waitForFunction(()=>document.querySelector('#tabbar [data-view="design-requests"]')?.classList.contains('active'));
    const deepLinkState=await deepLink.evaluate(()=>({hash:location.hash,active:document.querySelector('#tabbar button.active')?.dataset.view}));
    assert(deepLinkState.hash.includes('view=design-requests')&&deepLinkState.active==='design-requests','主导航深链接未生效');
    report.deepLink=deepLinkState;
    await deepLink.close();
  }else report.deepLink={skipped:'云端未登录状态由权限门禁接管导航'};

  if(!cloudRoot){
    const reducedMotion=await browser.newPage({viewport:viewports[0]});
    await reducedMotion.emulateMedia({reducedMotion:'reduce'});
    await reducedMotion.addInitScript(()=>{window.DASHBOARD_SKIP_NOTION_BOOTSTRAP=true;localStorage.clear();sessionStorage.clear();});
    await reducedMotion.goto(fileUrl('index.html'),{waitUntil:'domcontentloaded'});
    await reducedMotion.waitForSelector('#kpis .kpi');
    const reducedMotionState=await reducedMotion.evaluate(()=>{
      const view=document.querySelector('#view-dash');
      const button=document.querySelector('#dashboard-filter-more-toggle');
      const before=getComputedStyle(view),buttonBefore=getComputedStyle(button);
      button.click();
      const panel=document.querySelector('#dashboard-filter-more-panel');
      return {
        viewAnimation:before.animationName,
        buttonTransition:buttonBefore.transitionDuration,
        expanded:button.getAttribute('aria-expanded'),
        panelVisible:Boolean(panel&&!panel.hidden)
      };
    });
    assert(reducedMotionState.viewAnimation==='none','减少动态效果时仍播放页面动画');
    assert(reducedMotionState.buttonTransition.split(',').every(value=>parseFloat(value)===0),'减少动态效果时控件仍保留过渡');
    assert(reducedMotionState.expanded==='true'&&reducedMotionState.panelVisible,'减少动态效果破坏了筛选状态反馈');
    report.reducedMotion=reducedMotionState;
    await reducedMotion.close();
  }else report.reducedMotion={skipped:'云端未登录状态不执行页内控件交互'};

  const publicPage=await browser.newPage({viewport:viewports[0]});
  await publicPage.goto(fileUrl('public-design-request.html'),{waitUntil:'domcontentloaded'});
  await publicPage.fill('[name="requester_name"]','未提交测试');
  const unsavedGuard=await publicPage.evaluate(()=>{const event=new Event('beforeunload',{cancelable:true});return{dispatchResult:window.dispatchEvent(event),defaultPrevented:event.defaultPrevented};});
  assert(!unsavedGuard.dispatchResult&&unsavedGuard.defaultPrevented,'公开表单缺少未提交离开提醒');
  report.unsavedGuard=unsavedGuard;
  await publicPage.close();

  const sourceFiles=['index.html','apple-redesign.css','public-design-request.css','public-design-request-dynamic.css','public-design-request.js','apple-ui.js'];
  const forbidden=[];
  sourceFiles.forEach(file=>{
    const source=fs.readFileSync(path.join(root,file),'utf8');
    if(/transition\s*:\s*all\b/i.test(source))forbidden.push(`${file}: transition: all`);
    if(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1/i.test(source))forbidden.push(`${file}: viewport 禁止缩放`);
  });
  assert(!forbidden.length,`静态反模式：${forbidden.join('；')}`);
  report.staticChecks={sourceFiles,forbidden};
  fs.writeFileSync(path.join(reportDir,'report.json'),JSON.stringify(report,null,2));
  await browser.close();
  console.log(JSON.stringify({ok:true,root,version:expectedVersion,states:report.checks.length,deepLink:report.deepLink,reducedMotion:report.reducedMotion,unsavedGuard:report.unsavedGuard},null,2));
})().catch(error=>{console.error(error);process.exit(1);});
