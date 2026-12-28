import { afterEach, describe, expect, it } from 'vitest';
import { rateLimitKey } from '.././rateLimit';

function req(headers: Record<string, string>): Request {
  return new Request('http://localhost/api/auth/pin-verify', { headers });
}

describe('rateLimitKey', () => {
  const original = process.env.TRUSTED_PROXY_IP_HEADER;

  afterEach(() => {
    if (original === undefined) delete process.env.TRUSTED_PROXY_IP_HEADER;
    else process.env.TRUSTED_PROXY_IP_HEADER = original;
  });

  it('ignores client-supplied x-forwarded-for when no trusted header is set', () => {
    delete process.env.TRUSTED_PROXY_IP_HEADER;
    const a = rateLimitKey(req({ 'x-forwarded-for': '1.2.3.4' }), 'pin', 'user-1');
    const b = rateLimitKey(req({ 'x-forwarded-for': '5.6.7.8' }), 'pin', 'user-1');
    expect(a).toBe(b);
  });

  it('uses the configured trusted proxy header for per-IP keys', () => {
    process.env.TRUSTED_PROXY_IP_HEADER = 'x-real-ip';
    const a = rateLimitKey(req({ 'x-real-ip': '1.2.3.4' }), 'pin', 'user-1');
    const b = rateLimitKey(req({ 'x-real-ip': '5.6.7.8' }), 'pin', 'user-1');
    expect(a).not.toBe(b);
  });
});
