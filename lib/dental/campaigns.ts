import { createHash } from 'node:crypto';
import { AgoraClient, AgoraV3Error, V3Error, type V3 } from 'agora-agents';
import { RUNTIME_PROFILE } from '../runtime-profile';
import { createCalendar, createVisit } from './calendar';
import { dentalPrompt, phoneGreeting, phoneTools, toolOrigin } from './tools';
import { configuration, validatePhone } from './config';
import { BrowserSession, Campaign, Contact, DentalError, publish } from './state';
// Numbers and campaigns are PSTN operations: agora-agents 3 sends them only with HTTP Basic
// authentication (Agora Console RESTful API Customer ID and Customer Secret).
export function platformClient() { return new AgoraClient({ appId: process.env.NEXT_PUBLIC_AGORA_APP_ID!, customerId: process.env.AGORA_CUSTOMER_ID!, customerSecret: process.env.AGORA_CUSTOMER_SECRET!, maxRetries: 0, timeoutInSeconds: 20 }); }
export function parseCampaign(body: Record<string, unknown>, now = Date.now(), validateTime = true) {
    if (body.confirmed !== true)
        throw new DentalError('Review and confirm the exact recipients and call time.');
    if (typeof body.requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.requestId))
        throw new DentalError('A stable request UUID is required.');
    if (!Array.isArray(body.contacts) || body.contacts.length < 1 || body.contacts.length > 5)
        throw new DentalError('This demo accepts one to five phone numbers.');
    const contacts: Contact[] = body.contacts.map(value => { if (!value || typeof value !== 'object')
        throw new DentalError('Invalid contact.'); const row = value as Record<string, unknown>; const phone = validatePhone(row.phone); const name = typeof row.name === 'string' ? row.name.trim() : undefined; if (name && name.length > 80)
        throw new DentalError('Contact name is too long.'); return { phone, name }; });
    if (new Set(contacts.map(c => c.phone)).size !== contacts.length)
        throw new DentalError('Each phone number must appear only once.');
    let scheduledAt: string | null = null;
    if (body.scheduledAt !== null && body.scheduledAt !== undefined) {
        if (typeof body.scheduledAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(body.scheduledAt))
            throw new DentalError('Use an ISO timestamp with a timezone.');
        const time = Date.parse(body.scheduledAt);
        if (!Number.isFinite(time) || (validateTime && (time < now || time > now + 300000)))
            throw new DentalError('Schedule the call within the next five minutes.');
        scheduledAt = new Date(time).toISOString();
    }
    return { id: body.requestId, contacts, scheduledAt, fingerprint: createHash('sha256').update(JSON.stringify({ contacts, scheduledAt })).digest('hex') };
}
export function campaignPayload(c: Campaign, numberId: string): V3.CampaignCreate {
    // Preview takes minute-resolution local times. UTC avoids DST ambiguity;
    // round upward so a scheduled call never starts before the confirmed instant.
    const start = c.scheduledAt ? Math.ceil(Date.parse(c.scheduledAt) / 60000) * 60000 : null;
    const frontDesk = process.env.DENTAL_FRONT_DESK_NUMBER?.trim();
    return { name: c.providerName, agent_id: c.config.agentId!, transport: { type: 'telephony', from: [numberId], call_policy: {
                max_ring_duration_ms: 30000, max_call_duration_ms: 300000, max_silence_duration_ms: 30000,
                // Keep talking on voicemail (on_voicemail false) so the agent leaves a detail-free callback message,
                // then ends through reportCallOutcome; also end when the caller asks or an automated assistant answers.
                end_call: { on_user_request: true, on_ai_assistant: true, on_voicemail: false },
                ...(frontDesk ? { transfer_enabled: true, transfer: [{ to: frontDesk, condition: 'Agora Harbor Dental front desk staff. Transfer after transferToFrontDesk saves a briefing, when the caller wants a person, cannot be verified, or has clinical, billing or insurance questions.' }] } : {}),
            } }, contacts: c.contacts.map(p => ({ phone: p.phone, values: { fixture_capability: p.capability!, patient_first_name: p.patientFirstName! } })), schedule: start ? { mode: 'scheduled', timezone: 'UTC', start: new Date(start).toISOString().slice(0, 16), end: new Date(start + c.contacts.length * 330000 + 60000).toISOString().slice(0, 16) } : { mode: 'immediate' }, lifecycle: { max_duration_ms: 300000 }, pacing: { max_concurrent: 1, max_calls_per_second: 1 } };
}
// Browser and phone paths share the v3 managed MiniMax model ID (hyphenated, e.g. speech-2.6-turbo).
export const PLATFORM_TTS_MODEL = RUNTIME_PROFILE.synthesis.model;
/** Phone call settings: filler speech while tools run and a re-prompt after silence. */
export function phoneAgent(c: Campaign, origin: string | undefined, calendar: ReturnType<typeof createCalendar>): V3.AgentCreateInput {
    const instructions = origin
        ? dentalPrompt('phone', '{{patient_first_name}}') + '\nPrivate tool capability: {{fixture_capability}}. Include it as capability in every tool call and never speak it.'
        : 'You are Riley, an automated reminder assistant for fictional Agora Harbor Dental in Boston. No appointment service is connected: say you are calling with a general reminder to check upcoming appointments, give the front desk number (617) 555-0142, share no appointment details and do not claim anything was saved. Wrong person or voicemail: give only the clinic name and number, then end.';
    return { agent_name: c.providerName, instructions, greeting: { mode: 'text', text: phoneGreeting() },
        variables: { fixture_capability: { type: 'str', required: true }, patient_first_name: { type: 'str', required: true } },
        filler_words: { enabled: true, trigger: { mode: 'fixed_time', response_wait_ms: 1500 }, content: { mode: 'static', phrases: ['One moment while I check.', 'Let me look at the schedule.', 'Just a second.'], selection_rule: 'shuffle' } },
        pipeline: { mode: 'cascaded',
            silence_config: { enabled: true, timeout_ms: 8000, action: 'speak', content: 'Are you still there?' },
            asr: { vendor: 'deepgram', model: RUNTIME_PROFILE.recognition.model, language: RUNTIME_PROFILE.recognition.language, credential: { mode: 'managed' } },
            llm: { vendor: 'openai', model: RUNTIME_PROFILE.reasoning.model, credential: { mode: 'managed' }, params: { max_tokens: 256, temperature: 0.3 }, tools: origin ? phoneTools(origin, calendar) : undefined },
            tts: { vendor: 'minimax', credential: { mode: 'managed' }, params: { model: PLATFORM_TTS_MODEL, voice_setting: { voice_id: RUNTIME_PROFILE.synthesis.voice, speed: 1 } } } } };
}
function accept(c: Campaign, response: V3.CampaignResponse) { c.providerId = response.campaign_id; c.status = response.status ?? 'uncertain'; c.message = response.status === 'completed' ? 'Campaign processing completed; this does not prove every recipient answered.' : undefined; }
export async function createCampaign(s: BrowserSession, body: Record<string, unknown>) {
    const prior = typeof body.requestId === 'string' ? s.campaigns.get(body.requestId) : undefined;
    const input = parseCampaign(body, Date.now(), !prior);
    const existing = s.campaigns.get(input.id);
    if (existing) {
        if (existing.fingerprint !== input.fingerprint)
            throw new DentalError('This request ID was already used with different recipients or time.', 409);
        return existing;
    }
    const current = configuration(s);
    if (!current.ready || !current.config)
        throw new DentalError('Complete phone configuration before placing calls.', 409);
    if ([...s.campaigns.values()].some(c => ['submitting', 'uncertain', 'scheduled', 'running', 'paused'].includes(c.status)))
        throw new DentalError('Finish or cancel the current campaign before starting another.', 409);
    if (s.campaigns.size >= 10)
        throw new DentalError('This browser demo has reached its campaign limit.');
    const c: Campaign = { ...input, owner: s.id, status: 'submitting', createdAt: new Date().toISOString(), providerName: `dental-${s.id}-${input.id}`, config: { ...current.config } };
    s.campaigns.set(c.id, c);
    publish(s);
    const client = platformClient();
    try {
        const origin = toolOrigin();
        // One fictional clinic calendar per campaign; each contact gets a random patient and existing booking in it.
        const calendar = createCalendar();
        for (const contact of c.contacts) {
            const visit = createVisit(calendar, s.id, 'phone', contact.phone);
            contact.capability = visit.capability;
            contact.patientFirstName = visit.patient.first;
        }
        publish(s);
        const saved = await client.agents.create(phoneAgent(c, origin, calendar), { maxRetries: 0 });
        c.config.agentId = saved.agent_id;
        let numberId = c.config.numberId;
        if (!numberId) {
            const imported = await client.numbers.create({ number: c.config.number, description: `Dental demo ${s.id}`, sip_trunk: { hostname: c.config.hostname, transport: c.config.transport, port: c.config.port, auth: c.config.username ? { username: c.config.username, password: c.config.password! } : undefined } }, { maxRetries: 0 });
            if (!imported.number_id)
                throw new Error('The number import returned no number ID.');
            numberId = imported.number_id;
            c.config.numberId = numberId;
            s.importedNumberId = numberId;
            if (s.config)
                s.config.numberId = numberId;
        }
        const result = await client.campaigns.create({ ...campaignPayload(c, numberId), idempotencyKey: c.id }, { maxRetries: 0 });
        accept(c, result);
    }
    catch (error) {
        const rejected = error instanceof DentalError ||
            (error instanceof AgoraV3Error && ['validation', 'configuration'].includes(error.category)) ||
            (error instanceof V3Error && error.statusCode >= 400 && error.statusCode < 500 && error.statusCode !== 409);
        c.status = rejected ? 'failed' : 'uncertain';
        c.message = rejected
            ? 'The request was rejected before a campaign was accepted. Check your Platform and SIP configuration.'
            : 'The provider outcome is uncertain. Do not submit another campaign. Use Check status to reconcile, or inspect Agora Console.';
    }
    publish(s);
    return c;
}
export function ownedCampaign(s: BrowserSession, id: string) { const c = s.campaigns.get(id); if (!c)
    throw new DentalError('Campaign not found.', 404); return c; }
export async function reconcile(s: BrowserSession, c: Campaign) { const client = platformClient(); if (c.providerId)
    accept(c, await client.campaigns.get({ id: c.providerId }, { timeoutInSeconds: 5 }));
else {
    let scanned = 0;
    for await (const row of client.campaigns.listAll({ limit: 100, order: 'create_ts.desc' })) {
        if (row.name === c.providerName && row.agent_id === c.config.agentId) {
            accept(c, row);
            break;
        }
        if (++scanned >= 1000)
            break;
    }
} publish(s); return c; }
export async function cancel(s: BrowserSession, c: Campaign) { if (!c.providerId)
    await reconcile(s, c); if (!c.providerId)
    throw new DentalError('Cannot safely cancel until the provider campaign is identified. Check Agora Console; do not retry creation.', 409); accept(c, await platformClient().campaigns.cancel({ id: c.providerId, idempotencyKey: `cancel-${c.id}` }, { maxRetries: 0 })); c.message = 'Pending calls canceled. Calls already in progress may continue.'; publish(s); return c; }
