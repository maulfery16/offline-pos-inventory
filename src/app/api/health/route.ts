export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { prisma } from '@/core/db/prisma';
import { reportError } from '@/core/observability/logger';

// GET /api/health — public health check for uptime monitors/load balancers.
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({
      status: 'ok',
      db: 'ok',
      version: process.env.npm_package_version ?? 'unknown',
      commit:
        process.env.VERCEL_GIT_COMMIT_SHA ??
        process.env.GIT_COMMIT_SHA ??
        process.env.NEXT_PUBLIC_COMMIT_SHA ??
        'unknown',
      uptimeSeconds: Math.round(process.uptime()),
      time: new Date().toISOString(),
    });
  } catch (error) {
    await reportError('health.db', error);
    return NextResponse.json(
      { status: 'error', db: 'error', time: new Date().toISOString() },
      { status: 503 },
    );
  }
}
