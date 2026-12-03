import { NextResponse } from 'next/server';
import { queryAllProvinsi } from '@/features/wilayah/handlers/provinsi';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const data = await queryAllProvinsi();
    return NextResponse.json(
      { data },
      { headers: { 'Cache-Control': 'public, max-age=86400' } }
    );
  } catch (error) {
    console.error('[GET /api/wilayah/provinsi]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
