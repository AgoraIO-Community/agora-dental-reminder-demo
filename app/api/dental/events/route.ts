import { NextRequest } from 'next/server';
import { visitView } from '@/lib/dental/calendar';
import { ownerRef, readSession, watchSession } from '@/lib/dental/shared-store';
import { browserSession, errorResponse, sharedBrowserMode } from '@/lib/dental/state';
import { dentalSnapshot } from '@/lib/dental/view';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const shared = sharedBrowserMode();
    const local = shared ? undefined : browserSession(request);
    const ref = shared ? ownerRef(request) : '';
    const expires = local?.expires ?? (await readSession(ref)).expires;
    const encoder = new TextEncoder();
    let cleanup = () => {};
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;
        let unsubscribe = () => {};
        const close = () => {
          if (closed) return;
          cleanup();
          controller.close();
        };
        const heartbeat = setInterval(() => controller.enqueue(encoder.encode(': keepalive\n\n')), 20000);
        const expiry = setTimeout(close, Math.max(0, expires - Date.now()));
        cleanup = () => {
          closed = true;
          clearInterval(heartbeat);
          clearTimeout(expiry);
          request.signal.removeEventListener('abort', close);
          unsubscribe();
        };
        request.signal.addEventListener('abort', close, { once: true });
        if (request.signal.aborted) return close();

        // Subscribe before taking a snapshot. Serialize reads so a slow response can
        // never replace a newer revision. Reconnection always reads current state.
        let reading = false;
        let dirty = false;
        const send = async () => {
          dirty = true;
          if (reading || closed) return;
          reading = true;
          try {
            while (dirty && !closed) {
              dirty = false;
              const data = local ? dentalSnapshot(local) : {
                campaigns: [], visits: (await readSession(ref)).visits.map(visitView),
              };
              if (!closed) controller.enqueue(encoder.encode('event: snapshot\ndata: ' + JSON.stringify(data) + '\n\n'));
            }
          } catch {
            close();
          } finally {
            reading = false;
          }
        };
        if (local) {
          local.listeners.add(send);
          unsubscribe = () => local.listeners.delete(send);
        } else {
          try {
            unsubscribe = await watchSession(ref, send, close);
          } catch {
            return close();
          }
          if (closed) return unsubscribe();
        }
        await send();
      },
      cancel() { cleanup(); },
    });
    return new Response(stream, { headers: {
      'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no',
    } });
  } catch (error) {
    return errorResponse(error);
  }
}
