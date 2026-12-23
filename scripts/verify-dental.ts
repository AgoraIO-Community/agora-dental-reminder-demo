import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { setBrowserCookie } from '../lib/dental/browser';
import { calendarCookie } from '../lib/dental/state';
import { bootstrap, parseConfig } from '../lib/dental/config';
import { browserSession, COOKIE, DentalError, sameOrigin, view } from '../lib/dental/state';
import { parseCampaign, campaignPayload, createCampaign, ownedCampaign } from '../lib/dental/campaigns';
import { createCalendar, createVisit, executeTool, visitByCapability } from '../lib/dental/calendar';
import { phoneTools, browserTools, toolSecret } from '../lib/dental/tools';
import { verifyWebhook, handleWebhook } from '../lib/dental/webhooks';
import { POST as reviewOnScreen } from '../app/api/dental/visits/[id]/review/route';
import { POST as inviteAgent } from '../app/api/invite-agent/route';
async function main() {
    const now = Date.now(), id = '12345678-1234-1234-1234-123456789012';
    const previous = process.env.REDIS_URL;
    process.env.REDIS_URL = 'redis://localhost:6379';
    try {
      const preview = new NextRequest('https://demo.test/api/dental/bootstrap?embed=true', { headers: { 'sec-fetch-site': 'same-origin' } });
      const response = new NextResponse();
      setBrowserCookie(preview, response, id);
      const cookie = response.headers.get('set-cookie')!;
      for (const expected of ['__Host-dental-preview=', 'Secure', 'HttpOnly', 'SameSite=none', 'Partitioned'])
        assert.ok(cookie.toLowerCase().includes(expected.toLowerCase()), expected);
      for (const url of ['http://demo.test/?embed=true', 'https://demo.test/'])
        assert.equal(calendarCookie(new NextRequest(url, { headers: { 'sec-fetch-site': 'same-origin' } })), COOKIE);
      assert.equal(calendarCookie(new NextRequest(preview.url, { headers: { 'sec-fetch-site': 'cross-site' } })), COOKIE);
    } finally {
      if (previous === undefined) delete process.env.REDIS_URL;
      else process.env.REDIS_URL = previous;
    }
    const input = { requestId: id, contacts: [{ phone: '+14155550123' }], scheduledAt: null, confirmed: true };
    assert.equal(parseCampaign(input, now).contacts.length, 1);
    for (const change of [{ confirmed: false }, { contacts: [] }, { contacts: Array(6).fill({ phone: '+14155550123' }) }, { contacts: [{ phone: '+14155550123' }, { phone: '+14155550123' }] }, { contacts: [{ phone: '5551234' }] }, { scheduledAt: new Date(now + 300001).toISOString() }, { scheduledAt: new Date(now - 1).toISOString() }])
        assert.throws(() => parseCampaign({ ...input, ...change }, now), DentalError);
    const config = parseConfig({ number: '+14155550100', hostname: 'demo.pstn.twilio.com' });
    assert.equal(config.port, 5061);
    assert.equal(config.transport, 'tls');
    assert.throws(() => parseConfig({ ...config, username: 'user' }));
    assert.throws(() => parseConfig({ ...config, hostname: 'https://evil.test/path' }));
    const one = browserSession(new NextRequest('http://localhost:3000/api/dental/bootstrap'), true);
    const two = browserSession(new NextRequest('http://localhost:3000/api/dental/bootstrap'), true);
    sameOrigin(new NextRequest('http://localhost:3000/api/dental/settings', {method:'POST',headers:{host:'127.0.0.1:3000',origin:'http://127.0.0.1:3000','content-type':'application/json'}}));
    assert.notEqual(one.id, two.id);
    assert.equal(bootstrap(one).mode, 'browser');
    assert.throws(() => sameOrigin(new NextRequest('http://localhost:3000/api/dental/settings', { method: 'POST', headers: { origin: 'https://evil.test', 'content-type': 'application/json' } })));
    const calendar = createCalendar();
    const pending = createVisit(calendar, one.id, 'browser');
    executeTool('verifyPatientIdentity', pending, { dateOfBirth: pending.patient.dateOfBirth });
    const screen = (reviewId: unknown, decision: string) => reviewOnScreen(
        new NextRequest('https://demo.test/api/dental/visits/' + pending.id + '/review', {
            method: 'POST', body: JSON.stringify({ reviewId, decision }),
            headers: { origin: 'https://demo.test', 'content-type': 'application/json', cookie: COOKIE + '=' + one.id },
        }), { params: Promise.resolve({ id: pending.id }) });
    const proposal = executeTool('prepareCancellation', pending, {});
    executeTool('respondToReview', pending, { reviewId: proposal.reviewId, decision: 'decline' });
    const stale = await screen(proposal.reviewId, 'confirm');
    assert.equal(stale.status, 409, 'a stale click must not announce cancellation to the agent');
    assert.equal((await stale.json()).result, 'decline');
    const retry = executeTool('prepareCancellation', pending, {});
    const kept = await screen(retry.reviewId, 'decline');
    assert.equal(kept.status, 200);
    assert.equal((await kept.json()).status, 'kept_original');
    const cancelling = executeTool('prepareCancellation', pending, {});
    const saved = await screen(cancelling.reviewId, 'confirm');
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).appointment.status, 'cancelled');
    const fixture = createVisit(calendar, 'verify-owner', 'browser');
    assert.throws(() => visitByCapability('forged'));
    assert.equal(executeTool('getAppointment', fixture, {}).status, 'verification_required');
    const tools = phoneTools('https://tools.example', calendar);
    assert.equal(tools.length, 9);
    assert.equal(tools[0].server.headers?.Authorization, `Bearer ${toolSecret}`);
    // Phone tool calls must send the capability and every argument the tool route reads.
    for (const tool of tools) {
        const body = tool.server.body as Record<string, unknown> | undefined;
        assert.equal(body?.capability, '{{args.capability}}', `${tool.name} must send body.capability`);
        const args = Object.keys((tool.parameters as { properties: Record<string, unknown> }).properties);
        assert.deepEqual(Object.keys(body ?? {}).sort(), args.sort(), `${tool.name} body must map every argument`);
        for (const key of args) assert.equal(body?.[key], `{{args.${key}}}`);
    }
    assert.equal(tools.find(tool => tool.name === 'verifyPatientIdentity')?.server.body?.dateOfBirth, '{{args.dateOfBirth}}');
    assert.ok(tools.every(tool => /^[a-zA-Z][a-zA-Z0-9]{0,63}$/.test(tool.name)), 'Platform tool names are camelCase letters and digits');
    const browser = browserTools('https://tools.example', calendar, fixture.capability);
    assert.equal(browser[0].server.headers?.['X-Dental-Visit'], fixture.capability);
    assert.equal(JSON.stringify(browser.map(tool => tool.function)).includes(fixture.capability), false, 'browser capability stays out of model-visible schema');
    verifyWebhook('test', createHmac('sha256', 'secret').update('test').digest('hex'), 'secret');
    assert.throws(() => verifyWebhook('changed', 'bad', 'secret'));
    process.env.NEXT_PUBLIC_AGORA_APP_ID = 'a'.repeat(32);
    process.env.NEXT_AGORA_APP_CERTIFICATE = 'b'.repeat(32);
    one.config = {...config,username:'demo',password:'private-sip-test'};
    // GA numbers and campaigns require HTTP Basic REST credentials; phone mode reports them as missing.
    assert.equal(bootstrap(one).mode, 'incomplete', 'phone mode needs Agora Customer ID and Customer Secret');
    assert.ok(bootstrap(one).configuration.missing.includes('Agora Customer ID and Customer Secret'));
    process.env.AGORA_CUSTOMER_ID = 'customer-id-test';
    process.env.AGORA_CUSTOMER_SECRET = 'customer-secret-test';
    assert.equal(bootstrap(one).mode, 'phone');
    const calls: {
        url: string;
        body: Record<string, unknown>;
    }[] = [];
    const authorizations: string[] = [];
    const originalFetch = globalThis.fetch;
    // The launcher and the browser agent must agree on the available mode.
    let toolCount = -1;
    globalThis.fetch = async (_input, init) => {
        // v3 POST /sessions/ephemeral carries the pipeline under agent.pipeline.
        const { agent } = JSON.parse(String(init?.body));
        toolCount = agent.pipeline.llm.tools?.length ?? 0;
        return Response.json({ agent_session_id: 'mock-browser', status: 'running', create_ts: 1 }, { status: 201 });
    };
    for (const origin of ['', '   ', 'http://localhost:3000', 'https://tools.example/path', 'bad url', 'https://tools.example']) {
        process.env.AGENT_TOOL_SERVER_URL = origin;
        const enabled = origin === 'https://tools.example';
        const response = await inviteAgent(new NextRequest('https://demo.test/api/invite-agent', {
            method: 'POST', body: JSON.stringify({ channel_name: 'dental-test', requester_id: '1234' }),
        }));
        assert.equal(response.status, 200, origin);
        assert.equal(Boolean((await response.json()).dental_visit_id), enabled);
        assert.equal(bootstrap(two).toolsEnabled, enabled);
        assert.equal(toolCount, enabled ? 9 : 0);
    }
    process.env.AGENT_TOOL_SERVER_URL = 'https://tools.example/path';
    assert.equal(bootstrap(one).mode, 'incomplete', 'malformed tool configuration must not silently start billable calls');
    await assert.rejects(createCampaign(one, input), DentalError);
    delete process.env.AGENT_TOOL_SERVER_URL;
    globalThis.fetch = async (input, init) => {
        const url = String(input);
        const body = JSON.parse(String(init?.body ?? '{}'));
        calls.push({ url, body });
        authorizations.push(new Headers(init?.headers).get('authorization') ?? '');
        if (url.endsWith('/agents'))
            return Response.json({ agent_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', agent_name: body.agent_name, create_ts: now / 1000, update_ts: now / 1000 }, { status: 201 });
        if (url.endsWith('/numbers'))
            return Response.json({ number_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', number: config.number, sip_trunk: { hostname: config.hostname, port: 5061, transport: 'tls' } }, { status: 201 });
        if (url.endsWith('/campaigns'))
            return Response.json({ campaign_id: 'cccccccc-cccc-cccc-cccc-cccccccccccc', name: body.name, agent_id: body.agent_id, status: 'running', transport: body.transport, schedule: body.schedule, counts: { contacts: 1, pending: 0, calling: 1, completed: 0, failed: 0, canceled: 0 }, create_ts: now / 1000 }, { status: 201 });
        throw new Error('Unexpected network ' + url);
    };
    try {
        const campaign = await createCampaign(one, input);
        assert.equal(campaign.status, 'running', campaign.message);
        assert.equal(calls.length, 3);
        assert.ok(authorizations.slice(-3).every(value => value === 'Basic ' + Buffer.from('customer-id-test:customer-secret-test').toString('base64')), 'platform calls use HTTP Basic REST credentials');
        const agent = calls[0].body as { instructions: string; variables: Record<string, unknown>; greeting: { text: string } };
        assert.match(agent.greeting.text, /automated assistant/);
        assert.ok(agent.variables.patient_first_name && agent.variables.fixture_capability);
        assert.doesNotMatch(agent.instructions, /Cleaning and exam|Routine checkup|Filling follow-up|Whitening/, 'appointment details only come from tools after verification');
        const values = (calls[2].body.contacts as { values: Record<string, string> }[])[0].values;
        assert.equal(visitByCapability(values.fixture_capability).patient.first, values.patient_first_name);
        assert.equal(((calls[2].body.transport as { call_policy: { end_call: { on_voicemail: boolean } } }).call_policy.end_call.on_voicemail), false, 'voicemail keeps the call open for the callback message');
        assert.equal(calls[2].url.startsWith('https://agents.api.agora.io/v1/projects/'), true, 'GA v3 host without the preview prefix');
        assert.deepEqual((calls[2].body.transport as {
            from: string[];
        }).from, ['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb']);
        assert.equal((await createCampaign(one, input)).id, id);
        assert.equal(calls.length, 3, 'repeat request must not redial');
        assert.throws(() => ownedCampaign(two, id));
        assert.equal(JSON.stringify(view(campaign)).includes('private-sip-test'), false);
        const scheduled = { ...campaign, scheduledAt: new Date(Math.ceil((now + 60000) / 60000) * 60000).toISOString() };
        const payload = campaignPayload(scheduled, 'number');
        assert.equal(payload.schedule.mode, 'scheduled');
        if (payload.schedule.mode === 'scheduled')
            assert.equal(payload.schedule.timezone, 'UTC');
        await handleWebhook({ noticeId: 'session-test', eventType: 1001, sid: 'sid', payload: { agent_session_id: 'sid', agent_name: campaign.providerName, transport: { type: 'telephony', direction: 'outbound', from_number: config.number, to_number: '+14155550123' } } });
        await handleWebhook({ noticeId: 'ring-test', eventType: 1201, sid: 'sid', payload: { agent_session_id: 'sid', direction: 'outbound', from_number: config.number, to_number: '+14155550123', state: 'ringing', occurred_at_ms: now } });
        assert.equal(campaign.contacts[0].callStatus, 'ringing');
        await handleWebhook({ noticeId: 'foreign-test', eventType: 1201, sid: 'sid', payload: { agent_session_id: 'sid', direction: 'outbound', from_number: config.number, to_number: '+14155550999', state: 'answered', occurred_at_ms: now + 1 } });
        assert.equal(campaign.contacts[0].callStatus, 'ringing');
        // Use independent recipients to exercise terminal events with and without a prior answer.
        const endCall = async (suffix: number, fields: Record<string, unknown>, answerFirst = false) => {
            const sid = 'call-' + suffix;
            const phone = '+1415555020' + suffix;
            campaign.contacts.push({ phone });
            const details = { direction: 'outbound', from_number: config.number, to_number: phone };
            const send = (state: string, offset: number, extra = {}) => handleWebhook({
                noticeId: sid + state, eventType: 1201, sid,
                payload: { agent_session_id: sid, ...details, occurred_at_ms: now + offset, state, ...extra },
            });
            await handleWebhook({ noticeId: sid, eventType: 1001, sid, payload: {
                agent_session_id: sid, agent_name: campaign.providerName, transport: { type: 'telephony', ...details },
            } });
            if (answerFirst) await send('answered', 1);
            await send('ended', 2, fields);
            const contact = () => view(campaign).contacts.find(row => row.phone.endsWith(phone.slice(-4)))!;
            assert.equal(contact().status, 'ended');
            return { contact, send };
        };
        assert.equal((await endCall(1, {}, true)).contact().connection, 'Answered');
        assert.equal((await endCall(2, { hangup_reason: 'NO_ANSWER', duration_seconds: 0 })).contact().connection, 'No answer');
        assert.equal((await endCall(3, { duration_seconds: 12 })).contact().connection, 'Answered');
        const late = await endCall(4, { hangup_reason: 'UNKNOWN_REASON' });
        assert.equal(late.contact().connection, 'Unknown');
        await late.send('answered', 1);
        assert.equal(late.contact().status, 'ended');
        assert.equal(late.contact().connection, 'Answered');
        const active = visitByCapability(values.fixture_capability);
        executeTool('verifyPatientIdentity', active, { dateOfBirth: active.patient.dateOfBirth });
        const review = executeTool('prepareCancellation', active, {});
        await handleWebhook({ noticeId: 'vm-test', eventType: 1201, sid: 'sid', payload: {
            agent_session_id: 'sid', direction: 'outbound', from_number: config.number, to_number: '+14155550123',
            state: 'ended', hangup_reason: 'VOICE_MAIL', occurred_at_ms: now + 2,
        } });
        assert.equal(view(campaign).contacts[0].connection, 'Voicemail');
        assert.equal(executeTool('getAppointment', active, {}).status, 'not_available');
        assert.equal(bootstrap(one).visits.find(v => v.id === active.id)?.review, null);
        assert.equal(executeTool('respondToReview', active, { reviewId: review.reviewId, decision: 'confirm' }).status, 'not_available');
        const uncertainSession = browserSession(new NextRequest('http://localhost:3000/api/dental/bootstrap'), true);
        uncertainSession.config = config;
        let attempts = 0;
        globalThis.fetch = async () => { attempts++; throw new Error('simulated lost provider response'); };
        const uncertain = await createCampaign(uncertainSession, input);
        assert.equal(uncertain.status, 'uncertain');
        const previousAttempts = attempts;
        await createCampaign(uncertainSession, input);
        assert.equal(attempts, previousAttempts, 'uncertain request must not be resubmitted');
        await assert.rejects(createCampaign(uncertainSession, {...input,requestId:'99999999-9999-9999-9999-999999999999'}));
    }
    finally {
        globalThis.fetch = originalFetch;
    }
    console.log('Dental validation, isolation, tool confirmation, webhook binding and SDK serialization passed (mocked; no calls placed).');
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
