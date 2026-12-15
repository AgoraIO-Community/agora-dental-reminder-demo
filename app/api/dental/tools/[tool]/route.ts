import { NextRequest, NextResponse } from 'next/server';
import { DentalError, equalSecret, errorResponse, jsonBody } from '@/lib/dental/state';
import { executeTool, visitByCapability } from '@/lib/dental/calendar';
import { toolSecret } from '@/lib/dental/tools';
export const runtime = 'nodejs';
// Browser agents send the visit capability in a header; phone agents copy it into the arguments.
export async function POST(request: NextRequest, context: { params: Promise<{ tool: string }> }) { try {
    if (!equalSecret(request.headers.get('authorization') ?? '', `Bearer ${toolSecret}`))
        throw new DentalError('Unauthorized tool call.', 401);
    const body = await jsonBody(request);
    const visit = visitByCapability(request.headers.get('x-dental-visit') ?? body.capability);
    return NextResponse.json(executeTool((await context.params).tool, visit, body));
}
catch (error) {
    // Tool errors are spoken context for the model: keep the message, never a stack.
    return error instanceof DentalError ? NextResponse.json({ status: 'error', error: error.message }, { status: error.status }) : errorResponse(error);
} }
