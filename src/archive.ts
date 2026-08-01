import { BLOCK_SIZE, HEADER_LEN } from './constants';
import { inflateSizeStream, parseEnvelope } from './envelope';
import { TengriGrid } from './grid';
import { Lru } from './lru';
import { decodeSizeStream, type SlotTable } from './sizeStream';
import type { TengriParams } from './url';

/** Default number of index block entries kept in the LRU. Worst case (all
 * decoded, full 64×64 blocks) ~96 MiB: 48 KiB/table. */
const DEFAULT_CACHE_SIZE = 2048;

/**
 * A cached block: the still-compressed size-stream while it's cold, upgraded
 * in place to a decoded slot table the first time one of its tiles is read.
 * Neighbour blocks pulled in for free stay `Uint8Array` until touched.
 */
type BlockEntry = Uint8Array | SlotTable;

/**
 * Reads tile payloads from a `.tengri-map` archive over HTTP range requests.
 * The file header is never fetched — geometry comes from {@link TengriParams}.
 * Packed (still-compressed) size-streams are cached in an LRU and inflated only
 * on the lookup that needs them.
 */
export class TengriArchive {
  private readonly grid: TengriGrid;
  /** One entry per block, keyed by block id. Holds the *promise*, so a pending
   * entry doubles as in-flight dedup and resolves in place to a {@link
   * BlockEntry} that upgrades from packed bytes to a decoded slot table. */
  private readonly cache: Lru<number, Promise<BlockEntry>>;

  /** Live archives keyed by `fileUrl`, so all consumers of one `.tengri-map`
   * share a single range-request LRU. See {@link TengriArchive.shared}. */
  private static readonly instances = new Map<string, TengriArchive>();

  constructor(
    private readonly params: TengriParams,
    options?: { cacheSize?: number },
  ) {
    this.grid = new TengriGrid(params.bounds, params.minZoom, params.maxZoom);
    this.cache = new Lru(options?.cacheSize ?? DEFAULT_CACHE_SIZE);
  }

  /**
   * Get the shared archive for `params.fileUrl`, constructing it on first use.
   * A `.tengri-map` has one fixed geometry, so the file URL is a sound identity
   * key — every consumer (the maplibre protocol, the DEM loader, the chart)
   * then hits one LRU instead of each pulling tiles independently. `options`
   * (e.g. `cacheSize`) only applies on the first, constructing call.
   */
  static shared(
    params: TengriParams,
    options?: { cacheSize?: number },
  ): TengriArchive {
    const existing = this.instances.get(params.fileUrl);
    if (existing) {
      return existing;
    }

    const archive = new TengriArchive(params, options);
    this.instances.set(params.fileUrl, archive);
    return archive;
  }

  /** Raw stored bytes of tile `(z, x, y)` — DEM chunk or WebP image. */
  async tileBytes(
    z: number,
    x: number,
    y: number,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    const { blockId, slotInBlock } = this.grid.blockFor(z, x, y);
    const table = await this.getSlotTable(blockId);
    const offset = table.offset[slotInBlock];
    const length = table.length[slotInBlock];
    return this.rangeGet(offset, offset + length - 1, { z, x, y }, signal);
  }

  /**
   * Slot table for `blockId`, decoding the packed size-stream on first touch and
   * caching the table back so later tiles in the same block are a direct index.
   */
  private async getSlotTable(blockId: number): Promise<SlotTable> {
    const entry = await this.blockEntry(blockId);
    if (!(entry instanceof Uint8Array)) {
      return entry; // SlotTable
    }

    const table = decodeSizeStream(inflateSizeStream(entry));
    this.cache.set(blockId, Promise.resolve(table));
    return table;
  }

  private blockEntry(blockId: number): Promise<BlockEntry> {
    const cached = this.cache.get(blockId);
    if (cached) {
      return cached;
    }

    const fetchingPromise = this.fetchEnvelope(blockId);
    this.cache.set(blockId, fetchingPromise);
    // A rejected fetch must not stay cached, or the block is wedged forever.
    // Drop it so the next request retries; no other promise can exist for this
    // key yet (callers get this one until it's evicted here).
    fetchingPromise.catch(() => {
      this.cache.delete(blockId);
    });

    return fetchingPromise;
  }

  /**
   * Pull `blockId`'s 16 KiB envelope and cache every size-stream it carries: the
   * block's own, plus the neighbour "extras" the packer bundled into its free
   * space (typically 3-7 blocks — parent, siblings, cousins). Panning across a
   * block boundary then hits the LRU instead of the network. Returns the block's
   * own packed stream. No AbortSignal — the fetch is shared across the block's
   * tiles and its neighbours, so no single caller may cancel it, and a 16 KiB
   * index read is cheap.
   */
  private async fetchEnvelope(blockId: number): Promise<Uint8Array> {
    const start = HEADER_LEN + blockId * BLOCK_SIZE;
    const envelope = await this.rangeGet(start, start + BLOCK_SIZE - 1, {
      b: blockId,
    });
    const { self, extras } = parseEnvelope(envelope);

    // Seed neighbours as packed bytes (lazy — decoded only if read). Never
    // clobber an existing entry: it may already be a decoded table, or its own
    // in-flight fetch, and the bytes would be identical anyway.
    const neighbours = this.grid.neighbourBlockIds(blockId);
    for (const extra of extras) {
      const neighbourId = neighbours[extra.bit];
      if (neighbourId != null && !this.cache.has(neighbourId)) {
        this.cache.set(neighbourId, Promise.resolve(extra.packed));
      }
    }

    return self; // Uint8Array
  }

  private async rangeGet(
    start: number,
    end: number,
    tag: Record<string, number>,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    const response = await fetch(this.requestUrl(tag), {
      headers: { Range: `bytes=${start}-${end}` },
      signal,
    });
    // Require 206: a 200 means the server ignored Range and is about to stream
    // the entire (multi-GB) archive — refuse rather than buffer it.
    if (response.status !== 206) {
      throw new Error(
        `tengri: range request failed (HTTP ${response.status}); server must support byte ranges`,
      );
    }

    return new Uint8Array(await response.arrayBuffer());
  }

  /**
   * File URL tagged for devtools: `?z=&x=&y=` for tile-payload reads, `?b=` for
   * index-block (envelope) reads. The byte range travels in the `Range` header;
   * these params only make requests self-identifying and are ignored by the
   * server.
   */
  private requestUrl(tag: Record<string, number>): string {
    const url = new URL(this.params.fileUrl);
    for (const [key, value] of Object.entries(tag)) {
      url.searchParams.set(key, String(value));
    }
    return url.toString();
  }
}
