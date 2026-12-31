// Exercise the actual Next handlers on different workers. Only the Agora transport is mocked.
import assert from 'node:assert/strict';
import { fork, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import Redis from 'ioredis';

const require = createRequire(import.meta.url);
const { NextRequest } = require('next/server');
const origin = 'https://dental.test';
const path = '/api/dental/';
const request = (url, cookie = '', body, headers = {}) => new NextRequest(origin + url, {
  headers: { cookie, origin, 'content-type': 'application/json', ...headers },
  ...(body && { method: 'POST', body: JSON.stringify(body) }),
});
const cookieOf = response => response.headers.get('set-cookie')?.split(';')[0] ?? '';
const params = fields => ({ params: Promise.resolve(fields) });

if (process.send) {
  const { POST } = require('../app/api/dental/tools/[tool]/route.ts');
  process.on('message', async ({ tool, headers, body }) => {
    const res = await POST(request(path + 'tools/' + tool, '', body, headers), params({ tool }));
    process.send({ ...await res.json(), http: res.status });
  });
} else {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  const password = randomBytes(24).toString('hex');
  const db = spawn('redis-server', ['--bind', '127.0.0.1', '--port', String(port),
    '--save', '', '--appendonly', 'no', '--requirepass', password], { stdio: 'ignore' });
  const dbReady = new Promise((_, reject) => db.on('error', reject));
  Object.assign(process.env, {
    VERCEL: '1', VERCEL_ENV: 'preview', AGENT_TOOL_SERVER_URL: origin,
    NEXT_PUBLIC_AGORA_APP_ID: 'a'.repeat(32), NEXT_AGORA_APP_CERTIFICATE: 'b'.repeat(32),
    REDIS_URL: 'redis://:' + password + '@127.0.0.1:' + port,
  });
  const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 10 });
  redis.on('error', () => {});
  const worker = () => fork(fileURLToPath(import.meta.url), [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  let other, reader;
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 25000);
  try {
    await Promise.race([redis.ping(), dbReady]);
    other = worker();
    const { GET: bootstrap } = require('../app/api/dental/bootstrap/route.ts');
    const { GET: events } = require('../app/api/dental/events/route.ts');
    const { POST: invite } = require('../app/api/invite-agent/route.ts');
    const { POST: review } = require('../app/api/dental/visits/[id]/review/route.ts');
    let tools;
    globalThis.fetch = async (url, init) => {
      assert.match(String(url), /\/join$/);
      tools = JSON.parse(init.body).properties.llm.tools ?? [];
      return Response.json({ agent_id: 'mock-agent', state: 'RUNNING' });
    };
    const boot = cookie => bootstrap(request(path + 'bootstrap', cookie));
    const start = async cookie => {
      const res = await invite(request('/api/invite-agent', cookie, { channel_name: randomUUID(), requester_id: '1234' }));
      const result = await res.json();
      assert.equal(res.status, 200);
      return { id: result.dental_visit_id, cookie: cookieOf(res) || cookie, tools };
    };
    const callback = async (session, tool, body = {}, extra = {}) => {
      const { headers, url } = session.tools.find(t => t.function.name === tool).server;
      assert.equal(url, origin + path + 'tools/' + tool);
      const reply = once(other, 'message', { signal: abort.signal });
      other.send({ tool, body, headers: { ...headers, ...extra } });
      return (await reply)[0];
    };
    const configuredUrl = process.env.REDIS_URL;
    for (const [url, callbackUrl] of [['', origin], ['https://bad.example', origin], [configuredUrl, ''], [configuredUrl, origin + '/path']]) {
      process.env.REDIS_URL = url;
      process.env.AGENT_TOOL_SERVER_URL = callbackUrl;
      assert.equal((await (await boot()).json()).toolsEnabled, false);
      const fallback = await start('');
      assert.equal(fallback.tools.length, 0);
      assert.equal(fallback.id, undefined);
    }
    process.env.REDIS_URL = configuredUrl;
    process.env.AGENT_TOOL_SERVER_URL = origin;
    const entry = await boot();
    const config = await entry.json();
    assert.equal(config.toolsEnabled, true);
    assert.equal(config.settingsEnabled, false);
    const settings = require('../app/api/dental/settings/route.ts');
    assert.equal((await settings.POST(request(path + 'settings', cookieOf(entry), {}))).status, 403);
    const [sessionKey] = await redis.keys('dental:browser:v1:*');
    assert.ok(sessionKey);
    const originalTtl = await redis.pttl(sessionKey);
    assert.ok(originalTtl > 0 && originalTtl <= 7200000);
    const first = await start(cookieOf(entry));
    assert.equal(first.tools.length, 10);
    assert.ok(first.id);
    const initial = await callback(first, 'getAppointment');
    assert.equal(initial.http, 200, 'the original tool headers must work on another worker');
    assert.equal(initial.status, 'verification_required');
    assert.equal(initial.appointment, undefined);
    assert.equal((await callback(first, 'getAppointment', {}, { Authorization: 'Bearer invalid' })).http, 401);
    const snapshot = async session => (await (await boot(session.cookie)).json()).visits.find(v => v.id === session.id);
    const before = await snapshot(first);
    assert.ok(before);
    const stored = await redis.get(sessionKey);
    for (const secret of [before.patient.dateOfBirth, first.id, first.cookie.split('=')[1]]) {
      assert.equal(stored.includes(secret), false, 'Redis must not expose visit details or browser credentials');
    }
    const serialized = JSON.stringify(before);
    for (const value of Object.values(first.tools[0].server.headers).filter(value => value !== 'application/json')) {
      assert.equal(serialized.includes(value), false, 'operator snapshots must not expose SDK grants');
    }
    const stranger = cookieOf(await boot());
    const decide = async (reviewId, decision, cookie = first.cookie) => {
      const res = await review(request(path + 'visits/' + first.id + '/review', cookie, { reviewId, decision }), params({ id: first.id }));
      return { ...await res.json(), http: res.status };
    };
    const stream = await events(request(path + 'events', first.cookie));
    assert.equal(stream.status, 200);
    reader = stream.body.getReader();
    const nextView = async revision => {
      while (true) {
        const { value, done } = await Promise.race([
          reader.read(), delay(5000, null, { ref: false }).then(() => { throw Error('SSE timed out'); }),
        ]);
        assert.equal(done, false);
        const data = new TextDecoder().decode(value).match(/^data: (.*)$/m);
        if (!data) continue;
        const visit = JSON.parse(data[1]).visits.find(v => v.id === first.id);
        if (visit?.revision >= revision) return visit;
      }
    };
    assert.equal((await nextView(1)).id, first.id);
    const dob = { dateOfBirth: before.patient.dateOfBirth };
    assert.equal((await callback(first, 'verifyPatientIdentity', dob)).status, 'verified');
    assert.equal((await nextView(2)).identity.verified, true);
    assert.equal((await callback(first, 'recordAttendance', { attendance: 'not_attending' })).status, 'recorded');
    assert.equal((await callback(first, 'clarifyBooking', { request: 'Move my current appointment.' })).status, 'replacement_choice_required');
    const choice = await nextView(4);
    const replace = cookie => review(request(path + 'visits/' + first.id + '/review', cookie, {
      choice: 'replace', revision: choice.revision,
    }), params({ id: first.id }));
    assert.equal((await replace(stranger)).status, 404);
    assert.equal((await replace(first.cookie)).status, 200);
    assert.equal((await replace(first.cookie)).status, 409);
    const slots = await callback(first, 'findOpenings', { date: 'any', period: 'any' });
    const { slotId } = slots.openings[0];
    const proposed = await callback(first, 'prepareReschedule', { slotId });
    assert.equal(proposed.status, 'confirmation_required');
    const pending = await nextView(7);
    assert.equal(pending.review.id, proposed.reviewId);
    assert.equal(pending.appointment.slotId, before.appointment.slotId);
    assert.equal((await decide(proposed.reviewId, 'confirm', stranger)).http, 404);
    const [voice, screen] = await Promise.all([
      callback(first, 'respondToReview', { reviewId: proposed.reviewId, decision: 'confirm' }),
      decide(proposed.reviewId, 'confirm'),
    ]);
    assert.equal(screen.status, 'confirmed');
    assert.ok(['already_decided', 'screen_confirmation_required'].includes(voice.status));
    const moved = await nextView(8);
    assert.equal(moved.appointment.slotId, slotId);
    assert.equal(moved.revision, 8);
    assert.equal(moved.review, null);
    await reader.cancel();
    other.kill();
    other = worker();
    assert.equal((await callback(first, 'getAppointment')).appointment.status, 'rescheduled');
    const cancel = await callback(first, 'prepareCancellation');
    assert.equal((await decide(cancel.reviewId, 'decline')).status, 'kept_original');
    assert.equal((await decide(cancel.reviewId, 'confirm')).http, 409);
    const cancelAgain = await callback(first, 'prepareCancellation');
    assert.equal((await callback(first, 'respondToReview', { reviewId: cancelAgain.reviewId, decision: 'confirm' })).status, 'confirmed');
    assert.equal((await snapshot(first)).appointment.status, 'cancelled');
    const reconnect = await events(request(path + 'events', first.cookie));
    reader = reconnect.body.getReader();
    assert.equal((await nextView(12)).appointment.status, 'cancelled');
    await reader.cancel();
    const second = await start(first.cookie);
    assert.notEqual(first.id, second.id);
    const swapped = { 'X-Dental-Visit': first.tools[0].server.headers['X-Dental-Visit'] };
    assert.equal((await callback(second, 'getAppointment', {}, swapped)).http, 401);
    assert.equal((await callback(second, 'getAppointment')).status, 'verification_required');
    for (const expected of ['not_matched', 'verification_locked']) {
      assert.equal((await callback(second, 'verifyPatientIdentity', { dateOfBirth: '1900-01-01' })).status, expected);
    }
    assert.equal((await callback(second, 'getAppointment')).status, 'verification_locked');
    assert.equal((await callback(first, 'reportCallOutcome', { outcome: 'completed' })).status, 'recorded');
    assert.equal((await callback(first, 'getAppointment')).status, 'not_available');
    const finalTtl = await redis.pttl(sessionKey);
    assert.ok(finalTtl > 0 && finalTtl < originalTtl, 'mutations must preserve the absolute expiry');
    await redis.pexpire(sessionKey, 1);
    await delay(20);
    assert.equal((await callback(second, 'getAppointment')).http, 401);
    assert.equal((await decide(proposed.reviewId, 'confirm')).http, 401);
    assert.equal((await events(request(path + 'events', first.cookie))).status, 401);
    assert.equal(await redis.exists(sessionKey), 0, 'expired session must stay expired');
    redis.disconnect();
    db.kill();
    await once(db, 'exit');
    const failed = await boot('');
    assert.ok(failed.status >= 500);
    assert.equal((await failed.text()).includes(password), false);
    const unavailable = await invite(request('/api/invite-agent', '', { channel_name: 'offline', requester_id: '1234' }));
    assert.ok(unavailable.status >= 500, 'a configured but offline store must not launch a broken appointment session');
    console.log('Two workers passed auth, live updates, reconnect, concurrent decisions, restart, isolation, lockout, TTL and outage tests.');
  } finally {
    clearTimeout(timeout);
    await reader?.cancel();
    other?.kill();
    redis.disconnect();
    db.kill();
  }
}
