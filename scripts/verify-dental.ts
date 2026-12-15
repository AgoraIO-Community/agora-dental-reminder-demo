import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { NextRequest } from 'next/server';
import { bootstrap, parseConfig } from '../lib/dental/config';
import { browserSession, DentalError, sameOrigin, view } from '../lib/dental/state';
import { parseCampaign, campaignPayload, createCampaign, ownedCampaign } from '../lib/dental/campaigns';
import { createCalendar, createVisit, executeTool, visitByCapability } from '../lib/dental/calendar';
import { phoneTools, browserTools, toolSecret } from '../lib/dental/tools';
import { verifyWebhook, handleWebhook } from '../lib/dental/webhooks';
async function main() {
    const now = Date.now(), id = '12345678-1234-1234-1234-123456789012';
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
    const fixture = createVisit(calendar, 'verify-owner', 'browser');
    assert.throws(() => visitByCapability('forged'));
    assert.equal(executeTool('getAppointment', fixture, {}).status, 'verification_required');
    const tools = phoneTools('https://tools.example', calendar);
    assert.equal(tools.length, 9);
    assert.equal(tools[0].server.headers?.Authorization, `Bearer ${toolSecret}`);
    assert.ok(tools.every(tool => /^[a-zA-Z][a-zA-Z0-9]{0,63}$/.test(tool.name)), 'Platform tool names are camelCase letters and digits');
    const browser = browserTools('https://tools.example', calendar, fixture.capability);
    assert.equal(browser[0].server.headers?.['X-Dental-Visit'], fixture.capability);
    assert.equal(JSON.stringify(browser.map(tool => tool.function)).includes(fixture.capability), false, 'browser capability stays out of model-visible schema');
    verifyWebhook('test', createHmac('sha256', 'secret').update('test').digest('hex'), 'secret');
    assert.throws(() => verifyWebhook('changed', 'bad', 'secret'));
    process.env.NEXT_PUBLIC_AGORA_APP_ID = 'a'.repeat(32);
    process.env.NEXT_AGORA_APP_CERTIFICATE = 'b'.repeat(32);
    one.config = {...config,username:'demo',password:'private-sip-test'};
    const calls: {
        url: string;
        body: Record<string, unknown>;
    }[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
        const url = String(input);
        const body = JSON.parse(String(init?.body ?? '{}'));
        calls.push({ url, body });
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
        assert.equal(campaign.status, 'running');
        assert.equal(calls.length, 3);
        const agent = calls[0].body as { instructions: string; variables: Record<string, unknown>; greeting: { text: string } };
        assert.match(agent.greeting.text, /automated assistant/);
        assert.ok(agent.variables.patient_first_name && agent.variables.fixture_capability);
        assert.doesNotMatch(agent.instructions, /Cleaning and exam|Routine checkup|Filling follow-up|Whitening/, 'appointment details only come from tools after verification');
        const values = (calls[2].body.contacts as { values: Record<string, string> }[])[0].values;
        assert.equal(visitByCapability(values.fixture_capability).patient.first, values.patient_first_name);
        assert.equal(((calls[2].body.transport as { call_policy: { voicemail: { mode: string } } }).call_policy.voicemail.mode), 'continue');
        assert.equal(calls[2].url.includes('/conversational-ai/v1/projects/'), true);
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
