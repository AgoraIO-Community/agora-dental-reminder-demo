import { NextRequest, NextResponse } from 'next/server';
import { browserSession, errorResponse, sameOrigin, view } from '@/lib/dental/state';
import { reconcile, ownedCampaign } from '@/lib/dental/campaigns';
export async function POST(request: NextRequest, context: {
    params: Promise<{
        id: string;
    }>;
}) { try {
    sameOrigin(request);
    const s = browserSession(request);
    return NextResponse.json({ campaign: view(await reconcile(s, ownedCampaign(s, (await context.params).id))) });
}
catch (error) {
    return errorResponse(error);
} }
