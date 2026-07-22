/** One explicit elevation stored outside the delta stream. */
export interface Fix {
  idx: number;
  elevation: number;
}

/**
 * On-disk compressed DEM tile, mirroring
 * `server/crates/tengri-maps/src/dem/tile_file.rs`. All integers little-endian.
 */
export interface CompressedDemTile {
  start: number;
  width: number;
  height: number;
  sizePerDelta: number;
  fixes: Fix[];
  /** Zstd frame (magic included) of the packed deltas. */
  deltas: Uint8Array;
}

export function readCompressedDemTile(payload: Uint8Array): CompressedDemTile {
  const view = new DataView(
    payload.buffer,
    payload.byteOffset,
    payload.byteLength,
  );
  let cursor = 0;

  const start = view.getInt16(cursor, true);
  cursor += 2;
  const width = view.getUint16(cursor, true);
  cursor += 2;
  const height = view.getUint16(cursor, true);
  cursor += 2;
  const sizePerDelta = view.getUint8(cursor);
  cursor += 1;

  const fixCount = view.getUint32(cursor, true);
  cursor += 4;
  const fixes: Fix[] = new Array(fixCount);
  for (let i = 0; i < fixCount; i++) {
    const idx = view.getUint16(cursor, true);
    cursor += 2;
    const elevation = view.getInt16(cursor, true);
    cursor += 2;
    fixes[i] = { idx, elevation };
  }

  const deltaLen = view.getUint32(cursor, true);
  cursor += 4;
  const deltas = payload.subarray(cursor, cursor + deltaLen);

  return { start, width, height, sizePerDelta, fixes, deltas };
}
