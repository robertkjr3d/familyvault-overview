// Helpers for the Settings page: has the person typed something different from
// what is saved? Compares the way each field is actually saved (an empty box
// is saved as a default value, whole-number fields are rounded down), so a
// field that was just saved never keeps showing "Unsaved changes".

/** The number that would be saved for what is typed in the box. */
export function savedNumber(typed: string, emptyAs: number | null, whole = false): number | null {
  const n = parseFloat(typed);
  // 0 counts as empty for fields saved with a fallback (e.g. `parseInt(x) || 65`).
  if (Number.isNaN(n) || (n === 0 && emptyAs !== 0)) return emptyAs;
  return whole ? Math.trunc(n) : n;
}

/**
 * True when the typed text would save the same number that is already saved.
 * `saved` is the value from the database (null/undefined = never saved);
 * `emptyAs` is what an empty box is saved as, and also what an unsaved
 * setting counts as.
 */
export function sameAsSaved(
  typed: string,
  saved: unknown,
  emptyAs: number | null,
  whole = false,
): boolean {
  const now = savedNumber(typed, emptyAs, whole);
  const before =
    saved === null || saved === undefined ? emptyAs : savedNumber(String(saved), emptyAs, whole);
  return now === before;
}
