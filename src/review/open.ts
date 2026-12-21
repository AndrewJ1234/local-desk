import { shell } from "../shell/actions";
import { emit } from "../lib/events";

let pending = false;

/** Opens the Weekly Review on Today. */
export function openReview(): void {
  pending = true;
  shell.switchWorkspace("today");
  // Wait one frame so Today is on screen before it listens.
  requestAnimationFrame(() => setTimeout(() => emit("review-open"), 0));
}

export function takeReviewPending(): boolean {
  const p = pending;
  pending = false;
  return p;
}
