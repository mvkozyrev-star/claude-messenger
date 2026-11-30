// File sharing.
//
// Where it can, the store page keeps a file's bytes in Claude's file storage
// for the artifact (assets, up to 20 MiB a file), not in the database. A type
// assets don't take as is goes in as base64 text. Assets may not be served to
// people from outside the owner's organization, so by default a chat with
// such a guest in it keeps its files in the database as before: `f/<id>` (the
// record) plus `fc/<id>.<k>` documents of base64, each under the 256 KiB
// document limit. An admin can change that (Admin, Files). The record is the
// same either way; with an asset it names the asset id and has no pieces.
//
// A store page (owner or Editor) writes a picked file itself. Anyone else
// hands it to the store page in pieces through presence (the one channel a
// Commenter can send on): their presence carries `up` with one piece, and
// the store page answers in its own presence with `rx[<id>]`, the number of
// pieces it holds. When all are in, the store page saves the file and posts
// the message on the sender's behalf.

import { signal } from "@preact/signals";
import type { AssetsCap, DB, Peer } from "../platform/runtime";
import { ulid } from "../domain/ids";
import { MAX_FILE, isId, type FileRef } from "./model";
import * as S from "./store";

const DOC_RAW = 180_000; // raw bytes per fc document (240 KB of base64)
const PIECE_RAW = 1_500; // raw bytes per presence piece (2 KB of base64)
const PIECE_ROOM = 2_400; // raw bytes per room message (3.2 KB of base64; 4 KiB cap)
export const MAX_RELAYED = 5 * 1024 * 1024; // via presence, about 15-30 KB/s

export interface Upload {
  id: string;
  conv: string;
  name: string;
  size: number;
  done: number; // bytes handed over
  err?: string;
  waiting?: boolean;
}
export const uploads = signal<Record<string, Upload>>({});

function setUpload(u: Upload | null, id: string) {
  const { [id]: _drop, ...rest } = uploads.value;
  uploads.value = u ? { ...rest, [id]: u } : rest;
}

// ---- base64 --------------------------------------------------------------

function toB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function cleanName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const n = name.replace(/[\u0000-\u001f\u007f/\\]/g, "_").trim().slice(-120);
  return n || "file";
}

// ---- where files go -----------------------------------------------------------

/** auto: assets unless someone in the chat is a guest from outside; assets: always; db: never. */
export type FileMode = "auto" | "assets" | "db";
export const fileMode = signal<FileMode>("auto");
export function readFileMode(v: unknown) {
  const m = (v as { mode?: unknown } | undefined)?.mode;
  fileMode.value = m === "assets" || m === "db" ? m : "auto";
}

/** Admins with a store page set where files go; everyone reads it (meta/files). */
export async function setFileMode(mode: FileMode): Promise<string> {
  const db = S.database();
  if (!db || !S.me.value?.canStore) return "Only the owner or an Editor can change this.";
  try {
    await db.doc("meta/files").set({ mode, by: S.me.value.uid, at: Date.now() });
    fileMode.value = mode;
    return "";
  } catch (e) {
    return `Couldn't save (${(e as { code?: string })?.code ?? "error"}).`;
  }
}
const watchT = setInterval(() => {
  const db = S.database();
  if (!db) return;
  clearInterval(watchT);
  db.doc("meta/files").onSnapshot((s) => readFileMode(s.data()), () => {});
}, 500);

/** How full Claude's file storage is for this artifact, for the admin page. */
export async function assetUsage(): Promise<{ files: number; bytes: number; maxFiles: number; maxBytes: number } | null> {
  const a = S.platform()?.caps.assets;
  if (!a) return null;
  try {
    return (await a.list()).usage;
  } catch {
    return null;
  }
}

/** Types Claude's file storage takes and serves as they are, by file name extension. */
const ASSET_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  mp4: "video/mp4",
  webm: "video/webm",
  pdf: "application/pdf",
  woff2: "font/woff2",
  woff: "font/woff",
  ttf: "font/ttf",
  otf: "font/otf",
  csv: "text/csv",
  md: "text/markdown",
  json: "application/json",
  txt: "text/plain",
};
/** Base64 text is a third bigger, and an asset holds 20 MiB. */
const MAX_WRAPPED = 15 * 1024 * 1024;

export function assetTypeOf(name: string, mime: string): string | null {
  const ext = (name.match(/\.([A-Za-z0-9]+)$/)?.[1] ?? "").toLowerCase();
  const t = ASSET_TYPES[ext];
  // The browser's type must agree with the name, or the bytes go in wrapped.
  return t && (mime === t || mime === "" || (t === "image/jpeg" && mime === "image/jpg")) ? t : null;
}

/** Should this chat's files go to assets? */
export function assetsFor(conv: string): boolean {
  if (fileMode.value === "db") return false;
  if (fileMode.value === "assets") return true;
  const c = S.convs.value[conv];
  return !!c && c.members.every((u) => S.names.value[u] && !S.names.value[u]!.guest);
}

async function storeAsset(assets: AssetsCap, name: string, mime: string, bytes: Uint8Array): Promise<{ asset: string; wrap?: "b64" } | null> {
  const t = assetTypeOf(name, mime);
  if (!t && bytes.length > MAX_WRAPPED) return null;
  const blob = t ? new Blob([bytes as BlobPart], { type: t }) : new Blob([toB64(bytes)], { type: "text/plain" });
  try {
    const r = await assets.upload(blob, { type: t ?? "text/plain" });
    return t ? { asset: r.id } : { asset: r.id, wrap: "b64" };
  } catch {
    // Full, a type refused here, or not granted: the database takes it instead.
    return null;
  }
}

// ---- storing (store pages only) ------------------------------------------

async function storeBytes(db: DB, id: string, by: string, conv: string, name: string, mime: string, bytes: Uint8Array): Promise<FileRef> {
  const assets = S.platform()?.caps.assets;
  const put = assets && assetsFor(conv) ? await storeAsset(assets, name, mime, bytes) : null;
  if (put) {
    const ref: FileRef = { id, name, mime: mime.slice(0, 100) || "application/octet-stream", size: bytes.length, parts: 0, ...put };
    await db.doc(`f/${id}`).set({ ...ref, by, conv, t: Date.now() });
    return ref;
  }
  const parts = Math.max(1, Math.ceil(bytes.length / DOC_RAW));
  for (let k = 0; k < parts; k++) await db.doc(`fc/${id}.${k}`).set({ d: toB64(bytes.subarray(k * DOC_RAW, (k + 1) * DOC_RAW)) });
  const ref: FileRef = { id, name, mime: mime.slice(0, 100) || "application/octet-stream", size: bytes.length, parts };
  await db.doc(`f/${id}`).set({ ...ref, by, conv, t: Date.now() });
  return ref;
}

/** Share a file in a conversation. */
export async function sendFile(conv: string, file: File): Promise<void> {
  const me = S.me.value;
  if (!me) return;
  const id = ulid();
  const name = cleanName(file.name);
  const limit = me.canStore ? MAX_FILE : MAX_RELAYED;
  if (file.size > limit) {
    setUpload({ id, conv, name, size: file.size, done: 0, err: `Too big: the limit is ${fmtSize(limit)}${me.canStore ? "" : " for files sent through the owner's page"}.` }, id);
    return;
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  setUpload({ id, conv, name, size: bytes.length, done: 0 }, id);
  if (me.canStore) {
    const db = S.database();
    if (!db) return;
    try {
      const ref = await storeBytes(db, id, me.uid, conv, name, file.type, bytes);
      setUpload({ id, conv, name, size: bytes.length, done: bytes.length }, id);
      S.submit({ type: "post", id, conv, text: "", t: Date.now(), file: ref });
      setTimeout(() => setUpload(null, id), 1500);
    } catch (e) {
      setUpload({ id, conv, name, size: bytes.length, done: 0, err: `Couldn't save (${(e as { code?: string })?.code ?? "error"}).` }, id);
    }
    return;
  }
  queueRelayed({ id, conv, name, mime: file.type, bytes });
}

export function dismissUpload(id: string) {
  setUpload(null, id);
  if (sending?.id === id) nextRelayed();
}

// ---- sending through presence (everyone without a store page) ------------

interface Outgoing {
  id: string;
  conv: string;
  name: string;
  mime: string;
  bytes: Uint8Array;
  ps: number; // piece size
  n: number;
  /** Pieces the store page holds (from its presence). */
  acked: number;
  /** Next piece to emit (room path only). */
  next: number;
  lastProgress: number;
}
const waiting: Outgoing[] = [];
let sending: Outgoing | null = null;
let pump: ReturnType<typeof setInterval> | null = null;

function queueRelayed(o: { id: string; conv: string; name: string; mime: string; bytes: Uint8Array }) {
  // People who may send room messages use them (bigger pieces, several in
  // flight); Commenters and Viewers carry one piece at a time in presence.
  const ps = S.canSend.value === true ? PIECE_ROOM : PIECE_RAW;
  waiting.push({ ...o, ps, n: Math.max(1, Math.ceil(o.bytes.length / ps)), acked: 0, next: 0, lastProgress: Date.now() });
  if (!sending) nextRelayed();
}

function nextRelayed() {
  sending = waiting.shift() ?? null;
  if (pump) clearInterval(pump);
  pump = null;
  if (sending?.ps === PIECE_ROOM) pump = setInterval(emitSome, 250);
  showPiece();
}

function piece(o: Outgoing, i: number) {
  return { f: o.id, c: o.conv, nm: o.name, mt: o.mime.slice(0, 100), sz: o.bytes.length, ps: o.ps, n: o.n, i, d: toB64(o.bytes.subarray(i * o.ps, (i + 1) * o.ps)) };
}

function showPiece() {
  const o = sending;
  const up = o && o.ps === PIECE_RAW ? piece(o, o.acked) : null;
  S.presenceExtra.value = { ...S.presenceExtra.value, up };
  S.setPresence();
}

const WINDOW = 12;
function emitSome() {
  const o = sending;
  const room = S.platform()?.caps.room;
  if (!o || !room || !S.relayOnline.value) return;
  // No progress for 3 s: something dropped, go again from what's held.
  if (Date.now() - o.lastProgress > 3000) {
    o.next = o.acked;
    o.lastProgress = Date.now();
  }
  // Three per tick keeps about 12 a second, under the room's shared rate,
  // and still moves when a hidden tab slows timers to once a second.
  for (let k = 0; k < 3 && o.next < o.n && o.next < o.acked + WINDOW; k++) {
    void room.emit("post", { up: piece(o, o.next) }).catch(() => {});
    o.next++;
  }
}

function senderHook(ps: readonly Peer[]) {
  const o = sending;
  if (!o) return;
  let got: number | string | undefined;
  for (const p of ps) {
    if (p.sameTab || p.presence.relay !== true) continue;
    const rx = p.presence.rx as Record<string, unknown> | undefined;
    const v = rx?.[o.id];
    if (typeof v === "number" || typeof v === "string") got = v;
  }
  const u = uploads.value[o.id];
  if (!u) return;
  if (typeof got === "string") {
    setUpload({ ...u, err: got }, o.id);
    nextRelayed();
    return;
  }
  const relay = ps.some((p) => !p.sameTab && p.presence.relay === true);
  if (got === undefined) {
    if (u.waiting !== !relay) setUpload({ ...u, waiting: !relay }, o.id);
    return;
  }
  if (got >= o.n) {
    setUpload({ ...u, done: o.bytes.length, waiting: false }, o.id);
    setTimeout(() => setUpload(null, o.id), 1500);
    nextRelayed();
    return;
  }
  if (got > o.acked) {
    o.acked = got;
    o.lastProgress = Date.now();
    if (o.next < o.acked) o.next = o.acked;
    setUpload({ ...u, done: Math.min(o.bytes.length, o.acked * o.ps), waiting: false }, o.id);
    if (o.ps === PIECE_RAW) showPiece();
  }
}

// ---- receiving (the leading store page) ----------------------------------

interface Incoming {
  by: string;
  conv: string;
  name: string;
  mime: string;
  size: number;
  ps: number;
  n: number;
  pieces: (Uint8Array | undefined)[];
  have: number; // contiguous pieces held
  saving: boolean;
}
const incoming = new Map<string, Incoming>();
const rx: Record<string, number | string> = {};

function publishRx() {
  // Keep the newest few in presence (4 KiB budget).
  const keys = Object.keys(rx).sort().slice(-12);
  S.presenceExtra.value = { ...S.presenceExtra.value, rx: Object.fromEntries(keys.map((k) => [k, rx[k]!])) };
  S.setPresence();
}

function refuse(id: string, why: string) {
  rx[id] = why;
  incoming.delete(id);
  publishRx();
}

/** Take one piece from `by`. True when the held count moved. */
function takePiece(by: string, up: Record<string, unknown>): boolean {
  const id = up.f;
  if (!isId(id) || typeof rx[id] === "string") return false;
  let st = incoming.get(id);
  if (!st) {
    if (rx[id] !== undefined) return false; // finished already
    const conv = S.convs.value[String(up.c)];
    const size = Number(up.sz);
    const ps = Number(up.ps ?? PIECE_RAW);
    const n = Number(up.n);
    if (!conv || !conv.members.includes(by)) {
      refuse(id, "You're not in this conversation.");
      return false;
    }
    if (S.roleOf(by) === "reader") {
      refuse(id, "You're read-only here; ask an admin to make you a member.");
      return false;
    }
    if ((ps !== PIECE_RAW && ps !== PIECE_ROOM) || !(size >= 0 && size <= MAX_RELAYED) || n !== Math.max(1, Math.ceil(size / ps))) {
      refuse(id, `Too big: the limit is ${fmtSize(MAX_RELAYED)}.`);
      return false;
    }
    st = { by, conv: conv.id, name: cleanName(String(up.nm ?? "")), mime: String(up.mt ?? ""), size, ps, n, pieces: [], have: 0, saving: false };
    incoming.set(id, st);
  }
  const i = up.i;
  if (st.by !== by || st.saving || typeof i !== "number" || !Number.isInteger(i) || i < 0 || i >= st.n || st.pieces[i] || typeof up.d !== "string") return false;
  let bytes: Uint8Array;
  try {
    bytes = fromB64(up.d);
  } catch {
    return false;
  }
  if (bytes.length > st.ps) return false;
  st.pieces[i] = bytes;
  const before = st.have;
  while (st.have < st.n && st.pieces[st.have]) st.have++;
  if (st.have === before) return false;
  rx[id] = Math.min(st.have, st.n - 1);
  if (st.have === st.n) void finish(id, st);
  return true;
}

function storeHook(ps: readonly Peer[]) {
  if (!S.isLeader.value) return;
  let changed = false;
  for (const p of ps) {
    if (p.sameTab || !p.by) continue;
    const up = p.presence.up as Record<string, unknown> | null | undefined;
    if (up && typeof up === "object" && takePiece(p.by, up)) changed = true;
  }
  if (changed) publishRx();
}

/** Pieces sent as room messages (people at "Can interact" and above). */
function onRoomPiece(by: string | null, sameTab: boolean, data: unknown) {
  if (sameTab || !by || !S.isLeader.value) return;
  const up = (data as { up?: unknown } | undefined)?.up;
  if (up && typeof up === "object" && takePiece(by, up as Record<string, unknown>)) publishRx();
}

async function finish(id: string, st: Incoming) {
  st.saving = true;
  const db = S.database();
  if (!db) return;
  const bytes = new Uint8Array(st.size);
  let o = 0;
  for (const p of st.pieces) {
    if (!p || o + p.length > st.size) return refuse(id, "The file arrived damaged. Try again.");
    bytes.set(p, o);
    o += p.length;
  }
  if (o !== st.size) return refuse(id, "The file arrived damaged. Try again.");
  try {
    const ref = await storeBytes(db, id, st.by, st.conv, st.name, st.mime, bytes);
    await S.handleAs({ type: "post", id, conv: st.conv, text: "", t: Date.now(), file: ref }, st.by);
    rx[id] = st.n;
    incoming.delete(id);
    publishRx();
  } catch (e) {
    refuse(id, `Couldn't save (${typeof e === "string" ? e : ((e as { code?: string })?.code ?? "error")}).`);
  }
}

S.peerHooks.push(senderHook, storeHook);
S.roomHooks.push(onRoomPiece);


// ---- reading -------------------------------------------------------------

const cache = new Map<string, Promise<Blob>>();

/** The file's bytes as a Blob, read from the database. */
export function loadFile(f: FileRef): Promise<Blob> {
  let p = cache.get(f.id);
  if (!p) {
    p = (async () => {
      if (f.asset) {
        if (!/^[A-Za-z0-9_-]{8,64}$/.test(f.asset)) throw new Error("bad asset id");
        const r = await fetch(`/_blob/${f.asset}`, { credentials: "include" });
        if (!r.ok) throw new Error(`asset ${r.status}`);
        if (f.wrap === "b64") return new Blob([fromB64((await r.text()).trim()) as BlobPart], { type: safeMime(f.mime) });
        return new Blob([await r.arrayBuffer()], { type: safeMime(f.mime) });
      }
      const db = S.database();
      if (!db) throw new Error("no database");
      const parts: Uint8Array[] = [];
      for (let k = 0; k < f.parts; k++) {
        const s = await db.doc(`fc/${f.id}.${k}`).get();
        const d = (s.data() as { d?: string } | undefined)?.d;
        if (typeof d !== "string") throw new Error("missing part");
        parts.push(fromB64(d));
      }
      return new Blob(parts as BlobPart[], { type: safeMime(f.mime) });
    })();
    cache.set(f.id, p);
    p.catch(() => cache.delete(f.id));
  }
  return p;
}

/** Only plain image types are shown inline; everything else is a download. */
export function isPreviewable(f: FileRef): boolean {
  return /^image\/(png|jpeg|gif|webp)$/.test(f.mime) && f.size <= 8 * 1024 * 1024;
}
function safeMime(m: string): string {
  return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(m) ? m : "application/octet-stream";
}

const ALLOWED = new Set("gif png jpg jpeg webp mp4 webm mov txt json md docx pptx epub csv ttf html svg pdf xlsx zip fig".split(" "));

/** Offer the file to save. Types the platform won't save directly go inside a .zip. */
export async function download(f: FileRef): Promise<string> {
  const dl = S.platform()?.caps.downloads;
  if (!dl) return "Saving files isn't available in this view.";
  const blob = await loadFile(f);
  const ext = (f.name.match(/\.([A-Za-z0-9]+)$/)?.[1] ?? "").toLowerCase();
  try {
    if (ALLOWED.has(ext)) await dl.save({ filename: f.name, data: blob });
    else await dl.save({ filename: `${f.name}.zip`, data: await zipOne(f.name, new Uint8Array(await blob.arrayBuffer())) });
    return "";
  } catch (e) {
    const code = (e as { code?: string })?.code;
    return code === "declined" ? "" : `Couldn't save (${code ?? "error"}).`;
  }
}

export function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// ---- a one-file zip (stored, no compression) -------------------------------

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export async function zipOne(name: string, data: Uint8Array): Promise<Blob> {
  const fn = new TextEncoder().encode(name);
  const crc = crc32(data);
  const local = new DataView(new ArrayBuffer(30));
  local.setUint32(0, 0x04034b50, true);
  local.setUint16(4, 20, true);
  local.setUint16(6, 0x0800, true); // UTF-8 names
  local.setUint32(14, crc, true);
  local.setUint32(18, data.length, true);
  local.setUint32(22, data.length, true);
  local.setUint16(26, fn.length, true);
  const central = new DataView(new ArrayBuffer(46));
  central.setUint32(0, 0x02014b50, true);
  central.setUint16(4, 20, true);
  central.setUint16(6, 20, true);
  central.setUint16(8, 0x0800, true);
  central.setUint32(16, crc, true);
  central.setUint32(20, data.length, true);
  central.setUint32(24, data.length, true);
  central.setUint16(28, fn.length, true);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, 1, true);
  end.setUint16(10, 1, true);
  end.setUint32(12, 46 + fn.length, true);
  end.setUint32(16, 30 + fn.length + data.length, true);
  return new Blob([local.buffer, fn, data, central.buffer, fn, end.buffer] as BlobPart[], { type: "application/zip" });
}
