const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const http=require('node:http');
const vm=require('node:vm');
const {spawn}=require('node:child_process');
const {fileURLToPath}=require('node:url');

const sourceRoot=path.resolve(__dirname,'../..');
const output=process.env.QA_ACCEPTANCE_OUTPUT?path.resolve(process.env.QA_ACCEPTANCE_OUTPUT):path.join(__dirname,'full-audit-20261008/pass3');
fs.mkdirSync(output,{recursive:true});
const isolatedRoot=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'market-acceptance-')));
const sourceHash=()=>require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(sourceRoot,'dashboard/dashboard-app.js'))).digest('hex');
const beforeHash=sourceHash();

function copyTree(from,to,filter=()=>true){
  fs.mkdirSync(to,{recursive:true});
  for(const entry of fs.readdirSync(from,{withFileTypes:true})){
    if(!filter(entry))continue;
    const src=path.join(from,entry.name),dest=path.join(to,entry.name);
    if(entry.isDirectory())copyTree(src,dest);else if(entry.isFile())fs.copyFileSync(src,dest);
  }
}
for(const folder of ['dashboard','market-cloud']){
  copyTree(path.join(sourceRoot,folder),path.join(isolatedRoot,folder),entry=>
    entry.isDirectory()?['vendor','functions','cloud-parts','deploy','styles'].includes(entry.name):/\.(?:html|js|mjs|css|sql|md|json)$/.test(entry.name));
}
for(const folder of ['qa','archive'])copyTree(path.join(sourceRoot,'dashboard',folder),path.join(isolatedRoot,'dashboard',folder),entry=>entry.isFile()&&!entry.name.endsWith('.log')&&(!/\.(?:png|pdf)$/i.test(entry.name)||entry.name.includes('fixture')));
fs.symlinkSync(path.join(sourceRoot,'node_modules'),path.join(isolatedRoot,'node_modules'),'dir');

function redactSeed(filename){
  const target=path.join(isolatedRoot,'dashboard',filename),sandbox={window:{}};
  vm.runInNewContext(fs.readFileSync(target,'utf8'),sandbox);
  const redact=value=>{
    if(!value||typeof value!=='object')return;
    for(const [key,item] of Object.entries(value)){
      if(['requester_name','designer','owner','contact','contact_name','note','notes','requirement_doc','location_address'].includes(key)&&typeof item==='string'&&item)value[key]='验收测试内容';
      else if(/email/i.test(key)&&typeof item==='string')value[key]='qa@example.invalid';
      else if(/phone|mobile/i.test(key)&&typeof item==='string')value[key]='13000000000';
      else redact(item);
    }
  };
  for(const [key,value] of Object.entries(sandbox.window)){
    redact(value);
    value.customers?.forEach((row,index)=>{row.name=`验收测试客户${String(index+1).padStart(4,'0')}有限公司`;row.short=`测试客户${index+1}`;});
  }
  fs.writeFileSync(target,Object.entries(sandbox.window).map(([key,value])=>`window[${JSON.stringify(key)}]=${JSON.stringify(value)};`).join('\n'));
  fs.copyFileSync(target,path.join(isolatedRoot,'market-cloud',filename));
}
redactSeed('dashboard-seed.js');redactSeed('design-request-seed.js');
for(const folder of ['dashboard','market-cloud'])fs.writeFileSync(path.join(isolatedRoot,folder,'config.js'),
  "window.MARKET_SUPABASE_CONFIG={url:'https://qa-example.supabase.co',anonKey:'qa-only'};window.MARKET_CLOUD_CONFIG=window.MARKET_SUPABASE_CONFIG;\n");

const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.pdf':'application/pdf','.csv':'text/csv'};
const server=http.createServer((req,res)=>{
  const requested=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const file=path.resolve(isolatedRoot,'.'+requested);
  if(!file.startsWith(isolatedRoot+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end('Not found');return;}
  res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
  fs.createReadStream(file).pipe(res);
});

function browserWrapper(base){
  return `const real=require(${JSON.stringify(path.join(sourceRoot,'dashboard/qa/qa-browser.js'))});
const path=require('node:path');const {fileURLToPath}=require('node:url');
const root=${JSON.stringify(isolatedRoot)},base=${JSON.stringify(base)};
const guarded=new WeakSet();
async function patchPage(page){
 const ctx=page.context();if(!guarded.has(ctx)){guarded.add(ctx);await ctx.route('**/*',route=>{
  const url=route.request().url();if(url.startsWith(base+'/')||!/^https?:/.test(url))return route.continue();
  if(/^https:\\/\\/webrd0[1-4]\\.is\\.autonavi\\.com\\/appmaptile/.test(url))return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB1cAAAAASUVORK5CYII=','base64')});
  return route.abort('blockedbyclient');
 });await ctx.routeWebSocket('**',socket=>{socket.onMessage(raw=>{try{const msg=JSON.parse(String(raw));if(['phx_join','heartbeat'].includes(msg.event))socket.send(JSON.stringify({topic:msg.topic,event:'phx_reply',ref:msg.ref,payload:{status:'ok',response:{postgres_changes:[]}}}));}catch{}});});}
 const originalGoto=page.goto.bind(page);page.goto=(url,...args)=>{
  if(String(url).startsWith('file:')){const parsed=new URL(url),file=fileURLToPath(parsed);const relative=path.relative(root,file);if(relative.startsWith('..'))throw new Error('Test attempted to leave isolated root');if(!process.env.QA_FILE_ORIGIN)url=base+'/'+relative.split(path.sep).map(encodeURIComponent).join('/')+parsed.search+parsed.hash;}
  return originalGoto(url,...args).then(async result=>{
   if(!String(url).endsWith('.pdf'))await page.waitForFunction(()=>!window.DashboardDataRuntime||window.DASHBOARD_CLOUD||window.DASHBOARD_SNAPSHOT||window.DashboardDataRuntime.status.ready||!!window.DashboardDataRuntime.status.error,{},{timeout:30000});
   return result;
  });
 };
 const originalRoute=page.route.bind(page);page.route=(matcher,handler,...args)=>{
  if(matcher instanceof RegExp&&matcher.source==='^https?:')return originalRoute(matcher,(route,...rest)=>route.request().url().startsWith(base+'/')?route.fallback():handler(route,...rest),...args);
  return originalRoute(matcher,handler,...args);
 };
 return page;
}
const chromium=new Proxy(real.chromium,{get(target,key){if(key==='launch')return async(...args)=>{
 const browser=await target.launch(...args),newPage=browser.newPage.bind(browser),newContext=browser.newContext.bind(browser);
 browser.newPage=async(options={})=>patchPage(await newPage({locale:'zh-CN',timezoneId:'Asia/Shanghai',...options}));
 browser.newContext=async(options={})=>{const ctx=await newContext({locale:'zh-CN',timezoneId:'Asia/Shanghai',...options}),newPage=ctx.newPage.bind(ctx);ctx.newPage=async(...options)=>patchPage(await newPage(...options));return ctx;};return browser;
};const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});
module.exports={...real,chromium};\n`;
}

async function runCase(relative){
  const name=path.basename(relative),log=fs.createWriteStream(path.join(output,name+'.log'));
  const result=await new Promise(resolve=>{
    const proc=spawn(process.execPath,[path.join(isolatedRoot,'dashboard',relative)],{cwd:isolatedRoot,env:{...process.env,ACCEPTANCE_OUTPUT:output}});
    proc.stdout.pipe(log);proc.stderr.pipe(log);
    const timer=setTimeout(()=>proc.kill('SIGTERM'),240000);
    proc.on('error',error=>resolve({file:relative,exit_code:1,error:error.message}));
    proc.on('exit',(code,signal)=>{clearTimeout(timer);log.end();resolve({file:relative,exit_code:code,signal});});
  });
  console.log(JSON.stringify(result));return result;
}

function collectEvidence(from,to,startedAt){
  fs.mkdirSync(to,{recursive:true});
  for(const entry of fs.readdirSync(from,{withFileTypes:true})){
    const src=path.join(from,entry.name),dest=path.join(to,entry.name);
    if(entry.isDirectory())collectEvidence(src,dest,startedAt);
    else if(/\.(?:png|json|html)$/.test(entry.name)&&!entry.name.includes('fixture')&&fs.statSync(src).mtimeMs>=startedAt)fs.copyFileSync(src,dest);
  }
}

(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  for(const folder of ['qa','archive'])fs.writeFileSync(path.join(isolatedRoot,'dashboard',folder,'qa-browser.js'),browserWrapper(base));
  fs.writeFileSync(path.join(output,'environment.json'),JSON.stringify({isolatedRoot,base,sourceRoot,sourceHash:beforeHash,syntheticContacts:true,externalNetworkBlocked:true,productionWrites:false},null,2));
  console.log(JSON.stringify({isolatedRoot,base,productionWrites:false}));
  const cases=process.argv.slice(2).length?process.argv.slice(2):['qa/optimization-regression.js','qa/ai-import-browser-qa.js','qa/smoke.js','qa/project-management-qa.js','qa/persistence-rollback-qa.js','qa/dynamic-modal-accessibility-qa.js','qa/exposure-cross-month-week-qa.js','qa/web-guidelines-qa.js','qa/action-center-qa.js','qa/cloud-realtime-project-qa.js','qa/ai-cloud-storage-browser-qa.js','qa/navigation-tooltip-qa.js'];
  const results=[],captureStartedAt=Date.now();
  for(let i=0;i<cases.length;i+=2)results.push(...await Promise.all(cases.slice(i,i+2).map(runCase)));
  const previous=fs.existsSync(path.join(output,'browser-tests.json'))?JSON.parse(fs.readFileSync(path.join(output,'browser-tests.json'),'utf8')):[];
  const merged=new Map(previous.map(result=>[result.file,result]));results.forEach(result=>merged.set(result.file,result));
  fs.writeFileSync(path.join(output,'browser-tests.json'),JSON.stringify([...merged.values()],null,2));
  for(const folder of ['qa','archive'])collectEvidence(path.join(isolatedRoot,'dashboard',folder),path.join(output,'captures',folder),captureStartedAt);
  if(sourceHash()!==beforeHash)throw new Error('Source changed during tests; refresh the isolated copy before acceptance');
  server.close();if(results.some(result=>result.exit_code!==0))process.exitCode=1;
})().catch(error=>{console.error(error.stack||error);server.close();process.exitCode=1;});
