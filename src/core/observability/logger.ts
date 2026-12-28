/**
 * Structured JSON logger and webhook error alerting.
 */

/* eslint-disable no-console -- structured logger intentionally writes JSON to stdout/stderr */
import { NextRequest } from 'next/server';

type LogLevel = 'info' | 'warn' | 'error';

function normalizeError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    return { name: error.name, message: error.message, stack: error.stack };
  }
  return { message: String(error) };
}

function emit(level: LogLevel, scope: string, message: string, meta?: Record<string, unknown>) {
  const payload = {
    time: new Date().toISOString(),
    level,
    scope,
    message,
    ...(meta ?? {}),
  };
  const line = process.env.NODE_ENV === 'production' ? JSON.stringify(payload) : `[${scope}] ${message}`;
  if (level === 'error') console.error(line, process.env.NODE_ENV === 'production' ? '' : (meta ?? ''));
  else if (level === 'warn') console.warn(line, process.env.NODE_ENV === 'production' ? '' : (meta ?? ''));
  else console.log(line, process.env.NODE_ENV === 'production' ? '' : (meta ?? ''));
}

/**
 * Writes a structured info log entry.
 *
 * @param scope - Logical subsystem or route identifier.
 * @param message - Human-readable log message.
 * @param meta - Optional structured fields.
 */
export function logInfo(scope: string, message: string, meta?: Record<string, unknown>): void {
  emit('info', scope, message, meta);
}

/**
 * Writes a structured warning log entry.
 *
 * @param scope - Logical subsystem or route identifier.
 * @param message - Human-readable log message.
 * @param meta - Optional structured fields.
 */
export function logWarn(scope: string, message: string, meta?: Record<string, unknown>): void {
  emit('warn', scope, message, meta);
}

/**
 * Writes a structured error log entry and may send configured alerts.
 *
 * @param scope - Logical subsystem or route identifier.
 * @param error - Thrown error or error-like value.
 * @param meta - Optional structured fields.
 */
export function logError(scope: string, error: unknown, meta?: Record<string, unknown>): void {
  emit('error', scope, error instanceof Error ? error.message : String(error), {
    ...(meta ?? {}),
    error: normalizeError(error),
  });
}

async function sendAlert(scope: string, error: unknown, meta?: Record<string, unknown>) {
  const webhook = process.env.ALERT_WEBHOOK_URL;
  if (!webhook) return;
  try {
    await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: `[POS ALERT] ${scope}: ${error instanceof Error ? error.message : String(error)}`,
        scope,
        error: normalizeError(error),
        meta: meta ?? {},
        time: new Date().toISOString(),
      }),
      signal: AbortSignal.timeout(3000),
    });
  } catch (alertError) {
    console.error(
      JSON.stringify({
        time: new Date().toISOString(),
        level: 'error',
        scope: 'observability.alert',
        message: alertError instanceof Error ? alertError.message : String(alertError),
      }),
    );
  }
}

/** Structured error log + optional webhook alert (ALERT_WEBHOOK_URL). */
export async function reportError(
  scope: string,
  error: unknown,
  meta?: Record<string, unknown>,
): Promise<void> {
  logError(scope, error, meta);
  await sendAlert(scope, error, meta);
}

/**
 * Extracts request metadata safe for structured logs.
 *
 * @param request - Incoming Next.js request.
 * @returns Log-safe request metadata.
 */
export function requestMeta(request: NextRequest): Record<string, unknown> {
  return {
    path: request.nextUrl.pathname,
    method: request.method,
    ip: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || undefined,
  };
}
