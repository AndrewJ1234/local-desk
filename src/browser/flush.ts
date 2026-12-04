/** Runs `next` only when nothing unsaved remains (no editor, or `flush()` is true). Returns false when it did not run. */
export async function flushThen(handle: { flush(): Promise<boolean> } | null, next: () => void): Promise<boolean> {
  try {
    if (handle && !(await handle.flush())) return false;
  } catch {
    return false;
  }
  next();
  return true;
}
