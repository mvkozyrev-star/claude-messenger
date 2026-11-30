// TURN relays for calls, set in Admin (Call relays) by the owner or an Editor.
// They live in meta/turn, which everyone in RoomTalk can read, and go to the
// call page in the link's fragment (never sent to a server) and in Messenger's
// answer to the call page. A browser in a call needs the credentials to use the
// relay, so anyone in RoomTalk can see them: use free plans with no card.

import { signal } from "@preact/signals";
import * as S from "./store";

export interface Relay {
  name: string;
  /** Fixed credentials. */
  urls?: string[];
  username?: string;
  credential?: string;
  /** Or an https address that returns a list of ICE servers (Metered's credentials address). */
  credentialsUrl?: string;
}

export const MAX_RELAYS = 8;
const TURN_URL = /^turns?:[A-Za-z0-9.\-[\]:]{3,200}(\?transport=(udp|tcp))?$/;
const HTTPS_URL = /^https:\/\/[A-Za-z0-9.-]{3,200}(:\d{2,5})?\/[^\s"'<>]{0,600}$/;
const text = (v: unknown, max: number) => (typeof v === "string" && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v) ? v : null);

/** One relay, checked; null if anything is off. */
export function cleanRelay(v: unknown): Relay | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const name = text(r.name, 40);
  if (!name) return null;
  if (r.credentialsUrl !== undefined) {
    const u = text(r.credentialsUrl, 800);
    return u && HTTPS_URL.test(u) ? { name, credentialsUrl: u } : null;
  }
  const urls = (Array.isArray(r.urls) ? r.urls : [r.urls]).filter((u): u is string => typeof u === "string" && TURN_URL.test(u)).slice(0, 6);
  const username = text(r.username, 256);
  const credential = text(r.credential, 256);
  return urls.length && username && credential ? { name, urls, username, credential } : null;
}

export function cleanRelays(v: unknown): Relay[] {
  return (Array.isArray(v) ? v : []).map(cleanRelay).filter((r): r is Relay => !!r).slice(0, MAX_RELAYS);
}

/** "turn:a.example.org:3478, turns:a.example.org:443?transport=tcp" or one per line, to a list. */
export function splitUrls(s: string): string[] {
  return s
    .split(/[\s,]+/)
    .map((u) => u.trim())
    .filter(Boolean);
}

/** The relays as the call link's "&t=" value: base64url of the JSON, or "". */
export function relayFragment(list: Relay[]): string {
  if (!list.length) return "";
  const bytes = new TextEncoder().encode(JSON.stringify(list));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const relays = signal<Relay[]>([]);

/** Owner or Editor: save the list. Returns "" or what went wrong. */
export async function setRelays(list: Relay[]): Promise<string> {
  const db = S.database();
  if (!db || !S.me.value?.canStore) return "Only the owner or an Editor can change this.";
  const clean = cleanRelays(list);
  try {
    await db.doc("meta/turn").set({ relays: clean, by: S.me.value.uid, at: Date.now() });
    relays.value = clean;
    return "";
  } catch (e) {
    return `Couldn't save (${(e as { code?: string })?.code ?? "error"}).`;
  }
}

if (typeof window !== "undefined") {
  const watchT = setInterval(() => {
    const db = S.database();
    if (!db) return;
    clearInterval(watchT);
    db.doc("meta/turn").onSnapshot((s) => (relays.value = cleanRelays((s.data() as { relays?: unknown } | undefined)?.relays)), () => {});
  }, 500);
}
