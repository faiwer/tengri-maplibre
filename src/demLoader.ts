import { TengriArchive } from './archive';
import { demBytesToTerrariumPng } from './dem/tile';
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
}

/**
 * Build a {@link TengriDemLoader} from a `tengri://<fileUrl>?maxZ=..&t=dem`
 * source URL. Shares nothing with {@link registerTengriProtocol}'s per-source
 * archives — the caller owns this one.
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

  const archive = new TengriArchive(params, { cacheSize: options.cacheSize });

  return {
    minZoom: params.minZoom,
    maxZoom: params.maxZoom,
    tileSize: params.tileSize,
    async loadTerrariumTile(z, x, y, signal) {
      const bytes = await archive.tileBytes(z, x, y, signal);
      return demBytesToTerrariumPng(bytes, params.tileSize);
    },
  };
}
