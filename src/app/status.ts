// Everyone's status: Online, Away, Busy, On a call or Offline. Each open page
// puts its status in room presence (`stt`); a person with several pages open
// shows the most present one. Your own status follows what you do (no input
// here for 5 minutes: Away; a call open: On a call) unless you set Away or
// Busy yourself. Busy also keeps new messages quiet (no sound).

import { computed, effect, signal } from "@preact/signals";
import * as S from "./store";
import { playChime } from "./ringtone";

export type Status = "online" | "away" | "busy" | "call" | "offline";
export type StatusChoice = "auto" | "away" | "busy";

const KEY = "cm.status";
const IDLE_MS = 5 * 60 * 1000;

export const statusChoice = signal<StatusChoice>(readChoice());
function readChoice(): StatusChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === "away" || v === "busy" ? v : "auto";
  } catch {
    return "auto";
  }
}
export function setStatusChoice(v: StatusChoice) {
  statusChoice.value = v;
  try {
    localStorage.setItem(KEY, v);
  } catch {}
}

/** True while this page knows you're in a call (set by the call module). */
export const onCall = signal(false);

let lastInput = Date.now();
const idle = signal(false);
const touch = () => {
  lastInput = Date.now();
  if (idle.value) idle.value = false;
};
for (const ev of ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"]) addEventListener(ev, touch, { capture: true, passive: true });
addEventListener("focus", touch);
setInterval(() => {
  const v = Date.now() - lastInput > IDLE_MS;
  if (idle.value !== v) idle.value = v;
}, 20_000);

export const myStatus = computed<Status>(() => {
  if (onCall.value) return "call";
  if (statusChoice.value === "busy") return "busy";
  if (statusChoice.value === "away" || idle.value) return "away";
  return "online";
});

// Publish it with this page's presence.
effect(() => {
  const stt = myStatus.value;
  setTimeout(() => {
    S.presenceExtra.value = { ...S.presenceExtra.peek(), stt };
    S.setPresence();
  }, 0);
});

const RANK: Record<Status, number> = { call: 4, busy: 3, online: 2, away: 1, offline: 0 };
const KNOWN = new Set<Status>(["online", "away", "busy", "call"]);

/** A person's status from the pages they have open (offline when none). */
export function statusOf(uid: string): Status {
  if (uid && uid === S.me.value?.uid) return myStatus.value;
  let best: Status = "offline";
  for (const p of S.rawPeers.value) {
    if (p.by !== uid) continue;
    const v = (p.presence as Record<string, unknown>).stt;
    // Pages before version 26 don't say: count them as online.
    const st: Status = typeof v === "string" && KNOWN.has(v as Status) ? (v as Status) : "online";
    if (RANK[st] > RANK[best]) best = st;
  }
  return best;
}

export const STATUS_LABEL: Record<Status, string> = {
  online: "Online",
  away: "Away",
  busy: "Busy",
  call: "On a call",
  offline: "Offline",
};

// A short chime for each new message that notifies, unless you're busy or on a call.
S.notifiedHooks.push(() => {
  const st = myStatus.value;
  if (st !== "busy" && st !== "call") playChime();
});
