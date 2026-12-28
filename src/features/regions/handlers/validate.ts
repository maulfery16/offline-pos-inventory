import { NextResponse } from 'next/server';

/**
 * Validates a non-empty region ID route parameter and builds a 400 response when invalid.
 *
 * @param id - Route ID parameter.
 * @param levelName - Region level name used in the Indonesian error message.
 * @returns Validated ID or error response.
 */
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
