// Small string helpers shared across modules.

/**
 * Orders strings by UTF-16 code units, exactly as `.sort()` does with no compare function. Never use
 * `localeCompare` for this: its order depends on the computer's language, and `stableStringify` sorts
 * the keys of the text the evidence log hashes, so published runs would stop verifying.
 */
export function byCodeUnit(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/** `text` without the slashes at its end. A loop, because the pattern `/+$` takes quadratic time. */
export function trimTrailingSlashes(text: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === "/") end--;
  return text.slice(0, end);
}
