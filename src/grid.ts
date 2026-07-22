import { BLOCK_H, BLOCK_W } from './constants';

/** Tile rectangle (inclusive) at a single zoom level. */
export interface XyzBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Where a `(z, x, y)` tile lives inside the block region. */
export interface BlockLocation {
  blockId: number;
  slotInBlock: number;
}

interface ZoomBlocks {
  levelMinX: number;
  levelMinY: number;
  levelMaxX: number;
  levelMaxY: number;
  blocksPerRow: number;
  blocksPerCol: number;
  blockIdOffset: number;
}

/**
 * Pure-arithmetic block grid, mirroring
 * `server/crates/tengri-maps/src/tree/blocks.rs`. Blocks are numbered
 * deepest-zoom-first, row-major within each zoom, so `blockId` maps directly to
 * a file offset (`HEADER_LEN + blockId * BLOCK_SIZE`).
 */
export class TengriGrid {
  private readonly zooms = new Map<number, ZoomBlocks>();

  constructor(maxBounds: XyzBounds, minZoom: number, maxZoom: number) {
    let blockIdOffset = 0;
    for (let z = maxZoom; z >= minZoom; z--) {
      const level = levelBounds(maxBounds, maxZoom, z);
      const blocksPerRow = divCeil(level.maxX - level.minX + 1, BLOCK_W);
      const blocksPerCol = divCeil(level.maxY - level.minY + 1, BLOCK_H);
      this.zooms.set(z, {
        levelMinX: level.minX,
        levelMinY: level.minY,
        levelMaxX: level.maxX,
        levelMaxY: level.maxY,
        blocksPerRow,
        blocksPerCol,
        blockIdOffset,
      });
      blockIdOffset += blocksPerRow * blocksPerCol;
    }
  }

  /** Locate the block + slot for `(z, x, y)`, or throw if out of the pyramid. */
  blockFor(z: number, x: number, y: number): BlockLocation {
    const zoom = this.zooms.get(z);
    if (!zoom) {
      throw new TileOutOfBoundsError(z, x, y);
    }

    if (
      x < zoom.levelMinX ||
      x > zoom.levelMaxX ||
      y < zoom.levelMinY ||
      y > zoom.levelMaxY
    ) {
      throw new TileOutOfBoundsError(z, x, y);
    }

    const dx = x - zoom.levelMinX;
    const dy = y - zoom.levelMinY;
    const blockX = Math.floor(dx / BLOCK_W);
    const blockY = Math.floor(dy / BLOCK_H);
    const blockId = zoom.blockIdOffset + blockY * zoom.blocksPerRow + blockX;

    // The last column may be clipped narrower than BLOCK_W; the slot index is
    // row-major over the block's *actual* width.
    const lastCol = zoom.blocksPerRow - 1;
    const levelW = zoom.levelMaxX - zoom.levelMinX + 1;
    const clippedW = blockX === lastCol ? levelW - blockX * BLOCK_W : BLOCK_W;
    const slotInBlock = (dy % BLOCK_H) * clippedW + (dx % BLOCK_W);

    return { blockId, slotInBlock };
  }

  /**
   * Block ids of `blockId`'s packed-extra candidates, indexed by mode bit:
   * `[parent, sibling-h, sibling-v, sibling-diag, cousin-h, cousin-v,
   * cousin-diag]`. `null` where the neighbour falls off the grid. Mirrors
   * `collect_candidates` in
   * `server/crates/tengri-maps/src/tree/export/pack_extras.rs` so a fetched
   * envelope's extras can be keyed to the right block. `block_x / 2` lands on
   * the parent block regardless of the bounds offset (`origin_x` is even).
   */
  neighbourBlockIds(blockId: number): (number | null)[] {
    const coords = this.blockCoords(blockId);
    if (!coords) {
      // Only reachable with an id outside every zoom's range — a caller bug,
      // not an off-grid neighbour (those are the per-entry `null`s below).
      throw new Error(`tengri: unknown block id ${blockId}`);
    }

    const { z, blockX, blockY } = coords;
    const parentZoom = z - 1;
    const hasParent = this.zooms.has(parentZoom);
    const parentX = Math.floor(blockX / 2);
    const parentY = Math.floor(blockY / 2);

    return [
      hasParent ? this.blockIdAt(parentZoom, parentX, parentY) : null,
      this.siblingId(z, blockX, blockY, 'h'),
      this.siblingId(z, blockX, blockY, 'v'),
      this.siblingId(z, blockX, blockY, 'd'),
      hasParent ? this.siblingId(parentZoom, parentX, parentY, 'h') : null,
      hasParent ? this.siblingId(parentZoom, parentX, parentY, 'v') : null,
      hasParent ? this.siblingId(parentZoom, parentX, parentY, 'd') : null,
    ];
  }

  private blockIdAt(z: number, blockX: number, blockY: number): number | null {
    const zoom = this.zooms.get(z);
    if (!zoom) {
      return null;
    }

    if (
      blockX < 0 ||
      blockY < 0 ||
      blockX >= zoom.blocksPerRow ||
      blockY >= zoom.blocksPerCol
    ) {
      return null;
    }

    return zoom.blockIdOffset + blockY * zoom.blocksPerRow + blockX;
  }

  private siblingId(
    z: number,
    blockX: number,
    blockY: number,
    kind: SiblingKind,
  ): number | null {
    // The sibling sharing this block's parent sits at ±1 depending on parity:
    // an even index pairs with the block to its right/below, an odd one to its
    // left/above.
    const dxSign = blockX % 2 === 0 ? 1 : -1;
    const dySign = blockY % 2 === 0 ? 1 : -1;
    const dx = kind === 'v' ? 0 : dxSign;
    const dy = kind === 'h' ? 0 : dySign;
    const nx = blockX + dx;
    const ny = blockY + dy;

    if (nx < 0 || ny < 0) {
      return null;
    }

    return this.blockIdAt(z, nx, ny);
  }

  /**
   * Linear search for the right zoom level. Should be faster than a binary
   * search because the biggest zoom is ~23.
   */
  private blockCoords(
    blockId: number,
  ): { z: number; blockX: number; blockY: number } | null {
    for (const [z, zoom] of this.zooms) {
      const count = zoom.blocksPerRow * zoom.blocksPerCol;
      if (
        blockId >= zoom.blockIdOffset &&
        blockId < zoom.blockIdOffset + count
      ) {
        const local = blockId - zoom.blockIdOffset;
        return {
          z,
          blockX: local % zoom.blocksPerRow,
          blockY: Math.floor(local / zoom.blocksPerRow),
        };
      }
    }

    return null;
  }
}

/** Which of a block's three same-parent siblings to reach. */
type SiblingKind = 'h' | 'v' | 'd';

export class TileOutOfBoundsError extends Error {
  constructor(
    readonly z: number,
    readonly x: number,
    readonly y: number,
  ) {
    super(`tengri: tile out of bounds (z=${z}, x=${x}, y=${y})`);
    this.name = 'TileOutOfBoundsError';
  }
}

/** Shift a max-zoom tile rect down to zoom `z` by halving edges. */
export function levelBounds(
  maxBounds: XyzBounds,
  maxZoom: number,
  z: number,
): XyzBounds {
  const shift = maxZoom - z;
  return {
    minX: maxBounds.minX >> shift,
    minY: maxBounds.minY >> shift,
    maxX: maxBounds.maxX >> shift,
    maxY: maxBounds.maxY >> shift,
  };
}

function divCeil(a: number, b: number): number {
  return Math.floor((a + b - 1) / b);
}
