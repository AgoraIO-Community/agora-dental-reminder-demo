import { NextRequest, NextResponse } from 'next/server';
import { browserSession, errorResponse, jsonBody, sameOrigin, view } from '@/lib/dental/state';
import { createCampaign } from '@/lib/dental/campaigns';
export const runtime = 'nodejs';
export async function POST(request: NextRequest) { try {
    sameOrigin(request);
    const s = browserSession(request);
    return NextResponse.json({ campaign: view(await createCampaign(s, await jsonBody(request))) }, { status: 201 });
}
catch (error) {
    return errorResponse(error);
} }
