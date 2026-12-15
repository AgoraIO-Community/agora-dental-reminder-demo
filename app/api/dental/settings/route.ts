import { NextRequest, NextResponse } from 'next/server';
import { browserSession, errorResponse, jsonBody, sameOrigin } from '@/lib/dental/state';
import { bootstrap, parseConfig } from '@/lib/dental/config';
export const runtime = 'nodejs';
export async function POST(request: NextRequest) { try {
    sameOrigin(request);
    const s = browserSession(request);
    s.config = parseConfig(await jsonBody(request));
    return NextResponse.json(bootstrap(s));
}
catch (error) {
    return errorResponse(error);
} }
export async function DELETE(request: NextRequest) { try {
    sameOrigin(request);
    const s = browserSession(request);
    s.config = undefined;
    return NextResponse.json(bootstrap(s));
}
catch (error) {
    return errorResponse(error);
} }
