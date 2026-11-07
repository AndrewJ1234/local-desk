// Tap-or-hold on one key: tap toggles dictation, hold talks until release.
export const HOLD_MS = 400;

/** `downAt` is set while the key that started the session is still held. */
export type PttState = { active: boolean; downAt: number | null };
export type PttEvent = { type: "down"; t: number; repeat: boolean } | { type: "up"; t: number };
export const IDLE: PttState = { active: false, downAt: null };

export function ptt(s: PttState, ev: PttEvent): { state: PttState; action: "start" | "stop" | null } {
  if (ev.type === "down") {
    if (ev.repeat) return { state: s, action: null };
    return s.active ? { state: IDLE, action: "stop" } : { state: { active: true, downAt: ev.t }, action: "start" };
  }
  if (!s.active || s.downAt === null) return { state: s, action: null };
  return ev.t - s.downAt >= HOLD_MS
    ? { state: IDLE, action: "stop" }
    : { state: { active: true, downAt: null }, action: null };
}
