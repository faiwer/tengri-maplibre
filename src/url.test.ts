import { describe, expect, it } from 'vitest';

import { parseTengriRequest } from './url';

const BASE = 'tengri://https://maps.example.dev/world.tengri-map';

describe('parseTengriRequest', () => {
  it('parses a source URL and defaults bounds to the whole planet', () => {
    const parsed = parseTengriRequest(`${BASE}?maxZ=11&t=dem`);
    expect(parsed.type).toBe('source');
    if (parsed.type !== 'source') {
      throw new Error('expected a source request');
    }
    expect(parsed.params).toMatchObject({
      fileUrl: 'https://maps.example.dev/world.tengri-map',
      minZoom: 0,
      maxZoom: 11,
      kind: 'dem',
      tileSize: 256,
      version: null,
      bounds: { minX: 0, minY: 0, maxX: 2047, maxY: 2047 },
    });
  });

  it('parses explicit source params', () => {
    const parsed = parseTengriRequest(
      `${BASE}?minZ=2&maxZ=11&t=webp&ts=512&bounds=1,2,3,4&v=7`,
    );
    expect(parsed.type).toBe('source');
    if (parsed.type !== 'source') {
      throw new Error('expected a source request');
    }
    expect(parsed.params).toMatchObject({
      minZoom: 2,
      maxZoom: 11,
      kind: 'webp',
      tileSize: 512,
      version: 7,
      bounds: { minX: 1, minY: 2, maxX: 3, maxY: 4 },
    });
  });

  it('parses a slim tile URL as coordinates only', () => {
    const parsed = parseTengriRequest(`${BASE}?z=5&x=6&y=7`);
    expect(parsed.type).toBe('tile');
    if (parsed.type !== 'tile') {
      throw new Error('expected a tile request');
    }
    expect(parsed.tile).toEqual({
      fileUrl: 'https://maps.example.dev/world.tengri-map',
      z: 5,
      x: 6,
      y: 7,
    });
  });

  it('rejects a missing maxZ on a source URL', () => {
    expect(() => parseTengriRequest(`${BASE}?t=dem`)).toThrow(/maxZ/);
  });

  it('rejects an unknown tile type', () => {
    expect(() => parseTengriRequest(`${BASE}?maxZ=5&t=png`)).toThrow(
      /tile type/,
    );
  });
});
