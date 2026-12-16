import { NextResponse } from 'next/server';
import { clearSessionCookie } from '@/core/auth/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST /api/auth/logout — clears the HttpOnly session cookie.
export async function POST() {
  return clearSessionCookie(NextResponse.json({ success: true }));
}
