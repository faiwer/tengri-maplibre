import type { DemChunk } from './decompress';

// Terrarium encodes elevation as `(R * 256 + G + B / 256) - 32768` metres.
const TERRARIUM_MIN = -32768;
const TERRARIUM_MAX = 32767.99609375;

/**
 * Resample an elevation grid to a square `tileSize` and Terrarium-encode it as
 * a lossless PNG, mirroring `server/crates/tengri-maps/src/dem/serve.rs`. PNG
 * (not WebP) because MapLibre reads the exact RGB back for `raster-dem`.
 *
 * The resample is not for quality — it's what makes the tile *legal* MapLibre
 * input. Stored DEM grids are variable-size and can be non-square (each axis is
 * capped independently by `cap_dem_matrix`, e.g. 256×128). MapLibre's `DEMData`
 * rejects non-square tiles outright and throws `dem dimension mismatch` when a
 * tile's neighbour has a different `dim` (it backfills tile borders from
 * neighbours to hide hillshade seams). So every tile must be normalized to one
 * fixed square size; `tileSize` is the max (256), chosen so full-res tiles
 * aren't downsampled. For an already-256² tile this is a pixel-exact no-op.
 */
export async function demToTerrariumPng(
  dem: DemChunk,
  tileSize: number,
): Promise<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(tileSize * tileSize * 4);
  let out = 0;
  for (let oy = 0; oy < tileSize; oy++) {
    const sy = sourceCoord(oy, dem.height, tileSize);
    for (let ox = 0; ox < tileSize; ox++) {
      const sx = sourceCoord(ox, dem.width, tileSize);
      const elevation = sampleBilinear(dem, sx, sy);
      const encoded = clamp(elevation, TERRARIUM_MIN, TERRARIUM_MAX) + 32768;
      const whole = Math.floor(encoded);
      rgba[out] = Math.floor(whole / 256);
      rgba[out + 1] = whole % 256;
      rgba[out + 2] = Math.floor((encoded - whole) * 256);
      rgba[out + 3] = 255;
      out += 4;
    }
  }

  const canvas = new OffscreenCanvas(tileSize, tileSize);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('tengri: 2D canvas context unavailable for DEM encode');
  }

  ctx.putImageData(new ImageData(rgba, tileSize, tileSize), 0, 0);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return blob.arrayBuffer();
}

function sampleBilinear(dem: DemChunk, sx: number, sy: number): number {
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const x1 = Math.min(x0 + 1, dem.width - 1);
  const y1 = Math.min(y0 + 1, dem.height - 1);
  const xw = sx - x0;
  const yw = sy - y0;

  const nw = dem.elevations[y0 * dem.width + x0];
  const ne = dem.elevations[y0 * dem.width + x1];
  const sw = dem.elevations[y1 * dem.width + x0];
  const se = dem.elevations[y1 * dem.width + x1];
  const north = nw + (ne - nw) * xw;
  const south = sw + (se - sw) * xw;
  return north + (south - north) * yw;
}

/** Map an output pixel centre back to a source coordinate (pixel-centre aligned). */
function sourceCoord(
  output: number,
  sourceLen: number,
  tileSize: number,
): number {
  if (sourceLen === 1) {
    return 0;
  }

  const scale = sourceLen / tileSize;
  return clamp((output + 0.5) * scale - 0.5, 0, sourceLen - 1);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
