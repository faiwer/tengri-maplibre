/**
 * WebP tiles are stored as plain WebP images, so the adapter just hands the raw
 * bytes to MapLibre's `raster` source (the browser decodes them). Kept minimal
 * on purpose; refine here if per-tile handling is ever needed.
 */
export function webpTileToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer;
}
