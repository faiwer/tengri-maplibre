import { decompress } from 'fzstd';

import {
  DEM_MAX_DELTA_BITS,
  DEM_MIN_DELTA_BITS,
  DEM_QUANTIZATION_METERS,
  MAX_DEM_TILE_SIDE,
} from '../constants';
import type { CompressedDemTile } from './readTile';

/** Decoded elevation grid, row-major, in metres. */
export interface DemChunk {
  width: number;
  height: number;
  /** Elevations in metres, quantized to {@link DEM_QUANTIZATION_METERS}. */
  elevations: Int16Array;
}

/**
 * Reconstruct an elevation grid from a compressed DEM tile, mirroring
 * `server/crates/tengri-maps/src/dem/decompress.rs`: zstd-inflate the deltas,
 * then walk pixels applying either an explicit fix or a bit-packed signed delta
 * against the neighbour reference (left, or the pixel above at row starts).
 */
export function decompressDemTile(tile: CompressedDemTile): DemChunk {
  validate(tile);

  const deltas = decompress(tile.deltas);
  const { width, height } = tile;
  const pointCount = width * height;

  // Stored elevations are quantized units (metres / 8), clamped to [0, 32767].
  const stored = new Int16Array(pointCount);
  stored[0] = normalize(tile.start);

  const bits = new BitReader(deltas);
  let fixIdx = 0;

  for (let idx = 1; idx < pointCount; ++idx) {
    const fix = tile.fixes[fixIdx];
    if (fix && fix.idx === idx) {
      stored[idx] = normalize(fix.elevation);
      fixIdx += 1;
      continue;
    }

    const delta = bits.readSigned(tile.sizePerDelta);
    stored[idx] = normalize(stored[referenceIdx(idx, width)] + delta);
  }

  const elevations = new Int16Array(pointCount);
  for (let i = 0; i < pointCount; i++) {
    elevations[i] = restore(stored[i]);
  }

  return { width, height, elevations };
}

function validate(tile: CompressedDemTile): void {
  if (
    tile.sizePerDelta < DEM_MIN_DELTA_BITS ||
    tile.sizePerDelta > DEM_MAX_DELTA_BITS
  ) {
    throw new Error(`tengri: invalid DEM delta size ${tile.sizePerDelta}`);
  }

  if (
    tile.width === 0 ||
    tile.height === 0 ||
    tile.width > MAX_DEM_TILE_SIDE ||
    tile.height > MAX_DEM_TILE_SIDE
  ) {
    throw new Error(
      `tengri: unsupported DEM dimensions ${tile.width}x${tile.height}`,
    );
  }
}

/** Reference pixel for a delta: the one above at row starts, else the left one. */
function referenceIdx(idx: number, width: number): number {
  return idx % width === 0 ? idx - width : idx - 1;
}

function normalize(elevation: number): number {
  return Math.min(Math.max(elevation, 0), 32767);
}

function restore(stored: number): number {
  return Math.min(Math.max(stored * DEM_QUANTIZATION_METERS, 0), 32767);
}

/** MSB-first bit reader for signed two's-complement fields up to 16 bits. */
class BitReader {
  private bitIdx = 0;

  constructor(private readonly bytes: Uint8Array) {}

  readSigned(width: number): number {
    const value = this.readBits(width);
    const signBit = 1 << (width - 1);
    return value & signBit ? value - (1 << width) : value;
  }

  private readBits(width: number): number {
    let value = 0;
    for (let i = 0; i < width; i++) {
      const byte = this.bytes[this.bitIdx >> 3] ?? 0;
      const shift = 7 - (this.bitIdx & 7);
      value = (value << 1) | ((byte >> shift) & 1);
      this.bitIdx += 1;
    }
    return value;
  }
}
