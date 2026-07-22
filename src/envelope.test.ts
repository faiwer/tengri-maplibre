import { describe, expect, it } from 'vitest';

import { parseEnvelope } from './envelope';

describe('parseEnvelope', () => {
  it('splits self and bit-tagged extras', () => {
    // mode = PARENT (bit 0) | SIBLING_VERTICAL (bit 2) = 0b0000_0101.
    const envelope = new Uint8Array([
      0b0000_0101,
      3,
      0, // len_self = 3
      1,
      2,
      3, // self
      2,
      0, // len_extra_0 = 2
      9,
      9, // extra for bit 0 (parent)
      1,
      0, // len_extra_1 = 1
      7, // extra for bit 2 (sibling vertical)
      0,
      0,
      0, // zero pad
    ]);

    const parsed = parseEnvelope(envelope);
    expect(Array.from(parsed.self)).toEqual([1, 2, 3]);
    expect(parsed.extras).toHaveLength(2);
    expect(parsed.extras[0].bit).toBe(0);
    expect(Array.from(parsed.extras[0].packed)).toEqual([9, 9]);
    expect(parsed.extras[1].bit).toBe(2);
    expect(Array.from(parsed.extras[1].packed)).toEqual([7]);
  });

  it('returns no extras when the mode byte is zero', () => {
    const envelope = new Uint8Array([0, 2, 0, 42, 43, 0, 0]);
    const parsed = parseEnvelope(envelope);
    expect(Array.from(parsed.self)).toEqual([42, 43]);
    expect(parsed.extras).toHaveLength(0);
  });
});
