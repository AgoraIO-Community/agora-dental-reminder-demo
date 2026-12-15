import { NextRequest, NextResponse } from 'next/server';
import { browserSession, COOKIE, errorResponse } from '@/lib/dental/state';
import { bootstrap } from '@/lib/dental/config';
export const runtime = 'nodejs';
export async function GET(request: NextRequest) { try {
    const s = browserSession(request, true);
    const response = NextResponse.json(bootstrap(s), { headers: { 'Cache-Control': 'no-store' } });
    response.cookies.set(COOKIE, s.id, { httpOnly: true, sameSite: 'strict', secure: request.nextUrl.protocol === 'https:', path: '/', maxAge: 7200 });
    return response;
}
catch (error) {
    return errorResponse(error);
} }
