import { NextRequest } from 'next/server';
import { browserSession, errorResponse } from '@/lib/dental/state';
import { dentalSnapshot } from '@/lib/dental/view';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: NextRequest) { try {
    const session = browserSession(request);
    const encoder = new TextEncoder();
    let cleanup = () => { };
    const stream = new ReadableStream({ start(controller) { let closed = false; const send = () => { if (!closed)
            controller.enqueue(encoder.encode(`event: snapshot\ndata: ${JSON.stringify(dentalSnapshot(session))}\n\n`)); }; const timer = setInterval(() => { if (!closed)
            controller.enqueue(encoder.encode(': keepalive\n\n')); }, 20000); cleanup = () => { closed = true; clearInterval(timer); session.listeners.delete(send); }; session.listeners.add(send); send(); request.signal.addEventListener('abort', () => { cleanup(); try {
            controller.close();
        }
        catch { } }, { once: true }); }, cancel() { cleanup(); } });
    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' } });
}
catch (error) {
    return errorResponse(error);
} }
