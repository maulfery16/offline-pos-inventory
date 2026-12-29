/**
 * Shared role checks for client route guards and navigation visibility.
 */

/** Owner is a superset of admin; an empty allowed list means any authenticated role. */
export function hasAllowedRole(
  role: string | null | undefined,
  allowedRoles?: readonly string[],
): boolean {
  if (!allowedRoles || allowedRoles.length === 0) return true;
  if (!role) return false;
  return allowedRoles.includes(role) || (role === 'owner' && allowedRoles.includes('admin'));
}
