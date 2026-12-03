// Data model for the messenger (M1+).
//
// People outside the owner's organization can read the artifact's database
// and use the live room, but the platform refuses every write from them
// (SPIKES.md, Part B attempt). So nobody writes chat data directly: every
// change is a request sent over the room, and one "store" page (an open page
// of the owner or an Editor, the lowest room peer id among them) checks it
// and writes it. The author is the platform's own sender id (RoomMessage.by),
// never a field the sender supplies.
//
// db layout (all paths fall under the root rule: read interact, write admin):
//   conv/<convId>        { kind, name, members[], createdBy, createdAt }
//   b/<convId>.<week>.<n> { conv, wk, n, msgs: { <msgId>: Msg } }   message bucket
//   people/<uid>         { joinedAt, lastSeenAt, role?, owner?, nick?, self? }
//   rr/<uid>             { d: {<convId>: st}, r: {<convId>: st} }   delivered / read receipts

import { classifyLink } from "../domain/links";
import type { GroupSealed, Sealed } from "../domain/dmcrypto";

export const MAX_TEXT = 4000;
export const MAX_NAME = 80;
export const OVERFLOW_AT = 200 * 1024;

export type ConvKind = "group" | "dm";

export interface Conv {
  id: string;
  kind: ConvKind;
  name: string;
  members: string[];
  createdBy: string;
  createdAt: number;
  /** Claude is in this chat: it answers when someone asks (Ask Claude or @Claude), from the asker's device and Claude usage; in a chat of you alone with Claude, every message. */
  claude?: boolean;
}

/** A file shared in a message. Its bytes live in `fc/<id>.<k>` documents (base64). */
export interface FileRef {
  id: string;
  name: string;
  mime: string;
  size: number;
  /** Database pieces in `fc/<id>.<k>`; 0 when the bytes are a Claude asset. */
  parts: number;
  /** The Claude asset that holds the bytes (served at /_blob/<asset>), when not in the database. */
  asset?: string;
  /** "b64": the asset holds the bytes as base64 text (a type Claude's file storage doesn't take as is). */
  wrap?: "b64";
}
export const MAX_FILE = 20 * 1024 * 1024;

/** A card for a Claude link; the app can't fetch the page, so the sharer writes it. */
export type CardKind = "chat" | "artifact" | "doc" | "project" | "private-chat" | "other";
export interface LinkCard {
  url: string;
  kind: CardKind;
  title: string;
  desc: string;
}
export const CARD_KINDS: Record<CardKind, string> = {
  chat: "Shared chat",
  artifact: "Artifact",
  doc: "Claude Doc",
  project: "Project",
  "private-chat": "Chat",
  other: "Claude link",
};

/** A card as stored: the kind must agree with the URL's shape. */
export function cleanCard(v: unknown): LinkCard | null {
  if (!v || typeof v !== "object") return null;
  const c = v as Record<string, unknown>;
  if (typeof c.url !== "string" || c.url.length > 500 || typeof c.title !== "string" || typeof c.desc !== "string") return null;
  const found = classifyLink(c.url);
  if (!found) return null;
  const kind = c.kind as CardKind;
  const ok = found.kind === "artifact" ? kind === "artifact" || kind === "doc" : kind === found.kind;
  if (!ok) return null;
  const title = c.title.trim().slice(0, 120);
  const desc = c.desc.trim().slice(0, 300);
  return { url: c.url.trim(), kind, title, desc };
}

export interface Msg {
  card?: LinkCard;
  file?: FileRef;
  by: string;
  t: number; // sender's clock
  st: number; // stored at (store page clock)
  text: string;
  del?: boolean;
  ed?: number;
  /** Reply in the thread of this message id. */
  thr?: string;
  /** Reactions: emoji to the people who reacted. */
  rx?: Record<string, string[]>;
  /** An encrypted direct message: text and card are inside, `text` is empty. */
  enc?: Sealed;
  /** An encrypted group message (group key version v): text and card are inside, `text` is empty. */
  genc?: GroupSealed;
  /** Posted from Claude (the "Share with RoomTalk" menu), not typed here. */
  via?: "claude";
  /** Removed by this admin (not the author). */
  mod?: string;
  /** Claude's answer, asked for by `by` (Ask Claude, @Claude or Catch me up). */
  ai?: true;
}

export const MAX_DEVICES = 4;

/** Shape check of a published public key (P-256, no private part). */
export function isPubJwk(v: unknown): v is JsonWebKey {
  if (!v || typeof v !== "object") return false;
  const j = v as Record<string, unknown>;
  const s = (x: unknown) => typeof x === "string" && x.length > 0 && x.length <= 64 && /^[A-Za-z0-9_-]+$/.test(x);
  return j.kty === "EC" && j.crv === "P-256" && s(j.x) && s(j.y) && j.d === undefined;
}
export function isKid(v: unknown): v is string {
  return typeof v === "string" && /^[a-z0-9]{8,16}$/.test(v);
}

/** Shape check of a sealed payload heard from the room (a message: two people's devices; a group key: up to `maxKeys`). */
export function isSealed(v: unknown, maxKeys = 2 * MAX_DEVICES): v is Sealed {
  if (!v || typeof v !== "object") return false;
  const s = v as Record<string, unknown>;
  const str = (x: unknown, max: number) => typeof x === "string" && x.length > 0 && x.length <= max && /^[A-Za-z0-9+/=]+$/.test(x);
  if (!str(s.iv, 32) || !str(s.ct, 3000) || !str(s.epk, 400) || !str(s.salt, 40)) return false;
  if (!s.keys || typeof s.keys !== "object" || Array.isArray(s.keys)) return false;
  const ks = Object.entries(s.keys as Record<string, unknown>);
  return ks.length > 0 && ks.length <= maxKeys && ks.every(([k, w]) => /^[A-Za-z0-9_-]{1,64}\.[a-z0-9]{8,16}$/.test(k) && str(w, 80));
}

/** Device keys one group-key request may carry (a request must fit the room's 4 KiB). */
export const GK_KEYS = 24;
export const MAX_GENC = 3200;

/** Shape check of a group-encrypted payload. */
export function isGroupSealed(v: unknown): v is GroupSealed {
  if (!v || typeof v !== "object") return false;
  const s = v as Record<string, unknown>;
  const b = (x: unknown, max: number) => typeof x === "string" && x.length > 0 && x.length <= max && /^[A-Za-z0-9+/=]+$/.test(x);
  return Number.isInteger(s.v) && (s.v as number) >= 1 && (s.v as number) < 1e6 && typeof s.fp === "string" && /^[A-Za-z0-9_-]{16}$/.test(s.fp) && b(s.iv, 32) && b(s.ct, MAX_GENC);
}

/** A device signature: which of the author's device keys, and the signature. */
export interface Sig {
  kid: string;
  s: string;
}
export function isSig(v: unknown): v is Sig {
  if (!v || typeof v !== "object") return false;
  const g = v as Record<string, unknown>;
  return isKid(g.kid) && typeof g.s === "string" && g.s.length <= 120 && /^[A-Za-z0-9+/=]+$/.test(g.s);
}

/** The text a post's signature covers: everything the store page keeps of it, and the author. */
export function signedText(by: string, r: Extract<Req, { type: "post" }>): string {
  return JSON.stringify(["roomtalk-post-v1", by, r.id, r.conv, r.text, r.t, r.thr ?? null, r.card ?? null, r.enc ?? null, r.genc ?? null, r.ai ?? null]);
}

/** The reactions on offer. A fixed list keeps stored values plain. */
export const REACTIONS = ["👍", "❤️", "😂", "🎉", "😮", "😢", "🙏", "✅"] as const;

export interface Bucket {
  conv: string;
  wk: string;
  n: number;
  msgs: Record<string, Msg>;
}

/** The app's own levels, enforced by the store page. Separate from Claude's Share levels. */
export type Role = "admin" | "member" | "reader";
export const ROLES: { id: Role; label: string; can: string }[] = [
  { id: "admin", label: "Admin", can: "Everything a member can, plus changing other people's levels." },
  { id: "member", label: "Member", can: "Read and send messages, start groups and direct messages, add people to groups." },
  { id: "reader", label: "Read-only", can: "Read every chat they are in. Cannot send, start chats or add people." },
];
export function isRole(v: unknown): v is Role {
  return v === "admin" || v === "member" || v === "reader";
}

export interface Person {
  uid: string;
  joinedAt: number;
  lastSeenAt: number;
  /** Missing means member; the artifact owner is always admin. */
  role?: Role;
  owner?: boolean;
  /** A display name set in Messenger (by the person or an admin); shown before Claude's own. */
  nick?: string;
  /** The name the person's own page knows them by, for when Claude gives others none. */
  self?: string;
  /** Their picture, shared by their own page: a small JPEG as a data: URL. */
  pic?: string;
  /** Where that picture came from: their Claude photo, one they chose, or none on purpose. */
  picFrom?: PicFrom;
}
export type PicFrom = "claude" | "own" | "off";
/** A shared picture must fit in one room message (4 KiB) with the rest of the request. */
export const MAX_PIC = 3000;
const PIC_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
/** A picture as stored: a small base64 image data: URL, or "" for none. */
export function cleanPic(v: unknown): string {
  return typeof v === "string" && v.length <= MAX_PIC && PIC_RE.test(v) ? v : "";
}
export function isPicFrom(v: unknown): v is PicFrom {
  return v === "claude" || v === "own" || v === "off";
}
export const MAX_NICK = 40;
/** A display name as stored: one line of plain text. */
export function cleanNick(v: unknown): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_NICK) : "";
}

// Requests sent over the room topic "req". Each carries its own id so the
// sender can keep it in an outbox until it sees the result in the database.
export type Req =
  | { type: "post"; id: string; conv: string; text: string; t: number; file?: FileRef; thr?: string; card?: LinkCard; enc?: Sealed; genc?: GroupSealed; ai?: true; sig?: Sig }
  | { type: "react"; id: string; conv: string; msg: string; wk: string; n: number; emoji: string; on: boolean }
  | { type: "edit"; id: string; conv: string; msg: string; wk: string; n: number; text: string; enc?: Sealed; genc?: GroupSealed }
  | { type: "key"; id: string; kid: string; pub: JsonWebKey; spub?: JsonWebKey }
  | { type: "gkey"; id: string; conv: string; v: number; fp: string; part: Sealed }
  | { type: "rmm"; id: string; conv: string; uid: string }
  | { type: "del"; id: string; conv: string; msg: string; wk: string; n: number }
  | { type: "conv"; id: string; kind: ConvKind; name: string; members: string[]; claude?: true }
  | { type: "claude"; id: string; conv: string; on: boolean }
  | { type: "addm"; id: string; conv: string; members: string[] }
  | { type: "leave"; id: string; conv: string }
  | { type: "hello"; id: string; name?: string }
  | { type: "pic"; id: string; pic: string; from: PicFrom }
  | { type: "role"; id: string; uid: string; role: Role }
  | { type: "nick"; id: string; uid: string; name: string }
  | { type: "delconv"; id: string; conv: string }
  | { type: "renconv"; id: string; conv: string; name: string }
  | { type: "seen"; id: string; d: Record<string, number>; r: Record<string, number> };

/** Chats one receipt request may name, in each of its two maps. */
export const SEEN_MAX = 40;

/** Read receipts as stored in `rr/<uid>`: per chat, the newest store time delivered to and read by that person. */
export interface Receipts {
  d: Record<string, number>;
  r: Record<string, number>;
}
/** A receipt map heard from the room or the database: chat id to a time, at most SEEN_MAX. */
export function cleanSeen(v: unknown, max = SEEN_MAX): Record<string, number> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const e = Object.entries(v as Record<string, unknown>);
  if (e.length > max) return null;
  const out: Record<string, number> = {};
  for (const [k, t] of e) {
    if (!isId(k) || typeof t !== "number" || !Number.isFinite(t) || t < 0) return null;
    out[k] = t;
  }
  return out;
}

const ID_RE = /^[A-Za-z0-9_\-.:@+~]{1,120}$/;
export const UID_RE = /^[A-Za-z0-9_\-]{1,64}$/;

export function isId(v: unknown): v is string {
  return typeof v === "string" && ID_RE.test(v);
}

/** Deterministic id of the direct-message conversation between two people. */
export function dmId(a: string, b: string): string {
  const [x, y] = [a, b].sort();
  return `dm-${x}-${y}`;
}

export function bucketDocId(conv: string, wk: string, n: number): string {
  return `${conv}.${wk}.${n}`;
}

/** Light shape check of a request heard from the room. Authorisation is separate. */
export function parseReq(v: unknown): Req | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  if (!isId(r.id)) return null;
  const str = (k: string, max: number) => typeof r[k] === "string" && (r[k] as string).length <= max;
  const uids = (k: string) => Array.isArray(r[k]) && (r[k] as unknown[]).length <= 200 && (r[k] as unknown[]).every((x) => typeof x === "string" && UID_RE.test(x));
  switch (r.type) {
    case "post":
      if (r.thr !== undefined && (!isId(r.thr) || r.thr === r.id)) return null;
      if (r.ai !== undefined && (r.ai !== true || r.file !== undefined || r.card !== undefined)) return null;
      if (r.card !== undefined && !cleanCard(r.card)) return null;
      if (r.enc !== undefined && (!isSealed(r.enc) || r.text !== "" || r.card !== undefined || r.file !== undefined)) return null;
      if (r.genc !== undefined && (!isGroupSealed(r.genc) || r.enc !== undefined || r.text !== "" || r.card !== undefined || r.file !== undefined)) return null;
      if (r.sig !== undefined && !isSig(r.sig)) return null;
      return isId(r.conv) && str("text", MAX_TEXT) && typeof r.t === "number" && ((r.text as string).trim() !== "" || r.enc !== undefined || r.genc !== undefined || (r.file !== undefined && isId((r.file as FileRef)?.id))) ? (r as unknown as Req) : null;
    case "react":
      return isId(r.conv) && isId(r.msg) && str("wk", 10) && typeof r.n === "number" && (REACTIONS as readonly unknown[]).includes(r.emoji) && typeof r.on === "boolean" ? (r as unknown as Req) : null;
    case "edit":
      if (r.genc !== undefined) return isId(r.conv) && isId(r.msg) && str("wk", 10) && typeof r.n === "number" && r.text === "" && r.enc === undefined && isGroupSealed(r.genc) ? (r as unknown as Req) : null;
      if (r.enc !== undefined) return isId(r.conv) && isId(r.msg) && str("wk", 10) && typeof r.n === "number" && r.text === "" && isSealed(r.enc) ? (r as unknown as Req) : null;
      return isId(r.conv) && isId(r.msg) && str("wk", 10) && typeof r.n === "number" && str("text", MAX_TEXT) && (r.text as string).trim() !== "" ? (r as unknown as Req) : null;
    case "key":
      return isKid(r.kid) && isPubJwk(r.pub) && (r.spub === undefined || isPubJwk(r.spub)) ? (r as unknown as Req) : null;
    case "gkey":
      return isId(r.conv) && Number.isInteger(r.v) && (r.v as number) >= 1 && (r.v as number) < 1e6 && typeof r.fp === "string" && /^[A-Za-z0-9_-]{16}$/.test(r.fp) && isSealed(r.part, GK_KEYS) ? (r as unknown as Req) : null;
    case "rmm":
      return isId(r.conv) && typeof r.uid === "string" && UID_RE.test(r.uid) ? (r as unknown as Req) : null;
    case "del":
      return isId(r.conv) && isId(r.msg) && str("wk", 10) && typeof r.n === "number" ? (r as unknown as Req) : null;
    case "conv":
      if (r.claude !== undefined && (r.claude !== true || r.kind !== "group")) return null;
      return (r.kind === "group" || r.kind === "dm") && str("name", MAX_NAME) && uids("members") ? (r as unknown as Req) : null;
    case "claude":
      return isId(r.conv) && typeof r.on === "boolean" ? (r as unknown as Req) : null;
    case "addm":
      return isId(r.conv) && uids("members") ? (r as unknown as Req) : null;
    case "leave":
      return isId(r.conv) ? (r as unknown as Req) : null;
    case "hello":
      return r.name === undefined || str("name", MAX_NICK) ? (r as unknown as Req) : null;
    case "pic":
      return isPicFrom(r.from) && typeof r.pic === "string" && (r.pic === "" || cleanPic(r.pic) === r.pic) && (r.from === "off") === (r.pic === "") ? (r as unknown as Req) : null;
    case "nick":
      return typeof r.uid === "string" && UID_RE.test(r.uid) && str("name", MAX_NICK) ? (r as unknown as Req) : null;
    case "delconv":
      return isId(r.conv) ? (r as unknown as Req) : null;
    case "renconv":
      return isId(r.conv) && str("name", MAX_NAME) && (r.name as string).trim() !== "" ? (r as unknown as Req) : null;
    case "seen":
      return cleanSeen(r.d) && cleanSeen(r.r) ? (r as unknown as Req) : null;
    case "role":
      return typeof r.uid === "string" && UID_RE.test(r.uid) && isRole(r.role) ? (r as unknown as Req) : null;
    default:
      return null;
  }
}
