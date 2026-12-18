import { NextRequest, NextResponse } from 'next/server';
import { buildVisit, createCalendar, createVisit, visitView } from './calendar';
import { bootstrap } from './config';
import { TOKEN_LIFETIME_SECONDS } from '../agora';
import { browserSession, calendarCookie, COOKIE, DentalError, sharedBrowserMode } from './state';
import { openSession, sharedConfigured, sharedGrant, updateSession } from './shared-store';
import { browserTools, toolOrigin } from './tools';

export function setBrowserCookie(request: NextRequest, response: NextResponse, id: string) {
  const name = calendarCookie(request);
  const framed = name !== COOKIE;
  response.cookies.set(name, id, {
    httpOnly: true, sameSite: framed ? 'none' : 'strict', partitioned: framed, secure: request.nextUrl.protocol === 'https:', path: '/', maxAge: 7200,
  });
}

export async function browserBootstrap(request: NextRequest) {
  if (!sharedBrowserMode()) {
    const session = browserSession(request, true);
    return { id: session.id, data: bootstrap(session) };
  }

  const owner = toolOrigin() && sharedConfigured() ? await openSession(request) : undefined;
  return {
    id: owner?.id,
    data: {
      mode: 'browser', configuration: { source: 'none', ready: false, missing: [] },
      settingsEnabled: false, toolsEnabled: Boolean(owner), frontDeskTransfer: false,
      campaigns: [], visits: owner?.session.visits.map(visitView) ?? [],
    },
  };
}

export async function startBrowserVisit(request: NextRequest) {
  const origin = toolOrigin();
  if (!origin) return;
  if (!sharedBrowserMode()) {
    const session = browserSession(request, true);
    const visit = createVisit(createCalendar(), session.id, 'browser');
    return { id: session.id, visit, tools: browserTools(origin, visit.calendar, visit.capability) };
  }

  if (!sharedConfigured()) return;
  // A tab may have been open for almost two hours before its first call.
  const callLifetime = TOKEN_LIFETIME_SECONDS * 1000;
  const { id, ref } = await openSession(request, callLifetime);
  const visit = buildVisit(createCalendar(), ref, 'browser');
  visit.expires = Date.now() + callLifetime;
  await updateSession(ref, visits => {
    // Bound the encrypted session while preserving other tabs' active calls.
    if (visits.length >= 20) {
      const old = visits.findIndex(v => v.outcome || v.expires <= Date.now());
      if (old < 0) throw new DentalError('Too many active reminders. Try again later.', 429);
      visits.splice(old, 1);
    }
    visits.push(visit);
  });
  const grant = sharedGrant(visit);
  return { id, visit, tools: browserTools(origin, visit.calendar, grant.capability, grant.secret) };
}
