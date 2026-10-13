const NOMINATIM_ENDPOINT = 'https://nominatim.openstreetmap.org/search';
const PHOTON_ENDPOINT = 'https://photon.komoot.io/api/';
const ALLOWED_METHODS = new Set(['GET', 'OPTIONS']);

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });
}
function errorResponse(code, message, status, query = '') { return jsonResponse({ error: { code, message, query } }, status); }

function photonPayload(payload) {
  return (Array.isArray(payload?.features) ? payload.features : []).map(feature => {
    const p = feature?.properties || {}, coordinates = feature?.geometry?.coordinates || [];
    return {
      lon: String(coordinates[0] ?? ''), lat: String(coordinates[1] ?? ''),
      display_name: [p.name, p.street, p.district, p.city, p.state, p.country].filter(Boolean).join(', '),
      addresstype: p.type === 'house' ? 'house' : p.osm_key === 'building' ? 'building' : p.street ? 'road' : p.type || '',
      class: p.osm_key || 'place', type: p.osm_value || p.type || '', _provider: 'photon',
      address: { house_number: p.housenumber || '', road: p.street || '', suburb: p.district || '', city: p.city || '', state: p.state || '', country: p.country || '', postcode: p.postcode || '' },
    };
  }).filter(hit => Number.isFinite(Number(hit.lon)) && Number.isFinite(Number(hit.lat)));
}

async function timedFetch(fetcher, url, options, timeoutMs) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeoutMs);
  try { return await fetcher(url, { ...options, signal: controller.signal }); }
  finally { clearTimeout(timer); }
}

export async function onRequest(context) {
  const { request, env } = context;
  const fetcher = typeof context.fetch === 'function' ? context.fetch : fetch;
  if (!ALLOWED_METHODS.has(request.method)) return errorResponse('METHOD_NOT_ALLOWED', '地理编码代理仅支持 GET 和 OPTIONS', 405);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET, OPTIONS', 'Cache-Control': 'no-store' } });
  const incoming = new URL(request.url), query = String(incoming.searchParams.get('q') || '').trim();
  if (!query) return errorResponse('MISSING_QUERY', '缺少待解析的地址参数 q', 400);
  if (query.length > 500) return errorResponse('QUERY_TOO_LONG', '地址长度超过 500 个字符', 400, query);
  const target = new URL(env?.NOMINATIM_ENDPOINT || NOMINATIM_ENDPOINT);
  for (const [key, value] of incoming.searchParams) target.searchParams.set(key, value);
  if (!target.searchParams.get('format')) target.searchParams.set('format', 'jsonv2');
  if (!target.searchParams.get('addressdetails')) target.searchParams.set('addressdetails', '1');
  if (!target.searchParams.get('limit')) target.searchParams.set('limit', '5');
  if (!target.searchParams.get('accept-language')) target.searchParams.set('accept-language', 'zh-CN');
  let nominatimFailure = '';
  try {
    const response = await timedFetch(fetcher, target.toString(), { headers: { Accept: 'application/json', 'Accept-Language': 'zh-CN', 'User-Agent': env?.NOMINATIM_USER_AGENT || 'IMGLOBAL-Market-Dashboard/1.0 (geocode proxy)' } }, 6500);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    if (!Array.isArray(payload)) throw new Error('返回格式无法识别');
    if (payload.length) return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400', 'X-Market-Geocode-Proxy': 'nominatim' } });
    nominatimFailure = '无结果';
  } catch (error) { nominatimFailure = error?.name === 'AbortError' ? '超时' : String(error?.message || error); }

  if (String(env?.PHOTON_FALLBACK_ENABLED ?? 'true').toLowerCase() === 'false') {
    return errorResponse('NOMINATIM_UNAVAILABLE', `Nominatim ${nominatimFailure || '不可用'}；Photon 备用服务尚未授权启用`, 502, query);
  }
  try {
    const photon = new URL(env?.PHOTON_ENDPOINT || PHOTON_ENDPOINT); photon.searchParams.set('q', query); photon.searchParams.set('limit', incoming.searchParams.get('limit') || '5');
    const response = await timedFetch(fetcher, photon.toString(), { headers: { Accept: 'application/json', 'User-Agent': env?.NOMINATIM_USER_AGENT || 'IMGLOBAL-Market-Dashboard/1.0 (geocode proxy)' } }, 8000);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = photonPayload(await response.json());
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400', 'X-Market-Geocode-Proxy': 'photon', 'X-Market-Geocode-Fallback': nominatimFailure } });
  } catch (error) {
    return errorResponse('UPSTREAM_UNAVAILABLE', `Nominatim ${nominatimFailure || '不可用'}；Photon ${error?.name === 'AbortError' ? '超时' : error?.message || error}`, 502, query);
  }
}
