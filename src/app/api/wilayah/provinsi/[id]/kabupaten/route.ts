import { NextRequest, NextResponse } from 'next/server';
import { validateId } from '@/features/wilayah/handlers/validate';
import { queryKabupatenByProvinsi } from '@/features/wilayah/handlers/kabupaten';

export const runtime = 'nodejs';

type RouteContext = { params: { id: string } };

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const { id } = params;
    const check = validateId(id, 'provinsi');
    if (!check.valid) return check.response;

    const result = await queryKabupatenByProvinsi(check.id);
    if (!result.found) {
      return NextResponse.json({ error: 'Provinsi tidak ditemukan' }, { status: 404 });
    }
    return NextResponse.json(
      { data: result.data },
      { headers: { 'Cache-Control': 'public, max-age=86400' } }
    );
  } catch (error) {
    console.error('[GET /api/wilayah/provinsi/[id]/kabupaten]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
