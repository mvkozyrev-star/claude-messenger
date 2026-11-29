// Notification settings: per chat All / Mentions / Mute, and quiet hours.
// Kept per device (localStorage), like read positions.

export type NotifyMode = "all" | "mentions" | "mute";

export interface Quiet {
  on: boolean;
  /** "HH:MM", local time. When from > to the quiet time runs over midnight. */
  from: string;
  to: string;
  /** Let mentions through during quiet hours. */
  mentions: boolean;
}

export interface NotifyPrefs {
  chats: Record<string, NotifyMode>;
  quiet: Quiet;
}

export const MODES: { id: NotifyMode; label: string; hint: string }[] = [
  { id: "all", label: "All messages", hint: "Every new message" },
  { id: "mentions", label: "Mentions", hint: "Only when someone @mentions you" },
  { id: "mute", label: "Mute", hint: "Never notify" },
];

export const DEFAULT_QUIET: Quiet = { on: false, from: "22:00", to: "07:00", mentions: false };

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Direct messages notify for everything by default, groups only for mentions. */
export function modeOf(prefs: NotifyPrefs, conv: string, kind: "dm" | "group"): NotifyMode {
  return prefs.chats[conv] ?? (kind === "dm" ? "all" : "mentions");
}

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h! * 60 + m!;
}

/** Is `at` inside the quiet hours? */
export function inQuiet(q: Quiet, at: Date): boolean {
  if (!q.on) return false;
  const from = minutes(q.from);
  const to = minutes(q.to);
  if (from === to) return false;
  const now = at.getHours() * 60 + at.getMinutes();
  return from < to ? now >= from && now < to : now >= from || now < to;
}

export function shouldNotify(
  prefs: NotifyPrefs,
  conv: string,
  kind: "dm" | "group",
  mention: boolean,
  at: Date,
): boolean {
  const mode = modeOf(prefs, conv, kind);
  if (mode === "mute") return false;
  if (mode === "mentions" && !mention) return false;
  if (inQuiet(prefs.quiet, at) && !(mention && prefs.quiet.mentions)) return false;
  return true;
}

/** Stored settings, checked: anything odd falls back to the defaults. */
export function cleanPrefs(v: unknown): NotifyPrefs {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const chats: Record<string, NotifyMode> = {};
  if (o.chats && typeof o.chats === "object") {
    for (const [id, m] of Object.entries(o.chats as Record<string, unknown>).slice(0, 500)) {
      if (id.length <= 200 && (m === "all" || m === "mentions" || m === "mute")) chats[id] = m;
    }
  }
  const q = (o.quiet && typeof o.quiet === "object" ? o.quiet : {}) as Record<string, unknown>;
  const quiet: Quiet = {
    on: q.on === true,
    from: typeof q.from === "string" && HHMM.test(q.from) ? q.from : DEFAULT_QUIET.from,
    to: typeof q.to === "string" && HHMM.test(q.to) ? q.to : DEFAULT_QUIET.to,
    mentions: q.mentions === true,
  };
  return { chats, quiet };
}
