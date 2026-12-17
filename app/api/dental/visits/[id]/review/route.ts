import { NextRequest, NextResponse } from 'next/server';
import { browserSession, DentalError, errorResponse, jsonBody, sameOrigin, sharedBrowserMode } from '@/lib/dental/state';
import { ownerRef, updateSession } from '@/lib/dental/shared-store';
import { confirmFromScreen, ownedVisit } from '@/lib/dental/calendar';
export const runtime = 'nodejs';
/** On-screen Confirm or Keep original for the pending change; the agent learns the result on its next review call. */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) { try {
    sameOrigin(request);
    const { id } = await context.params;
    const body = await jsonBody(request);
    if (body.decision !== 'confirm' && body.decision !== 'decline') throw new DentalError('Choose confirm or decline.');
    const result = sharedBrowserMode()
        ? await updateSession(ownerRef(request), visits => {
            const visit = visits.find(item => item.id === id);
            if (!visit || visit.expires <= Date.now()) throw new DentalError('Appointment not found.', 404);
            return confirmFromScreen(visit, body.reviewId, body.decision);
        })
        : confirmFromScreen(ownedVisit(browserSession(request).id, id), body.reviewId, body.decision);
    if (result.status === 'already_decided' || result.status === 'slot_taken') {
        const error = result.status === 'slot_taken'
            ? 'That time is no longer open. Ask for another time.'
            : 'This choice was already handled. Check the current appointment.';
        return NextResponse.json({ ...result, error }, { status: 409 });
    }
    return NextResponse.json(result);
}
catch (error) {
    return errorResponse(error);
} }
