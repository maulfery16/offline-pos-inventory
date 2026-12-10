import { NextRequest, NextResponse } from 'next/server';
import type { UserRole } from './types';

/**
 * Route-handler role guard. `x-user-role` is set by the auth middleware from
 * the verified JWT, so this cannot be spoofed by the client.
 * Returns a 403 response when the role is not allowed, otherwise null.
 */
export function requireRole(request: NextRequest, roles: UserRole[]): NextResponse | null {
  const role = request.headers.get('x-user-role') as UserRole | null;
  if (!role || !roles.includes(role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  return null;
}
