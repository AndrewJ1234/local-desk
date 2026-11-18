/** Saves the note, then runs `next`. On a save error `next` does not run; returns the error text (or null). */
export async function flushThen(handle: { save(): Promise<void> } | null, next: () => void): Promise<string | null> {
  try {
    await handle?.save();
  } catch (e) {
    return String(e);
  }
  next();
  return null;
}
