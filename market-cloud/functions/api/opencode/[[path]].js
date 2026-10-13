const PROXY_PREFIX = '/api/opencode';
const GO_UPSTREAM = 'https://opencode.ai/zen/go/v1';
const DEFAULT_UPSTREAM = 'https://bob-api.com/v1';
const ALLOWED_METHODS = new Set(['GET', 'POST', 'OPTIONS']);
const REQUEST_HEADERS = new Set([
  'accept',
  'authorization',
  'content-type',
  'openai-organization',
  'openai-project',
  'user-agent',
  'x-opencode-session',
]);
const RESPONSE_HEADERS = new Set([
  'cache-control',
  'content-encoding',
  'content-language',
  'content-type',
  'etag',
  'retry-after',
  'x-request-id',
]);

function jsonResponse(payload, status) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function upstreamUrl(requestUrl, upstream, prefix = PROXY_PREFIX) {
  const incoming = new URL(requestUrl);
  if (!incoming.pathname.startsWith(`${prefix}/`)) {
    throw new Error('代理路径不正确');
  }
  const target = new URL(upstream);
  const upstreamBasePath = target.pathname.replace(/\/$/, '');
  const suffix = incoming.pathname.slice(prefix.length);
  const normalizedSuffix = upstreamBasePath.endsWith('/v1') && suffix.startsWith('/v1/') ? suffix.slice(3) : suffix;
  target.pathname = `${upstreamBasePath}${normalizedSuffix}`.replace(/\/{2,}/g, '/');
  target.search = incoming.search;
  return target;
}

function upstreamHeaders(request, env) {
  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (REQUEST_HEADERS.has(key.toLowerCase())) headers.set(key, value);
  });
  headers.delete('Origin');
  headers.delete('Referer');
  headers.delete('Cookie');
  return headers;
}

function downstreamHeaders(response) {
  const headers = new Headers();
  response.headers.forEach((value, key) => {
    if (RESPONSE_HEADERS.has(key.toLowerCase())) headers.set(key, value);
  });
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Market-AI-Proxy', 'opencode');
  return headers;
}

export async function onRequest(context) {
  const { request, env = {} } = context;
  const pathname = new URL(request.url).pathname;
  const goRoute = pathname.startsWith(`${PROXY_PREFIX}/go/`);
  if (goRoute && !['/v1/models','/v1/chat/completions','/v1/messages','/v1/responses'].includes(pathname.slice(`${PROXY_PREFIX}/go`.length))) {
    return jsonResponse({error:{message:'备用代理接口不存在'}},404);
  }
  if (!ALLOWED_METHODS.has(request.method)) {
    return jsonResponse({ error: { message: '仅支持 GET、POST 和 OPTIONS' } }, 405);
  }
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { Allow: 'GET, POST, OPTIONS', 'Cache-Control': 'no-store' },
    });
  }
  if (new URL(request.url).pathname === `${PROXY_PREFIX}/status`) {
    return jsonResponse({
      service: 'market-ai-cloud-proxy',
      configured: true,
      upstream: env.OPENCODE_UPSTREAM ? 'environment' : 'default',
      clientKey: true,
      goProxy: true,
      serverKey: Boolean(String(env.OPENCODE_API_KEY || '').trim()),
    }, 200);
  }
  const clientAuthorization = request.headers.get('Authorization') || '';
  const serverKey = goRoute ? '' : String(env.OPENCODE_API_KEY || '').trim();
  const authorization = /^Bearer\s+\S+$/i.test(clientAuthorization)
    ? clientAuthorization
    : serverKey ? `Bearer ${serverKey}` : '';
  if (!authorization) {
    return jsonResponse({ error: { message: goRoute ? '请填写 OpenCode Go 备用 API Key；备用连接不使用主连接密钥' : '请在看板 AI 配置中填写该渠道的 API Key' } }, 401);
  }

  try {
    const target = upstreamUrl(request.url, goRoute ? GO_UPSTREAM : env.OPENCODE_UPSTREAM || DEFAULT_UPSTREAM, goRoute ? `${PROXY_PREFIX}/go` : PROXY_PREFIX);
    const headers = upstreamHeaders(request, env);
    if (goRoute) headers.set('User-Agent','IMGLOBAL-Market-Dashboard/1.0');
    if (!headers.has('Authorization')) headers.set('Authorization', authorization);
    const response = await fetch(target, {
      method: request.method,
      headers,
      body: request.method === 'GET' ? undefined : request.body,
      redirect: 'manual',
      signal: AbortSignal.timeout(120000),
    });
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: downstreamHeaders(response),
    });
  } catch (error) {
    return jsonResponse({ error: { message: `OpenCode 代理请求失败：${error.message || error}` } }, 502);
  }
}
