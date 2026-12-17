import { NextRequest, NextResponse } from 'next/server';
import { browserBootstrap, setBrowserCookie } from '@/lib/dental/browser';
import { errorResponse } from '@/lib/dental/state';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const { id, data } = await browserBootstrap(request);
    const response = NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
    if (id) setBrowserCookie(request, response, id);
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
