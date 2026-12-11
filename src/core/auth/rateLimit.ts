/**
 * Small fixed-window rate limiter for the credential endpoints.
 *
 * shortcut: counts live in process memory, so each server instance has its own
 * bucket and a cold start forgets failures. Good enough to stop a single
 * client brute-forcing a 4–6 digit PIN. Move to Redis/DB if the app runs many
 * instances and the limits must be exact.
 */

import { NextResponse } from 'next/server';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

export function rateLimitKey(request: Request, scope: string, subject: string): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'unknown';
  // Cap the subject so a giant email/tenant code cannot grow the map.
  return `${scope}:${ip}:${subject.slice(0, 200)}`;
}

export function checkRateLimit(key: string): { ok: true } | { ok: false; retryAfter: number } {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) return { ok: true };
  if (bucket.count < MAX_FAILURES) return { ok: true };
  return { ok: false, retryAfter: Math.ceil((bucket.resetAt - now) / 1000) };
}

export function recordRateLimitFailure(key: string): void {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    bucket.count += 1;
  }

  // Keep the map from growing forever in a long-lived process.
  if (buckets.size > 10_000) {
    for (const [k, b] of Array.from(buckets.entries())) {
      if (b.resetAt <= now) buckets.delete(k);
    }
  }
}

export function clearRateLimit(key: string): void {
  buckets.delete(key);
}

export function rateLimitedResponse(retryAfter: number): NextResponse {
  return NextResponse.json(
    { error: 'Terlalu banyak percobaan. Coba lagi nanti.' },
    { status: 429, headers: { 'retry-after': String(retryAfter) } },
  );
}
