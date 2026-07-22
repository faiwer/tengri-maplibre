import { decompress } from 'fzstd';

import {
  ENVELOPE_OVERHEAD,
  EXTRA_PREFIX_LEN,
  ZSTD_FRAME_MAGIC,
} from './constants';

/** One neighbour size-stream packed into an envelope, tagged by its mode bit. */
export interface EnvelopeExtra {
  /** Mode-bit index (0..6): 0 parent, 1..3 siblings, 4..6 cousins. */
  bit: number;
  /** Still-compressed neighbour size-stream (zstd magic stripped). */
  packed: Uint8Array;
}

/** A decoded block envelope: this block's size-stream plus free neighbours. */
export interface ParsedEnvelope {
  /** Still-compressed size-stream for the envelope's own block. */
  self: Uint8Array;
  extras: EnvelopeExtra[];
}

/**
 * Split a 16 KiB block envelope into its self size-stream and any neighbour
 * "extras" packed after it. Layout:
 * `[mode: u8][len_self: u16 LE][self][ (len_extra: u16 LE)(extra) ]* [zero pad]`.
 * Extras are stored in mode-bit order (only set bits present), matching
 * `server/crates/tengri-maps/src/tree/export/pack_extras.rs`.
 *
 * Returns fresh buffers (via `slice`) so callers can cache the ~KB streams
 * without pinning the whole 16 KiB envelope.
 */
export function parseEnvelope(envelope: Uint8Array): ParsedEnvelope {
  if (envelope.length < ENVELOPE_OVERHEAD) {
    throw new Error('tengri: envelope too small');
  }

  const mode = envelope[0];
  const lenSelf = envelope[1] | (envelope[2] << 8);
  let cursor = ENVELOPE_OVERHEAD + lenSelf;
  if (cursor > envelope.length) {
    throw new Error('tengri: envelope self-payload exceeds block size');
  }
  const self = envelope.slice(ENVELOPE_OVERHEAD, cursor);

  const extras: EnvelopeExtra[] = [];
  for (let bit = 0; bit < 7; bit++) {
    if (!(mode & (1 << bit))) {
      continue;
    }

    if (cursor + EXTRA_PREFIX_LEN > envelope.length) {
      throw new Error(
        'tengri: envelope extra length prefix exceeds block size',
      );
    }

    const lenExtra = envelope[cursor] | (envelope[cursor + 1] << 8);
    cursor += EXTRA_PREFIX_LEN;
    const end = cursor + lenExtra;
    if (end > envelope.length) {
      throw new Error('tengri: envelope extra payload exceeds block size');
    }

    extras.push({ bit, packed: envelope.slice(cursor, end) });
    cursor = end;
  }

  return { self, extras };
}

/**
 * Inflate a packed size-stream. The stored payload has the 4-byte zstd frame
 * magic stripped; prepend it back before decoding.
 */
export function inflateSizeStream(packed: Uint8Array): Uint8Array {
  const framed = new Uint8Array(ZSTD_FRAME_MAGIC.length + packed.length);
  framed.set(ZSTD_FRAME_MAGIC, 0);
  framed.set(packed, ZSTD_FRAME_MAGIC.length);
  return decompress(framed);
}
