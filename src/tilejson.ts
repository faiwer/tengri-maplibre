import { PROTOCOL, type TengriParams } from './url';

/** Minimal TileJSON shape MapLibre needs to wire up a raster/raster-dem source. */
export interface TengriTileJson {
  tilejson: '3.0.0';
  scheme: 'xyz';
  tiles: string[];
  minzoom: number;
  maxzoom: number;
  /** `[west, south, east, north]` in degrees. */
  bounds: [number, number, number, number];
  tileSize: number;
}

/**
 * Synthesize TileJSON from source params alone — the file header is never read.
 * The `tiles` template carries only the file URL and the `{z}/{x}/{y}` tokens;
 * geometry lives in the handler's source registry, keyed by file URL, so tile
 * URLs stay minimal.
 */
export function buildTileJson(params: TengriParams): TengriTileJson {
  const { bounds, maxZoom } = params;
  return {
    tilejson: '3.0.0',
    scheme: 'xyz',
    // fileUrl is origin+pathname (no query), so a plain suffix is safe.
    // {z}/{x}/{y} are literal tokens MapLibre substitutes per tile.
    tiles: [`${PROTOCOL}://${params.fileUrl}?z={z}&x={x}&y={y}`],
    minzoom: params.minZoom,
    maxzoom: maxZoom,
    bounds: [
      tileToLng(bounds.minX, maxZoom),
      tileToLat(bounds.maxY + 1, maxZoom),
      tileToLng(bounds.maxX + 1, maxZoom),
      tileToLat(bounds.minY, maxZoom),
    ],
    tileSize: params.tileSize,
  };
}

function tileToLng(x: number, z: number): number {
  return (x / 2 ** z) * 360 - 180;
}

function tileToLat(y: number, z: number): number {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (180 / Math.PI) * Math.atan(Math.sinh(n));
}
