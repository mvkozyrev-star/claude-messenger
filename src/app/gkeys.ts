// Group chat encryption. A group has a shared AES-GCM key per version, kept in
// `gk/<conv>.<v>` as { conv, v, fp, by, t, parts: Sealed[] }: the key sealed
// (dmcrypto) for each member device. Messages carry only { v, fp, iv, ct }.
//
// The sender's page makes and wraps keys; the store page only checks that a
// version's fingerprint stays the same and that it is sealed for members only.
// When someone leaves or is removed, the latest version is still sealed for
// their devices, so the next message makes a new version for those who stay
// (rotation). A device that joins later gets the current key from the next
// member who sends a message (rewrap, same fingerprint).

import { signal } from "@preact/signals";
import { b64, fingerprint, gopen, gseal, newGroupKey, open, seal, unb64, type GroupSealed, type Sealed } from "../domain/dmcrypto";
import { myKey, pubKeys, missingKeys, type Plain } from "./e2e";
import { cleanCard, GK_KEYS, isSealed, type Req } from "./model";

export interface GroupKeyDoc {
  conv: string;
  v: number;
  fp: string;
  by: string;
  t: number;
  parts: Sealed[];
}

/** conv -> version -> stored key document. */
export const groupKeys = signal<Record<string, Record<number, GroupKeyDoc>>>({});

export function readGroupKeys(docs: { id: string; data(): Record<string, unknown> | undefined }[]) {
  const next: Record<string, Record<number, GroupKeyDoc>> = {};
  for (const d of docs) {
    const v = d.data() as Partial<GroupKeyDoc> | undefined;
    if (!v || typeof v.conv !== "string" || !Number.isInteger(v.v) || typeof v.fp !== "string" || !Array.isArray(v.parts)) continue;
    const parts = v.parts.filter((p) => isSealed(p, GK_KEYS));
    (next[v.conv] ??= {})[v.v!] = { conv: v.conv, v: v.v!, fp: v.fp, by: String(v.by ?? ""), t: Number(v.t ?? 0), parts };
  }
  groupKeys.value = next;
}

/** Every device a version is sealed for, as "uid.kid". */
export function recipientsOf(d: GroupKeyDoc): Set<string> {
  const out = new Set<string>();
  for (const p of d.parts) for (const k of Object.keys(p.keys)) out.add(k);
  return out;
}

export function latestVersion(conv: string): GroupKeyDoc | null {
  const vs = groupKeys.value[conv];
  if (!vs) return null;
  let best: GroupKeyDoc | null = null;
  for (const d of Object.values(vs)) if (!best || d.v > best.v) best = d;
  return best;
}

// ---- opening keys --------------------------------------------------------------

let myUid = "";
export function setGroupUid(uid: string) {
  myUid = uid;
}

/** Opened keys: "conv.v.fp" -> raw key, or null when this device has none. */
const opened = new Map<string, Promise<Uint8Array<ArrayBuffer> | null>>();
/** Keys this device made and hasn't seen stored yet. */
const made = new Map<string, Uint8Array<ArrayBuffer>>();

/** This device's copy of a version's key, or null. */
export function keyOf(conv: string, v: number, fp: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const id = `${conv}.${v}.${fp}`;
  const mine = made.get(id);
  if (mine) return Promise.resolve(mine);
  const doc = groupKeys.value[conv]?.[v];
  const k = myKey.value;
  if (!doc || doc.fp !== fp || !k) return Promise.resolve(null);
  const name = `${myUid}.${k.kid}`;
  const part = doc.parts.find((p) => p.keys[name]);
  if (!part) return Promise.resolve(null);
  let got = opened.get(id);
  if (!got) {
    got = (async () => {
      try {
        const p = await open<{ k?: unknown; conv?: unknown; v?: unknown }>(part, name, k.priv);
        if (typeof p.k !== "string" || p.conv !== conv || p.v !== v) return null;
        const raw = unb64(p.k);
        return raw.length === 32 && (await fingerprint(raw)) === fp ? raw : null;
      } catch {
        return null;
      }
    })();
    opened.set(id, got);
  }
  return got;
}

const aad = (conv: string, id: string) => `roomtalk-group-v1|${conv}|${id}`;

// ---- reading messages ------------------------------------------------------------

/** Opened group messages: `${id}:${ed}` -> payload, or null if this device can't open it. */
export const gplains = signal<Record<string, Plain | null>>({});
const busy = new Set<string>();
let batch: Record<string, Plain | null> = {};
let flushT: ReturnType<typeof setTimeout> | null = null;
const ck = (id: string, ed?: number) => `${id}:${ed ?? 0}`;

function put(key: string, v: Plain | null) {
  batch[key] = v;
  if (!flushT)
    flushT = setTimeout(() => {
      flushT = null;
      gplains.value = { ...gplains.value, ...batch };
      batch = {};
    }, 0);
}

export function rememberGroup(id: string, ed: number | undefined, p: Plain) {
  gplains.value = { ...gplains.value, [ck(id, ed)]: p };
}

function clean(p: { text?: unknown; card?: unknown } | null): Plain | null {
  if (!p) return null;
  return { text: typeof p.text === "string" ? p.text : "", ...(p.card ? { card: cleanCard(p.card) ?? undefined } : {}) };
}

async function openMsg(conv: string, id: string, s: GroupSealed): Promise<Plain | null> {
  const raw = await keyOf(conv, s.v, s.fp);
  if (!raw) return null;
  try {
    return clean(await gopen<{ text?: unknown; card?: unknown }>(s, raw, aad(conv, id)));
  } catch {
    return null;
  }
}

/**
 * A group message's payload: a Plain, null when this device holds no key for it
 * (sent before this device joined, or its key version isn't readable yet), or
 * undefined while opening.
 */
export function groupPlainOf(conv: string, id: string, s: GroupSealed, ed?: number): Plain | null | undefined {
  const key = ck(id, ed);
  const hit = gplains.value[key];
  // A miss may be a key that arrives later (stored a moment after the message): look again then.
  if (hit !== undefined && (hit !== null || !groupKeys.value[conv]?.[s.v] || retried.has(key))) return hit;
  if (hit === null) retried.add(key);
  if (busy.has(key)) return hit ?? undefined;
  busy.add(key);
  void openMsg(conv, id, s).then((v) => {
    busy.delete(key);
    put(key, v);
  });
  return hit ?? undefined;
}
const retried = new Set<string>();

export async function openGroupNow(conv: string, id: string, s: GroupSealed, ed?: number): Promise<Plain | null> {
  const hit = gplains.value[ck(id, ed)];
  if (hit) return hit;
  return openMsg(conv, id, s);
}

// ---- sending -------------------------------------------------------------------------

/** Every device of these people, as "uid.kid" -> public key. */
function devicesOf(members: string[]): Record<string, JsonWebKey> {
  const to: Record<string, JsonWebKey> = {};
  for (const u of members) for (const [kid, pub] of Object.entries(pubKeys.value[u] ?? {})) to[`${u}.${kid}`] = pub;
  return to;
}

/** The key requests to send so `raw` (version v) reaches these devices, in parts that fit the room. */
async function wrapFor(conv: string, v: number, fp: string, raw: Uint8Array<ArrayBuffer>, to: Record<string, JsonWebKey>, newId: () => string): Promise<Req[]> {
  const names = Object.keys(to).sort();
  const out: Req[] = [];
  for (let i = 0; i < names.length; i += GK_KEYS) {
    const some = Object.fromEntries(names.slice(i, i + GK_KEYS).map((n) => [n, to[n]!]));
    const part = await seal({ k: b64(raw), conv, v }, some);
    out.push({ type: "gkey", id: newId(), conv, v, fp, part });
  }
  return out;
}

export interface SendKey {
  v: number;
  fp: string;
  raw: Uint8Array<ArrayBuffer>;
  /** Key requests to submit before the message (a new version, or a rewrap for new devices). */
  reqs: Req[];
}

/** Versions this device has started and not seen stored: conv -> its key. */
const starting = new Map<string, { v: number; fp: string; raw: Uint8Array<ArrayBuffer>; at: number }>();

/**
 * The key to encrypt a new group message with, or null when the group can't be
 * encrypted yet (someone has no device key). Makes a new version when there is
 * none, when the latest is still sealed for someone who left, or when this
 * device can't open the latest (it joined after it was made).
 */
export async function sendKey(conv: string, members: string[], newId: () => string): Promise<SendKey | null> {
  if (!myKey.value || !myUid || missingKeys(members).length) return null;
  const to = devicesOf(members);
  const latest = latestVersion(conv);
  const st = starting.get(conv);
  if (st) {
    const stored = groupKeys.value[conv]?.[st.v];
    // Ours is pending, or stored as ours: keep using it (rewrapping below once stored).
    if (!stored && (!latest || latest.v < st.v) && Date.now() - st.at < 10 * 60_000) return { v: st.v, fp: st.fp, raw: st.raw, reqs: [] };
    if (!stored || stored.fp !== st.fp) starting.delete(conv);
  }
  if (latest) {
    const rec = recipientsOf(latest);
    const left = [...rec].some((n) => !members.includes(n.slice(0, n.lastIndexOf("."))));
    const raw = left ? null : await keyOf(conv, latest.v, latest.fp);
    if (raw) {
      const missing = Object.fromEntries(Object.entries(to).filter(([n]) => !rec.has(n)));
      const reqs = Object.keys(missing).length ? await wrapFor(conv, latest.v, latest.fp, raw, missing, newId) : [];
      return { v: latest.v, fp: latest.fp, raw, reqs };
    }
  }
  const v = (latest?.v ?? 0) + 1;
  const raw = newGroupKey();
  const fp = await fingerprint(raw);
  made.set(`${conv}.${v}.${fp}`, raw);
  starting.set(conv, { v, fp, raw, at: Date.now() });
  return { v, fp, raw, reqs: await wrapFor(conv, v, fp, raw, to, newId) };
}

/** Encrypt a group message's payload (a post, or an edit of message `id`). */
export function sealGroup(conv: string, id: string, key: SendKey, p: Plain): Promise<GroupSealed> {
  return gseal(p, key.raw, key.v, key.fp, aad(conv, id));
}

/** Can this page write group messages encrypted for these members? */
export function groupReady(members: string[]): boolean {
  return !!myKey.value && missingKeys(members).length === 0;
}
