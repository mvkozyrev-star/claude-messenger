// App state and the request/store protocol (see model.ts for why).

import { computed, signal } from "@preact/signals";
import type { Platform } from "../platform/platform";
import type {
  DB,
  Peer,
  QuerySnap,
  RoomCap,
  RoomMessage,
} from "../platform/runtime";
import { WriteQueue } from "../platform/platform";
import { allBuckets, appendAudit, buildExport, deleteGroup as deleteGroupData, type ExportFile } from "./admin";
import { answerText, buildCatchUp, buildPrompt, callsClaude, type AskItem } from "./ask";
import { cleanPrefs, modeOf, shouldNotify, type NotifyMode, type NotifyPrefs, type Quiet } from "./notify";
import { isoWeek, weekMinus } from "../domain/buckets";
import { shortId, ulid } from "../domain/ids";
import {
  MAX_NAME,
  MAX_TEXT,
  OVERFLOW_AT,
  bucketDocId,
  dmId,
  parseReq,
  type Bucket,
  type Conv,
  type Msg,
  type Person,
  type Req,
  type FileRef,
  type Role,
  isRole,
  cleanNick,
  cleanPic,
  isPicFrom,
  type PicFrom,
  cleanCard,
  type LinkCard,
  MAX_DEVICES,
  isPubJwk,
  signedText,
  UID_RE,
  SEEN_MAX,
  cleanSeen,
  type Receipts,
} from "./model";
import { verify, type GroupSealed, type Sealed } from "../domain/dmcrypto";
import { groupPlainOf, groupReady, openGroupNow, readGroupKeys, recipientsOf, groupKeys, rememberGroup, sealGroup, sendKey, setGroupUid } from "./gkeys";
import {
  SEALED_BYTES,
  loadIdentity,
  missingKeys,
  myKey,
  openNow,
  plainOf,
  pubKeys,
  readPubKeys,
  remember,
  sealFor,
  sigKeys,
  signHere,
  splitForSeal,
  type Plain,
} from "./e2e";

export interface Me {
  uid: string;
  canStore: boolean;
  isOwner: boolean;
}

export interface PeerInfo {
  peer: string;
  uid: string | null;
  isMe: boolean;
  sameTab: boolean;
  guest: boolean;
  relay: boolean;
  conv: string | null;
  typing: string | null;
  /** Requests a viewer who can't send room messages carries in presence. */
  out: unknown[];
}

export interface LiveMsg {
  id: string;
  conv: string;
  by: string;
  text: string;
  t: number;
  thr?: string;
  enc?: Sealed;
  genc?: GroupSealed;
  ai?: true;
}

export interface ViewMsg extends Msg {
  id: string;
  wk: string;
  n: number;
  pending?: boolean;
  failed?: string;
  /** Encrypted: "opening" while decrypting, "locked" when this device has no key for it. */
  sealed?: "opening" | "locked";
}

/** A stored or pending message with its encrypted payload opened, when it has one. */
function opened<T extends Msg>(conv: string, id: string, m: T): T & { sealed?: "opening" | "locked" } {
  if ((!m.enc && !m.genc) || m.del) return m;
  const p = m.genc ? groupPlainOf(conv, id, m.genc, m.ed) : plainOf(id, m.enc!, m.ed);
  if (p) return { ...m, text: p.text, card: p.card };
  return { ...m, text: "", sealed: p === null ? "locked" : "opening" };
}

// ---- signals -------------------------------------------------------------

export const me = signal<Me | null>(null);
export const ready = signal<
  "loading" | "ok" | "no-runtime" | "no-identity" | "slow"
>("loading");
export const convs = signal<Record<string, Conv>>({});
export const buckets = signal<Record<string, Bucket>>({});
export const people = signal<Record<string, Person>>({});
export const names = signal<
  Record<string, { name: string; guest: boolean; color?: string; photo?: string }>
>({});
export const peers = signal<PeerInfo[]>([]);
export const live = signal<Record<string, LiveMsg>>({});
export const outbox = signal<Req[]>([]);
export const failures = signal<Record<string, string>>({});
export const current = signal<string | null>(null);
export const lastRead = signal<Record<string, number>>({});
export const notice = signal<string>("");
/** Notification settings for this device. */
export const notifyPrefs = signal<NotifyPrefs>(cleanPrefs({}));
/** An in-page note about a new message in another chat (when system notifications aren't on). */
export const toast = signal<{ conv: string; text: string; at: number } | null>(null);
/** false when this viewer can't send room messages (Commenter or Viewer). */
export const canSend = signal<boolean | null>(null);

/** A person's app level: the artifact owner is always admin; missing means member. */
export function roleOf(uid: string | null | undefined): Role {
  if (!uid) return "member";
  if (uid === me.value?.uid && me.value?.isOwner) return "admin";
  const p = people.value[uid];
  if (p?.owner) return "admin";
  return p?.role ?? "member";
}
export const myRole = computed(() => roleOf(me.value?.uid));
export function isOwnerUid(uid: string): boolean {
  return (uid === me.value?.uid && !!me.value?.isOwner) || !!people.value[uid]?.owner;
}

export function setRole(uid: string, role: Role) {
  submit({ type: "role", id: ulid(), uid, role });
}
export const notifyState = signal<"unavailable" | "granted" | "ask" | "denied">(
  "unavailable",
);

let P: Platform | null = null;
let DBX: DB | null = null;
let ROOM: RoomCap | null = null;
export const platform = () => P;
export const database = () => DBX;
/** Everyone's raw presence, for the file transfer module. */
export const rawPeers = signal<readonly Peer[]>([]);
/** Extra presence fields set by other modules (file transfer). */
export const presenceExtra = signal<Record<string, unknown>>({});
export const peerHooks: ((ps: readonly Peer[]) => void)[] = [];
/** Handlers for data on the "post" topic (file pieces). */
export const roomHooks: ((by: string | null, sameTab: boolean, data: unknown) => void)[] = [];
const bootAt = Date.now();
const queue = new WriteQueue();

// ---- derived -------------------------------------------------------------

export const relayOnline = computed(
  () =>
    (me.value?.canStore ?? false) ||
    peers.value.some((p) => p.relay && !p.sameTab),
);

/** True when this page is the one that stores requests. */
export const isLeader = computed(() => {
  const m = me.value;
  if (!m?.canStore) return false;
  const mine = peers.value.find((p) => p.sameTab);
  if (!mine) return true; // room not connected yet: store our own requests
  const ids = peers.value
    .filter((p) => p.relay)
    .map((p) => p.peer)
    .sort();
  return ids[0] === mine.peer;
});

export const myConvs = computed(() => {
  const uid = me.value?.uid;
  return Object.values(convs.value)
    .filter((c) => uid && c.members.includes(uid))
    .sort(
      (a, b) =>
        lastActivity(b.id) - lastActivity(a.id) || a.name.localeCompare(b.name),
    );
});

export function lastActivity(conv: string): number {
  let t = convs.value[conv]?.createdAt ?? 0;
  for (const b of Object.values(buckets.value)) {
    if (b.conv !== conv) continue;
    for (const m of Object.values(b.msgs)) if (m.st > t) t = m.st;
  }
  return t;
}

export function messagesOf(conv: string): ViewMsg[] {
  const out: ViewMsg[] = [];
  const seen = new Set<string>();
  for (const b of Object.values(buckets.value)) {
    if (b.conv !== conv) continue;
    for (const [id, m] of Object.entries(b.msgs)) {
      seen.add(id);
      out.push(opened(conv, id, { ...m, id, wk: b.wk, n: b.n }));
    }
  }
  const uid = me.value?.uid;
  for (const l of Object.values(live.value)) {
    if (l.conv !== conv || seen.has(l.id)) continue;
    out.push(opened(conv, l.id, {
      id: l.id,
      by: l.by,
      t: l.t,
      st: l.t,
      text: l.text,
      thr: l.thr,
      enc: l.enc,
      genc: l.genc,
      ...(l.ai ? { ai: true as const } : {}),
      wk: "",
      n: 0,
      pending: true,
    }));
    seen.add(l.id);
  }
  for (const r of outbox.value) {
    if (r.type !== "post" || r.conv !== conv || seen.has(r.id) || !uid)
      continue;
    out.push(opened(conv, r.id, {
      id: r.id,
      by: uid,
      t: r.t,
      st: r.t,
      text: r.text,
      thr: r.thr,
      card: r.card,
      enc: r.enc,
      genc: r.genc,
      ...(r.ai ? { ai: true as const } : {}),
      wk: "",
      n: 0,
      pending: true,
      failed: failures.value[r.id],
    }));
  }
  return out.sort((a, b) => a.t - b.t || a.id.localeCompare(b.id));
}

/** `@[uid]` tokens in message text; `@[all]` is everyone in a group. */
export const MENTION_RE = /@\[([A-Za-z0-9_\-]{1,64})\]/g;

export function mentioned(text: string): string[] {
  return [...new Set([...text.matchAll(MENTION_RE)].map((m) => m[1]!))];
}

/** Does this message mention me (directly, or everyone in a group)? */
export function mentionsMe(m: Msg, conv: string): boolean {
  const uid = me.value?.uid;
  if (!uid || m.del || m.by === uid) return false;
  const who = mentioned(m.text);
  return who.includes(uid) || (who.includes("all") && convs.value[conv]?.kind === "group");
}

/** Text with mention tokens turned into names, for notifications. */
export function plainText(text: string): string {
  return text.replace(MENTION_RE, (_, u: string) => (u === "all" ? "@everyone" : `@${nameOf(u)}`));
}

/** Unread messages that mention me. */
export function mentionsOf(conv: string): number {
  const since = lastRead.value[conv] ?? 0;
  let n = 0;
  for (const b of Object.values(buckets.value)) {
    if (b.conv !== conv) continue;
    for (const m of Object.values(b.msgs)) if (m.st > since && mentionsMe(m, conv)) n++;
  }
  return n;
}

/** A call's join or end note: never unread (the call shows as one line). */
function quietCallEvent(conv: string, id: string, m: Msg): boolean {
  const text = m.genc ? groupPlainOf(conv, id, m.genc, m.ed)?.text : m.enc ? plainOf(id, m.enc, m.ed)?.text : m.text;
  return !!text && /^📞call:(join|end)\b/.test(text);
}

export function unreadOf(conv: string): number {
  const uid = me.value?.uid;
  const since = lastRead.value[conv] ?? 0;
  let n = 0;
  for (const b of Object.values(buckets.value)) {
    if (b.conv !== conv) continue;
    for (const [id, m] of Object.entries(b.msgs))
      if (m.by !== uid && !m.del && m.st > since && !quietCallEvent(conv, id, m)) n++;
  }
  return n;
}

export const totalUnread = computed(() =>
  myConvs.value.reduce((s, c) => s + unreadOf(c.id), 0),
);
/** Unread outside muted chats: the tray badge. */
export const badgeUnread = computed(() =>
  myConvs.value.reduce((s, c) => s + (modeOf(notifyPrefs.value, c.id, c.kind) === "mute" ? 0 : unreadOf(c.id)), 0),
);

export function nameOf(uid: string | null | undefined): string {
  if (!uid) return "Someone";
  const p = people.value[uid];
  return p?.nick || names.value[uid]?.name || p?.self || "Someone";
}
/** The name Claude (or the person's own page) gives, without a name set in Messenger. */
export function givenName(uid: string): string {
  return names.value[uid]?.name || people.value[uid]?.self || "";
}

export function convTitle(c: Conv): string {
  if (c.kind === "group") return c.name;
  const other = c.members.find((u) => u !== me.value?.uid) ?? me.value?.uid;
  return nameOf(other);
}

// ---- local storage (per-person conveniences only) --------------------------

function lsGet<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function lsSet(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage blocked */
  }
}
const k = (name: string) => `cm.${me.value?.uid ?? "anon"}.${name}`;

function setOutbox(next: Req[]) {
  const head = outbox.value[0]?.id;
  outbox.value = next;
  lsSet(k("outbox"), next);
  if (canSend.value === false && next[0]?.id !== head) setPresence();
}

export function chatMode(conv: string): NotifyMode {
  const c = convs.value[conv];
  return modeOf(notifyPrefs.value, conv, c?.kind ?? "group");
}
export function setChatMode(conv: string, mode: NotifyMode) {
  const chats = { ...notifyPrefs.value.chats, [conv]: mode };
  notifyPrefs.value = { ...notifyPrefs.value, chats };
  lsSet(k("notify"), notifyPrefs.value);
  queueMicrotask(updateTray);
}
export function setQuiet(q: Quiet) {
  notifyPrefs.value = cleanPrefs({ ...notifyPrefs.value, quiet: q });
  lsSet(k("notify"), notifyPrefs.value);
}

export function markRead(conv: string) {
  const latest = lastActivity(conv);
  if ((lastRead.value[conv] ?? 0) >= latest) return;
  lastRead.value = { ...lastRead.value, [conv]: latest };
  lsSet(k("lastRead"), lastRead.value);
  noteSeen();
}

export function openConv(conv: string | null) {
  current.value = conv;
  if (conv) {
    markRead(conv);
    lsSet(k("current"), conv);
  }
  setPresence();
}

// ---- boot ----------------------------------------------------------------

export async function start(p: Platform) {
  P = p;
  DBX = p.caps.db;
  ROOM = p.caps.room;
  const user = p.caps.user;
  const uid = await p.identity.me();
  if (!uid || !user) {
    ready.value = "no-identity";
    return;
  }
  const [owner, edit, write] = await Promise.all([
    user.isOwner(),
    user.canEdit(),
    // Anyone the database lets write (an Editor, or a level that includes data writes) can store.
    user.can("data.write").catch(() => null),
  ]);
  me.value = { uid, canStore: owner || edit || write === true, isOwner: owner };
  carry.value = lsGet<Record<string, Carried>>(k("carry"), {});
  outbox.value = lsGet<Req[]>(k("outbox"), []);
  for (const [id, v] of Object.entries(lsGet<Record<string, { conv: string; p: Plain; thr?: string; ai?: true; t: number }>>(k("gpend"), {})))
    if (v && typeof v.conv === "string" && v.p && typeof v.p.text === "string") pendingPlain.set(id, v);
  lastRead.value = lsGet<Record<string, number>>(k("lastRead"), {});
  notifyPrefs.value = cleanPrefs(lsGet<unknown>(k("notify"), {}));
  current.value = lsGet<string | null>(k("current"), null);
  void loadNames([uid]).then(refreshMyPhoto);
  window.addEventListener("focus", () => void refreshMyPhoto());
  setGroupUid(uid);
  void loadIdentity(uid).then(publishKey);
  // Lets Claude (the share menu) learn whose it is: data/users/me/whoami.
  if ((owner || edit) && DBX) void DBX.doc(`data/users/${uid}/whoami`).set({ uid, at: Date.now() }).catch(() => {});

  if (DBX) subscribe(DBX);
  if (ROOM) connectRoom(ROOM);
  void initNotifications();
  ready.value = "ok";

  // Tell the store page we're here (adds us to people/ on first visit).
  submit({ type: "hello", id: ulid() });
  setInterval(flushOutbox, 4000);
}

/** This build's version. The store page records it in meta/app; older pages then offer a reload. */
export const APP_VERSION = 65;
/** A newer version someone has opened, or 0. */
export const newerVersion = signal(0);

function watchVersion(db: DB) {
  const ref = db.doc("meta/app");
  const take = (v: unknown) => {
    const n = Number((v as { v?: unknown } | undefined)?.v ?? 0) || 0;
    if (n > APP_VERSION) newerVersion.value = n;
    else if (n < APP_VERSION && me.value?.canStore) void ref.set({ v: APP_VERSION, at: Date.now() }).catch(() => {});
  };
  ref.onSnapshot((s) => take(s.data()), () => {});
  // Live updates may not reach outside guests; look again now and then.
  setInterval(() => void ref.get().then((s) => take(s.data()), () => {}), 60_000);
}

function subscribe(db: DB) {
  watchVersion(db);
  db.collection("conv").onSnapshot(
    applyConvs,
    (e) => (notice.value = `Couldn't read conversations (${e.code}).`),
  );
  db.collection("people").onSnapshot(applyPeople, () => {});
  db.collection("pk").onSnapshot(applyKeys, () => {});
  db.collection("gk").onSnapshot(applyGroupKeys, () => {});
  db.collection("rr").onSnapshot(applyReceipts, () => {});
  if (me.value?.canStore) db.collection("inbox").onSnapshot((s) => takeInbox(db, s), () => {});
  db.collection("b")
    .where("wk", ">=", weekMinus(isoWeek(), 1))
    .onSnapshot(
      applyBuckets,
      (e) => (notice.value = `Couldn't read messages (${e.code}).`),
    );
  // Live updates may not reach every viewer (outside guests in particular), so
  // also re-read on a change hint from the store page, on focus, and every 15 s.
  setInterval(() => void refresh(), 15_000);
  addEventListener("focus", () => void refresh());
  document.addEventListener(
    "visibilitychange",
    () => !document.hidden && void refresh(),
  );
}

let refreshing: Promise<void> | null = null;
let refreshAgain = false;
/** Re-read conversations and recent messages without waiting for a live update. */
export function refresh(): Promise<void> {
  if (refreshing) {
    refreshAgain = true;
    return refreshing;
  }
  refreshing = (async () => {
    const db = DBX;
    if (!db) return;
    try {
      const [c, b, k, pp, g, rr] = await Promise.all([
        db.collection("conv").get(),
        db.collection("b").where("wk", ">=", weekMinus(isoWeek(), 1)).get(),
        db.collection("pk").get().catch(() => null),
        db.collection("people").get().catch(() => null),
        db.collection("gk").get().catch(() => null),
        db.collection("rr").get().catch(() => null),
      ]);
      if (rr) applyReceipts(rr);
      if (pp) applyPeople(pp);
      if (g) applyGroupKeys(g);
      applyConvs(c);
      if (k) applyKeys(k);
      applyBuckets(b);
      if (me.value?.canStore && isLeader.value) void db.collection("inbox").get().then((s) => takeInbox(db, s), () => {});
      if (notice.value?.startsWith("Couldn't read")) notice.value = "";
    } catch (e) {
      notice.value = `Couldn't read messages (${(e as { code?: string })?.code ?? "error"}).`;
    }
  })().finally(() => {
    refreshing = null;
    if (refreshAgain) {
      refreshAgain = false;
      void refresh();
    }
  });
  return refreshing;
}

function applyGroupKeys(s: QuerySnap) {
  readGroupKeys(s.docs);
  settleOutbox();
}

let keysLoaded = false;
function applyKeys(s: QuerySnap) {
  readPubKeys(s.docs);
  keysLoaded = true;
  publishKey();
  settleOutbox();
}

/** Publish this device's public key once, if it isn't listed yet. */
function publishKey() {
  const k = myKey.value;
  const uid = me.value?.uid;
  if (!k || !uid || !keysLoaded) return;
  // Listed already, with its signing key (or this device has none to add).
  if (pubKeys.value[uid]?.[k.kid] && (!k.spub || sigKeys.value[uid]?.[k.kid])) return;
  if (outbox.value.some((r) => r.type === "key" && r.kid === k.kid)) return;
  submit({ type: "key", id: ulid(), kid: k.kid, pub: k.pub, ...(k.spub ? { spub: k.spub } : {}) });
}

function applyConvs(s: QuerySnap) {
  const next: Record<string, Conv> = {};
  for (const d of s.docs) {
    const v = d.data() as Partial<Conv> | undefined;
    if (!v || !Array.isArray(v.members)) continue;
    next[d.id] = {
      id: d.id,
      kind: v.kind === "dm" ? "dm" : "group",
      name: String(v.name ?? ""),
      members: v.members.map(String),
      createdBy: String(v.createdBy ?? ""),
      createdAt: Number(v.createdAt ?? 0),
      ...(v.claude === true ? { claude: true } : {}),
    };
  }
  const gone = Object.keys(convs.value).filter((id) => !next[id]);
  convs.value = next;
  if (gone.length) {
    // A deleted group takes its messages with it, here too.
    buckets.value = Object.fromEntries(Object.entries(buckets.value).filter(([, b]) => !gone.includes(b.conv)));
    if (current.value && gone.includes(current.value)) current.value = null;
  }
  void loadNames(Object.values(next).flatMap((c) => c.members));
  settleOutbox();
}

function applyPeople(s: QuerySnap) {
  const next: Record<string, Person> = {};
  for (const d of s.docs) {
    const v = (d.data() ?? {}) as Record<string, unknown>;
    next[d.id] = {
      uid: d.id,
      joinedAt: Number(v.joinedAt ?? 0),
      lastSeenAt: Number(v.lastSeenAt ?? 0),
      role: isRole(v.role) ? v.role : undefined,
      owner: v.owner === true,
      nick: cleanNick(v.nick) || undefined,
      self: cleanNick(v.self) || undefined,
      pic: cleanPic(v.pic) || undefined,
      picFrom: isPicFrom(v.picFrom) ? v.picFrom : undefined,
    };
  }
  people.value = next;
  void loadNames(Object.keys(next));
  settleOutbox();
  tellMyName();
  void shareClaudePhoto();
}

// ---- pictures ------------------------------------------------------------

/**
 * The picture to show for someone: the one they shared in RoomTalk (seen the
 * same by everyone), else their Claude photo where Claude shows it to this
 * viewer, else "" (the initial is drawn).
 */
export function picOf(uid: string | null | undefined): string {
  if (!uid) return "";
  const p = people.value[uid];
  if (p?.picFrom === "off") return "";
  return p?.pic || names.value[uid]?.photo || "";
}

/**
 * Whether an avatarUrl from Claude is a real photo. Claude gives a drawn initial
 * (an SVG data: URL) when there is none; a photo comes from the page's own
 * address, or as a raster image data: URL.
 */
function isPhotoUrl(u: unknown): u is string {
  if (typeof u !== "string" || !u) return false;
  if (!u.startsWith("data:")) return /^(https?:|blob:|\/)/.test(u);
  return /^data:image\/(?:png|jpe?g|webp|gif|avif)[;,]/i.test(u);
}

/**
 * Ask Claude again for your own photo (it may be added after the page opened).
 * Reads user.me() as well as profiles(), as either may carry it.
 */
/** What Claude gave for your avatar on the last check (me() / profiles()), for the Settings dialog. */
export const myPhotoSeen = signal("");
function urlKind(u: unknown): string {
  if (typeof u !== "string" || !u) return "nothing";
  const m = /^data:([^;,]*)/.exec(u);
  if (m) return `data ${m[1] || "?"}`;
  return /^https?:/.test(u) ? `address ${new URL(u).host}` : u.slice(0, 12);
}

export async function refreshMyPhoto(): Promise<void> {
  const uid = me.value?.uid;
  const user = P?.caps.user;
  if (!uid || !user) return;
  const [v, ps] = await Promise.all([
    user.me().catch(() => null),
    user.profiles([uid]).catch(() => ({}) as Record<string, never>),
  ]);
  const pr = (ps as Record<string, { avatarUrl?: string }>)[uid];
  myPhotoSeen.value = [v?.avatarUrl, pr?.avatarUrl].map(urlKind).join(" / ");
  const photo = isPhotoUrl(v?.avatarUrl) ? v!.avatarUrl : isPhotoUrl(pr?.avatarUrl) ? pr!.avatarUrl : undefined;
  const cur = names.value[uid];
  if (cur?.photo !== photo) names.value = { ...names.value, [uid]: { ...(cur ?? { name: v?.name || "", guest: false }), photo } };
  photoTried = "";
  await shareClaudePhoto();
}

/** This viewer's own Claude photo, made small enough to share, or "" when Claude has none. */
export const myClaudePhoto = signal<string>("");
let photoTried = "";
/**
 * By default your Claude photo is shared with everyone in this RoomTalk, so
 * people on other Claude accounts (who Claude shows only your initial) see it
 * too. Not when you chose your own picture or turned pictures off.
 */
async function shareClaudePhoto() {
  const uid = me.value?.uid;
  const url = uid && names.value[uid]?.photo;
  if (!uid || !url || !people.value[uid]) return;
  if (photoTried !== url) {
    photoTried = url;
    myClaudePhoto.value = await smallPicture(url).catch(() => "");
  }
  const mine = myClaudePhoto.value;
  const p = people.value[uid]!;
  if (!mine || (p.picFrom && p.picFrom !== "claude")) return;
  // Another device may have shared its own copy; replace it only if this device sent the last one.
  if (p.pic && p.pic !== lsGet<string>(k("picSent"), "")) return;
  if (p.pic === mine) return;
  setPicture(mine, "claude");
}

/** Share a picture (or none, with "off") with everyone in this RoomTalk. */
export function setPicture(pic: string, from: PicFrom) {
  const clean = from === "off" ? "" : cleanPic(pic);
  if (from !== "off" && !clean) return;
  lsSet(k("picSent"), clean);
  submit({ type: "pic", id: ulid(), pic: clean, from });
}

/** Load an image (a URL or a picked file) as a square JPEG small enough to share. */
export async function smallPicture(src: string | Blob): Promise<string> {
  const blob = typeof src === "string" ? await (await fetch(src)).blob() : src;
  if (!blob.type.startsWith("image/")) throw new Error("not a picture");
  const bmp = await createImageBitmap(blob);
  const side = Math.min(bmp.width, bmp.height);
  for (const [px, q] of [[72, 0.85], [64, 0.8], [64, 0.65], [56, 0.6], [48, 0.55], [40, 0.5]] as const) {
    const c = document.createElement("canvas");
    c.width = c.height = px;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, px, px);
    g.imageSmoothingQuality = "high";
    g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, px, px);
    const out = c.toDataURL("image/jpeg", q);
    if (cleanPic(out)) return bmp.close(), out;
  }
  bmp.close();
  throw new Error("picture too large");
}

/**
 * Claude gives some people's names to nobody but themselves (a guest from
 * outside, for one). Their own page knows it, so it tells the store page once.
 */
let toldName = "";
function tellMyName() {
  const uid = me.value?.uid;
  if (!uid) return;
  const mine = cleanNick(names.value[uid]?.name);
  const p = people.value[uid];
  if (!mine || !p || p.self === mine || toldName === mine) return;
  toldName = mine;
  submit({ type: "hello", id: ulid(), name: mine });
}

function applyBuckets(s: QuerySnap) {
  const prev = buckets.value;
  const next = { ...prev };
  for (const d of s.docs) {
    const v = d.data() as Bucket | undefined;
    if (v && typeof v.conv === "string" && v.msgs)
      next[d.id] = {
        conv: v.conv,
        wk: String(v.wk),
        n: Number(v.n ?? 1),
        msgs: v.msgs,
      };
  }
  announceNew(prev, next);
  buckets.value = next;
  noteSeen();
  // Drop live copies that are now stored.
  const stored = new Set(
    Object.values(next).flatMap((b) => Object.keys(b.msgs)),
  );
  if (Object.keys(live.value).some((id) => stored.has(id)))
    live.value = Object.fromEntries(
      Object.entries(live.value).filter(([id]) => !stored.has(id)),
    );
  if (Object.keys(carry.value).some((id) => stored.has(id)))
    setCarry(Object.fromEntries(Object.entries(carry.value).filter(([id]) => !stored.has(id))));
  settleOutbox();
  if (current.value && !document.hidden && document.hasFocus())
    markRead(current.value);
}

/** What the search box holds, and a message to show once its chat opens. */
export const searchQ = signal("");
export const focusMsg = signal<string | null>(null);

/** Every conversation's full history (for "Search all history"). */
export async function loadAllHistory(): Promise<number> {
  let n = 0;
  for (const c of myConvs.value) n += await loadHistory(c.id);
  return n;
}

/** Older history of one conversation, on demand. */
export async function loadHistory(conv: string): Promise<number> {
  if (!DBX) return 0;
  const s = await DBX.collection("b").where("conv", "==", conv).get();
  const next = { ...buckets.value };
  let added = 0;
  for (const d of s.docs) {
    if (next[d.id]) continue;
    const v = d.data() as Bucket | undefined;
    if (v?.msgs) {
      next[d.id] = {
        conv: v.conv,
        wk: String(v.wk),
        n: Number(v.n ?? 1),
        msgs: v.msgs,
      };
      added++;
    }
  }
  buckets.value = next;
  return added;
}

const asked = new Set<string>();
async function loadNames(ids: string[]) {
  if (!P) return;
  const todo = [...new Set(ids)].filter((id) => id && !asked.has(id));
  if (todo.length === 0) return;
  todo.forEach((id) => asked.add(id));
  const user = P.caps.user;
  if (!user) return;
  for (let i = 0; i < todo.length; i += 64) {
    const ps = await user
      .profiles(todo.slice(i, i + 64))
      .catch(() => ({}) as Record<string, never>);
    const add: Record<
      string,
      { name: string; guest: boolean; color?: string; photo?: string }
    > = {};
    for (const [id, pr] of Object.entries(ps))
      add[id] = {
        name: pr.name,
        guest: pr.guest,
        color: pr.color,
        photo: isPhotoUrl(pr.avatarUrl) ? pr.avatarUrl : undefined,
      };
    names.value = { ...names.value, ...add };
  }
  tellMyName();
  void shareClaudePhoto();
}

// ---- room ----------------------------------------------------------------

function toPeer(p: Peer): PeerInfo {
  const pr = p.presence as Record<string, unknown>;
  return {
    peer: p.peer,
    uid: p.by,
    isMe: p.isMe,
    sameTab: p.sameTab,
    guest: p.guest,
    relay: pr.relay === true,
    conv: typeof pr.conv === "string" ? pr.conv : null,
    typing: typeof pr.typing === "string" ? pr.typing : null,
    out: Array.isArray(pr.out) ? pr.out.slice(0, 1) : [],
  };
}

let typingIn: string | null = null;
let typingTimer: ReturnType<typeof setTimeout> | null = null;

export function setPresence() {
  const out = canSend.value === false ? outbox.value.filter((r) => !failures.value[r.id]).slice(0, 1) : [];
  const extra = { ...presenceExtra.value };
  // Presence holds 4 KiB: a pending request goes before a file chunk.
  if (out.length) extra.up = null;
  ROOM?.presence({
    ...extra,
    relay: me.value?.canStore ?? false,
    conv: current.value,
    typing: typingIn,
    ts: Date.now(),
    // A viewer below "Can interact" can't send room messages but can set
    // presence, so it carries its oldest pending request there instead.
    out,
  }).catch(() => {});
}

export function typing(conv: string) {
  if (typingIn !== conv) {
    typingIn = conv;
    setPresence();
  }
  if (typingTimer) clearTimeout(typingTimer);
  typingTimer = setTimeout(() => {
    typingIn = null;
    setPresence();
  }, 3500);
}

export function stopTyping() {
  if (typingTimer) clearTimeout(typingTimer);
  if (typingIn) {
    typingIn = null;
    setPresence();
  }
}

/** A refused room send: switch to carrying requests in presence. */
function sendFailed(e: unknown) {
  const code = (e as { code?: string })?.code ?? String(e);
  if (
    /not_granted|not_permitted|forbidden|permission|denied|level|unauthori/i.test(
      code,
    )
  ) {
    if (canSend.value !== false) {
      canSend.value = false;
      setPresence();
    }
  } else notice.value = `Couldn't send (${code}).`;
}

function connectRoom(room: RoomCap) {
  setPresence();
  // Check once that this viewer may send: Commenters and Viewers can't.
  void room
    .emit("probe", { hi: Date.now() })
    .then(() => (canSend.value = true))
    .catch(() => {
      // Any refusal here means room sends won't work for this viewer.
      canSend.value = false;
      setPresence();
    });
  const sync = () => {
    const raw = room.peers();
    rawPeers.value = raw;
    peers.value = raw.map(toPeer);
    for (const h of peerHooks) h(raw);
    // Store page: take requests that view-level participants carry in presence.
    if (isLeader.value)
      for (const p of peers.value) {
        if (p.sameTab || !p.uid) continue;
        for (const raw of p.out) {
          const req = parseReq(raw);
          if (req) void handle(req, p.uid, p.guest);
        }
      }
    // Everyone else: keep signed posts that view-level people carry, to pass on later.
    else
      for (const p of peers.value) {
        if (p.sameTab || !p.uid) continue;
        for (const raw of p.out) {
          const req = parseReq(raw);
          if (req?.type === "post") keepCarried(p.uid, req);
        }
      }
    void loadNames(
      peers.value.map((p) => p.uid).filter((x): x is string => !!x),
    );
  };
  sync();
  room.onPeers(sync);
  room.on("req", (m: RoomMessage) => {
    const fwd = (m.data as { fwd?: { by?: unknown; req?: unknown } } | undefined)?.fwd;
    if (fwd && typeof fwd === "object") {
      if (!m.sameTab && isLeader.value && typeof fwd.by === "string") void handleForwarded(fwd.by, fwd.req);
      return;
    }
    const req = parseReq(m.data);
    if (!req || !m.by) return;
    if (req.type === "post" && !m.sameTab) {
      const conv = convs.value[req.conv];
      keepCarried(m.by, req);
      if (conv?.members.includes(me.value?.uid ?? "") && !live.value[req.id] && !isStored(req.id))
        queueMicrotask(() => announceLive(req.id));
      if (conv?.members.includes(me.value?.uid ?? ""))
        live.value = {
          ...live.value,
          [req.id]: {
            id: req.id,
            conv: req.conv,
            by: m.by,
            text: req.text,
            t: req.t,
            thr: req.thr,
            enc: req.enc,
            genc: req.genc,
            ...(req.ai ? { ai: true as const } : {}),
          },
        };
    }
    if (!m.sameTab && isLeader.value) void handle(req, m.by, m.guest);
  });
  room.on("post", (m: RoomMessage) => {
    const d = m.data as { chg?: unknown } | undefined;
    if (!m.sameTab && d && typeof d.chg === "string") void refresh();
    for (const h of roomHooks) h(m.by, m.sameTab, m.data);
  });
  room.on("ack", (m: RoomMessage) => {
    const d = m.data as { id?: string; to?: string; err?: string } | undefined;
    if (!d?.id || d.to !== me.value?.uid) return;
    ack(d.id, d.err);
  });
  setInterval(setPresence, 60_000); // keep presence fresh
}

function ack(id: string, err?: string) {
  // Not yet: the store page waits for something sent just before (a group's new key); it goes again.
  if (err?.startsWith("wait:")) return;
  if (err === "rekey") return void reseal(id);
  if (err) {
    failures.value = { ...failures.value, [id]: err };
    if (outbox.value.some((r) => r.id === id))
      setOutbox(outbox.value.filter((r) => r.id !== id || r.type === "post"));
    return;
  }
  if (outbox.value.some((r) => r.id === id))
    setOutbox(outbox.value.filter((r) => r.id !== id));
}

/** Remove outbox entries whose result is already visible in the database. */
function settleOutbox() {
  const uid = me.value?.uid;
  if (!uid || outbox.value.length === 0) return;
  const stored = new Set(
    Object.values(buckets.value).flatMap((b) => Object.keys(b.msgs)),
  );
  for (const id of [...pendingPlain.keys()])
    if (stored.has(id) || !outbox.value.some((r) => r.id === id)) {
      pendingPlain.delete(id);
      keepPending();
    }
  const keep = outbox.value.filter((r) => {
    if (r.type === "post") return !stored.has(r.id);
    if (r.type === "gkey") {
      const d = groupKeys.value[r.conv]?.[r.v];
      if (!d) return true;
      if (d.fp !== r.fp) return false; // lost to another version: its posts are resealed
      const rec = recipientsOf(d);
      return !Object.keys(r.part.keys).every((n) => rec.has(n));
    }
    if (r.type === "rmm") return !!convs.value[r.conv]?.members.includes(r.uid);
    if (r.type === "conv")
      return !convs.value[
        r.kind === "dm" ? dmId(r.members[0] ?? "", r.members[1] ?? "") : r.id
      ];
    if (r.type === "hello") return r.name ? people.value[uid]?.self !== cleanNick(r.name) : !people.value[uid];
    if (r.type === "pic") return (people.value[uid]?.pic ?? "") !== r.pic || (people.value[uid]?.picFrom ?? "claude") !== r.from;
    if (r.type === "nick") return (people.value[r.uid]?.nick ?? "") !== cleanNick(r.name);
    if (r.type === "delconv") return !!convs.value[r.conv];
    if (r.type === "claude") return !!convs.value[r.conv] && !!convs.value[r.conv]?.claude !== r.on;
    if (r.type === "renconv") return !!convs.value[r.conv] && convs.value[r.conv]?.name !== r.name.trim();
    if (r.type === "key") return !pubKeys.value[uid]?.[r.kid] || (!!r.spub && !sigKeys.value[uid]?.[r.kid]);
    if (r.type === "role") return (people.value[r.uid]?.role ?? "member") !== r.role;
    if (r.type === "seen") return !seenStored(r);
    if (r.type === "react") {
      const m = buckets.value[bucketDocId(r.conv, r.wk, r.n)]?.msgs[r.msg];
      if (!m) return true;
      return (m.rx?.[r.emoji] ?? []).includes(uid) !== r.on;
    }
    if (r.type === "edit" || r.type === "del") {
      const m = buckets.value[bucketDocId(r.conv, r.wk, r.n)]?.msgs[r.msg];
      if (!m) return true;
      return r.type === "del" ? !m.del : !(m.ed && (r.genc ? m.genc?.ct === r.genc.ct : r.enc ? m.enc?.ct === r.enc.ct : m.text === r.text));
    }
    const c = convs.value[r.conv];
    if (r.type === "addm")
      return !c || !r.members.every((u) => c.members.includes(u));
    if (r.type === "leave") return !!c && c.members.includes(uid);
    return true;
  });
  if (keep.length !== outbox.value.length) setOutbox(keep);
}

function flushOutbox() {
  passOnCarried();
  if (!ROOM || outbox.value.length === 0) return;
  const uid = me.value?.uid;
  if (isLeader.value && uid) {
    for (const r of outbox.value) void handle(r, uid, false);
    return;
  }
  if (!relayOnline.value) return;
  if (canSend.value === false) return setPresence();
  for (const r of outbox.value)
    if (!failures.value[r.id]) void ROOM.emit("req", r).catch(sendFailed);
}

/** Sign a post with this device's key, so others may pass it on to a store page later. */
async function signed(req: Req): Promise<Req> {
  const uid = me.value?.uid;
  if (req.type !== "post" || req.file || !uid) return req;
  const sig = await signHere(signedText(uid, req));
  return sig ? { ...req, sig } : req;
}
/** Submit a post once signed. */
export function submitPost(req: Req) {
  void signed(req).then(submit, () => submit(req));
}

/** Send a request: kept in the outbox until the store page confirms it. */
export function submit(req: Req) {
  const uid = me.value?.uid;
  if (!uid) return;
  if (req.type !== "hello" || req.name || !people.value[uid])
    setOutbox([...outbox.value.filter((r) => r.id !== req.id), req]);
  if (isLeader.value) void handle(req, uid, false);
  else if (canSend.value === false) setPresence();
  else if (ROOM && relayOnline.value)
    void ROOM.emit("req", req).catch(sendFailed);
}

export function retry(id: string) {
  const { [id]: _drop, ...rest } = failures.value;
  failures.value = rest;
  flushOutbox();
}

export function discard(id: string) {
  setOutbox(outbox.value.filter((r) => r.id !== id));
  const { [id]: _drop, ...rest } = failures.value;
  failures.value = rest;
}

// ---- store and forward -------------------------------------------------------
// Only an Owner or Editor page can write, and none may be open. So every page
// keeps the signed posts it hears that aren't stored yet (in this browser, for
// a week) and passes them on when a store page is next online. The author's
// device signature lets the store page check who wrote each one, since the
// platform's sender id then names the page that carried it.

export interface Carried {
  by: string;
  req: Req;
  at: number;
}
/** Posts heard from others, signed and not stored yet. */
export const carry = signal<Record<string, Carried>>({});
const CARRY_MAX = 300;
const CARRY_DAYS = 7;
/** A post's author gets this long to deliver it themselves before others pass it on. */
const CARRY_WAIT = 8000;

function setCarry(next: Record<string, Carried>) {
  carry.value = next;
  lsSet(k("carry"), next);
}

function isStored(id: string): boolean {
  return Object.values(buckets.value).some((b) => !!b.msgs[id]);
}

function keepCarried(by: string, req: Req) {
  if (req.type !== "post" || !req.sig || req.file || by === me.value?.uid) return;
  if (carry.value[req.id] || isStored(req.id)) return;
  const c = convs.value[req.conv];
  // Kept only by people in the chat: the message is theirs to see anyway.
  if (!c || !c.members.includes(me.value?.uid ?? "") || !c.members.includes(by)) return;
  const all = Object.entries({ ...carry.value, [req.id]: { by, req, at: Date.now() } })
    .filter(([, v]) => Date.now() - v.at < CARRY_DAYS * 86400_000)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, CARRY_MAX);
  setCarry(Object.fromEntries(all));
}

/** How many posts this page is holding for a store page, and how many of them are someone else's. */
export const carried = computed(() => Object.keys(carry.value).length);

let passing = 0;
function passOnCarried() {
  const list = Object.values(carry.value).filter((c) => Date.now() - c.at > CARRY_WAIT && !isStored(c.req.id));
  if (!list.length || Date.now() - passing < 5000) return;
  if (isLeader.value) {
    passing = Date.now();
    for (const c of list.slice(0, 20)) void handleForwarded(c.by, c.req);
    return;
  }
  if (!ROOM || !relayOnline.value || canSend.value === false) return;
  passing = Date.now();
  // A few at a time: the room takes a few messages a second.
  const here = new Set(peers.value.map((p) => p.uid));
  const due = list.filter((c) => !here.has(c.by) || Date.now() - c.at > 60_000).slice(0, 3);
  for (const c of due) void ROOM.emit("req", { fwd: { by: c.by, req: c.req } }).catch(() => {});
}

/** Store page: a post someone else carried. Stored only if its author's device signed it. */
async function handleForwarded(by: string, raw: unknown) {
  if (!UID_RE.test(by)) return;
  const req = parseReq(raw);
  if (!req || req.type !== "post" || !req.sig || req.file || isStored(req.id)) return;
  const pub = sigKeys.value[by]?.[req.sig.kid];
  if (!pub || !(await verify(signedText(by, req), req.sig.s, pub))) return;
  await handle(req, by, false);
  if (carry.value[req.id]) {
    const { [req.id]: _done, ...rest } = carry.value;
    setCarry(rest);
  }
}

// ---- user actions ----------------------------------------------------------

/** Is a new message in this conversation encrypted? (Direct messages, once both people have a key.) */
export function encrypts(conv: string): boolean {
  const c = convs.value[conv];
  if (!c || !myKey.value) return false;
  return c.kind === "dm" ? missingKeys(c.members).length === 0 : groupReady(c.members);
}

export function post(conv: string, text: string, thr?: string, card?: LinkCard, ai?: boolean) {
  const t = text.trim();
  if (!t) return;
  // "@Claude" asks Claude once, with only the last few messages. Read before
  // posting, so the context is what the sender saw.
  // Claude stays quiet in a chat it was added to until someone asks (@Claude or
  // the Ask Claude button); only your own chat with Claude answers every message.
  const askCtx = !ai && !noAutoAsk && (callsClaude(plainText(t)) || isSoloClaude(conv)) ? recentItems(conv, thr) : null;
  if (askCtx) void askRecent(conv, t, thr, askCtx);
  if (encrypts(conv)) {
    stopTyping();
    if (convs.value[conv]?.kind === "group") void postGroupSealed(conv, t, thr, card, ai);
    else void postSealed(conv, t, thr, card, ai);
    return;
  }
  // Presence is small, so a view-level sender's long message goes in parts.
  const size = canSend.value === false ? 1000 : MAX_TEXT;
  const now = Date.now();
  for (let i = 0, n = 0; i < t.length; i += size, n++)
    submitPost({
      type: "post",
      id: ulid(),
      conv,
      text: t.slice(i, i + size),
      t: now + n,
      ...(thr ? { thr } : {}),
      ...(card && n === 0 ? { card } : {}),
      ...(ai ? { ai: true as const } : {}),
    });
  stopTyping();
}

async function postSealed(conv: string, t: string, thr?: string, card?: LinkCard, ai?: boolean) {
  const members = convs.value[conv]!.members;
  const cardBytes = card ? new TextEncoder().encode(JSON.stringify(card)).length : 0;
  const parts = splitForSeal(t, SEALED_BYTES - cardBytes);
  const now = Date.now();
  for (let n = 0; n < parts.length; n++) {
    const p: Plain = { text: parts[n]!, ...(card && n === 0 ? { card } : {}) };
    const id = ulid();
    const enc = await sealFor(members, p).catch(() => null);
    if (!enc) {
      notice.value = "Couldn't encrypt that message; it wasn't sent.";
      return;
    }
    remember(id, undefined, p);
    submitPost({ type: "post", id, conv, text: "", t: now + n, enc, ...(thr ? { thr } : {}), ...(ai ? { ai: true as const } : {}) });
  }
}

/** Room-sized parts of a group message: a request carries at most MAX_GENC base64 characters. */
const GROUP_BYTES = 2000;

/** Plaintext of group posts not stored yet (this browser only), to encrypt again if their key version lost a race. */
const pendingPlain = new Map<string, { conv: string; p: Plain; thr?: string; ai?: true; t: number }>();
function keepPending() {
  lsSet(k("gpend"), Object.fromEntries(pendingPlain));
}

async function postGroupSealed(conv: string, t: string, thr?: string, card?: LinkCard, ai?: boolean) {
  const members = convs.value[conv]!.members;
  const key = await sendKey(conv, members, ulid).catch(() => null);
  if (!key) {
    notice.value = "Couldn't encrypt that message; it wasn't sent.";
    return;
  }
  for (const r of key.reqs) submit(r);
  const cardBytes = card ? new TextEncoder().encode(JSON.stringify(card)).length : 0;
  const parts = splitForSeal(t, GROUP_BYTES - cardBytes, GROUP_BYTES);
  const now = Date.now();
  for (let n = 0; n < parts.length; n++) {
    const p: Plain = { text: parts[n]!, ...(card && n === 0 ? { card } : {}) };
    const id = ulid();
    const genc = await sealGroup(conv, id, key, p).catch(() => null);
    if (!genc) {
      notice.value = "Couldn't encrypt that message; it wasn't sent.";
      return;
    }
    rememberGroup(id, undefined, p);
    pendingPlain.set(id, { conv, p, t: now + n, ...(thr ? { thr } : {}), ...(ai ? { ai: true as const } : {}) });
    keepPending();
    submitPost({ type: "post", id, conv, text: "", t: now + n, genc, ...(thr ? { thr } : {}), ...(ai ? { ai: true as const } : {}) });
  }
}

/** A group post whose key version lost to someone else's: encrypt it again with the stored one and resend. */
async function reseal(id: string) {
  const pp = pendingPlain.get(id);
  const c = pp && convs.value[pp.conv];
  if (!pp || !c) return;
  const key = await sendKey(pp.conv, c.members, ulid).catch(() => null);
  if (!key) return;
  for (const r of key.reqs) submit(r);
  const genc = await sealGroup(pp.conv, id, key, pp.p).catch(() => null);
  if (!genc) return;
  setOutbox(outbox.value.filter((r) => r.id !== id));
  submitPost({ type: "post", id, conv: pp.conv, text: "", t: pp.t, genc, ...(pp.thr ? { thr: pp.thr } : {}), ...(pp.ai ? { ai: true as const } : {}) });
}

// ---- Claude in the chat ----------------------------------------------------
// Claude reads nothing unless someone asks: the sparkle button sends one
// message, "@Claude" the last few, "Catch me up" a capped summary shown only
// to the asker. Each runs on the asker's page and uses the asker's Claude usage.

/** Conversations with an ask in flight, for "Claude is thinking...". */
export const asking = signal<Record<string, number>>({});
function busy(conv: string, d: number) {
  const n = (asking.value[conv] ?? 0) + d;
  const { [conv]: _drop, ...rest } = asking.value;
  asking.value = n > 0 ? { ...rest, [conv]: n } : rest;
}

function itemOf(m: ViewMsg): AskItem | null {
  if (m.del || m.sealed) return null;
  return {
    name: m.ai ? "Claude" : nameOf(m.by),
    text: plainText(m.text),
    ...(m.card ? { link: { kind: m.card.kind, title: m.card.title, url: m.card.url, desc: m.card.desc } } : {}),
    ...(m.file ? { file: { name: m.file.name, mime: m.file.mime, size: m.file.size } } : {}),
  };
}

/** The visible messages where a mention was typed: the thread, or the main timeline. */
function recentItems(conv: string, thr?: string): AskItem[] {
  const all = messagesOf(conv).filter((m) => (thr ? m.id === thr || m.thr === thr : !m.thr));
  return all.map(itemOf).filter((x): x is AskItem => !!x);
}

function askFailed(e: unknown): string {
  const code = (e as { code?: string })?.code;
  if (code === "not_granted") return "Claude wasn't asked: this page isn't allowed to use Claude for you. You can allow it in the page's Permissions menu.";
  if (code === "rate_limited") return "Claude can't answer for you right now (usage limit). Try again in a little while.";
  return `Couldn't ask Claude (${code ?? "error"}).`;
}

async function runAsk(prompt: string): Promise<string | null> {
  const sample = P?.caps.sample;
  if (!sample) {
    notice.value = "Asking Claude isn't available in this view.";
    return null;
  }
  try {
    const r = await sample(prompt, { modelTier: "default", cache: false });
    return r.text.trim() || null;
  } catch (e) {
    notice.value = askFailed(e);
    return null;
  }
}

/** Can this view ask Claude at all? */
export const canAsk = () => !!P?.caps.sample;

async function askWith(conv: string, question: string, items: AskItem[], mode: "message" | "recent", thr: string | undefined, spoken = false): Promise<string | null> {
  const c = convs.value[conv];
  const uid = me.value?.uid;
  if (!c || !uid || items.length === 0) return null;
  busy(conv, 1);
  try {
    // One message: an encrypted direct message holds about 1 KB, so there the reply is short and unquoted.
    const tight = encrypts(conv) && c.kind === "dm";
    const prompt = buildPrompt({ chat: c.kind === "group" ? c.name : "a direct message", asker: nameOf(uid), question, items, mode, maxChars: tight ? 420 : encrypts(conv) ? 900 : undefined, spoken });
    const answer = await runAsk(prompt);
    if (answer) post(conv, fitOne(conv, answerText(question, answer, !tight && !spoken)), thr, undefined, true);
    return answer;
  } finally {
    busy(conv, -1);
  }
}

/** Set while a spoken question is posted: its answer is asked for by voiceAsk, not by the message itself. */
let noAutoAsk = false;

/**
 * Talk to Claude: what you said goes into the chat as your message, Claude
 * answers it with one message, and the answer comes back to be read aloud.
 */
export async function voiceAsk(conv: string, said: string): Promise<string | null> {
  const uid = me.value?.uid;
  const text = said.trim().slice(0, 1000);
  if (!uid || !text || !convs.value[conv]) return null;
  const before = recentItems(conv);
  const shown = isSoloClaude(conv) || callsClaude(text) ? text : `@Claude ${text}`;
  noAutoAsk = true;
  try {
    post(conv, shown);
  } finally {
    noAutoAsk = false;
  }
  return askWith(conv, text, [...before, { name: nameOf(uid), text }], "recent", undefined, true);
}

/** Clip Claude's answer so it goes as one message (an encrypted part is small). */
function fitOne(conv: string, text: string): string {
  const max = !encrypts(conv) ? MAX_TEXT : convs.value[conv]?.kind === "group" ? GROUP_BYTES - 40 : SEALED_BYTES - 40;
  const te = new TextEncoder();
  if (te.encode(text).length <= max) return text;
  let s = text;
  while (te.encode(s + "…").length > max) s = s.slice(0, Math.floor(s.length * 0.95));
  return s.replace(/\s+\S*$/, "") + "…";
}

/** Ask Claude about one message; the answer goes in that message's thread. */
export function askAboutMsg(conv: string, m: ViewMsg, question: string) {
  const it = itemOf(m);
  if (!it || !question.trim()) return;
  return askWith(conv, question.trim(), [it], "message", m.thr ?? m.id);
}

/** "@Claude ...": one reply, from the messages before it plus this one. */
async function askRecent(conv: string, text: string, thr: string | undefined, before: AskItem[]) {
  const uid = me.value?.uid;
  if (!uid) return;
  const mine: AskItem = { name: nameOf(uid), text: plainText(text) };
  const q = plainText(text).replace(/(^|[\s(])@claude\b[,:]?/gi, "$1").trim() || "What do you think?";
  return askWith(conv, q, [...before, mine], "recent", thr);
}

export interface CatchUp {
  text: string;
  count: number;
  since: "unread" | "recent";
}

/** Catch me up: a private summary of unread messages (or the latest ones). Nothing is posted. */
export async function catchUp(conv: string): Promise<CatchUp | null> {
  const c = convs.value[conv];
  const uid = me.value?.uid;
  if (!c || !uid) return null;
  const read = lastRead.value[conv] ?? 0;
  const all = messagesOf(conv).filter((m) => !m.pending);
  const unread = all.filter((m) => m.st > read && m.by !== uid);
  const since = unread.length >= 3 ? "unread" : "recent";
  const pick = since === "unread" ? all.filter((m) => m.st > read) : all;
  const items = pick.map(itemOf).filter((x): x is AskItem => !!x);
  if (items.length === 0) return { text: "Nothing to catch up on yet.", count: 0, since };
  const built = buildCatchUp({ chat: c.kind === "group" ? c.name : "a direct message", asker: nameOf(uid), items, since });
  busy(conv, 1);
  try {
    const text = await runAsk(built.prompt);
    return text ? { text: text.slice(0, 3000), count: built.count, since } : null;
  } finally {
    busy(conv, -1);
  }
}

export function editMsg(conv: string, m: ViewMsg, text: string) {
  if (!text.trim() || !m.wk) return;
  if (m.genc) {
    const p: Plain = { text: text.trim(), ...(m.card ? { card: m.card } : {}) };
    if (new TextEncoder().encode(JSON.stringify(p)).length > GROUP_BYTES + 100) {
      notice.value = "That edit is too long for one encrypted message. Send the rest as a new message.";
      return;
    }
    const c = convs.value[conv];
    void (async () => {
      const key = c ? await sendKey(conv, c.members, ulid).catch(() => null) : null;
      const genc = key ? await sealGroup(conv, m.id, key, p).catch(() => null) : null;
      if (!key || !genc) return void (notice.value = "Couldn't encrypt the edit; nothing was changed.");
      for (const r of key.reqs) submit(r);
      submit({ type: "edit", id: ulid(), conv, msg: m.id, wk: m.wk, n: m.n, text: "", genc });
    })();
    return;
  }
  if (m.enc) {
    const p: Plain = { text: text.trim(), ...(m.card ? { card: m.card } : {}) };
    if (new TextEncoder().encode(JSON.stringify(p)).length > SEALED_BYTES + 100) {
      notice.value = "That edit is too long for one encrypted message. Send the rest as a new message.";
      return;
    }
    void sealFor(convs.value[conv]?.members ?? [], p)
      .catch(() => null)
      .then((enc) => {
        if (!enc) return void (notice.value = "Couldn't encrypt the edit; nothing was changed.");
        submit({ type: "edit", id: ulid(), conv, msg: m.id, wk: m.wk, n: m.n, text: "", enc });
      });
    return;
  }
  submit({
    type: "edit",
    id: ulid(),
    conv,
    msg: m.id,
    wk: m.wk,
    n: m.n,
    text: text.trim(),
  });
}

/** Add or take back your reaction on a stored message. */
export function toggleReact(conv: string, m: ViewMsg, emoji: string) {
  const uid = me.value?.uid;
  if (!uid || !m.wk) return;
  const on = !(m.rx?.[emoji] ?? []).includes(uid);
  // Drop an earlier pending toggle of the same reaction, so only the last counts.
  const rest = outbox.value.filter((r) => !(r.type === "react" && r.msg === m.id && r.emoji === emoji));
  if (rest.length !== outbox.value.length) setOutbox(rest);
  submit({ type: "react", id: ulid(), conv, msg: m.id, wk: m.wk, n: m.n, emoji, on });
}

/** The reaction state to show: stored, with your own pending toggles applied. */
export function reactionsOf(m: ViewMsg): [string, string[]][] {
  const uid = me.value?.uid;
  const rx: Record<string, string[]> = { ...(m.rx ?? {}) };
  if (uid)
    for (const r of outbox.value)
      if (r.type === "react" && r.msg === m.id) {
        const cur = (rx[r.emoji] ?? []).filter((u) => u !== uid);
        rx[r.emoji] = r.on ? [...cur, uid] : cur;
      }
  return Object.entries(rx).filter(([, us]) => us.length > 0);
}

/** The database, for the admin tools. */
export const adminDb = () => DBX;

/** Build an export of these chats between two times, opening encrypted messages this device can read. */
export async function exportChats(ids: string[], from: number, to: number): Promise<ExportFile> {
  const all = (await allBuckets(DBX!)).map((d) => d.b);
  const opened = new Map<string, { text: string; card?: { url: string; title: string } } | null>();
  for (const b of all) {
    if (!ids.includes(b.conv)) continue;
    for (const [id, m] of Object.entries(b.msgs ?? {})) {
      if ((!m.enc && !m.genc) || m.del || m.st < from || m.st >= to) continue;
      const p = !myKey.value ? null : m.genc ? await openGroupNow(b.conv, id, m.genc, m.ed).catch(() => null) : await openNow(id, m.enc!, m.ed).catch(() => null);
      opened.set(id, p ? { text: p.text, ...(p.card ? { card: { url: p.card.url, title: p.card.title } } : {}) } : null);
    }
  }
  const chats = ids.map((id) => convs.value[id]).filter((c): c is Conv => !!c);
  return buildExport(chats, all, from, to, nameOf, convTitle, (id) => opened.get(id) ?? null, Date.now());
}

export function deleteMsg(conv: string, m: ViewMsg) {
  if (!m.wk) return discard(m.id);
  submit({ type: "del", id: ulid(), conv, msg: m.id, wk: m.wk, n: m.n });
}

export function createGroup(name: string, members: string[]): string {
  const uid = me.value!.uid;
  const id = shortId("g", 10);
  submit({
    type: "conv",
    id,
    kind: "group",
    name: name.trim().slice(0, MAX_NAME),
    members: [...new Set([uid, ...members])],
  });
  return id;
}

export function openDm(other: string): string {
  const uid = me.value!.uid;
  const id = dmId(uid, other);
  if (!convs.value[id])
    submit({
      type: "conv",
      id: ulid(),
      kind: "dm",
      name: "",
      members: [uid, other],
    });
  return id;
}

/** A chat of only you and Claude: there every message is a question for Claude. */
export function isSoloClaude(conv: string): boolean {
  const c = convs.value[conv];
  return !!c?.claude && c.members.length === 1;
}

/** Ask Claude in a chat: posts your question for everyone, and Claude answers it with one message. */
export function askClaude(conv: string, text: string, thr?: string) {
  const t = text.trim();
  if (!t) return;
  post(conv, callsClaude(plainText(t)) ? t : `@Claude ${t}`, thr);
}

/** Your own chat with Claude: a group with only you in it, with Claude in it. */
export const claudeChat = computed(() => {
  const uid = me.value?.uid;
  return myConvs.value.find((c) => c.kind === "group" && c.claude && c.createdBy === uid && c.members.length === 1 && c.members[0] === uid) ?? null;
});
let claudeChatAsked = "";
/** Open your chat with Claude, making it the first time. */
export function openClaudeChat(): string {
  const have = claudeChat.value;
  if (have) return have.id;
  const uid = me.value!.uid;
  if (!claudeChatAsked) {
    claudeChatAsked = shortId("g", 10);
    submit({ type: "conv", id: claudeChatAsked, kind: "group", name: "Claude", members: [uid], claude: true });
  }
  return claudeChatAsked;
}
/** Add Claude to a chat, or take it out. */
export function setClaude(conv: string, on: boolean) {
  submit({ type: "claude", id: ulid(), conv, on });
}

export function addMembers(conv: string, members: string[]) {
  submit({ type: "addm", id: ulid(), conv, members });
}

/** Take someone out of a group (an admin, or whoever made the group). The next message gets a new group key. */
export function removeMember(conv: string, uid: string) {
  submit({ type: "rmm", id: ulid(), conv, uid });
}

/** May I take people out of this group? */
export function canRemove(conv: string): boolean {
  const c = convs.value[conv];
  const uid = me.value?.uid;
  if (!c || c.kind !== "group" || !uid || !c.members.includes(uid)) return false;
  return myRole.value === "admin" || (c.createdBy === uid && myRole.value !== "reader");
}

export function leave(conv: string) {
  submit({ type: "leave", id: ulid(), conv });
}

/** Whether you may delete this group with everything in it: an admin, or whoever made it. */
export function canDeleteGroup(c: Conv): boolean {
  const uid = me.value?.uid;
  return c.kind === "group" && !!uid && (myRole.value === "admin" || (c.createdBy === uid && myRole.value !== "reader"));
}
export function deleteGroup(conv: string) {
  submit({ type: "delconv", id: ulid(), conv });
}

/** Whether you may rename this group: anyone in it who can send, or an admin. */
export function canRenameGroup(c: Conv): boolean {
  const uid = me.value?.uid;
  return c.kind === "group" && !!uid && (myRole.value === "admin" || (c.members.includes(uid) && myRole.value !== "reader"));
}
export function renameGroup(conv: string, name: string) {
  const n = name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
  if (n && convs.value[conv] && convs.value[conv].name !== n) submit({ type: "renconv", id: ulid(), conv, name: n });
}

/** Set the name Messenger shows for someone (your own, or anyone's as an admin); empty goes back to Claude's. */
export function setNick(uid: string, name: string) {
  submit({ type: "nick", id: ulid(), uid, name: cleanNick(name) });
}

// ---- delivered and read ------------------------------------------------------
// Each page tells the store page, per chat, the newest message it has (delivered)
// and the newest one its person has seen (read). Only store times are compared.

/** Everyone's receipts, by person. */
export const receipts = signal<Record<string, Receipts>>({});

function applyReceipts(s: QuerySnap) {
  const next: Record<string, Receipts> = {};
  for (const d of s.docs) {
    const v = (d.data() ?? {}) as Record<string, unknown>;
    next[d.id] = { d: cleanSeen(v.d, 10_000) ?? {}, r: cleanSeen(v.r, 10_000) ?? {} };
  }
  receipts.value = next;
  settleOutbox();
}

/** The newest stored message in a chat that this page holds. */
function newestStored(conv: string): number {
  let t = 0;
  for (const b of Object.values(buckets.value)) {
    if (b.conv !== conv) continue;
    for (const m of Object.values(b.msgs)) if (m.st > t) t = m.st;
  }
  return t;
}

/** What this page would report now, beyond what is already stored. */
function seenNow(): { d: Record<string, number>; r: Record<string, number> } {
  const uid = me.value?.uid;
  const had = (uid && receipts.value[uid]) || { d: {}, r: {} };
  const d: Record<string, number> = {};
  const r: Record<string, number> = {};
  for (const c of myConvs.value) {
    if (c.members.length < 2) continue;
    const got = newestStored(c.id);
    if (got > (had.d[c.id] ?? 0)) d[c.id] = got;
    const rd = Math.min(lastRead.value[c.id] ?? 0, got);
    if (rd > (had.r[c.id] ?? 0)) r[c.id] = rd;
  }
  const top = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, SEEN_MAX));
  return { d: top(d), r: top(r) };
}

function seenStored(r: Extract<Req, { type: "seen" }>): boolean {
  const uid = me.value?.uid;
  const had = uid ? receipts.value[uid] : undefined;
  if (!had) return false;
  const ok = (m: Record<string, number>, h: Record<string, number>) => Object.entries(m).every(([c, t]) => (h[c] ?? 0) >= t || !convs.value[c]);
  return ok(r.d, had.d) && ok(r.r, had.r);
}

let seenTimer: ReturnType<typeof setTimeout> | null = null;
/** Report delivered and read a moment after they change (one request, replacing any still waiting). */
function noteSeen() {
  if (seenTimer || !me.value) return;
  seenTimer = setTimeout(() => {
    seenTimer = null;
    const { d, r } = seenNow();
    if (!Object.keys(d).length && !Object.keys(r).length) return;
    // A viewer who carries requests in presence carries one at a time: receipts never go ahead of a message.
    const others = outbox.value.filter((x) => x.type !== "seen");
    if (canSend.value === false && others.length) return;
    setOutbox(others);
    submit({ type: "seen", id: ulid(), d, r });
  }, 2500);
}

export interface Receipt {
  state: "sent" | "delivered" | "read";
  read: string[];
  got: string[];
  not: string[];
}

/** Delivered and read for one of my stored messages: who has it, who has seen it. */
export function receiptOf(conv: string, m: Msg): Receipt | null {
  const uid = me.value?.uid;
  const c = convs.value[conv];
  if (!uid || !c || m.by !== uid || m.ai || !m.st) return null;
  const others = c.members.filter((u) => u !== uid);
  if (!others.length) return null;
  const rr = receipts.value;
  const read = others.filter((u) => (rr[u]?.r[conv] ?? 0) >= m.st);
  const got = others.filter((u) => !read.includes(u) && Math.max(rr[u]?.d[conv] ?? 0, rr[u]?.r[conv] ?? 0) >= m.st);
  const not = others.filter((u) => !read.includes(u) && !got.includes(u));
  return { state: read.length === others.length ? "read" : not.length === 0 ? "delivered" : "sent", read, got, not };
}

// ---- the store page --------------------------------------------------------

const seenReq = new Map<string, number>();
const posting = new Set<string>();

async function handle(req: Req, by: string, guest: boolean): Promise<string | undefined> {
  const db = DBX;
  if (!db) return;
  // Requests are resent until acknowledged; handle each id once a minute at most.
  const last = seenReq.get(req.id);
  if (last && Date.now() - last < 60_000 && req.type !== "post")
    return void reply(req.id, by);
  seenReq.set(req.id, Date.now());
  try {
    await touchPerson(db, by);
    const role = roleOf(by);
    if (role === "reader" && (req.type === "post" || req.type === "edit" || req.type === "react" || req.type === "conv" || req.type === "addm" || req.type === "claude"))
      throw "you're read-only here; ask an admin to make you a member";
    switch (req.type) {
      case "role": {
        if (role !== "admin") throw "only an admin can change levels";
        if (isOwnerUid(req.uid)) throw "the owner is always an admin";
        if (req.uid === by) throw "you can't change your own level";
        const ref = db.doc(`people/${req.uid}`);
        await queue.run(ref.path, async () => {
          if (!(await ref.get()).exists) throw "no such person";
          await ref.update({ role: req.role });
        });
        void appendAudit(db, { t: Date.now(), by, what: "role", of: req.uid, detail: req.role }).catch(() => {});
        break;
      }
      case "hello": {
        const self = cleanNick(req.name);
        if (!self) break;
        const ref = db.doc(`people/${by}`);
        await queue.run(ref.path, async () => {
          const s = await ref.get();
          if (s.exists && s.data()?.self !== self) await ref.update({ self });
        });
        break;
      }
      case "pic": {
        const pic = req.from === "off" ? "" : cleanPic(req.pic);
        if (req.from !== "off" && !pic) throw "that picture can't be shared";
        const ref = db.doc(`people/${by}`);
        await queue.run(ref.path, async () => {
          const s = await ref.get();
          if (!s.exists) throw "no such person";
          const v = s.data() ?? {};
          if (v.pic !== pic || v.picFrom !== req.from) await ref.update({ pic, picFrom: req.from });
        });
        break;
      }
      case "nick": {
        if (req.uid !== by && role !== "admin") throw "only an admin can rename other people";
        const nick = cleanNick(req.name);
        const ref = db.doc(`people/${req.uid}`);
        await queue.run(ref.path, async () => {
          if (!(await ref.get()).exists) throw "no such person";
          await ref.update({ nick });
        });
        if (req.uid !== by) void appendAudit(db, { t: Date.now(), by, what: "name", of: req.uid, detail: nick }).catch(() => {});
        break;
      }
      case "renconv": {
        const ref = db.doc(`conv/${req.conv}`);
        await queue.run(ref.path, async () => {
          const c = (await ref.get()).data() as Conv | undefined;
          if (!c) throw "no such chat";
          if (c.kind !== "group") throw "only a group can be renamed";
          if (role !== "admin" && (!c.members.includes(by) || role === "reader")) throw "only someone in the group, or an admin, can rename it";
          const name = req.name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
          if (!name || name === c.name) return;
          await ref.update({ name });
          void appendAudit(db, { t: Date.now(), by, what: "rename", conv: req.conv, detail: `${c.name.slice(0, 80)} to ${name}` }).catch(() => {});
        });
        break;
      }
      case "delconv": {
        const ref = db.doc(`conv/${req.conv}`);
        const c = (await ref.get()).data() as Conv | undefined;
        if (!c) break; // already gone
        if (c.kind !== "group") throw "only a group can be deleted";
        if (role !== "admin" && (c.createdBy !== by || role === "reader")) throw "only an admin, or whoever made the group, can delete it";
        let done = { buckets: 0, files: 0 };
        await queue.run(ref.path, async () => {
          done = await deleteGroupData(db, req.conv, P?.caps.assets);
        });
        void appendAudit(db, { t: Date.now(), by, what: "group", conv: req.conv, detail: `${c.name.slice(0, 80)} (${done.buckets} message sets, ${done.files} files)` }).catch(() => {});
        break;
      }
      case "key": {
        const ref = db.doc(`pk/${by}`);
        await queue.run(ref.path, async () => {
          const cur = ((await ref.get()).data()?.keys ?? {}) as Record<string, { pub: JsonWebKey; spub?: JsonWebKey; t: number }>;
          const spub = req.spub && isPubJwk(req.spub) ? { kty: "EC", crv: "P-256", x: req.spub.x, y: req.spub.y } : undefined;
          const had = cur[req.kid];
          if (had) {
            // A device from before signatures adds its signing key once; its encryption key stays.
            if (had.spub || !spub || had.pub.x !== req.pub.x || had.pub.y !== req.pub.y) return;
            await ref.set({ keys: { ...cur, [req.kid]: { ...had, spub } } });
            return;
          }
          const pub = { kty: "EC", crv: "P-256", x: req.pub.x, y: req.pub.y };
          // Newest devices first; the oldest drops off past the limit.
          const all = Object.entries({ ...cur, [req.kid]: { pub, ...(spub ? { spub } : {}), t: Date.now() } })
            .sort((a, b) => b[1].t - a[1].t)
            .slice(0, MAX_DEVICES);
          await ref.set({ keys: Object.fromEntries(all) });
        });
        break;
      }
      case "conv": {
        if (!req.members.includes(by)) throw "you must be a member";
        if (req.kind === "dm") {
          const others = [...new Set(req.members)];
          if (others.length !== 2) throw "a direct message has two people";
          const id = dmId(others[0]!, others[1]!);
          const ref = db.doc(`conv/${id}`);
          await queue.run(ref.path, async () => {
            if ((await ref.get()).exists) return;
            await ref.set({
              kind: "dm",
              name: "",
              members: others.sort(),
              createdBy: by,
              createdAt: Date.now(),
            });
          });
        } else {
          if (!req.name.trim()) throw "a group needs a name";
          if (!/^g_[a-z0-9]{6,20}$/.test(req.id)) throw "bad group id";
          const ref = db.doc(`conv/${req.id}`);
          await queue.run(ref.path, async () => {
            if ((await ref.get()).exists) return;
            await ref.set({
              kind: "group",
              name: req.name.trim(),
              members: [...new Set(req.members)],
              createdBy: by,
              createdAt: Date.now(),
              ...(req.claude ? { claude: true } : {}),
            });
          });
        }
        break;
      }
      case "gkey": {
        const c = (await db.doc(`conv/${req.conv}`).get()).data() as Conv | undefined;
        if (!c) throw "wait:conv";
        if (c.kind !== "group") throw "only a group has a group key";
        if (!c.members.includes(by)) throw "you're not in this group";
        // Sealed only for people in the group, so nobody who left can read new messages.
        for (const n of Object.keys(req.part.keys)) if (!c.members.includes(n.slice(0, n.lastIndexOf(".")))) throw "a group key may only be sealed for its members";
        const ref = db.doc(`gk/${req.conv}.${req.v}`);
        await queue.run(`gk/${req.conv}`, async () => {
          const cur = (await ref.get()).data() as { fp?: string; parts?: Sealed[] } | undefined;
          if (cur) {
            if (cur.fp !== req.fp) throw "stale-key";
            const parts = cur.parts ?? [];
            const have = new Set(parts.flatMap((p) => Object.keys(p.keys)));
            if (Object.keys(req.part.keys).every((n) => have.has(n))) return;
            if (parts.length >= 64) throw "this group key is sealed for too many devices; send a message to make a new one";
            await ref.update({ parts: [...parts, req.part] });
            return;
          }
          const all = await db.collection("gk").where("conv", "==", req.conv).get();
          const top = Math.max(0, ...all.docs.map((d) => Number(d.data()?.v ?? 0)));
          if (req.v !== top + 1) throw "stale-key";
          await ref.set({ conv: req.conv, v: req.v, fp: req.fp, by, t: Date.now(), parts: [req.part] });
        });
        break;
      }
      case "seen": {
        // Receipts only for chats this person is in, and only moving forward.
        const mine = (m: Record<string, number>) =>
          Object.fromEntries(Object.entries(m).filter(([c, t]) => convs.value[c]?.members.includes(by) && t <= Date.now() + 60_000));
        const d = mine(req.d);
        const r = mine(req.r);
        if (!Object.keys(d).length && !Object.keys(r).length) break;
        const ref = db.doc(`rr/${by}`);
        await queue.run(ref.path, async () => {
          const cur = (await ref.get()).data() as Partial<Receipts> | undefined;
          const keep = (old: unknown, add: Record<string, number>) => {
            const o = cleanSeen(old, 10_000) ?? {};
            let changed = false;
            for (const [c, t] of Object.entries(add))
              if ((o[c] ?? 0) < t) {
                o[c] = t;
                changed = true;
              }
            // Only chats that still exist, so the document doesn't grow forever.
            for (const c of Object.keys(o))
              if (!convs.value[c]) {
                delete o[c];
                changed = true;
              }
            return { o, changed };
          };
          const nd = keep(cur?.d, d);
          const nr = keep(cur?.r, r);
          if (cur && !nd.changed && !nr.changed) return;
          await ref.set({ d: nd.o, r: nr.o });
        });
        break;
      }
      case "claude": {
        const ref = db.doc(`conv/${req.conv}`);
        await queue.run(ref.path, async () => {
          const c = (await ref.get()).data() as Conv | undefined;
          if (!c) throw "no such chat";
          if (!c.members.includes(by)) throw "only someone in this chat can add or remove Claude";
          if (!!c.claude === req.on) return;
          await ref.update({ claude: req.on });
        });
        break;
      }
      case "rmm": {
        const ref = db.doc(`conv/${req.conv}`);
        await queue.run(ref.path, async () => {
          const c = (await ref.get()).data() as Conv | undefined;
          if (!c || c.kind !== "group") throw "no such group";
          if (role !== "admin" && (c.createdBy !== by || role === "reader")) throw "only an admin, or whoever made the group, can take people out";
          if (req.uid === by) throw "use Leave to leave a group yourself";
          if (!c.members.includes(req.uid)) return;
          await ref.update({ members: c.members.filter((u) => u !== req.uid) });
        });
        void appendAudit(db, { t: Date.now(), by, what: "remove", conv: req.conv, of: req.uid }).catch(() => {});
        break;
      }
      case "addm":
      case "leave": {
        const ref = db.doc(`conv/${req.conv}`);
        await queue.run(ref.path, async () => {
          const s = await ref.get();
          const c = s.data() as Conv | undefined;
          if (!c || c.kind !== "group") throw "no such group";
          if (!c.members.includes(by)) throw "you're not in this group";
          const members =
            req.type === "addm"
              ? [...new Set([...c.members, ...req.members])]
              : c.members.filter((u) => u !== by);
          await ref.update({ members });
        });
        break;
      }
      case "post": {
        const c = (await db.doc(`conv/${req.conv}`).get()).data() as
          Conv | undefined;
        if (!c) throw "no such conversation";
        if (!c.members.includes(by)) throw "you're not in this conversation";
        if (req.enc && c.kind !== "dm") throw "only direct messages are encrypted this way";
        if (req.genc) {
          if (c.kind !== "group") throw "only group messages use a group key";
          await checkGroupKey(db, req.conv, req.genc.v, req.genc.fp);
        }
        if (mentioned(req.text).some((u) => (u === "all" ? c.kind !== "group" : !c.members.includes(u))))
          throw "you mentioned someone who isn't in this conversation";
        if (
          Object.values(buckets.value).some(
            (b) => b.conv === req.conv && b.msgs[req.id],
          )
        )
          break; // already stored
        const msg: Msg = { by, t: req.t, st: Date.now(), text: req.text };
        if (req.enc) msg.enc = req.enc;
        if (req.genc) msg.genc = req.genc;
        if (req.thr) msg.thr = req.thr;
        if (req.ai) msg.ai = true;
        const card = req.card ? cleanCard(req.card) : null;
        if (card) msg.card = card;
        if (req.file) {
          // Only the stored file record is trusted, and only its uploader may post it.
          const f = (await db.doc(`f/${req.file.id}`).get()).data() as (FileRef & { by: string; conv: string }) | undefined;
          if (!f || f.by !== by || f.conv !== req.conv) throw "file not found";
          msg.file = { id: req.file.id, name: f.name, mime: f.mime, size: f.size, parts: f.parts, ...(f.asset ? { asset: f.asset } : {}), ...(f.wrap === "b64" ? { wrap: "b64" as const } : {}) };
        }
        if (posting.has(req.id)) return;
        posting.add(req.id);
        try {
          await appendMsg(db, req.conv, req.id, msg);
        } finally {
          setTimeout(() => posting.delete(req.id), 30_000);
        }
        break;
      }
      case "react": {
        const c = (await db.doc(`conv/${req.conv}`).get()).data() as Conv | undefined;
        if (!c || !c.members.includes(by)) throw "you're not in this conversation";
        const ref = db.doc(`b/${bucketDocId(req.conv, req.wk, req.n)}`);
        await queue.run(ref.path, async () => {
          const b = (await ref.get()).data() as Bucket | undefined;
          const m = b?.msgs[req.msg];
          if (!b || !m || m.del) throw "message not found";
          const cur = (m.rx?.[req.emoji] ?? []).filter((u) => u !== by);
          const list = req.on ? [...cur, by] : cur;
          const rx = { ...(m.rx ?? {}) };
          if (list.length) rx[req.emoji] = list;
          else delete rx[req.emoji];
          await ref.set({
            ...b,
            msgs: { ...b.msgs, [req.msg]: { ...m, rx } },
          } as unknown as Record<string, unknown>);
        });
        break;
      }
      case "edit":
      case "del": {
        const ref = db.doc(`b/${bucketDocId(req.conv, req.wk, req.n)}`);
        await queue.run(ref.path, async () => {
          const b = (await ref.get()).data() as Bucket | undefined;
          const m = b?.msgs[req.msg];
          if (!b || !m) throw "message not found";
          const moderating = m.by !== by && req.type === "del" && roleOf(by) === "admin";
          if (m.by !== by && !moderating) throw "you can only change your own messages";
          if (req.type === "edit" && (!!m.enc !== !!req.enc || !!m.genc !== !!req.genc)) throw "an encrypted message can only be edited encrypted";
          if (req.type === "edit" && req.genc) await checkGroupKey(db, req.conv, req.genc.v, req.genc.fp);
          let next: Msg;
          if (req.type === "del") {
            next = { ...m, text: "", del: true };
            delete next.enc;
            delete next.genc;
            delete next.card;
            delete next.file;
            if (moderating) next.mod = by;
          } else
            next = req.genc
              ? { ...m, text: "", genc: req.genc, ed: Date.now() }
              : req.enc
                ? { ...m, text: "", enc: req.enc, ed: Date.now() }
                : { ...m, text: req.text, ed: Date.now() };
          await ref.set({
            ...b,
            msgs: { ...b.msgs, [req.msg]: next },
          } as unknown as Record<string, unknown>);
          if (moderating) void appendAudit(db, { t: Date.now(), by, what: "delete", conv: req.conv, msg: req.msg, of: m.by }).catch(() => {});
        });
        break;
      }
    }
    reply(req.id, by);
    // Receipts are many and small: pages pick them up live or on their next look, without a re-read hint.
    if (req.type !== "hello" && req.type !== "seen")
      void ROOM?.emit("post", { chg: req.type }).catch(() => {});
  } catch (e) {
    const err =
      typeof e === "string"
        ? e
        : ((e as { code?: string })?.code ?? "could not save");
    // Not done: a resend must be looked at again, not answered as done.
    seenReq.delete(req.id);
    reply(req.id, by, err);
    return err;
  }
  void guest;
  return undefined;
}

/** Store page: a group message must name a stored key version, with its fingerprint. */
async function checkGroupKey(db: DB, conv: string, v: number, fp: string) {
  const known = groupKeys.value[conv]?.[v];
  if (known?.fp === fp) return;
  const d = (await db.doc(`gk/${conv}.${v}`).get()).data() as { fp?: string } | undefined;
  if (!d) throw "wait:key";
  if (d.fp !== fp) throw "rekey";
}

/** Run a request as `by` on this store page; throws the refusal, if any. */
export async function handleAs(req: Req, by: string): Promise<void> {
  const err = await handle(req, by, false);
  if (err) throw err;
}

function reply(id: string, to: string, err?: string) {
  if (to === me.value?.uid) return ack(id, err);
  void ROOM?.emit("ack", err ? { id, to, err } : { id, to }).catch(() => {});
}

const touched = new Map<string, number>();
async function touchPerson(db: DB, uid: string) {
  const last = touched.get(uid) ?? 0;
  if (Date.now() - last < 10 * 60_000 && people.value[uid]) return;
  touched.set(uid, Date.now());
  const ref = db.doc(`people/${uid}`);
  await queue.run(ref.path, async () => {
    const s = await ref.get();
    const prev = s.data() as Partial<Person> | undefined;
    const next: Record<string, unknown> = {
      joinedAt: prev?.joinedAt ?? Date.now(),
      lastSeenAt: Date.now(),
    };
    if (isRole(prev?.role)) next.role = prev.role;
    if (cleanNick(prev?.nick)) next.nick = cleanNick(prev?.nick);
    if (cleanNick(prev?.self)) next.self = cleanNick(prev?.self);
    if (cleanPic(prev?.pic)) next.pic = cleanPic(prev?.pic);
    if (isPicFrom(prev?.picFrom)) next.picFrom = prev.picFrom;
    if (prev?.owner || (uid === me.value?.uid && me.value?.isOwner)) next.owner = true;
    await ref.set(next);
  });
}

async function appendMsg(db: DB, conv: string, id: string, msg: Msg) {
  const wk = isoWeek(msg.st);
  for (let n = 1; n < 50; n++) {
    const path = `b/${bucketDocId(conv, wk, n)}`;
    let done = false;
    await queue.run(path, async () => {
      const ref = db.doc(path);
      const s = await ref.get();
      const b = (s.data() as Bucket | undefined) ?? { conv, wk, n, msgs: {} };
      if (b.msgs[id]) {
        done = true;
        return;
      }
      const next = { ...b, msgs: { ...b.msgs, [id]: msg } };
      if (new TextEncoder().encode(JSON.stringify(next)).length > OVERFLOW_AT)
        return;
      await ref.set(next as unknown as Record<string, unknown>);
      done = true;
    });
    if (done) return;
  }
  throw "conversation is full this week";
}

// ---- posts from Claude (inbox) ----------------------------------------------

const inboxBusy = new Set<string>();

/**
 * The store page turns `inbox/<id>` documents, written from Claude with the
 * artifact database tool, into ordinary messages marked "via Claude". Only
 * owners and Editors can write there; the poster must be an app admin and a
 * member of the conversation.
 */
function takeInbox(db: DB, s: QuerySnap) {
  if (!isLeader.value) return;
  for (const d of s.docs) {
    if (inboxBusy.has(d.id)) continue;
    inboxBusy.add(d.id);
    void takeOne(db, d.id, d.data() ?? {}).finally(() => setTimeout(() => inboxBusy.delete(d.id), 30_000));
  }
}

async function takeOne(db: DB, docId: string, v: Record<string, unknown>) {
  const ref = db.doc(`inbox/${docId}`);
  const drop = () => ref.delete().catch(() => {});
  const by = typeof v.by === "string" ? v.by : "";
  const convId = typeof v.conv === "string" ? v.conv : "";
  const conv = convs.value[convId];
  const at0 = typeof v.at === "number" ? v.at : 0;
  // A chat created together with the share may not have reached this page yet: wait for it a while.
  if (!conv && convId && Date.now() - at0 < 10 * 60_000) {
    setTimeout(() => void takeOne(db, docId, v), 5000);
    return;
  }
  if (!by || roleOf(by) !== "admin" || !conv?.members.includes(by)) return drop();
  const card = v.url ? cleanCard({ url: v.url, kind: v.kind, title: v.title ?? "", desc: v.desc ?? "" }) : null;
  const text = typeof v.note === "string" ? v.note.trim().slice(0, 1000) : "";
  if (!card && !text) return drop();
  const id = `ib-${docId}`.slice(0, 120);
  if (!/^[A-Za-z0-9_\-.:@+~]{1,120}$/.test(id)) return drop();
  const at = typeof v.at === "number" && v.at > 0 ? v.at : Date.now();
  const msg: Msg = { by, t: Math.min(at, Date.now()), st: Date.now(), text, via: "claude" };
  const enc = conv.kind === "dm" && missingKeys(conv.members).length === 0 ? await sealFor(conv.members, { text, ...(card ? { card } : {}) }).catch(() => null) : null;
  if (enc) {
    msg.text = "";
    msg.enc = enc;
  } else if (card) msg.card = card;
  try {
    await appendMsg(db, conv.id, id, msg);
    await drop();
    void ROOM?.emit("post", { chg: "inbox" }).catch(() => {});
  } catch {
    /* try again on the next snapshot */
  }
}

// ---- notifications ---------------------------------------------------------

/** Browser notifications, where the page's frame allows them (the desktop app's own are used first). */
function browserNotify(): boolean {
  try {
    return typeof Notification === "function" && window.isSecureContext && !P?.caps.desktop?.notification;
  } catch {
    return false;
  }
}

async function initNotifications() {
  const d = P?.caps.desktop;
  if (!d?.notification) {
    if (browserNotify()) notifyState.value = Notification.permission === "granted" ? "granted" : Notification.permission === "denied" ? "denied" : "ask";
    return;
  }
  const s = await d.permissions?.state("notifications").catch(() => "prompt");
  notifyState.value =
    s === "granted" ? "granted" : s === "denied" ? "denied" : "ask";
}

export async function enableNotifications() {
  const d = P?.caps.desktop;
  if (!d?.notification) {
    if (!browserNotify()) return;
    try {
      const r = await Notification.requestPermission();
      notifyState.value = r === "granted" ? "granted" : r === "denied" ? "denied" : "ask";
      if (r !== "granted") notice.value = "This browser didn't allow notifications here. The Claude desktop app shows them: install RoomTalk as an app.";
    } catch {
      notifyState.value = "denied";
    }
    return;
  }
  try {
    await d.notification.show({
      body: "Notifications are on for RoomTalk.",
    });
    notifyState.value = "granted";
  } catch {
    notifyState.value = "denied";
  }
}

/** Called for each new message from someone else, with its text opened; true: handled, skip the usual notification. */
export const newMsgHooks: ((conv: string, m: Msg, text: string) => boolean)[] = [];

/** Called when a new message notifies (passed mute, mentions-only and quiet hours): message sounds. */
export const notifiedHooks: ((conv: string, mention: boolean) => void)[] = [];

/** Whether this page is away (hidden or not focused). */
export function isAway(): boolean {
  return document.hidden || !document.hasFocus();
}

/** Show a system notification (Claude desktop app only). False when there is none. */
export async function systemNotify(body: string): Promise<boolean> {
  const d = P?.caps.desktop;
  if (notifyState.value !== "granted") return false;
  if (d?.notification)
    try {
      await d.notification.show({ body: body.slice(0, 300) });
      return true;
    } catch {
      return false;
    }
  // A browser tab that lets this page notify (most frames don't).
  try {
    if (typeof Notification === "function" && Notification.permission === "granted") {
      new Notification("RoomTalk", { body: body.slice(0, 300), tag: "roomtalk" });
      return true;
    }
  } catch {
    /* not allowed in this frame */
  }
  return false;
}

let trayCall: { label: string; href: string } | null = null;
/** Put a "join the call" item on the tray icon (desktop app only); null takes it off. */
export function setTrayCall(item: { label: string; href: string } | null) {
  trayCall = item;
  updateTray();
}

let trayIconUrl = "";
function trayIcon(): string {
  if (trayIconUrl) return trayIconUrl;
  try {
    const cv = document.createElement("canvas");
    cv.width = cv.height = 32;
    const g = cv.getContext("2d")!;
    g.fillStyle = "#2f6f8f";
    g.beginPath();
    g.arc(16, 16, 14, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.moveTo(16, 7);
    g.lineTo(25, 16);
    g.lineTo(16, 25);
    g.lineTo(7, 16);
    g.closePath();
    g.fill();
    trayIconUrl = cv.toDataURL("image/png");
  } catch {
    trayIconUrl = "";
  }
  return trayIconUrl;
}

/** Messages already announced (heard live first, then stored): each notifies once. */
const announced = new Set<string>();

function announceNew(
  prev: Record<string, Bucket>,
  next: Record<string, Bucket>,
) {
  const uid = me.value?.uid;
  if (!uid) return;
  const fresh: { conv: string; id: string; m: Msg }[] = [];
  for (const [id, b] of Object.entries(next)) {
    const old = prev[id]?.msgs ?? {};
    for (const [mid, m] of Object.entries(b.msgs)) {
      if (old[mid] || m.by === uid || m.del || m.st < bootAt) continue;
      if (!convs.value[b.conv]?.members.includes(uid)) continue;
      fresh.push({ conv: b.conv, id: mid, m });
    }
  }
  if (fresh.length === 0) return;
  queueMicrotask(updateTray);
  for (const f of fresh.slice(-5)) announceOne(f.conv, f.id, f.m);
}

/** A message heard live from its sender, before (or without) a store page saving it. */
function announceLive(id: string) {
  const l = live.value[id];
  if (!l || l.by === me.value?.uid) return;
  const m: Msg = { by: l.by, t: l.t, st: Date.now(), text: l.text, ...(l.enc ? { enc: l.enc } : {}), ...(l.genc ? { genc: l.genc } : {}), ...(l.thr ? { thr: l.thr } : {}), ...(l.ai ? { ai: true as const } : {}) };
  announceOne(l.conv, id, m);
}

function announceOne(conv: string, id: string, m: Msg) {
  if (announced.has(id)) return;
  announced.add(id);
  if (announced.size > 2000) announced.delete(announced.values().next().value!);
  const away = document.hidden || !document.hasFocus();
  const now = new Date();
  void (async () => {
    const text = m.enc ? ((await openNow(id, m.enc, m.ed))?.text ?? "") : m.genc ? ((await openGroupNow(conv, id, m.genc))?.text ?? "") : m.text;
    // A hook (incoming calls) may take the message over and notify in its own way.
    if (newMsgHooks.some((h) => h(conv, m, text))) return;
    if (!away && conv === current.value) return;
    const c = convs.value[conv];
    const mention = mentionsMe(m, conv);
    if (!c || !shouldNotify(notifyPrefs.value, conv, c.kind, mention, now)) return;
    const where = c.kind === "group" ? ` in ${c.name}` : "";
    const what = mention ? " mentioned you" : "";
    const body = text ? plainText(text).slice(0, 200) : m.enc || m.genc ? "New encrypted message" : m.file ? m.file.name : "";
    const line = `${nameOf(m.by)}${what}${where}: ${body}`;
    for (const h of notifiedHooks) h(conv, mention);
    if (away && (await systemNotify(line))) return;
    if (!away) toast.value = { conv, text: line, at: Date.now() };
  })().catch(() => {});
}

export function updateTray() {
  const d = P?.caps.desktop;
  if (!d?.tray) return;
  const n = badgeUnread.value;
  const icon = trayIcon();
  const call = trayCall;
  const show = () => void d.window?.show().catch(() => {});
  void d.tray
    .set({
      ...(icon ? { icon, iconIsTemplate: false } : {}),
      title: n > 0 ? String(n) : "",
      toolTip: call ? call.label : n > 0 ? `RoomTalk: ${n} unread` : "RoomTalk",
      ...(call ? { menu: [{ label: call.label, href: call.href }, { label: "Open RoomTalk", click: show }] } : { click: show }),
    })
    .catch(() => {});
}

export function dictation() {
  return P?.caps.dictation ?? null;
}
/** Reading aloud in a Claude voice, where this view has it. */
export function tts() {
  return P?.caps.tts ?? null;
}

export function installState() {
  return P?.caps.desktop?.install.state() ?? Promise.resolve("unavailable");
}
export function install() {
  return P?.caps.desktop?.install.request() ?? Promise.resolve("unavailable");
}

export function dmIdWith(other: string): string {
  return dmId(me.value?.uid ?? "", other);
}
