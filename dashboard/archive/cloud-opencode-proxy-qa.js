const fs=require('fs');
const http=require('http');
const path=require('path');
const {chromium}=require('./qa-browser');

const root=path.resolve(__dirname,'../../market-cloud');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png'};

function serve(){
  return new Promise(resolve=>{
    const server=http.createServer((req,res)=>{
      const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
      const relative=pathname==='/'?'index.html':pathname.replace(/^\/+/,''),file=path.resolve(root,relative);
      if(!file.startsWith(`${root}${path.sep}`)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);res.end('Not found');return;}
      res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});fs.createReadStream(file).pipe(res);
    });
    server.listen(0,'127.0.0.1',()=>resolve(server));
  });
}

(async()=>{
  const server=await serve(),port=server.address().port,browser=await chromium.launch(),page=await browser.newPage();
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  try{
    await page.goto(`http://127.0.0.1:${port}/index.html`);
    await page.waitForFunction(()=>window.eventAiImportTest?.readConfig);
    const result=await page.evaluate(async()=>{
      localStorage.removeItem('event-ai-config-local-v1');sessionStorage.removeItem('event-ai-config-session-v1');
      window.__PROXY_QA_REQUESTS=[];
      window.__EVENT_AI_MOCK_FETCH=async(url,options={})=>{window.__PROXY_QA_REQUESTS.push({url:String(url),method:options.method,authorization:options.headers?.Authorization});return{ok:true,status:200,json:async()=>({choices:[{message:{content:'{"ok":true}'}}]})};};
      const defaultConfig=window.eventAiImportTest.readConfig('event');
      window.eventAiImportTest.openConfig('connection');
      const input=document.getElementById('event-ai-base-url'),key=document.getElementById('event-ai-key'),model=document.getElementById('event-ai-model');
      model.add(new Option('qa-model','qa-model'));model.value='qa-model';input.value='https://cross-origin.example/v1';input.dispatchEvent(new Event('input',{bubbles:true}));key.value='qa-key';document.getElementById('event-ai-save').click();
      const config=window.eventAiImportTest.readConfig('event');
      await window.eventAiImportTest.requestModelJson(config,'/chat/completions',model=>({method:'POST',body:JSON.stringify({model})}));
      const savedInputValue=input.value;document.getElementById('event-ai-proxy-reset').click();
      return{proxy:window.eventAiImportTest.aiProxyConfig(),defaultBaseUrl:defaultConfig.baseUrl,baseUrl:config.baseUrl,inputValue:savedInputValue,resetValue:input.value,inputReadOnly:!!input?.readOnly,requests:window.__PROXY_QA_REQUESTS};
    });
    if(!result.proxy.enabled||result.proxy.force||result.defaultBaseUrl!=='/api/opencode/v1'||result.baseUrl!=='https://cross-origin.example/v1'||result.inputValue!=='https://cross-origin.example/v1'||result.resetValue!=='/api/opencode/v1'||result.inputReadOnly||result.requests.length!==1||result.requests[0].url!=='https://cross-origin.example/v1/chat/completions'||result.requests[0].method!=='POST'||result.requests[0].authorization!=='Bearer qa-key'||errors.length)throw new Error(JSON.stringify({result,errors}));
    console.log(JSON.stringify({ok:true,...result,errors},null,2));
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exit(1);});
