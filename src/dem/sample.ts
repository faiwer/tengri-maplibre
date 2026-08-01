import type { DemChunk } from './decompress';

/** A point located inside a specific tile, with fractional pixel coordinates. */
export interface TilePixel {
  /** Tile X at the requested zoom. */
  x: number;
  /** Tile Y at the requested zoom. */
  y: number;
  /** Horizontal position within the tile, 0..1 (west -> east). */
  fx: number;
  /** Vertical position within the tile, 0..1 (north -> south). */
  fy: number;
}

/**
 * Locate a lng/lat inside the web-mercator XYZ tile pyramid at zoom `z`. The
 * `.tengri-map` archive is a standard slippy-tile grid, so this is the usual
 * spherical-mercator projection. `fx`/`fy` are the fractional position inside
 * the tile (0..1), ready to feed {@link sampleDemChunk}.
 */
export function lngLatToTilePixel(
  lng: number,
  lat: number,
  z: number,
): TilePixel {
  const n = 2 ** z;
  const xWorld = ((lng + 180) / 360) * n;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const yWorld =
    (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * n;

  const x = Math.floor(xWorld);
  const y = Math.floor(yWorld);
  return { x, y, fx: xWorld - x, fy: yWorld - y };
}

/**
 * Bilinearly sample an elevation (metres) from a decoded DEM tile at fractional
 * tile position `fx`/`fy` (0..1). Mirrors the pixel-centre mapping and bilinear
 * blend used to Terrarium-encode tiles in {@link ./terrarium.ts}.
 */
export function sampleDemChunk(
  chunk: DemChunk,
  fx: number,
  fy: number,
): number {
  const sx = sourceCoord(fx, chunk.width);
  const sy = sourceCoord(fy, chunk.height);

  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const x1 = Math.min(x0 + 1, chunk.width - 1);
  const y1 = Math.min(y0 + 1, chunk.height - 1);
  const xw = sx - x0;
  const yw = sy - y0;

  const nw = chunk.elevations[y0 * chunk.width + x0];
  const ne = chunk.elevations[y0 * chunk.width + x1];
  const sw = chunk.elevations[y1 * chunk.width + x0];
  const se = chunk.elevations[y1 * chunk.width + x1];
  const north = nw + (ne - nw) * xw;
  const south = sw + (se - sw) * xw;
  return north + (south - north) * yw;
}

/** Map a 0..1 fractional tile position to a pixel-centre-aligned source coord. */
function sourceCoord(fraction: number, sourceLen: number): number {
  if (sourceLen === 1) {
    return 0;
  }

  return clamp(fraction * sourceLen - 0.5, 0, sourceLen - 1);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
