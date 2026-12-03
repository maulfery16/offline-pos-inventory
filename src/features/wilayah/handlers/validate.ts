import { NextResponse } from 'next/server';

export function validateId(
  id: string | undefined,
  levelName: string
): { valid: true; id: string } | { valid: false; response: NextResponse } {
  if (!id || id.trim().length === 0) {
    return {
      valid: false,
      response: NextResponse.json(
        { error: `ID ${levelName} tidak valid` },
        { status: 400 }
      ),
    };
  }
  return { valid: true, id: id.trim() };
}
