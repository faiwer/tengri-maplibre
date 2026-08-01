import { decompressDemTile } from './decompress';
import { readCompressedDemTile } from './readTile';
import { demToTerrariumPng } from './terrarium';

/**
 * Decode a stored DEM tile payload and re-encode it as a Terrarium PNG of the
 * given square `tileSize` — the shape MapLibre's `raster-dem` consumes and
 * maplibre-contour decodes back to elevations.
 */
export function demBytesToTerrariumPng(
  bytes: Uint8Array,
  tileSize: number,
): Promise<ArrayBuffer> {
  const dem = decompressDemTile(readCompressedDemTile(bytes));
  return demToTerrariumPng(dem, tileSize);
}
