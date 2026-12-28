/**
 * Writes append-only audit log entries for sensitive actions.
 */

import type { NextRequest } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/core/db/prisma';
import { logError } from '@/core/observability/logger';

export interface AuditEntry {
  tenantId: string;
  branchId?: string | null;
  userId?: string | null;
  userName?: string | null;
  role?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  metadata?: Prisma.InputJsonValue;
  request?: NextRequest;
}

/** Append an audit row; failures are logged but never block the main action. */
export async function writeAudit(entry: AuditEntry): Promise<void> {
  try {
    const forwarded = entry.request?.headers.get('x-forwarded-for');
    const ip = forwarded?.split(',')[0]?.trim() || entry.request?.headers.get('x-real-ip') || null;
    const userAgent = entry.request?.headers.get('user-agent')?.slice(0, 500) ?? null;
    await prisma.auditLog.create({
      data: {
        tenantId: entry.tenantId,
        branchId: entry.branchId ?? null,
        userId: entry.userId ?? null,
        userName: entry.userName ?? null,
        role: entry.role ?? null,
        action: entry.action,
        entityType: entry.entityType ?? null,
        entityId: entry.entityId ?? null,
        metadata: entry.metadata ?? undefined,
        ip,
        userAgent,
      },
    });
  } catch (error) {
    logError('audit.write', error, { action: entry.action });
  }
}
