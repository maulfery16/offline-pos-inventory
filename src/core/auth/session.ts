/**
 * HttpOnly session cookie helpers for auth responses.
 */

import type { NextResponse } from 'next/server';

export const SESSION_COOKIE = 'pos_session';
export const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;

/**
 * Returns the shared HttpOnly session cookie options.
 *
 * @returns Cookie options for session cookie responses.
 */
export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}

/**
 * Sets the session cookie on an auth response.
 *
 * @param response - Response to attach the cookie to.
 * @param token - Signed session JWT.
 * @returns The same response with the cookie set.
 */
export function setSessionCookie(response: NextResponse, token: string): NextResponse {
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return response;
}

/**
 * Expires the session cookie on an auth response.
 *
 * @param response - Response to clear the cookie on.
 * @returns The same response with the expired cookie.
 */
export function clearSessionCookie(response: NextResponse): NextResponse {
  response.cookies.set(SESSION_COOKIE, '', {
    ...sessionCookieOptions(),
    maxAge: 0,
    expires: new Date(0),
  });
  return response;
}
