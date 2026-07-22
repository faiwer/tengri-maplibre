import { describe, expect, it } from 'vitest';

import { decodeSizeStream } from './sizeStream';

/** LEB128 varint, matching format.rs `write_varint`. */
function varint(value: number): number[] {
  const out: number[] = [];
  while (value >= 0x80) {
    out.push((value & 0x7f) | 0x80);
    value = Math.floor(value / 128);
  }
  out.push(value);
  return out;
}

function zigzag(n: number): number {
  return (n << 1) ^ (n >> 31);
}

describe('decodeSizeStream', () => {
  it('decodes base, delta, and anchor-reuse slots into a table', () => {
    // tile_count=3, base_offset=1000, size_0=10, then:
    //   slot 1: length 12 (delta +2) -> code = zigzag(2)+1 = 5
    //   slot 2: anchor reuse -> code 0
    const payload = new Uint8Array([
      ...varint(3),
      ...varint(1000),
      ...varint(10),
      ...varint(zigzag(2) + 1),
      ...varint(0),
    ]);

    const table = decodeSizeStream(payload);
    expect(table.offset).toHaveLength(3);
    expect(Array.from(table.offset)).toEqual([1000, 1010, 1010]);
    // Anchor reuse points back at the previous tile's offset+length.
    expect(Array.from(table.length)).toEqual([10, 12, 12]);
  });

  it('decodes offsets beyond 2^32', () => {
    const bigOffset = 15_000_000_000; // ~14 GB, past 32 bits.
    const payload = new Uint8Array([
      ...varint(1),
      ...varint(bigOffset),
      ...varint(42),
    ]);
    const table = decodeSizeStream(payload);
    expect(table.offset[0]).toBe(bigOffset);
    expect(table.length[0]).toBe(42);
  });
});
