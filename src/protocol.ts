import { TengriArchive } from './archive';
import { decompressDemTile } from './dem/decompress';
import { readCompressedDemTile } from './dem/readTile';
import { demToTerrariumPng } from './dem/terrarium';
import { buildTileJson } from './tilejson';
import { parseTengriRequest, PROTOCOL, type TengriParams } from './url';
import { webpTileToArrayBuffer } from './webp';

/** Structural view of maplibre-gl's protocol registration surface. */
export interface MapLibreProtocolHost {
  addProtocol(
    customProtocol: string,
    action: (
      request: { url: string },
      abortController: AbortController,
    ) => Promise<{ data: unknown }>,
  ): void;
  removeProtocol(customProtocol: string): void;
}

export interface RegisterOptions {
  /** Packed size-streams kept per source archive. */
  cacheSize?: number;
}

/**
 * Register the `tengri://` protocol on a maplibre-gl instance. Call once at app
 * startup (before any map mounts). A source `url:
 * 'tengri://<fileUrl>?maxZ=..&t=dem'` then resolves via range requests, with
 * DEM tiles transcoded to Terrarium PNG.
 */
export function registerTengriProtocol(
  maplibre: MapLibreProtocolHost,
  options: RegisterOptions = {},
): void {
  // Geometry + archive per source, keyed by file URL and populated when the
  // source's TileJSON is resolved. Tile URLs carry only coordinates, so this is
  // where the handler recovers `bounds`/`kind`/`tileSize` — a `.tengri-map`
  // file has one fixed geometry, so the file URL is a sound key.
  const sources = new Map<
    string,
    { params: TengriParams; archive: TengriArchive }
  >();

  maplibre.addProtocol(PROTOCOL, async (request, abortController) => {
    const parsed = parseTengriRequest(request.url);

    if (parsed.type === 'source') {
      // MapLibre resolves the source URL once. Register its geometry, then hand
      // back TileJSON whose `tiles` template drives the per-tile requests.
      const { params } = parsed;
      if (!sources.has(params.fileUrl)) {
        sources.set(params.fileUrl, {
          params,
          archive: new TengriArchive(params, { cacheSize: options.cacheSize }),
        });
      }
      return { data: buildTileJson(params) };
    }

    const { fileUrl, z, x, y } = parsed.tile;
    const source = sources.get(fileUrl);
    if (!source) {
      throw new Error(
        `tengri: tile requested before its source was resolved (${fileUrl})`,
      );
    }

    const bytes = await source.archive.tileBytes(
      z,
      x,
      y,
      abortController.signal,
    );

    switch (source.params.kind) {
      case 'dem': {
        const dem = decompressDemTile(readCompressedDemTile(bytes));
        return { data: await demToTerrariumPng(dem, source.params.tileSize) };
      }
      case 'webp':
        return { data: webpTileToArrayBuffer(bytes) };
      default:
        throw new Error(
          `tengri: unsupported tile kind "${source.params.kind}"`,
        );
    }
  });
}

export function removeTengriProtocol(maplibre: MapLibreProtocolHost): void {
  maplibre.removeProtocol(PROTOCOL);
}
