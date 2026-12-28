/**
 * Registers process-level error reporting and Next.js request error hooks.
 */

import type { Instrumentation } from 'next';
import { reportError } from '@/core/observability/logger';

export function register() {
  if (typeof process === 'undefined') return;
  process.on('unhandledRejection', (reason) => {
    void reportError('process.unhandledRejection', reason);
  });
  process.on('uncaughtException', (error) => {
    void reportError('process.uncaughtException', error);
  });
}

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  await reportError('next.request', err, {
    path: request.path,
    method: request.method,
    routePath: context.routePath,
    routeType: context.routeType,
  });
};
