// Check a fresh browser's calendar and SSE connection without inviting an agent.
import assert from 'node:assert/strict';

const origin = new URL(process.argv[2]).origin;
const bypass = process.env.VERCEL_AUTOMATION_BYPASS;
const headers = new Headers();
if (bypass) headers.set('x-vercel-protection-bypass', bypass);
const get = path => fetch(origin + '/api/dental/' + path, {
  headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000),
});

const boot = await get('bootstrap');
assert.equal(boot.status, 200, 'Dental bootstrap failed');
const config = await boot.json();
assert.equal(config.toolsEnabled, true, 'Expected appointment tools. Check REDIS_URL and AGENT_TOOL_SERVER_URL.');
assert.equal(config.settingsEnabled, false, 'Expected the shared browser deployment');
const cookie = boot.headers.getSetCookie().find(value => value.startsWith('dental-session='));
assert.ok(cookie, 'Missing browser session');
headers.set('cookie', cookie.split(';')[0]);
const events = await get('events');
assert.equal(events.status, 200, 'Cannot open the appointment stream');
const reader = events.body.pipeThrough(new TextDecoderStream()).getReader();
try {
  let buffer = '';
  while (!buffer.includes('\n\n')) {
    const { done, value } = await reader.read();
    assert.ok(!done, 'Appointment stream ended before its first snapshot');
    buffer += value;
  }
  const snapshot = buffer.match(/^event: snapshot\ndata: (.+)$/m);
  assert.ok(snapshot, 'Missing initial appointment snapshot');
  const data = JSON.parse(snapshot[1]);
  assert.ok(data.visits.length === 0 && data.campaigns.length === 0, 'Expected an isolated demo session');
} finally {
  await reader.cancel();
}
console.log('Dental calendar and isolated browser stream ready.');
