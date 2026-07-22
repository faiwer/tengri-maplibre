import { DEFAULT_TILE_SIZE } from './constants';
import type { XyzBounds } from './grid';

export const PROTOCOL = 'tengri';

export type TileKind = 'dem' | 'webp';

/** Everything the adapter needs, decoded from the source URL's query. */
export interface TengriParams {
  /** Bare file URL for range requests — no adapter query params. */
  fileUrl: string;
  minZoom: number;
  maxZoom: number;
  /** Tile rect at `maxZoom`. */
  bounds: XyzBounds;
  kind: TileKind;
  /** Archive format version (`VERSION: u8` server-side). `null` means unspecified. */
  version: number | null;
  /** Square tile size for the synthesized source. */
  tileSize: number;
}

/**
 * A tile fetch. Carries only the archive URL and coordinates — the geometry is
 * looked up from the source registered when its TileJSON was resolved, so tile
 * URLs stay minimal.
 */
export interface TengriTileRequest {
  fileUrl: string;
  z: number;
  x: number;
  y: number;
}

/**
 * A parsed `tengri://` request. Source URLs (no `z`/`x`/`y`) carry the full
 * geometry; tile URLs carry only coordinates.
 */
export type TengriRequest =
  | { type: 'source'; params: TengriParams }
  | { type: 'tile'; tile: TengriTileRequest };

/**
 * Parse a `tengri://<fileUrl>?<params>` URL. The file header is never fetched,
 * so a *source* URL must carry the archive geometry (`maxZ` and `t` mandatory).
 * A *tile* URL (has `z`/`x`/`y`) carries only coordinates; its geometry comes
 * from the source registered at TileJSON resolution.
 */
export function parseTengriRequest(raw: string): TengriRequest {
  const inner = innerUrl(raw);
  const query = inner.searchParams;
  const fileUrl = `${inner.origin}${inner.pathname}`;

  if (query.has('z') || query.has('x') || query.has('y')) {
    return {
      type: 'tile',
      tile: {
        fileUrl,
        z: requireInt(query, 'z'),
        x: requireInt(query, 'x'),
        y: requireInt(query, 'y'),
      },
    };
  }

  return { type: 'source', params: parseParams(fileUrl, query) };
}

function innerUrl(raw: string): URL {
  const prefix = `${PROTOCOL}://`;
  if (!raw.startsWith(prefix)) {
    throw new Error(`tengri: expected a ${prefix} URL, got "${raw}"`);
  }

  return new URL(raw.slice(prefix.length));
}

function parseParams(fileUrl: string, query: URLSearchParams): TengriParams {
  const maxZoom = requireInt(query, 'maxZ');
  const minZoom = optionalInt(query, 'minZ') ?? 0;
  if (minZoom > maxZoom) {
    throw new Error(`tengri: minZ (${minZoom}) exceeds maxZ (${maxZoom})`);
  }

  return {
    fileUrl,
    minZoom,
    maxZoom,
    bounds: parseBounds(query.get('bounds'), maxZoom),
    kind: parseKind(query.get('t')),
    version: optionalInt(query, 'v'),
    tileSize: optionalInt(query, 'ts') ?? DEFAULT_TILE_SIZE,
  };
}

function parseKind(value: string | null): TileKind {
  if (value === 'dem' || value === 'webp') {
    return value;
  }

  throw new Error(`tengri: missing/unknown tile type "t" (got "${value}")`);
}

/**
 * `bounds=minX,minY,maxX,maxY` as tile coordinates at `maxZoom`. Missing means
 * the whole planet at that zoom.
 */
function parseBounds(value: string | null, maxZoom: number): XyzBounds {
  const max = (1 << maxZoom) - 1;
  if (value == null) {
    // The whole planet at the given zoom.
    return { minX: 0, minY: 0, maxX: max, maxY: max };
  }

  const parts = value
    .split(',')
    .map((part) => Number.parseInt(part.trim(), 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n))) {
    throw new Error(
      `tengri: bounds must be "minX,minY,maxX,maxY", got "${value}"`,
    );
  }

  const [minX, minY, maxX, maxY] = parts;
  if (
    minX > maxX ||
    minY > maxY ||
    minX < 0 ||
    minY < 0 ||
    maxX > max ||
    maxY > max
  ) {
    throw new Error(
      `tengri: bounds out of range for maxZ=${maxZoom}: "${value}"`,
    );
  }

  return { minX, minY, maxX, maxY };
}

function requireInt(query: URLSearchParams, key: string): number {
  const value = optionalInt(query, key);
  if (value == null) {
    throw new Error(`tengri: missing required query param "${key}"`);
  }
  return value;
}

function optionalInt(query: URLSearchParams, key: string): number | null {
  const raw = query.get(key);
  if (raw == null) {
    return null;
  }

  const value = Number.parseInt(raw, 10);
  if (!Number.isInteger(value)) {
    throw new Error(
      `tengri: query param "${key}" must be an integer, got "${raw}"`,
    );
  }

  return value;
}
