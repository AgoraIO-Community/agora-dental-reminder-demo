import { NextRequest, NextResponse } from 'next/server';
import { browserSession, errorResponse, sameOrigin, view } from '@/lib/dental/state';
import { cancel, ownedCampaign } from '@/lib/dental/campaigns';
export async function POST(request: NextRequest, context: {
    params: Promise<{
        id: string;
    }>;
}) { try {
    sameOrigin(request);
    const s = browserSession(request);
    return NextResponse.json({ campaign: view(await cancel(s, ownedCampaign(s, (await context.params).id))) });
}
catch (error) {
    return errorResponse(error);
} }
