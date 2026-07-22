/**
 * Decode of a block's size-stream into a full slot table, mirroring
 * `server/crates/tengri-maps/src/tree/size_stream.rs`.
 *
 * The size-stream is `(tile_count, base_offset, size_0, code_1, code_2, …)` as
 * LEB128 varints. Each `code` after the first slot is either `0` (anchor reuse:
 * same offset+length as the previous tile — a dedup) or `zigzag(delta)+1`
 * describing the next tile's length relative to the anchor, placed at the
 * running file cursor.
 *
 * One pass builds every slot, so a hot block resolves each of its up-to-4096
 * tiles by a direct index instead of re-walking from slot 0 per lookup.
 */

/**
 * Full slot table for a block, columnar and indexed by `slotInBlock`. Two
 * parallel typed arrays rather than an array of `{offset,length}` objects: ~12
 * B per slot instead of ~48 B, with no per-slot allocation.
 */
export interface SlotTable {
  /**
   * Absolute byte offsets in the archive's data section. `Float64Array`, not
   * `Uint32Array`: the data section spans >4 GB, and a double holds integers
   * exactly up to 2^53.
   */
  offset: Float64Array;
  /** Tile byte lengths — always well under 4 GB. */
  length: Uint32Array;
}

export function decodeSizeStream(payload: Uint8Array): SlotTable {
  const reader = new VarintReader(payload);
  const tileCount = reader.read();
  const baseOffset = reader.read();
  const size0 = reader.read();
  if (size0 === 0) {
    throw new Error('tengri: size-stream size_0 is zero');
  }

  const offset = new Float64Array(tileCount);
  const length = new Uint32Array(tileCount);
  offset[0] = baseOffset;
  length[0] = size0;

  let anchorOffset = baseOffset;
  let anchorLength = size0;
  let fileCursor = baseOffset + size0;

  for (let slot = 1; slot < tileCount; slot++) {
    const code = reader.read();
    if (code === 0) {
      offset[slot] = anchorOffset;
      length[slot] = anchorLength;
      continue;
    }

    const slotLength = anchorLength + zigzagDecode(code - 1);
    if (slotLength <= 0) {
      throw new Error('tengri: size-stream produced non-positive length');
    }

    offset[slot] = fileCursor;
    length[slot] = slotLength;
    anchorOffset = fileCursor;
    anchorLength = slotLength;
    fileCursor += slotLength;
  }

  return { offset, length };
}

/**
 * LEB128 varint reader. Accumulates with multiplication (not `<<`) so values
 * above 2^31 — tile-data offsets in multi-GB archives — decode correctly.
 */
class VarintReader {
  private cursor = 0;

  constructor(private readonly bytes: Uint8Array) {}

  read(): number {
    let value = 0;
    let scale = 1;
    for (;;) {
      const byte = this.bytes[this.cursor];
      if (byte === undefined) {
        throw new Error('tengri: varint truncated');
      }

      this.cursor += 1;
      value += (byte & 0x7f) * scale;
      if (byte < 0x80) {
        return value;
      }

      scale *= 128;
    }
  }
}

function zigzagDecode(n: number): number {
  return (n >>> 1) ^ -(n & 1);
}
