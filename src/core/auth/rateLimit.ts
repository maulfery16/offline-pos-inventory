/**
 * Distributed fixed-window rate limiter for credential endpoints.
 * Buckets live in PostgreSQL so multiple server instances share the same limits.
 */

import { NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;

/**
 * Client IP for rate limiting. Only trusts the header named by
 * TRUSTED_PROXY_IP_HEADER — a reverse proxy that overwrites it with the real
 * client IP and strips any client-supplied value. x-forwarded-for is spoofable,
 * so when that header is unset we key on one shared bucket per subject: limits
 * still hold, they just aren't per-IP.
 */
function clientIp(request: Request): string {
  const header = process.env.TRUSTED_PROXY_IP_HEADER;
  if (header) {
    const ip = request.headers.get(header)?.split(',')[0]?.trim();
    if (ip) return ip;
  }
  return 'shared';
}

/**
 * Builds the database bucket key for a credential rate-limit subject.
 *
 * @param request - Incoming request used to resolve the trusted client IP.
 * @param scope - Endpoint or action namespace.
 * @param subject - Account identifier or other subject key.
 * @returns Rate-limit bucket key.
 */
export function rateLimitKey(request: Request, scope: string, subject: string): string {
  return `${scope}:${clientIp(request)}:${subject.slice(0, 200)}`;
}

/**
 * Checks whether a rate-limit bucket is currently allowed to proceed.
 *
 * @param key - Bucket key returned by rateLimitKey.
 * @returns ok when allowed, otherwise retryAfter seconds.
 */
export async function checkRateLimit(
  key: string,
): Promise<{ ok: true } | { ok: false; retryAfter: number }> {
  const now = new Date();
  const bucket = await prisma.rateLimitBucket.findUnique({ where: { key } });
  if (!bucket || bucket.resetAt <= now) return { ok: true };
  if (bucket.count < MAX_FAILURES) return { ok: true };
  return { ok: false, retryAfter: Math.max(1, Math.ceil((bucket.resetAt.getTime() - now.getTime()) / 1000)) };
}

/**
 * Records one failed credential attempt and starts or extends the bucket window.
 *
 * @param key - Bucket key returned by rateLimitKey.
 */
export async function recordRateLimitFailure(key: string): Promise<void> {
  const now = new Date();
  const resetAt = new Date(now.getTime() + WINDOW_MS);
  await prisma.$executeRaw`
    INSERT INTO "rate_limit_buckets" ("key", "count", "resetAt")
    VALUES (${key}, 1, ${resetAt})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "rate_limit_buckets"."resetAt" <= NOW() THEN 1
        ELSE "rate_limit_buckets"."count" + 1
      END,
      "resetAt" = CASE
        WHEN "rate_limit_buckets"."resetAt" <= NOW() THEN ${resetAt}
        ELSE "rate_limit_buckets"."resetAt"
      END
  `;
}

/**
 * Deletes a rate-limit bucket after a successful credential check.
 *
 * @param key - Bucket key to clear.
 */
export async function clearRateLimit(key: string): Promise<void> {
  await prisma.rateLimitBucket.deleteMany({ where: { key } });
}

/** Periodic cleanup helper for cron/health checks; safe to call anytime. */
export async function cleanupExpiredRateLimits(): Promise<number> {
  const cutoff = new Date(Date.now() - WINDOW_MS);
  const result = await prisma.rateLimitBucket.deleteMany({ where: { resetAt: { lt: cutoff } } });
  return result.count;
}

/**
 * Builds the standard HTTP 429 response with a retry-after header.
 *
 * @param retryAfter - Seconds until the bucket resets.
 * @returns 429 NextResponse.
 */
export function rateLimitedResponse(retryAfter: number): NextResponse {
  return NextResponse.json(
    { error: 'Terlalu banyak percobaan. Coba lagi nanti.' },
    { status: 429, headers: { 'retry-after': String(retryAfter) } },
  );
}
