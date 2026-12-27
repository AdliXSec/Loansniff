import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { makeServer, readOrigins } from '../server.mjs';

const PAGE = 'https://page.example';
let model;
let site;
let url;
let answer;
const listen = async (server) => {
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return `http://127.0.0.1:${server.address().port}`;
};
before(async () => {
  model = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const [status, body] = answer(Buffer.concat(chunks).toString());
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(body);
  });
  site = makeServer({ modelUrl: await listen(model), origins: [PAGE], perMinute: 12, behindProxy: true });
  url = await listen(site);
});
after(() => { for (const server of [model, site]) { server.close(); server.closeAllConnections(); } });
const post = (body, headers = {}, to = url) => fetch(`${to}/api/check`, { method: 'POST', body, headers: { 'Content-Type': 'application/json', ...headers } });

test('the server passes questions on and hides what goes wrong inside', async () => {
  answer = (body) => [200, body];
  const good = await post('{"parts":["é"]}');
  assert.equal(good.status, 200);
  assert.equal(good.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await good.json(), { parts: ['é'] });
  answer = () => [500, 'Traceback: /srv/secret'];
  assert.equal(await (await post('{}')).text(), '{"error":"bad request"}');
  answer = () => [503, '{}'];
  assert.equal((await post('{}')).status, 503);
  assert.equal((await post('x'.repeat(48_001))).status, 413);
  assert.equal((await fetch(`${url}/api/check`)).status, 405);
  assert.equal((await post('{}', { 'Content-Type': 'text/plain' })).status, 415);
});

test('only the page may ask from a browser', async () => {
  answer = () => [200, '{}'];
  const good = await post('{}', { Origin: PAGE, 'X-Forwarded-For': '7.7.7.7' });
  assert.equal(good.status, 200);
  assert.equal(good.headers.get('access-control-allow-origin'), PAGE);
  const first = await fetch(`${url}/api/check`, { method: 'OPTIONS', headers: { Origin: PAGE, 'Access-Control-Request-Method': 'POST' } });
  assert.equal(first.status, 204);
  assert.equal(first.headers.get('access-control-allow-headers'), 'Content-Type');
  for (const origin of ['https://page.example.evil.com', 'http://page.example', 'null']) {
    const bad = await post('{}', { Origin: origin, 'X-Forwarded-For': '7.7.7.7' });
    assert.equal(bad.status, 403, origin);
    assert.equal(bad.headers.get('access-control-allow-origin'), null);
  }
  assert.deepEqual(readOrigins(' https://a.app/, https://b.app ,'), ['https://a.app', 'https://b.app']);
});

test('one address cannot keep the model busy, and cannot pretend to be another', async () => {
  answer = () => [200, '{}'];
  const statuses = [];
  for (let i = 0; i < 14; i++) statuses.push((await post('{}', { 'X-Forwarded-For': `1.1.1.${i}, 9.9.9.9` })).status);
  assert.equal(statuses.filter((x) => x === 200).length, 12);
  assert.equal(statuses.at(-1), 429);
  assert.equal((await post('{}', { 'X-Forwarded-For': '8.8.8.8' })).status, 200);
});

test('without a model the API says so', async () => {
  const alone = makeServer();
  const where = await listen(alone);
  assert.equal((await post('{}', {}, where)).status, 503);
  assert.equal((await fetch(`${where}/health`)).status, 200);
  assert.equal((await fetch(`${where}/server.mjs`)).status, 404);
  alone.close();
  alone.closeAllConnections();
});
