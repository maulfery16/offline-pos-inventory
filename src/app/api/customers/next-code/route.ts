/** Feature: master-pelanggan, Task 5.3 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getNextCodePreview } from '@/features/customers/handlers';

import { requireActiveDevice } from '@/core/auth/requireRole';
import { logError } from '@/core/observability/logger';
// GET /api/customers/next-code
export async function GET(request: NextRequest) {
  try {
    const denied = await requireActiveDevice(request);
    if (denied) return denied;
    const tenantId = request.headers.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Missing tenant context' }, { status: 401 });
    }

    const code = await getNextCodePreview(tenantId);
    return NextResponse.json({ code });
  } catch (error) {
    logError('[GET /api/customers/next-code]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
