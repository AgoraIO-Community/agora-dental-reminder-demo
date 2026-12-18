import { randomUUID, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
export class DentalError extends Error {
    constructor(message: string, public status = 400, public code = 'invalid_request') { super(message); }
}
export type Contact = {
    phone: string;
    name?: string;
    capability?: string;
    patientFirstName?: string;
    callStatus?: string;
    connection?: 'Answered' | 'No answer' | 'Not connected' | 'Voicemail' | 'Unknown';
};
export type PhoneConfig = {
    number: string;
    hostname: string;
    transport: 'tls' | 'tcp' | 'udp';
    port: number;
    username?: string;
    password?: string;
    agentId?: string;
    numberId?: string;
};
export type CampaignStatus = 'submitting' | 'uncertain' | 'scheduled' | 'running' | 'paused' | 'completed' | 'canceled' | 'failed';
export type Campaign = {
    id: string;
    owner: string;
    fingerprint: string;
    status: CampaignStatus;
    createdAt: string;
    scheduledAt: string | null;
    contacts: Contact[];
    providerId?: string;
    message?: string;
    providerName: string;
    config: PhoneConfig;
};
export type BrowserSession = {
    id: string;
    expires: number;
    importedNumberId?: string;
    config?: PhoneConfig;
    campaigns: Map<string, Campaign>;
    listeners: Set<() => void>;
};
const globalState = globalThis as typeof globalThis & {
    dentalSessions?: Map<string, BrowserSession>;
};
const sessions: Map<string, BrowserSession> = globalState.dentalSessions ??= new Map<string, BrowserSession>();
export const COOKIE = 'dental-session';
// The single-process phone adapter owns SIP credentials and live provider handles.
// Keep that state out of the public, multi-instance browser deployment.
export function sharedBrowserMode() {
    return Boolean(process.env.VERCEL_ENV || process.env.VERCEL || process.env.REDIS_URL?.trim());
}

// Only the shared browser deployment can opt in. Never relax phone-session cookies.
export function calendarCookie(request: NextRequest) {
    const framed = sharedBrowserMode() && request.nextUrl.protocol === 'https:' &&
        request.nextUrl.searchParams.get('embed') === 'true' &&
        request.headers.get('sec-fetch-site') === 'same-origin';
    return framed ? '__Host-dental-preview' : COOKIE;
}

export function browserSession(request: NextRequest, create = false): BrowserSession {
    if (sharedBrowserMode()) throw new DentalError('Phone mode requires a dedicated single-server deployment.', 403);
    const id = request.cookies.get(COOKIE)?.value;
    let session = id ? sessions.get(id) : undefined;
    if (session && session.expires < Date.now()) {
        sessions.delete(session.id);
        session = undefined;
    }
    if (!session && !create)
        throw new DentalError('Your demo session expired. Reload before continuing.', 401, 'session_expired');
    if (!session) {
        for (const [key, value] of sessions)
            if (value.expires < Date.now())
                sessions.delete(key);
        if (sessions.size >= 200)
            throw new DentalError('Demo is busy. Try again later.', 503);
        session = { id: randomUUID(), expires: Date.now() + 2 * 60 * 60 * 1000, campaigns: new Map(), listeners: new Set() };
        sessions.set(session.id, session);
    }
    return session;
}
export function sameOrigin(request: NextRequest) {
    const origin = request.headers.get('origin');
    if (!origin || !['http:', 'https:'].includes(new URL(origin).protocol) || new URL(origin).host !== (request.headers.get('host') ?? new URL(request.url).host) || request.headers.get('sec-fetch-site') === 'cross-site')
        throw new DentalError('Same-origin request required.', 403);
    if (!request.headers.get('content-type')?.startsWith('application/json'))
        throw new DentalError('JSON required.', 415);
}
export async function jsonBody(request: NextRequest): Promise<Record<string, unknown>> {
    const raw = await request.text();
    if (raw.length > 16384)
        throw new DentalError('Request is too large.', 413);
    try {
        const body = JSON.parse(raw);
        if (!body || Array.isArray(body) || typeof body !== 'object')
            throw new Error();
        return body;
    }
    catch {
        throw new DentalError('Invalid JSON.');
    }
}
export function errorResponse(error: unknown) { return NextResponse.json({ error: error instanceof DentalError ? error.message : 'The provider request could not be completed. Check server configuration.', code: error instanceof DentalError ? error.code : 'provider_error' }, { status: error instanceof DentalError ? error.status : 502 }); }
export function maskPhone(phone: string) { return phone.slice(0, 2) + ' ••• ••• ' + phone.slice(-4); }
export function view(c: Campaign) {
    return {
        id: c.id, status: c.status, createdAt: c.createdAt, scheduledAt: c.scheduledAt, providerId: c.providerId, message: c.message,
        contacts: c.contacts.map(p => ({
            name: p.name, phone: maskPhone(p.phone), status: p.callStatus ?? c.status,
            connection: p.callStatus === 'ended' ? p.connection : undefined,
        })),
    };
}
export function snapshot(s: BrowserSession) { return { campaigns: [...s.campaigns.values()].map(view) }; }
export function publish(s: BrowserSession) { for (const listener of s.listeners)
    listener(); }
export function allSessions() { return sessions.values(); }
export function sessionById(id: string) { const session = sessions.get(id); return session && session.expires >= Date.now() ? session : undefined; }
export function equalSecret(a: string, b: string) { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); }
