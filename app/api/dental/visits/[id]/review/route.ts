import { NextRequest, NextResponse } from 'next/server';
import { browserSession, errorResponse, jsonBody, sameOrigin } from '@/lib/dental/state';
import { confirmFromScreen, ownedVisit } from '@/lib/dental/calendar';
export const runtime = 'nodejs';
/** On-screen Confirm or Keep original for the pending change; the agent learns the result on its next review call. */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) { try {
    sameOrigin(request);
    const visit = ownedVisit(browserSession(request).id, (await context.params).id);
    const body = await jsonBody(request);
    return NextResponse.json(confirmFromScreen(visit, body.reviewId, body.decision === 'confirm' ? 'confirm' : 'decline'));
}
catch (error) {
    return errorResponse(error);
} }
