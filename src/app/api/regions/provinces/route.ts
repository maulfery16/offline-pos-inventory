import { NextResponse } from 'next/server';
import { queryAllProvinces } from '@/features/regions/handlers/province';
import { logError } from '@/core/observability/logger';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const data = await queryAllProvinces();
    return NextResponse.json(
      { data },
      { headers: { 'Cache-Control': 'public, max-age=86400' } }
    );
  } catch (error) {
    logError('[GET /api/regions/provinces]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
