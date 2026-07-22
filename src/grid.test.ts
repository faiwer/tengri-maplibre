import { describe, expect, it } from 'vitest';

import { TengriGrid, TileOutOfBoundsError } from './grid';

describe('TengriGrid', () => {
  it('numbers blocks deepest-zoom-first', () => {
    // Whole 3-zoom pyramid (z0..z2), one block per zoom.
    const grid = new TengriGrid({ minX: 0, minY: 0, maxX: 3, maxY: 3 }, 0, 2);
    expect(grid.blockFor(2, 0, 0)).toEqual({ blockId: 0, slotInBlock: 0 });
    expect(grid.blockFor(1, 0, 0)).toEqual({ blockId: 1, slotInBlock: 0 });
    expect(grid.blockFor(0, 0, 0)).toEqual({ blockId: 2, slotInBlock: 0 });
  });

  it('locates the clipped corner block and slot', () => {
    // Mirrors blocks.rs `block_for_locates_clipped_corner`: width 130 -> 3
    // block cols (last is 2 wide), height 70 -> 2 block rows (last is 6 tall).
    const grid = new TengriGrid(
      { minX: 0, minY: 0, maxX: 129, maxY: 69 },
      11,
      11,
    );
    // Last block in the 3x2 grid, slot uses the clipped width (2): 5*2 + 1.
    expect(grid.blockFor(11, 129, 69)).toEqual({ blockId: 5, slotInBlock: 11 });
  });

  it('rejects tiles outside the pyramid', () => {
    const grid = new TengriGrid({ minX: 0, minY: 0, maxX: 3, maxY: 3 }, 0, 2);
    expect(() => grid.blockFor(3, 0, 0)).toThrow(TileOutOfBoundsError);
    expect(() => grid.blockFor(2, 4, 0)).toThrow(TileOutOfBoundsError);
  });

  describe('neighbourBlockIds', () => {
    // z11: 128 tiles -> 2x2 blocks (ids 0..3, row-major). z10: 64 tiles -> 1
    // block (id 4). Mirrors the geometry in pack_extras.rs `collect_candidates`.
    const grid = new TengriGrid(
      { minX: 0, minY: 0, maxX: 127, maxY: 127 },
      10,
      11,
    );

    it('resolves parent + siblings for a top-left leaf block', () => {
      // [parent, sib-h, sib-v, sib-diag, cousin-h, cousin-v, cousin-diag].
      // Even (bx,by) reach right/below siblings; cousins fall off the 1x1 z10.
      expect(grid.neighbourBlockIds(0)).toEqual([4, 1, 2, 3, null, null, null]);
    });

    it('flips sibling directions for an odd (bx,by) block', () => {
      expect(grid.neighbourBlockIds(3)).toEqual([4, 2, 1, 0, null, null, null]);
    });

    it('returns all null at the shallowest zoom with no parent', () => {
      expect(grid.neighbourBlockIds(4)).toEqual([
        null,
        null,
        null,
        null,
        null,
        null,
        null,
      ]);
    });
  });
});
