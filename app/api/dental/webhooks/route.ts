import { NextRequest, NextResponse } from 'next/server';
import { DentalError, errorResponse } from '@/lib/dental/state';
import { handleWebhook, verifyWebhook } from '@/lib/dental/webhooks';
export async function POST(request: NextRequest) { try {
    const raw = await request.text();
    if (raw.length > 65536)
        throw new DentalError('Webhook too large.', 413);
    verifyWebhook(raw, request.headers.get('agora-signature-v2') ?? '', process.env.AGORA_PLATFORM_WEBHOOK_SECRET ?? '');
    await handleWebhook(JSON.parse(raw));
    return NextResponse.json({ ok: true });
}
catch (error) {
    return errorResponse(error);
} }
