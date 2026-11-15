/** Notes save this long after the last edit. */
export const AUTOSAVE_MS = 1000;

/** Calls `save` once the edits pause for AUTOSAVE_MS. `cancel` drops a pending save. */
export function autosave(save: () => void): { changed(): void; cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => clearTimeout(timer);
  return {
    changed() {
      cancel();
      timer = setTimeout(save, AUTOSAVE_MS);
    },
    cancel,
  };
}
