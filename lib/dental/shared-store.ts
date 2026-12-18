import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import type { NextRequest } from 'next/server';
import type { Visit } from './calendar';
import { calendarCookie, DentalError, equalSecret } from './state';

// Only fictional browser visits belong here. A request may arrive at any instance.
type Session = { expires: number; visits: Visit[] };
const lifetime = 2 * 60 * 60 * 1000;
const runtime = globalThis as typeof globalThis & { dentalRedis?: Redis };

export function sharedConfigured() {
  const url = URL.parse(process.env.REDIS_URL?.trim() ?? '');
  return Boolean(url?.hostname && ['redis:', 'rediss:'].includes(url.protocol) && process.env.NEXT_AGORA_APP_CERTIFICATE?.trim());
}

function unavailable() {
  return new DentalError('The demo calendar is unavailable. Please try again.', 503, 'calendar_unavailable');
}

function client() {
  if (!sharedConfigured()) throw unavailable();
  if (!runtime.dentalRedis) {
    const redis = new Redis(process.env.REDIS_URL!.trim(), {
      connectTimeout: 2500, commandTimeout: 3000, maxRetriesPerRequest: 0,
      autoResendUnfulfilledCommands: false, retryStrategy: () => null,
    });
    redis.on('error', () => {}); // Connection errors can include the Redis address.
    redis.on('end', () => {
      if (runtime.dentalRedis === redis) delete runtime.dentalRedis;
    });
    runtime.dentalRedis = redis;
  }
  return runtime.dentalRedis;
}

function derive(label: string) {
  const cert = process.env.NEXT_AGORA_APP_CERTIFICATE;
  if (!cert) throw unavailable();
  return createHmac('sha256', cert)
    .update(['dental:v1', process.env.VERCEL_ENV || 'local', process.env.NEXT_PUBLIC_AGORA_APP_ID, label].join(':'))
    .digest();
}

// The lookup reference can travel in a callback without giving Agora the browser cookie.
export function sharedGrant(visit: Visit) {
  const capability = visit.owner + '.' + visit.capability;
  return { capability, secret: derive('tool:' + capability).toString('hex') };
}

export function verifyGrant(headers: Headers) {
  const grant = headers.get('x-dental-visit') ?? '';
  if (!/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(grant) ||
      !equalSecret(headers.get('authorization') ?? '', 'Bearer ' + derive('tool:' + grant).toString('hex'))) {
    throw new DentalError('Unauthorized tool call.', 401);
  }
  const [ref, capability] = grant.split('.');
  return { ref, capability };
}

const key = (ref: string) => 'dental:browser:v1:' + ref;
const expired = () => new DentalError('Your demo session expired. Reload before continuing.', 401, 'session_expired');

function encode(ref: string, session: Session) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derive('store:' + ref), iv);
  const json = JSON.stringify(session, (_, value) => value instanceof Map ? [...value] : value);
  return Buffer.concat([iv, cipher.update(json), cipher.final(), cipher.getAuthTag()]).toString('base64');
}

function decode(ref: string, raw: string): Session {
  const bytes = Buffer.from(raw, 'base64');
  const cipher = createDecipheriv('aes-256-gcm', derive('store:' + ref), bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(-16));
  const json = Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString();
  const session: Session = JSON.parse(json, (name, value) => name === 'slots' ? new Map(value) : value);
  if (session.expires <= Date.now()) throw expired();
  return session;
}

export function ownerRef(request: NextRequest) {
  const cookie = request.cookies.get(calendarCookie(request))?.value;
  if (!cookie || !/^[0-9a-f-]{36}$/.test(cookie)) throw expired();
  return derive('owner:' + cookie).toString('hex');
}

export async function readSession(ref: string) {
  const raw = await client().get(key(ref));
  if (!raw) throw expired();
  return decode(ref, raw);
}

export async function openSession(request: NextRequest, minimumRemaining = 0) {
  const id = request.cookies.get(calendarCookie(request))?.value;
  if (id) {
    try {
      const ref = ownerRef(request);
      const session = await readSession(ref);
      if (session.expires > Date.now() + minimumRemaining) return { id, ref, session };
    } catch (error) {
      if (!(error instanceof DentalError && error.code === 'session_expired')) throw error;
    }
  }
  const fresh = randomUUID();
  const ref = derive('owner:' + fresh).toString('hex');
  const session: Session = { expires: Date.now() + lifetime, visits: [] };
  const created = await client().set(key(ref), encode(ref, session), 'PX', lifetime, 'NX');
  if (!created) throw unavailable();
  return { id: fresh, ref, session };
}

// Commit once and notify only after the write. An expired key can never be resurrected.
const compareAndSet = `
  if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
  redis.call('SET', KEYS[1], ARGV[2], 'KEEPTTL')
  redis.call('PUBLISH', KEYS[1], 'updated')
  return 1
`;

// Only synchronous calendar actions can be replayed on contention. Never retry an SDK call.
export async function updateSession<T>(ref: string, action: (visits: Visit[]) => T) {
  const redis = client();
  for (let n = 0; n < 5; n++) {
    const raw = await redis.get(key(ref));
    if (!raw) throw expired();
    const session = decode(ref, raw);
    const before = session.visits.map(v => ({ id: v.id, revision: v.revision }));
    const result = action(session.visits);
    if (before.length === session.visits.length && session.visits.every((v, i) => v.id === before[i].id && v.revision === before[i].revision)) return result;
    if (await redis.eval(compareAndSet, 1, key(ref), raw, encode(ref, session))) return result;
  }
  throw new DentalError('The appointment changed. Check the current appointment.', 409);
}

export async function watchSession(ref: string, onChange: () => void, onClose: () => void) {
  const subscriber = client().duplicate();
  subscriber.on('error', () => {});
  subscriber.on('message', onChange);
  try {
    await subscriber.subscribe(key(ref));
    subscriber.once('end', onClose);
    return () => subscriber.disconnect();
  } catch {
    subscriber.disconnect();
    throw unavailable();
  }
}
