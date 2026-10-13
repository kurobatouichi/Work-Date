import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const scriptRoot = resolve(fileURLToPath(new URL('.', import.meta.url)));
const root = existsSync(resolve(scriptRoot, 'index.html')) ? scriptRoot : resolve(scriptRoot, '..');
const port = Number(process.env.PORT || 4173);
const goBase = 'https://opencode.ai/zen/go/v1';
const upstreamBase = String(process.env.OPENCODE_UPSTREAM || 'https://opencode.ai/zen/go/v1').replace(/\/+$/, '');
const allowedUpstreams = new Set([upstreamBase, ...String(process.env.MARKET_AI_ALLOWED_UPSTREAMS || '').split(',')].map(value => value.trim().replace(/\/+$/, '')).filter(Boolean));
const geocodeUpstream = String(process.env.NOMINATIM_ENDPOINT || 'https://nominatim.openstreetmap.org/search').replace(/\/+$/, '');
const photonUpstream = String(process.env.PHOTON_ENDPOINT || 'https://photon.komoot.io/api/').replace(/\/+$/, '');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
const localCors = { 'Access-Control-Allow-Origin': 'null', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Accept, Accept-Language, Content-Type' };
const aiCors = { 'Access-Control-Allow-Origin': 'null', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Market-AI-Upstream, X-Opencode-Session', 'Cache-Control': 'no-store' };

function safeFile(pathname) {
  const name = pathname === '/' ? '/index.html' : pathname;
  const file = resolve(root, `.${name}`);
  return file.startsWith(`${root}/`) ? file : '';
}

async function requestBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

async function proxy(request, response) {
  const incoming = new URL(request.url, 'http://localhost');
  const goRoute = incoming.pathname.startsWith('/api/opencode/go/');
  const prefix = goRoute ? '/api/opencode/go' : '/api/opencode';
  if(goRoute && !['/v1/models','/v1/chat/completions','/v1/messages','/v1/responses'].includes(incoming.pathname.slice(prefix.length))){response.writeHead(404,aiCors);response.end();return;}
  const selectedBase = goRoute ? goBase : String(request.headers['x-market-ai-upstream'] || upstreamBase).replace(/\/+$/, '');
  if (!goRoute && !allowedUpstreams.has(selectedBase)) {
    response.writeHead(403, { 'Content-Type': 'application/json', ...aiCors });
    response.end(JSON.stringify({ error: { message: '该渠道未加入本机代理允许列表 MARKET_AI_ALLOWED_UPSTREAMS' } })); return;
  }
  const suffix = incoming.pathname.slice(prefix.length) || '/';
  const normalizedSuffix = selectedBase.endsWith('/v1') && suffix.startsWith('/v1/') ? suffix.slice(3) : suffix;
  const target = `${selectedBase}${normalizedSuffix}${incoming.search}`;
  const headers = {};
  for (const key of ['accept', 'authorization', 'content-type', 'openai-organization', 'openai-project', 'x-opencode-session']) if (request.headers[key]) headers[key] = request.headers[key];
  if (!goRoute && !request.headers['x-market-ai-upstream'] && process.env.OPENCODE_API_KEY) headers.authorization = `Bearer ${process.env.OPENCODE_API_KEY}`;
  if(goRoute){
    if(!/^Bearer\s+\S+$/i.test(headers.authorization||'')){response.writeHead(401,{'Content-Type':'application/json',...aiCors});response.end(JSON.stringify({error:{message:'请填写 OpenCode Go 备用 API Key'}}));return;}
    headers['user-agent']='IMGLOBAL-Market-Dashboard/1.0';
  }
  const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await requestBody(request);
  const upstream = await fetch(target, { method: request.method, headers, body, duplex: body ? 'half' : undefined, redirect:'manual', signal:AbortSignal.timeout(120000) });
  response.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || 'application/json', ...aiCors, 'x-market-ai-proxy': 'opencode', ...(upstream.headers.get('retry-after') ? { 'retry-after': upstream.headers.get('retry-after') } : {}) });
  if (upstream.body) Readable.fromWeb(upstream.body).pipe(response); else response.end();
}

async function geocodeProxy(request, response) {
  const incoming = new URL(request.url, 'http://localhost');
  const query = String(incoming.searchParams.get('q') || '').trim();
  if (!query) { response.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...localCors }); response.end(JSON.stringify({ error: { code: 'MISSING_QUERY', message: '缺少待解析的地址参数 q' } })); return; }
  const target = new URL(geocodeUpstream);
  incoming.searchParams.forEach((value, key) => target.searchParams.set(key, value));
  if (!target.searchParams.get('format')) target.searchParams.set('format', 'jsonv2');
  if (!target.searchParams.get('addressdetails')) target.searchParams.set('addressdetails', '1');
  if (!target.searchParams.get('limit')) target.searchParams.set('limit', '5');
  if (!target.searchParams.get('accept-language')) target.searchParams.set('accept-language', 'zh-CN');
  const requestJson = async (url, timeoutMs) => {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeoutMs);
    try { const upstream = await fetch(url, { headers: { Accept: 'application/json', 'Accept-Language': 'zh-CN', 'User-Agent': process.env.NOMINATIM_USER_AGENT || 'IMGLOBAL-Market-Dashboard/1.0 (geocode proxy)' }, signal: controller.signal }); if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`); return await upstream.json(); }
    finally { clearTimeout(timer); }
  };
  let nominatimFailure = '';
  try {
    const payload = await requestJson(target, 6500);
    if (Array.isArray(payload) && payload.length) { response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600, stale-while-revalidate=86400', 'x-market-geocode-proxy': 'nominatim', ...localCors }); response.end(JSON.stringify(payload)); return; }
    nominatimFailure = '无结果';
  } catch (error) { nominatimFailure = error?.name === 'AbortError' ? '超时' : String(error?.message || error); }
  if (String(process.env.PHOTON_FALLBACK_ENABLED ?? 'true').toLowerCase() === 'false') {
    response.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...localCors }); response.end(JSON.stringify({ error: { code: 'NOMINATIM_UNAVAILABLE', message: `Nominatim ${nominatimFailure || '不可用'}；Photon 备用服务尚未授权启用` } })); return;
  }
  try {
    const photon = new URL(photonUpstream); photon.searchParams.set('q', query); photon.searchParams.set('limit', incoming.searchParams.get('limit') || '5');
    const payload = await requestJson(photon, 8000), hits = (Array.isArray(payload?.features) ? payload.features : []).map(feature => { const p=feature?.properties||{}, c=feature?.geometry?.coordinates||[]; return {lon:String(c[0]??''),lat:String(c[1]??''),display_name:[p.name,p.street,p.district,p.city,p.state,p.country].filter(Boolean).join(', '),addresstype:p.type==='house'?'house':p.osm_key==='building'?'building':p.street?'road':p.type||'',class:p.osm_key||'place',type:p.osm_value||p.type||'',_provider:'photon',address:{house_number:p.housenumber||'',road:p.street||'',suburb:p.district||'',city:p.city||'',state:p.state||'',country:p.country||'',postcode:p.postcode||''}}; }).filter(hit=>Number.isFinite(Number(hit.lon))&&Number.isFinite(Number(hit.lat)));
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600, stale-while-revalidate=86400', 'x-market-geocode-proxy': 'photon', 'x-market-geocode-fallback': nominatimFailure, ...localCors }); response.end(JSON.stringify(hits));
  } catch (error) {
    response.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...localCors }); response.end(JSON.stringify({ error: { code: 'UPSTREAM_UNAVAILABLE', message: `Nominatim ${nominatimFailure || '不可用'}；Photon ${error?.name === 'AbortError' ? '超时' : error?.message || error}` } }));
  }
}

const server = createServer(async (request, response) => {
  try {
    if (request.url.startsWith('/api/geocode')) {
      if (!['GET', 'OPTIONS'].includes(request.method)) { response.writeHead(405, { Allow: 'GET, OPTIONS' }); response.end(); return; }
      if (request.method === 'OPTIONS') { response.writeHead(204, { Allow: 'GET, OPTIONS', ...localCors }); response.end(); return; }
      await geocodeProxy(request, response); return;
    }
    if (request.url.startsWith('/api/opencode/')) {
      const origin=request.headers.origin;
      if (origin && origin!=='null' && origin!==`http://127.0.0.1:${port}` && origin!==`http://localhost:${port}`) {
        response.writeHead(403); response.end('Origin not allowed'); return;
      }
      if (!['GET', 'POST', 'OPTIONS'].includes(request.method)) { response.writeHead(405, { Allow: 'GET, POST, OPTIONS' }); response.end(); return; }
      if (request.method === 'OPTIONS') { response.writeHead(204, { Allow: 'GET, POST, OPTIONS', ...aiCors }); response.end(); return; }
      if (request.url==='/api/opencode/status' && request.method==='GET') {
        response.writeHead(200, { 'Content-Type':'application/json', ...aiCors });
        response.end(JSON.stringify({service:'market-ai-local-proxy',upstreams:[...allowedUpstreams],serverKey:Boolean(String(process.env.OPENCODE_API_KEY || '').trim())})); return;
      }
      await proxy(request, response); return;
    }
    const file = safeFile(new URL(request.url, 'http://localhost').pathname);
    if (!file || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(404); response.end('Not found'); return; }
    response.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    createReadStream(file).pipe(response);
  } catch (error) {
    response.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', ...aiCors });
    response.end(JSON.stringify({ error: { message: `OpenCode 代理失败：${error.message || error}` } }));
  }
});

server.listen(port, '127.0.0.1', () => console.log(`看板：http://127.0.0.1:${port}/index.html`));
