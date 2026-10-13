const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const http=require('node:http');
const {spawn}=require('node:child_process');
const {once}=require('node:events');

const nodes=new Map();
const $=id=>{if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',textContent:'',classList:{toggle(){}},setAttribute(){}});return nodes.get(id);};
const storage=()=>{const values=new Map();return{getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};};
const context=vm.createContext({window:{location:{protocol:'file:'}},$,document:{},sessionStorage:storage(),localStorage:storage(),
  esc:String,fetch:async()=>{throw new Error('Unexpected network request');},AbortSignal,Response,console,setTimeout,clearTimeout});
const source=fs.readFileSync(path.join(__dirname,'../event-ai-import.js'),'utf8');
vm.runInContext(source.replace('  bind();\n})();','  window.connectionQA={cleanBaseUrl,populateConfig,configFromForm,requestJson,refreshConnection};\n})();'),context);
const api=context.window.connectionQA,configApi=context.window.eventAiImportTest;
const response=data=>new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});

(async()=>{
  assert.equal(api.cleanBaseUrl(' https://example.test/v1/chat/completions/ '),'https://example.test/v1');
  configApi.writeConfig({baseUrl:'https://example.test/v1',apiKey:'qa-original',verifiedAt:'old',availableModels:['old-model'],eventModel:'old-model'});
  api.populateConfig();$('event-ai-key').value='qa-new';
  assert.equal(api.configFromForm().verifiedAt,'');assert.equal(api.configFromForm().availableModels.length,0);
  const requests=[];
  context.fetch=async(url,options)=>{
    requests.push({url,options});
    if(url.endsWith('/status'))return response({service:'market-ai-local-proxy',upstreams:['https://example.test/v1']});
    return response({data:[{id:'text-model'}]});
  };
  await api.refreshConnection('primary');
  assert.equal(requests[0].url,'http://127.0.0.1:4173/api/opencode/status');
  assert.equal(requests[1].url,'http://127.0.0.1:4173/api/opencode/v1/models');
  assert.equal(requests[1].options.headers['X-Market-AI-Upstream'],'https://example.test/v1');
  assert.equal(requests[1].options.headers.Authorization,'Bearer qa-new');
  assert.equal(requests[1].options.headers['Content-Type'],undefined,'GET不添加无用Content-Type');
  assert.equal($('event-ai-primary-state').textContent,'已验证');
  assert(configApi.readConfig('all').verifiedAt);
  context.fetch=async(url)=>url.endsWith('/status')?response({service:'market-ai-local-proxy',upstreams:[]}):new Response('{}',{status:401});
  await api.refreshConnection('primary');
  assert.equal(configApi.readConfig('all').verifiedAt,'','失败必须清除旧成功状态');
  assert.equal($('event-ai-primary-state').textContent,'验证失败');
  assert.match($('event-ai-status').textContent,/HTTP 401/);
  let finish;
  context.window.__EVENT_AI_MOCK_FETCH=()=>new Promise(resolve=>{finish=resolve;});
  const pending=api.refreshConnection('primary');
  await new Promise(resolve=>setImmediate(resolve));
  $('event-ai-key').value='qa-changed-during-request';finish(response({data:[{id:'stale-model'}]}));await pending;
  assert.notEqual(configApi.readConfig('all').eventModel,'stale-model','旧请求不得保存更改前的配置');
  delete context.window.__EVENT_AI_MOCK_FETCH;
  context.fetch=async(url)=>url.endsWith('/status')?response({service:'other-app',upstreams:['https://example.test/v1']}):response({data:[]});
  const oldFetch=context.fetch;
  context.fetch=async(url,options)=>{if(!url.endsWith('/status'))assert.equal(url,'https://example.test/v1/models','未识别的本机服务不接收密钥');return oldFetch(url,options);};
  await api.requestJson('https://example.test/v1','/models',{apiKey:'qa-only'},{method:'GET'});

  configApi.writeConfig({baseUrl:'https://primary.test/v1',apiKey:'qa-primary',eventModel:'primary-model',verifiedAt:'primary-verified',availableModels:['primary-model'],fallbackUrl:'https://backup.test/v1',fallbackKey:'qa-backup',fallbackVerifiedAt:'old-backup',eventFallbackModel:'old-backup-model',fallbackAvailableModels:['old-backup-model']});
  api.populateConfig();$('event-ai-fallback-key').value='qa-new-backup';
  assert.equal(api.configFromForm().fallbackVerifiedAt,'');assert.equal(api.configFromForm().verifiedAt,'primary-verified');
  context.window.__EVENT_AI_MOCK_FETCH=async(url,options)=>{
    assert.equal(url,'https://backup.test/v1/models');assert.equal(options.headers.Authorization,'Bearer qa-new-backup');
    assert(options.signal,'验证请求设置超时');return response({data:[{id:'backup-model'}]});
  };
  await api.refreshConnection('fallback');
  assert.equal(configApi.readConfig('all').eventFallbackModel,'backup-model');
  assert.equal(configApi.readConfig('all').eventModel,'primary-model');
  assert.equal(configApi.readConfig('all').verifiedAt,'primary-verified');
  assert.equal($('event-ai-fallback-state').textContent,'已验证');
  context.window.__EVENT_AI_MOCK_FETCH=async()=>new Response('{}',{status:401});
  await api.refreshConnection('fallback');
  assert.equal(configApi.readConfig('all').fallbackVerifiedAt,'');
  assert.equal(configApi.readConfig('all').verifiedAt,'primary-verified','备用失败不清除主连接验证');
  context.window.__EVENT_AI_MOCK_FETCH=async()=>{const error=new Error('timed out');error.name='TimeoutError';throw error;};
  await api.refreshConnection('fallback');assert.match($('event-ai-status').textContent,/验证超时/);
  context.window.__EVENT_AI_MOCK_FETCH=()=>new Promise(resolve=>{finish=resolve;});
  const staleBackup=api.refreshConnection('fallback');await new Promise(resolve=>setImmediate(resolve));
  $('event-ai-fallback-url').value='https://changed.test/v1';finish(response({data:[{id:'stale-backup'}]}));await staleBackup;
  assert.notEqual(configApi.readConfig('all').eventFallbackModel,'stale-backup');
  const routes=[];
  context.window.__EVENT_AI_MOCK_FETCH=async(url,options)=>{
    routes.push({url,key:options.headers.Authorization,model:JSON.parse(options.body).model});
    return url.startsWith('https://primary.test')?new Response('{}',{status:503}):response({ok:true});
  };
  const cfg={baseUrl:'https://primary.test/v1',apiKey:'qa-primary',model:'primary-model',fallbackUrl:'https://backup.test/v1',fallbackKey:'qa-backup',fallbackModel:'backup-model'};
  const result=await configApi.requestModelJson(cfg,'/chat/completions',model=>({method:'POST',body:JSON.stringify({model})}));
  assert.equal(result.ok,true);
  assert.deepEqual(routes,[{url:'https://primary.test/v1/chat/completions',key:'Bearer qa-primary',model:'primary-model'},{url:'https://backup.test/v1/chat/completions',key:'Bearer qa-backup',model:'backup-model'}]);
  assert.equal(configApi.modelRoutes({...cfg,fallbackKey:''}).length,1,'独立备用渠道缺密钥时不借用主渠道');
  assert.equal(configApi.modelRoutes({...cfg,fallbackUrl:'',fallbackKey:''}).length,2,'同一渠道仍支持备用模型');
  delete context.window.__EVENT_AI_MOCK_FETCH;

  const seen=[];
  const upstream=http.createServer(async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    seen.push({url:req.url,key:req.headers.authorization,body:Buffer.concat(chunks).toString()});
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({data:[{id:'qa-text'}]}));
  });
  upstream.listen(0,'127.0.0.1');await once(upstream,'listening');
  const first=`http://127.0.0.1:${upstream.address().port}/v1`,second=`http://127.0.0.1:${upstream.address().port}/backup/v1`;
  const reserve=http.createServer();reserve.listen(0,'127.0.0.1');await once(reserve,'listening');const port=reserve.address().port;await new Promise(resolve=>reserve.close(resolve));
  const child=spawn(process.execPath,[path.join(__dirname,'../scripts/dev-opencode-proxy.mjs')],{env:{...process.env,PORT:String(port),OPENCODE_UPSTREAM:first,MARKET_AI_ALLOWED_UPSTREAMS:second,OPENCODE_API_KEY:'qa-server-default'},stdio:['ignore','pipe','pipe']});
  const timeout=setTimeout(()=>child.kill(),15000);
  try{
    await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw new Error('Proxy failed to start');})]);
    const base=`http://127.0.0.1:${port}`;
    let result=await fetch(`${base}/api/opencode/status`,{headers:{Origin:'null'}});
    assert.equal(result.headers.get('access-control-allow-origin'),'null');assert.equal((await result.json()).upstreams.length,2);
    result=await fetch(`${base}/api/opencode/v1/models`,{method:'OPTIONS',headers:{Origin:'null'}});
    assert.match(result.headers.get('access-control-allow-headers'),/Authorization/);
    await fetch(`${base}/api/opencode/v1/models`,{headers:{Origin:'null',Authorization:'Bearer qa-primary','X-Market-AI-Upstream':first}});
    await fetch(`${base}/api/opencode/v1/chat/completions`,{method:'POST',headers:{Origin:'null',Authorization:'Bearer qa-backup','Content-Type':'application/json','X-Market-AI-Upstream':second},body:'{"model":"qa-text"}'});
    assert.deepEqual(seen,[{url:'/v1/models',key:'Bearer qa-primary',body:''},{url:'/backup/v1/chat/completions',key:'Bearer qa-backup',body:'{"model":"qa-text"}'}],'主备地址和密钥独立转发');
    result=await fetch(`${base}/api/opencode/v1/models`,{headers:{'X-Market-AI-Upstream':'https://unlisted.test/v1'}});assert.equal(result.status,403);
    result=await fetch(`${base}/api/opencode/v1/models`,{headers:{Origin:'https://untrusted.test'}});assert.equal(result.status,403);
    assert.equal(seen.length,2,'未授权请求不能到达上游');
    result=await fetch(`${base}/index.html`);assert.equal(result.status,200,'源目录启动也能打开看板');
  }finally{
    clearTimeout(timeout);child.kill();await once(child,'exit');await new Promise(resolve=>upstream.close(resolve));
  }
  console.log('PASS: URL normalization, config invalidation, stale responses, local transport, preflight, primary/fallback routing, allowlist and static page');
})().catch(error=>{console.error(error);process.exitCode=1;});
