import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../../market-cloud/functions/api/geocode.js', import.meta.url), 'utf8');
const { onRequest } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const calls = [], mockFetch = async (url, options) => { calls.push({ url: String(url), headers: Object.fromEntries(new Headers(options.headers)) }); return new Response(JSON.stringify([{ lon: '114.0579', lat: '22.5431', display_name: '深圳市福田区测试大厦', addresstype: 'building' }]), { status: 200, headers: { 'Content-Type': 'application/json' } }); };
try {
  const ok = await onRequest({ request: new Request('https://dashboard.example/api/geocode?q=深圳市福田区测试大厦'), env: {}, fetch: mockFetch });
  const okPayload = await ok.json();
  assert.equal(ok.status, 200, JSON.stringify(okPayload)); assert.equal(okPayload[0].lat, '22.5431'); assert.equal(calls.length, 1); assert.match(calls[0].url, /nominatim\.openstreetmap\.org\/search/); assert.match(calls[0].url, /q=%E6%B7%B1%E5%9C%B3/);
  const fallbackCalls = [], fallbackFetch = async (url, options) => { fallbackCalls.push(String(url)); if(String(url).includes('nominatim.openstreetmap.org'))throw new TypeError('fetch failed'); return new Response(JSON.stringify({type:'FeatureCollection',features:[{properties:{name:'测试大厦',street:'测试路',city:'深圳市',state:'广东省',country:'中国',type:'house',osm_key:'building',osm_value:'yes'},geometry:{coordinates:[114.0579,22.5431]}}]}), {status:200,headers:{'Content-Type':'application/json'}}); };
  const fallback = await onRequest({ request: new Request('https://dashboard.example/api/geocode?q=深圳市测试大厦'), env: {PHOTON_FALLBACK_ENABLED:'true'}, fetch: fallbackFetch }), fallbackPayload = await fallback.json();
  assert.equal(fallback.status, 200, JSON.stringify(fallbackPayload)); assert.equal(fallback.headers.get('X-Market-Geocode-Proxy'),'photon'); assert.equal(fallbackPayload[0]._provider,'photon'); assert.equal(fallbackPayload[0].address.road,'测试路'); assert.equal(fallbackCalls.length,2);
  const missing = await onRequest({ request: new Request('https://dashboard.example/api/geocode'), env: {} }); assert.equal(missing.status, 400); assert.equal((await missing.json()).error.code, 'MISSING_QUERY');
  const preflight = await onRequest({ request: new Request('https://dashboard.example/api/geocode', { method: 'OPTIONS' }), env: {} }); assert.equal(preflight.status, 204);
  console.log(JSON.stringify({ ok: true, proxyRequests: calls.length, fallbackRequests:fallbackCalls.length, fallbackProvider:fallback.headers.get('X-Market-Geocode-Proxy'), missingQuery: missing.status, preflight: preflight.status }, null, 2));
} finally {}
