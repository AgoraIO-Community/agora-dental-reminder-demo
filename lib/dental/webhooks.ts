import { createHmac } from 'node:crypto';
import { allSessions, BrowserSession, Campaign, DentalError, equalSecret, publish } from './state';
import { reconcile } from './campaigns';
import { endPhoneVisit } from './calendar';
type Event = {
    noticeId: string;
    eventType: number;
    sid: string;
    payload: Record<string, unknown>;
};
type Binding = {
    session: BrowserSession;
    campaign: Campaign;
    phone: string;
    lastTime: number;
};
const root = globalThis as typeof globalThis & {
    dentalEvents?: {
        seen: Map<string, number>;
        bindings: Map<string, Binding>;
        early: Map<string, Event[]>;
    };
};
const state: NonNullable<typeof root.dentalEvents> = root.dentalEvents ??= { seen: new Map(), bindings: new Map(), early: new Map() };
export function verifyWebhook(raw: string, signature: string, secret: string) { if (!secret || !equalSecret(createHmac('sha256', secret).update(raw).digest('hex'), signature))
    throw new DentalError('Invalid webhook signature.', 401); }
export async function handleWebhook(event: Event) {
    if (!event || typeof event.noticeId !== 'string' || typeof event.sid !== 'string' || !event.payload || typeof event.payload !== 'object')
        throw new DentalError('Invalid webhook envelope.');
    const now = Date.now();
    for (const [id, time] of state.seen)
        if (time < now - 7200000)
            state.seen.delete(id);
    if (state.seen.has(event.noticeId))
        return;
    if (state.seen.size > 10000)
        throw new DentalError('Webhook capacity reached.', 503);
    state.seen.set(event.noticeId, now);
    const p = event.payload;
    if (p.agent_session_id !== event.sid)
        return;
    if (event.eventType === 1001) {
        const transport = p.transport as Record<string, unknown> | undefined;
        if (transport?.type !== 'telephony' || transport.direction !== 'outbound')
            return;
        for (const session of allSessions())
            for (const campaign of session.campaigns.values()) {
                if (p.agent_name !== campaign.providerName || transport.from_number !== campaign.config.number)
                    continue;
                const contact = campaign.contacts.find(c => c.phone === transport.to_number);
                if (!contact)
                    continue;
                const old = state.bindings.get(event.sid);
                if (!old)
                    state.bindings.set(event.sid, { session, campaign, phone: contact.phone, lastTime: 0 });
                const pending = state.early.get(event.sid) ?? [];
                state.early.delete(event.sid);
                for (const early of pending)
                    await applyTelephony(early);
                publish(session);
            }
    }
    else if (event.eventType === 1201) {
        if (!state.bindings.has(event.sid)) {
            if (state.early.size < 500) {
                const list = state.early.get(event.sid) ?? [];
                if (list.length < 10)
                    list.push(event);
                state.early.set(event.sid, list);
            }
            return;
        }
        await applyTelephony(event);
    }
}
async function applyTelephony(event: Event) {
    const binding = state.bindings.get(event.sid);
    if (!binding)
        return;
    const p = event.payload;
    if (p.from_number !== binding.campaign.config.number || p.to_number !== binding.phone || p.direction !== 'outbound' || typeof p.occurred_at_ms !== 'number')
        return;
    const contact = binding.campaign.contacts.find(c => c.phone === binding.phone);
    if (!contact)
        return;
    if (!['starting', 'calling', 'ringing', 'answered', 'transferred', 'ended'].includes(String(p.state)))
        return;
    // Event 1201 can arrive out of order. Preserve evidence of a connection
    // without reopening an ended call or triggering another campaign refresh.
    const answered = p.state === 'answered' || p.state === 'transferred';
    if (contact.callStatus === 'ended') {
        if (answered && contact.connection === 'Unknown') {
            contact.connection = 'Answered';
            publish(binding.session);
        }
        return;
    }
    if (answered) contact.connection = 'Answered';
    if (p.state !== 'ended' && p.occurred_at_ms < binding.lastTime)
        return;
    if (p.state === 'ended') {
        if (p.hangup_reason === 'VOICE_MAIL') contact.connection = 'Voicemail';
        else if (contact.connection === 'Answered' || (typeof p.duration_seconds === 'number' && p.duration_seconds > 0))
            contact.connection = 'Answered';
        else if (p.hangup_reason === 'NO_ANSWER') contact.connection = 'No answer';
        else contact.connection = p.duration_seconds === 0 ? 'Not connected' : 'Unknown';
    }
    binding.lastTime = p.occurred_at_ms;
    contact.callStatus = String(p.state);
    if (p.state === 'ended' && contact.capability) endPhoneVisit(contact.capability, p.hangup_reason === 'VOICE_MAIL');
    publish(binding.session);
    // A terminal call event triggers one aggregate refresh, not a browser polling loop.
    if (p.state === 'ended')
        try {
            await reconcile(binding.session, binding.campaign);
        }
        catch {
            binding.campaign.message = 'Call ended; aggregate status could not be refreshed. Use Check status.';
            publish(binding.session);
        }
}
