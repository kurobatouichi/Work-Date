import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../../market-cloud/functions/api/opencode/[[path]].js', import.meta.url), 'utf8');
const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const { onRequest } = await import(moduleUrl);

const calls = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  const body = options.body ? await new Response(options.body).text() : '';
  calls.push({ url: String(url), method: options.method, headers: Object.fromEntries(options.headers), body });
  if (String(url).endsWith('/v1/models')) {
    return new Response(JSON.stringify({ data: [{ id: 'qa-model' }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  }
  return new Response(JSON.stringify({ error: { message: 'upstream rejected' } }), {
    status: 429,
    headers: { 'Content-Type': 'application/json', 'Retry-After': '8' },
  });
};

try {
  const env = { OPENCODE_UPSTREAM: 'https://opencode.internal', OPENCODE_API_KEY: 'server-secret' };
  const models = await onRequest({ request: new Request('https://dashboard.example/api/opencode/v1/models', { headers: { Authorization: 'Bearer browser-key' } }), env });
  assert.equal(models.status, 200);
  assert.deepEqual(await models.json(), { data: [{ id: 'qa-model' }] });
  assert.equal(models.headers.get('X-Market-AI-Proxy'), 'opencode');
  assert.equal(models.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(calls[0].url, 'https://opencode.internal/v1/models');
  assert.equal(calls[0].headers.authorization, 'Bearer server-secret');

  const completion = await onRequest({
    request: new Request('https://dashboard.example/api/opencode/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer browser-key', 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'qa-model', messages: [] }),
    }),
    env: { OPENCODE_UPSTREAM: 'https://opencode.internal' },
  });
  assert.equal(completion.status, 429);
  assert.equal(completion.headers.get('Retry-After'), '8');
  assert.equal(completion.headers.get('X-Market-AI-Proxy'), 'opencode');
  assert.equal((await completion.json()).error.message, 'upstream rejected');
  assert.equal(calls[1].url, 'https://opencode.internal/v1/chat/completions');
  assert.equal(calls[1].headers.authorization, 'Bearer browser-key');
  assert.match(calls[1].body, /qa-model/);

  const preflight = await onRequest({ request: new Request('https://dashboard.example/api/opencode/v1/models', { method: 'OPTIONS' }), env });
  assert.equal(preflight.status, 204);
  assert.equal(calls.length, 2);

  const unconfigured = await onRequest({ request: new Request('https://dashboard.example/api/opencode/v1/models'), env: {} });
  assert.equal(unconfigured.status, 503);
  assert.match((await unconfigured.json()).error.message, /OPENCODE_UPSTREAM/);

  console.log(JSON.stringify({ ok: true, actualRequests: calls.map(({ url, method }) => ({ url, method })), preflight: preflight.status, upstreamErrorPreserved: completion.status }, null, 2));
} finally {
  globalThis.fetch = originalFetch;
}
