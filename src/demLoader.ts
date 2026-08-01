import { TengriArchive } from './archive';
import type { DemChunk } from './dem/decompress';
import { decompressDemTile } from './dem/decompress';
import { readCompressedDemTile } from './dem/readTile';
import { lngLatToTilePixel, sampleDemChunk } from './dem/sample';
import { demBytesToTerrariumPng } from './dem/tile';
import { nullthrows } from './nullthrows';
import { parseTengriRequest } from './url';

/**
 * A standalone DEM tile reader over a single `.tengri-map` archive, decoupled
 * from MapLibre's protocol registry. Can be used with maplibre-contour (which
 * fetches DEM tiles with its own plain-`fetch` manager and can't drive the
 * `tengri://` protocol) so hillshade + contours share one archive and one
 * range-request cache instead of each pulling the DEM independently.
 */
export interface TengriDemLoader {
  minZoom: number;
  maxZoom: number;
  /** Square size of the emitted Terrarium PNGs. */
  tileSize: number;
  /** Terrarium PNG for tile `(z, x, y)`. */
  loadTerrariumTile(
    z: number,
    x: number,
    y: number,
    signal?: AbortSignal,
  ): Promise<ArrayBuffer>;
  /**
   * Ground elevation in metres for each point, sampled at `maxZoom`. Points are
   * grouped by tile so each tile is fetched + decoded once regardless of how
   * many points fall inside it. Returns `null` if any tile fails to load — the
   * archive can't back this flight, so the series isn't worth showing.
   */
  elevationsAt(
    points: LngLat[],
    signal?: AbortSignal,
  ): Promise<Float32Array | null>;
}

/**
 * Build a {@link TengriDemLoader} from a `tengri://<fileUrl>?maxZ=..&t=dem`
 * source URL. The underlying {@link TengriArchive} is shared per file URL via
 * {@link TengriArchive.shared}, so this loader, the maplibre `tengri://`
 * protocol, and any other caller hit one range-request cache.
 */
export function createTengriDemLoader(
  sourceUrl: string,
  options: { cacheSize?: number } = {},
): TengriDemLoader {
  const parsed = parseTengriRequest(sourceUrl);
  if (parsed.type !== 'source') {
    throw new Error(
      `tengri: DEM loader needs a source URL (with maxZ/t), got a tile URL: ${sourceUrl}`,
    );
  }

  const { params } = parsed;
  if (params.kind !== 'dem') {
    throw new Error(`tengri: DEM loader requires t=dem, got t=${params.kind}`);
  }

  const archive = TengriArchive.shared(params, { cacheSize: options.cacheSize });

  const loadChunk = async (
    z: number,
    x: number,
    y: number,
    signal?: AbortSignal,
  ): Promise<DemChunk> => {
    const bytes = await archive.tileBytes(z, x, y, signal);
    return decompressDemTile(readCompressedDemTile(bytes));
  };

  return {
    minZoom: params.minZoom,
    maxZoom: params.maxZoom,
    tileSize: params.tileSize,
    async loadTerrariumTile(z, x, y, signal) {
      const bytes = await archive.tileBytes(z, x, y, signal);
      return demBytesToTerrariumPng(bytes, params.tileSize);
    },
    async elevationsAt(points, signal) {
      const z = params.maxZoom;
      const tiles = getXYZTilesFromFixes(points, z);
      try {
        const chunks = await loadTiles(tiles, (x, y) =>
          loadChunk(z, x, y, signal),
        );
        return sampleGround(points, z, chunks);
      } catch (err) {
        // A failed tile means the archive can't back this flight — drop the
        // whole series. Aborts are the caller's cleanup signal, not a failure.
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
        return null;
      }
    },
  };
}

/** A geographic point to sample. */
export interface LngLat {
  /** Decimal degrees. */
  lat: number;
  /** Decimal degrees. */
  lng: number;
}

interface TileXY {
  x: number;
  y: number;
}

const tileKey = (x: number, y: number): string => `${x}/${y}`;

/** Distinct `maxZoom` tiles the points fall in, keyed by {@link tileKey}. */
const getXYZTilesFromFixes = (points: LngLat[], z: number): Map<string, TileXY> => {
  const tiles = new Map<string, TileXY>();
  for (const { lng, lat } of points) {
    const { x, y } = lngLatToTilePixel(lng, lat, z);
    const key = tileKey(x, y);
    if (!tiles.has(key)) {
      tiles.set(key, { x, y });
    }
  }
  return tiles;
};

/**
 * Decode every tile, in bounded batches so we don't fire them all at the server
 * at once. Rejects if any tile fails to load.
 */
const loadTiles = async (
  tiles: Map<string, TileXY>,
  load: (x: number, y: number) => Promise<DemChunk>,
): Promise<Map<string, DemChunk>> => {
  const chunks = new Map<string, DemChunk>();
  const entries = [...tiles];
  for (let i = 0; i < entries.length; i += TILE_FETCH_BATCH) {
    await Promise.all(
      entries.slice(i, i + TILE_FETCH_BATCH).map(async ([key, { x, y }]) => {
        chunks.set(key, await load(x, y));
      }),
    );
  }
  return chunks;
};

/** Sample the ground elevation at each point from its (already loaded) tile. */
const sampleGround = (
  points: LngLat[],
  z: number,
  chunks: Map<string, DemChunk>,
): Float32Array => {
  const out = new Float32Array(points.length);
  for (let i = 0; i < points.length; i++) {
    const { lng, lat } = points[i];
    const { x, y, fx, fy } = lngLatToTilePixel(lng, lat, z);
    // loadTiles populated a chunk for every tile these points fall in.
    const chunk = nullthrows(chunks.get(tileKey(x, y)));
    out[i] = sampleDemChunk(chunk, fx, fy);
  }
  return out;
};

/** Max tiles fetched concurrently per {@link TengriDemLoader.elevationsAt} call. */
const TILE_FETCH_BATCH = 8;
