/**
 * Wire-format constants for the `.tengri-map` archive, mirrored from
 * `server/crates/tengri-maps/src/tree/format.rs`. These are format invariants,
 * not per-file values — the adapter never reads the file header, so they must
 * match the Rust writer exactly.
 */

/** Fixed header length in bytes. The block region starts here. */
export const HEADER_LEN = 66;

/** On-disk size of every block envelope, regardless of payload. */
export const BLOCK_SIZE = 16_384;

/** Tiles per block edge (square). */
export const BLOCK_W = 64;
export const BLOCK_H = 64;

/** `[mode: u8][len_self: u16 LE]` prefix inside each envelope. */
export const ENVELOPE_OVERHEAD = 3;

/** `[len_extra: u16 LE]` prefix before each packed neighbour extra. */
export const EXTRA_PREFIX_LEN = 2;

/** Zstd frame magic, stripped from stored payloads and prepended on decode. */
export const ZSTD_FRAME_MAGIC = new Uint8Array([0x28, 0xb5, 0x2f, 0xfd]);

/** Elevation quantum in metres stored by the compressed DEM format. */
export const DEM_QUANTIZATION_METERS = 8;

/** Largest per-side DEM raster tile the format emits. */
export const MAX_DEM_TILE_SIDE = 256;

/** Signed delta widths considered by the DEM bit-packer. */
export const DEM_MIN_DELTA_BITS = 2;
export const DEM_MAX_DELTA_BITS = 8;

/** Default square tile size for the synthesized `raster-dem` source. */
export const DEFAULT_TILE_SIZE = 256;
