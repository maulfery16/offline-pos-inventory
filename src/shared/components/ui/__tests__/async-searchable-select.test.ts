import { describe, expect, it } from 'vitest';
import { mergeSelectOptions } from '../async-searchable-select';

describe('mergeSelectOptions', () => {
  it('prefers earlier groups when values collide', () => {
    const options = mergeSelectOptions([
      [{ value: 'b1', label: 'Rumah Beku Bu Lilim' }],
      [{ value: 'b1', label: 'Rumah Beku Pa Lilim' }],
      [{ value: 'b2', label: 'Rumah Beku Pa Lilim' }],
    ]);

    expect(options).toEqual([
      { value: 'b1', label: 'Rumah Beku Bu Lilim' },
      { value: 'b2', label: 'Rumah Beku Pa Lilim' },
    ]);
  });

  it('keeps fallback options and skips excluded values', () => {
    const options = mergeSelectOptions(
      [
        [{ value: 'b1', label: 'Server' }],
        [{ value: 'b1', label: 'Fallback' }, { value: 'b2', label: 'Selected' }],
      ],
      new Set(['excluded']),
    );

    expect(options).toEqual([
      { value: 'b1', label: 'Server' },
      { value: 'b2', label: 'Selected' },
    ]);
  });
});
