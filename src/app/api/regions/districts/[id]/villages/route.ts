import { NextRequest, NextResponse } from 'next/server';
import { validateId } from '@/features/regions/handlers/validate';
import { queryVillagesByDistrict } from '@/features/regions/handlers/village';
import { logError } from '@/core/observability/logger';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  try {
    const check = validateId(id, 'kecamatan');
    if (!check.valid) return check.response;

    const result = await queryVillagesByDistrict(check.id);
    if (!result.found) {
      return NextResponse.json({ error: 'Kecamatan tidak ditemukan' }, { status: 404 });
    }
    return NextResponse.json(
      { data: result.data },
      { headers: { 'Cache-Control': 'public, max-age=86400' } }
    );
  } catch (error) {
    logError('[GET /api/regions/districts/[id]/villages]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
