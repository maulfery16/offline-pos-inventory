import { zodResolver as baseZodResolver } from '@hookform/resolvers/zod';
import type { Resolver } from 'react-hook-form';

/**
 * Zod v4 resolver wrapper. The upstream v5 resolver types model schema
 * input/output separately; existing forms type useForm with the output shape,
 * so widen to Resolver<any> while keeping runtime validation unchanged.
 */
export function zodResolver(schema: unknown): Resolver<any> {
  return baseZodResolver(schema as never) as unknown as Resolver<any>;
}
