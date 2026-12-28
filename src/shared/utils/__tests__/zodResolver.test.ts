import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { zodResolver } from '.././zodResolver';

describe('zodResolver compatibility', () => {
  it('returns validation errors instead of throwing for Zod v4 schemas', async () => {
    const resolver = zodResolver(
      z.object({ email: z.string().email('Format email tidak valid') }),
    );
    const result = await resolver(
      { email: 'bukan-email' },
      undefined,
      { fields: {}, names: [] } as never,
    );
    expect(result.errors).toMatchObject({
      email: { message: 'Format email tidak valid' },
    });
  });
});
