import { describe, expect, it } from 'vitest';

import { readCompressedDemTile } from './readTile';

describe('readCompressedDemTile', () => {
  it('parses the header, fixes, and delta blob', () => {
    const bytes = new Uint8Array([
      // start = 100 (i16 LE)
      100, 0,
      // width = 2, height = 3 (u16 LE)
      2, 0, 3, 0,
      // size_per_delta = 4
      4,
      // fix_count = 1 (u32 LE)
      1, 0, 0, 0,
      // fix: idx = 5 (u16), elevation = -3 (i16)
      5, 0, 253, 255,
      // delta_len = 3 (u32 LE)
      3, 0, 0, 0,
      // deltas
      0xaa, 0xbb, 0xcc,
    ]);

    const tile = readCompressedDemTile(bytes);
    expect(tile.start).toBe(100);
    expect(tile.width).toBe(2);
    expect(tile.height).toBe(3);
    expect(tile.sizePerDelta).toBe(4);
    expect(tile.fixes).toEqual([{ idx: 5, elevation: -3 }]);
    expect(Array.from(tile.deltas)).toEqual([0xaa, 0xbb, 0xcc]);
  });
});
