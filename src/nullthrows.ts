/**
 * Narrow `value` to a non-nullish type or throw. Use it instead of the `!`
 * non-null assertion: `!` lies to the type system with no runtime check, so
 * when reality disagrees the bug surfaces far from the cause. `nullthrows`
 * fails loud, at the assertion site, with a stack trace.
 *
 * Reach for it when you have a structural reason the value is present (a key
 * just `set` in a `Map`, a route param the router guarantees). For values that
 * legitimately may be missing, handle the absence with a normal check.
 */
export function nullthrows<T>(
  value: T | null | undefined,
  message?: Error | string,
): T {
  if (value != null) {
    return value;
  }

  if (message instanceof Error) {
    throw message;
  }

  throw new Error(message ?? `Expected non-nullish value, got ${value}`);
}
